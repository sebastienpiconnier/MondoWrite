// Réservation d'une scène dans un projet partagé (#131, docs/plan-collaboration.md, retour d'Eddy) : « Je prends
// cette scène » puis « Je la rends ». Un choix de l'auteur, qui dure le temps qu'il faut (plusieurs jours si besoin),
// et non un verrou posé tant que la scène est ouverte.
//
// Un fichier par appareil, `reservations/<appareil>.md` (un appareil n'écrit que le sien : jamais de copie en
// conflit) : le nom de la personne, puis une ligne par scène, `scene: <id> <depuis> [take]`. Deux réservations de la
// même scène : la plus ancienne l'emporte ; une scène « reprise » (take, après confirmation, coauteur absent)
// l'emporte sur les réservations d'avant. Fonctions pures.

import { isDeviceId } from "./authors";
import { isCardId } from "./mentions";

export const RESERVATIONS_DIR = "reservations";

export interface Reservation {
  id: string;
  /** Depuis quand (ms). */
  since: number;
  /** Reprise à un coauteur : l'emporte sur les réservations d'avant. */
  take: boolean;
}

export interface Reservations {
  name: string;
  scenes: Reservation[];
  /**
   * Scènes qu'on demande à un coauteur de rendre (décembre 2026), `ask: <id> <quand>`. Une demande ne vaut que
   * pour la réservation en cours (faite avant elle) : rendue puis reprise, la scène n'a plus de demande.
   */
  asks: { id: string; at: number }[];
  /** Lignes inconnues (version future), réécrites telles quelles. */
  extra: string[];
}

const HEAD = "<!-- MondoWrite : scènes réservées sur cet appareil. Un fichier par appareil, écrit seulement par lui. -->";

export function readReservations(text: string): Reservations {
  const out: Reservations = { name: "", scenes: [], asks: [], extra: [] };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim() || line.trim() === HEAD) continue;
    const name = /^name:\s?(.*)$/.exec(line);
    if (name) {
      out.name = name[1].replace(/\s+/g, " ").trim().slice(0, 80);
      continue;
    }
    const ask = /^ask:\s*(\S+)\s+(\d+)\s*$/.exec(line);
    if (ask && isCardId(ask[1])) {
      if (!out.asks.some((a) => a.id === ask[1])) out.asks.push({ id: ask[1], at: Number(ask[2]) });
      continue;
    }
    const scene = /^scene:\s*(\S+)\s+(\d+)(\s+take)?\s*$/.exec(line);
    if (scene && isCardId(scene[1]) && !out.scenes.some((s) => s.id === scene[1])) out.scenes.push({ id: scene[1], since: Number(scene[2]), take: !!scene[3] });
    else if (!scene) out.extra.push(line);
  }
  return out;
}

export const reservationsFile = (r: Reservations) =>
  [HEAD, `name: ${r.name}`.trimEnd(), ...r.scenes.map((s) => `scene: ${s.id} ${s.since}${s.take ? " take" : ""}`), ...r.asks.map((a) => `ask: ${a.id} ${a.at}`), ...r.extra].join("\n") + "\n";

const mine = (files: Record<string, string>, device: string): Reservations => (files[device] ? readReservations(files[device]) : { name: "", scenes: [], asks: [], extra: [] });

/** Cet appareil prend la scène `id` (`take` : la reprend à un coauteur). Même objet si rien ne change. */
export function withReserved(files: Record<string, string>, me: { device: string; name: string }, id: string, now: number, take = false): Record<string, string> {
  if (!isDeviceId(me.device) || !isCardId(id)) return files;
  const r = mine(files, me.device);
  const old = r.scenes.find((s) => s.id === id);
  if (old && !take && r.name === me.name) return files;
  const scenes = [...r.scenes.filter((s) => s.id !== id), { id, since: old && !take ? old.since : now, take: take || !!old?.take }];
  // Prise : la demande faite pour elle n'a plus d'objet.
  return { ...files, [me.device]: reservationsFile({ ...r, name: me.name, scenes, asks: r.asks.filter((a) => a.id !== id) }) };
}

/** Cet appareil rend la scène `id`. Même objet s'il ne la tenait pas. */
export function withReturned(files: Record<string, string>, device: string, id: string): Record<string, string> {
  const r = mine(files, device);
  if (!r.scenes.some((s) => s.id === id)) return files;
  return { ...files, [device]: reservationsFile({ ...r, scenes: r.scenes.filter((s) => s.id !== id) }) };
}

export interface Holder {
  device: string;
  name: string;
  since: number;
}

const cache = new WeakMap<Record<string, string>, Map<string, Holder>>();

/** Qui tient chaque scène réservée : la reprise la plus récente, sinon la réservation la plus ancienne. */
export function sceneHolders(files: Record<string, string>): Map<string, Holder> {
  const kept = cache.get(files);
  if (kept) return kept;
  const best = new Map<string, Holder & { take: boolean }>();
  for (const device of Object.keys(files).sort()) {
    if (!isDeviceId(device)) continue;
    const r = readReservations(files[device]);
    for (const s of r.scenes) {
      const cur = best.get(s.id);
      const wins = !cur || (s.take && !cur.take) || (s.take && cur.take && s.since > cur.since) || (!s.take && !cur.take && s.since < cur.since);
      if (wins) best.set(s.id, { device, name: r.name, since: s.since, take: s.take });
    }
  }
  const out = new Map([...best].map(([id, h]) => [id, { device: h.device, name: h.name, since: h.since }]));
  cache.set(files, out);
  return out;
}

/** Scènes que tient un coauteur, vues de cet appareil (en lecture seule ici). */
export function heldByOthers(files: Record<string, string>, device: string): Map<string, Holder> {
  return new Map([...sceneHolders(files)].filter(([, h]) => h.device !== device));
}

/** Scènes que cet appareil a réservées mais qu'un coauteur tient (réservé plus tôt ou repris) : à lui dire. */
export function lostScenes(files: Record<string, string>, device: string): string[] {
  const holders = sceneHolders(files);
  return mine(files, device).scenes.map((s) => s.id).filter((id) => holders.get(id)?.device !== device);
}

/** Cet appareil demande au coauteur qui tient la scène `id` de la rendre. Même objet si la demande est déjà faite. */
export function withAsked(files: Record<string, string>, me: { device: string; name: string }, id: string, now: number): Record<string, string> {
  if (!isDeviceId(me.device) || !isCardId(id)) return files;
  const holder = sceneHolders(files).get(id);
  if (!holder || holder.device === me.device) return files;
  const r = mine(files, me.device);
  const old = r.asks.find((a) => a.id === id);
  if (old && old.at >= holder.since && r.name === me.name) return files;
  return { ...files, [me.device]: reservationsFile({ ...r, name: me.name, asks: [...r.asks.filter((a) => a.id !== id), { id, at: now }] }) };
}

/** Cet appareil retire sa demande pour la scène `id`. Même objet s'il n'en avait pas. */
export function withoutAsk(files: Record<string, string>, device: string, id: string): Record<string, string> {
  const r = mine(files, device);
  if (!r.asks.some((a) => a.id === id)) return files;
  return { ...files, [device]: reservationsFile({ ...r, asks: r.asks.filter((a) => a.id !== id) }) };
}

export interface Ask {
  device: string;
  name: string;
  at: number;
}

/**
 * Demandes en cours, par scène : faites après la réservation de celui qui la tient, par quelqu'un d'autre que lui.
 * Les plus anciennes d'abord.
 */
export function sceneAsks(files: Record<string, string>): Map<string, Ask[]> {
  const holders = sceneHolders(files);
  const out = new Map<string, Ask[]>();
  for (const device of Object.keys(files).sort()) {
    if (!isDeviceId(device)) continue;
    const r = readReservations(files[device]);
    for (const a of r.asks) {
      const h = holders.get(a.id);
      if (!h || h.device === device || a.at < h.since) continue;
      out.set(a.id, [...(out.get(a.id) ?? []), { device, name: r.name, at: a.at }].sort((x, y) => x.at - y.at));
    }
  }
  return out;
}

/** Filtre « Scènes réservées » des volets (décembre 2026) : toutes (""), les miennes, les libres, celles d'un appareil. */
export type HolderFilter = "" | "mine" | "free" | `d:${string}`;

/** Scènes gardées par le filtre, parmi `ids` ; null : pas de filtre. */
export function keptByHolder(ids: readonly string[], holders: Map<string, Holder>, me: string, filter: HolderFilter): Set<string> | null {
  if (!filter) return null;
  const device = filter === "mine" ? me : filter.startsWith("d:") ? filter.slice(2) : null;
  return new Set(ids.filter((id) => (filter === "free" ? !holders.has(id) : holders.get(id)?.device === device)));
}

/** Personnes qui tiennent des scènes, autres que moi, avec leur nombre de scènes (les plus chargées d'abord). */
export function holdersCount(holders: Map<string, Holder>, me: string): { device: string; name: string; n: number }[] {
  const by = new Map<string, { device: string; name: string; n: number }>();
  for (const h of holders.values()) {
    if (h.device === me) continue;
    const cur = by.get(h.device) ?? { device: h.device, name: h.name, n: 0 };
    cur.n++;
    by.set(h.device, cur);
  }
  return [...by.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
