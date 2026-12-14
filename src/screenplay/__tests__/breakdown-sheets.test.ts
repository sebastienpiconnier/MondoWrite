// Feuilles de dépouillement (#244) : données par scène, CSV, PDF.

import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { ScreenplayElement } from "../model";
import { LAYOUTS } from "../layout";
import { paginate } from "../paginate";
import { formatEighths } from "../eighths";
import { breakdownCsv, breakdownSheets, hasBreakdown } from "../breakdownSheets";
import { buildBreakdownPdf } from "../export/breakdownPdf";
import { BREAKDOWN_FIELDS } from "../../character";
import { getT } from "../../i18n";
import type { CardData } from "../../types";

const elements: ScreenplayElement[] = [
  { type: "sceneHeading", text: "INT. PHARE, LANTERNE - NUIT", cardId: "s1" },
  { type: "synopsis", text: "Inès découvre la lettre." },
  { type: "action", text: "Inès allume la lampe tempête." },
  { type: "character", text: "INÈS" },
  { type: "dialogue", text: "Qui est là ?" },
  { type: "character", text: "YANN (V.O.)" },
  { type: "dialogue", text: "Moi." },
  { type: "character", text: "INÈS (SUITE)" },
  { type: "dialogue", text: "Encore toi." },
  { type: "sceneHeading", text: "EXT. FALAISE - JOUR", cardId: "s2", sceneNumber: "2A" },
  { type: "action", text: "Une voiture tombe de la falaise." },
  { type: "sceneHeading", text: "INT. CUISINE - JOUR", omitted: "" },
  { type: "sceneHeading", text: "LA ROUTE" },
  { type: "action", text: "Rien." },
];

const cards: Pick<CardData, "id" | "fiche">[] = [
  { id: "s1", fiche: { accessoires: "Lampe tempête\nLettre, \"pliée\"", figurants: "", cascades: "" } },
  { id: "s2", fiche: { vehicules: "Renault 4", cascades: "Chute de la voiture" } },
];

describe("breakdownSheets", () => {
  const pagination = paginate(elements, LAYOUTS.letter);
  const sheets = breakdownSheets(elements, cards, pagination);

  it("une feuille par scène non omise, dans l'ordre, numéro écrit gardé", () => {
    expect(sheets.map((s) => s.number)).toEqual(["1", "2A", "4"]);
    expect(sheets[0]).toMatchObject({ heading: "INT. PHARE, LANTERNE - NUIT", prefix: "INT.", location: "PHARE, LANTERNE", time: "NUIT", page: 1, synopsis: "Inès découvre la lettre." });
    expect(sheets[0].eighths).toBeGreaterThan(0);
  });

  it("personnages qui parlent, sans extension ni doublon", () => {
    expect(sheets[0].characters).toEqual(["INÈS", "YANN"]);
    expect(sheets[1].characters).toEqual([]);
  });

  it("éléments lus dans la fiche de la carte, un par ligne ; une scène sans carte reste vide", () => {
    expect(sheets[0].fields.accessoires).toEqual(["Lampe tempête", 'Lettre, "pliée"']);
    expect(sheets[1].fields.cascades).toEqual(["Chute de la voiture"]);
    expect(sheets[2].cardId).toBeUndefined();
    expect(BREAKDOWN_FIELDS.every((f) => sheets[2].fields[f].length === 0)).toBe(true);
    expect(sheets.map(hasBreakdown)).toEqual([true, true, false]);
  });

  it("sans pagination : ni page ni longueur", () => {
    const [first] = breakdownSheets(elements, cards, null);
    expect(first.page).toBe(0);
    expect(first.eighths).toBe(0);
  });
});

describe("breakdownCsv", () => {
  const sheets = breakdownSheets(elements, cards, paginate(elements, LAYOUTS.letter));
  const s = getT().structure;

  it("une ligne par élément, en-tête d'abord, séparateur de la langue, guillemets doublés", () => {
    const csv = breakdownCsv(sheets, s.breakdownCsvHeaders, s.categories, formatEighths, "fr");
    const lines = csv.trimEnd().split("\r\n");
    expect(lines).toHaveLength(5);
    expect(lines[0].split(";")).toHaveLength(9);
    expect(lines[1]).toBe(`1;INT. PHARE, LANTERNE - NUIT;PHARE, LANTERNE;INT.;NUIT;1;2/8;${s.categories.accessoires};Lampe tempête`);
    expect(lines[2]).toContain(';"Lettre, ""pliée"""');
    expect(lines[3]).toContain(`;${s.categories.vehicules};Renault 4`);
    expect(lines[4]).toContain(`;${s.categories.cascades};Chute de la voiture`);
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("virgule en anglais : un champ qui en contient est entre guillemets", () => {
    const csv = breakdownCsv(sheets, s.breakdownCsvHeaders, s.categories, formatEighths, "en");
    expect(csv.split("\r\n")[1].startsWith('1,"INT. PHARE, LANTERNE - NUIT","PHARE, LANTERNE",INT.,NUIT,1,')).toBe(true);
  });
});

describe("buildBreakdownPdf", () => {
  const s = getT().structure;
  const strings = { ...s.breakdownPdf, categories: s.categories };

  it("une page par scène", async () => {
    const sheets = breakdownSheets(elements, cards, paginate(elements, LAYOUTS.a4));
    const doc = await PDFDocument.load(await buildBreakdownPdf(sheets, { paper: "a4", projectTitle: "Le Phare", strings }));
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toContain("Le Phare");
  });

  it("une case trop longue continue sur une page de suite", async () => {
    const many = { id: "s1", fiche: { accessoires: Array.from({ length: 80 }, (_, i) => `Objet ${i + 1}`).join("\n") } };
    const sheets = breakdownSheets(elements.slice(0, 9), [many], null);
    const doc = await PDFDocument.load(await buildBreakdownPdf(sheets, { paper: "letter", projectTitle: "", strings }));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });

  it("aucune scène : un PDF d'une page blanche, jamais vide", async () => {
    const doc = await PDFDocument.load(await buildBreakdownPdf([], { paper: "letter", projectTitle: "", strings }));
    expect(doc.getPageCount()).toBe(1);
  });
});
