// Document à exporter (manuscrit ou bible d'un projet), indépendant du format de sortie.
// Les exports (Markdown, Word, EPUB, PDF) partent tous de ce modèle : un titre, un auteur, des chapitres
// faits de blocs simples. Le HTML des cartes et du manuscrit est lu ici, une seule fois.

import type { CardData, CardType, Link } from "../types";
import { BIBLE_ORDER } from "../types";
import { isMediaName } from "../media";
import { isBlank, type Manuscript } from "../manuscript";
import { ficheText, ficheValue, sheetFields } from "../character";
import { episodeOrder } from "../episodes";
import { PITCH_CHIPS, PITCH_TEXTS, type Pitch } from "../pitch";

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** Carte citée (mention, carte reliée) : un lien vers sa fiche dans les copies Markdown du projet. */
  ref?: string;
  /**
   * Appel de note de bas de page (1.13.0) : le texte de la note ; `text` est son numéro, posé par `numberFootnotes`.
   * Un format qui ne connaît pas les notes écrit le numéro tel quel.
   */
  footnote?: string;
  /** Renvoi vers un chapitre du même document (rang à partir de 0) : un lien dans l'EPUB et la page web. */
  chapter?: number;
}

export type Block =
  /** `anchor` : la carte dont c'est la fiche (titre visé par les liens des copies Markdown). */
  | { kind: "heading"; runs: Run[]; anchor?: string }
  /** `center` : ligne centrée (fin d'une section de livre-jeu). */
  | { kind: "paragraph"; runs: Run[]; quote?: boolean; list?: "bullet" | "number"; index?: number; center?: boolean }
  /** Image d'une carte (nom d'un fichier de medias/) ; ses octets sont dans `ExportDoc.images`. */
  | { kind: "image"; name: string; alt?: string; place?: "page" | "chapter" };

/** Image prête à l'export : JPEG réduit et ses dimensions en pixels. */
export interface DocImage {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface Chapter {
  title: string;
  blocks: Block[];
  /** Page d'avant le récit (titre, mentions légales, dédicace, épigraphe) : le repère « Début » d'un EPUB la saute. */
  front?: boolean;
  /** Numéro et titre à part, pour l'en-tête d'un EPUB au style du livre (#259) ; `title` reste la ligne du sommaire. */
  head?: ChapterHead;
}

export interface ChapterHead {
  /** « Chapitre 3 », dans la langue du livre. */
  label: string;
  title: string;
  number: number;
}

export interface ExportDoc {
  title: string;
  /** Titre des notes écrites en fin de chapitre (formats sans vraies notes de bas de page). « Notes » par défaut. */
  notesTitle?: string;
  /** Vide si l'auteur n'a pas donné son nom. */
  author: string;
  /** Coordonnées de l'auteur, une ligne chacune (page de garde d'un manuscrit). Facultatif. */
  contact?: string[];
  /** Langue du texte (balise BCP 47), pour les formats qui la déclarent. */
  lang: string;
  chapters: Chapter[];
  /** Manuscrit : alinéa en début de paragraphe dans le PDF. */
  indent?: boolean;
  /**
   * Manuscrit au format « Shunn » (celui qu'attendent agents et éditeurs) : en-tête « Nom / TITRE / page »,
   * nombre de mots arrondi sur la page de garde, chapitres en haut d'une nouvelle page, « # » entre deux
   * scènes. Seul le PDF s'en sert.
   */
  shunn?: { running: string; words: string; byline: string };
  /** Images citées par les blocs `image`, chargées avant l'export. Une image absente est ignorée. */
  images?: Record<string, DocImage>;
  /** Couverture (EPUB seulement, epubCover.ts) ; absente, l'EPUB s'ouvre sur le titre et l'auteur en texte. */
  cover?: DocImage;
}

/** Noms des images citées par un document, sans doublon. */
export const docImageNames = (doc: ExportDoc) => [...new Set(doc.chapters.flatMap((c) => c.blocks.flatMap((b) => (b.kind === "image" ? [b.name] : []))))];

const BLOCK_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "BLOCKQUOTE", "UL", "OL", "PRE", "DIV"]);

/** Texte mis en forme d'un élément : gras, italique, retours à la ligne. Les mentions perdent leur « @ ». */
function runsOf(el: Element, style: { bold?: boolean; italic?: boolean } = {}): Run[] {
  const runs: Run[] = [];
  const push = (text: string, s: typeof style & { ref?: string }) => {
    if (!text) return;
    const last = runs[runs.length - 1];
    if (last && last.footnote === undefined && !!last.bold === !!s.bold && !!last.italic === !!s.italic && last.ref === s.ref) last.text += text;
    else runs.push({ text, ...(s.bold ? { bold: true } : {}), ...(s.italic ? { italic: true } : {}), ...(s.ref ? { ref: s.ref } : {}) });
  };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      push((node.textContent ?? "").replace(/\s+/g, " "), style);
    } else if (node.nodeType === 1) {
      const child = node as Element;
      if (child.tagName === "BR") push("\n", style);
      // Appel de note : un morceau à part (jamais fondu avec le texte voisin), numéroté plus tard.
      else if (child.tagName === "SUP" && child.hasAttribute("data-footnote")) runs.push({ text: "*", footnote: child.getAttribute("data-footnote") ?? "" });
      else if (BLOCK_TAGS.has(child.tagName)) continue; // un bloc imbriqué est lu à part
      else if (child.hasAttribute("data-mention")) push((child.textContent ?? "").replace(/^@/, ""), { ...style, ref: child.getAttribute("data-mention") || undefined });
      else {
        const next = {
          bold: style.bold || child.tagName === "STRONG" || child.tagName === "B",
          italic: style.italic || child.tagName === "EM" || child.tagName === "I",
        };
        for (const run of runsOf(child, next)) push(run.text, run);
      }
    }
  }
  return runs;
}

/**
 * Numérote les appels de note dans l'ordre du livre (1, 2, 3… sans revenir à 1 à chaque chapitre, comme Word) et
 * rend les mêmes blocs avec leur numéro. Sans note, les mêmes tableaux.
 */
export function numberFootnotes<T extends { blocks: Block[] }>(parts: T[]): T[] {
  let n = 0;
  return parts.map((part) => {
    if (!part.blocks.some((b) => b.kind !== "image" && b.runs.some((r) => r.footnote !== undefined))) return part;
    const blocks = part.blocks.map((b): Block => (b.kind === "image" ? b : { ...b, runs: b.runs.map((r) => (r.footnote !== undefined ? { ...r, text: String(++n) } : r)) }));
    return { ...part, blocks };
  });
}

/** Notes appelées dans des blocs : numéro et texte, dans l'ordre. */
export const footnotesOf = (blocks: Block[]): { n: string; text: string }[] =>
  blocks.flatMap((b) => (b.kind === "image" ? [] : b.runs.filter((r) => r.footnote !== undefined).map((r) => ({ n: r.text, text: r.footnote ?? "" }))));

/**
 * Pour les formats sans vraies notes (PDF du manuscrit, livre broché) : l'appel devient « [n] » dans le texte et
 * les notes du chapitre sont écrites à sa fin, sous `title`.
 */
export function endnotes(blocks: Block[], title: string): Block[] {
  const notes = footnotesOf(blocks);
  if (notes.length === 0) return blocks;
  const inline = blocks.map((b): Block => (b.kind === "image" ? b : { ...b, runs: b.runs.map((r) => (r.footnote !== undefined ? { text: `[${r.text}]`, ...(r.bold ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) } : r)) }));
  return [...inline, { kind: "heading", runs: [{ text: title }] }, ...notes.map((x): Block => ({ kind: "paragraph", runs: [{ text: `${x.n}. ${x.text}` }] }))];
}

const trimRuns = (runs: Run[]): Run[] => {
  const out = runs.map((r) => ({ ...r }));
  if (out.length > 0) {
    out[0].text = out[0].text.replace(/^\s+/, "");
    out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
  }
  return out.filter((r) => r.text !== "");
};

/** HTML d'une carte ou d'une scène (déjà nettoyé) → blocs. */
export function htmlToBlocks(html: string | undefined): Block[] {
  if (!html) return [];
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html").body;
  const blocks: Block[] = [];
  const walk = (el: Element, context: { quote?: boolean; list?: "bullet" | "number" }) => {
    let index = 0;
    for (const child of Array.from(el.children)) {
      const tag = child.tagName;
      // Bloc de choix d'un roman interactif : il ne s'imprime pas dans un texte suivi (le livre-jeu a son export).
      if (tag === "PRE" && child.getAttribute("data-choices") === "true") continue;
      if (tag === "UL" || tag === "OL") walk(child, { ...context, list: tag === "OL" ? "number" : "bullet" });
      // Image dans le texte d'une scène (#87) : un bloc image, avec sa description.
      else if (tag === "IMG") {
        const name = child.getAttribute("data-media");
        const place = child.getAttribute("data-place");
        if (isMediaName(name))
          blocks.push({ kind: "image", name, ...(child.getAttribute("alt") ? { alt: child.getAttribute("alt")! } : {}), ...(place === "page" || place === "chapter" ? { place } : {}) });
      }
      else if (tag === "BLOCKQUOTE") walk(child, { ...context, quote: true });
      else if (/^H[1-6]$/.test(tag)) {
        const runs = trimRuns(runsOf(child));
        if (runs.length > 0) blocks.push({ kind: "heading", runs });
      } else if (tag === "LI" && child.getAttribute("data-type") === "taskItem") {
        // Case à cocher : ☐ ou ☑ devant le texte.
        const done = child.getAttribute("data-checked") === "true";
        const body = child.querySelector(":scope > div") ?? child;
        const first = body.querySelector(":scope > p") ?? body;
        const runs = trimRuns(runsOf(first));
        if (runs.length > 0) blocks.push({ kind: "paragraph", runs: [{ text: done ? "☑ " : "☐ " }, ...runs], ...(context.quote ? { quote: true } : {}) });
      } else if (tag === "P" || tag === "LI" || tag === "PRE" || tag === "DIV") {
        // L'éditeur écrit <li><p>…</p></li> : le premier paragraphe est le texte de l'élément de liste.
        const inner = tag === "LI" && child.firstElementChild?.tagName === "P" ? child.firstElementChild : null;
        const runs = trimRuns(runsOf(inner ?? child));
        inner?.remove();
        if (runs.length > 0) {
          const item = tag === "LI" && context.list;
          blocks.push({
            kind: "paragraph",
            runs,
            ...(context.quote ? { quote: true } : {}),
            ...(item ? { list: context.list, index: ++index } : {}),
          });
        }
        // Liste imbriquée dans un élément de liste, paragraphes dans un élément de liste.
        if (tag === "LI" || tag === "DIV") walk(child, context);
      }
    }
  };
  walk(body, {});
  // Texte sans balise de bloc (rare) : un seul paragraphe.
  if (blocks.length === 0) {
    const runs = trimRuns(runsOf(body));
    if (runs.length > 0) blocks.push({ kind: "paragraph", runs });
  }
  return blocks;
}

export const runsText = (runs: Run[]) => runs.map((r) => r.text).join("");

export interface DocInfo {
  title: string;
  notesTitle?: string;
  author: string;
  contact?: string[];
  lang: string;
}

/** Séparateur entre deux scènes d'un même chapitre. */
export const SCENE_BREAK = "* * *";

/**
 * Manuscrit : les scènes écrites, dans l'ordre du plan. Une scène sans texte n'y figure pas.
 * `chapterOf` (facultatif) : le chapitre de chaque scène. Les scènes d'un même chapitre, à la suite,
 * forment un seul chapitre du livre (titre du chapitre, scènes séparées par « * * * ») ; une scène hors
 * chapitre reste un chapitre à elle seule, sous son titre.
 */
export function manuscriptDoc(
  info: DocInfo,
  order: string[],
  cards: CardData[],
  manuscript: Manuscript,
  untitled: string,
  chapterOf?: (sceneId: string) => { id: string; title: string; front?: boolean; head?: ChapterHead } | null,
): ExportDoc {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const chapters: (Chapter & { key?: string })[] = [];
  for (const id of order.filter((x) => !isBlank(manuscript[x]))) {
    const chapter = chapterOf?.(id) ?? null;
    const last = chapters[chapters.length - 1];
    if (chapter && last?.key === chapter.id) {
      last.blocks.push({ kind: "paragraph", runs: [{ text: SCENE_BREAK }] }, ...htmlToBlocks(manuscript[id]));
    } else if (chapter) {
      chapters.push({ key: chapter.id, title: chapter.title, blocks: htmlToBlocks(manuscript[id]), ...(chapter.front ? { front: true } : {}), ...(chapter.head ? { head: chapter.head } : {}) });
    } else {
      chapters.push({ title: byId.get(id)?.title.trim() || untitled, blocks: htmlToBlocks(manuscript[id]) });
    }
  }
  return { ...info, chapters: numberFootnotes(chapters.map(({ key: _key, ...c }) => c)), indent: true };
}

export interface BibleStrings {
  /** Titre de chaque partie (« Personnages », « Lieux »…). */
  sections: Record<CardType, string>;
  untitled: string;
  linkedTo: string;
  /** Libellés des champs de la fiche d'un personnage (facultatif : sans eux, la fiche n'est pas exportée). */
  fields?: Record<string, string>;
  /** Libellés des types d'arc (la fiche garde une clé : « positif »…). */
  arcTypes?: Record<string, string>;
  /** Couverture du projet : titre de la partie et libellés des champs (sans eux, elle n'est pas exportée). */
  cover?: { title: string; fields: Record<string, string> };
  /**
   * Document pour un tiers (lot 7) : sans la certitude des fiches ni l'état des questions, qui ne servent qu'à
   * l'auteur ; avec les autres supports, qui ne servent qu'à vendre. Absent : la bible de travail.
   */
  forOther?: boolean;
}

/** « Inès (y travaille), Le phare » : les cartes reliées par un fil, chacune avec sa référence (lien dans les copies Markdown). */
export function relatedRuns(id: string, links: Pick<Link, "source" | "target" | "label">[], titleOf: (id: string) => string): Run[] {
  const runs: Run[] = [];
  for (const l of links.filter((x) => x.source === id || x.target === id)) {
    const other = l.source === id ? l.target : l.source;
    if (runs.length > 0) runs.push({ text: ", " });
    runs.push({ text: titleOf(other), ref: other });
    if (l.label) runs.push({ text: ` (${l.label})` });
  }
  return runs;
}

/** Couverture du projet en tête de la bible : tagline, pastilles, puis les textes, chacun sous son libellé. */
function coverChapter(pitch: Pitch, cover: NonNullable<BibleStrings["cover"]>): Chapter | null {
  const blocks: Block[] = [];
  if (pitch.tagline?.trim()) blocks.push({ kind: "paragraph", runs: [{ text: pitch.tagline.trim(), italic: true }] });
  for (const key of PITCH_CHIPS) {
    const value = pitch[key]?.trim();
    if (value) blocks.push({ kind: "paragraph", runs: [{ text: `${cover.fields[key] ?? key} : `, bold: true }, { text: value }] });
  }
  for (const key of PITCH_TEXTS) {
    const value = pitch[key]?.trim();
    if (!value || key === "tagline") continue;
    blocks.push({ kind: "heading", runs: [{ text: cover.fields[key] ?? key }] });
    for (const line of value.split(/\n+/).map((l) => l.trim()).filter(Boolean)) blocks.push({ kind: "paragraph", runs: [{ text: line }] });
  }
  return blocks.length > 0 ? { title: cover.title, blocks } : null;
}

/**
 * Bible : une partie par type de carte, une fiche par carte (triées par titre), avec ses images et ses liens.
 * `order` : les rubriques à exporter, dans l'ordre (celles de la Bible, réglage de l'appareil).
 */
export function bibleDoc(
  info: DocInfo,
  cards: CardData[],
  links: Pick<Link, "source" | "target" | "label">[],
  strings: BibleStrings,
  pitch: Pitch = {},
  order: CardType[] = BIBLE_ORDER,
): ExportDoc {
  const titleOf = (id: string) => cards.find((c) => c.id === id)?.title.trim() || strings.untitled;
  const chapters = order.map((type) => {
    const ofType = cards.filter((c) => c.type === type);
    // Les épisodes dans l'ordre de la saison, le reste par titre.
    const entries = type === "episode" ? episodeOrder(ofType) : ofType.sort((a, b) => a.title.localeCompare(b.title, info.lang));
    const blocks: Block[] = [];
    for (const card of entries) {
      blocks.push({ kind: "heading", runs: [{ text: card.title.trim() || strings.untitled }], anchor: card.id });
      for (const name of new Set([card.image, ...(card.images ?? [])])) if (name && isMediaName(name)) blocks.push({ kind: "image", name });
      // Fiche d'identité d'un personnage : un paragraphe par champ rempli, libellé en gras.
      if (strings.fields && card.fiche) {
        for (const key of sheetFields(card.type)) {
          // Pivot d'un épisode, point de vue d'une scène : la fiche garde l'identifiant du personnage, on écrit son nom.
          const value = ficheValue(card, key, cards);
          // « Personnage principal » sert à ranger (et au dossier), pas à lire : jamais écrit dans la fiche exportée.
          if (key === "principal" || key === "couleur") continue;
          if (strings.forOther && (key === "certitude" || key === "etat")) continue;
          if (value) blocks.push({ kind: "paragraph", runs: [{ text: `${strings.fields[key] ?? key} : `, bold: true }, { text: ficheText(key, value, strings.arcTypes) }] });
        }
      }
      blocks.push(...htmlToBlocks(card.html).map((b): Block => (b.kind === "heading" ? { kind: "paragraph", runs: b.runs.map((r) => ({ ...r, bold: true })) } : b)));
      const related = relatedRuns(card.id, links, titleOf);
      if (related.length > 0) blocks.push({ kind: "paragraph", runs: [{ text: `${strings.linkedTo} : `, italic: true }, ...related] });
    }
    return { title: strings.sections[type], blocks };
  }).filter((c) => c.blocks.length > 0);
  const cover = strings.cover ? coverChapter(strings.forOther ? pitch : { ...pitch, supports: undefined }, strings.cover) : null;
  return { ...info, chapters: cover ? [cover, ...chapters] : chapters };
}
