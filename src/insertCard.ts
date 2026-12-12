// « Insérer dans une scène… » (#240) : le texte d'une carte Idée (une note, ou un fragment déjà écrit qui attend sa
// place, #238) rejoint une scène existante,
// au début ou à la fin de son texte, et la carte part à la corbeille. Fonctions pures ; le store les assemble
// (`insertCardIntoScene`, `insertIntoScene`), et « Annuler » passe par `undoMerge`, comme une fusion de scènes.

import type { CardType } from "./types";
import type { ScreenplayElement } from "./screenplay/model";
import { headingOf, sceneBody, setSceneBody } from "./screenplay/sceneText";
import { htmlParagraphs } from "./cardText";
import { isBlank } from "./manuscript";

/** Où le texte de la carte entre dans la scène. */
export type InsertWhere = "start" | "end";

/** Types de carte dont le texte peut rejoindre une scène : l'Idée, qui tient aussi lieu de fragment (pas de type à part, #239 écartée). */
export const INSERTABLE: readonly CardType[] = ["idee"];
export const canInsertIntoScene = (type: CardType) => INSERTABLE.includes(type);

/** Roman : le texte de la carte (sa mise en forme gardée) avant ou après celui de la scène. Le titre de la carte n'entre pas. */
export function insertNovelText(sceneHtml: string | undefined, cardHtml: string | undefined, where: InsertWhere): string {
  const added = (cardHtml ?? "").trim();
  const current = (sceneHtml ?? "").trim();
  if (isBlank(added)) return current;
  if (isBlank(current)) return added;
  return where === "start" ? `${added}${current}` : `${current}${added}`;
}

/**
 * Scénario : chaque paragraphe de la carte devient un bloc d'action (aucune réplique devinée), au début du corps de
 * la scène (après son synopsis) ou à sa fin. null si la scène n'est pas dans le scénario ou si la carte est vide.
 */
export function insertScreenplayText(elements: ScreenplayElement[], sceneId: string, cardHtml: string | undefined, where: InsertWhere): ScreenplayElement[] | null {
  const at = headingOf(elements, sceneId);
  if (at < 0) return null;
  const added: ScreenplayElement[] = htmlParagraphs(cardHtml).map((text) => ({ type: "action", text }));
  if (added.length === 0) return null;
  const body = sceneBody(elements, at);
  return setSceneBody(elements, at, where === "start" ? [...added, ...body] : [...body, ...added]);
}

/**
 * Les éléments déjà reliés à `anchor` par un fil (dans un sens ou l'autre) d'abord, chacun dans l'ordre reçu : la
 * scène pressentie pour une idée, les idées pressenties pour une scène.
 */
export function linkedFirst(ids: readonly string[], anchor: string, edges: readonly { source: string; target: string }[]): { id: string; linked: boolean }[] {
  const near = new Set(edges.flatMap((e) => (e.source === anchor ? [e.target] : e.target === anchor ? [e.source] : [])));
  const rows = ids.filter((id) => id !== anchor).map((id) => ({ id, linked: near.has(id) }));
  return [...rows.filter((r) => r.linked), ...rows.filter((r) => !r.linked)];
}

/**
 * Manuscrit d'un roman : la vue ouverte inscrit ici de quoi insérer une carte au curseur (`setCaretInserter`), la
 * fenêtre « Insérer une carte ici… » l'appelle. Rend faux si rien n'est entré (plus de curseur dans une scène).
 */
let caretInserter: ((cardId: string) => boolean) | null = null;
export const setCaretInserter = (fn: ((cardId: string) => boolean) | null) => {
  caretInserter = fn;
};
export const insertAtCaret = (cardId: string) => caretInserter?.(cardId) ?? false;
