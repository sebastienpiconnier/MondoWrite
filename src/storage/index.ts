// Couche de stockage. Le format est le même partout : un "dossier projet"
//   cosmos.json        positions, fils, titre du projet
//   cartes/<id>.md     une carte par fichier, Markdown + frontmatter
//   scenario.fountain  texte du scénario (projets scénario uniquement)
//   corbeille/<id>.md  cartes supprimées, restaurables
//
// - Tauri sur ordinateur (macOS, Windows, Linux) : un dossier par projet, choisi par l'auteur.
// - Tauri sur mobile (iOS, Android) : un dossier par projet dans l'espace privé de l'app.
// - Version web (`--mode web`, #222) dans Chrome, Edge, ChromeOS : un vrai dossier choisi par l'auteur (webFolder.ts).
// - Version web dans Safari, Firefox (#223) : les mêmes fichiers dans IndexedDB (webLocal.ts), seulement dans ce navigateur.
// - npm run dev : les mêmes fichiers simulés dans localStorage, une clé par projet (tests de bout en bout).
// Plusieurs projets : le stockage en liste les connus (écran d'accueil) et travaille sur celui qu'on sélectionne.

import type { SyncService } from "../serviceCopies";
import type { ScrivenerSource } from "../import/scrivener/mapping";
import type { Project, ProjectMeta } from "../types";
import { cardToFile, fileToCard, htmlToMarkdown, markdownToHtml } from "./markdown";
import { isCardId } from "../mentions";
import { browserStorage } from "./browser";
import { tauriStorage } from "./tauri";
import { canUseWebFolder, webFolderStorage } from "./webFolder";
import { canUseWebLocal, webLocalStorage } from "./webLocal";
import { commentsFile, readCommentsFile, type Comments } from "../comments";
import { isDeviceId } from "../authors";
import { AUTHORS_DIR, RESERVATIONS_DIR, SCENE_JOURNAL_DIR, STRUCTURE_DIR, CARDS_DIR, COMMENTS_DIR, JOURNAL_FILE, MANUSCRIPT_DIR, META_FILE, SCREENPLAY_FILE, TRASH_DIR, authorFilePath, cardPath, commentsFilePath, isConflictCopy, manuscriptPath, trashPath, type FileMap } from "./paths";
import { parse as parseScreenplay } from "../screenplay/parse";
import { serialize as serializeScreenplay } from "../screenplay/serialize";
import { isTauri } from "../platform";
import type { ProjectKind } from "../types";
import type { ProjectEntry } from "./recents";
import type { BackupInfo } from "../backups";

export * from "./paths";
export type { ProjectEntry } from "./recents";

export interface Storage {
  kind: "browser" | "tauri";
  /** L'auteur peut choisir où est son projet (faux sur mobile et dans le navigateur). */
  canPickFolder: boolean;
  /** Mobile : pas de choix de dossier possible, on importe un projet exporté en .zip (Fichiers : iCloud Drive, OneDrive, Dropbox…). */
  canImportZip: boolean;
  /** iPhone et iPad : synchronisation des projets par iCloud Drive (absent ailleurs). */
  icloud?: { available(): Promise<boolean>; enabled(): boolean; set(on: boolean): Promise<void> };
  /**
   * Dossier cloud choisi une fois (iCloud Drive, Dropbox, OneDrive, Drive) : ses sous-dossiers sont les projets, synchronisés
   * par le service avec les autres appareils. iPhone et iPad : choisi dans l'app Fichiers ; ordinateur : un nouveau projet y naît
   * tout seul. Absent dans le navigateur.
   */
  cloud?: { name(): string | null; pick(): Promise<boolean>; clear(): void };
  /**
   * Projets synchronisés devenus inaccessibles : « icloud » (iCloud Drive coupé alors qu'il servait), « folder » (dossier
   * cloud introuvable : service arrêté, disque débranché, accès retiré), sinon null. Les fichiers ne sont pas perdus.
   */
  cloudIssue?(): Promise<"icloud" | "folder" | "waiting" | null>;
  /**
   * Projets restés dans un doublon du dossier des projets iCloud (« projets 2 », créé par iCloud quand deux appareils
   * créent le même dossier à la fois) : leur nombre. `gatherStray` les range dans `projets` et rend combien ont bougé.
   */
  strayProjects?(): Promise<number>;
  gatherStray?(): Promise<number>;
  /** Le projet ouvert est-il synchronisé par iCloud (pour dire « celle d'iCloud » dans un conflit) ? Faux ailleurs. */
  inIcloud?(): boolean;
  /** Service qui synchronise le dossier du projet ouvert, lu dans son chemin (#132) ; null s'il n'est pas reconnu. */
  syncService?(): SyncService | null;
  /** iPhone et iPad : le projet est dans un dossier choisi hors d'iCloud (Dropbox, OneDrive, Google Drive…). */
  foreignCloud?(): boolean;
  /** Nom du dossier projet choisi (null dans le navigateur, sur mobile, ou si rien n'est choisi). */
  location(): string | null;
  /** Demande un dossier à l'auteur (Tauri uniquement). Renvoie false si annulé. */
  pickFolder(): Promise<boolean>;
  /** Projets connus de cet appareil, les plus récemment ouverts d'abord. */
  list(): Promise<ProjectEntry[]>;
  /** Choisit le projet sur lequel portent readAll, write et location. */
  select(id: string): void;
  /** Identifiant du projet sélectionné (celui de la liste de l'accueil), ou null. */
  current?(): string | null;
  /**
   * Prépare l'emplacement d'un nouveau projet et le sélectionne : dialogue de dossier sur ordinateur,
   * nouvel emplacement privé ailleurs. Renvoie false si l'auteur annule.
   */
  create(name?: string, options?: { auto?: boolean }): Promise<boolean>;
  /** Inscrit le projet sélectionné en tête de la liste, avec son titre et son type. */
  remember(info: { title: string; kind: ProjectKind }): void;
  /** Retire un projet de la liste, sans toucher à ses fichiers. */
  unlist(id: string): void;
  /**
   * Efface pour de bon un projet (après confirmation de l'auteur), puis le retire de la liste. Mobile : son dossier
   * (et, dans iCloud, sur tous les appareils). Ordinateur : seulement ce que MondoWrite a écrit dans le dossier,
   * puis le dossier s'il est vide. Navigateur : ses clés. Jamais le dossier cloud lui-même.
   */
  deleteProject?(id: string): Promise<void>;
  /**
   * Import : l'auteur choisit un fichier texte, qui est lu sans être modifié.
   * `label` décrit le format dans le dialogue. Renvoie null si l'auteur annule.
   */
  pickTextFile(label: string, extensions: string[]): Promise<{ name: string; text: string } | null>;
  readAll(): Promise<FileMap | null>;
  /** Oublie le dossier mémorisé (il n'a pas pu être lu) : l'auteur le choisira à nouveau. */
  forget(): void;
  /** Copie une image dans le dossier medias/ du projet sélectionné. */
  writeMedia(name: string, data: Uint8Array): Promise<void>;
  /**
   * Versions d'une scène (1.13.0, `versions/<carte>/`, versions.ts) : lues à la demande, jamais à l'ouverture du
   * projet. `readVersions` rend { nom du fichier : contenu } ; noms et identifiant sont vérifiés par l'appelant.
   */
  readVersions(cardId: string): Promise<Record<string, string>>;
  writeVersion(cardId: string, name: string, text: string): Promise<void>;
  deleteVersion(cardId: string, name: string): Promise<void>;
  /** Adresse affichable (blob: ou data:) d'une image de medias/, ou null si le fichier manque. */
  mediaUrl(name: string): Promise<string | null>;
  /** Octets d'un fichier de medias/ (le PDF d'une carte Document), ou null s'il manque. */
  readMedia(name: string): Promise<Uint8Array | null>;
  /** L'auteur choisit un fichier (un PDF à importer). Renvoie null s'il annule. */
  pickFile(label: string, extensions: string[]): Promise<{ name: string; data: Uint8Array } | null>;
  /**
   * Ordinateur seulement : un seul choix pour tout ce qui s'importe (fichier d'une des extensions, ou projet
   * Scrivener sur le disque : le paquet .scriv sur Mac, son .scrivx ailleurs, lu sans le compresser). undefined
   * s'il annule, null si le fichier choisi n'est d'aucun format connu. Sans lui, `pickFile`.
   */
  pickImport?: (label: string, extensions: string[]) => Promise<{ name: string; data: Uint8Array } | { scrivener: ScrivenerSource } | null | undefined>;
  /** L'auteur choisit une image (bouton d'une carte). Renvoie null s'il annule. */
  pickImage(label: string): Promise<{ name: string; data: Uint8Array } | null>;
  /** Plusieurs images d'un coup (galerie d'une fiche). Liste vide si l'auteur annule. */
  pickImages(label: string): Promise<{ name: string; data: Uint8Array }[]>;
  /** Écrit les fichiers donnés et supprime ceux listés dans `removed`. */
  write(files: FileMap, removed: string[]): Promise<void>;
  /**
   * Contenu actuel sur le disque des fichiers texte donnés (ceux qui manquent sont absents du résultat) :
   * relu juste avant d'écrire, pour ne jamais écraser une modification faite hors de l'app.
   */
  readFiles?(paths: string[]): Promise<FileMap>;
  /**
   * Surveille le dossier du projet (app de bureau) : `onChange` est appelé, après un délai anti-rebond,
   * quand un fichier y change, que ce soit l'app ou un autre logiciel. Rend la fonction qui arrête.
   */
  watch?(onChange: () => void): Promise<() => void>;
  /**
   * Export : l'auteur choisit où enregistrer (ordinateur, mobile) ou le fichier est téléchargé (navigateur).
   * `label` décrit le format dans le dialogue. Renvoie false si l'auteur annule.
   */
  saveAs(file: SavedFile, label: string): Promise<boolean>;
  /** Verrous du projet sélectionné (un petit fichier par appareil, dans verrous/) : app de bureau et mobile. */
  locks?: LockStore;
  /**
   * Version web sans accès aux dossiers (#223, webLocal.ts) : les projets ne sont que dans ce navigateur. Demande de
   * garder les données (sinon le navigateur peut les effacer quand la place manque) et place occupée.
   */
  local?: { persist(): Promise<boolean>; estimate(): Promise<{ usage: number; quota: number } | null> };
  /** Copies Markdown du dossier projet (markdown/) : absent dans le navigateur, où il n'y a pas de dossier à lire. */
  copies?: CopyStore;
  /**
   * Sauvegardes automatiques hors du projet (#14, backups.ts), dans le dossier privé de l'app : app de bureau et
   * mobile seulement (le navigateur n'a pas de dossier à part où les mettre).
   */
  backups?: BackupStore;
  /**
   * Fichiers du projet présents seulement comme repères iCloud (« .nom.md.icloud » : pas encore téléchargés, ou
   * retirés de l'appareil par « Optimiser le stockage »), vus à la dernière lecture. Ils existent : ce n'est pas une
   * suppression, et l'app ne les écrit ni ne les efface tant qu'ils ne sont pas arrivés (absent hors iCloud).
   */
  pending?(): string[];
}

/** Fichiers de markdown/ du projet sélectionné. Chemins relatifs à markdown/ (« bible.md », « versions/2026-10-11/bible.md »). */
export interface LockStore {
  /** Contenu de chaque fichier de verrou, par chemin. */
  read(): Promise<FileMap>;
  write(path: string, text: string): Promise<void>;
  remove(path: string): Promise<void>;
}

export interface CopyStore {
  /** Projet sélectionné (pour savoir quand les copies connues ne valent plus). */
  key(): string | null;
  /** Contenu actuel des fichiers donnés (ceux qui manquent sont absents du résultat). */
  read(names: string[]): Promise<FileMap>;
  /** Écrit des fichiers (dossiers créés au besoin) et en supprime d'autres. */
  write(files: FileMap, removed: string[]): Promise<void>;
  /** Jours des versions gardées (noms des dossiers de versions/). */
  versions(): Promise<string[]>;
  /** Supprime des versions entières. */
  removeVersions(days: string[]): Promise<void>;
}

/** Sauvegardes d'un projet, rangées sous sa clé (`backupKey`). Noms, clés et images sont vérifiés par le stockage. */
export interface BackupStore {
  /** Clé du projet sélectionné, ou null. */
  key(): string | null;
  /** Tous les projets sauvegardés de l'appareil, même ceux dont le dossier a disparu. */
  list(): Promise<{ key: string; info: BackupInfo | null; names: string[] }[]>;
  /**
   * Écrit une sauvegarde du projet sélectionné et sa fiche, puis copie dans le dossier des sauvegardes les images de
   * `medias` qui n'y sont pas encore (lues dans le projet ; celles qui manquent sont passées).
   */
  write(key: string, name: string, zip: Uint8Array, info: BackupInfo, medias: string[]): Promise<void>;
  read(key: string, name: string): Promise<Uint8Array>;
  /** Une image gardée pour ce projet, ou null. */
  readMedia(key: string, name: string): Promise<Uint8Array | null>;
  remove(key: string, names: string[]): Promise<void>;
  /** Efface toutes les sauvegardes d'un projet (copies, fiche, images gardées) : son dossier entier. */
  removeAll(key: string): Promise<void>;
}

/** Fichier produit par un export. */
export interface SavedFile {
  name: string;
  extension: string;
  mime: string;
  data: Uint8Array;
}

export { isTauri };

/**
 * Version web publiée (#222) : construite avec `--mode web` (`.env.web` pose VITE_WEB=1). `npm run dev` et les tests de
 * bout en bout gardent le stockage localStorage, sans sélecteur de dossier à piloter.
 */
export const webBuild = import.meta.env.VITE_WEB === "1";

function pickStorage(): Storage {
  if (isTauri()) return tauriStorage;
  if (!webBuild) return browserStorage;
  // Chrome, Edge, ChromeOS : un vrai dossier (#222) ; Safari, Firefox : IndexedDB (#223).
  if (canUseWebFolder()) return webFolderStorage;
  return canUseWebLocal() ? webLocalStorage : browserStorage;
}

export const storage: Storage = pickStorage();

export function serialize(project: Project): FileMap {
  const files: FileMap = { [META_FILE]: JSON.stringify(project.meta, null, 2) };
  for (const card of project.cards) files[cardPath(card.id)] = cardToFile(card);
  // Corbeille : une carte n'y est écrite qu'avec sa ligne `corbeille:` (sinon elle reviendrait comme carte).
  for (const card of project.trash ?? []) if (card.trashed) files[trashPath(card.id)] = cardToFile(card);
  // Un projet roman n'a pas de scénario : le fichier n'est jamais créé pour lui.
  if (project.screenplay) files[SCREENPLAY_FILE] = serializeScreenplay(project.screenplay);
  // Journal de l'IA (mode Atelier) : écrit tel quel, seulement s'il a commencé.
  if (project.journal?.trim()) files[JOURNAL_FILE] = project.journal;
  // Manuscrit : un fichier par scène écrite. Une scène sans texte n'a pas de fichier.
  for (const [id, html] of Object.entries(project.manuscript ?? {})) {
    const text = htmlToMarkdown(html);
    if (text) files[manuscriptPath(id)] = `${text}\n`;
  }
  // Commentaires ancrés : un fichier par scène qui en a.
  for (const [id, list] of Object.entries(project.comments ?? {})) {
    const text = isCardId(id) ? commentsFile(list) : null;
    if (text) files[commentsFilePath(id)] = text;
  }
  // Auteurs (#128) : un fichier par appareil, écrit tel quel (celui d'un autre appareil ne change jamais ici).
  for (const [device, text] of Object.entries(project.authors ?? {})) if (isDeviceId(device) && text.trim()) files[authorFilePath(device)] = text;
  for (const [device, text] of Object.entries(project.structure ?? {})) if (isDeviceId(device) && text.trim()) files[`${STRUCTURE_DIR}/${device}.md`] = text;
  for (const [device, text] of Object.entries(project.reservations ?? {})) if (isDeviceId(device) && text.trim()) files[`${RESERVATIONS_DIR}/${device}.md`] = text;
  for (const [device, text] of Object.entries(project.sceneEdits ?? {})) if (isDeviceId(device) && text.trim()) files[`${SCENE_JOURNAL_DIR}/${device}.md`] = text;
  return files;
}

/**
 * Deux fichiers de cartes/ qui portent le même identifiant (une carte dupliquée dans le Finder ou Obsidian pour en
 * faire une variante) : celui dont le nom est l'identifiant le garde, les autres reçoivent un identifiant neuf. Sans
 * cela, un seul des deux était réécrit et l'autre fichier effacé au prochain enregistrement (1.7.2).
 */
export function distinctIds<C extends { id: string }>(read: { path: string; card: C }[]): C[] {
  const owner = new Map<string, string>();
  for (const { path, card } of read) {
    if (path === cardPath(card.id) || !owner.has(card.id)) owner.set(card.id, path);
  }
  return read.map(({ path, card }) => (owner.get(card.id) === path ? card : { ...card, id: `${card.id}-${pathHash(path)}` }));
}

/** Empreinte courte et stable d'un chemin (FNV-1a, base 36) : le même fichier garde le même identifiant d'une lecture à l'autre. */
function pathHash(path: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) {
    h ^= path.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function deserialize(files: FileMap): Project | null {
  const raw = files[META_FILE];
  if (!raw) return null;
  const meta = JSON.parse(raw) as ProjectMeta;
  const read = Object.entries(files)
    // Une copie de conflit (« … (MondoWrite).md ») n'est jamais une carte : elle porte le même identifiant.
    .filter(([path]) => path.startsWith(`${CARDS_DIR}/`) && path.endsWith(".md") && !isConflictCopy(path))
    .map(([path, text]) => ({ path, card: fileToCard(text) }))
    .filter((r): r is { path: string; card: NonNullable<ReturnType<typeof fileToCard>> } => r.card !== null);
  const cards = distinctIds(read);
  const live = new Set(cards.map((c) => c.id));
  const trash = Object.entries(files)
    .filter(([path]) => path.startsWith(`${TRASH_DIR}/`) && path.endsWith(".md") && !isConflictCopy(path))
    .map(([, text]) => fileToCard(text))
    .filter((c): c is NonNullable<typeof c> => c !== null && !!c.trashed && !live.has(c.id));
  const screenplay = SCREENPLAY_FILE in files ? parseScreenplay(files[SCREENPLAY_FILE]) : null;
  const manuscript: Record<string, string> = {};
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith(`${MANUSCRIPT_DIR}/`) || !path.endsWith(".md")) continue;
    const id = path.slice(MANUSCRIPT_DIR.length + 1, -3);
    const html = isCardId(id) ? markdownToHtml(text.replace(/\r\n/g, "\n")).trim() : "";
    if (html) manuscript[id] = html;
  }
  const comments: Comments = {};
  for (const [path, text] of Object.entries(files)) {
    if (!path.startsWith(`${COMMENTS_DIR}/`) || !path.endsWith(".md") || isConflictCopy(path)) continue;
    const id = path.slice(COMMENTS_DIR.length + 1, -3);
    const list = isCardId(id) ? readCommentsFile(text) : [];
    if (list.length > 0) comments[id] = list;
  }
  // Un fichier par appareil (auteurs/, structure/), gardé tel quel.
  const perDevice = (dir: string) => {
    const out: Record<string, string> = {};
    for (const [path, text] of Object.entries(files)) {
      if (!path.startsWith(`${dir}/`) || !path.endsWith(".md") || isConflictCopy(path)) continue;
      const device = path.slice(dir.length + 1, -3);
      if (isDeviceId(device) && text.trim()) out[device] = text;
    }
    return out;
  };
  const authors = perDevice(AUTHORS_DIR);
  const structure = perDevice(STRUCTURE_DIR);
  const reservations = perDevice(RESERVATIONS_DIR);
  const sceneEdits = perDevice(SCENE_JOURNAL_DIR);
  const journal = files[JOURNAL_FILE];
  return { meta, cards, screenplay, manuscript, ...(trash.length > 0 ? { trash } : {}), ...(journal?.trim() ? { journal } : {}), ...(Object.keys(comments).length > 0 ? { comments } : {}), ...(Object.keys(authors).length > 0 ? { authors } : {}), ...(Object.keys(structure).length > 0 ? { structure } : {}), ...(Object.keys(reservations).length > 0 ? { reservations } : {}), ...(Object.keys(sceneEdits).length > 0 ? { sceneEdits } : {}) };
}
