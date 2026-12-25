// Livre broché pour l'impression à la demande (KDP d'Amazon) : la mise en page de l'intérieur, page par
// page, et les mesures du gabarit de couverture. Fonctions pures : le texte est mesuré par une fonction
// reçue (les polices du PDF dans paperbackPdf.ts, une mesure simple dans les tests), rien n'est dessiné ici.
//
// Règles reprises de l'export « Paperback for KDP » de NEO (Hugh Howey, licence MIT) : formats et corps
// du texte, marges, grand fond selon le nombre de pages, chapitres en belle page, page 1 au début du
// récit, titres courants et folios aux coins extérieurs, césure, veuves et orphelines, page de copyright,
// mot au lecteur et « Du même auteur ».

import type { Block, DocImage, Run } from "./doc";
import { SCENE_BREAK, endnotes, runsText } from "./doc";
import type { PageKind } from "../book";
import { isSceneBreak } from "../import/manuscript";
import { punct } from "../typoRules";
import { BOOK_STYLE_SPECS, DEFAULT_BOOK_STYLE, numberText, type BookStyle, type BookStyleSpec } from "./bookStyles";

import { KDP_MIN_PAGES, KDP_TRIMS, SPINE_TEXT_PAGES, gutterFor, spineInches, type PaperId, type PrintOptions, type TrimId } from "./printOptions";
export * from "./printOptions";

export const INCH = 72;
/** Marges du haut et du bas (pouces), alinéa (en corps). L'interligne vient du style du livre (bookStyles.ts). */
const TOP = 0.7;
const BOTTOM = 0.75;
const INDENT = 1.5;
/** Image dans le texte : au plus cette part de la hauteur du texte. */
const INLINE_MAX = 0.6;
/** Une image n'est pas agrandie au-delà de sa taille à cette résolution (points par pouce). */
const MIN_DPI = 150;


// ---------------------------------------------------------------------------------------------------------
// Le livre à composer

export type BookSection =
  /** Page du livre (dédicace, prologue, remerciements…), sous son nom (`title`). */
  | { kind: "page"; page: PageKind; title: string; blocks: Block[] }
  /**
   * Chapitre : « Chapitre 3 » (`label`, vide si non numéroté), son titre, et sa ligne de sommaire. Section d'un
   * livre-jeu (roman interactif) : `section` porte son numéro ; les sections se suivent sur la page, chacune sous
   * son numéro, sans belle page ni ligne de sommaire. `number` : le numéro du chapitre, que chaque style écrit à sa façon.
   */
  | { kind: "chapter"; label: string; title: string; toc: string; blocks: Block[]; section?: number; number?: number };

export interface BookDoc {
  title: string;
  /** Titre des notes en fin de chapitre (1.13.0). « Notes » par défaut. */
  notesTitle?: string;
  author: string;
  lang: string;
  year: number;
  sections: BookSection[];
  /** Images citées par les blocs `image` (octets et taille en pixels), chargées avant la mise en page. Une image absente est ignorée. */
  images?: Record<string, DocImage>;
  /** Livre-jeu pour l'écran (#123) : image de couverture (nom de `images`), en première page. */
  cover?: string;
  /** Livre-jeu (#123) : feuille d'aventure en fin de livre, tirée des faits et des compteurs. */
  sheet?: AdventureSheet;
}

/** Feuille d'aventure (#123) : une case par fait, une ligne à remplir par compteur. */
export interface AdventureSheet {
  title: string;
  intro: string;
  facts: { label: string; kind: "bool" | "int" }[];
}

/** Textes des pages ajoutées, dans la langue de l'interface. */
export interface BookStrings {
  copyright: string; // « Copyright © {year} {name} »
  rights: string;
  reproduction: string;
  fiction: string;
  isbn: string; // « ISBN {isbn} »
  contents: string;
  thanksTitle: string;
  thanksText: string; // « {title} »
  stayInTouch: string;
  website: string;
  newsletter: string;
  alsoBy: string; // « Du même auteur »
}

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

/** `display` : police des titres du style du livre (bookStyles.ts), quand ce n'est pas celle du texte. */
export type FontStyle = "regular" | "italic" | "bold" | "boldItalic" | "display";

export interface Metrics {
  /** Largeur d'un texte (points), sans espacement des lettres. */
  width: (text: string, font: FontStyle, size: number) => number;
  /** Hauteur des capitales, en fraction du corps (pour la lettrine). */
  capHeight: number;
  /** La même, pour la police des titres (lettrine en `display`). */
  displayCapHeight?: number;
  /** Blanc à gauche d'une lettre, en fraction du corps : une grande lettrine le rend visible, il faut le reprendre. */
  bearing?: (letter: string, font: FontStyle) => number;
}

/** Un texte posé sur une page : `y` est sa ligne de base, depuis le haut de la page (points). */
export interface PrintText {
  x: number;
  y: number;
  text: string;
  font: FontStyle;
  size: number;
  /** Espacement des lettres (points). */
  spacing?: number;
  /** Gris (titre courant, folio). */
  muted?: boolean;
  /** Renvoi d'un livre-jeu (#123) : numéro de la section visée, cliquable dans la version pour l'écran. */
  link?: number;
}

/**
 * Trait ou case dessinés (feuille d'aventure), filet ou losange plein d'un style du livre : `y` est le bord haut,
 * depuis le haut de la page (points).
 */
export interface PrintShape {
  kind: "box" | "line" | "rule" | "diamond";
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PageRole = "front" | "story" | "back" | "blank";

/** Une image posée sur une page : `y` est son bord haut, depuis le haut de la page (points). */
export interface PrintImage {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PrintPage {
  recto: boolean;
  role: PageRole;
  /** Première page d'un chapitre ou d'une page de fin : pas de titre courant. */
  opening?: boolean;
  folio?: number;
  texts: PrintText[];
  images?: PrintImage[];
  /** Page d'illustration (image en pleine page) : ni titre courant ni folio imprimé. */
  plate?: boolean;
  shapes?: PrintShape[];
}

export interface BookEntry {
  title: string;
  /** Indice de la page (0 = première page du fichier). */
  page: number;
}

export interface BookLayout {
  /** Taille de la page (points). */
  width: number;
  height: number;
  /** Grand fond posé (pouces). */
  gutter: number;
  pages: PrintPage[];
  /** Sommaire et signets du PDF. */
  entries: BookEntry[];
  /** Livre-jeu (lot 13) : pages (rang dans `pages`, de la première à la dernière) de chaque section, par numéro. */
  sections?: Record<number, [number, number]>;
  /** Livre-jeu (#123) : où commence chaque section (page et haut de son numéro, depuis le haut de la page). */
  anchors?: Record<number, { page: number; y: number }>;
  /** Version pour l'écran : renvois cliquables. */
  screen?: boolean;
}

// ---------------------------------------------------------------------------------------------------------
// Césure

const SHY = "\u00ad";
const stripShy = (s: string) => s.split(SHY).join("");

/**
 * Coupures possibles (traits d'union conditionnels) dans les mots d'un paragraphe. Jamais dans un mot à
 * majuscule (un nom), ni à moins de trois lettres d'un bord, ni dans le dernier mot du paragraphe, ni
 * dans un mot de moins de six lettres. `hy` rend le mot avec ses coupures (paquet `hyphen`).
 */
export function hyphenateRuns(runs: Run[], hy: (word: string) => string, joiner?: string): Run[] {
  // `joiner` : lettre qui lie deux parties d'un mot (l'ela geminada du catalan, `col·legi`).
  const wordRe = joiner ? new RegExp(`[\\p{L}\\p{M}]+(?:${joiner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\p{L}\\p{M}]+)*`, "gu") : /[\p{L}\p{M}]+/gu;
  let lastRun = -1;
  let lastAt = -1;
  runs.forEach((r, i) => {
    for (const m of r.text.matchAll(wordRe)) {
      lastRun = i;
      lastAt = m.index ?? 0;
    }
  });
  return runs.map((r, i) => ({
    ...r,
    text: r.text.replace(wordRe, (word, at: number) => {
      if (word.length < 6 || /^\p{Lu}/u.test(word) || (i === lastRun && at === lastAt)) return word;
      const marked = hy(word);
      let out = "";
      let letters = 0;
      for (const ch of marked) {
        if (ch === SHY) {
          if (letters >= 3 && word.length - letters >= 3) out += ch;
          continue;
        }
        out += ch;
        letters++;
      }
      return letters === word.length ? out : word;
    }),
  }));
}

/** Les pages du livre dont la prose se coupe (récit et pages de fin écrites par l'auteur). */
const PROSE_PAGES: ReadonlySet<PageKind> = new Set(["prologue", "epilogue", "remerciements", "auteur"]);

export function hyphenateBook(book: BookDoc, hy: (word: string) => string, joiner?: string): BookDoc {
  const blocks = (list: Block[]) => list.map((b): Block => (b.kind === "paragraph" && !isSceneBreak(runsText(b.runs)) ? { ...b, runs: hyphenateRuns(b.runs, hy, joiner) } : b));
  return {
    ...book,
    sections: book.sections.map((s) => (s.kind === "chapter" || PROSE_PAGES.has(s.page) ? { ...s, blocks: blocks(s.blocks) } : s)),
  };
}

/** Noms des images citées par le livre, sans doublon. */
export const bookImageNames = (book: BookDoc) => [...new Set([...(book.cover ? [book.cover] : []), ...book.sections.flatMap((s) => s.blocks.flatMap((b) => (b.kind === "image" ? [b.name] : [])))])];

// ---------------------------------------------------------------------------------------------------------
// Lignes

interface Piece {
  text: string;
  font: FontStyle;
  link?: number;
}
interface Word {
  pieces: Piece[];
}
interface Line {
  words: Word[];
  /** Dernière ligne du paragraphe (jamais justifiée). */
  last: boolean;
  /** Largeur et retrait de cette ligne. */
  width: number;
  offset: number;
}

const fontOf = (run: { bold?: boolean; italic?: boolean }, italicBase = false): FontStyle => {
  const italic = italicBase ? !run.italic : !!run.italic;
  return run.bold ? (italic ? "boldItalic" : "bold") : italic ? "italic" : "regular";
};

/** Mots d'un paragraphe ; un retour à la ligne voulu par l'auteur sépare des sous-paragraphes. */
function wordsOf(runs: Run[], italicBase: boolean): Word[][] {
  const out: Word[][] = [[]];
  let glue = false;
  for (const run of runs) {
    // L'espace fine insécable n'est pas dans la police : une espace insécable ordinaire la remplace.
    const source = run.text.replace(/\u202f/g, "\u00a0");
    source.split("\n").forEach((part, i) => {
      if (i > 0) {
        out.push([]);
        glue = false;
      }
      for (const token of part.split(/( +)/)) {
        if (token === "") continue;
        if (/^ +$/.test(token)) {
          glue = false;
          continue;
        }
        const words = out[out.length - 1];
        // Un renvoi de livre-jeu : le numéro porte sa section (`chapter` n'est posé que sur ces numéros).
        const link = run.chapter !== undefined && /^\d+$/.test(token) ? Number(token) : undefined;
        const piece = { text: token, font: fontOf(run, italicBase), ...(link !== undefined ? { link } : {}) };
        if (glue && words.length > 0) words[words.length - 1].pieces.push(piece);
        else words.push({ pieces: [piece] });
        glue = true;
      }
    });
  }
  return out;
}

export function makeMeasure(metrics: Metrics) {
  const cache = new Map<string, number>();
  const width = (s: string, font: FontStyle, size: number, spacing = 0) => {
    const clean = stripShy(s);
    if (clean === "") return 0;
    const key = `${font}|${size}|${clean}`;
    let w = cache.get(key);
    if (w === undefined) {
      w = metrics.width(clean, font, size);
      cache.set(key, w);
    }
    return w + spacing * Math.max(0, [...clean].length - 1);
  };
  return width;
}
type Measure = ReturnType<typeof makeMeasure>;

const wordWidth = (w: Word, size: number, measure: Measure) => w.pieces.reduce((sum, p) => sum + measure(p.text, p.font, size), 0);

/** Coupe un mot à sa `k`-ième coupure possible : la tête reçoit le trait d'union. */
function splitWord(word: Word, k: number): [Word, Word] | null {
  let seen = 0;
  for (let pi = 0; pi < word.pieces.length; pi++) {
    const piece = word.pieces[pi];
    let at = -1;
    for (let c = 0; c < piece.text.length; c++) {
      if (piece.text[c] === SHY) {
        if (seen === k) {
          at = c;
          break;
        }
        seen++;
      }
    }
    if (at >= 0) {
      // Ela geminada coupée (catalan) : le point tombe, le trait d'union le remplace (`col·legi` → `col-` / `legi`).
      const before = piece.text.slice(0, at);
      const head = [...word.pieces.slice(0, pi), { text: `${/l·$/.test(before) && piece.text[at + 1] === "l" ? before.slice(0, -1) : before}-`, font: piece.font }];
      const tail = [{ text: piece.text.slice(at + 1), font: piece.font }, ...word.pieces.slice(pi + 1)].filter((p) => p.text !== "");
      return [{ pieces: head }, { pieces: tail }];
    }
  }
  return null;
}
const breakCount = (w: Word) => w.pieces.reduce((n, p) => n + (p.text.split(SHY).length - 1), 0);

/** Retour à la ligne glouton, avec césure quand le mot suivant ne tient pas. */
function breakLines(words: Word[], size: number, measure: Measure, widthAt: (i: number) => { width: number; offset: number }): Line[] {
  const space = measure(" ", "regular", size);
  const lines: Line[] = [];
  let cur: Word[] = [];
  let used = 0;
  const flush = (last: boolean) => {
    lines.push({ words: cur, last, ...widthAt(lines.length) });
    cur = [];
    used = 0;
  };
  const queue = [...words];
  while (queue.length > 0) {
    const word = queue.shift()!;
    const { width } = widthAt(lines.length);
    const gap = cur.length > 0 ? space : 0;
    const w = wordWidth(word, size, measure);
    if (used + gap + w <= width + 0.01) {
      cur.push(word);
      used += gap + w;
      continue;
    }
    // Le mot ne tient pas : on cherche la plus longue tête qui tient, trait d'union compris.
    let placed = false;
    for (let k = breakCount(word) - 1; k >= 0; k--) {
      const parts = splitWord(word, k);
      if (!parts) continue;
      if (used + gap + wordWidth(parts[0], size, measure) <= width + 0.01) {
        cur.push(parts[0]);
        flush(false);
        queue.unshift(parts[1]);
        placed = true;
        break;
      }
    }
    if (placed) continue;
    if (cur.length > 0) {
      flush(false);
      queue.unshift(word);
    } else {
      // Mot plus long que la ligne : il déborde plutôt que d'être coupé n'importe où.
      cur.push(word);
      flush(false);
    }
  }
  if (cur.length > 0 || lines.length === 0) flush(true);
  else lines[lines.length - 1].last = true;
  return lines;
}

type Align = "justify" | "left" | "center";

/** Les textes d'une ligne, à partir de `x` (bord gauche du bloc), sur la ligne de base `y`. */
function placeLine(line: Line, x: number, y: number, size: number, measure: Measure, align: Align): PrintText[] {
  const space = measure(" ", "regular", size);
  const widths = line.words.map((w) => wordWidth(w, size, measure));
  const natural = widths.reduce((a, b) => a + b, 0) + space * Math.max(0, line.words.length - 1);
  let gap = space;
  let start = x + line.offset;
  if (align === "justify" && !line.last && line.words.length > 1) gap = space + (line.width - natural) / (line.words.length - 1);
  else if (align === "center") start += Math.max(0, (line.width - natural) / 2);
  const out: PrintText[] = [];
  let at = start;
  line.words.forEach((word, i) => {
    let px = at;
    for (const piece of word.pieces) {
      const t = stripShy(piece.text);
      if (t) out.push({ x: px, y, text: t, font: piece.font, size, ...(piece.link !== undefined ? { link: piece.link } : {}) });
      px += measure(piece.text, piece.font, size);
    }
    at += widths[i] + gap;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Composition

interface Geometry {
  width: number;
  height: number;
  top: number;
  textHeight: number;
  outside: number;
  inside: number;
  measure: number;
  size: number;
  leading: number;
}

function geometry(trim: TrimId, gutter: number, spec: BookStyleSpec): Geometry {
  const t = KDP_TRIMS[trim];
  const width = t.width * INCH;
  const height = t.height * INCH;
  const outside = t.outside * INCH;
  const inside = gutter * INCH;
  return {
    width,
    height,
    top: TOP * INCH,
    textHeight: height - (TOP + BOTTOM) * INCH,
    outside,
    inside,
    measure: width - outside - inside,
    size: t.size * spec.size,
    leading: t.size * spec.size * spec.leading,
  };
}

const upper = (s: string, lang: string) => s.toLocaleUpperCase(lang);

/** Une composition, pour un grand fond donné ; `folios` : numéros de page du sommaire (second passage). */
function compose(book: BookDoc, options: PrintOptions, strings: BookStrings, metrics: Metrics, gutter: number, style: BookStyle, folios?: number[]): BookLayout {
  const spec = BOOK_STYLE_SPECS[style];
  /** Police des titres : celle du style, ou celle du texte. */
  const display: FontStyle = spec.display ? "display" : "regular";
  const g = geometry(options.trim, gutter, spec);
  const measure = makeMeasure(metrics);
  const { size, leading } = g;
  const pages: PrintPage[] = [];
  const entries: BookEntry[] = [];
  // Livre-jeu (roman interactif) : on s'y retrouve par les numéros des sections, ni folio ni titre courant.
  const gamebook = book.sections.some((s) => s.kind === "chapter" && s.section !== undefined);
  // Livre-jeu pour l'écran (#123) : pas de belle page (donc pas de page blanche), renvois cliquables.
  const screen = gamebook && options.screen;
  let page: PrintPage = { recto: true, role: "front", texts: [] };
  let y = 0;

  const left = (p: PrintPage) => (p.recto ? g.inside : g.outside);
  const pushPage = (role: PageRole, opening = false) => {
    page = { recto: pages.length % 2 === 0, role, ...(opening ? { opening } : {}), texts: [] };
    pages.push(page);
    y = 0;
  };
  // Images en pleine page : posées sur la page qui suit celle où elles sont citées, le texte continue sans blanc.
  const plates: { name: string; caption: Run[]; role: PageRole }[] = [];
  const flushPlates = () => {
    while (plates.length > 0) {
      const plate = plates.shift()!;
      pushPage(plate.role);
      page.plate = true;
      drawPlate(plate.name, plate.caption);
    }
  };
  // Ligne blanche entre deux scènes, pas encore suivie de texte : si la page tourne à cet endroit, le lecteur ne la
  // verrait pas, un astérisque la remplace en haut de la page suivante.
  let blankPending = false;
  const newPage = (role: PageRole, opening = false) => {
    flushPlates();
    pushPage(role, opening);
    if (blankPending) {
      blankPending = false;
      centered("*", "regular", size, leading);
      y += leading / 2;
    }
  };
  /** Nouvelle belle page (page de droite), précédée d'une page blanche si besoin. */
  const recto = (role: PageRole, opening = false) => {
    blankPending = false;
    flushPlates();
    if (pages.length % 2 === 1 && !screen) newPage("blank");
    newPage(role, opening);
  };
  const baseline = (lineTop: number, lead: number, sz: number) => g.top + lineTop + (lead - sz) / 2 + sz * 0.8;
  const roomLines = (lead = leading) => Math.floor((g.textHeight - y) / lead + 1e-6);

  /** Lignes centrées d'un texte simple (titres), mises à la suite à partir de `y`. Une ligne = un texte. */
  const centered = (s: string, font: FontStyle, sz: number, lead: number, spacing = 0) => {
    const words = s.split(/\s+/).filter(Boolean).map((t) => ({ pieces: [{ text: t, font }] }));
    if (words.length === 0) return;
    // L'espacement des lettres compte aussi entre les mots (le PDF l'applique à chaque caractère).
    const m: Measure = (t, f, z) => measure(t, f, z, spacing) + (t === " " ? spacing : 0);
    const lines = breakLines(words, sz, m, () => ({ width: g.measure, offset: 0 }));
    for (const line of lines) {
      if (y + lead > g.textHeight + 0.01) newPage(page.role);
      blankPending = false;
      const content = line.words.map((w) => w.pieces.map((p) => stripShy(p.text)).join("")).join(" ");
      const w = measure(content, font, sz, spacing);
      page.texts.push({ x: left(page) + Math.max(0, (g.measure - w) / 2), y: baseline(y, lead, sz), text: content, font, size: sz, ...(spacing ? { spacing } : {}) });
      y += lead;
    }
  };

  /** Paragraphe : lignes, puis pages (au moins deux lignes de chaque côté d'une coupure de page). */
  const paragraph = (runs: Run[], o: { align: Align; indent?: number; inset?: number; sz?: number; lead?: number; italic?: boolean; dropCap?: boolean; role: PageRole }) => {
    const sz = o.sz ?? size;
    const lead = o.lead ?? leading;
    const inset = o.inset ?? 0;
    for (const [part, words] of wordsOf(runs, !!o.italic).entries()) {
      if (words.length === 0) {
        y += lead;
        continue;
      }
      // Lettrine : la première lettre sur deux lignes, le reste du texte la contourne.
      // Son sommet s'aligne sur les capitales de la première ligne, son pied sur la deuxième ligne.
      let cap: { letter: string; size: number; width: number; font: FontStyle; shift: number } | null = null;
      if (o.dropCap && part === 0) {
        const first = words[0].pieces[0];
        const ch = [...stripShy(first.text)][0] ?? "";
        if (/\p{L}/u.test(ch) && stripShy(words.map((w) => w.pieces.map((p) => p.text).join("")).join(" ")).length > 40) {
          const letter = ch.toLocaleUpperCase();
          const capFont: FontStyle = spec.display ? "display" : first.font === "bold" || first.font === "boldItalic" ? "bold" : "regular";
          const capSize = (lead + metrics.capHeight * sz) / (spec.display ? (metrics.displayCapHeight ?? metrics.capHeight) : metrics.capHeight);
          // Classique garde sa place d'origine ; ailleurs, la lettre part exactement de la marge.
          const shift = style === "classic" ? 0 : (metrics.bearing?.(letter, capFont) ?? 0) * capSize;
          cap = { letter, size: capSize, width: measure(letter, capFont, capSize) - shift + sz * (style === "classic" ? 0.15 : 0.24), font: capFont, shift };
          first.text = first.text.slice(first.text.indexOf(ch) + ch.length);
          if (first.text === "") words[0].pieces.shift();
          if (words[0].pieces.length === 0) words.shift();
        }
      }
      const indent = o.indent ?? 0;
      const lines = breakLines(words, sz, measure, (i) => {
        const shift = (cap && i < 2 ? cap.width : 0) + (i === 0 ? indent : 0);
        return { width: g.measure - 2 * inset - shift, offset: inset + shift };
      });
      let i = 0;
      while (i < lines.length) {
        const room = roomLines(lead);
        const rest = lines.length - i;
        let take = rest <= room ? rest : room;
        if (take < rest) {
          if (rest - take < 2) take = rest - 2;
          if (take < 2 && rest > 1) take = 0;
        }
        if (take <= 0) {
          if (y === 0) take = Math.max(1, Math.min(rest, room));
          else {
            newPage(o.role);
            continue;
          }
        }
        if (take > 0) blankPending = false;
        for (let k = 0; k < take; k++) {
          const line = lines[i + k];
          const by = baseline(y, lead, sz);
          if (cap && i + k === 0) page.texts.push({ x: left(page) + inset - cap.shift, y: baseline(y + lead, lead, sz), text: cap.letter, font: cap.font, size: cap.size });
          page.texts.push(...placeLine(line, left(page), by, sz, measure, o.align));
          y += lead;
        }
        i += take;
        if (i < lines.length) newPage(o.role);
      }
    }
  };

  /** Losange entre deux filets, centré sur la hauteur `middle` (depuis le haut du bloc de texte). */
  const ornament = (middle: number) => {
    const d = size * 0.62;
    const arm = size * 1.7;
    const gap = size * 0.45;
    const cx = left(page) + g.measure / 2;
    const cy = g.top + middle;
    (page.shapes ??= []).push(
      { kind: "rule", x: cx - d / 2 - gap - arm, y: cy, width: arm, height: 0 },
      { kind: "diamond", x: cx - d / 2, y: cy - d / 2, width: d, height: d },
      { kind: "rule", x: cx + d / 2 + gap, y: cy, width: arm, height: 0 },
    );
  };

  /** Séparateur de scènes, selon le style du livre : jamais seul en bas de page. */
  const sceneBreak = (role: PageRole) => {
    if (spec.scene === "blank") {
      blankPending = true;
      if (roomLines() < 3) newPage(role);
      else y += leading;
      return;
    }
    if (roomLines() < 3) newPage(role);
    if (y > 0) y += leading / 2;
    if (spec.scene === "stars") centered("***", "regular", size, leading, size * 0.9);
    else {
      if (spec.scene === "diamond") ornament(y + leading / 2);
      else (page.shapes ??= []).push({ kind: "rule", x: left(page) + g.measure / 2 - size * 1.6, y: g.top + y + leading / 2, width: size * 3.2, height: 0 });
      y += leading;
    }
    y += leading / 2;
  };

  /** Taille d'une image dans une boîte, proportions gardées, sans l'agrandir au-delà de 150 points par pouce. */
  const fit = (name: string, maxWidth: number, maxHeight: number) => {
    const img = book.images![name];
    const natural = (INCH / MIN_DPI) * Math.max(img.width, 1);
    const scale = Math.min(maxWidth, natural) / Math.max(img.width, 1);
    let w = img.width * scale;
    let h = img.height * scale;
    if (h > maxHeight) {
      w *= maxHeight / h;
      h = maxHeight;
    }
    return { w, h };
  };

  /** Image dans le texte : centrée, sur la largeur du texte au plus ; sur la page suivante si elle ne tient plus. */
  const inlineImage = (name: string, role: PageRole, maxHeight = g.textHeight * INLINE_MAX) => {
    const { w, h } = fit(name, g.measure, maxHeight);
    const gap = leading / 2;
    if (y > 0 && y + gap + h > g.textHeight + 0.01) newPage(role);
    blankPending = false;
    if (y > 0) y += gap;
    (page.images ??= []).push({ name, x: left(page) + (g.measure - w) / 2, y: g.top + y, width: w, height: h });
    y += h + gap;
  };

  /** Illustration en pleine page : l'image au milieu du bloc de texte, sa légende dessous. */
  const drawPlate = (name: string, caption: Run[]) => {
    const sz = size * 0.9;
    const lead = sz * 1.3;
    const lineCount = caption.length > 0 ? wordsOf(caption, false).reduce((n, words) => n + breakLines(words, sz, measure, () => ({ width: g.measure, offset: 0 })).length, 0) : 0;
    const captionHeight = lineCount > 0 ? leading * 0.6 + lineCount * lead : 0;
    const { w, h } = fit(name, g.measure, g.textHeight - captionHeight);
    y = Math.max(0, (g.textHeight - h - captionHeight) / 2);
    (page.images ??= []).push({ name, x: left(page) + (g.measure - w) / 2, y: g.top + y, width: w, height: h });
    y += h;
    if (lineCount > 0) {
      y += leading * 0.6;
      paragraph(caption, { align: "center", sz, lead, role: page.role });
    }
  };

  /** Prose d'un chapitre ou d'une page de fin. */
  const prose = (blocks: Block[], o: { opening: boolean; role: PageRole; flush?: boolean; section?: number }) => {
    let fresh = true;
    let first = o.opening;
    for (const block of blocks) {
      if (block.kind === "image") {
        if (!book.images?.[block.name]) continue;
        if (o.section !== undefined) {
          // Livre-jeu : l'image reste dans sa section, à la suite du texte, sans légende (ni numéro ni description) ;
          // « seule sur sa page » prend toute la hauteur, sur la page suivante si elle ne tient plus.
          inlineImage(block.name, o.role, block.place === "page" ? (y > 0 ? Math.max(g.textHeight - y - leading / 2, g.textHeight * INLINE_MAX) : g.textHeight) : g.textHeight * INLINE_MAX);
          fresh = true;
          continue;
        }
        if (block.place === "page") {
          // Légende d'une illustration : le numéro de la section (livre-jeu) puis la description de l'image.
          const caption: Run[] = [
            ...(o.section !== undefined ? [{ text: block.alt ? `${o.section} ` : String(o.section), bold: true }] : []),
            ...(block.alt ? [{ text: block.alt, italic: true }] : []),
          ];
          plates.push({ name: block.name, caption, role: o.role });
        } else {
          inlineImage(block.name, o.role);
          fresh = true;
        }
        continue;
      }
      if (block.kind === "heading") {
        if (roomLines() < 4) newPage(o.role);
        if (y > 0) y += leading;
        centered(runsText(block.runs), "italic", size, leading);
        y += leading / 2;
        fresh = true;
        continue;
      }
      const plain = runsText(block.runs).trim();
      if (plain === SCENE_BREAK || isSceneBreak(plain)) {
        sceneBreak(o.role);
        fresh = true;
        continue;
      }
      if (block.center) {
        paragraph(block.runs, { align: "center", role: o.role });
        fresh = true;
        first = false;
        continue;
      }
      const mark = block.list ? (block.list === "number" ? `${block.index ?? 1}. ` : "• ") : "";
      const runs = mark ? [{ text: mark }, ...block.runs] : block.runs;
      const quote = !!block.quote || !!block.list;
      paragraph(runs, {
        align: "justify",
        role: o.role,
        indent: fresh || quote || o.flush ? 0 : size * INDENT,
        inset: quote ? size * INDENT : 0,
        dropCap: first && options.dropCap && !quote,
      });
      if (o.flush) y += size * 0.7;
      fresh = false;
      first = false;
    }
  };

  /** En-tête d'un chapitre ou d'une page de fin, selon le style du livre. */
  const chapterHead = (label: string, title: string, n?: number) => {
    y = 1.35 * INCH;
    const over = numberText(spec.number, label, n);
    if (spec.number === "label") {
      if (label && title) {
        centered(upper(label, book.lang), "regular", size * 0.95, size * 0.95 * 1.3, size * 0.95 * 0.24);
        y += 0.16 * INCH;
        centered(title, "regular", size * 1.6, size * 1.6 * 1.2);
      } else if (label || title) {
        centered(label || title, "regular", size * 1.35, size * 1.35 * 1.2, size * 1.35 * 0.06);
      }
    } else if (spec.number === "roman") {
      if (over) centered(over, "regular", size * (title ? 1.25 : 1.6), size * 1.6 * 1.2, size * 0.06);
      if (over && title) y += 0.08 * INCH;
      if (title) centered(title, "regular", size * 1.6, size * 1.6 * 1.2);
    } else if (spec.number === "number") {
      if (over) {
        const sz = size * (n ? 2.9 : 1.3);
        centered(over, display, sz, sz * 1.15);
      }
      if (over && title) y += 0.04 * INCH;
      if (title) centered(title, display, size * 1.32, size * 1.32 * 1.25);
    } else {
      if (over) centered(upper(over, book.lang), display, size * (title ? 0.86 : 1.35), size * (title ? 0.86 : 1.35) * 1.35, size * 0.17);
      if (over && title) y += 0.08 * INCH;
      if (title) centered(title, display, size * 1.55, size * 1.55 * 1.25);
    }
    if (spec.ornament && (over || title)) {
      y += 0.16 * INCH;
      ornament(y);
    }
    y += 0.42 * INCH;
  };

  const sections = book.sections;
  const pageOf = (kind: PageKind) => sections.find((s) => s.kind === "page" && s.page === kind) as Extract<BookSection, { kind: "page" }> | undefined;

  // Livre-jeu pour l'écran (#123) : la couverture en première page, à fond perdu (rognée au format de la page).
  if (screen && book.cover && book.images?.[book.cover]) {
    const img = book.images[book.cover];
    newPage("front");
    page.plate = true;
    const scale = Math.max(g.width / Math.max(img.width, 1), g.height / Math.max(img.height, 1));
    const w = img.width * scale;
    const h = img.height * scale;
    page.images = [{ name: book.cover, x: (g.width - w) / 2, y: (g.height - h) / 2, width: w, height: h }];
  }

  // Page de titre (page 1 du fichier, à droite) : celle de l'auteur s'il l'a écrite.
  newPage("front");
  {
    const own = pageOf("titre")?.blocks.filter((b): b is Extract<Block, { kind: "paragraph" }> => b.kind === "paragraph") ?? [];
    const title = own.length > 0 ? runsText(own[0].runs) : book.title;
    const author = own.length > 1 ? runsText(own[own.length - 1].runs) : book.author;
    y = 1.6 * INCH;
    centered(title, display, size * 2.3, size * 2.3 * 1.15);
    for (const sub of own.slice(1, -1)) {
      y += 0.18 * INCH;
      centered(runsText(sub.runs), "italic", size * 1.15, size * 1.15 * 1.3);
    }
    if (author) {
      y += 1.3 * INCH;
      centered(upper(author, book.lang), "regular", size * 0.95, size * 0.95 * 1.3, size * 0.95 * 0.2);
    }
  }

  // Au dos : la page de copyright, celle de l'auteur ou la page standard, en bas de page.
  newPage("front");
  {
    const sz = size * 0.78;
    const lead = sz * 1.5;
    const own = pageOf("copyright")?.blocks.filter((b): b is Extract<Block, { kind: "paragraph" }> => b.kind === "paragraph").map((b) => b.runs) ?? [];
    // Sans nom d'auteur, la ligne s'arrête à l'année.
    const name = book.author;
    const paras: Run[][] =
      own.length > 0
        ? [...own]
        : [
            [{ text: fill(strings.copyright, { year: book.year, name }).trim() }],
            [{ text: strings.rights }],
            [{ text: strings.reproduction }],
            ...(options.fiction ? [[{ text: strings.fiction }]] : []),
          ];
    if (options.isbn && !paras.some((p) => /isbn/i.test(runsText(p)))) paras.push([{ text: fill(strings.isbn, { isbn: options.isbn }) }]);
    // Hauteur du bloc mesurée à blanc, pour le poser en bas de la page.
    const count = paras.reduce((n, runs) => n + wordsOf(runs, false).reduce((m, words) => m + breakLines(words, sz, measure, () => ({ width: g.measure, offset: 0 })).length, 0), 0);
    const height = count * lead + (paras.length - 1) * sz * 0.75;
    y = Math.max(0, g.textHeight - height);
    paras.forEach((runs, i) => {
      if (i > 0) y += sz * 0.75;
      paragraph(runs, { align: "left", sz, lead, role: "front" });
    });
  }

  // Dédicace et épigraphe, chacune en belle page.
  for (const kind of ["dedicace", "epigraphe"] as const) {
    const own = pageOf(kind);
    if (!own || own.blocks.length === 0) continue;
    recto("front");
    y = 1.7 * INCH;
    const paras = own.blocks.filter((b): b is Extract<Block, { kind: "paragraph" }> => b.kind === "paragraph");
    paras.forEach((b, i) => {
      if (i > 0) y += size * 0.6;
      // L’auteur d’une citation (la dernière ligne, après un tiret) en romain.
      const attribution = kind === "epigraphe" && i === paras.length - 1 && paras.length > 1 && /^[—–-]/.test(runsText(b.runs).trim());
      paragraph(b.runs, { align: "center", italic: !attribution, sz: attribution ? size * 0.9 : size, role: "front" });
    });
  }

  // Sommaire : récit et pages de fin, chacun avec sa page.
  const story = sections.filter((s) => s.kind === "chapter" || s.page === "prologue" || s.page === "epilogue");
  const backOwn = sections.filter((s) => s.kind === "page" && (s.page === "remerciements" || s.page === "auteur"));
  const hasNote = options.thanks || !!options.website || !!options.newsletter;
  const alsoBy = options.alsoBy.split("\n").map((l) => l.trim()).filter(Boolean);
  const titleOf = (s: BookSection) => (s.kind === "chapter" ? s.toc : s.title);
  const tocStory = story.filter((s) => !(s.kind === "chapter" && s.section !== undefined));
  const tocTitles = [...tocStory.map(titleOf), ...(hasNote ? [strings.thanksTitle] : []), ...backOwn.map(titleOf), ...(alsoBy.length > 0 ? [strings.alsoBy] : [])];
  if (options.toc && tocTitles.length > 0) {
    recto("front");
    y = 0.6 * INCH;
    centered(upper(strings.contents, book.lang), "regular", size * 1.05, size * 1.05 * 1.3, size * 1.05 * 0.22);
    y += 0.45 * INCH;
    tocTitles.forEach((title, i) => {
      const n = folios?.[i];
      const label = n && !gamebook ? String(n) : "";
      const numberWidth = measure(label || "000", "regular", size) + size;
      const words = title.split(/\s+/).filter(Boolean).map((t) => ({ pieces: [{ text: t, font: "regular" as FontStyle }] }));
      const lines = breakLines(words, size, measure, () => ({ width: g.measure - numberWidth, offset: 0 }));
      if (roomLines() < lines.length) newPage("front");
      lines.forEach((line, k) => {
        const by = baseline(y, leading, size);
        page.texts.push(...placeLine(line, left(page), by, size, measure, "left"));
        if (k === lines.length - 1 && label) page.texts.push({ x: left(page) + g.measure - measure(label, "regular", size), y: by, text: label, font: "regular", size });
        y += leading;
      });
      y += size * 0.35;
    });
  }

  // Le récit : chaque partie en belle page ; la première est la page 1. Les sections d'un livre-jeu se suivent :
  // la première en belle page, les autres sous la précédente, jamais leur numéro seul en bas de page.
  let firstStory = -1;
  const marks: { page: number; n: number }[] = [];
  const anchors: Record<number, { page: number; y: number }> = {};
  let inSections = false;
  for (const s of story) {
    const section = s.kind === "chapter" ? s.section : undefined;
    if (section !== undefined) {
      // Le numéro garde avec lui le début de sa section : deux lignes, ou l'image entière si elle vient d'abord
      // (sinon il passe à la page suivante, jamais seul en bas de page).
      const sz = size * 1.3;
      const gap = y > 0 ? leading * 1.2 : 0;
      const head = sz * 1.3 + leading * 0.4;
      const lead = s.blocks.find((b) => b.kind !== "image" || !!book.images?.[b.name]);
      const need =
        lead?.kind === "image" ? leading / 2 + fit(lead.name, g.measure, lead.place === "page" ? g.textHeight - head - leading / 2 : g.textHeight * INLINE_MAX).h : leading * 2;
      if (!inSections) recto("story", true);
      else if (g.textHeight - y < gap + head + need - 0.01) newPage("story");
      else y += gap;
      if (firstStory < 0) firstStory = pages.length - 1;
      entries.push({ title: titleOf(s), page: pages.length - 1 });
      marks.push({ page: pages.length - 1, n: section });
      anchors[section] = { page: pages.length - 1, y: g.top + y };
      centered(String(section), "bold", sz, sz * 1.3);
      y += leading * 0.4;
      prose(s.blocks, { opening: false, role: "story", section });
      inSections = true;
      continue;
    }
    inSections = false;
    recto("story", true);
    if (firstStory < 0) firstStory = pages.length - 1;
    entries.push({ title: titleOf(s), page: pages.length - 1 });
    if (s.kind === "chapter") chapterHead(s.label, s.title, s.number);
    else chapterHead("", s.title);
    prose(s.blocks, { opening: true, role: "story" });
  }
  flushPlates();
  // Feuille d'aventure (#123) : une case par fait à cocher, une ligne par compteur, à photocopier.
  if (gamebook && book.sheet && book.sheet.facts.length > 0) {
    recto("back", true);
    entries.push({ title: book.sheet.title, page: pages.length - 1 });
    chapterHead("", book.sheet.title);
    if (book.sheet.intro) {
      paragraph([{ text: book.sheet.intro }], { align: "center", role: "back", italic: true });
      y += leading;
    }
    const box = size * 0.85;
    for (const fact of book.sheet.facts) {
      const rows = fact.kind === "int" ? 2 : 1;
      if (roomLines(leading * 1.6) < rows) newPage("back");
      const by = baseline(y, leading, size);
      const x = left(page);
      if (fact.kind === "bool") {
        (page.shapes ??= []).push({ kind: "box", x, y: by - box * 0.85, width: box, height: box });
        const words = fact.label.split(/\s+/).filter(Boolean).map((t) => ({ pieces: [{ text: t, font: "regular" as FontStyle }] }));
        const line = breakLines(words, size, measure, () => ({ width: g.measure - box * 1.8, offset: 0 }))[0];
        page.texts.push(...placeLine(line, x + box * 1.8, by, size, measure, "left"));
      } else {
        const label = `${fact.label}${punct(":", book.lang)}`;
        const w = Math.min(measure(label, "regular", size) + size * 0.6, g.measure * 0.6);
        page.texts.push({ x, y: by, text: label, font: "regular", size });
        (page.shapes ??= []).push({ kind: "line", x: x + w, y: by + 2, width: g.measure - w, height: 0 });
        y += leading * 1.6;
        (page.shapes ??= []).push({ kind: "line", x: x + w, y: baseline(y, leading, size) + 2, width: g.measure - w, height: 0 });
      }
      y += leading * 1.6;
    }
  }

  // Les pages de fin : la première en belle page, les suivantes à la suite.
  let firstBack = true;
  const backPage = (title: string) => {
    if (firstBack) recto("back", true);
    else newPage("back", true);
    firstBack = false;
    entries.push({ title, page: pages.length - 1 });
    chapterHead("", title);
  };
  if (hasNote) {
    backPage(strings.thanksTitle);
    if (options.thanks) {
      for (const para of fill(strings.thanksText, { title: book.title }).split(/\n+/)) {
        paragraph([{ text: para }], { align: "justify", role: "back" });
        y += size * 0.7;
      }
    }
    const reach = [options.website && [strings.website, options.website], options.newsletter && [strings.newsletter, options.newsletter]].filter(Boolean) as string[][];
    if (reach.length > 0) {
      y += size * 1.4;
      centered(upper(strings.stayInTouch, book.lang), "regular", size * 0.85, leading, size * 0.85 * 0.18);
      for (const [label, value] of reach) {
        y += size * 0.35;
        centered(`${label} ${value}`, "regular", size, leading);
      }
    }
  }
  for (const s of backOwn) {
    backPage(titleOf(s));
    prose(s.blocks, { opening: false, role: "back", flush: true });
  }
  if (alsoBy.length > 0) {
    backPage(strings.alsoBy);
    for (const line of alsoBy) {
      centered(line, "italic", size, leading);
      y += size * 0.45;
    }
  }

  // Nombre de pages pair : le livre finit sur une page de gauche (pas pour l'écran, qui n'a pas de feuillets).
  flushPlates();
  if (pages.length % 2 === 1 && !screen) newPage("blank");

  // Titres courants (auteur à gauche, titre à droite) et folios aux coins extérieurs.
  const headSize = size * 0.7;
  const folioSize = size * 0.82;
  pages.forEach((p, i) => {
    if (p.role === "blank") {
      p.texts = [];
      return;
    }
    if (firstStory >= 0 && i >= firstStory && (p.role === "story" || p.role === "back")) {
      p.folio = i - firstStory + 1;
      // Une illustration compte dans la pagination, sans numéro ni titre courant imprimés ; un livre-jeu n'imprime
      // ni folio ni titre courant.
      if (p.plate || gamebook) return;
      const label = String(p.folio);
      const w = measure(label, "regular", folioSize);
      const by = g.height - BOTTOM * INCH + 0.2 * INCH + folioSize * 0.8;
      p.texts.push({ x: p.recto ? g.width - g.outside - w : g.outside, y: by, text: label, font: "regular", size: folioSize, muted: true });
    }
    if (p.role === "story" && !p.opening && !gamebook) {
      const head = upper((p.recto ? book.title : book.author || book.title).trim(), book.lang);
      const spacing = headSize * 0.16;
      const w = measure(head, "regular", headSize, spacing);
      if (head) p.texts.push({ x: left(p) + Math.max(0, (g.measure - w) / 2), y: g.top - 0.18 * INCH, text: head, font: "regular", size: headSize, spacing, muted: true });
    }
  });

  // Livre-jeu : les pages de chaque section, pour savoir ce que le lecteur voit sur une double page (lot 13).
  let spans: Record<number, [number, number]> | undefined;
  if (marks.length > 0) {
    spans = {};
    let lastStory = marks[marks.length - 1].page;
    while (lastStory + 1 < pages.length && pages[lastStory + 1].role === "story") lastStory++;
    marks.forEach((m, k) => {
      const next = marks[k + 1];
      const end = !next ? lastStory : next.page > m.page && startsWithSection(pages[next.page], next.n) ? next.page - 1 : next.page;
      spans![m.n] = [m.page, Math.max(m.page, end)];
    });
  }

  return { width: g.width, height: g.height, gutter, pages, entries, ...(spans ? { sections: spans, anchors } : {}), ...(screen ? { screen: true } : {}) };
}

/** La page commence-t-elle par le numéro de la section `n` (sinon, elle commence par la suite de la précédente) ? */
function startsWithSection(page: PrintPage, n: number): boolean {
  const top = [...page.texts].sort((a, b) => a.y - b.y)[0];
  return !!top && top.font === "bold" && top.text === String(n);
}

/** Style employé : un livre-jeu garde la mise en page classique (#258). */
export const styleFor = (book: BookDoc, style: BookStyle): BookStyle => (book.sections.some((s) => s.kind === "chapter" && s.section !== undefined) ? "classic" : style);

/**
 * Le livre composé. Le grand fond dépend du nombre de pages : on recompose tant qu'il change (il ne fait
 * que grandir, donc cela s'arrête), puis une dernière fois avec les numéros de page du sommaire.
 */
export function layoutPaperback(source: BookDoc, options: PrintOptions, strings: BookStrings, metrics: Metrics, pagesGuess = 200, wanted: BookStyle = DEFAULT_BOOK_STYLE): BookLayout {
  const style = styleFor(source, wanted);
  // Notes de bas de page : « [n] » dans le texte, les notes à la fin de leur chapitre ou de leur page du livre.
  const book: BookDoc = { ...source, sections: source.sections.map((sec) => ({ ...sec, blocks: endnotes(sec.blocks, source.notesTitle ?? "Notes") })) };
  // Livre-jeu pour l'écran (#123) : pas de reliure, les deux marges sont celles du bord extérieur.
  if (options.screen && book.sections.some((s) => s.kind === "chapter" && s.section !== undefined)) {
    // Les renvois en gras (et soulignés au dessin), pour qu'on les voie et qu'on les touche.
    const bold = (blocks: Block[]) => blocks.map((b): Block => (b.kind === "paragraph" && b.runs.some((r) => r.chapter !== undefined) ? { ...b, runs: b.runs.map((r) => (r.chapter !== undefined ? { ...r, bold: true } : r)) } : b));
    return compose({ ...book, sections: book.sections.map((s) => ({ ...s, blocks: bold(s.blocks) })) }, options, strings, metrics, KDP_TRIMS[options.trim].outside, style);
  }
  let gutter = gutterFor(Math.max(KDP_MIN_PAGES, pagesGuess));
  let layout = compose(book, options, strings, metrics, gutter, style);
  for (let pass = 0; pass < 8; pass++) {
    const needed = gutterFor(layout.pages.length);
    if (needed <= gutter) break;
    gutter = needed;
    layout = compose(book, options, strings, metrics, gutter, style);
  }
  if (options.toc) {
    const folios = layout.entries.map((e) => layout.pages[e.page]?.folio ?? 0);
    layout = compose(book, options, strings, metrics, gutter, style, folios);
  }
  return layout;
}

// ---------------------------------------------------------------------------------------------------------
// Gabarit de couverture

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CoverLayout {
  width: number;
  height: number;
  bleed: Box[];
  trim: Box;
  back: Box;
  spine: Box;
  front: Box;
  /** Zones où garder le texte. */
  safe: Box[];
  barcode: Box;
  spineInches: number;
  spineText: boolean;
}

/** Mesures du gabarit (points, origine en haut à gauche) : dos, fond perdu, zones sûres, code-barres. */
export function coverLayout(trim: TrimId, paper: PaperId, pages: number): CoverLayout {
  const t = KDP_TRIMS[trim];
  const bleed = 0.125;
  const safe = 0.125;
  const spine = spineInches(pages, paper);
  const W = bleed + t.width + spine + t.width + bleed;
  const H = bleed + t.height + bleed;
  const box = (x: number, y: number, w: number, h: number): Box => ({ x: x * INCH, y: y * INCH, width: w * INCH, height: h * INCH });
  const backX = bleed;
  const spineX = bleed + t.width;
  const frontX = spineX + spine;
  return {
    width: W * INCH,
    height: H * INCH,
    bleed: [box(0, 0, W, bleed), box(0, H - bleed, W, bleed), box(0, 0, bleed, H), box(W - bleed, 0, bleed, H)],
    trim: box(bleed, bleed, W - 2 * bleed, H - 2 * bleed),
    back: box(backX, bleed, t.width, t.height),
    spine: box(spineX, bleed, spine, t.height),
    front: box(frontX, bleed, t.width, t.height),
    safe: [
      box(backX + safe, bleed + safe, t.width - 2 * safe, t.height - 2 * safe),
      box(frontX + safe, bleed + safe, t.width - 2 * safe, t.height - 2 * safe),
      ...(spine > 0.125 ? [box(spineX + 0.0625, bleed + safe, spine - 0.125, t.height - 2 * safe)] : []),
    ],
    barcode: box(backX + t.width - 0.25 - 2, bleed + t.height - 0.25 - 1.2, 2, 1.2),
    spineInches: spine,
    spineText: pages >= SPINE_TEXT_PAGES,
  };
}
