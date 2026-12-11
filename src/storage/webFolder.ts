// Stockage de la version web (#222) : un vrai dossier de projet, choisi par l'auteur, dans les navigateurs qui savent
// l'ouvrir en écriture (Chrome, Edge, ChromeOS : `showDirectoryPicker`). Même format qu'ailleurs (cosmos.json,
// cartes/*.md…) : le même dossier s'ouvre dans l'app installée.
//
// - Chaque projet est une poignée de dossier (`FileSystemDirectoryHandle`), gardée dans IndexedDB (une poignée ne
//   tient pas dans localStorage). L'identifiant du projet est une clé tirée au hasard, jamais un chemin : le navigateur
//   n'en donne pas.
// - Au lancement suivant, le navigateur redemande l'accès au dossier, et seulement sur un geste de l'auteur (clic sur
//   le projet, ou « Réessayer ») : sans geste, l'ouverture échoue avec `ACCESS_NEEDED`, que l'accueil explique.
// - Pas d'événements de fichiers : les changements faits ailleurs sont vus en relisant les dates des fichiers, au
//   retour sur l'onglet et à intervalle régulier (`watch`).
// - Écriture : `createWritable` écrit dans un fichier à part, qui ne remplace le vrai qu'à la fermeture. Une coupure ne
//   laisse donc jamais un fichier à moitié écrit (pas besoin du temporaire de writeSafely).

import type { Storage } from "./index";
import { browserStorage } from "./browser";
import { COPIES_DIR, VERSIONS_DIR, JOURNAL_FILE, MEDIA_DIR, META_FILE, SCREENPLAY_FILE, TEXT_DIRS, isConflictCopy, isTempFile, type FileMap } from "./paths";
import { byRecency, dropRecent, readRecents, touchRecent } from "./recents";
import { mimeOf } from "../media";
import { rootCopy } from "../serviceCopies";
import { LOCK_DIR } from "../lock";
import { SCENE_VERSIONS_DIR, isVersionName, isVersionOwner } from "../versions";
import { reportLoad } from "../loadProgress";
// Le navigateur n'a pas (encore) rendu l'accès au dossier : reconnu par `classifyOpenError`.
import { ACCESS_NEEDED } from "../saveErrors";

// ---------- Types de l'accès aux fichiers absents de lib.dom ----------

type Permission = "granted" | "denied" | "prompt";
interface PermissionHandle {
  queryPermission?(options: { mode: "readwrite" }): Promise<Permission>;
  requestPermission?(options: { mode: "readwrite" }): Promise<Permission>;
}
/** Dossier tel que ce module s'en sert : le sous-ensemble de `FileSystemDirectoryHandle` utilisé (les tests le simulent). */
export interface DirHandle extends PermissionHandle {
  readonly kind: "directory";
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterableIterator<[string, DirHandle | FileHandle]>;
  isSameEntry(other: DirHandle): Promise<boolean>;
}
export interface FileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string | BufferSource | Blob): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
}
type PickerWindow = Window & {
  showDirectoryPicker?(options?: { id?: string; mode?: "readwrite"; startIn?: string }): Promise<DirHandle>;
  showSaveFilePicker?(options?: { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] }): Promise<FileHandle>;
};
const picker = () => (typeof window === "undefined" ? undefined : (window as PickerWindow));

/** Le navigateur sait-il ouvrir un dossier en écriture ? */
export const canUseWebFolder = () => typeof picker()?.showDirectoryPicker === "function" && typeof indexedDB !== "undefined";


// ---------- Poignées gardées dans IndexedDB ----------

const DB_NAME = "mondowrite-web";
const STORE = "dossiers";

/** Lieu où les poignées sont gardées ; remplacé dans les tests. */
export interface HandleStore {
  all(): Promise<Map<string, DirHandle>>;
  put(id: string, handle: DirHandle): Promise<void>;
  remove(id: string): Promise<void>;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let db: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      db = null;
      reject(req.error);
    };
  });
  return db;
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const store = (await openDb()).transaction(STORE, mode).objectStore(STORE);
  return request(run(store));
}

const idbHandles: HandleStore = {
  async all() {
    const [keys, values] = await Promise.all([tx("readonly", (s) => s.getAllKeys()), tx("readonly", (s) => s.getAll())]);
    const out = new Map<string, DirHandle>();
    keys.forEach((key, i) => {
      if (typeof key === "string" && values[i]?.kind === "directory") out.set(key, values[i] as DirHandle);
    });
    return out;
  },
  async put(id, handle) {
    await tx("readwrite", (s) => s.put(handle, id));
  },
  async remove(id) {
    await tx("readwrite", (s) => s.delete(id));
  },
};

// ---------- Fichiers dans un dossier ----------

const isNotFound = (err: unknown) => err instanceof DOMException && (err.name === "NotFoundError" || err.name === "TypeMismatchError");

/** Sous-dossier `parts` de `root`, créé au besoin si `create`, ou null s'il manque. */
async function dirAt(root: DirHandle, parts: string[], create = false): Promise<DirHandle | null> {
  let dir = root;
  for (const part of parts) {
    try {
      dir = await dir.getDirectoryHandle(part, { create });
    } catch (err) {
      if (!create && isNotFound(err)) return null;
      throw err;
    }
  }
  return dir;
}

const split = (path: string) => {
  const parts = path.split("/").filter(Boolean);
  // Jamais de « .. » ni d'élément vide : un chemin reste dans le dossier du projet.
  if (parts.length === 0 || parts.some((p) => p === "." || p === "..")) throw new Error(`Chemin refusé : ${path}`);
  return { dirs: parts.slice(0, -1), name: parts[parts.length - 1] };
};

async function fileAt(root: DirHandle, path: string): Promise<File | null> {
  const { dirs, name } = split(path);
  const dir = await dirAt(root, dirs);
  if (!dir) return null;
  try {
    return await (await dir.getFileHandle(name)).getFile();
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

async function readTextAt(root: DirHandle, path: string): Promise<string | null> {
  const file = await fileAt(root, path);
  return file ? file.text() : null;
}

async function writeAt(root: DirHandle, path: string, data: string | Uint8Array): Promise<void> {
  const { dirs, name } = split(path);
  const dir = (await dirAt(root, dirs, true))!;
  const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
  try {
    await writable.write(typeof data === "string" ? data : new Blob([data as BlobPart]));
    await writable.close();
  } catch (err) {
    // Le vrai fichier n'est pas touché tant que l'écriture n'est pas fermée.
    await writable.abort?.().catch(() => {});
    throw err;
  }
}

async function removeAt(root: DirHandle, path: string, recursive = false): Promise<void> {
  const { dirs, name } = split(path);
  const dir = await dirAt(root, dirs);
  if (!dir) return;
  try {
    await dir.removeEntry(name, { recursive });
  } catch (err) {
    if (!isNotFound(err)) throw err;
  }
}

async function list(dir: DirHandle): Promise<{ name: string; handle: DirHandle | FileHandle }[]> {
  const out: { name: string; handle: DirHandle | FileHandle }[] = [];
  for await (const [name, handle] of dir.entries()) out.push({ name, handle });
  return out;
}

/** Fichiers texte relus à l'ouverture (et surveillés) : `.md` des dossiers du format, et les fichiers de la racine. */
const textFile = (name: string) => name.endsWith(".md") && !isConflictCopy(name) && !isTempFile(name);
const ROOT_FILES = [META_FILE, SCREENPLAY_FILE, JOURNAL_FILE];
/** Chemin suivi par `watch` (même règle que la lecture du projet). */
const isWatched = (path: string) => {
  const parts = path.split("/");
  return parts.length === 1 ? ROOT_FILES.includes(path) : parts.length === 2 && TEXT_DIRS.includes(parts[0]) && textFile(parts[1]);
};
/** Ce que MondoWrite écrit dans un dossier projet : seul cela part quand on supprime le projet. */
const PROJECT_DIRS = new Set<string>([...TEXT_DIRS, MEDIA_DIR, COPIES_DIR, LOCK_DIR, SCENE_VERSIONS_DIR]);
const isProjectEntry = (name: string) => {
  const plain = isTempFile(name) ? name.replace(/\.mondowrite-tmp$/, "") : name;
  return PROJECT_DIRS.has(plain) || ROOT_FILES.includes(plain) || (isConflictCopy(plain) && /^(cosmos|scenario|ia-journal)/.test(plain)) || !!rootCopy(plain, [META_FILE, SCREENPLAY_FILE]);
};

const READ_PARALLEL = 16;

// ---------- Stockage ----------

/**
 * Fabrique le stockage sur un lieu de poignées donné (IndexedDB dans l'app, une simple table dans les tests).
 * Les sélecteurs de fichiers (import, images) et le téléchargement sont ceux du stockage navigateur.
 */
export function makeWebFolderStorage(handles: HandleStore = idbHandles): Storage {
  /** Poignées connues, lues une fois (list) : la demande d'accès doit partir sans attendre IndexedDB. */
  let known: Map<string, DirHandle> | null = null;
  let current: string | null = null;
  /** Dates des fichiers vues en dernier, pour `watch` : { chemin: lastModified:taille }. */
  let stamps: Map<string, string> | null = null;

  const loadKnown = async () => (known ??= await handles.all().catch(() => new Map<string, DirHandle>()));

  const newId = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

  /** Accès au dossier : déjà accordé, ou demandé (il faut alors un geste de l'auteur, sinon le navigateur refuse). */
  async function granted(handle: DirHandle, ask: boolean): Promise<boolean> {
    if (!handle.queryPermission) return true;
    if ((await handle.queryPermission({ mode: "readwrite" })) === "granted") return true;
    if (!ask || !handle.requestPermission) return false;
    try {
      return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
    } catch {
      // Sans geste de l'auteur (projet rouvert au lancement), le navigateur lève une erreur : on le dit pareil.
      return false;
    }
  }

  /** Dossier du projet sélectionné, accès vérifié ; `ask` demande l'accès s'il manque. */
  async function root(ask = false): Promise<DirHandle | null> {
    if (!current) return null;
    const handle = (await loadKnown()).get(current);
    if (!handle) return null;
    if (!(await granted(handle, ask))) throw new Error(ACCESS_NEEDED);
    return handle;
  }

  /** Dossier choisi par l'auteur : le même dossier déjà connu garde son identifiant (jamais deux fois dans la liste). */
  async function adopt(handle: DirHandle): Promise<string> {
    const map = await loadKnown();
    for (const [id, other] of map) {
      if (await other.isSameEntry(handle).catch(() => false)) {
        map.set(id, handle);
        await handles.put(id, handle);
        return id;
      }
    }
    const id = newId();
    map.set(id, handle);
    await handles.put(id, handle);
    return id;
  }

  /** Empreintes des fichiers texte du projet (pour voir ce qui a changé ailleurs). */
  async function readStamps(dir: DirHandle): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const stamp = (path: string, file: File) => out.set(path, `${file.lastModified}:${file.size}`);
    for (const { name, handle } of await list(dir)) {
      if (handle.kind === "file" && (ROOT_FILES.includes(name) || rootCopy(name, [META_FILE, SCREENPLAY_FILE]))) stamp(name, await handle.getFile());
      if (handle.kind === "directory" && TEXT_DIRS.includes(name)) {
        for (const entry of await list(handle)) {
          if (entry.handle.kind === "file" && textFile(entry.name)) stamp(`${name}/${entry.name}`, await entry.handle.getFile());
        }
      }
    }
    return out;
  }

  const sameStamps = (a: Map<string, string>, b: Map<string, string>) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

  const storage: Storage = {
    ...browserStorage,
    kind: "browser",
    canPickFolder: true,
    canImportZip: true,

    location() {
      return current ? (known?.get(current)?.name ?? null) : null;
    },

    async pickFolder() {
      const show = picker()?.showDirectoryPicker;
      if (!show) return false;
      try {
        const handle = await show.call(window, { id: "mondowrite-projet", mode: "readwrite" });
        current = await adopt(handle);
        stamps = null;
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return false;
        throw err;
      }
    },

    forget() {
      current = null;
      stamps = null;
    },

    async list() {
      const map = await loadKnown();
      // Seuls les projets dont on garde le dossier : les autres entrées (projets de démonstration du navigateur) restent
      // dans la liste mémorisée, sans être montrées ici.
      const entries = readRecents().filter((e) => map.has(e.id));
      for (const [id, handle] of map) if (!entries.some((e) => e.id === id)) entries.push({ id, name: handle.name, openedAt: 0 });
      return byRecency(entries);
    },

    select(id) {
      if (id !== current) stamps = null;
      current = id;
    },

    current() {
      return current;
    },

    async create() {
      // Comme sur ordinateur sans dossier cloud : l'auteur choisit (ou crée, dans le sélecteur) le dossier du projet.
      return this.pickFolder();
    },

    remember(info) {
      if (!current) return;
      touchRecent({ id: current, name: known?.get(current)?.name ?? info.title, ...info, openedAt: Date.now() });
    },

    unlist(id) {
      dropRecent(id);
      known?.delete(id);
      void handles.remove(id).catch(() => {});
      if (current === id) current = null;
    },

    async deleteProject(id) {
      const handle = (await loadKnown()).get(id);
      // On n'efface que ce que MondoWrite a écrit dans le dossier choisi : il peut contenir autre chose.
      if (handle && (await granted(handle, true))) {
        for (const { name, handle: entry } of await list(handle)) {
          if (isProjectEntry(name)) await handle.removeEntry(name, { recursive: entry.kind === "directory" }).catch(() => {});
        }
      }
      this.unlist(id);
    },

    async readAll() {
      const dir = await root(true);
      if (!dir) return null;
      const meta = await readTextAt(dir, META_FILE);
      if (meta === null) return null;
      const files: FileMap = { [META_FILE]: meta };
      const handlesToRead: [string, FileHandle][] = [];
      for (const { name, handle } of await list(dir)) {
        if (handle.kind === "file") {
          if (name !== META_FILE && (ROOT_FILES.includes(name) || rootCopy(name, [META_FILE, SCREENPLAY_FILE]))) handlesToRead.push([name, handle]);
        } else if (TEXT_DIRS.includes(name)) {
          for (const entry of await list(handle)) {
            if (entry.handle.kind === "file" && textFile(entry.name)) handlesToRead.push([`${name}/${entry.name}`, entry.handle]);
          }
        }
      }
      reportLoad("read", 0, handlesToRead.length);
      let next = 0;
      let done = 0;
      const reader = async () => {
        while (next < handlesToRead.length) {
          const [path, handle] = handlesToRead[next++];
          files[path] = await (await handle.getFile()).text();
          reportLoad("read", ++done, handlesToRead.length);
        }
      };
      await Promise.all(Array.from({ length: Math.min(READ_PARALLEL, handlesToRead.length) }, reader));
      // Les clés dans un ordre stable (celui de la liste), quel que soit l'ordre d'arrivée des lectures.
      const ordered: FileMap = { [META_FILE]: meta };
      for (const [path] of handlesToRead) ordered[path] = files[path];
      stamps = await readStamps(dir);
      return ordered;
    },

    async readFiles(paths) {
      const dir = await root();
      if (!dir) return {};
      const out: FileMap = {};
      for (const path of paths) {
        const text = await readTextAt(dir, path);
        if (text !== null) out[path] = text;
      }
      return out;
    },

    async write(files, removed) {
      const dir = await root();
      if (!dir) throw new Error("Aucun dossier projet choisi");
      for (const [path, content] of Object.entries(files)) await writeAt(dir, path, content);
      for (const path of removed) await removeAt(dir, path);
      // Nos propres écritures ne sont pas des changements venus d'ailleurs : leurs nouvelles dates sont retenues.
      if (stamps) {
        for (const path of Object.keys(files)) {
          if (!stamps.has(path) && !isWatched(path)) continue;
          const file = await fileAt(dir, path).catch(() => null);
          if (file) stamps.set(path, `${file.lastModified}:${file.size}`);
        }
        for (const path of removed) stamps.delete(path);
      }
    },

    async watch(onChange) {
      const check = async () => {
        if (document.visibilityState !== "visible") return;
        const dir = await root().catch(() => null);
        if (!dir) return;
        const now = await readStamps(dir).catch(() => null);
        if (!now) return;
        const before = stamps;
        stamps = now;
        if (before && !sameStamps(before, now)) onChange();
      };
      const onVisible = () => void check();
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("focus", onVisible);
      const timer = setInterval(onVisible, WATCH_MS);
      return () => {
        document.removeEventListener("visibilitychange", onVisible);
        window.removeEventListener("focus", onVisible);
        clearInterval(timer);
      };
    },

    async writeMedia(name, data) {
      const dir = await root();
      if (!dir) throw new Error("Aucun dossier projet choisi");
      await writeAt(dir, `${MEDIA_DIR}/${name}`, data);
    },
    async mediaUrl(name) {
      const dir = await root().catch(() => null);
      const file = dir ? await fileAt(dir, `${MEDIA_DIR}/${name}`) : null;
      return file ? URL.createObjectURL(new Blob([file], { type: mimeOf(name) })) : null;
    },
    async readMedia(name) {
      const dir = await root().catch(() => null);
      const file = dir ? await fileAt(dir, `${MEDIA_DIR}/${name}`) : null;
      return file ? new Uint8Array(await file.arrayBuffer()) : null;
    },

    async readVersions(cardId) {
      const dir = await root().catch(() => null);
      if (!dir || !isVersionOwner(cardId)) return {};
      const folder = await dirAt(dir, [SCENE_VERSIONS_DIR, cardId]);
      if (!folder) return {};
      const out: Record<string, string> = {};
      for (const { name, handle } of await list(folder)) {
        if (handle.kind === "file" && isVersionName(name)) out[name] = await (await handle.getFile()).text();
      }
      return out;
    },
    async writeVersion(cardId, name, text) {
      const dir = await root();
      if (!dir) throw new Error("Aucun dossier projet choisi");
      if (!isVersionOwner(cardId) || !isVersionName(name)) throw new Error("Version refusée");
      await writeAt(dir, `${SCENE_VERSIONS_DIR}/${cardId}/${name}`, text);
    },
    async deleteVersion(cardId, name) {
      const dir = await root().catch(() => null);
      if (!dir || !isVersionOwner(cardId) || !isVersionName(name)) return;
      await removeAt(dir, `${SCENE_VERSIONS_DIR}/${cardId}/${name}`);
    },

    locks: {
      async read() {
        const dir = await root().catch(() => null);
        const out: FileMap = {};
        const folder = dir ? await dirAt(dir, [LOCK_DIR]) : null;
        if (!folder) return out;
        for (const { name, handle } of await list(folder)) {
          if (handle.kind === "file" && name.endsWith(".json")) out[name] = await (await handle.getFile()).text();
        }
        return out;
      },
      async write(path, text) {
        const dir = await root().catch(() => null);
        if (dir) await writeAt(dir, path, text);
      },
      async remove(path) {
        const dir = await root().catch(() => null);
        if (dir) await removeAt(dir, path);
      },
    },

    copies: {
      key: () => current,
      async read(names) {
        const dir = await root().catch(() => null);
        const out: FileMap = {};
        if (!dir) return out;
        for (const name of names) {
          const text = await readTextAt(dir, `${COPIES_DIR}/${name}`);
          if (text !== null) out[name] = text;
        }
        return out;
      },
      async write(files, removed) {
        const dir = await root();
        if (!dir) throw new Error("Aucun dossier projet choisi");
        for (const [name, content] of Object.entries(files)) await writeAt(dir, `${COPIES_DIR}/${name}`, content);
        for (const name of removed) await removeAt(dir, `${COPIES_DIR}/${name}`);
      },
      async versions() {
        const dir = await root().catch(() => null);
        const folder = dir ? await dirAt(dir, [COPIES_DIR, VERSIONS_DIR]) : null;
        if (!folder) return [];
        return (await list(folder)).filter((e) => e.handle.kind === "directory" && DAY.test(e.name)).map((e) => e.name);
      },
      async removeVersions(days) {
        const dir = await root().catch(() => null);
        if (!dir) return;
        for (const day of days.filter((d) => DAY.test(d))) await removeAt(dir, `${COPIES_DIR}/${VERSIONS_DIR}/${day}`, true);
      },
    },

    async saveAs(file, label) {
      const show = picker()?.showSaveFilePicker;
      if (!show) return browserStorage.saveAs(file, label);
      const ext = `.${file.extension.toLowerCase()}`;
      try {
        const handle = await show.call(window, {
          suggestedName: file.name.toLowerCase().endsWith(ext) ? file.name : `${file.name}${ext}`,
          types: [{ description: label, accept: { [file.mime || "application/octet-stream"]: [ext] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(new Blob([file.data as BlobPart], { type: file.mime }));
        await writable.close();
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return false;
        // Type refusé par le sélecteur (extension inconnue du navigateur) : le fichier est téléchargé.
        if (err instanceof TypeError) return browserStorage.saveAs(file, label);
        throw err;
      }
    },
  };
  return storage;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Relecture des dates des fichiers du projet (onglet visible) : assez souvent pour voir un autre appareil. */
const WATCH_MS = 15000;

export const webFolderStorage: Storage = makeWebFolderStorage();
