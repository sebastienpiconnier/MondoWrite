// Verrou « structure » d'un projet partagé (#131, choix A de docs/plan-collaboration.md) : la première personne
// qui réorganise (déplace des cartes, change le plan ou les cadres) prend la main ; chez les autres, canevas et plan
// sont en lecture seule le temps qu'elle finisse. Écrire ses scènes reste toujours possible.
//
// Un fichier par appareil, `structure/<appareil>.md` (comme les verrous et auteurs/ : un appareil n'écrit que le sien,
// donc jamais de copie en conflit) : nom, début de la prise de main, dernière réorganisation. La main se rend seule
// après `STRUCTURE_IDLE_MS` sans réorganisation, et en quittant le projet. Deux prises de main au même moment : la
// plus ancienne l'emporte. Fonctions pures.

import { isDeviceId } from "./authors";

export const STRUCTURE_DIR = "structure";
/** Sans réorganisation pendant ce temps, la main est rendue. */
export const STRUCTURE_IDLE_MS = 5 * 60_000;
/** La dernière réorganisation n'est réécrite qu'à ce rythme (sinon chaque pas d'un glisser ferait un enregistrement). */
export const CLAIM_REFRESH_MS = 30_000;

export interface Claim {
  name: string;
  /** Début de la prise de main (ms). */
  since: number;
  /** Dernière réorganisation (ms) ; 0 : main rendue. */
  at: number;
}

const HEAD = "<!-- MondoWrite : qui réorganise ce projet partagé. Un fichier par appareil, écrit seulement par lui. -->";

export function readClaim(text: string): Claim {
  const claim: Claim = { name: "", since: 0, at: 0 };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    const m = /^(name|since|at):\s?(.*)$/.exec(line);
    if (!m) continue;
    if (m[1] === "name") claim.name = m[2].replace(/\s+/g, " ").trim().slice(0, 80);
    else {
      const n = Number(m[2]);
      if (Number.isFinite(n) && n >= 0) claim[m[1] as "since" | "at"] = Math.floor(n);
    }
  }
  return claim;
}

export const claimFile = (c: Claim) => `${HEAD}\nname: ${c.name}`.trimEnd() + `\nsince: ${c.since}\nat: ${c.at}\n`;

const fresh = (c: Claim, now: number) => c.at > 0 && now - c.at < STRUCTURE_IDLE_MS && c.at <= now + 60_000;

/** Qui a la main contre cet appareil, ou null : alors cet appareil peut réorganiser. */
export function structureHolder(files: Record<string, string>, device: string, now: number): { device: string; name: string } | null {
  const mine = files[device] ? readClaim(files[device]) : null;
  const mineFresh = mine && fresh(mine, now) ? mine : null;
  let best: { device: string; claim: Claim } | null = null;
  for (const [other, text] of Object.entries(files)) {
    if (other === device || !isDeviceId(other)) continue;
    const claim = readClaim(text);
    if (!fresh(claim, now)) continue;
    // La plus ancienne prise de main l'emporte (à égalité, l'identifiant d'appareil le plus petit).
    const before = !mineFresh || claim.since < mineFresh.since || (claim.since === mineFresh.since && other < device);
    if (before && (!best || claim.since < best.claim.since)) best = { device: other, claim };
  }
  return best ? { device: best.device, name: best.claim.name } : null;
}

/** Cet appareil réorganise : sa prise de main est posée ou tenue à jour. Même objet si rien à réécrire. */
export function withClaim(files: Record<string, string>, me: { device: string; name: string }, now: number): Record<string, string> {
  if (!isDeviceId(me.device)) return files;
  const old = files[me.device] ? readClaim(files[me.device]) : null;
  const held = old && fresh(old, now);
  if (held && old.name === me.name && now - old.at < CLAIM_REFRESH_MS) return files;
  return { ...files, [me.device]: claimFile({ name: me.name, since: held ? old.since : now, at: now }) };
}

/** Main rendue (en quittant le projet). Même objet si cet appareil ne la tenait pas. */
export function withRelease(files: Record<string, string>, device: string): Record<string, string> {
  const old = files[device] ? readClaim(files[device]) : null;
  if (!old || old.at === 0) return files;
  return { ...files, [device]: claimFile({ ...old, at: 0 }) };
}

interface Pos {
  id: string;
  position: { x: number; y: number };
}

/** Une carte déjà là a changé de place (une carte nouvelle ne compte pas). */
export function nodesMoved(before: Pos[], after: Pos[]): boolean {
  if (before === after) return false;
  const old = new Map(before.map((n) => [n.id, n.position]));
  return after.some((n) => {
    const p = old.get(n.id);
    return !!p && (p.x !== n.position.x || p.y !== n.position.y);
  });
}

/** Remet les cartes déjà là à leur place d'avant, sans rien toucher d'autre. */
export function restorePositions<T extends Pos>(before: Pos[], after: T[]): T[] {
  const old = new Map(before.map((n) => [n.id, n.position]));
  let changed = false;
  const out = after.map((n) => {
    const p = old.get(n.id);
    if (!p || (p.x === n.position.x && p.y === n.position.y)) return n;
    changed = true;
    return { ...n, position: p };
  });
  return changed ? out : after;
}
