// Copies de conflit des services de synchronisation (#132, docs/plan-collaboration.md, lot D). Quand deux
// appareils changent le même fichier avant d'avoir reçu la version de l'autre, Dropbox, OneDrive, Google Drive,
// iCloud ou Syncthing gardent les deux : l'une sous le nom d'origine, l'autre sous un nom à eux. Ces doublons ne
// sont jamais lus comme des cartes ou des scènes (même identifiant, deux cartes) : l'auteur compare et choisit.
// Fonctions pures.

import type { FileMap } from "./storage/paths";

export type SyncService = "dropbox" | "onedrive" | "google" | "icloud" | "syncthing";

export interface ServiceCopy {
  /** Chemin du doublon, relatif au projet (« cartes/k3x9 (copie en conflit de Camille 2026-11-30).md »). */
  copy: string;
  /** Fichier du projet dont il est la copie. */
  original: string;
  service: SyncService;
}

/**
 * Mots des copies de conflit de Dropbox (et de Box, Nextcloud, qui l'imitent), dans les langues de ces services.
 * Un nom qui les porte entre parenthèses est une copie même sans son original (l'original a pu être supprimé).
 */
const CONFLICT_WORDS = [
  "conflicted copy",
  "conflicting copy",
  "case conflict",
  "copie en conflit",
  "copia en conflicto",
  "còpia en conflicte",
  "copia in conflitto",
  "cópia em conflito",
  "copia conflittuale",
  "konfliktkopie",
  "in konflikt stehende kopie",
  "conflicterende kopie",
  "kopia powodująca konflikt",
  "konfliktkopia",
];

const foldWords = (s: string) => s.toLowerCase().normalize("NFC");

/** « nom.ext » → [nom, .ext] (sans extension : [nom, ""]). */
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

/** Candidats d'original pour un nom de fichier (sans dossier), avec le service reconnu ; `strong` : sûr sans l'original. */
function candidates(name: string): { original: string; service: SyncService; strong: boolean }[] {
  const out: { original: string; service: SyncService; strong: boolean }[] = [];
  // Syncthing : « nom.sync-conflict-20261130-123456-ABCDEFG.md ».
  const sync = /^(.+)\.sync-conflict-\d{8}-\d{6}(?:-[A-Z0-9]+)?(\.[^.]+)?$/.exec(name);
  if (sync) out.push({ original: sync[1] + (sync[2] ?? ""), service: "syncthing", strong: true });
  const [stem, ext] = splitExt(name);
  // Dropbox et apparentés : « nom (copie en conflit de Camille 2026-11-30) », « nom (Camille's conflicted copy …) ».
  const paren = /^(.*\S)\s*\(([^()]*)\)$/.exec(stem);
  if (paren && CONFLICT_WORDS.some((w) => foldWords(paren[2]).includes(w))) out.push({ original: paren[1] + ext, service: "dropbox", strong: true });
  // Google Drive (et le Finder) : « nom (1) ».
  const numbered = /^(.*\S)\s\((\d{1,3})\)$/.exec(stem);
  if (numbered) out.push({ original: numbered[1] + ext, service: "google", strong: false });
  // iCloud Drive : « nom 2 ».
  const icloud = /^(.*\S) (\d{1,3})$/.exec(stem);
  if (icloud && Number(icloud[2]) >= 2) out.push({ original: icloud[1] + ext, service: "icloud", strong: false });
  // OneDrive : « nom-NOMDUPC » (nom de l'ordinateur, en capitales sous Windows), parfois suivi de « -2 ». Jamais un suffixe
  // tout en minuscules : c'est la forme qu'a donnée MondoWrite à une carte en double (`distinctIds`, storage/index.ts).
  for (let i = stem.indexOf("-"); i > 0; i = stem.indexOf("-", i + 1)) {
    const suffix = stem.slice(i + 1).replace(/-\d+$/, "");
    if (/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(suffix) && /[A-Z]/.test(suffix)) out.push({ original: stem.slice(0, i) + ext, service: "onedrive", strong: false });
  }
  return out;
}

/** Copie d'un fichier du projet, d'après son nom et les fichiers présents (null : un fichier ordinaire). */
export function serviceCopyOf(path: string, present: ReadonlySet<string>): ServiceCopy | null {
  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
  const name = path.slice(slash + 1);
  for (const c of candidates(name)) {
    const original = dir + c.original;
    if (original === path) continue;
    if (present.has(original) || c.strong) return { copy: path, original, service: c.service };
  }
  return null;
}

/** Copies parmi des fichiers, dans l'ordre des noms. */
export function findServiceCopies(paths: Iterable<string>): ServiceCopy[] {
  const present = new Set(paths);
  const out: ServiceCopy[] = [];
  for (const path of present) {
    const copy = serviceCopyOf(path, present);
    if (copy) out.push(copy);
  }
  return out.sort((a, b) => a.copy.localeCompare(b.copy));
}

/** Sépare les copies des services du reste du projet : elles ne sont ni lues ni enregistrées, seulement montrées. */
export function splitServiceCopies(files: FileMap): { files: FileMap; copies: ServiceCopy[]; texts: FileMap } {
  const copies = findServiceCopies(Object.keys(files));
  if (copies.length === 0) return { files, copies, texts: {} };
  const out: FileMap = { ...files };
  const texts: FileMap = {};
  for (const c of copies) {
    texts[c.copy] = out[c.copy];
    delete out[c.copy];
  }
  return { files: out, copies, texts };
}

/** Noms de la racine du projet que l'on regarde : copies de cosmos.json et de scenario.fountain. */
export function rootCopy(name: string, roots: readonly string[]): ServiceCopy | null {
  const copy = serviceCopyOf(name, new Set(roots));
  return copy && roots.includes(copy.original) ? copy : null;
}

// ---------- Fichiers à la demande ----------

/**
 * Erreur de lecture d'un fichier gardé en ligne par le service (OneDrive « Fichiers à la demande », Google Drive en
 * « streaming », Dropbox « en ligne uniquement ») : le système refuse ou ne télécharge pas à temps. Reconnue au message
 * du système, dans les langues où il l'écrit.
 */
const ON_DEMAND = [
  /cloud (file )?provider/i,
  /cloud operation/i,
  /fournisseur de fichiers cloud/i,
  /opération (sur le )?cloud/i,
  /proveedor de archivos en la nube/i,
  /\bos error 362\b/i,
  /\bos error 364\b/i,
  /\bos error 380\b/i,
  /\bos error 389\b/i,
  /\bos error 395\b/i,
  /\bos error 396\b/i,
  /\bos error 400\b/i,
];

export const isOnDemandError = (err: unknown): boolean => {
  const text = err instanceof Error ? err.message : String(err ?? "");
  return ON_DEMAND.some((re) => re.test(text));
};

/** Service d'après le chemin du dossier (OneDrive, Dropbox, Google Drive, iCloud) ; null s'il n'est pas reconnu. */
export function syncServiceOfPath(path: string): SyncService | null {
  const p = path.replace(/\\/g, "/");
  if (/\/Mobile Documents\//.test(p)) return "icloud";
  if (/\/OneDrive( - [^/]+)?\//i.test(p)) return "onedrive";
  if (/\/Dropbox( \([^/]+\))?\//i.test(p)) return "dropbox";
  if (/\/(Google ?Drive|GoogleDrive-[^/]+|My Drive|Mon Drive|Mi unidad|La meva unitat)\//i.test(p)) return "google";
  return null;
}

/**
 * Service à nommer pour des copies : celui du dossier s'il est reconnu ; sinon celui que tous les noms désignent
 * sans doute possible (Syncthing) ; sinon aucun (« ton service de synchronisation »). Les mots « copie en conflit »
 * de Dropbox sont aussi ceux de Nextcloud ou de Box : à eux seuls, ils ne disent pas le service.
 */
export function copiesService(copies: readonly ServiceCopy[], folder: SyncService | null): SyncService | null {
  if (folder) return folder;
  return copies.length > 0 && copies.every((c) => c.service === "syncthing") ? "syncthing" : null;
}
