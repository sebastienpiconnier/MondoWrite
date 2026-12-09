// PDF de la Bible (Bible v2) : dessine avec pdf-lib les pages de bibleLayout.ts. Chargé seulement au moment
// d'exporter ou d'afficher l'aperçu (import dynamique). Polices lues par bibleFonts.ts (communes avec le Word,
// #211), intégrées au PDF en sous-ensemble (les seuls caractères utilisés).

import { PDFDocument, clip, endPath, popGraphicsState, pushGraphicsState, rectangle, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { addOutline } from "./outline";
import { fontBytes } from "./bibleFonts";
import { THEMES, themeFiles, type FontFile, type Rgb } from "./bibleThemes";
import { PAGE_SIZES, layoutBible, printable, type LaidPage } from "./bibleLayout";
import type { BiblePack } from "./biblePack";
import type { DocImage } from "./doc";
import type { BibleExportOptions } from "../bibleExport";

export { packImageNames } from "./biblePack";

const color = ([r, g, b]: Rgb) => rgb(r, g, b);

function drawImage(page: PDFPage, H: number, img: PDFImage, op: { x: number; y: number; w: number; h: number; crop: boolean }) {
  const ratio = img.width / img.height;
  const box = op.w / op.h;
  // Remplir (crop) : l'image déborde de la boîte, qui la découpe ; sinon elle tient dedans, centrée.
  const fill = op.crop ? ratio > box : ratio < box;
  const w = fill ? op.h * ratio : op.w;
  const h = fill ? op.h : op.w / ratio;
  const x = op.x + (op.w - w) / 2;
  const y = H - op.y - op.h + (op.h - h) / 2;
  if (!op.crop) return page.drawImage(img, { x, y, width: w, height: h });
  page.pushOperators(pushGraphicsState(), rectangle(op.x, H - op.y - op.h, op.w, op.h), clip(), endPath());
  page.drawImage(img, { x, y, width: w, height: h });
  page.pushOperators(popGraphicsState());
}

export interface BiblePdfInput {
  pack: BiblePack;
  options: BibleExportOptions;
  paper: "a4" | "letter";
  lang: string;
  images: Record<string, DocImage>;
  /**
   * PDF joint en annexe, sans page de titre : le scénario au format standard, ou le manuscrit au format Shunn.
   * Ses `pack.annexPages` premières pages sont ajoutées à la fin.
   */
  annex?: Uint8Array | null;
}

/** Compose et dessine le PDF. Rend aussi le nombre de pages (l'aperçu l'affiche). */
export async function bibleToPdf({ pack, options, paper, lang, images, annex }: BiblePdfInput): Promise<{ bytes: Uint8Array; pages: number }> {
  const theme = THEMES[options.theme];
  const accent = theme.accents[options.accent] ?? theme.accents[0];
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const files = themeFiles(options.theme);
  const embedded = await Promise.all(files.map(async (f) => [f, await pdf.embedFont(await fontBytes(f), { subset: true })] as const));
  const fonts = Object.fromEntries(embedded) as Record<FontFile, PDFFont>;
  const pages: LaidPage[] = layoutBible({
    pack,
    theme,
    accent,
    paper,
    metrics: { width: (text, font, size) => fonts[font].widthOfTextAtSize(printable(text), size) },
    imageSize: (name) => (images[name] ? { w: images[name].width, h: images[name].height } : null),
  });
  const embeddedImages = new Map<string, PDFImage>();
  const image = async (name: string) => {
    let img = embeddedImages.get(name);
    if (!img && images[name]) {
      img = await pdf.embedJpg(images[name].data);
      embeddedImages.set(name, img);
    }
    return img ?? null;
  };
  const [W, H] = PAGE_SIZES[paper];
  const marks: { title: string; page: number }[] = [];
  for (const [i, laid] of pages.entries()) {
    const page = pdf.addPage([W, H]);
    if (laid.mark) marks.push({ title: laid.mark, page: i });
    for (const op of laid.ops) {
      if (op.op === "rect") page.drawRectangle({ x: op.x, y: H - op.y - op.h, width: op.w, height: op.h, color: color(op.color) });
      else if (op.op === "line") page.drawLine({ start: { x: op.x1, y: H - op.y1 }, end: { x: op.x2, y: H - op.y2 }, thickness: op.width, color: color(op.color) });
      else if (op.op === "text") page.drawText(op.text, { x: op.x, y: H - op.y, size: op.size, font: fonts[op.font], color: color(op.color) });
      else {
        const img = await image(op.name);
        if (img) drawImage(page, H, img, op);
      }
    }
  }
  // Annexe : les premières pages du pilote ou du manuscrit, recopiées telles quelles.
  let total = pages.length;
  if (annex && pack.annexPages > 0) {
    const source = await PDFDocument.load(annex);
    const count = source.getPageCount();
    const indices = Array.from({ length: Math.min(pack.annexPages, count) }, (_, i) => i);
    for (const copied of await pdf.copyPages(source, indices)) pdf.addPage(copied);
    total += indices.length;
  }
  addOutline(pdf, marks);
  pdf.setTitle(`${pack.kind} - ${pack.title}`);
  if (pack.author) pdf.setAuthor(pack.author);
  pdf.setLanguage(lang);
  pdf.setCreator("MondoWrite");
  return { bytes: await pdf.save(), pages: total };
}
