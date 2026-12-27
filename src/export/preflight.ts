// Bilan avant export (#260) : ce qui mérite un regard avant de fabriquer l'EPUB ou le livre broché. Rien ne bloque,
// rien n'est corrigé : chaque point mène à son passage. Fonctions pures, calculées à l'ouverture de la fenêtre.

import type { CardData } from "../types";
import { isBlank, type Manuscript } from "../manuscript";
import { isPageKind } from "../book";
import { htmlParagraphs } from "../cardText";
import { matchesIn } from "../search";
import { iaTodos, revisitsIn } from "../todos";
import type { Comments } from "../comments";
import { hasImageWithoutAlt } from "../interactive/verify";
import type { DocImage } from "./doc";
import { PRINT_DPI } from "./fullCover";
import type { PrintImage } from "./paperback";

export type SceneCheckKind = "empty" | "revisit" | "comment" | "ia" | "noAlt";

export interface SceneCheck {
  kind: SceneCheckKind;
  cardId: string;
  /** Le passage, le commentaire ; vide quand la scène suffit. */
  text: string;
  /** Commentaire : l'identifiant de sa marque. */
  markId?: string;
  /** Passage à sélectionner dans la scène : le texte cherché et son rang (`nthMatch`). */
  needle?: string;
  nth?: number;
}

const START = "\uE000";
const END = "\uE001";
const NEEDLE_MAX = 80;

/** Où est, dans la scène, le texte qui suit la position `at` du HTML et s'arrête à `end` ; null s'il ne se retrouve pas. */
export function passageAt(html: string, at: number, end: number): { needle: string; nth: number } | null {
  const paragraphs = htmlParagraphs(html.slice(0, at) + START + html.slice(at, end) + END + html.slice(end));
  let before = 0;
  for (const marked of paragraphs) {
    const from = marked.indexOf(START);
    const text = marked.replace(START, "").replace(END, "");
    // Le passage tient dans un paragraphe : s'il en couvre plusieurs, le début suffit.
    const rest = from < 0 ? "" : marked.slice(from + 1).split(END)[0];
    const needle = rest.trim().slice(0, NEEDLE_MAX).trim();
    if (from >= 0) {
      if (!needle) return null;
      const start = from + rest.length - rest.trimStart().length;
      const rank = matchesIn(text, needle).indexOf(start);
      if (rank < 0) return null;
      // Le même texte plus haut dans la scène : on compte ses occurrences pour aller à la bonne.
      for (const other of paragraphs) {
        if (other === marked) break;
        before += matchesIn(other, needle).length;
      }
      return { needle, nth: before + rank };
    }
  }
  return null;
}

/** Passages « à reprendre » d'un texte, dans l'ordre et sous la même forme que `revisitsIn`. */
function revisits(html: string) {
  return [...html.matchAll(/<mark\b[^>]*>([\s\S]*?)<\/mark>/gi)].flatMap((m) => {
    const text = revisitsIn(m[0])[0];
    if (!text) return [];
    const at = m.index! + m[0].indexOf(">") + 1;
    return [{ text, ...(passageAt(html, at, at + m[1].length) ?? {}) }];
  });
}

function iaPlace(html: string, id: string | undefined) {
  const m = [...html.matchAll(/<span\b[^>]*\bdata-ia="([^"]*)"[^>]*>([\s\S]*?)<\/span>/gi)].find((x) => x[1] === id);
  if (!m) return null;
  const at = m.index! + m[0].indexOf(">") + 1;
  return passageAt(html, at, at + m[2].length);
}

/**
 * Ce qui reste ouvert dans le texte du livre, groupé par nature puis dans l'ordre de lecture (`order` : bookOrder).
 * `alt` : les images sans description, qui ne comptent que pour l'EPUB.
 */
export function sceneChecks(cards: CardData[], order: readonly string[], manuscript: Manuscript, comments: Comments, alt: boolean): SceneCheck[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const ids = order.filter((id) => byId.has(id));
  const empty: SceneCheck[] = [];
  const revisit: SceneCheck[] = [];
  const comment: SceneCheck[] = [];
  const noAlt: SceneCheck[] = [];
  for (const cardId of ids) {
    const html = manuscript[cardId] ?? "";
    // Une page du livre (dédicace, remerciements) laissée vide n'est pas imprimée : rien à signaler.
    if (isBlank(html) && !isPageKind(byId.get(cardId)!.page)) empty.push({ kind: "empty", cardId, text: "" });
    for (const r of revisits(html)) revisit.push({ kind: "revisit", cardId, ...r });
    // Une suggestion sans un mot d'explication attend elle aussi une réponse.
    for (const c of comments[cardId] ?? []) {
      const text = c.text.replace(/\s+/g, " ").trim() || (c.suggestion ?? "").trim() || (c.suggestion !== undefined ? c.quote : "");
      if (!c.resolved && text) comment.push({ kind: "comment", cardId, text, markId: c.id });
    }
    if (alt && hasImageWithoutAlt(html)) noAlt.push({ kind: "noAlt", cardId, text: "" });
  }
  // Seulement le texte du livre : une fiche ou une note de carte proposée par l'IA ne s'imprime pas.
  const rank = new Map(ids.map((id, i) => [id, i]));
  const ia = iaTodos([...byId.values()], manuscript)
    .filter((x) => x.where === "manuscript" && rank.has(x.cardId))
    .sort((a, b) => rank.get(a.cardId)! - rank.get(b.cardId)! || a.index - b.index)
    .map((x): SceneCheck => ({ kind: "ia", cardId: x.cardId, text: x.text, ...(iaPlace(manuscript[x.cardId], x.markId) ?? {}) }));
  return [...empty, ...revisit, ...comment, ...ia, ...noAlt];
}

export interface SmallImage {
  name: string;
  dpi: number;
  /** Première scène où elle se trouve ; null si on ne la retrouve pas. */
  cardId: string | null;
}

/**
 * Images du texte imprimées sous 300 points par pouce, à la taille que la mise en page leur donne. `side` : plus grand
 * côté gardé à la lecture (PRINT_SIDE) ; une image réduite à cette taille est assez grande, l'auteur n'y peut rien.
 */
export function smallImages(pages: readonly { images?: PrintImage[] }[], images: Record<string, DocImage>, side: number, order: readonly string[], manuscript: Manuscript): SmallImage[] {
  const found = new Map<string, number>();
  for (const page of pages)
    for (const placed of page.images ?? []) {
      const img = images[placed.name];
      if (!img || placed.width <= 0 || Math.max(img.width, img.height) >= side) continue;
      const dpi = Math.round(img.width / (placed.width / 72));
      if (dpi < PRINT_DPI) found.set(placed.name, Math.min(dpi, found.get(placed.name) ?? dpi));
    }
  return [...found].map(([name, dpi]) => ({ name, dpi, cardId: order.find((id) => manuscript[id]?.includes(`data-media="${name}"`)) ?? null }));
}
