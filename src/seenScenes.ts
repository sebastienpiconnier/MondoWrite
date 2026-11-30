// Voir les changements des coauteurs (#135, lot F de docs/plan-collaboration.md) : pour chaque scène d'un projet
// partagé, l'appareil garde le texte qu'il a vu en dernier (« dernière visite »). Une scène dont le texte a changé
// depuis, et qu'un coauteur a modifiée en dernier (journal/<appareil>.md), est à relire : la comparaison va du texte
// vu au texte d'aujourd'hui. « Accepter » fait du texte d'aujourd'hui le texte vu ; « Revenir à ma version » remet le
// texte vu (le texte du coauteur gardé d'abord comme version de la scène : rien n'est perdu).
//
// La dernière visite est un réglage de l'appareil, jamais dans le projet : chaque auteur a la sienne. Gardée dans
// IndexedDB (`mondowrite-seen`, une entrée par projet, `backupKey`) parce qu'un manuscrit entier ne tient pas dans
// localStorage ; en mémoire seulement là où IndexedDB manque. Fonctions pures, sauf `loadSeen` et `saveSeen`.

import type { LastEdit } from "./sceneJournal";
import { readClaim } from "./structureLock";
import { isDeviceId } from "./authors";

/** Texte vu de chaque scène (celui de `sceneVersionText` : Markdown d'un roman, Fountain d'un scénario). */
export type SeenMap = Record<string, string>;

export interface SceneChange {
  id: string;
  /** Texte vu en dernier ici ("" : scène que cet appareil n'avait jamais vue). */
  before: string;
  after: string;
  /** Qui l'a modifiée en dernier. */
  by: LastEdit;
}

/**
 * Scènes changées par un coauteur depuis la dernière visite. Sans aucune visite (première ouverture du projet
 * partagé sur cet appareil), rien : tout le texte du moment devient la dernière visite.
 */
export function coauthorChanges(seen: SeenMap | null, current: Record<string, string>, edits: Map<string, LastEdit>, device: string): SceneChange[] {
  if (!seen) return [];
  const out: SceneChange[] = [];
  for (const [id, after] of Object.entries(current)) {
    const by = edits.get(id);
    if (!by || by.device === device) continue;
    const before = seen[id] ?? "";
    if (before.trim() === after.trim()) continue;
    out.push({ id, before, after, by });
  }
  return out;
}

/**
 * Nouvelle dernière visite : le texte d'aujourd'hui pour toute scène qui n'attend pas d'être relue (celles de cet
 * appareil, celles qui n'ont pas changé), le texte vu d'avant pour les autres. Même objet si rien ne change.
 */
export function withSeen(seen: SeenMap | null, current: Record<string, string>, pending: Iterable<string>): SeenMap {
  const keep = new Set(pending);
  const next: SeenMap = {};
  for (const [id, text] of Object.entries(current)) next[id] = keep.has(id) && seen ? (seen[id] ?? "") : text;
  if (seen && Object.keys(seen).length === Object.keys(next).length && Object.entries(next).every(([id, text]) => seen[id] === text)) return seen;
  return next;
}

/** Une scène acceptée (ou revenue à ma version) : son texte d'aujourd'hui devient le texte vu. */
export const acceptSeen = (seen: SeenMap, id: string, text: string): SeenMap => (seen[id] === text ? seen : { ...seen, [id]: text });

/** Auteurs des changements, dans l'ordre où ils paraissent, sans doublon. */
export function changeAuthors(changes: readonly SceneChange[]): string[] {
  const names: string[] = [];
  for (const c of changes) if (!names.includes(c.by.name)) names.push(c.by.name);
  return names;
}

// ---------- Garde sur l'appareil ----------

const DB = "mondowrite-seen";
const memory = new Map<string, SeenMap>();

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("seen");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadSeen(key: string): Promise<SeenMap | null> {
  if (typeof indexedDB === "undefined") return memory.get(key) ?? null;
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const req = db.transaction("seen").objectStore("seen").get(key);
      req.onsuccess = () => {
        const v = req.result as unknown;
        resolve(v && typeof v === "object" ? (v as SeenMap) : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return memory.get(key) ?? null;
  }
}

export async function saveSeen(key: string, seen: SeenMap): Promise<void> {
  memory.set(key, seen);
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction("seen", "readwrite");
      tx.objectStore("seen").put(seen, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // La dernière visite reste en mémoire pour la séance.
  }
}

// ---------- Réorganisations des coauteurs ----------


export interface StructureChange {
  device: string;
  name: string;
  /** Quand il a pris la main sur la structure (ms). */
  at: number;
}

/**
 * Coauteurs qui ont réorganisé (canevas, plan, cadres) depuis la dernière visite : seulement listés, jamais refusés
 * (docs/plan-collaboration.md, lot F). Lu dans structure/<appareil>.md. Rien à la première visite (`since` 0).
 */
export function structureChanges(files: Record<string, string>, device: string, since: number): StructureChange[] {
  if (!since) return [];
  const out: StructureChange[] = [];
  for (const [other, text] of Object.entries(files)) {
    if (other === device || !isDeviceId(other)) continue;
    const claim = readClaim(text);
    const at = Math.max(claim.since, claim.at);
    if (claim.since > since) out.push({ device: other, name: claim.name, at });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Dernière visite d'un projet sur cet appareil (ms), relue puis remplacée par maintenant. */
export function takeVisit(key: string, now = Date.now()): number {
  try {
    const name = `mondowrite.visit.${key}`;
    const before = Number(localStorage.getItem(name)) || 0;
    localStorage.setItem(name, String(now));
    return before;
  } catch {
    return 0;
  }
}
