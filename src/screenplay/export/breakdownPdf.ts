// Feuilles de dépouillement en PDF (#244) : une page par scène, au format habituel des feuilles de tournage. En tête :
// titre du projet, numéro de scène, page, longueur en huitièmes, en-tête, décor, int./ext., moment, synopsis et
// personnages ; puis une case par catégorie (deux colonnes, trois rangées). Une case qui déborde continue sur une
// page « (suite) » de la même scène. Courier Prime, comme le scénario ; chargé seulement à l'export (import dynamique).

import { PDFDocument, PageSizes, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
// Polices embarquées (TTF officiels, licence SIL OFL : voir src/assets/fonts/OFL.txt).
import regularData from "../../assets/fonts/CourierPrime-Regular.ttf?inline";
import boldData from "../../assets/fonts/CourierPrime-Bold.ttf?inline";
import { BREAKDOWN_FIELDS, type BreakdownField } from "../../character";
import { formatEighths } from "../eighths";
import { wrap } from "../paginate";
import type { Paper } from "../layout";
import type { BreakdownSheetData } from "../breakdownSheets";

export interface BreakdownPdfStrings {
  /** « Feuille de dépouillement » */
  title: string;
  /** « Scène {n} » */
  scene: string;
  /** « Page {n} » */
  page: string;
  /** « Longueur : {n} » */
  length: string;
  location: string;
  setting: string;
  time: string;
  synopsis: string;
  characters: string;
  /** « (suite) » */
  continued: string;
  categories: Record<BreakdownField, string>;
}

const SIZE = 10;
const CHAR = SIZE * 0.6; // chasse de Courier
const LINE = SIZE * 1.25;
const MARGIN = 54; // trois quarts de pouce
const PAD = 6;
const INK = rgb(0, 0, 0);
const RULE = rgb(0.55, 0.55, 0.55);
const SHADE = rgb(0.92, 0.92, 0.92);

const fromDataUri = (uri: string) => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const fill = (template: string, n: string) => template.replace("{n}", n);
// Courier Prime n'a pas l'espace fine insécable (textes d'interface en français) : une insécable ordinaire.
const printable = (value: string) => value.replace(/ /g, " ");

export async function buildBreakdownPdf(sheets: BreakdownSheetData[], options: { paper: Paper; projectTitle: string; strings: BreakdownPdfStrings }): Promise<Uint8Array> {
  const { strings } = options;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const regular = await pdf.embedFont(fromDataUri(regularData));
  const bold = await pdf.embedFont(fromDataUri(boldData));
  const [width, height] = options.paper === "a4" ? PageSizes.A4 : PageSizes.Letter;
  const inner = width - 2 * MARGIN;
  const cols = (w: number) => Math.max(8, Math.floor(w / CHAR));

  const text = (page: PDFPage, value: string, x: number, y: number, font: PDFFont = regular) => {
    if (value) page.drawText(printable(value), { x, y, size: SIZE, font, color: INK });
  };

  /** Haut de page commun : bandeau, titre du projet, numéro, page, longueur. Rend la hauteur où écrire ensuite. */
  const head = (page: PDFPage, sheet: BreakdownSheetData, cont: boolean): number => {
    let y = height - MARGIN;
    page.drawRectangle({ x: MARGIN, y: y - LINE - 4, width: inner, height: LINE + 8, color: SHADE });
    const title = `${strings.title.toLocaleUpperCase()}${cont ? ` ${strings.continued}` : ""}`;
    text(page, title, MARGIN + PAD, y - LINE + 2, bold);
    const project = options.projectTitle.trim();
    if (project) {
      const room = cols(inner - 2 * PAD) - title.length - 2;
      const shown = project.length > room ? `${project.slice(0, Math.max(0, room - 1))}…` : project;
      text(page, shown, MARGIN + inner - PAD - shown.length * CHAR, y - LINE + 2);
    }
    y -= LINE + 4 + LINE * 1.4;
    const facts = [fill(strings.scene, sheet.number), sheet.page > 0 ? fill(strings.page, String(sheet.page)) : "", sheet.eighths > 0 ? fill(strings.length, formatEighths(sheet.eighths)) : ""].filter(Boolean);
    text(page, facts.join("    "), MARGIN, y, bold);
    y -= LINE * 1.4;
    for (const line of wrap(sheet.heading, cols(inner))) {
      text(page, line, MARGIN, y, bold);
      y -= LINE;
    }
    return y - LINE * 0.4;
  };

  /** Une étiquette en gras suivie de sa valeur, coupée à la largeur. */
  const field = (page: PDFPage, label: string, value: string, y: number): number => {
    if (!value) return y;
    const lead = `${label} `;
    const lines = wrap(value, cols(inner) - lead.length);
    lines.forEach((line, i) => {
      if (i === 0) text(page, lead, MARGIN, y, bold);
      text(page, line, MARGIN + lead.length * CHAR, y);
      y -= LINE;
    });
    return y - LINE * 0.25;
  };

  for (const sheet of sheets) {
    // Lignes de chaque case, déjà coupées à la largeur d'une colonne.
    const boxWidth = (inner - PAD) / 2;
    const bullet = "- ";
    const pending = new Map<BreakdownField, string[]>(
      BREAKDOWN_FIELDS.map((f) => [f, sheet.fields[f].flatMap((entry) => wrap(entry, cols(boxWidth - 2 * PAD) - bullet.length).map((l, i) => (i === 0 ? bullet : "  ") + l))]),
    );
    let first = true;
    // Au moins une page par scène ; d'autres tant qu'une case a encore des lignes.
    while (first || [...pending.values()].some((l) => l.length > 0)) {
      const page = pdf.addPage([width, height]);
      let y = head(page, sheet, !first);
      if (first) {
        const where = [
          [strings.location, sheet.location],
          [strings.setting, sheet.prefix],
          [strings.time, sheet.time],
        ].filter(([, v]) => v);
        if (where.length > 0) {
          let x = MARGIN;
          for (const [label, value] of where) {
            text(page, `${label} `, x, y, bold);
            x += (label.length + 1) * CHAR;
            text(page, value, x, y);
            x += (value.length + 4) * CHAR;
          }
          y -= LINE * 1.25;
        }
        y = field(page, strings.synopsis, sheet.synopsis, y);
        y = field(page, strings.characters, sheet.characters.join(", "), y);
      }
      // Les six cases : deux colonnes, trois rangées, sur la place qui reste.
      const rows = Math.ceil(BREAKDOWN_FIELDS.length / 2);
      const top = y - LINE * 0.5;
      const boxHeight = (top - MARGIN - PAD * (rows - 1)) / rows;
      const room = Math.max(1, Math.floor((boxHeight - LINE * 1.6 - PAD) / LINE));
      BREAKDOWN_FIELDS.forEach((f, i) => {
        const x = MARGIN + (i % 2) * (boxWidth + PAD);
        const yTop = top - Math.floor(i / 2) * (boxHeight + PAD);
        page.drawRectangle({ x, y: yTop - boxHeight, width: boxWidth, height: boxHeight, borderColor: RULE, borderWidth: 0.75 });
        page.drawRectangle({ x, y: yTop - LINE * 1.4, width: boxWidth, height: LINE * 1.4, color: SHADE });
        text(page, strings.categories[f].toLocaleUpperCase(), x + PAD, yTop - LINE + 1, bold);
        const lines = pending.get(f) ?? [];
        const shown = lines.splice(0, lines.length > room ? room - 1 : room);
        let ly = yTop - LINE * 1.4 - LINE;
        for (const line of shown) {
          text(page, line, x + PAD, ly);
          ly -= LINE;
        }
        if (lines.length > 0) text(page, strings.continued, x + PAD, ly);
      });
      first = false;
    }
  }
  if (sheets.length === 0) pdf.addPage([width, height]);
  pdf.setTitle(`${strings.title}${options.projectTitle.trim() ? ` · ${options.projectTitle.trim()}` : ""}`);
  pdf.setCreator("MondoWrite");
  return pdf.save();
}
