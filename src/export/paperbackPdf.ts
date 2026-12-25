// PDF du livre broché (intérieur prêt pour KDP) et de son gabarit de couverture. La mise en page vient de
// paperback.ts (pure) ; ici on charge la police (Crimson Text, licence OFL, avec son italique et son gras),
// les motifs de césure de la langue du livre, puis on dessine. Ce module, ses polices et la césure ne
// sont chargés qu'au moment d'exporter (import dynamique depuis index.ts).

import { PDFDocument, degrees, popGraphicsState, pushGraphicsState, rgb, setCharacterSpacing, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import regularData from "../assets/fonts/CrimsonText-Regular.ttf?inline";
import italicData from "../assets/fonts/CrimsonText-Italic.ttf?inline";
import boldData from "../assets/fonts/CrimsonText-Bold.ttf?inline";
import boldItalicData from "../assets/fonts/CrimsonText-BoldItalic.ttf?inline";
import { addOutline } from "./outline";
import { typoCode, typoRules } from "../typoRules";
import {
  KDP_MAX_PAGES,
  KDP_MIN_PAGES,
  KDP_TRIMS,
  coverLayout,
  hyphenateBook,
  layoutPaperback,
  spineInches,
  styleFor,
  type BookDoc,
  type BookLayout,
  type BookStrings,
  type FontStyle,
  type Metrics,
  type PrintPage,
  type PaperId,
  type PrintOptions,
  type TrimId,
} from "./paperback";
import { inkOn, layoutFullCover, shadowPasses, type CoverFont, type FullCoverInput, type FullCoverLayout } from "./fullCover";
import { COVER_FONT_SPECS, coverFontFor, resolveCoverFont, type CoverFontFile, type CoverFontSet } from "./coverFonts";
import { woffToSfnt } from "./woff";
import { BOOK_STYLE_SPECS, DEFAULT_BOOK_STYLE, type BodyFont, type BookStyle, type DisplayFont } from "./bookStyles";
import garamondUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff?url";
import garamondItalicUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff?url";
import garamondBoldUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff?url";
import garamondBoldItalicUrl from "@fontsource/eb-garamond/files/eb-garamond-latin-700-italic.woff?url";
import literataUrl from "@fontsource/literata/files/literata-latin-400-normal.woff?url";
import literataItalicUrl from "@fontsource/literata/files/literata-latin-400-italic.woff?url";
import literataBoldUrl from "@fontsource/literata/files/literata-latin-700-normal.woff?url";
import literataBoldItalicUrl from "@fontsource/literata/files/literata-latin-700-italic.woff?url";
import playfairUrl from "@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff?url";
import playfairBoldUrl from "@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff?url";
import plexSansUrl from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url";
import plexSansBoldUrl from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url";
import oswaldUrl from "@fontsource/oswald/files/oswald-latin-400-normal.woff?url";
import oswaldBoldUrl from "@fontsource/oswald/files/oswald-latin-600-normal.woff?url";
import dancingBoldUrl from "@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff?url";
import cinzelUrl from "@fontsource/cinzel/files/cinzel-latin-400-normal.woff?url";
import cinzelBoldUrl from "@fontsource/cinzel/files/cinzel-latin-700-normal.woff?url";
import type { CoverArt } from "./coverImage";

const fromDataUri = (uri: string) => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
/** Hauteur des capitales de Crimson Text, en fraction du corps (656 / 1024). */
const CAP_HEIGHT = 0.64;
const SHY = "\u00ad";
/** L'espace fine insécable n'est pas dans Crimson Text : une espace insécable ordinaire la remplace. */
const noThinSpace = (s: string) => s.replace(/\u202f/g, "\u00a0");

type TextStyle = Exclude<FontStyle, "display">;

async function embedFonts(pdf: PDFDocument): Promise<Record<TextStyle, PDFFont>> {
  pdf.registerFontkit(fontkit);
  const [regular, italic, bold, boldItalic] = await Promise.all(
    [regularData, italicData, boldData, boldItalicData].map((data) => pdf.embedFont(fromDataUri(data), { subset: true })),
  );
  return { regular, italic, bold, boldItalic };
}

// ---------- Polices des styles du livre (#258) ----------

const TEXT_STYLES: TextStyle[] = ["regular", "italic", "bold", "boldItalic"];
const BODY_FONTS: Record<Exclude<BodyFont, "crimson">, Record<TextStyle, string>> = {
  garamond: { regular: garamondUrl, italic: garamondItalicUrl, bold: garamondBoldUrl, boldItalic: garamondBoldItalicUrl },
  literata: { regular: literataUrl, italic: literataItalicUrl, bold: literataBoldUrl, boldItalic: literataBoldItalicUrl },
};
const CRIMSON: Record<TextStyle, string> = { regular: regularData, italic: italicData, bold: boldData, boldItalic: boldItalicData };

/** Ce que fontkit dit d'une police : ses lettres, et la boîte d'une lettre. */
interface FontFace {
  unitsPerEm: number;
  hasGlyphForCodePoint: (cp: number) => boolean;
  glyphForCodePoint: (cp: number) => { bbox: { minX: number; maxY: number } };
}
const faceOf = (data: Uint8Array) => fontkit.create(data as never) as unknown as FontFace;

interface BookFonts {
  bytes: Record<FontStyle, Uint8Array>;
  metrics: Pick<Metrics, "capHeight" | "displayCapHeight" | "bearing">;
  /** Une police du style n'a pas toutes les lettres du livre : Crimson Text (ou la police du texte) la remplace. */
  fallback: boolean;
}

/** Toutes les lettres imprimées du livre. */
function bookLetters(book: BookDoc, more: string[]): Set<number> {
  const out = new Set<number>();
  const add = (s: string) => {
    for (const ch of noThinSpace(s)) if (ch > " " && ch !== SHY) out.add(ch.codePointAt(0)!);
  };
  add(book.title + book.title.toLocaleUpperCase(book.lang) + book.author + book.author.toLocaleUpperCase(book.lang));
  more.forEach(add);
  for (const s of book.sections) {
    if (s.kind === "chapter") add(s.label.toLocaleUpperCase(book.lang));
    add(s.title);
    for (const b of s.blocks) {
      if (b.kind === "image") add(b.alt ?? "");
      else for (const r of b.runs) add(r.text);
    }
  }
  return out;
}

/** Polices d'un style, mesurées ; seules celles du style sont chargées. Une lettre absente fait revenir à une police qui l'a. */
async function bookFonts(book: BookDoc, style: BookStyle, more: string[]): Promise<BookFonts> {
  const crimson = Object.fromEntries(TEXT_STYLES.map((f) => [f, fromDataUri(CRIMSON[f])])) as Record<TextStyle, Uint8Array>;
  const spec = BOOK_STYLE_SPECS[style];
  if (style === "classic") return { bytes: { ...crimson, display: crimson.regular }, metrics: { capHeight: CAP_HEIGHT }, fallback: false };
  const letters = [...bookLetters(book, more)];
  const base = faceOf(crimson.regular);
  // Une lettre que Crimson Text n'a pas non plus ne justifie pas d'en changer.
  const covers = (face: FontFace) => letters.every((cp) => face.hasGlyphForCodePoint(cp) || !base.hasGlyphForCodePoint(cp));
  const load = async (url: string) => woffToSfnt(new Uint8Array(await (await fetch(url).then((r) => (r.ok ? r : Promise.reject(new Error(`police ${url}`))))).arrayBuffer()));
  let text = crimson;
  let fallback = false;
  if (spec.body !== "crimson") {
    const urls = BODY_FONTS[spec.body];
    // Police introuvable : le livre se compose quand même, en Crimson Text.
    const loaded = await Promise.all(TEXT_STYLES.map((f) => load(urls[f]))).catch(() => null);
    if (loaded?.every((b) => covers(faceOf(b)))) text = Object.fromEntries(TEXT_STYLES.map((f, i) => [f, loaded[i]])) as Record<TextStyle, Uint8Array>;
    else fallback = true;
  }
  let display = text.regular;
  if (spec.display) {
    const bytes = await coverFontBytes(spec.display).catch(() => null);
    if (bytes && covers(faceOf(bytes))) display = bytes;
    else fallback = true;
  }
  const faces = { regular: faceOf(text.regular), bold: faceOf(text.bold), display: faceOf(display) };
  const cap = (face: FontFace) => face.glyphForCodePoint(72).bbox.maxY / face.unitsPerEm;
  return {
    bytes: { ...text, display },
    metrics: {
      capHeight: cap(faces.regular),
      displayCapHeight: cap(faces.display),
      bearing: (letter, font) => {
        const face = font === "display" ? faces.display : font === "bold" ? faces.bold : faces.regular;
        return face.glyphForCodePoint(letter.codePointAt(0)!).bbox.minX / face.unitsPerEm;
      },
    },
    fallback,
  };
}

/** Police des titres d'un style, en TTF, pour l'intégrer à un EPUB (#259). */
export const displayFontBytes = (font: DisplayFont): Promise<Uint8Array> => coverFontBytes(font);

async function embedBookFonts(pdf: PDFDocument, bytes: BookFonts["bytes"]): Promise<Record<FontStyle, PDFFont>> {
  pdf.registerFontkit(fontkit);
  const text = await Promise.all(TEXT_STYLES.map((f) => pdf.embedFont(bytes[f], { subset: true })));
  const display = bytes.display === bytes.regular ? text[0] : await pdf.embedFont(bytes.display, { subset: true });
  return { regular: text[0], italic: text[1], bold: text[2], boldItalic: text[3], display };
}

/** Motifs de césure livrés (typoRules.ts, `hyphen`) : imports écrits en entier pour que Vite les découpe. */
const HYPHEN_PATTERNS = {
  fr: () => import("hyphen/fr"),
  "en-us": () => import("hyphen/en-us"),
  "en-gb": () => import("hyphen/en-gb"),
  es: () => import("hyphen/es"),
  // Catalan : règles écrites pour MondoWrite (les motifs de TeX sont sous LPPL, incompatible avec l'AGPL).
  ca: () => import("./hyphenRules/ca"),
} as const;

/**
 * Lettre qui lie deux parties d'un même mot pour la césure : l'ela geminada du catalan (`col·legi`), coupée à la place
 * du point (`col-` / `legi`). Ailleurs, le point médian sépare des mots, comme avant.
 */
const WORD_JOINERS: Partial<Record<keyof typeof HYPHEN_PATTERNS, string>> = { ca: "·" };

/** Césure de la langue du livre (français, anglais, espagnol, catalan) ; aucune pour une langue dont les motifs ne sont pas livrés. */
async function hyphenator(lang: string): Promise<{ hy: (word: string) => string; joiner?: string } | null> {
  const code = lang.toLowerCase();
  const patterns = code === "en-au" ? "en-gb" : typoRules(code).hyphen;
  const load = patterns && (code.startsWith("en") || typoCode(code) !== "en") ? HYPHEN_PATTERNS[patterns] : null;
  if (!load) return null;
  try {
    type Hyphenator = { hyphenateSync: (text: string, options?: { hyphenChar?: string; minWordLength?: number }) => string };
    const mod = (await load()) as unknown as { default?: Hyphenator } & Partial<Hyphenator>;
    const hy = (mod.default ?? mod) as Hyphenator;
    return { hy: (word) => hy.hyphenateSync(word, { hyphenChar: SHY, minWordLength: 6 }), joiner: patterns ? WORD_JOINERS[patterns] : undefined };
  } catch {
    return null;
  }
}

export interface PreparedPaperback {
  pages: number;
  spine: number;
  tooFew: boolean;
  tooMany: boolean;
  layout: BookLayout;
  /** Une police du style n'avait pas toutes les lettres du livre : une autre la remplace. */
  fontFallback: boolean;
  save: () => Promise<Uint8Array>;
  /** L'ouverture du premier chapitre, seule dans un PDF (aperçu de la fenêtre) ; null pour un livre sans chapitre. */
  opening: () => Promise<Uint8Array | null>;
}

/** Compose le livre (nombre de pages connu tout de suite) ; `save` dessine le PDF. */
export async function preparePaperback(book: BookDoc, options: PrintOptions, strings: BookStrings, wanted: BookStyle = DEFAULT_BOOK_STYLE): Promise<PreparedPaperback> {
  const style = styleFor(book, wanted);
  const pdf = await PDFDocument.create();
  const chosen = await bookFonts(book, style, [options.alsoBy, ...Object.values(strings)]);
  const fonts = await embedBookFonts(pdf, chosen.bytes);
  const hy = await hyphenator(book.lang);
  const source = hy ? hyphenateBook(book, hy.hy, hy.joiner) : book;
  const layout = layoutPaperback(source, options, strings, { width: (text, font, size) => fonts[font].widthOfTextAtSize(noThinSpace(text), size), ...chosen.metrics }, undefined, style);
  const pages = layout.pages.length;
  let saved: Promise<Uint8Array> | null = null;
  return {
    pages,
    spine: spineInches(pages, options.paper),
    tooFew: pages < KDP_MIN_PAGES,
    tooMany: pages > KDP_MAX_PAGES[options.paper],
    layout,
    fontFallback: chosen.fallback,
    opening: async () => {
      const first = layout.pages.find((p) => p.opening && p.role === "story");
      if (!first) return null;
      const one = await PDFDocument.create();
      await drawPages(one, await embedBookFonts(one, chosen.bytes), [first]);
      return one.save();
    },
    // Le PDF ne se dessine qu'une fois, même si l'on enregistre deux fois.
    save: () => (saved ??= draw()),
  };
  /** Dessine ces pages dans `pdf` (le livre entier, ou la seule page de l'aperçu). */
  async function drawPages(pdf: PDFDocument, fonts: Record<FontStyle, PDFFont>, sheets: PrintPage[]) {
    const ink = rgb(0, 0, 0);
    const muted = rgb(0.2, 0.2, 0.2);
    // Chaque image n'est intégrée qu'une fois, même posée sur plusieurs pages.
    const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedJpg>> | null>();
    const imageOf = async (name: string) => {
      if (!embedded.has(name)) {
        const data = book.images?.[name]?.data;
        embedded.set(name, data ? await pdf.embedJpg(data).catch(() => null) : null);
      }
      return embedded.get(name) ?? null;
    };
    // Livre-jeu pour l'écran (#123) : les renvois en couleur, cliquables vers le numéro de leur section.
    const linkInk = rgb(0.1, 0.32, 0.62);
    const links = layout.screen && layout.anchors ? layout.anchors : null;
    const printed = sheets.map(() => pdf.addPage([layout.width, layout.height]));
    for (const [i, sheet] of sheets.entries()) {
      const page = printed[i];
      for (const im of sheet.images ?? []) {
        const image = await imageOf(im.name);
        if (image) page.drawImage(image, { x: im.x, y: layout.height - im.y - im.height, width: im.width, height: im.height });
      }
      for (const sh of sheet.shapes ?? []) {
        if (sh.kind === "diamond") {
          const [w, h] = [sh.width / 2, sh.height / 2];
          page.drawSvgPath(`M ${w} 0 L ${sh.width} ${h} L ${w} ${sh.height} L 0 ${h} Z`, { x: sh.x, y: layout.height - sh.y, color: ink, borderWidth: 0 });
        } else if (sh.kind === "rule") page.drawLine({ start: { x: sh.x, y: layout.height - sh.y }, end: { x: sh.x + sh.width, y: layout.height - sh.y }, thickness: 0.6, color: ink });
        else if (sh.kind === "box") page.drawRectangle({ x: sh.x, y: layout.height - sh.y - sh.height, width: sh.width, height: sh.height, borderColor: ink, borderWidth: 0.6 });
        else page.drawLine({ start: { x: sh.x, y: layout.height - sh.y }, end: { x: sh.x + sh.width, y: layout.height - sh.y }, thickness: 0.4, color: muted });
      }
      for (const t of sheet.texts) {
        const target = links && t.link !== undefined ? links[t.link] : undefined;
        const draw = () => page.drawText(noThinSpace(t.text), { x: t.x, y: layout.height - t.y, size: t.size, font: fonts[t.font], color: target ? linkInk : t.muted ? muted : ink });
        if (t.spacing) {
          page.pushOperators(pushGraphicsState(), setCharacterSpacing(t.spacing));
          draw();
          page.pushOperators(popGraphicsState());
        } else draw();
        if (target && printed[target.page]) {
          const w = fonts[t.font].widthOfTextAtSize(noThinSpace(t.text), t.size);
          const base = layout.height - t.y;
          // Souligné, comme un lien.
          page.drawLine({ start: { x: t.x, y: base - t.size * 0.12 }, end: { x: t.x + w, y: base - t.size * 0.12 }, thickness: Math.max(0.5, t.size * 0.06), color: linkInk });
          const annot = pdf.context.obj({
            Type: "Annot",
            Subtype: "Link",
            Rect: [t.x - 1, base - t.size * 0.3, t.x + w + 1, base + t.size * 0.9],
            Border: [0, 0, 0],
            Dest: [printed[target.page].ref, "XYZ", null, layout.height - target.y + t.size, null],
          });
          page.node.addAnnot(pdf.context.register(annot));
        }
      }
    }
  }
  async function draw() {
    await drawPages(pdf, fonts, layout.pages);
    addOutline(pdf, layout.entries);
    pdf.setTitle(book.title);
    if (book.author) pdf.setAuthor(book.author);
    pdf.setLanguage(book.lang);
    pdf.setCreator("MondoWrite");
    return pdf.save();
  }
}

/** Textes du gabarit de couverture. */
export interface CoverStrings {
  back: string;
  front: string;
  spine: string;
  barcode: string;
  /** « Couverture entière : {w} × {h} in ({wmm} × {hmm} mm), fond perdu compris » */
  full: string;
  /** « Format : {w} × {h} in · {pages} pages · {paper} » */
  trim: string;
  /** « Dos : {s} in ({smm} mm) » */
  spineSize: string;
  noSpineText: string;
  legend: string;
  howTo: string;
  paper: Record<PaperId, string>;
}

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
const inches = (n: number) => n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
const mm = (n: number) => (n * 25.4).toFixed(1);

/** Gabarit de couverture : plats, dos, fond perdu, zones sûres et place du code-barres, chacun nommé. */
export async function buildCoverTemplate(trim: TrimId, paper: PaperId, pages: number, info: { title: string; author: string }, s: CoverStrings): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const fonts = await embedFonts(pdf);
  const c = coverLayout(trim, paper, pages);
  const page = pdf.addPage([c.width, c.height]);
  const H = c.height;
  const blue = rgb(0.12, 0.31, 0.54);
  const red = rgb(0.75, 0.22, 0.17);
  const rect = (b: { x: number; y: number; width: number; height: number }, o: Parameters<typeof page.drawRectangle>[0] = {}) =>
    page.drawRectangle({ x: b.x, y: H - b.y - b.height, width: b.width, height: b.height, ...o });

  rect({ x: 0, y: 0, width: c.width, height: c.height }, { color: rgb(0.965, 0.835, 0.835) });
  rect(c.trim, { color: rgb(1, 1, 1), borderColor: red, borderWidth: 0.75 });
  rect(c.spine, { color: rgb(0.933, 0.953, 0.98), borderColor: blue, borderWidth: 0.5 });
  for (const safe of c.safe) rect(safe, { borderColor: blue, borderWidth: 0.5, borderDashArray: [3, 3] });
  rect(c.barcode, { color: rgb(1, 0.97, 0.84), borderColor: rgb(0.72, 0.58, 0.04), borderWidth: 0.75 });

  const centered = (text: string, box: { x: number; width: number }, y: number, size: number, font: PDFFont, color = blue) => {
    const w = font.widthOfTextAtSize(text, size);
    page.drawText(text, { x: box.x + (box.width - w) / 2, y: H - y, size, font, color });
  };
  const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
  centered(s.back, c.back, mid(c.back), 20, fonts.regular, rgb(0.62, 0.71, 0.81));
  centered(s.front, c.front, mid(c.front), 20, fonts.regular, rgb(0.62, 0.71, 0.81));
  centered(s.barcode, c.barcode, mid(c.barcode) - 2, 8, fonts.regular, rgb(0.49, 0.4, 0.03));
  centered("2 × 1.2 in", c.barcode, mid(c.barcode) + 10, 8, fonts.regular, rgb(0.49, 0.4, 0.03));
  // Dos : son nom écrit dans le sens de la hauteur, s'il y a la place.
  if (c.spine.width > 0.3 * 72) {
    const w = fonts.regular.widthOfTextAtSize(s.spine, 8);
    page.drawText(s.spine, { x: c.spine.x + c.spine.width / 2 - 3, y: H - mid(c.spine) + w / 2, size: 8, font: fonts.regular, color: blue, rotate: degrees(-90) });
  }

  // Les mesures, en haut du premier plat, dans sa zone sûre.
  const t = KDP_TRIMS[trim];
  const W = c.width / 72;
  const Hin = c.height / 72;
  const lines = [
    { text: [info.title, info.author].filter(Boolean).join(" · "), font: fonts.bold },
    { text: fill(s.full, { w: inches(W), h: inches(Hin), wmm: mm(W), hmm: mm(Hin) }), font: fonts.regular },
    { text: fill(s.trim, { w: inches(t.width), h: inches(t.height), pages, paper: s.paper[paper] }), font: fonts.regular },
    { text: `${fill(s.spineSize, { s: inches(c.spineInches), smm: mm(c.spineInches) })}${c.spineText ? "" : ` · ${s.noSpineText}`}`, font: fonts.regular },
    { text: s.legend, font: fonts.regular, color: red },
    { text: s.howTo, font: fonts.italic },
  ];
  const box = c.safe[1];
  const size = 8.5;
  let y = box.y + 14;
  for (const line of lines) {
    // Retour à la ligne par mots, dans la largeur de la zone sûre.
    const words = line.text.split(/\s+/).filter(Boolean);
    let cur = "";
    const flush = () => {
      if (!cur) return;
      page.drawText(cur, { x: box.x + 6, y: H - y, size, font: line.font, color: line.color ?? blue });
      y += size * 1.35;
      cur = "";
    };
    for (const word of words) {
      const next = cur ? `${cur} ${word}` : word;
      if (line.font.widthOfTextAtSize(next, size) > box.width - 12 && cur) {
        flush();
        cur = word;
      } else cur = next;
    }
    flush();
    y += size * 0.35;
  }
  pdf.setTitle(info.title);
  pdf.setCreator("MondoWrite");
  return pdf.save();
}


// ---------- Couverture complète (#78) ----------

/** Couleur du dos sans image ni couleur choisie : le bleu nuit de l'app. */
const DEFAULT_SPINE = "#1f2a44";
const rgbOf = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const LIGHT_INK = "#ffffff";
const DARK_INK = "#141414";

export interface PreparedFullCover {
  layout: FullCoverLayout;
  /** Jeu de polices employé (après « auto » et le repli sur le classique). */
  fontSet: CoverFontSet;
  /** Dessine le PDF avec l'image préparée (coverImage.ts) ; `art` null : premier plat uni. */
  draw: (art: CoverArt | null) => Promise<Uint8Array>;
}

/** Polices des jeux de la couverture (coverFonts.ts) : Crimson Text embarquée, les autres en WOFF de Fontsource. */
const COVER_FONT_SOURCES: Record<CoverFontFile, { inline: string } | { url: string }> = {
  crimson: { inline: regularData },
  crimsonBold: { inline: boldData },
  playfair: { url: playfairUrl },
  playfairBold: { url: playfairBoldUrl },
  plexSans: { url: plexSansUrl },
  plexSansBold: { url: plexSansBoldUrl },
  oswald: { url: oswaldUrl },
  oswaldBold: { url: oswaldBoldUrl },
  dancingBold: { url: dancingBoldUrl },
  cinzel: { url: cinzelUrl },
  cinzelBold: { url: cinzelBoldUrl },
};

const coverFontCache = new Map<CoverFontFile, Promise<Uint8Array>>();
function coverFontBytes(file: CoverFontFile): Promise<Uint8Array> {
  let p = coverFontCache.get(file);
  if (!p) {
    const src = COVER_FONT_SOURCES[file];
    p =
      "inline" in src
        ? Promise.resolve(fromDataUri(src.inline))
        : fetch(src.url).then((r) => {
            if (!r.ok) throw new Error(`police ${file}`);
            return r.arrayBuffer().then((b) => woffToSfnt(new Uint8Array(b)));
          });
    p.catch(() => coverFontCache.delete(file));
    coverFontCache.set(file, p);
  }
  return p;
}

/** Jeu de polices choisi, ramené au classique si une police n'a pas toutes les lettres du titre ou du nom. */
async function coverFontSet(input: FullCoverInput): Promise<CoverFontSet> {
  const wanted = resolveCoverFont(input.design.font, input.genre ?? null);
  if (wanted === "classic") return wanted;
  const spec = COVER_FONT_SPECS[wanted];
  const files = [...new Set([spec.title, spec.author, spec.spineTitle, spec.spineAuthor])];
  try {
    const loaded = new Map(await Promise.all(files.map(async (f) => [f, fontkit.create(await coverFontBytes(f) as never)] as const)));
    const has = (f: CoverFontFile, cp: number) => !!(loaded.get(f) as { hasGlyphForCodePoint?: (c: number) => boolean } | undefined)?.hasGlyphForCodePoint?.(cp);
    return coverFontFor(wanted, [input.texts.title, input.texts.title.toLocaleUpperCase(), input.texts.author.toLocaleUpperCase(), input.texts.author], has);
  } catch {
    return "classic"; // police introuvable : jamais de couverture sans titre
  }
}

/** Met la couverture complète en page avec les vraies polices ; le dessin attend l'image préparée. */
export async function prepareFullCover(raw: FullCoverInput): Promise<PreparedFullCover> {
  const pdf = await PDFDocument.create();
  const base = await embedFonts(pdf);
  const wanted = resolveCoverFont(raw.design.font, raw.genre ?? null);
  const fontSet = await coverFontSet(raw);
  const input = { ...raw, fontSet };
  const spec = COVER_FONT_SPECS[fontSet];
  const embedCover = (f: CoverFontFile) => coverFontBytes(f).then((b) => pdf.embedFont(b, { subset: true }));
  const [titleF, authorF, spineTitleF, spineAuthorF] = await Promise.all([spec.title, spec.author, spec.spineTitle, spec.spineAuthor].map(embedCover));
  const fonts: Record<CoverFont, PDFFont> = { ...base, title: titleF, author: authorF, spineTitle: spineTitleF, spineAuthor: spineAuthorF };
  const layout = layoutFullCover(input, { width: (text, font, size) => fonts[font].widthOfTextAtSize(noThinSpace(text), size) });
  if (fontSet !== wanted && !raw.design.titleOnImage) layout.checks.push({ kind: "fontFallback" });
  let drawn = false;
  return {
    layout,
    fontSet,
    draw: async (art) => {
      if (drawn) throw new Error("déjà dessinée");
      drawn = true;
      const { cover } = layout;
      const page = pdf.addPage([cover.width, cover.height]);
      const H = cover.height;
      const rect = (b: { x: number; y: number; width: number; height: number }, color: string, opacity = 1) =>
        page.drawRectangle({ x: b.x, y: H - b.y - b.height, width: b.width, height: b.height, color: rgbOf(color), opacity });
      const spine = input.design.spineColor || art?.edge || DEFAULT_SPINE;
      // Quatrième et dos.
      let backBg = spine;
      if (art?.back) {
        const image = await pdf.embedJpg(art.back);
        page.drawImage(image, { x: layout.backBox.x, y: H - layout.backBox.y - layout.backBox.height, width: layout.backBox.width, height: layout.backBox.height });
        backBg = art.backBg ?? spine;
      } else rect(layout.backBox, spine);
      rect(layout.spineBox, spine);
      // Premier plat : l'image, ou la couleur du dos.
      if (art?.front) {
        const image = await pdf.embedJpg(art.front.data);
        page.drawImage(image, { x: layout.frontBox.x, y: H - layout.frontBox.y - layout.frontBox.height, width: layout.frontBox.width, height: layout.frontBox.height });
      } else rect(layout.frontBox, spine);
      // Encre du premier plat : claire ou foncée selon la lumière de la zone. Ombre portée (réglage, cochée
      // d'office) : sombre sous une encre claire, claire sous une encre foncée ; jamais de bandeau sur l'image.
      const frontInk = (bg: string | null) => (inkOn(bg ?? spine) === "light" ? LIGHT_INK : DARK_INK);
      const titleInk = frontInk(art?.titleBg ?? null);
      const authorInk = frontInk(art?.authorBg ?? null);
      const spineInk = inkOn(spine) === "light" ? LIGHT_INK : DARK_INK;
      const backInk = inkOn(backBg) === "light" ? LIGHT_INK : DARK_INK;
      for (const t of layout.texts) {
        const color =
          t.panel === "spine" ? spineInk : t.panel === "back" ? backInk : layout.titleZone && t.y <= layout.titleZone.y + layout.titleZone.height && t.y >= layout.titleZone.y ? titleInk : authorInk;
        const shadow = t.panel === "front" && input.design.shadow ? (color === LIGHT_INK ? "#000000" : "#ffffff") : null;
        const text = noThinSpace(t.text);
        const draw = () => {
          if (shadow)
            for (const p of shadowPasses(t.size))
              page.drawText(text, { x: t.x + p.dx, y: H - t.y - p.dy, size: t.size, font: fonts[t.font], color: rgbOf(shadow), opacity: p.opacity });
          page.drawText(text, { x: t.x, y: H - t.y, size: t.size, font: fonts[t.font], color: rgbOf(color), ...(t.rotate ? { rotate: degrees(t.rotate) } : {}) });
        };
        if (t.spacing) {
          page.pushOperators(pushGraphicsState(), setCharacterSpacing(t.spacing));
          draw();
          page.pushOperators(popGraphicsState());
        } else draw();
      }
      pdf.setTitle(input.texts.title || "Cover");
      if (input.texts.author) pdf.setAuthor(input.texts.author);
      pdf.setCreator("MondoWrite");
      return pdf.save();
    },
  };
}
