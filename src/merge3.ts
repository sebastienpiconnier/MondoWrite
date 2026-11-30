// Fusion à trois d'un fichier changé ici ET ailleurs (#131, projet partagé, docs/plan-collaboration.md).
// Trois versions : la dernière connue (`base`), celle de l'app (`mine`), celle du disque (`theirs`). Si chacun a
// touché à des choses différentes, la fusion garde les deux ; si les deux ont changé la même chose autrement, elle
// rend null et l'app retombe sur le conflit ordinaire (bandeau, copie à côté) : on ne devine jamais.
//
// - cosmos.json : clé par clé, et les listes d'objets à identifiant (fils, cadres…) élément par élément.
// - scenario.fountain : scène par scène (une scène = son en-tête et ce qui le suit), sections comprises.
// Les autres fichiers du projet sont déjà un par carte ou par scène. Fonctions pures.

import { META_FILE, SCREENPLAY_FILE } from "./storage/paths";

type Json = unknown;

const same = (a: Json, b: Json) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObject = (v: Json): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const numbersOnly = (v: Record<string, Json>) => Object.values(v).length > 0 && Object.values(v).every((x) => typeof x === "number");
const hasId = (v: Json): v is { id: string } => isObject(v) && typeof v.id === "string";

/** Marque d'une fusion impossible, distincte de `undefined` (clé absente). */
const FAIL = Symbol("conflict");
type Out = Json | typeof FAIL;

function mergeValue(base: Json, mine: Json, theirs: Json): Out {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  // Une position ou une taille ({ x, y, width }) ne se fusionne pas champ par champ : une carte déplacée des deux
  // côtés n'irait nulle part où quelqu'un l'a posée.
  if (isObject(mine) && isObject(theirs) && (base === undefined || isObject(base)) && !numbersOnly(mine) && !numbersOnly(theirs)) return mergeObject(base ?? {}, mine, theirs);
  if (Array.isArray(mine) && Array.isArray(theirs) && (base === undefined || Array.isArray(base))) {
    const all = [...(base ?? []), ...mine, ...theirs];
    if (all.length > 0 && all.every(hasId)) return mergeById((base ?? []) as { id: string }[], mine as { id: string }[], theirs as { id: string }[]);
  }
  return FAIL;
}

function mergeObject(base: Record<string, Json>, mine: Record<string, Json>, theirs: Record<string, Json>): Out {
  const out: Record<string, Json> = {};
  const keys = [...Object.keys(mine), ...Object.keys(theirs).filter((k) => !(k in mine)), ...Object.keys(base).filter((k) => !(k in mine) && !(k in theirs))];
  for (const key of keys) {
    const v = mergeValue(base[key], mine[key], theirs[key]);
    if (v === FAIL) return FAIL;
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** Ordre des identifiants communs aux trois versions. */
const common = (list: { id: string }[], keep: Set<string>) => list.map((e) => e.id).filter((id) => keep.has(id));

function mergeById<T extends { id: string }>(base: T[], mine: T[], theirs: T[]): T[] | typeof FAIL {
  const B = new Map(base.map((e) => [e.id, e]));
  const M = new Map(mine.map((e) => [e.id, e]));
  const T = new Map(theirs.map((e) => [e.id, e]));
  // Identifiant en double dans une version : on ne sait pas lequel est lequel.
  if (B.size !== base.length || M.size !== mine.length || T.size !== theirs.length) return FAIL;
  const kept = new Map<string, T>();
  for (const id of new Set([...M.keys(), ...T.keys(), ...B.keys()])) {
    const b = B.get(id), m = M.get(id), t = T.get(id);
    if (b && !m && !t) continue; // retiré des deux côtés
    if (b && !t) {
      if (m && !same(b, m)) return FAIL; // retiré ailleurs, changé ici
      continue;
    }
    if (b && !m) {
      if (t && !same(b, t)) return FAIL; // retiré ici, changé ailleurs
      continue;
    }
    const v = mergeValue(b, m, t);
    if (v === FAIL) return FAIL;
    kept.set(id, v as T);
  }
  // Ordre : celui du côté qui a réordonné (les deux autrement : impossible), puis les ajouts de l'autre côté,
  // chacun après son voisin d'avant.
  const both = new Set([...kept.keys()].filter((id) => M.has(id) && T.has(id)));
  const bOrder = common(base, both), mOrder = common(mine, both), tOrder = common(theirs, both);
  let first: T[], second: T[];
  if (same(mOrder, tOrder) || same(tOrder, bOrder)) [first, second] = [mine, theirs];
  else if (same(mOrder, bOrder)) [first, second] = [theirs, mine];
  else return FAIL;
  const order = first.map((e) => e.id).filter((id) => kept.has(id));
  const T2 = new Set(second.map((e) => e.id));
  second.forEach((e, i) => {
    if (!kept.has(e.id) || order.includes(e.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = order.indexOf(second[j].id);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    // Après aussi ce que l'autre côté a ajouté au même endroit : deux scènes ajoutées en fin restent dans l'ordre.
    while (at < order.length && !B.has(order[at]) && !T2.has(order[at])) at++;
    order.splice(at, 0, e.id);
  });
  return order.map((id) => kept.get(id)!);
}

/** Fusion de cosmos.json (texte JSON, écrit comme l'app l'écrit). Null : à trancher par l'auteur. */
export function mergeMeta(base: string, mine: string, theirs: string): string | null {
  try {
    const v = mergeValue(JSON.parse(base), JSON.parse(mine), JSON.parse(theirs));
    return v === FAIL || !isObject(v) ? null : JSON.stringify(v, null, 2);
  } catch {
    return null;
  }
}

// ---------- Scénario : une scène (ou une section) par bloc ----------

const NOTE_ID = /\[\[cosmos:([a-z]+:)?([A-Za-z0-9_-]+)\]\]/g;
const SECTION = /^\s*#{1,6}\s/;
// En-tête : forcé par un point (pas « ... »), ou INT., EXT., EST., INT./EXT., I/E en tête de ligne.
const HEADING = /^\s*(\.(?!\.)|(int|ext|est|int\.?\/ext|i\/e)[. ])/i;

interface Block {
  id: string;
  /** Texte du bloc sans ses lignes vides de fin (elles ne comptent pas comme un changement). */
  text: string;
}

interface Split {
  blocks: Block[];
  /** Lignes vides après chaque bloc, par clé (la mise en page d'origine, gardée au recollage). */
  gaps: Map<string, number>;
}

function split(text: string): Split {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const raw: { key: string; lines: string[] }[] = [{ key: "^", lines: [] }];
  const seen = new Map<string, number>();
  lines.forEach((line, i) => {
    const starts = (SECTION.test(line) || HEADING.test(line)) && (i === 0 || lines[i - 1].trim() === "");
    if (!starts) {
      raw[raw.length - 1].lines.push(line);
      return;
    }
    // Clé : les notes de MondoWrite de la ligne (identifiant de la carte, de la séquence…), sinon le texte.
    const notes = [...line.matchAll(NOTE_ID)].map((m) => `${m[1] ?? ""}${m[2]}`);
    let key = notes.length > 0 ? `n:${notes.join(",")}` : `t:${line.trim()}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (n > 0) key = `${key}#${n}`;
    raw.push({ key, lines: [line] });
  });
  const blocks: Block[] = [];
  const gaps = new Map<string, number>();
  for (const b of raw) {
    // Un fichier qui commence par une scène n'a pas de bloc d'en-tête.
    if (b.key === "^" && b.lines.length === 0) continue;
    let k = 0;
    while (b.lines.length - k > 1 && b.lines[b.lines.length - 1 - k].trim() === "") k++;
    blocks.push({ id: b.key, text: b.lines.slice(0, b.lines.length - k).join("\n") });
    gaps.set(b.key, k);
  }
  return { blocks, gaps };
}

/** Découpe un Fountain en blocs : ce qui précède la première scène, puis une scène ou une section par bloc. */
export const fountainBlocks = (text: string): Block[] => split(text).blocks;

/** Fusion de scenario.fountain, scène par scène. Null : la même scène a changé des deux côtés. */
export function mergeFountain(base: string, mine: string, theirs: string): string | null {
  const m = split(mine), t = split(theirs);
  const v = mergeById(split(base).blocks, m.blocks, t.blocks);
  if (v === FAIL) return null;
  // Le bloc d'en-tête du fichier (page de titre) reste en tête.
  const head = v.findIndex((b) => b.id === "^");
  if (head > 0) v.unshift(...v.splice(head, 1));
  // Recollage : les lignes vides de chaque bloc telles qu'elles étaient (au moins une entre deux blocs : un en-tête
  // doit suivre une ligne vide) ; la fin du fichier, celle d'ici.
  const gap = (id: string) => m.gaps.get(id) ?? t.gaps.get(id) ?? 1;
  const lastMine = m.blocks.at(-1)?.id;
  const end = lastMine ? (m.gaps.get(lastMine) ?? 0) : 0;
  return v.map((b, i) => b.text + "\n".repeat(i < v.length - 1 ? Math.max(1, gap(b.id)) + 1 : end)).join("");
}

/** Fusion du fichier `path` si on sait la faire, sinon null. */
export function mergeProjectFile(path: string, base: string | null, mine: string | null, theirs: string | null): string | null {
  if (base === null || mine === null || theirs === null) return null;
  if (path === META_FILE) return mergeMeta(base, mine, theirs);
  if (path === SCREENPLAY_FILE) return mergeFountain(base, mine, theirs);
  return null;
}
