// @vitest-environment happy-dom
// Stockage interne de la version web (#223, Safari, Firefox) : une simple table à la place d'IndexedDB.

import { beforeEach, describe, expect, it } from "vitest";
import { makeWebLocalStorage, migrateLegacyProjects, type FileStore } from "../storage/webLocal";
import { COPY_REMINDER_MS, QUOTA_WARNING, copyNotice } from "../webCopyReminder";
import type { Storage } from "../storage";

function memoryFiles(): FileStore & { map: Map<string, string | Uint8Array> } {
  const map = new Map<string, string | Uint8Array>();
  const sorted = (prefix: string) => [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
  return {
    map,
    get: async (key) => map.get(key),
    put: async (key, value) => void map.set(key, value),
    remove: async (keys) => keys.forEach((k) => map.delete(k)),
    keys: async (prefix) => sorted(prefix),
    entries: async (prefix) => sorted(prefix).map((k) => [k, map.get(k)!]),
  };
}

const META = JSON.stringify({ version: 1, title: "Le phare", layout: [], links: [] });

let files: ReturnType<typeof memoryFiles>;
let storage: Storage;

beforeEach(() => {
  localStorage.clear();
  // Rien à reprendre de localStorage dans la plupart des cas.
  localStorage.setItem("cosmos:local-repris", "1");
  files = memoryFiles();
  storage = makeWebLocalStorage(files);
});

async function newProject(title = "Le phare") {
  await storage.create(title);
  await storage.write({ "cosmos.json": META }, []);
  storage.remember({ title, kind: "roman" });
  return storage.current!()!;
}

describe("projets dans le navigateur", () => {
  it("pas de dossier à choisir, mais l'import et l'export de .zip", () => {
    expect(storage.canPickFolder).toBe(false);
    expect(storage.canImportZip).toBe(true);
    expect(storage.local).toBeTruthy();
  });

  it("écrit, relit et supprime les fichiers d'un projet, sans toucher aux autres", async () => {
    const a = await newProject("A");
    await storage.write({ "cartes/x.md": "carte x", "manuscrit/x.md": "Il pleuvait." }, []);
    const b = await newProject("B");
    await storage.write({ "cartes/y.md": "carte y" }, []);
    storage.select(a);
    expect(await storage.readAll()).toEqual({ "cosmos.json": META, "cartes/x.md": "carte x", "manuscrit/x.md": "Il pleuvait." });
    await storage.write({}, ["cartes/x.md"]);
    expect(await storage.readFiles?.(["cartes/x.md", "manuscrit/x.md"])).toEqual({ "manuscrit/x.md": "Il pleuvait." });
    storage.select(b);
    expect(await storage.readAll()).toEqual({ "cosmos.json": META, "cartes/y.md": "carte y" });
  });

  it("un projet sans cosmos.json ne s'ouvre pas", async () => {
    await storage.create("Vide");
    expect(await storage.readAll()).toBeNull();
  });

  it("images en octets, versions des scènes, jamais relues à l'ouverture", async () => {
    await newProject();
    await storage.writeMedia("ines.jpg", new Uint8Array([1, 2, 3]));
    await storage.writeVersion("k3x9a7bq2m", "2026-12-11-101500.md", "v1");
    expect(await storage.readMedia("ines.jpg")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await storage.readMedia("absente.jpg")).toBeNull();
    expect(await storage.readVersions("k3x9a7bq2m")).toEqual({ "2026-12-11-101500.md": "v1" });
    expect(Object.keys((await storage.readAll()) ?? {})).toEqual(["cosmos.json"]);
    await storage.deleteVersion("k3x9a7bq2m", "2026-12-11-101500.md");
    expect(await storage.readVersions("k3x9a7bq2m")).toEqual({});
    await expect(storage.writeVersion("../x", "2026-12-11-101500.md", "v")).rejects.toThrow();
  });

  it("la liste ne garde que les projets qui ont des fichiers ; supprimer efface tout le projet", async () => {
    const a = await newProject("A");
    await storage.writeMedia("i.jpg", new Uint8Array([1]));
    const b = await newProject("B");
    expect((await storage.list()).map((e) => e.id).sort()).toEqual([a, b].sort());
    await storage.deleteProject!(a);
    expect((await storage.list()).map((e) => e.id)).toEqual([b]);
    expect([...files.map.keys()].some((k) => k.startsWith(`${a}\n`))).toBe(false);
  });
});

describe("reprise des projets de localStorage", () => {
  it("reprend une fois les fichiers, images et versions, sans effacer l'ancien stockage", async () => {
    localStorage.removeItem("cosmos:local-repris");
    localStorage.setItem("cosmos:projet:abc", JSON.stringify({ "cosmos.json": META, "cartes/x.md": "x" }));
    localStorage.setItem("cosmos:medias:abc", JSON.stringify({ "i.png": "data:image/png;base64,AQID" }));
    localStorage.setItem("cosmos:versions:abc", JSON.stringify({ k3x9a7bq2m: { "2026-12-11-101500.md": "v1" } }));
    localStorage.setItem("cosmos:projet-demo", JSON.stringify({ "cosmos.json": META }));
    expect((await migrateLegacyProjects(files)).sort()).toEqual(["abc", "demo"]);
    storage.select("abc");
    expect(await storage.readAll()).toEqual({ "cosmos.json": META, "cartes/x.md": "x" });
    expect(await storage.readMedia("i.png")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await storage.readVersions("k3x9a7bq2m")).toEqual({ "2026-12-11-101500.md": "v1" });
    expect(localStorage.getItem("cosmos:projet:abc")).not.toBeNull();
    // Une seule fois : un projet supprimé ensuite ne revient pas.
    await storage.deleteProject!("abc");
    expect(await migrateLegacyProjects(files)).toEqual([]);
    expect((await storage.list()).map((e) => e.id)).toEqual(["demo"]);
  });
});

describe("rappel de copie", () => {
  const day = 24 * 60 * 60 * 1000;
  const base = { now: 100 * day, since: 90 * day, projects: 2, usage: null };

  it("rien sans projet", () => {
    expect(copyNotice({ ...base, last: null, projects: 0 })).toBeNull();
  });
  it("simple information tant que la dernière copie (ou le premier lancement) date de moins d'une semaine", () => {
    expect(copyNotice({ ...base, last: base.now - day, since: 0 })).toBe("info");
    expect(copyNotice({ ...base, last: null, since: base.now - day })).toBe("info");
  });
  it("rappel au-delà d'une semaine sans copie", () => {
    expect(copyNotice({ ...base, last: base.now - COPY_REMINDER_MS })).toBe("copy");
    expect(copyNotice({ ...base, last: null, since: base.now - COPY_REMINDER_MS - 1 })).toBe("copy");
  });
  it("la place presque pleine passe avant tout", () => {
    expect(copyNotice({ ...base, last: base.now, usage: { usage: QUOTA_WARNING * 100, quota: 100 } })).toBe("quota");
    expect(copyNotice({ ...base, last: base.now, usage: { usage: 10, quota: 100 } })).toBe("info");
  });
});
