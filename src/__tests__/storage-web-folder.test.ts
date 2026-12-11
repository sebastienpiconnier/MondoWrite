// @vitest-environment happy-dom
// Stockage de la version web (#222) : un dossier simulé en mémoire, avec ses droits d'accès, à la place de celui du navigateur.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeWebFolderStorage, type DirHandle, type FileHandle, type HandleStore } from "../storage/webFolder";
import { ACCESS_NEEDED, classifyOpenError } from "../saveErrors";
import type { Storage } from "../storage";

type Permission = "granted" | "denied" | "prompt";

const notFound = () => new DOMException("A requested file or directory could not be found", "NotFoundError");

let clock = 1000;

class FakeFile implements FileHandle {
  readonly kind = "file" as const;
  data: Uint8Array = new Uint8Array();
  modified = clock++;
  constructor(readonly name: string) {}
  async getFile() {
    return new File([this.data as BlobPart], this.name, { lastModified: this.modified });
  }
  async createWritable() {
    const parts: BlobPart[] = [];
    return {
      write: async (chunk: string | BufferSource | Blob) => void parts.push(chunk as BlobPart),
      close: async () => {
        this.data = new Uint8Array(await new Blob(parts).arrayBuffer());
        this.modified = clock++;
      },
    };
  }
}

class FakeDir implements DirHandle {
  readonly kind = "directory" as const;
  children = new Map<string, FakeDir | FakeFile>();
  permission: Permission = "granted";
  /** Réponse de l'auteur à la demande d'accès ; null : pas de geste, le navigateur lève une erreur. */
  answer: Permission | null = "granted";
  asked = 0;
  constructor(readonly name: string) {}
  async queryPermission() {
    return this.permission;
  }
  async requestPermission() {
    this.asked++;
    if (this.answer === null) throw new DOMException("User activation is required", "SecurityError");
    this.permission = this.answer;
    return this.answer;
  }
  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle> {
    const found = this.children.get(name);
    if (found?.kind === "directory") return found;
    if (found) throw new DOMException("Type mismatch", "TypeMismatchError");
    if (!options?.create) throw notFound();
    const dir = new FakeDir(name);
    this.children.set(name, dir);
    return dir;
  }
  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    const found = this.children.get(name);
    if (found?.kind === "file") return found;
    if (found) throw new DOMException("Type mismatch", "TypeMismatchError");
    if (!options?.create) throw notFound();
    const file = new FakeFile(name);
    this.children.set(name, file);
    return file;
  }
  async removeEntry(name: string) {
    if (!this.children.delete(name)) throw notFound();
  }
  async *entries(): AsyncIterableIterator<[string, DirHandle | FileHandle]> {
    for (const entry of [...this.children]) yield entry;
  }
  async isSameEntry(other: DirHandle): Promise<boolean> {
    return other === this;
  }
}

/** Pose des fichiers texte dans le dossier. */
async function put(dir: FakeDir, files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    const parts = path.split("/");
    let d: DirHandle = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const file = (await d.getFileHandle(parts[parts.length - 1], { create: true })) as FakeFile;
    file.data = new TextEncoder().encode(text);
    file.modified = clock++;
  }
}

async function text(dir: FakeDir, path: string): Promise<string | null> {
  let d: FakeDir | FakeFile | undefined = dir;
  for (const p of path.split("/")) d = d?.kind === "directory" ? d.children.get(p) : undefined;
  return d?.kind === "file" ? new TextDecoder().decode(d.data) : null;
}

function memoryHandles(initial: [string, DirHandle][] = []): HandleStore & { map: Map<string, DirHandle> } {
  const map = new Map(initial);
  return {
    map,
    all: async () => new Map(map),
    put: async (id, h) => void map.set(id, h),
    remove: async (id) => void map.delete(id),
  };
}

let picked: FakeDir | null;
function setPicker() {
  (window as unknown as { showDirectoryPicker: () => Promise<DirHandle> }).showDirectoryPicker = vi.fn(async () => {
    if (!picked) throw new DOMException("The user aborted a request.", "AbortError");
    return picked;
  });
}

const META = JSON.stringify({ version: 1, title: "Le phare", layout: [], links: [] });

let handles: ReturnType<typeof memoryHandles>;
let storage: Storage;

beforeEach(() => {
  localStorage.clear();
  picked = null;
  setPicker();
  handles = memoryHandles();
  storage = makeWebFolderStorage(handles);
});

describe("choisir un dossier", () => {
  it("le dossier choisi devient le projet sélectionné, gardé pour la prochaine fois", async () => {
    picked = new FakeDir("Le phare");
    expect(await storage.pickFolder()).toBe(true);
    expect(storage.location()).toBe("Le phare");
    expect(handles.map.size).toBe(1);
    expect(storage.current?.()).toBe([...handles.map.keys()][0]);
  });

  it("annuler le sélecteur n'est pas une erreur", async () => {
    expect(await storage.pickFolder()).toBe(false);
    expect(storage.current?.()).toBeNull();
  });

  it("le même dossier choisi deux fois garde son identifiant (jamais deux fois dans la liste)", async () => {
    picked = new FakeDir("Le phare");
    await storage.pickFolder();
    const first = storage.current?.();
    await storage.pickFolder();
    expect(storage.current?.()).toBe(first);
    expect(handles.map.size).toBe(1);
  });

  it("la liste montre les dossiers connus, avec le titre retenu", async () => {
    picked = new FakeDir("phare");
    await storage.pickFolder();
    storage.remember({ title: "Le phare", kind: "roman" });
    const list = await storage.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "phare", title: "Le phare", kind: "roman" });
  });
});

describe("lire et écrire le projet", () => {
  it("lit le même format que l'app installée, sans les copies de conflit ni les temporaires", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, {
      "cosmos.json": META,
      "cartes/a.md": "carte a",
      "cartes/a (MondoWrite).md": "conflit",
      "cartes/b.md.mondowrite-tmp": "temporaire",
      "cartes/image.jpg": "pas du texte",
      "manuscrit/a.md": "Il pleuvait.",
      "markdown/bible.md": "copie, jamais relue",
      "notes perso.txt": "à l'auteur",
    });
    picked = dir;
    await storage.pickFolder();
    const files = await storage.readAll();
    expect(files).toEqual({ "cosmos.json": META, "cartes/a.md": "carte a", "manuscrit/a.md": "Il pleuvait." });
  });

  it("un dossier sans cosmos.json n'est pas un projet", async () => {
    picked = new FakeDir("Vide");
    await storage.pickFolder();
    expect(await storage.readAll()).toBeNull();
  });

  it("écrit les fichiers (sous-dossiers créés) et supprime ceux qui partent", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, { "cosmos.json": META, "cartes/old.md": "ancienne" });
    picked = dir;
    await storage.pickFolder();
    await storage.write({ "cartes/new.md": "nouvelle", "commentaires/a.md": "## a" }, ["cartes/old.md", "cartes/absente.md"]);
    expect(await text(dir, "cartes/new.md")).toBe("nouvelle");
    expect(await text(dir, "commentaires/a.md")).toBe("## a");
    expect(await text(dir, "cartes/old.md")).toBeNull();
    expect(await storage.readFiles?.(["cartes/new.md", "cartes/old.md"])).toEqual({ "cartes/new.md": "nouvelle" });
  });

  it("refuse un chemin qui sortirait du dossier", async () => {
    picked = new FakeDir("Le phare");
    await storage.pickFolder();
    await expect(storage.write({ "../dehors.md": "x" }, [])).rejects.toThrow();
  });

  it("images, versions des scènes et copies Markdown", async () => {
    const dir = new FakeDir("Le phare");
    picked = dir;
    await storage.pickFolder();
    await storage.writeMedia("ines.jpg", new Uint8Array([1, 2, 3]));
    expect(await storage.readMedia("ines.jpg")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await storage.readMedia("absente.jpg")).toBeNull();
    await storage.writeVersion("k3x9a7bq2m", "2026-12-11-101500.md", "v1");
    expect(await storage.readVersions("k3x9a7bq2m")).toEqual({ "2026-12-11-101500.md": "v1" });
    await storage.deleteVersion("k3x9a7bq2m", "2026-12-11-101500.md");
    expect(await storage.readVersions("k3x9a7bq2m")).toEqual({});
    await storage.copies?.write({ "bible.md": "b", "versions/2026-12-11/bible.md": "b" }, []);
    expect(await storage.copies?.versions()).toEqual(["2026-12-11"]);
    await storage.copies?.removeVersions(["2026-12-11"]);
    expect(await storage.copies?.versions()).toEqual([]);
  });
});

describe("accès au dossier redemandé par le navigateur", () => {
  async function known(dir: FakeDir) {
    handles = memoryHandles([["w1", dir]]);
    storage = makeWebFolderStorage(handles);
    await storage.list();
    storage.select("w1");
  }

  it("sur un geste de l'auteur, l'accès est demandé puis le projet s'ouvre", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, { "cosmos.json": META });
    dir.permission = "prompt";
    await known(dir);
    expect(await storage.readAll()).toEqual({ "cosmos.json": META });
    expect(dir.asked).toBe(1);
  });

  it("sans geste (projet rouvert au lancement), l'ouverture échoue avec une erreur que l'accueil explique", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, { "cosmos.json": META });
    dir.permission = "prompt";
    dir.answer = null;
    await known(dir);
    const err = await storage.readAll().catch((e: unknown) => e);
    expect(String(err)).toContain(ACCESS_NEEDED);
    expect(classifyOpenError(err)).toBe("access");
  });

  it("refusé par l'auteur : rien n'est lu ni écrit", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, { "cosmos.json": META });
    dir.permission = "prompt";
    dir.answer = "denied";
    await known(dir);
    await expect(storage.readAll()).rejects.toThrow(ACCESS_NEEDED);
    await expect(storage.write({ "cartes/a.md": "x" }, [])).rejects.toThrow(ACCESS_NEEDED);
    expect(await text(dir, "cartes/a.md")).toBeNull();
  });
});

describe("changements faits ailleurs", () => {
  it("seule une modification venue d'ailleurs prévient l'app, pas ses propres écritures", async () => {
    vi.useFakeTimers();
    try {
      const dir = new FakeDir("Le phare");
      await put(dir, { "cosmos.json": META, "cartes/a.md": "a" });
      picked = dir;
      await storage.pickFolder();
      await storage.readAll();
      const onChange = vi.fn();
      const stop = await storage.watch!(onChange);
      await storage.write({ "cartes/a.md": "a modifiée dans l'app" }, []);
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(10);
      expect(onChange).not.toHaveBeenCalled();
      await put(dir, { "cartes/a.md": "modifiée dans un autre éditeur" });
      await vi.advanceTimersByTimeAsync(15000);
      expect(onChange).toHaveBeenCalledTimes(1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("supprimer un projet", () => {
  it("n'efface que ce que MondoWrite a écrit, et le projet quitte la liste", async () => {
    const dir = new FakeDir("Le phare");
    await put(dir, { "cosmos.json": META, "cartes/a.md": "a", "medias/i.jpg": "i", "notes perso.txt": "à garder" });
    picked = dir;
    await storage.pickFolder();
    storage.remember({ title: "Le phare", kind: "roman" });
    const id = storage.current!()!;
    await storage.deleteProject!(id);
    expect([...dir.children.keys()]).toEqual(["notes perso.txt"]);
    expect(await storage.list()).toEqual([]);
    expect(handles.map.size).toBe(0);
  });
});
