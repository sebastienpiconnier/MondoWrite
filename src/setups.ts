// Préparer et payer (#119) : un fil entre deux cartes Scène peut dire que l'une prépare l'autre (le fusil posé,
// puis le fusil qui sert). Si, dans l'ordre du récit, la scène qui paie arrive avant celle qui la prépare,
// « Vérifier » le signale : MondoWrite n'empêche jamais un déplacement. Fonctions pures.
//
// Dans cosmos.json, un bloc facultatif, à part des fils comme `wires` (une version d'avant réécrit les fils avec
// leurs seules clés connues, mais garde ce bloc tel quel comme clé inconnue) :
//   "setups": { "<id du fil>": "<id de la scène qui prépare>" }
// Le sens ne dépend pas du sens dans lequel le fil a été tiré.

/** Le fil vu par ces fonctions : ses deux bouts, et la scène qui prépare (dans `data.setup`). */
export interface SetupEdge {
  id: string;
  source: string;
  target: string;
  data?: Record<string, unknown>;
}

/** Scène qui prépare, si elle est bien l'un des deux bouts du fil. */
export function setupOf(edge: SetupEdge): string | null {
  const id = edge.data?.setup;
  return typeof id === "string" && (id === edge.source || id === edge.target) ? id : null;
}

/** Scène qui paie : l'autre bout du fil. */
export function payoffOf(edge: SetupEdge): string | null {
  const setup = setupOf(edge);
  return setup === null ? null : setup === edge.source ? edge.target : edge.source;
}

/** Bloc lu dans cosmos.json, pour les fils qui existent encore et dont la scène est bien l'un des bouts. */
export function readSetups(raw: unknown, links: readonly { id: string; source: string; target: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const byId = new Map(links.map((l) => [l.id, l]));
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const link = byId.get(id);
    if (link && typeof value === "string" && (value === link.source || value === link.target)) out.set(id, value);
  }
  return out;
}

/** Bloc `setups` à écrire, ou undefined quand aucun fil ne prépare rien. */
export function setupsToMeta(edges: readonly SetupEdge[]): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const e of edges) {
    const setup = setupOf(e);
    if (setup) out[e.id] = setup;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Un fil dont la scène qui paie arrive avant celle qui prépare, dans l'ordre du récit. */
export interface SetupProblem {
  linkId: string;
  setup: string;
  payoff: string;
  /** Rangs des deux scènes dans l'ordre du récit (à partir de 1). */
  setupRank: number;
  payoffRank: number;
}

/** Fils à l'envers dans `order` (scènes du récit). Une scène hors du récit (à placer) n'est jamais signalée. */
export function setupProblems(edges: readonly SetupEdge[], order: readonly string[]): SetupProblem[] {
  const rank = new Map(order.map((id, i) => [id, i + 1]));
  const out: SetupProblem[] = [];
  for (const e of edges) {
    const setup = setupOf(e);
    const payoff = payoffOf(e);
    if (!setup || !payoff) continue;
    const a = rank.get(setup);
    const b = rank.get(payoff);
    if (a !== undefined && b !== undefined && b < a) out.push({ linkId: e.id, setup, payoff, setupRank: a, payoffRank: b });
  }
  return out.sort((x, y) => x.payoffRank - y.payoffRank);
}

/** Ce qu'une scène prépare et ce qui la prépare (identifiants des autres scènes, dans l'ordre des fils). */
export interface SceneSetups {
  prepares: string[];
  paidBy: string[];
}

const NO_SETUPS: SceneSetups = { prepares: [], paidBy: [] };
const setupCache = new WeakMap<readonly SetupEdge[], Map<string, SceneSetups>>();

/** Préparations de chaque scène, calculées une fois par tableau de fils (lu par chaque carte du canevas). */
export function setupsByScene(edges: readonly SetupEdge[]): Map<string, SceneSetups> {
  const known = setupCache.get(edges);
  if (known) return known;
  const out = new Map<string, SceneSetups>();
  const entry = (id: string) => {
    let s = out.get(id);
    if (!s) out.set(id, (s = { prepares: [], paidBy: [] }));
    return s;
  };
  for (const e of edges) {
    const setup = setupOf(e);
    const payoff = payoffOf(e);
    if (!setup || !payoff) continue;
    entry(setup).prepares.push(payoff);
    entry(payoff).paidBy.push(setup);
  }
  setupCache.set(edges, out);
  return out;
}

/** Préparations d'une scène (jamais undefined). */
export const setupsOf = (edges: readonly SetupEdge[], id: string): SceneSetups => setupsByScene(edges).get(id) ?? NO_SETUPS;

/** Scènes reliées par au moins une préparation. */
export function setupScenes(edges: readonly SetupEdge[]): Set<string> {
  return new Set(setupsByScene(edges).keys());
}

/** Scènes reliées par une préparation ou une cause : ce que garde le filtre « Préparations et causes seulement ». */
export function linkedScenes(edges: readonly SetupEdge[]): Set<string> {
  const out = setupScenes(edges);
  for (const e of edges) if (causeOf(e)) out.add(e.source).add(e.target);
  return out;
}

/** La scène et celles qu'elle prépare ou qui la préparent : ce qui reste net quand on la met en avant. */
export function setupCircle(edges: readonly SetupEdge[], id: string): Set<string> {
  const s = setupsOf(edges, id);
  return new Set([id, ...s.prepares, ...s.paidBy]);
}

/** La scène, ses préparations et ses causes et conséquences : ce qui reste net sur le canevas quand on la met en
 *  avant par une de ses pastilles. */
export function linkCircle(edges: readonly SetupEdge[], id: string): Set<string> {
  const out = setupCircle(edges, id);
  for (const e of edges) {
    if (!causeOf(e)) continue;
    if (e.source === id) out.add(e.target);
    if (e.target === id) out.add(e.source);
  }
  return out;
}

/** Scènes qu'une scène entraîne et celles dont elle est la conséquence (pur). */
export function causesOf(edges: readonly SetupEdge[], id: string): { leadsTo: string[]; from: string[] } {
  const leadsTo: string[] = [];
  const from: string[] = [];
  for (const e of edges) {
    const cause = causeOf(e);
    if (!cause) continue;
    const effect = effectOf(e);
    if (!effect) continue;
    if (cause === id) leadsTo.push(effect);
    else if (effect === id) from.push(cause);
  }
  return { leadsTo, from };
}

/** Lettre d'une paire : A à Z, puis AA, AB… (pur). */
export function setupLetter(n: number): string {
  let s = "";
  for (let i = n; i >= 0; i = Math.floor(i / 26) - 1) s = String.fromCharCode(65 + (i % 26)) + s;
  return s;
}

/**
 * Lettre de chaque préparation (identifiant du fil → « A », « B »…), pour reconnaître les paires : « Prépare A » sur
 * une scène, « Paie A » sur l'autre. Dans l'ordre du récit de la scène qui prépare, puis de celle qui paie ; une
 * scène hors du récit passe après, le fil départage. Affichage seulement, jamais écrit (pur).
 */
export function setupLetters(edges: readonly SetupEdge[], order: readonly string[]): Map<string, string> {
  const rank = new Map(order.map((id, i) => [id, i]));
  const at = (id: string) => rank.get(id) ?? Number.MAX_SAFE_INTEGER;
  const pairs = edges
    .map((e) => ({ id: e.id, setup: setupOf(e), payoff: payoffOf(e) }))
    .filter((p): p is { id: string; setup: string; payoff: string } => p.setup !== null && p.payoff !== null)
    .sort((a, b) => at(a.setup) - at(b.setup) || at(a.payoff) - at(b.payoff) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return new Map(pairs.map((p, i) => [p.id, setupLetter(i)]));
}

/** Lettres que porte chaque scène : celles qu'elle prépare, celles qu'elle paie (pur). */
export function sceneLetters(edges: readonly SetupEdge[], letters: ReadonlyMap<string, string>): Map<string, { prepares: string[]; pays: string[] }> {
  const out = new Map<string, { prepares: string[]; pays: string[] }>();
  const entry = (id: string) => {
    let s = out.get(id);
    if (!s) out.set(id, (s = { prepares: [], pays: [] }));
    return s;
  };
  const byLetter = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  for (const e of edges) {
    const letter = letters.get(e.id);
    const setup = setupOf(e);
    const payoff = payoffOf(e);
    if (!letter || !setup || !payoff) continue;
    entry(setup).prepares.push(letter);
    entry(payoff).pays.push(letter);
  }
  for (const s of out.values()) {
    s.prepares.sort(byLetter);
    s.pays.sort(byLetter);
  }
  return out;
}

// ---------- « Entraîne » (#176, partie 3) ----------
// Second sens d'un fil entre deux scènes : la première cause la seconde (« A entraîne B »). Même modèle que les
// préparations : `edge.data.cause` (une des deux scènes, quel que soit le sens où le fil a été tiré) et un bloc à part
// de cosmos.json, gardé tel quel par une version d'avant :
//   "causes": { "<id du fil>": "<id de la scène qui entraîne>" }
// Un fil prépare OU entraîne, jamais les deux (la préparation l'emporte à la lecture).

/** Scène qui entraîne l'autre, si elle est bien l'un des deux bouts du fil (et que le fil ne prépare pas). */
export function causeOf(edge: SetupEdge): string | null {
  if (setupOf(edge)) return null;
  const id = edge.data?.cause;
  return typeof id === "string" && (id === edge.source || id === edge.target) ? id : null;
}

/** Scène entraînée : l'autre bout du fil. */
export function effectOf(edge: SetupEdge): string | null {
  const cause = causeOf(edge);
  return cause === null ? null : cause === edge.source ? edge.target : edge.source;
}

/** Bloc `causes` lu dans cosmos.json (mêmes règles que `setups`). */
export const readCauses = readSetups;

/** Bloc `causes` à écrire, ou undefined. */
export function causesToMeta(edges: readonly SetupEdge[]): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const e of edges) {
    const cause = causeOf(e);
    if (cause) out[e.id] = cause;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Une scène entraînée qui arrive avant celle qui l'entraîne, dans l'ordre du récit. */
export interface CauseProblem {
  linkId: string;
  cause: string;
  effect: string;
  causeRank: number;
  effectRank: number;
}

/** Fils « entraîne » à l'envers dans `order`. Une scène hors du récit n'est jamais signalée (pur). */
export function causeProblems(edges: readonly SetupEdge[], order: readonly string[]): CauseProblem[] {
  const rank = new Map(order.map((id, i) => [id, i + 1]));
  const out: CauseProblem[] = [];
  for (const e of edges) {
    const cause = causeOf(e);
    const effect = effectOf(e);
    if (!cause || !effect) continue;
    const a = rank.get(cause);
    const b = rank.get(effect);
    if (a !== undefined && b !== undefined && b < a) out.push({ linkId: e.id, cause, effect, causeRank: a, effectRank: b });
  }
  return out.sort((x, y) => x.effectRank - y.effectRank);
}
