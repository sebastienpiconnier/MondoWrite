// Bible au format Word avec la mise en page du PDF (#211) : le même contenu (biblePack.ts), le même rendu
// (bibleThemes.ts : polices, tailles, couleurs, accent), traduits en styles Word nommés que l'auteur peut changer.
// Word refait lui-même les coupures de lignes et de pages : le document ressemble au PDF sans lui être identique.
// Fonction pure (les octets des polices et des images sont reçus), testée ; chargée seulement à l'export.
//
// Ce qui diffère du PDF, exprès :
// - les polices du rendu sont embarquées entières (sous-ensemble latin de Fontsource), « obfusquées » comme le
//   veut la norme (ECMA-376, partie 1, 17.8.1) : Word, LibreOffice les utilisent ; sinon une police proche ;
// - Nuit : couverture sombre, pages blanches avec le bandeau en en-tête (Word n'imprime pas le fond de page) ;
// - pas d'annexe (début du manuscrit ou du pilote) : un Word n'embarque pas de pages PDF (le dialogue le dit) ;
// - les blocs courts (cases, fiche d'un personnage, vignettes) sont des tableaux sans bordure, jamais coupés.

import { zip, crc32 } from "./zip";
import { THEMES, type Accent, type FontFile, type FontKey, type Rgb, type ThemeDef } from "./bibleThemes";
import { COVER_BACKDROP, PAGE_SIZES, coverFrame, printable } from "./bibleLayout";
import type { BiblePack, Cell, PackBlock, PackRun } from "./biblePack";
import type { DocImage } from "./doc";
import type { BibleExportOptions } from "../bibleExport";

export interface BibleDocxInput {
  pack: BiblePack;
  options: Pick<BibleExportOptions, "theme" | "accent">;
  paper: "a4" | "letter";
  lang: string;
  /** Images JPEG du document (couverture, portraits, vignettes) et le fond flou de la couverture (COVER_BACKDROP). */
  images: Record<string, DocImage>;
  /** Fichiers TrueType des polices du rendu (bibleFonts.ts) ; une police absente n'est pas embarquée. */
  fonts: Partial<Record<FontFile, Uint8Array>>;
}

// ---------- Polices ----------

/** Famille et graisse déclarées à Word pour chaque fichier, d'après le nom interne de la police. */
export const FONT_FACES: Record<FontFile, { family: string; slot: "Regular" | "Bold" | "Italic"; b?: boolean; i?: boolean }> = {
  crimson: { family: "Crimson Text", slot: "Regular" },
  crimsonItalic: { family: "Crimson Text", slot: "Italic", i: true },
  crimsonBold: { family: "Crimson Text", slot: "Bold", b: true },
  plexSerif: { family: "IBM Plex Serif", slot: "Regular" },
  plexSerifItalic: { family: "IBM Plex Serif", slot: "Italic", i: true },
  // Les fichiers 600 de Fontsource sont une famille à part (« IBM Plex Serif SemiBold », style Regular) : jamais
  // de gras synthétique par-dessus.
  plexSerifBold: { family: "IBM Plex Serif SemiBold", slot: "Regular" },
  plexSans: { family: "IBM Plex Sans", slot: "Regular" },
  plexSansBold: { family: "IBM Plex Sans SemiBold", slot: "Regular" },
  grotesk: { family: "Space Grotesk", slot: "Bold", b: true },
};

const SLOTS = ["Regular", "Bold", "Italic"];

/** Clé d'obfuscation d'une police : un GUID stable (même contenu, même fichier). */
export function fontKey(n: number): string {
  const hex = (crc32(new TextEncoder().encode(`mondowrite-font-${n}`)) >>> 0).toString(16).padStart(8, "0").toUpperCase();
  return `{${hex}-4D57-4F52-8000-${(hex + hex).slice(0, 12)}}`;
}

/**
 * Police « obfusquée » (.odttf) : les 32 premiers octets passés en OU exclusif avec la clé, lue depuis le GUID
 * à l'envers, octet par octet (ECMA-376, partie 1, 17.8.1).
 */
export function obfuscateFont(data: Uint8Array, key: string): Uint8Array {
  const hex = key.replace(/[{}-]/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < 32; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16));
  bytes.reverse();
  const out = data.slice();
  for (let i = 0; i < Math.min(32, out.length); i++) out[i] ^= bytes[i % 16];
  return out;
}

// ---------- Petites images de couleur (fonds, filets) ----------

/** PNG d'un pixel d'une couleur, étiré par Word : fond de couverture, bandeau, filet d'accent. */
export function solidPng([r, g, b]: Rgb): Uint8Array {
  const u8 = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 255);
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const chunk = (type: string, data: number[]) => {
    const body = new Uint8Array([...new TextEncoder().encode(type), ...data]);
    return [...be(data.length), ...body, ...be(crc32(body))];
  };
  // Une ligne : filtre 0 puis le pixel RGB ; zlib en bloc « stored » (pas de compression), avec son Adler-32.
  const raw = [0, u8(r), u8(g), u8(b)];
  let a = 1;
  let b2 = 0;
  for (const x of raw) {
    a = (a + x) % 65521;
    b2 = (b2 + a) % 65521;
  }
  const zlib = [0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...be(((b2 << 16) | a) >>> 0)];
  return new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...chunk("IHDR", [...be(1), ...be(1), 8, 2, 0, 0, 0]), ...chunk("IDAT", zlib), ...chunk("IEND", [])]);
}

// ---------- XML ----------

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hex = ([r, g, b]: Rgb) => [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const tw = (pt: number) => Math.round(pt * 20);
const hp = (pt: number) => Math.round(pt * 2);
const EMU = 12700;
const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Propriétés de caractère d'une police du rendu. */
function fontProps(file: FontFile): string {
  const f = FONT_FACES[file];
  return `<w:rFonts w:ascii="${esc(f.family)}" w:hAnsi="${esc(f.family)}" w:cs="${esc(f.family)}"/>${f.b ? "<w:b/><w:bCs/>" : ""}${f.i ? "<w:i/><w:iCs/>" : ""}`;
}

interface RunStyle {
  font?: FontFile;
  size?: number;
  color?: Rgb;
  caps?: boolean;
}
const rPr = (s: RunStyle) => `<w:rPr>${s.font ? fontProps(s.font) : ""}${s.caps ? "<w:caps/>" : ""}${s.color ? `<w:color w:val="${hex(s.color)}"/>` : ""}${s.size ? `<w:sz w:val="${hp(s.size)}"/><w:szCs w:val="${hp(s.size)}"/>` : ""}</w:rPr>`;
/** Un morceau de texte : les retours à la ligne deviennent des sauts de ligne. */
const run = (text: string, s: RunStyle = {}) =>
  printable(text)
    .split("\n")
    .map((part, i) => `<w:r>${rPr(s)}${i > 0 ? "<w:br/>" : ""}<w:t xml:space="preserve">${esc(part)}</w:t></w:r>`)
    .join("");

interface ParaOptions {
  style?: string;
  before?: number;
  after?: number;
  line?: number;
  keepNext?: boolean;
  pageBreakBefore?: boolean;
  align?: "left" | "center" | "right";
  indent?: { left?: number; hanging?: number };
  border?: string;
  shading?: Rgb;
  tabs?: string;
  outline?: number;
  /** Fin de section : son `w:sectPr`, toujours en dernier dans les propriétés du paragraphe. */
  sect?: string;
}
function para(inner: string, o: ParaOptions = {}): string {
  const spacing = o.before !== undefined || o.after !== undefined || o.line !== undefined ? `<w:spacing${o.before !== undefined ? ` w:before="${tw(o.before)}"` : ""}${o.after !== undefined ? ` w:after="${tw(o.after)}"` : ""}${o.line !== undefined ? ` w:line="${Math.round(o.line * 240)}" w:lineRule="auto"` : ""}/>` : "";
  const ind = o.indent ? `<w:ind${o.indent.left !== undefined ? ` w:left="${tw(o.indent.left)}"` : ""}${o.indent.hanging !== undefined ? ` w:hanging="${tw(o.indent.hanging)}"` : ""}/>` : "";
  const pPr =
    (o.style ? `<w:pStyle w:val="${o.style}"/>` : "") +
    (o.keepNext ? "<w:keepNext/>" : "") +
    (o.pageBreakBefore ? "<w:pageBreakBefore/>" : "") +
    (o.border ?? "") +
    (o.shading ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(o.shading)}"/>` : "") +
    (o.tabs ?? "") +
    spacing +
    ind +
    (o.align ? `<w:jc w:val="${o.align}"/>` : "") +
    (o.outline !== undefined ? `<w:outlineLvl w:val="${o.outline}"/>` : "") +
    (o.sect ?? "");
  return `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ""}${inner}</w:p>`;
}

// ---------- Images ----------

/** Images d'une partie du document (document, en-tête) : chacune a ses relations. */
class Media {
  rels: { id: string; target: string; type: string }[] = [];
  private byKey = new Map<string, string>();
  constructor(
    private files: { path: string; data: Uint8Array }[],
    private ids: { n: number },
  ) {}
  /** Relation vers une image (fichier partagé entre les parties). */
  rel(key: string, data: Uint8Array, ext: "jpeg" | "png"): string {
    let id = this.byKey.get(key);
    if (id) return id;
    let file = this.files.find((f) => f.data === data);
    if (!file) {
      file = { path: `media/image${this.files.length + 1}.${ext}`, data };
      this.files.push(file);
    }
    id = `rImg${this.rels.length + 1}`;
    this.rels.push({ id, target: file.path, type: `${REL}/image` });
    this.byKey.set(key, id);
    return id;
  }
  /** Identifiant d'objet dessiné, unique dans tout le document. */
  next() {
    return ++this.ids.n;
  }
}

/** Recadrage (en millièmes de pour cent) pour que l'image remplisse une boîte de ces proportions. */
function cropTo(img: { width: number; height: number }, w: number, h: number): string {
  const ratio = img.width / Math.max(1, img.height);
  const box = w / Math.max(1, h);
  if (Math.abs(ratio - box) < 0.001) return "";
  if (ratio > box) {
    const cut = Math.round(((1 - box / ratio) / 2) * 100000);
    return `<a:srcRect l="${cut}" r="${cut}"/>`;
  }
  const cut = Math.round(((1 - ratio / box) / 2) * 100000);
  return `<a:srcRect t="${cut}" b="${cut}"/>`;
}

function graphic(rel: string, n: number, w: number, h: number, crop: string) {
  return (
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rel}"/>${crop}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`
  );
}

/** Image dans le texte, `w` × `h` points. */
function inline(media: Media, rel: string, w: number, h: number, crop = "", alt = ""): string {
  const n = media.next();
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/><wp:docPr id="${n}" name="Image ${n}"${alt ? ` descr="${esc(alt)}"` : ""}/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>${graphic(rel, n, w, h, crop)}</wp:inline></w:drawing></w:r>`;
}

/** Image posée sur la page (derrière le texte), à `x`, `y` points du coin de la page. */
function anchor(media: Media, rel: string, x: number, y: number, w: number, h: number, z: number, crop = ""): string {
  const n = media.next();
  return (
    `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${z}" behindDoc="1" locked="1" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${Math.round(x * EMU)}</wp:posOffset></wp:positionH>` +
    `<wp:positionV relativeFrom="page"><wp:posOffset>${Math.round(y * EMU)}</wp:posOffset></wp:positionV>` +
    `<wp:extent cx="${Math.round(w * EMU)}" cy="${Math.round(h * EMU)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>` +
    `<wp:docPr id="${n}" name="Fond ${n}"/><wp:cNvGraphicFramePr/>${graphic(rel, n, w, h, crop)}</wp:anchor></w:drawing></w:r>`
  );
}

// ---------- Tableaux (blocs courts, jamais coupés) ----------

const NO_BORDERS = `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="nil"/>`).join("")}</w:tblBorders>`;

interface TableCell {
  width: number;
  content: string;
  shading?: Rgb;
  vAlign?: "top" | "center" | "bottom";
  margins?: { top: number; bottom: number; left: number; right: number };
  bottomBorder?: { color: Rgb; size: number };
}
function table(rows: { cells: TableCell[]; height?: number }[], o: { spacing?: number; widths: number[] }): string {
  const grid = `<w:tblGrid>${o.widths.map((w) => `<w:gridCol w:w="${tw(w)}"/>`).join("")}</w:tblGrid>`;
  const total = o.widths.reduce((a, b) => a + b, 0);
  const tblPr = `<w:tblPr><w:tblW w:w="${tw(total)}" w:type="dxa"/>${o.spacing ? `<w:tblCellSpacing w:w="${tw(o.spacing)}" w:type="dxa"/>` : ""}${NO_BORDERS}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000"/></w:tblPr>`;
  const body = rows
    .map((row) => {
      const trPr = `<w:trPr><w:cantSplit/>${row.height ? `<w:trHeight w:val="${tw(row.height)}" w:hRule="atLeast"/>` : ""}</w:trPr>`;
      const cells = row.cells
        .map((c) => {
          const m = c.margins;
          const mar = m ? `<w:tcMar><w:top w:w="${tw(m.top)}" w:type="dxa"/><w:left w:w="${tw(m.left)}" w:type="dxa"/><w:bottom w:w="${tw(m.bottom)}" w:type="dxa"/><w:right w:w="${tw(m.right)}" w:type="dxa"/></w:tcMar>` : "";
          const border = c.bottomBorder ? `<w:tcBorders><w:bottom w:val="single" w:sz="${Math.max(2, Math.round(c.bottomBorder.size * 8))}" w:space="0" w:color="${hex(c.bottomBorder.color)}"/></w:tcBorders>` : "";
          const shd = c.shading ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(c.shading)}"/>` : "";
          // Une cellule a toujours au moins un paragraphe.
          return `<w:tc><w:tcPr><w:tcW w:w="${tw(c.width)}" w:type="dxa"/>${border}${shd}${mar}${c.vAlign ? `<w:vAlign w:val="${c.vAlign}"/>` : ""}</w:tcPr>${c.content || "<w:p/>"}</w:tc>`;
        })
        .join("");
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join("");
  // Un paragraphe vide après un tableau : deux tableaux qui se suivent ne fusionnent pas.
  return `<w:tbl>${tblPr}${grid}${body}</w:tbl>${para("", { after: 0, line: 0.6 })}`;
}

// ---------- Document ----------

/**
 * Titre d'une partie : un style à nous (« Bible Part », niveau 1 du plan), pas le Titre 1 de Word, dont le nom
 * change avec la langue de Word (« Titre 1 ») : le champ STYLEREF de l'en-tête, qui le cite par son nom, affichait
 * « Erreur ! Utilisez l'onglet Accueil… » dans un Word français.
 */
const PART_STYLE = "Bible Part";
const STYLE = { h1: "BiblePart", h2: "Heading2", h3: "Heading3", person: "BiblePerson", kicker: "BibleKicker", lead: "BibleLead", label: "BibleLabel", small: "BibleSmall", caption: "BibleCaption" } as const;

function stylesXml(theme: ThemeDef, accent: Accent, lang: string): string {
  const F = (k: FontKey) => theme.fonts[k];
  const S = theme.size;
  const style = (id: string, name: string, p: string, r: string, opts: { next?: string; outline?: number; basedOn?: string } = {}) =>
    `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="${opts.basedOn ?? "Normal"}"/><w:next w:val="${opts.next ?? "Normal"}"/><w:qFormat/>` +
    `<w:pPr>${p}${opts.outline !== undefined ? `<w:outlineLvl w:val="${opts.outline}"/>` : ""}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
  const sp = (before: number, after: number, line: number) => `<w:spacing w:before="${tw(before)}" w:after="${tw(after)}" w:line="${Math.round(line * 240)}" w:lineRule="auto"/>`;
  const r = (s: RunStyle) => rPr(s).slice("<w:rPr>".length, -"</w:rPr>".length);
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr>${fontProps(F("text"))}<w:color w:val="${hex(theme.ink)}"/><w:sz w:val="${hp(S.body)}"/><w:szCs w:val="${hp(S.body)}"/><w:lang w:val="${esc(lang)}"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr>${sp(0, S.body * 0.45, theme.leading)}</w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl/></w:pPr><w:rPr/></w:style>` +
    style(STYLE.h1, PART_STYLE, `<w:keepNext/>${sp(6, 8, 1.2)}`, r({ font: F("display"), size: S.h1 + 4 }), { outline: 0 }) +
    style(STYLE.h2, "heading 2", `<w:keepNext/>${sp(14, 4, 1.3)}`, r({ font: F("display"), size: S.h2 }), { outline: 1 }) +
    style(STYLE.h3, "heading 3", `<w:keepNext/>${sp(10, 4, 1.3)}`, r({ font: F("display"), size: S.h3 }), { outline: 2 }) +
    style(STYLE.person, "Bible Person", `<w:keepNext/>${sp(0, 0, 1.2)}`, r({ font: F("display"), size: S.h1 }), { outline: 1 }) +
    style(STYLE.kicker, "Bible Kicker", `<w:keepNext/>${sp(0, 0, 1.4)}`, r({ font: F("uiBold"), size: S.kicker, color: accent.paper, caps: true }), { next: STYLE.h1 }) +
    style(STYLE.lead, "Bible Lead", `<w:pBdr><w:left w:val="single" w:sz="16" w:space="12" w:color="${hex(accent.paper)}"/></w:pBdr>${sp(6, 8, 1.45)}<w:ind w:left="${tw(14)}"/>`, r({ size: S.lead })) +
    style(STYLE.label, "Bible Label", `<w:keepNext/>${sp(12, 4, 1.4)}`, r({ font: F("uiBold"), size: S.kicker, color: accent.paper, caps: true })) +
    style(STYLE.small, "Bible Small", sp(0, S.small * 0.45, theme.leading), r({ size: S.small })) +
    style(STYLE.caption, "Bible Caption", sp(2, 0, 1.3), r({ font: F("ui"), size: S.kicker + 0.5, color: theme.muted })) +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs><w:spacing w:after="0"/></w:pPr><w:rPr>${r({ font: F("ui"), size: S.kicker, color: theme.muted })}</w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr><w:rPr>${r({ font: F("ui"), size: S.kicker + 1, color: theme.muted })}</w:rPr></w:style>` +
    `<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>` +
    `</w:styles>`
  );
}

const field = (code: string, s: RunStyle = {}) =>
  `<w:r>${rPr(s)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rPr(s)}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${rPr(s)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rPr(s)}<w:t></w:t></w:r><w:r>${rPr(s)}<w:fldChar w:fldCharType="end"/></w:r>`;

/** Fabrique le .docx. */
export function bibleToDocx({ pack, options, paper, lang, images, fonts }: BibleDocxInput): Uint8Array {
  const theme = THEMES[options.theme];
  const accent = theme.accents[options.accent] ?? theme.accents[0];
  const F = (k: FontKey) => theme.fonts[k];
  const S = theme.size;
  const [W, H] = PAGE_SIZES[paper];
  const M = { side: 64, top: 74, bottom: 66 };
  const width = W - 2 * M.side;
  const files: { path: string; data: Uint8Array }[] = [];
  const ids = { n: 0 };
  const doc = new Media(files, ids);
  const head = new Media(files, ids);
  const solids = new Map<string, Uint8Array>();
  const solid = (media: Media, color: Rgb) => {
    const key = hex(color);
    if (!solids.has(key)) solids.set(key, solidPng(color));
    return media.rel(`solid:${key}`, solids.get(key)!, "png");
  };
  const photo = (media: Media, name: string) => (images[name] ? media.rel(`img:${name}`, images[name].data, "jpeg") : null);
  const body: string[] = [];

  // --- Couverture ---------------------------------------------------------------------------------------
  const c = theme.cover;
  const coverAccent = c.dark ? accent.dark : accent.paper;
  const img = pack.cover ? images[pack.cover] : undefined;
  // La couverture est une section à part, aux marges plus étroites (sans en-tête ni folio), comme dans le PDF.
  const CM = 40;
  // Bloc du bas (filet, titre, accroche, présentation, auteur, date), descendu vers le bas de la page comme dans le
  // PDF. Pas de cadre Word (framePr) : LibreOffice l'envoyait sur la page suivante. Sa hauteur est estimée large
  // (0,6 em par caractère, interligne 1,35 de la police) : au pire le bloc remonte un peu, jamais sur la page 2.
  const lineH = (size: number, line: number) => size * line * 1.35;
  const linesOf = (text: string, size: number, w: number) => Math.max(1, Math.ceil((printable(text).length * size * 0.6) / w));
  const blockH =
    1.6 + 14 +
    linesOf(pack.title, S.cover, width) * lineH(S.cover, 1.06) + 10 +
    (pack.tagline ? linesOf(pack.tagline, S.lead + 3, width) * lineH(S.lead + 3, 1.4) : 0) +
    26 + lineH(S.kicker + 0.5, theme.leading) + 4 +
    (pack.author ? lineH(S.body + 1, theme.leading) + 4 : 0) +
    12 + lineH(S.kicker + 0.5, theme.leading);
  const kickerH = 26 + lineH(S.kicker + 1, theme.leading);
  const frame = img ? coverFrame(paper, { w: img.width, h: img.height }) : null;
  // L'affiche rapetisse (proportions gardées) si le bloc du bas ne tiendrait pas sous elle.
  const poster = frame ? { ...frame.poster } : null;
  if (poster) {
    const fit = H - 2 * CM - 18 - kickerH - blockH - 8;
    if (poster.h > fit) {
      const h = Math.max(120, fit);
      poster.w = (poster.w * h) / poster.h;
      poster.h = h;
    }
  }
  let first = "";
  if (hex(c.bg) !== "FFFFFF") first += anchor(doc, solid(doc, c.bg), 0, 0, W, H, 1);
  if (frame && poster && images[COVER_BACKDROP]) {
    const backH = Math.min(H, CM + poster.h + 60);
    first += anchor(doc, photo(doc, COVER_BACKDROP)!, 0, 0, W, backH, 2, cropTo(images[COVER_BACKDROP], W, backH));
  }
  if (poster && img) first += inline(doc, photo(doc, pack.cover!)!, poster.w, poster.h, "", pack.title);
  body.push(para(first, { after: 0, line: 1 }));
  body.push(para(run(pack.kind, { font: F("uiBold"), size: S.kicker + 1, color: coverAccent, caps: true }), { before: poster ? 26 : 0, after: 0 }));
  const used = CM + (poster ? poster.h + 6 : 0) + kickerH;
  const room = H - CM - 12 - used - blockH;
  body.push(para(inline(doc, solid(doc, coverAccent), 40, 1.6), { before: Math.max(18, room), after: 14, line: 1 }));
  body.push(para(run(pack.title, { font: F("display"), size: S.cover, color: c.ink }), { after: 10, line: 1.06 }));
  if (pack.tagline) body.push(para(run(pack.tagline, { font: F("textItalic"), size: S.lead + 3, color: c.muted }), { after: 0, line: 1.4 }));
  body.push(para(run(pack.meta, { font: F("ui"), size: S.kicker + 0.5, color: c.muted, caps: true }), { before: 26, after: 4 }));
  if (pack.author) body.push(para(run(pack.author, { font: F("text"), size: S.body + 1, color: c.ink }), { after: 4 }));
  const pageSize = `<w:pgSz w:w="${tw(W)}" w:h="${tw(H)}"/>`;
  const coverSect = `<w:sectPr>${pageSize}<w:pgMar w:top="${tw(CM)}" w:right="${tw(M.side)}" w:bottom="${tw(CM)}" w:left="${tw(M.side)}" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>`;
  body.push(para(run(pack.date, { font: F("ui"), size: S.kicker + 0.5, color: c.muted }), { align: "right", before: 12, after: 0, sect: coverSect }));

  // --- Blocs -----------------------------------------------------------------------------------------------
  const runsOf = (runs: PackRun[], size: number, color?: Rgb) =>
    runs.map((r) => run(r.text, { font: r.bold ? F("textBold") : r.italic ? F("textItalic") : undefined, size, color })).join("");
  const cellPara = (inner: string, o: ParaOptions = {}) => para(inner, { after: 0, ...o });

  const cells = (items: Cell[], arrow = false) => {
    const cols = Math.min(arrow ? 2 : 3, items.length);
    const gap = arrow ? 22 : 8;
    const cellW = (width - gap * (cols - 1)) / cols;
    const content = (it: Cell) =>
      cellPara(run(it.label, { font: F("uiBold"), size: S.kicker, color: theme.muted, caps: true }), { after: 3 }) + cellPara(run(it.value, { size: S.small + 0.5 }), { line: 1.4 });
    const margins = { top: 8, bottom: 8, left: 10, right: 10 };
    if (arrow) {
      const [from, to] = items;
      const arrowCell = cellPara(run("→", { font: F("uiBold"), size: S.body + 2, color: accent.paper }), { align: "center" });
      return table([{ cells: [{ width: cellW, content: content(from), shading: theme.soft, margins }, { width: gap, content: arrowCell, vAlign: "center" }, { width: cellW, content: content(to), shading: theme.soft, margins }] }], { widths: [cellW, gap, cellW] });
    }
    // Espacement des cellules : l'écart du PDF, de part et d'autre.
    const rows: { cells: TableCell[] }[] = [];
    for (let i = 0; i < items.length; i += cols) {
      const row = items.slice(i, i + cols);
      rows.push({ cells: Array.from({ length: cols }, (_, k) => (row[k] ? { width: cellW, content: content(row[k]), shading: theme.soft, margins } : { width: cellW, content: "" })) });
    }
    return table(rows, { widths: Array(cols).fill(cellW), spacing: gap / 2 });
  };

  const block = (b: PackBlock): string => {
    switch (b.kind) {
      case "pageBreak":
        return `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
      case "rule":
        return para("", { border: `<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="${hex(theme.line)}"/></w:pBdr>`, before: 8, after: 10, line: 1 });
      case "h2":
        return para(run(b.text), { style: STYLE.h2 });
      case "h3":
        return para(run(b.text), { style: STYLE.h3 }) + (b.sub ? para(run(b.sub, { font: F("textItalic"), size: S.small, color: theme.muted }), { keepNext: true, after: 4 }) : "");
      case "label":
        return para(run(b.text), { style: STYLE.label });
      case "lead":
        return para(run(b.text), { style: STYLE.lead });
      case "para":
        return para(runsOf(b.runs, b.small ? S.small : S.body, b.muted ? theme.muted : undefined), b.small ? { style: STYLE.small } : {});
      case "chips":
        return para(run(b.items.join("  ·  "), { font: F("ui"), size: S.small, color: theme.muted }), { before: 4, after: 4, line: 1.6 });
      case "cells":
        return cells(b.items);
      case "arc":
        return cells([b.from.value ? b.from : { ...b.from, value: "…" }, b.to.value ? b.to : { ...b.to, value: "…" }], true);
      case "person": {
        const boxW = 78;
        const boxH = 98;
        const rel = b.image ? photo(doc, b.image) : null;
        const left = rel && b.image
          ? cellPara(inline(doc, rel, boxW, boxH, cropTo(images[b.image], boxW, boxH), b.name), { line: 1 })
          : cellPara(run(b.initials, { font: F("display"), size: 26, color: theme.paper }), { align: "center" });
        const right =
          para(run(b.name), { style: STYLE.person }) +
          (b.meta ? cellPara(run(b.meta, { font: F("ui"), size: S.kicker + 0.5, color: theme.muted, caps: true }), { before: 4, line: 1.45 }) : "") +
          (b.hook ? cellPara(run(b.hook, { font: F("textItalic"), size: S.lead, color: theme.muted }), { before: 4, line: 1.4 }) : "");
        return (
          para("", { after: 0, line: 0.5, keepNext: true }) +
          table(
            [
              {
                height: boxH,
                cells: [
                  { width: boxW, content: left, shading: rel ? undefined : accent.paper, vAlign: "center" },
                  { width: width - boxW, content: right, margins: { top: 0, bottom: 0, left: 20, right: 0 } },
                ],
              },
            ],
            { widths: [boxW, width - boxW] },
          )
        );
      }
      case "thumbs": {
        const items = b.items.filter((it) => images[it.image]);
        if (items.length === 0) return "";
        const gap = 8;
        const cols = Math.max(items.length, 3);
        const w = (width - gap * (cols - 1)) / cols;
        const h = w * 0.72;
        const cell = (k: number): TableCell => {
          const it = items[k];
          if (!it) return { width: w + (k < cols - 1 ? gap : 0), content: "" };
          const content = cellPara(inline(doc, photo(doc, it.image)!, w, h, cropTo(images[it.image], w, h), it.caption), { line: 1 }) + para(run(it.caption), { style: STYLE.caption, after: 0 });
          return { width: w + (k < cols - 1 ? gap : 0), content, margins: { top: 0, bottom: 0, left: 0, right: k < cols - 1 ? gap : 0 } };
        };
        return table([{ cells: Array.from({ length: cols }, (_, k) => cell(k)) }], { widths: Array.from({ length: cols }, (_, k) => w + (k < cols - 1 ? gap : 0)) });
      }
      case "grid": {
        const labelW = Math.min(150, width * 0.32);
        const colW = (width - labelW) / b.cols.length;
        const small = (t: string, s: RunStyle) => cellPara(run(t, s), { align: "center" });
        const numbers: TableCell[] = [{ width: labelW, content: "" }, ...b.cols.map((_, i) => ({ width: colW, content: small(b.marks?.[i] ?? String(i + 1), { font: F("ui"), size: S.kicker, color: theme.muted }) }))];
        const rows = b.rows.map((row) => ({
          cells: [
            { width: labelW, content: cellPara(run(row.label, { font: F("textBold"), size: S.small })), vAlign: "center" as const, margins: { top: 2, bottom: 2, left: 0, right: 8 } },
            ...row.cells.map((on) => ({ width: colW, content: "", shading: on ? accent.paper : theme.soft })),
          ],
          height: Math.max(14, S.small * 1.5),
        }));
        const legend = b.cols.map((col, i) => `${b.marks?.[i] ?? i + 1} ${col}`).join("  ·  ");
        return table([{ cells: numbers }, ...rows], { widths: [labelW, ...b.cols.map(() => colW)], spacing: 1.5 }) + para(run(legend), { style: STYLE.caption, after: 8 });
      }
      case "list": {
        const cols = b.columns;
        const gap = 18;
        const colW = (width - gap * (cols - 1)) / cols;
        const markW = b.items.some((it) => it.mark) ? 22 : 0;
        const rows: { cells: TableCell[] }[] = [];
        for (let i = 0; i < b.items.length; i += cols) {
          const row = b.items.slice(i, i + cols);
          rows.push({
            cells: Array.from({ length: cols }, (_, k) => {
              const it = row[k];
              const cw = colW + (k < cols - 1 ? gap : 0);
              const margins = { top: 2, bottom: 5, left: 0, right: k < cols - 1 ? gap : 0 };
              const border = { color: theme.line, size: 0.4 };
              if (!it) return { width: cw, content: "", margins, bottomBorder: border };
              const main = para((it.mark ? run(it.mark, { font: F("uiBold"), size: S.small, color: accent.paper }) + "<w:r><w:tab/></w:r>" : "") + run(it.text, { font: F("textBold"), size: S.body }), {
                after: 0,
                line: 1.35,
                ...(markW ? { indent: { left: markW, hanging: markW }, tabs: `<w:tabs><w:tab w:val="left" w:pos="${tw(markW)}"/></w:tabs>` } : {}),
              });
              const note = it.note ? para(run(it.note, { size: S.small, color: theme.muted }), { after: 0, line: 1.35, ...(markW ? { indent: { left: markW } } : {}) }) : "";
              return { width: cw, content: main + note, margins, bottomBorder: border };
            }),
          });
        }
        return table(rows, { widths: Array.from({ length: cols }, (_, k) => colW + (k < cols - 1 ? gap : 0)) });
      }
    }
  };

  // --- Parties : chacune sur une nouvelle page, surtitre, titre (style Bible Part), filet d'accent ----------------
  pack.sections.forEach((section, i) => {
    // La première partie suit le saut de section de la couverture : pas de saut de page de plus.
    body.push(para(run(section.kicker), { style: STYLE.kicker, pageBreakBefore: i > 0 }));
    body.push(para(run(section.title), { style: STYLE.h1 }));
    body.push(para(inline(doc, solid(doc, accent.paper), 34, 1.4), { after: 10, line: 1, keepNext: true }));
    for (const b of section.blocks) body.push(block(b));
  });

  // --- En-tête, pied de page --------------------------------------------------------------------------------
  // En-tête : titre du projet à gauche, titre de la partie (champ STYLEREF du style Bible Part) à droite ; Nuit : le bandeau.
  const tabs = `<w:tabs><w:tab w:val="right" w:pos="${tw(width)}"/></w:tabs>`;
  const band = theme.band ? anchor(head, solid(head, theme.band), 0, 0, W, 20, 3) + anchor(head, solid(head, accent.dark), M.side, 20, 46, 2, 4) : "";
  const line = theme.band ? "" : `<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="${hex(theme.line)}"/></w:pBdr>`;
  const kickerRun: RunStyle = { font: F("ui"), size: S.kicker, color: theme.muted, caps: true };
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}>${para(band + run(pack.title, kickerRun) + `<w:r>${rPr(kickerRun)}<w:tab/></w:r>` + field(`STYLEREF "${PART_STYLE}"`, kickerRun), { style: "Header", tabs, border: line })}</w:hdr>`;
  const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}>${para(field("PAGE", { font: F("ui"), size: S.kicker + 1, color: theme.muted }), { style: "Footer" })}</w:ftr>`;
  const sectPr =
    `<w:sectPr><w:headerReference w:type="default" r:id="rHdr1"/><w:footerReference w:type="default" r:id="rFtr1"/>` +
    `${pageSize}<w:pgMar w:top="${tw(M.top)}" w:right="${tw(M.side)}" w:bottom="${tw(M.bottom)}" w:left="${tw(M.side)}" w:header="${tw(36)}" w:footer="${tw(24)}" w:gutter="0"/></w:sectPr>`;
  const background = hex(theme.paper) !== "FFFFFF" ? `<w:background w:color="${hex(theme.paper)}"/>` : "";
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}>${background}<w:body>${body.join("")}${sectPr}</w:body></w:document>`;

  // --- Polices embarquées ------------------------------------------------------------------------------------
  const families = new Map<string, { slot: string; file: FontFile }[]>();
  for (const file of [...new Set(Object.values(theme.fonts))]) {
    const face = FONT_FACES[file];
    const list = families.get(face.family) ?? [];
    list.push({ slot: face.slot, file });
    families.set(face.family, list);
  }
  const fontRels: { id: string; target: string; type: string }[] = [];
  const fontFiles: { path: string; data: Uint8Array }[] = [];
  let k = 0;
  const fontEntries = [...families].map(([family, faces]) => {
    // Ordre imposé par le schéma : Regular, Bold, Italic.
    const embeds = faces
      .filter((f) => fonts[f.file])
      .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
      .map((f) => {
        k++;
        const key = fontKey(k);
        const id = `rFont${k}`;
        fontRels.push({ id, target: `fonts/font${k}.odttf`, type: `${REL}/font` });
        fontFiles.push({ path: `word/fonts/font${k}.odttf`, data: obfuscateFont(fonts[f.file]!, key) });
        return `<w:embed${f.slot} r:id="${id}" w:fontKey="${key}"/>`;
      })
      .join("");
    return `<w:font w:name="${esc(family)}"><w:charset w:val="00"/><w:family w:val="auto"/><w:pitch w:val="variable"/>${embeds}</w:font>`;
  });
  const fontTable = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}">${fontEntries.join("")}</w:fonts>`;
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${background ? "<w:displayBackgroundShape/>" : ""}${fontFiles.length ? "<w:embedTrueTypeFonts/>" : ""}<w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  const rels = (list: { id: string; target: string; type: string }[]) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("")}</Relationships>`;
  const docRels = [
    { id: "rStyles", target: "styles.xml", type: `${REL}/styles` },
    { id: "rSettings", target: "settings.xml", type: `${REL}/settings` },
    { id: "rFonts", target: "fontTable.xml", type: `${REL}/fontTable` },
    { id: "rHdr1", target: "header1.xml", type: `${REL}/header` },
    { id: "rFtr1", target: "footer1.xml", type: `${REL}/footer` },
    ...doc.rels,
  ];
  const now = "2026-01-01T00:00:00Z";
  const core =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:title>${esc(`${pack.kind} - ${pack.title}`)}</dc:title>${pack.author ? `<dc:creator>${esc(pack.author)}</dc:creator>` : ""}<dc:language>${esc(lang)}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created></cp:coreProperties>`;
  const override = (part: string, type: string) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`;
  const types =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>` +
    override("/word/document.xml", "document.main") +
    override("/word/styles.xml", "styles") +
    override("/word/settings.xml", "settings") +
    override("/word/fontTable.xml", "fontTable") +
    override("/word/header1.xml", "header") +
    override("/word/footer1.xml", "footer") +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
  return zip([
    { path: "[Content_Types].xml", data: types },
    {
      path: "_rels/.rels",
      data: rels([
        { id: "rId1", target: "word/document.xml", type: `${REL}/officeDocument` },
        { id: "rId2", target: "docProps/core.xml", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" },
      ]),
    },
    { path: "docProps/core.xml", data: core },
    { path: "word/document.xml", data: documentXml },
    { path: "word/_rels/document.xml.rels", data: rels(docRels) },
    { path: "word/styles.xml", data: stylesXml(theme, accent, lang) },
    { path: "word/settings.xml", data: settings },
    { path: "word/fontTable.xml", data: fontTable },
    { path: "word/_rels/fontTable.xml.rels", data: rels(fontRels) },
    { path: "word/header1.xml", data: header },
    { path: "word/_rels/header1.xml.rels", data: rels(head.rels) },
    { path: "word/footer1.xml", data: footer },
    ...files.map((f) => ({ path: `word/${f.path}`, data: f.data })),
    ...fontFiles,
  ]);
}
