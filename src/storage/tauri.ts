// Stockage sur disque via Tauri.
// - Ordinateur : chaque projet est un dossier choisi par l'auteur (la liste des projets ouverts est mémorisée).
// - Mobile : iOS et Android n'offrent pas de vrai sélecteur de dossier, chaque projet a son dossier dans
//   projets/ : le conteneur iCloud de l'app sur iPhone et iPad (synchronisé avec le Mac), sinon Documents.
// Dans les deux cas : cosmos.json + cartes/*.md (+ scenario.fountain), exactement le même format.

import { rootCopy, syncServiceOfPath } from "../serviceCopies";
import { open, save } from "@tauri-apps/plugin-dialog";
import { exists, mkdir, readDir, readFile, readTextFile, remove, rename, watch, writeFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { appDataDir, dirname, documentDir, homeDir, join } from "@tauri-apps/api/path";
import { invoke } from "@tauri-apps/api/core";
import type { Storage } from "./index";
import { COPIES_DIR, JOURNAL_FILE, MEDIA_DIR, META_FILE, SCREENPLAY_FILE, TEXT_DIRS, VERSIONS_DIR, TEMP_SUFFIX, isConflictCopy, isTempFile, tempPath, type FileMap } from "./paths";
import { IMAGE_EXTENSIONS, isDocumentName, isMediaName, mimeOf } from "../media";
import { BACKUPS_DIR, BACKUP_INFO_FILE, BACKUP_MEDIA_DIR, backupInfoFile, backupKey, isBackupKey, isBackupName, readBackupInfo } from "../backups";
import { isAppleKeyboard, isMobileOS } from "../platform";
import type { ScrivenerSource } from "../import/scrivener";
import { getT } from "../i18n";
import { MISSING_FOLDER, classifySaveError } from "../saveErrors";
import { byRecency, dropRecent, readRecents, touchRecent } from "./recents";
import { LOCK_DIR } from "../lock";
import { SCENE_VERSIONS_DIR, isVersionName, isVersionOwner } from "../versions";
import { downloadProgress, reportLoad } from "../loadProgress";
import { freeName, macIcloudState, strayFolders } from "./icloudFolders";

/** D'avant l'écran d'accueil : le seul dossier mémorisé. Il rejoint la liste des projets. */
const LAST_FOLDER_KEY = "cosmos:dernier-dossier";
const MOBILE_DIR = "projets";
/** Fichiers lus en même temps à l'ouverture d'un projet. */
const READ_PARALLEL = 16;
const mobile = isMobileOS();
const macOS = !mobile && typeof navigator !== "undefined" && /Mac/.test(navigator.platform || navigator.userAgent);

/** Projet sélectionné : chemin du dossier (ordinateur) ou nom du dossier privé (mobile). */
let current: string | null = null;

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** iCloud Drive (iPhone et iPad) : le choix de l'auteur, activé par défaut dès que le conteneur iCloud existe. */
const ICLOUD_KEY = "cosmos:icloud";
/** iCloud a déjà servi sur cet appareil : s'il disparaît, ses projets ne s'affichent plus (on le signale). */
const ICLOUD_SEEN_KEY = "cosmos:icloud-vu";
/** Repères iCloud vus à la dernière lecture du projet (voir `pending`), avec le projet sélectionné à ce moment. */
let pendingPaths: { key: string | null; paths: string[] } | null = null;
/**
 * Écrit un fichier sans jamais le laisser à moitié : d'abord un temporaire à côté (même dossier, donc même volume, et
 * dans le même droit d'accès), puis renommé sur le nom final. Le renommage passe par `std::fs::rename` (plugin fs) : il
 * remplace le fichier existant, aussi sous Windows (MoveFileEx avec remplacement). Une coupure pendant l'écriture ne
 * laisse donc que le temporaire, ignoré à la lecture. Repli si le temporaire ne s'écrit pas (sauf disque plein, où
 * l'écriture directe tronquerait le vrai fichier) ou ne se renomme pas (fichier tenu par un antivirus, un service de
 * synchronisation) : écriture directe comme avant. Si le repli échoue aussi, c'est la première erreur du système qui
 * remonte, pour `classifySaveError`.
 */
export async function writeSafely(path: string, write: (target: string) => Promise<void>) {
  const temp = tempPath(path);
  try {
    await write(temp);
  } catch (err) {
    await remove(temp).catch(() => {});
    if (classifySaveError(err) === "full") throw err;
    await write(path).catch(() => {
      throw err;
    });
    return;
  }
  try {
    await rename(temp, path);
  } catch (err) {
    await write(path).catch(() => {
      throw err;
    });
    await remove(temp).catch(() => {});
  }
}

const writeText = (path: string, text: string) => writeSafely(path, (target) => writeTextFile(target, text));

/** « .nom.md.icloud » → « nom.md » (fichier iCloud pas encore téléchargé), sinon null. */
export const icloudPlaceholder = (name: string): string | null =>
  name.startsWith(".") && name.endsWith(".icloud") && name.length > ".icloud".length + 1 ? name.slice(1, -".icloud".length) : null;
let icloudDocs: string | null | undefined;

/**
 * Le dossier contient-il le repère iCloud « .nom.icloud » ? On lit le dossier au lieu de tester le repère :
 * le plugin fs refuse tout chemin dont un élément commence par un point (`requireLiteralLeadingDot`), et
 * `exists` levait alors une erreur qui faisait échouer l'ouverture des romans (1.7.2).
 */
async function hasPlaceholder(dir: string, name: string): Promise<boolean> {
  try {
    return (await readDir(dir)).some((entry) => entry.name === `.${name}.icloud`);
  } catch {
    return false;
  }
}

/** Dossier Documents du conteneur iCloud de l'app, ou null (hors iOS, session iCloud absente, droit non accordé). */
async function icloudDir(): Promise<string | null> {
  if (!mobile) return null;
  if (icloudDocs === undefined) {
    try {
      icloudDocs = await invoke<string | null>("icloud_container");
    } catch {
      icloudDocs = null;
    }
    try {
      if (icloudDocs) localStorage.setItem(ICLOUD_SEEN_KEY, "1");
    } catch {
      /* sans effet */
    }
  }
  return icloudDocs;
}

function icloudWanted() {
  try {
    return localStorage.getItem(ICLOUD_KEY) !== "0";
  } catch {
    return true;
  }
}

async function activeIcloud() {
  return icloudWanted() ? icloudDir() : null;
}

/**
 * Dossier cloud (iPhone et iPad) : l'auteur choisit dans l'app Fichiers un dossier de OneDrive, Dropbox, Drive ou iCloud Drive.
 * On garde son nom et un signet (accès durable accordé par iOS) ; ses sous-dossiers sont les projets.
 */
const CLOUD_KEY = "cosmos:dossier-cloud";
/** Identifiant du projet quand le dossier cloud choisi est lui-même un projet (il contient cosmos.json). */
const CLOUD_SELF = "@dossier";
interface CloudFolder {
  path: string;
  bookmark: string;
}
let cloudCache: { path: string; name: string } | null | undefined;

function savedCloud(): { name: string; bookmark: string } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(CLOUD_KEY) ?? "null") as { name?: unknown; bookmark?: unknown } | null;
    return raw && typeof raw.name === "string" && typeof raw.bookmark === "string" ? { name: raw.name, bookmark: raw.bookmark } : null;
  } catch {
    return null;
  }
}

/** Chemin du dossier cloud choisi (accès rouvert par son signet), ou null s'il n'y en a pas ou s'il n'est plus accessible. */
async function cloudRoot(): Promise<string | null> {
  if (!mobile) return null;
  if (cloudCache === undefined) {
    const saved = savedCloud();
    cloudCache = null;
    if (saved) {
      try {
        const folder = await invoke<CloudFolder | null>("cloud_restore", { bookmark: saved.bookmark });
        if (folder) {
          cloudCache = { path: folder.path, name: saved.name };
          localStorage.setItem(CLOUD_KEY, JSON.stringify({ name: saved.name, bookmark: folder.bookmark }));
        }
      } catch {
        cloudCache = null;
      }
    }
  }
  return cloudCache?.path ?? null;
}

/**
 * Mobile : les projets vivent dans le conteneur iCloud de l'app (synchronisés, visibles dans Fichiers sous
 * iCloud Drive > MondoWrite) ou, sans iCloud, dans Documents/projets (Fichiers, « Sur mon iPad »).
 */
async function mobileRoot() {
  const chosen = await cloudRoot();
  if (chosen) return chosen;
  const cloud = await activeIcloud();
  return join(cloud ?? (await documentDir()), MOBILE_DIR);
}

/**
 * Les fichiers iCloud pas encore téléchargés sont des repères « .nom.icloud » : on demande leur téléchargement. Sur
 * iPhone et iPad dans le conteneur de l'app ; sur Mac aussi quand le dossier cloud est celui de l'iPhone (le système ne
 * répond que si l'app porte le droit iCloud, et rien n'est parcouru hors du conteneur).
 */
/** Projet Scrivener choisi sur le disque (le .scriv ou son .scrivx), lu sans être modifié : seuls classeur,
 *  textes et médias. Lance « scrivener-unreadable » si rien n'est lisible. */
async function readScrivenerAt(path: string): Promise<ScrivenerSource> {
  const { isScrivenerEntry, readScrivenerSource, readScrivenerZip } = await import("../import/scrivener");
  const root = /\.scrivx$/i.test(path) ? await dirname(path) : path;
  // Le dialogue n'autorise que le chemin choisi : on ouvre la lecture du dossier .scriv (hors du dossier personnel,
  // un disque externe par exemple), et l'on fait venir d'iCloud ce qui n'est pas encore sur l'appareil.
  if (/\.scriv$/i.test(root)) await invoke("allow_scriv", { path: root }).catch(() => false);
  // Un .scriv qui n'est pas un dossier est un projet zippé puis renommé (téléchargé depuis iCloud.com ou Dropbox,
  // envoyé par courriel) : on le lit comme un .zip (cas réel, 1.14.0).
  if (/\.scriv$/i.test(root) && !(await readDir(root).then(() => true, () => false))) {
    const source = await readScrivenerZip(await readFile(root)).catch(() => null);
    if (source && source !== "not-scrivener") return source;
    throw new Error("scrivener-unreadable");
  }
  await ensureDownloaded(root);
  const prefix = `${baseName(root)}/`;
  let failed = "";
  const files = new Map<string, Uint8Array>();
  const take = async (dir: string, rel: string) => {
    const entries = await readDir(dir).catch((err) => {
      if (!rel) failed = String(err);
      return [];
    });
    const wanted = entries.filter((e) => e.isFile && isScrivenerEntry(`${prefix}${rel}${e.name}`));
    for (let i = 0; i < wanted.length; i += READ_PARALLEL) {
      await Promise.all(wanted.slice(i, i + READ_PARALLEL).map(async (e) => files.set(`${prefix}${rel}${e.name}`, await readFile(await join(dir, e.name)))));
    }
    return entries;
  };
  await take(root, "");
  const filesDir = await join(root, "Files");
  await take(filesDir, "Files/");
  const data = await join(filesDir, "Data");
  for (const entry of await readDir(data).catch(() => [])) if (entry.isDirectory) await take(await join(data, entry.name), `Files/Data/${entry.name}/`);
  await take(await join(filesDir, "Docs"), "Files/Docs/");
  // Instantanés : un dossier par document (<UUID>.snapshots), repris en versions des scènes.
  const shots = await join(root, "Snapshots");
  for (const entry of await readDir(shots).catch(() => [])) if (entry.isDirectory && entry.name.endsWith(".snapshots")) await take(await join(shots, entry.name), `Snapshots/${entry.name}/`);
  const source = readScrivenerSource(files);
  // Rien de lisible : on le dit (et la cause pour « Signaler un bug »), l'app propose alors la voie du .zip.
  if (!source) {
    console.error(`Scrivener : ${root} illisible (${files.size} fichiers lus${failed ? `, ${failed}` : ""})`);
    throw new Error("scrivener-unreadable");
  }
  return source;
}

async function ensureDownloaded(dir: string) {
  // Sur Mac, aussi un projet rangé ailleurs dans iCloud Drive : « Optimiser le stockage du Mac » retire de l'appareil
  // les fichiers peu ouverts, qui restaient sinon des repères (1.7.2).
  if (mobile ? (await cloudRoot()) || !(await activeIcloud()) : !macIcloudOn() && !plainPath(dir).includes("/Mobile Documents/")) return;
  try {
    let first = 0;
    for (let i = 0; i < 12; i++) {
      const pending = await invoke<number>("icloud_download", { dir });
      if (!pending) return;
      first = Math.max(first, pending);
      const { done, total } = downloadProgress(first, pending);
      reportLoad("download", done, total);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } catch {
    // Le téléchargement continue en arrière-plan : on lit ce qui est déjà là.
  }
}

/** Anciens emplacements (espace privé, Documents quand iCloud est actif) : on déplace les projets vers le dossier actuel. */
async function migratePrivateProjects() {
  try {
    if (await cloudRoot()) return;
    const root = await mobileRoot();
    const sources = [await join(await appDataDir(), MOBILE_DIR), await join(await documentDir(), MOBILE_DIR)];
    for (const old of sources) {
      if (old === root || !(await exists(old))) continue;
      await mkdir(root, { recursive: true });
      for (const entry of await readDir(old)) {
        if (!entry.isDirectory) continue;
        const target = await join(root, entry.name);
        if (!(await exists(target))) await rename(await join(old, entry.name), target);
      }
    }
  } catch {
    // Impossible de déplacer : les projets restent à leur place d'origine.
  }
}

/** Un dossier est un projet s'il contient cosmos.json (ou son repère iCloud, pas encore téléchargé). */
/**
 * Dossier iCloud de l'app et dossier de ses projets, quand les projets y sont rangés (iPhone et iPad sans dossier cloud
 * choisi ; Mac dont le dossier cloud est celui de l'iPhone). Sinon null.
 */
async function icloudBase(): Promise<{ docs: string; projects: string } | null> {
  try {
    if (mobile) {
      if (await cloudRoot()) return null;
      const docs = await activeIcloud();
      return docs ? { docs, projects: await join(docs, MOBILE_DIR) } : null;
    }
    return macIcloudOn() ? { docs: await macIcloudDocs(), projects: await macIcloudProjects() } : null;
  } catch {
    return null;
  }
}

/** Doublons de `projets` créés par iCloud (« projets 2 »…), chemins complets. */
async function strayDirs(docs: string): Promise<string[]> {
  try {
    const names = (await readDir(docs)).filter((e) => e.isDirectory).map((e) => e.name);
    return Promise.all(strayFolders(names, MOBILE_DIR).map((n) => join(docs, n)));
  } catch {
    return [];
  }
}

async function isProjectDir(dir: string) {
  try {
    return (await exists(await join(dir, META_FILE))) || (await hasPlaceholder(dir, META_FILE));
  } catch {
    return false;
  }
}

async function projectFolder(): Promise<string | null> {
  if (!current) return null;
  if (!mobile) return current;
  return current === CLOUD_SELF ? mobileRoot() : join(await mobileRoot(), current);
}

function adoptLegacyFolder() {
  try {
    const path = localStorage.getItem(LAST_FOLDER_KEY);
    if (!path) return;
    if (!readRecents().some((e) => e.id === path)) touchRecent({ id: path, name: baseName(path), openedAt: 0 });
    localStorage.removeItem(LAST_FOLDER_KEY);
  } catch {
    /* rien à reprendre */
  }
}

/** Chemin d'un fichier de markdown/ (relatif, avec des « / ») dans le dossier du projet. */
async function copyPath(name: string): Promise<string | null> {
  const dir = await projectFolder();
  return dir ? join(dir, COPIES_DIR, ...name.split("/")) : null;
}

/**
 * Mac : le conteneur iCloud de l'app (le même que sur iPhone et iPad) est proposé en premier dans le sélecteur de dossier,
 * puis un dossier Dropbox. Un projet placé là se synchronise avec les autres appareils. Sans l'un ni l'autre : le choix du système.
 */
async function syncFolderHint(): Promise<string | undefined> {
  try {
    const home = await homeDir();
    for (const rel of [`${MAC_ICLOUD}/${MOBILE_DIR}`, MAC_ICLOUD, "Library/CloudStorage/Dropbox", "Dropbox"]) {
      const path = await join(home, ...rel.split("/"));
      if (await exists(path)) return path;
    }
  } catch {
    /* pas de dossier proposé */
  }
  return undefined;
}

/**
 * Ordinateur : un dossier cloud (iCloud Drive, Dropbox, OneDrive…) choisi une fois. Un nouveau projet y est créé tout seul,
 * dans un sous-dossier, et ses sous-dossiers qui contiennent un projet apparaissent à l'accueil. Le service de synchronisation
 * du système fait le reste. (Le choix du dossier reste autorisé d'un lancement à l'autre par le plugin persisted-scope.)
 */
const DESKTOP_CLOUD_KEY = "cosmos:dossier-cloud-pc";

/** Projets iCloud vus du Mac : le dossier où l'iPhone et l'iPad les rangent (conteneur de l'app, Documents/projets). */
const MAC_ICLOUD = "Library/Mobile Documents/iCloud~app~cosmos~ecriture/Documents";
const MAC_ICLOUD_OFF = "cosmos:icloud-pc-off";
const MAC_ICLOUD_NAME = "iCloud Drive";

let macContainer: string | null | undefined;

/**
 * Dossier Documents du conteneur iCloud vu du Mac. Demandé d'abord au système (`icloud_container`) : une app signée avec
 * le droit iCloud fait ainsi connaître son conteneur au service iCloud, qui le télécharge dans chaque session (sans
 * cela, un Mac ne recevait pas les projets créés sur l'iPhone). Sans ce droit (version de dev, Release sans profil),
 * le système ne répond rien et l'on prend le chemin habituel sous ~/Library/Mobile Documents.
 */
async function macIcloudDocs() {
  if (macContainer === undefined) {
    try {
      macContainer = await invoke<string | null>("icloud_container");
    } catch {
      macContainer = null;
    }
  }
  return macContainer ?? join(await homeDir(), ...MAC_ICLOUD.split("/"));
}

async function macIcloudProjects() {
  return join(await macIcloudDocs(), MOBILE_DIR);
}

/** Chemin sans « \\ » ni « / » final, pour comparer deux chemins. */
const plainPath = (path: string) => path.replace(/\\/g, "/").replace(/\/+$/, "");

/** Le dossier cloud de l'ordinateur est celui des projets iCloud (case cochée, ou dossier choisi à la main). */
function macIcloudOn() {
  const path = desktopCloud()?.path;
  if (!path) return false;
  const plain = plainPath(path);
  return plain.endsWith(MAC_ICLOUD) || plain.endsWith(`${MAC_ICLOUD}/${MOBILE_DIR}`);
}

function setDesktopCloud(path: string, name: string) {
  localStorage.setItem(DESKTOP_CLOUD_KEY, JSON.stringify({ path, name }));
}

/**
 * Mac : si le conteneur iCloud de l'app existe (iCloud Drive actif, un autre appareil l'a créé) et que l'auteur n'a pas
 * choisi autre chose ni quitté la synchronisation, ses projets deviennent le dossier cloud par défaut : ceux de l'iPhone
 * et de l'iPad apparaissent à l'accueil, et un nouveau projet y est créé. Le dossier `projets` n'est jamais créé ici :
 * s'il n'est pas encore arrivé, le créer vide ferait un doublon que iCloud renomme (« projets 2 », icloudFolders.ts).
 * Il naît avec le premier projet créé sur ce Mac, ou arrive de l'iPhone.
 */
async function adoptMacIcloud() {
  if (mobile) return;
  try {
    const projects = await macIcloudProjects();
    // Dossier Documents du conteneur (premier essai, ou choisi à la main) : les projets de l’iPhone sont dans projets/.
    const chosen = desktopCloud()?.path;
    if (chosen && plainPath(chosen).endsWith(MAC_ICLOUD)) setDesktopCloud(projects, MAC_ICLOUD_NAME);
    if (desktopCloud() || localStorage.getItem(MAC_ICLOUD_OFF) === "1") return;
    if (!(await exists(await macIcloudDocs()))) return;
    setDesktopCloud(projects, MAC_ICLOUD_NAME);
  } catch {
    /* pas de conteneur iCloud sur cet ordinateur */
  }
}

/** Ce que MondoWrite écrit dans un dossier projet (fichiers et dossiers, copies de conflit et repères iCloud compris). */
const PROJECT_DIRS = new Set([...TEXT_DIRS, MEDIA_DIR, COPIES_DIR, LOCK_DIR, SCENE_VERSIONS_DIR]);
/** Fichiers que le système pose seul dans un dossier (Mac, Windows) : ils n'empêchent pas de retirer un dossier vide. */
const SYSTEM_JUNK = new Set([".DS_Store", "Thumbs.db", "desktop.ini", ".localized"]);

/** Repère d'un fichier iCloud pas encore téléchargé sur cet appareil (« .nom.icloud »). */
const isPlaceholder = (name: string) => name.startsWith(".") && name.endsWith(".icloud");

function isProjectEntry(name: string) {
  const shown = name.startsWith(".") && name.endsWith(".icloud") ? name.slice(1, -".icloud".length) : name;
  // Temporaire d'écriture laissé par une coupure (« cosmos.json.mondowrite-tmp ») : il part avec le projet.
  const plain = isTempFile(shown) ? shown.slice(0, -TEMP_SUFFIX.length) : shown;
  return PROJECT_DIRS.has(plain) || plain === META_FILE || plain === SCREENPLAY_FILE || plain === JOURNAL_FILE || (isConflictCopy(plain) && (plain.startsWith("cosmos") || plain.startsWith("scenario") || plain.startsWith("ia-journal"))) || !!rootCopy(plain, [META_FILE, SCREENPLAY_FILE]);
}

function desktopCloud(): { path: string; name: string } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DESKTOP_CLOUD_KEY) ?? "null") as { path?: unknown; name?: unknown } | null;
    return raw && typeof raw.path === "string" && typeof raw.name === "string" ? { path: raw.path, name: raw.name } : null;
  } catch {
    return null;
  }
}

/** Noms que Windows refuse pour un dossier (CON, NUL, COM1…), quelle que soit la casse. */
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** Nom de dossier sûr, tiré d'un titre : ni séparateur, ni point, ni nom réservé de Windows. */
const folderSlug = (title: string) => {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 _-]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 50)
    .trim();
  return RESERVED.test(slug) ? `${slug} projet` : slug;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Dossier des sauvegardes d'un projet (#14), dans le dossier privé de l'app (jamais dans celui du projet, qui peut
 * être synchronisé, déplacé ou effacé). La clé est vérifiée : jamais de chemin venu d'ailleurs.
 */
async function backupFolder(key: string): Promise<string> {
  if (!isBackupKey(key)) throw new Error("Sauvegarde refusée");
  return join(await appDataDir(), BACKUPS_DIR, key);
}
const isBackupMedia = (name: string) => isMediaName(name) || isDocumentName(name);

/** iPhone et iPad (pas Android) : le dialogue d'enregistrement y marche autrement (voir `exportOnIos`). */
const isIOS = () => isMobileOS() && !/Android/i.test(navigator.userAgent);

/**
 * Enregistrer un export sur iPhone ou iPad (novembre 2026). Le dialogue de Tauri n'y choisit pas un chemin :
 * il fait copier par iOS (« Exporter vers Fichiers ») le fichier `Documents/<nom>` de l'app, qu'il crée vide
 * s'il n'existe pas, et rend un chemin hors de l'app où l'on ne peut plus écrire. Le fichier exporté était
 * donc vide. On écrit le vrai contenu à cette place AVANT d'ouvrir le dialogue, puis on le retire.
 */
async function exportOnIos(file: { name: string; data: Uint8Array }): Promise<boolean> {
  // Un nom de fichier seul : jamais de dossier (le plugin ne garde que le dernier élément du chemin).
  const name = file.name.replace(/[\\/:]/g, "-").replace(/^\.+/, "") || "MondoWrite";
  const staged = await join(await documentDir(), name);
  await writeFile(staged, file.data);
  try {
    const path = await save({ defaultPath: name });
    return Boolean(path);
  } finally {
    await remove(staged).catch(() => undefined);
  }
}

export const tauriStorage: Storage = {
  locks: {
    async read() {
      const dir = await projectFolder();
      const out: FileMap = {};
      if (!dir) return out;
      const folder = await join(dir, LOCK_DIR);
      if (!(await exists(folder))) return out;
      for (const entry of await readDir(folder)) {
        if (entry.isFile && entry.name.endsWith(".json")) out[entry.name] = await readTextFile(await join(folder, entry.name));
      }
      return out;
    },
    async write(path, text) {
      const dir = await projectFolder();
      if (!dir || !(await exists(dir))) return;
      await mkdir(await join(dir, LOCK_DIR), { recursive: true });
      await writeTextFile(await join(dir, ...path.split("/")), text);
    },
    async remove(path) {
      const dir = await projectFolder();
      if (!dir) return;
      const full = await join(dir, ...path.split("/"));
      if (await exists(full)) await remove(full);
    },
  },
  copies: {
    key: () => current,
    async read(names) {
      const out: FileMap = {};
      for (const name of names) {
        const path = await copyPath(name);
        if (path && (await exists(path))) out[name] = await readTextFile(path);
      }
      return out;
    },
    async write(files, removed) {
      for (const [name, content] of Object.entries(files)) {
        const path = await copyPath(name);
        if (!path) throw new Error("Aucun dossier projet choisi");
        const parent = await copyPath(name.split("/").slice(0, -1).join("/"));
        if (parent) await mkdir(parent, { recursive: true });
        await writeText(path, content);
      }
      for (const name of removed) {
        const path = await copyPath(name);
        if (path && (await exists(path))) await remove(path);
      }
    },
    async versions() {
      const dir = await copyPath(VERSIONS_DIR);
      if (!dir || !(await exists(dir))) return [];
      return (await readDir(dir)).filter((e) => e.isDirectory && DAY.test(e.name)).map((e) => e.name);
    },
    async removeVersions(days) {
      for (const day of days.filter((d) => DAY.test(d))) {
        const path = await copyPath(`${VERSIONS_DIR}/${day}`);
        if (path && (await exists(path))) await remove(path, { recursive: true });
      }
    },
  },

  backups: {
    key: () => (current ? backupKey(current) : null),
    async list() {
      const root = await join(await appDataDir(), BACKUPS_DIR);
      if (!(await exists(root))) return [];
      const out: { key: string; info: ReturnType<typeof readBackupInfo>; names: string[] }[] = [];
      for (const entry of await readDir(root)) {
        if (!entry.isDirectory || !isBackupKey(entry.name)) continue;
        const folder = await join(root, entry.name);
        const files = await readDir(folder);
        const names = files.filter((f) => f.isFile && isBackupName(f.name)).map((f) => f.name);
        if (names.length === 0) continue;
        const infoPath = await join(folder, BACKUP_INFO_FILE);
        const info = (await exists(infoPath)) ? readBackupInfo(await readTextFile(infoPath).catch(() => null)) : null;
        out.push({ key: entry.name, info, names });
      }
      return out;
    },
    async write(key, name, zip, info, medias) {
      if (!isBackupName(name)) throw new Error("Sauvegarde refusée");
      const folder = await backupFolder(key);
      await mkdir(folder, { recursive: true });
      await writeSafely(await join(folder, name), (target) => writeFile(target, zip));
      await writeSafely(await join(folder, BACKUP_INFO_FILE), (target) => writeTextFile(target, backupInfoFile(info)));
      // Images : copiées une fois pour toutes (l'app ne supprime jamais un fichier de medias/).
      const kept = await join(folder, BACKUP_MEDIA_DIR);
      const dir = await projectFolder();
      if (!dir) return;
      let made = false;
      for (const media of medias.filter(isBackupMedia)) {
        const target = await join(kept, media);
        if (await exists(target)) continue;
        const source = await join(dir, MEDIA_DIR, media);
        if (!(await exists(source))) continue;
        if (!made) await mkdir(kept, { recursive: true });
        made = true;
        await writeSafely(target, async (path) => writeFile(path, await readFile(source)));
      }
    },
    async read(key, name) {
      if (!isBackupName(name)) throw new Error("Sauvegarde refusée");
      return readFile(await join(await backupFolder(key), name));
    },
    async readMedia(key, name) {
      if (!isBackupMedia(name)) return null;
      const path = await join(await backupFolder(key), BACKUP_MEDIA_DIR, name);
      return (await exists(path)) ? readFile(path) : null;
    },
    async remove(key, names) {
      const folder = await backupFolder(key);
      for (const name of names.filter(isBackupName)) {
        const path = await join(folder, name);
        if (await exists(path)) await remove(path);
      }
    },
    async removeAll(key) {
      // Clé vérifiée par backupFolder : jamais un autre dossier que celui des sauvegardes de ce projet.
      const folder = await backupFolder(key);
      if (await exists(folder)) await remove(folder, { recursive: true });
    },
  },

  kind: "tauri",
  // Mac seulement côté ordinateur : iCloud n'a pas de dossier d'app sous Windows ni Linux (là, un dossier cloud).
  icloud: !mobile && !macOS
    ? undefined
    : !mobile
    ? {
        // Mac : la case des Réglages pointe le dossier cloud sur les projets iCloud (ou le quitte).
        available: async () => {
          try {
            return await exists(await macIcloudDocs());
          } catch {
            return false;
          }
        },
        enabled: () => macIcloudOn(),
        async set(on) {
          try {
            if (on) {
              const projects = await macIcloudProjects();
              await mkdir(projects, { recursive: true });
              setDesktopCloud(projects, MAC_ICLOUD_NAME);
              localStorage.removeItem(MAC_ICLOUD_OFF);
            } else {
              if (macIcloudOn()) localStorage.removeItem(DESKTOP_CLOUD_KEY);
              localStorage.setItem(MAC_ICLOUD_OFF, "1");
            }
          } catch {
            /* le choix vaut pour la session */
          }
        },
      }
    : {
        available: async () => (await icloudDir()) !== null,
        enabled: () => icloudWanted(),
        async set(on) {
          try {
            localStorage.setItem(ICLOUD_KEY, on ? "1" : "0");
          } catch {
            /* le choix vaut pour la session */
          }
          if (on) await migratePrivateProjects();
        },
      },
  canPickFolder: !mobile,
  canImportZip: true,
  cloud: !mobile
    ? {
        // Le dossier des projets iCloud s'appelle « projets » : on l'annonce comme iCloud Drive.
        name: () => (macIcloudOn() ? MAC_ICLOUD_NAME : (desktopCloud()?.name ?? null)),
        async pick() {
          const chosen = await open({ directory: true, recursive: true, title: getT().dialog.pickCloudFolder, defaultPath: await syncFolderHint() });
          if (typeof chosen !== "string") return false;
          localStorage.setItem(DESKTOP_CLOUD_KEY, JSON.stringify({ path: chosen, name: baseName(chosen) }));
          try {
            localStorage.removeItem(MAC_ICLOUD_OFF);
          } catch {
            /* sans effet */
          }
          return true;
        },
        clear() {
          try {
            localStorage.removeItem(DESKTOP_CLOUD_KEY);
            localStorage.setItem(MAC_ICLOUD_OFF, "1");
          } catch {
            /* rien à effacer */
          }
        },
      }
    : {
        name: () => cloudCache?.name ?? savedCloud()?.name ?? null,
        async pick() {
          let folder: CloudFolder | null = null;
          try {
            folder = await invoke<CloudFolder | null>("cloud_pick_folder");
          } catch (err) {
            console.error(err);
          }
          if (!folder) return false;
          const name = baseName(folder.path);
          // Les projets de l'ancien dossier cloud n'ont plus de sens : leurs noms désignaient ses sous-dossiers.
          for (const e of readRecents()) if (e.cloud || e.id === CLOUD_SELF) dropRecent(e.id);
          localStorage.setItem(CLOUD_KEY, JSON.stringify({ name, bookmark: folder.bookmark }));
          cloudCache = { path: folder.path, name };
          current = null;
          return true;
        },
        clear() {
          try {
            localStorage.removeItem(CLOUD_KEY);
          } catch {
            /* rien à effacer */
          }
          cloudCache = null;
          current = null;
        },
      },
  async cloudIssue() {
    try {
      if (mobile) {
        if (savedCloud() && !(await cloudRoot())) return "folder";
        if (!savedCloud() && icloudWanted() && localStorage.getItem(ICLOUD_SEEN_KEY) === "1" && (await icloudDir()) === null) return "icloud";
        return null;
      }
      const cloud = desktopCloud();
      if (!cloud || (await exists(cloud.path).catch(() => true))) return null;
      if (!macIcloudOn()) return "folder";
      // Dossier iCloud de l'app présent, projets pas encore arrivés : on attend, sans rien créer.
      return macIcloudState(await exists(await macIcloudDocs()).catch(() => false), false) === "waiting" ? "waiting" : "icloud";
    } catch {
      return null;
    }
  },
  async strayProjects() {
    const base = await icloudBase();
    if (!base) return 0;
    let count = 0;
    for (const dir of await strayDirs(base.docs)) for (const entry of await readDir(dir).catch(() => [])) if (entry.isDirectory && (await isProjectDir(await join(dir, entry.name)))) count++;
    return count;
  },
  async gatherStray() {
    const base = await icloudBase();
    if (!base) return 0;
    // Geste de l'auteur : le dossier des projets peut naître ici (les projets du doublon y entrent aussitôt).
    await mkdir(base.projects, { recursive: true });
    const taken = new Set((await readDir(base.projects)).map((e) => e.name));
    let moved = 0;
    for (const dir of await strayDirs(base.docs)) {
      for (const entry of await readDir(dir).catch(() => [])) {
        const from = await join(dir, entry.name);
        if (!entry.isDirectory || !(await isProjectDir(from))) continue;
        const name = freeName(entry.name, taken);
        try {
          await rename(from, await join(base.projects, name));
          taken.add(name);
          moved++;
        } catch {
          // Ce projet reste dans le doublon : rien n'est perdu, l'accueil le signale encore.
        }
      }
    }
    return moved;
  },
  location: () => (mobile || !current ? null : baseName(current)),
  // iCloud Drive range ses dossiers sous « Mobile Documents » (Mac comme iPhone) ; sur mobile sans dossier choisi,
  // les projets sont dans le conteneur iCloud de l'app quand la synchronisation est active.
  // Service qui synchronise le dossier du projet (#132), d'après son chemin : nomme les copies de conflit justement.
  syncService() {
    if (!current) return null;
    if (this.inIcloud?.()) return "icloud";
    return syncServiceOfPath(plainPath(current));
  },
  foreignCloud() {
    // Sur iPhone et iPad, les projets d'un dossier choisi sont tous dans ce dossier ; iCloud se reconnaît à son chemin,
    // les autres services non (leurs fournisseurs de fichiers n'y mettent pas leur nom) : tout le reste est « autre ».
    return mobile && !!current && !!cloudCache && !plainPath(cloudCache.path).includes("/Mobile Documents/");
  },
  inIcloud() {
    if (!current) return false;
    if (!mobile) return plainPath(current).includes("/Mobile Documents/");
    if (cloudCache) return plainPath(cloudCache.path).includes("/Mobile Documents/");
    return icloudWanted() && !!icloudDocs;
  },

  async pickFolder() {
    if (mobile) return true;
    // recursive : sans lui, Tauri n'autorise que les fichiers placés directement dans le dossier,
    // et l'écriture des cartes (sous-dossier cartes/) est refusée hors du dossier personnel.
    const chosen = await open({ directory: true, recursive: true, title: getT().dialog.pickFolder, defaultPath: await syncFolderHint() });
    if (typeof chosen !== "string") return false;
    current = chosen;
    return true;
  },

  forget() {
    current = null;
  },

  async list() {
    if (!mobile) {
      adoptLegacyFolder();
      await adoptMacIcloud();
      const list = readRecents();
      // Dossier cloud : ses sous-dossiers qui contiennent un projet sont proposés, même jamais ouverts ici.
      const cloud = desktopCloud();
      if (cloud) {
        try {
          for (const entry of await readDir(cloud.path)) {
            if (!entry.isDirectory || entry.name.startsWith(".")) continue;
            const path = await join(cloud.path, entry.name);
            if (list.some((e) => e.id === path)) continue;
            // isProjectDir : aussi un projet iCloud dont cosmos.json n'est pas encore téléchargé (repère « .cosmos.json.icloud »).
            if (await isProjectDir(path)) list.push({ id: path, name: entry.name, openedAt: 0 });
          }
          // Un projet du dossier cloud supprimé sur un autre appareil quitte la liste (pas ceux d'un disque débranché ailleurs).
          const root = plainPath(cloud.path);
          for (const e of [...list]) {
            if (plainPath(e.id).startsWith(`${root}/`) && !(await exists(e.id).catch(() => true))) {
              dropRecent(e.id);
              list.splice(list.indexOf(e), 1);
            }
          }
        } catch {
          // Dossier cloud absent ou pas encore synchronisé : on garde la liste mémorisée.
        }
      }
      // Un dossier encore là mais qui n'a plus de projet (supprimé sur une autre machine : le dossier reste quand le
      // Finder y avait laissé un .DS_Store, ou le temps que la synchronisation l'efface) quitte la liste. Un dossier
      // absent reste, hors du dossier cloud : ce peut être un disque débranché. Le projet ouvert reste (pas encore écrit).
      for (const e of [...list]) {
        if (e.id === current) continue;
        if ((await exists(e.id).catch(() => false)) && !(await isProjectDir(e.id))) {
          dropRecent(e.id);
          list.splice(list.indexOf(e), 1);
        }
      }
      return byRecency(list);
    }
    // Mobile : la liste mémorisée, complétée par les dossiers présents (réinstallation, ancien projet unique).
    const list = readRecents();
    await migratePrivateProjects();
    const dir = await mobileRoot();
    // Dossier cloud choisi : seuls ses projets comptent, pas les anciens projets de l'app.
    const cloud = await cloudRoot();
    if (cloud) {
      list.splice(0, list.length, ...list.filter((e) => e.id === CLOUD_SELF || (e.cloud ?? false)));
      if (await exists(await join(dir, META_FILE))) {
        if (!list.some((e) => e.id === CLOUD_SELF)) list.push({ id: CLOUD_SELF, name: cloudCache?.name ?? CLOUD_SELF, openedAt: 0, cloud: true });
      }
    } else {
      list.splice(0, list.length, ...list.filter((e) => e.id !== CLOUD_SELF && !e.cloud));
    }
    // Seuls les sous-dossiers qui sont des projets : jamais cartes/, medias/, verrous/… d'un projet choisi comme dossier.
    if (await exists(dir)) {
      for (const entry of await readDir(dir)) {
        if (!entry.isDirectory || entry.name.startsWith(".") || list.some((e) => e.id === entry.name)) continue;
        if (await isProjectDir(await join(dir, entry.name))) list.push({ id: entry.name, name: entry.name, openedAt: 0, ...(cloud ? { cloud: true } : {}) });
      }
    }
    // Un projet mémorisé dont le dossier a disparu (supprimé sur un autre appareil, ancien emplacement) ou qui n'est
    // pas un projet (sous-dossier listé par une version précédente) quitte la liste. Un nouveau projet pas encore
    // enregistré n'a pas encore de dossier : celui qu'on vient d'ouvrir reste.
    const present: typeof list = [];
    for (const e of list) {
      const path = e.id === CLOUD_SELF ? dir : await join(dir, e.id);
      if (e.id === current || (await isProjectDir(path))) present.push(e);
      else dropRecent(e.id);
    }
    return byRecency(present);
  },
  select(id) {
    current = id;
  },
  current() {
    return current || null;
  },
  async create(name, options) {
    if (!mobile) {
      await adoptMacIcloud();
      const cloud = desktopCloud();
      let root = cloud && (await exists(cloud.path)) ? cloud.path : null;
      // Sans dossier cloud, un projet créé d'office (projet d'exemple) va dans Documents/MondoWrite, sans dialogue.
      if (!root && options?.auto) root = await join(await documentDir(), "MondoWrite");
      if (!root) return this.pickFolder();
      // Le projet y naît dans un sous-dossier qui porte son titre.
      const base = folderSlug(name ?? "") || "Projet";
      let path = await join(root, base);
      for (let i = 2; await exists(path); i++) path = await join(root, `${base} ${i}`);
      await mkdir(path, { recursive: true });
      current = path;
      return true;
    }
    // Le dossier porte le titre du roman ou du scénario ; un doublon reçoit un numéro.
    const root = await mobileRoot();
    const base = folderSlug(name ?? "");
    if (!base) {
      current = `projet-${Date.now().toString(36)}`;
      return true;
    }
    let id = base;
    for (let i = 2; await exists(await join(root, id)); i++) id = `${base} ${i}`;
    current = id;
    return true;
  },
  remember(info) {
    if (!current) return;
    touchRecent({ id: current, name: mobile ? info.title || current : baseName(current), ...info, openedAt: Date.now(), ...(mobile && cloudCache ? { cloud: true } : {}) });
  },
  unlist: dropRecent,
  async deleteProject(id) {
    if (mobile) {
      // Le dossier cloud choisi lui-même n'est jamais effacé : on le quitte depuis l'accueil.
      if (id === CLOUD_SELF || id.includes("/") || id.includes("\\") || id.startsWith(".")) return;
      const path = await join(await mobileRoot(), id);
      // Jamais un dossier qui n'est pas un projet (sécurité : un sous-dossier d'un projet listé par erreur).
      if (await isProjectDir(path)) await remove(path, { recursive: true });
    } else {
      // Ordinateur : le dossier a été choisi par l'auteur et peut contenir autre chose que le projet. On n'efface
      // que ce que MondoWrite y a écrit, puis le dossier s'il est resté vide. Jamais le dossier cloud lui-même.
      const cloud = desktopCloud();
      if (cloud && plainPath(cloud.path) === plainPath(id)) return;
      // Dossier déjà effacé (à la main, ou sur un autre appareil) ou qui n'a plus de projet : rien à effacer, mais le
      // projet quitte la liste. Avant, on s'arrêtait là sans le retirer, et il revenait à chaque fois.
      if (!(await isProjectDir(id))) {
        dropRecent(id);
        if (current === id) current = null;
        return;
      }
      const removeOurs = async () => {
        for (const entry of await readDir(id)) {
          // Un repère iCloud (« .cosmos.json.icloud ») ne se retire pas seul : le plugin fs refuse un nom qui commence
          // par un point, et la suppression s'arrêtait là (projets venus d'un autre appareil, pas encore téléchargés).
          if (!isProjectEntry(entry.name) || isPlaceholder(entry.name)) continue;
          await remove(await join(id, entry.name), entry.isDirectory ? { recursive: true } : undefined);
        }
      };
      await removeOurs();
      // Les fichiers que le système pose seul (Finder, Explorateur) et nos repères iCloud ne gardent pas le dossier :
      // avec un .DS_Store, il restait, et l'autre machine le listait encore. Retiré d'un bloc (le plugin fs refuse un
      // nom qui commence par un point), seulement quand il ne reste que ces fichiers-là.
      const leftover = (e: { name: string; isDirectory: boolean }) => !e.isDirectory && (SYSTEM_JUNK.has(e.name) || (isPlaceholder(e.name) && isProjectEntry(e.name)));
      let left = await readDir(id);
      if (left.every(leftover)) await remove(id, left.length ? { recursive: true } : undefined);
      else if (left.some((e) => isPlaceholder(e.name) && isProjectEntry(e.name))) {
        // Le dossier garde d'autres fichiers de l'auteur : nos repères ne peuvent pas partir avec lui. On demande à
        // iCloud de télécharger les fichiers, puis on les retire comme les autres.
        await ensureDownloaded(id);
        await removeOurs();
        left = await readDir(id);
        // Hors ligne, un repère de cosmos.json resterait et le projet reviendrait dans la liste : on le dit.
        if (left.some((e) => e.name === `.${META_FILE}.icloud`)) throw new Error("icloud: placeholder left");
      }
    }
    dropRecent(id);
    if (current === id) current = null;
  },
  async pickImport(label, extensions) {
    // Un seul choix pour tout ce qui s'importe : manuscrit, scénario, projet MondoWrite (.zip), projet Scrivener.
    // Sur Mac, le .scriv est un paquet que le dialogue montre comme un fichier ; ailleurs c'est un dossier, et l'on
    // choisit le .scrivx qu'il contient. Pas de filtre sur Mac : l'extension « scriv » y devient un type de fichier
    // ordinaire, que le paquet de Scrivener ne satisfait pas (grisé, essai de la 1.14.0). Le choix est vérifié ici.
    const mac = isAppleKeyboard() && !isMobileOS();
    const path = await open({ multiple: false, directory: false, filters: mac ? undefined : [{ name: label, extensions: [...extensions, "scriv", "scrivx"] }] });
    if (typeof path !== "string") return undefined;
    if (!/\.scrivx?$/i.test(path)) {
      const ext = path.split(".").pop()?.toLowerCase() ?? "";
      if (!extensions.includes(ext)) return null;
      return { name: baseName(path), data: await readFile(path) };
    }
    return { scrivener: await readScrivenerAt(path) };
  },
  async pickTextFile(label, extensions) {
    // Le fichier choisi dans le dialogue du système est autorisé en lecture par Tauri.
    const path = await open({ multiple: false, directory: false, filters: [{ name: label, extensions }] });
    if (typeof path !== "string") return null;
    return { name: baseName(path), text: await readTextFile(path) };
  },

  async writeMedia(name, data) {
    const dir = await projectFolder();
    if (!dir) throw new Error("Aucun dossier projet choisi");
    const media = await join(dir, MEDIA_DIR);
    await mkdir(media, { recursive: true });
    const path = await join(media, name);
    await writeSafely(path, (target) => writeFile(target, data));
  },
  async readVersions(cardId) {
    const dir = await projectFolder();
    if (!dir || !isVersionOwner(cardId)) return {};
    const folder = await join(dir, SCENE_VERSIONS_DIR, cardId);
    if (!(await exists(folder))) return {};
    // iCloud : les versions d'un autre appareil ne sont téléchargées qu'à la demande.
    await ensureDownloaded(folder);
    const out: Record<string, string> = {};
    for (const entry of await readDir(folder)) {
      if (!entry.isFile || !isVersionName(entry.name)) continue;
      out[entry.name] = await readTextFile(await join(folder, entry.name));
    }
    return out;
  },
  async writeVersion(cardId, name, text) {
    const dir = await projectFolder();
    if (!dir) throw new Error("Aucun dossier projet choisi");
    if (!isVersionOwner(cardId) || !isVersionName(name)) throw new Error("Version refusée");
    const folder = await join(dir, SCENE_VERSIONS_DIR, cardId);
    await mkdir(folder, { recursive: true });
    await writeText(await join(folder, name), text);
  },
  async deleteVersion(cardId, name) {
    const dir = await projectFolder();
    if (!dir || !isVersionOwner(cardId) || !isVersionName(name)) return;
    const path = await join(dir, SCENE_VERSIONS_DIR, cardId, name);
    if (await exists(path)) await remove(path);
  },
  async mediaUrl(name) {
    const dir = await projectFolder();
    if (!dir) return null;
    const path = await join(dir, MEDIA_DIR, name);
    if (!(await exists(path))) return null;
    return URL.createObjectURL(new Blob([(await readFile(path)) as BlobPart], { type: mimeOf(name) }));
  },
  async readMedia(name) {
    const dir = await projectFolder();
    if (!dir) return null;
    const path = await join(dir, MEDIA_DIR, name);
    return (await exists(path)) ? readFile(path) : null;
  },
  async pickFile(label, extensions) {
    // Comme pour une image : le fichier choisi dans le dialogue est autorisé en lecture par Tauri.
    const path = await open({ multiple: false, directory: false, filters: [{ name: label, extensions }] });
    if (typeof path !== "string") return null;
    return { name: baseName(path), data: await readFile(path) };
  },
  async pickImage(label) {
    const path = await open({ multiple: false, directory: false, filters: [{ name: label, extensions: IMAGE_EXTENSIONS }] });
    if (typeof path !== "string") return null;
    return { name: baseName(path), data: await readFile(path) };
  },

  async pickImages(label) {
    const picked = await open({ multiple: true, directory: false, filters: [{ name: label, extensions: IMAGE_EXTENSIONS }] });
    const paths = Array.isArray(picked) ? picked : typeof picked === "string" ? [picked] : [];
    return Promise.all(paths.map(async (path) => ({ name: baseName(path), data: await readFile(path) })));
  },

  async readAll() {
    // Ce qui a été vu pour un autre projet (ou avant cette lecture) ne vaut plus.
    pendingPaths = null;
    const key = current;
    const dir = await projectFolder();
    if (!dir) return null;
    await ensureDownloaded(dir);
    const placeholders: string[] = [];
    const metaPath = await join(dir, META_FILE);
    if (!(await exists(metaPath))) return null;
    const files: FileMap = { [META_FILE]: await readTextFile(metaPath) };
    // Temporaires d'écriture du dossier du projet (cosmos.json, scenario.fountain) laissés par une coupure.
    // Cartes et manuscrit : un fichier Markdown par carte, dans chacun de ces dossiers. On liste d'abord, pour
    // annoncer l'avancement (un fichier iCloud peut mettre du temps à arriver).
    const paths: [string, string][] = [];
    for (const name of TEXT_DIRS) {
      const folder = await join(dir, name);
      if (!(await exists(folder))) continue;
      // join passe aussi par le système : les chemins se calculent ensemble.
      const entries = await readDir(folder);
      const names = entries.filter((entry) => entry.isFile && entry.name.endsWith(".md") && !isConflictCopy(entry.name) && !isTempFile(entry.name)).map((entry) => entry.name);
      // Pas encore téléchargé (ou retiré de l'appareil par iCloud) : présent, mais illisible pour l'instant.
      for (const entry of entries) {
        const real = icloudPlaceholder(entry.name);
        if (real && real.endsWith(".md") && !isConflictCopy(real) && !names.includes(real)) placeholders.push(`${name}/${real}`);
      }
      const fulls = await Promise.all(names.map((file) => join(folder, file)));
      names.forEach((file, i) => paths.push([`${name}/${file}`, fulls[i]]));
    }
    reportLoad("read", 0, paths.length);
    // Plusieurs lectures à la fois : un aller-retour vers le système par fichier, l'un après l'autre, faisait
    // attendre plusieurs secondes un projet de quelques centaines de cartes. Les clés gardent l'ordre de la liste.
    const texts: string[] = new Array(paths.length);
    let done = 0;
    let next = 0;
    const reader = async () => {
      while (next < paths.length) {
        const i = next++;
        texts[i] = await readTextFile(paths[i][1]);
        reportLoad("read", ++done, paths.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_PARALLEL, paths.length) }, reader));
    paths.forEach(([key], i) => (files[key] = texts[i]));
    const screenplayPath = await join(dir, SCREENPLAY_FILE);
    if (await exists(screenplayPath)) files[SCREENPLAY_FILE] = await readTextFile(screenplayPath);
    else if (await hasPlaceholder(dir, SCREENPLAY_FILE)) placeholders.push(SCREENPLAY_FILE);
    // Journal de l'IA (mode Atelier), à la racine comme le scénario.
    const journalPath = await join(dir, JOURNAL_FILE);
    if (await exists(journalPath)) files[JOURNAL_FILE] = await readTextFile(journalPath);
    else if (await hasPlaceholder(dir, JOURNAL_FILE)) placeholders.push(JOURNAL_FILE);
    // Copies de conflit d'un service de synchronisation à la racine (#132) : lues pour être montrées, jamais comme le projet.
    try {
      for (const entry of await readDir(dir)) {
        if (!entry.isFile || isTempFile(entry.name) || entry.name in files) continue;
        if (rootCopy(entry.name, [META_FILE, SCREENPLAY_FILE])) files[entry.name] = await readTextFile(await join(dir, entry.name));
      }
    } catch (err) {
      console.error(err);
    }
    pendingPaths = { key, paths: placeholders };
    return files;
  },

  pending() {
    // Seulement pour le projet sélectionné : un repère vu dans un autre projet ne doit rien bloquer ici.
    return pendingPaths && pendingPaths.key === current ? pendingPaths.paths : [];
  },

  async write(files, removed) {
    const dir = await projectFolder();
    if (!dir) throw new Error("Aucun dossier projet choisi");
    // Dossier déplacé, renommé ou disque débranché : on ne le recrée pas à moitié (mkdir le ferait), on le signale.
    // Sur mobile, le dossier privé d'un nouveau projet est créé ici.
    if (mobile) await mkdir(dir, { recursive: true });
    else if (!(await exists(dir))) throw new Error(MISSING_FOLDER);
    for (const name of TEXT_DIRS) {
      // Le dossier du manuscrit n'est créé que s'il y a un texte à y écrire.
      if (name === TEXT_DIRS[0] || Object.keys(files).some((path) => path.startsWith(`${name}/`))) await mkdir(await join(dir, name), { recursive: true });
    }
    for (const [path, content] of Object.entries(files)) {
      await writeText(await join(dir, ...path.split("/")), content);
    }
    for (const path of removed) {
      const full = await join(dir, ...path.split("/"));
      if (await exists(full)) await remove(full);
    }
  },

  async readFiles(paths) {
    const dir = await projectFolder();
    if (!dir) return {};
    const out: FileMap = {};
    const key = current;
    const placeholders = new Set(pendingPaths?.key === key ? pendingPaths.paths : []);
    for (const path of paths) {
      const parts = path.split("/");
      const full = await join(dir, ...parts);
      if (await exists(full)) {
        out[path] = await readTextFile(full);
        placeholders.delete(path);
      } else if (await hasPlaceholder(await join(dir, ...parts.slice(0, -1)), parts[parts.length - 1])) placeholders.add(path);
    }
    pendingPaths = { key, paths: [...placeholders] };
    return out;
  },

  async watch(onChange) {
    const dir = await projectFolder();
    if (!dir) return () => {};
    // Mobile : pas de surveillance du système de fichiers ; avec iCloud, on relit régulièrement les changements venus d'un autre appareil.
    if (mobile) {
      if (!(await cloudRoot()) && !(await activeIcloud())) return () => {};
      const timer = setInterval(() => {
        if (document.visibilityState === "visible") onChange();
      }, 20000);
      return () => clearInterval(timer);
    }
    // Délai anti-rebond : un enregistrement (ou une synchronisation OneDrive) écrit plusieurs fichiers d'affilée.
    return watch(
      dir,
      (event) => {
        // markdown/ (copies réécrites à chaque enregistrement), medias/ et verrous/ (battement) ne sont jamais relus.
        const paths = event.paths ?? [];
        // Un temporaire d'écriture non plus (son renommage signale aussi le fichier final, qui compte).
        const relevant = paths.length === 0 || paths.some((p) => !isTempFile(p) && !/[\\/](markdown|medias|verrous)([\\/]|$)/.test(p.slice(dir.length)));
        if (relevant) onChange();
      },
      { recursive: true, delayMs: 600 },
    );
  },

  async saveAs(file, label) {
    if (isIOS()) return exportOnIos(file);
    // Dialogue « Enregistrer sous » du système : le chemin choisi est autorisé en écriture par Tauri.
    const path = await save({ defaultPath: file.name, filters: [{ name: label, extensions: [file.extension] }] });
    if (!path) return false;
    await writeFile(path, file.data);
    return true;
  },
};
