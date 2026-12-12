// « Insérer dans une scène… » (#240) : le texte d'une carte Fragment (#239) ou Idée rejoint une scène existante,
// au début ou à la fin de son texte, et la carte part à la corbeille. Fonctions pures ; le store les assemble
// (`insertCardIntoScene`, `insertIntoScene`), et « Annuler » passe par `undoMerge`, comme une fusion de scènes.

import type { CardType } from "./types";
import type { ScreenplayElement } from "./screenplay/model";
import { headingOf, sceneBody, setSceneBody } from "./screenplay/sceneText";
import { htmlParagraphs } from "./cardText";
import { isBlank } from "./manuscript";

/** Où le texte de la carte entre dans la scène. */
export type InsertWhere = "start" | "end";

/** Types de carte dont le texte peut rejoindre une scène. */
export const INSERTABLE: readonly CardType[] = ["fragment", "idee"];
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
