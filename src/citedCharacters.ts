// Personnages à relier à une scène (#161), sans IA. Deux familles, jamais reliées sans un clic :
// - ceux qui parlent (scénario) : sûrs, « Relier tous ceux qui parlent » les relie d'un coup ;
// - ceux que le texte nomme (action d'un scénario, texte d'un roman) : « à vérifier », car on peut parler de
//   quelqu'un qui n'est pas dans la scène.
// Fonctions pures : lues par l'onglet Scène (LinkedCards.tsx) et par « Vérifier » (règle `citedUnlinked`).

import type { CardData } from "./types";
import { detectCards } from "./manuscript";
import { foldName } from "./review/names";
import type { ScreenplayElement } from "./screenplay/model";

/** Texte des actions d'une scène du scénario (de l'en-tête `index` à `end`) : on y lit qui est nommé. Les répliques
 *  n'en font pas partie : un personnage dont on parle n'est pas pour autant dans la scène. */
export function actionText(elements: readonly ScreenplayElement[], scene: { index: number; end: number }): string {
  const out: string[] = [];
  for (let i = scene.index + 1; i < scene.end && i < elements.length; i++) if (elements[i].type === "action") out.push(elements[i].text);
  return out.join("\n");
}

/** Le personnage porte-t-il le nom d'un de ceux qui parlent (titre entier ou prénom, comme les pastilles) ? */
export function speaks(card: Pick<CardData, "title">, speakers: readonly string[]): boolean {
  if (speakers.length === 0) return false;
  const full = foldName(card.title);
  const first = foldName(card.title.trim().split(/\s+/)[0] ?? "");
  return speakers.some((sp) => {
    const name = foldName(sp);
    return name === full || (!!first && name === first);
  });
}

// Le texte d'une action est du texte brut : ses chevrons ne doivent pas être lus comme des balises.
const asHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Personnages nommés dans le texte d'une scène qui n'y sont pas reliés et n'y parlent pas.
 * `html` : le texte d'un roman ; `plain` : l'action d'un scénario (texte brut).
 */
export function citedToCheck(
  text: { html?: string; plain?: string },
  characters: readonly CardData[],
  linked: ReadonlySet<string>,
  speakers: readonly string[] = [],
): CardData[] {
  const html = text.html ?? (text.plain ? asHtml(text.plain) : "");
  if (!html) return [];
  const free = characters.filter((c) => c.type === "personnage" && !linked.has(c.id) && !speaks(c, speakers));
  return detectCards(html, free);
}

/** Une scène du récit, telle que « Vérifier » la lit. */
export interface CitedSource {
  id: string;
  html?: string;
  plain?: string;
  speakers?: readonly string[];
}

/** Scènes du récit qui nomment des personnages sans les relier, dans l'ordre du récit (règle `citedUnlinked`). */
export function citedWithoutLink(
  scenes: readonly CitedSource[],
  cards: readonly CardData[],
  edges: readonly { source: string; target: string }[],
): { scene: string; cards: CardData[] }[] {
  const characters = cards.filter((c) => c.type === "personnage" && c.title.trim());
  if (characters.length === 0) return [];
  const neighbours = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    let set = neighbours.get(a);
    if (!set) neighbours.set(a, (set = new Set()));
    set.add(b);
  };
  for (const e of edges) {
    add(e.source, e.target);
    add(e.target, e.source);
  }
  const out: { scene: string; cards: CardData[] }[] = [];
  for (const sc of scenes) {
    const found = citedToCheck(sc, characters, neighbours.get(sc.id) ?? new Set(), sc.speakers);
    if (found.length > 0) out.push({ scene: sc.id, cards: found });
  }
  return out;
}
