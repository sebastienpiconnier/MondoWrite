// Ordre des intrigues du projet (#158) : l'auteur range ses intrigues une fois (A, B, C…) dans la rubrique
// Intrigues de la Bible, et toutes les scènes suivent cet ordre (bandes de couleur, pastilles, chronologie).
// Le rang vit dans la fiche de chaque carte Intrigue, clé cachée `rang` (hors de `SHEET_FIELDS`, comme `issues`
// ou `promesses` : ni exportée, ni montrée par `CardSheet`, ni envoyée à l'IA). Une version d'avant la garde comme
// un champ inconnu. Sans rang, l'ordre d'avant reste. Fonctions pures.

import type { CardData } from "./types";

export const PLOT_RANK = "rang";

type Ranked = Pick<CardData, "fiche">;

/** Rang lu dans une fiche : un entier de 1 à 9999, sinon rien. */
export function readRank(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,4}$/.test(value.trim())) return null;
  const n = Number(value.trim());
  return n >= 1 ? n : null;
}

/** Rang d'une intrigue, ou Infinity si l'auteur n'a pas encore rangé ses intrigues. */
export const plotRank = (card: Ranked | undefined): number => readRank(card?.fiche?.[PLOT_RANK]) ?? Infinity;

/** L'auteur a-t-il rangé ses intrigues (au moins une a un rang) ? */
export const hasPlotOrder = (cards: readonly (Ranked & Pick<CardData, "type">)[]) => cards.some((c) => c.type === "intrigue" && plotRank(c) !== Infinity);

/**
 * Trie selon le rang : les intrigues rangées d'abord, dans leur ordre ; les autres ensuite, dans l'ordre reçu
 * (tri stable). `rankOf` donne le rang d'un élément.
 */
export function byPlotRank<T>(items: readonly T[], rankOf: (item: T) => number): T[] {
  return items
    .map((item, i) => ({ item, i, r: rankOf(item) }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r < b.r ? -1 : 1))
    .map((x) => x.item);
}

/** Fiche d'une intrigue avec son rang (`null` : le retire). undefined quand plus rien n'est rempli. */
export function withRank(fiche: Record<string, string> | undefined, rank: number | null): Record<string, string> | undefined {
  const next = { ...(fiche ?? {}) };
  if (rank !== null) next[PLOT_RANK] = String(rank);
  else delete next[PLOT_RANK];
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Nouvel ordre des intrigues quand l'une monte ou descend d'un cran. `ids` : les intrigues dans l'ordre affiché.
 * Rend la liste réordonnée, ou null si rien ne bouge (déjà en tête, déjà en bas, inconnue).
 */
export function movedPlot(ids: readonly string[], id: string, way: "up" | "down"): string[] | null {
  const at = ids.indexOf(id);
  const to = way === "up" ? at - 1 : at + 1;
  if (at < 0 || to < 0 || to >= ids.length) return null;
  const out = [...ids];
  [out[at], out[to]] = [out[to], out[at]];
  return out;
}
