// Stockage interne de la version web (#223) : Safari, Firefox et tout navigateur qui ne sait pas ouvrir un dossier en
// écriture. Les projets restent dans le navigateur, dans IndexedDB (fichiers texte et images en binaire, sans base64 ni
// plafond de 5 Mo comme localStorage). Même format de projet : un .zip exporté s'ouvre dans l'app installée.
//
// Une entrée par fichier, clé « <projet>\n<chemin> » : lire un projet, c'est lire les clés qui commencent par son
// identifiant. Les versions des scènes et les images y sont aussi, sous leur chemin habituel (versions/, medias/).
// `npm run dev` garde le stockage localStorage (browser.ts) : les tests de bout en bout lisent ses clés.

import type { Storage } from "./index";
import { browserStorage } from "./browser";
import { COPIES_DIR, MEDIA_DIR, META_FILE, isConflictCopy, isTempFile, type FileMap } from "./paths";
import { byRecency, dropRecent, readRecents, touchRecent, type ProjectEntry } from "./recents";
import { mimeOf } from "../media";
import { LOCK_DIR } from "../lock";
import { SCENE_VERSIONS_DIR, isVersionName, isVersionOwner } from "../versions";

/** Ce que le stockage garde : texte ou octets, par clé. Remplacé par une simple table dans les tests. */
export interface FileStore {
  get(key: string): Promise<string | Uint8Array | undefined>;
  put(key: string, value: string | Uint8Array): Promise<void>;
  remove(keys: string[]): Promise<void>;
  /** Clés qui commencent par `prefix` (toutes si vide). */
  keys(prefix: string): Promise<string[]>;
  /** Entrées dont la clé commence par `prefix`. */
  entries(prefix: string): Promise<[string, string | Uint8Array][]>;
}

const DB_NAME = "mondowrite-local";
const STORE = "fichiers";
/** Clé du fichier `path` du projet `id`. Le saut de ligne n'apparaît ni dans un identifiant ni dans un chemin. */
const keyOf = (id: string, path: string) => `${id}\n${path}`;
const projectPrefix = (id: string) => `${id}\n`;
/** Borne haute d'une plage de clés qui commencent par `prefix`. */
const upper = (prefix: string) => `${prefix}￿`;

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

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"));
  });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const range = (prefix: string) => (prefix ? IDBKeyRange.bound(prefix, upper(prefix)) : undefined);

const idbFiles: FileStore = {
  async get(key) {
    const store = (await openDb()).transaction(STORE, "readonly").objectStore(STORE);
    const value: unknown = await result(store.get(key));
    if (typeof value === "string") return value;
    if (value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
    return value instanceof Uint8Array ? value : undefined;
  },
  async put(key, value) {
    const tx = (await openDb()).transaction(STORE, "readwrite");
    // Les octets sont gardés en Blob : WebKit range un gros Blob à part, sans le recopier à chaque lecture de la base.
    tx.objectStore(STORE).put(typeof value === "string" ? value : new Blob([value as BlobPart]), key);
    await done(tx);
  },
  async remove(keys) {
    if (keys.length === 0) return;
    const tx = (await openDb()).transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    for (const key of keys) store.delete(key);
    await done(tx);
  },
  async keys(prefix) {
    const store = (await openDb()).transaction(STORE, "readonly").objectStore(STORE);
    return (await result(store.getAllKeys(range(prefix)))).filter((k): k is string => typeof k === "string");
  },
  async entries(prefix) {
    const store = (await openDb()).transaction(STORE, "readonly").objectStore(STORE);
    const [keys, values] = await Promise.all([result(store.getAllKeys(range(prefix))), result(store.getAll(range(prefix)))]);
    const out: [string, string | Uint8Array][] = [];
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      const value: unknown = values[i];
      if (typeof key !== "string") continue;
      if (typeof value === "string") out.push([key, value]);
      else if (value instanceof Blob) out.push([key, new Uint8Array(await value.arrayBuffer())]);
      else if (value instanceof Uint8Array) out.push([key, value]);
    }
    return out;
  },
};

/** IndexedDB est-il utilisable (absent ou refusé dans certaines navigations privées anciennes) ? */
export const canUseWebLocal = () => typeof indexedDB !== "undefined";

/** Fichiers texte lus à l'ouverture d'un projet : tout sauf images, versions, copies Markdown et verrous. */
const SKIPPED_DIRS = [MEDIA_DIR, SCENE_VERSIONS_DIR, COPIES_DIR, LOCK_DIR];
const isOpenedFile = (path: string) => !SKIPPED_DIRS.some((dir) => path.startsWith(`${dir}/`)) && !isConflictCopy(path) && !isTempFile(path);

const asText = (value: string | Uint8Array) => (typeof value === "string" ? value : new TextDecoder().decode(value));
const asBytes = (value: string | Uint8Array) => (typeof value === "string" ? new TextEncoder().encode(value) : value);

/** Projets de la démo du navigateur (localStorage, `npm run dev` et versions d'avant) : repris une fois. */
const MIGRATED_KEY = "cosmos:local-repris";
const LEGACY_DEMO = "demo";
const legacyKey = (id: string) => (id === LEGACY_DEMO ? "cosmos:projet-demo" : `cosmos:projet:${id}`);

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Octets d'une adresse `data:…;base64,…` (images de l'ancien stockage). */
function dataUrlBytes(url: string): Uint8Array | null {
  const comma = url.indexOf(",");
  if (!url.startsWith("data:") || comma < 0) return null;
  try {
    const binary = atob(url.slice(comma + 1));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * Reprend dans `files` les projets gardés dans localStorage, une seule fois. Les clés de localStorage ne sont pas
 * effacées : si la reprise échoue à moitié, rien n'est perdu. Rend les identifiants repris.
 */
export async function migrateLegacyProjects(files: FileStore): Promise<string[]> {
  if (localStorage.getItem(MIGRATED_KEY)) return [];
  const ids = new Set(readRecents().map((e) => e.id));
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) ?? "";
    if (key.startsWith("cosmos:projet:")) ids.add(key.slice("cosmos:projet:".length));
  }
  if (localStorage.getItem(legacyKey(LEGACY_DEMO))) ids.add(LEGACY_DEMO);
  const moved: string[] = [];
  for (const id of ids) {
    const project = readJson<FileMap>(legacyKey(id));
    if (!project || !project[META_FILE] || (await files.keys(projectPrefix(id))).length > 0) continue;
    for (const [path, text] of Object.entries(project)) if (typeof text === "string") await files.put(keyOf(id, path), text);
    for (const [name, url] of Object.entries(readJson<Record<string, string>>(`cosmos:medias:${id}`) ?? {})) {
      const bytes = typeof url === "string" ? dataUrlBytes(url) : null;
      if (bytes) await files.put(keyOf(id, `${MEDIA_DIR}/${name}`), bytes);
    }
    for (const [card, list] of Object.entries(readJson<Record<string, Record<string, string>>>(`cosmos:versions:${id}`) ?? {})) {
      if (!isVersionOwner(card)) continue;
      for (const [name, text] of Object.entries(list ?? {})) {
        if (isVersionName(name) && typeof text === "string") await files.put(keyOf(id, `${SCENE_VERSIONS_DIR}/${card}/${name}`), text);
      }
    }
    // Le projet d'avant l'écran d'accueil n'était pas dans la liste : il la rejoint.
    if (!readRecents().some((e) => e.id === id)) touchRecent({ id, name: "", openedAt: 0 });
    moved.push(id);
  }
  localStorage.setItem(MIGRATED_KEY, "1");
  return moved;
}

/** Fabrique le stockage sur un magasin donné (IndexedDB dans l'app, une simple table dans les tests). */
export function makeWebLocalStorage(files: FileStore = idbFiles): Storage {
  let current: string | null = null;

  const need = () => {
    if (!current) throw new Error("Aucun projet choisi");
    return current;
  };
  const readOne = async (path: string) => {
    const value = current ? await files.get(keyOf(current, path)) : undefined;
    return value === undefined ? null : value;
  };

  const storage: Storage = {
    ...browserStorage,
    kind: "browser",
    canPickFolder: false,
    canImportZip: true,
    location: () => null,
    pickFolder: async () => true,
    forget() {
      current = null;
    },

    local: {
      async persist() {
        try {
          if (!navigator.storage?.persist) return false;
          return (await navigator.storage.persisted?.()) || (await navigator.storage.persist());
        } catch {
          return false;
        }
      },
      async estimate() {
        try {
          const e = await navigator.storage?.estimate?.();
          return e && typeof e.usage === "number" && typeof e.quota === "number" && e.quota > 0 ? { usage: e.usage, quota: e.quota } : null;
        } catch {
          return null;
        }
      },
    },

    async list() {
      await migrateLegacyProjects(files).catch((err) => console.error(err));
      const stored = new Set((await files.keys("")).map((k) => k.slice(0, k.indexOf("\n"))));
      // Un projet sans fichier n'existe pas (sauf celui qu'on vient de créer, pas encore enregistré).
      const list: ProjectEntry[] = readRecents().filter((e) => stored.has(e.id) || e.id === current);
      for (const id of stored) if (!list.some((e) => e.id === id)) list.push({ id, name: "", openedAt: 0 });
      return byRecency(list);
    },
    select(id) {
      current = id;
    },
    current() {
      return current;
    },
    async create() {
      current = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      return true;
    },
    remember(info) {
      if (!current) return;
      touchRecent({ id: current, name: info.title, ...info, openedAt: Date.now() });
    },
    unlist: dropRecent,
    async deleteProject(id) {
      await files.remove(await files.keys(projectPrefix(id)));
      dropRecent(id);
      if (current === id) current = null;
    },

    async readAll() {
      if (!current) return null;
      const entries = await files.entries(projectPrefix(current));
      const prefix = projectPrefix(current).length;
      const out: FileMap = {};
      for (const [key, value] of entries) {
        const path = key.slice(prefix);
        if (isOpenedFile(path)) out[path] = asText(value);
      }
      return out[META_FILE] ? out : null;
    },
    async readFiles(paths) {
      const out: FileMap = {};
      for (const path of paths) {
        const value = await readOne(path);
        if (value !== null) out[path] = asText(value);
      }
      return out;
    },
    async write(written, removed) {
      const id = need();
      for (const [path, text] of Object.entries(written)) await files.put(keyOf(id, path), text);
      await files.remove(removed.map((path) => keyOf(id, path)));
    },

    async writeMedia(name, data) {
      await files.put(keyOf(need(), `${MEDIA_DIR}/${name}`), data);
    },
    async mediaUrl(name) {
      const value = await readOne(`${MEDIA_DIR}/${name}`);
      return value === null ? null : URL.createObjectURL(new Blob([asBytes(value) as BlobPart], { type: mimeOf(name) }));
    },
    async readMedia(name) {
      const value = await readOne(`${MEDIA_DIR}/${name}`);
      return value === null ? null : asBytes(value);
    },

    async readVersions(cardId) {
      if (!current || !isVersionOwner(cardId)) return {};
      const prefix = projectPrefix(current) + `${SCENE_VERSIONS_DIR}/${cardId}/`;
      const out: Record<string, string> = {};
      for (const [key, value] of await files.entries(prefix)) {
        const name = key.slice(prefix.length);
        if (isVersionName(name)) out[name] = asText(value);
      }
      return out;
    },
    async writeVersion(cardId, name, text) {
      if (!isVersionOwner(cardId) || !isVersionName(name)) throw new Error("Version refusée");
      await files.put(keyOf(need(), `${SCENE_VERSIONS_DIR}/${cardId}/${name}`), text);
    },
    async deleteVersion(cardId, name) {
      if (!current || !isVersionOwner(cardId) || !isVersionName(name)) return;
      await files.remove([keyOf(current, `${SCENE_VERSIONS_DIR}/${cardId}/${name}`)]);
    },
  };
  return storage;
}

export const webLocalStorage: Storage = makeWebLocalStorage();
