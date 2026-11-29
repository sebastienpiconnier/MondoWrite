// Livre-jeu (#123) : version pour l'écran (renvois cliquables, couverture, sans reliure) et feuille d'aventure.

import { describe, expect, it } from "vitest";
import { layoutPaperback, type BookDoc, type BookStrings, type Metrics } from "../export/paperback";
import { DEFAULT_PRINT, KDP_TRIMS, cleanPrint, type PrintOptions } from "../export/printOptions";
import type { Run } from "../export/doc";

const metrics: Metrics = { width: (text, _font, size) => text.length * size * 0.5, capHeight: 0.64 };
const strings: BookStrings = {
  copyright: "Copyright © {year} {name}",
  rights: "Tous droits réservés.",
  reproduction: "Reproduction interdite.",
  fiction: "Ceci est une œuvre de fiction.",
  isbn: "ISBN {isbn}",
  contents: "Table",
  thanksTitle: "Merci",
  thanksText: "Merci d'avoir lu {title}.",
  stayInTouch: "Restons en contact",
  website: "Site :",
  newsletter: "Lettre :",
  alsoBy: "Du même auteur",
};
const lorem = "Le vent passe sur la lande et la pluie revient sur le puits où personne ne descend plus depuis longtemps.";
const link = (n: number): Run => ({ text: String(n), chapter: n });

function gamebook(count = 6, extra: Partial<BookDoc> = {}): BookDoc {
  return {
    title: "Le Puits",
    author: "Inès Morvan",
    lang: "fr",
    year: 2026,
    sections: [
      { kind: "chapter", label: "", title: "Avant de commencer", toc: "Avant de commencer", blocks: [{ kind: "paragraph", runs: [{ text: lorem }] }] },
      ...Array.from({ length: count }, (_, i) => ({
        kind: "chapter" as const,
        label: "",
        title: String(i + 1),
        toc: String(i + 1),
        section: i + 1,
        blocks: [
          { kind: "paragraph" as const, runs: [{ text: `${lorem} ${lorem} ${lorem}` }] },
          { kind: "paragraph" as const, runs: [{ text: "Descendre : rendez-vous au " }, link(((i + 1) % count) + 1), { text: "." }] },
        ],
      })),
    ],
    ...extra,
  };
}
const print = (screen: boolean): PrintOptions => ({ ...DEFAULT_PRINT, screen });

describe("livre-jeu pour l'écran (#123)", () => {
  it("jamais gardé dans le projet : seul l'export « Livre-jeu (PDF) » le pose", () => {
    expect(cleanPrint({}).screen).toBe(false);
    expect(cleanPrint({ screen: true }).screen).toBe(false);
  });

  it("les renvois sont en gras", () => {
    const layout = layoutPaperback(gamebook(), print(true), strings, metrics);
    const refs = layout.pages.flatMap((p) => p.texts.filter((t) => t.link !== undefined));
    expect(refs.every((r) => r.font === "bold")).toBe(true);
    // La version imprimée ne change pas leur graisse.
    const plain = layoutPaperback(gamebook(), print(false), strings, metrics).pages.flatMap((p) => p.texts.filter((t) => t.link !== undefined));
    expect(plain.every((r) => r.font === "regular")).toBe(true);
  });

  it("chaque renvoi porte sa section, et chaque section dit où elle commence", () => {
    const layout = layoutPaperback(gamebook(), print(true), strings, metrics);
    expect(layout.screen).toBe(true);
    const refs = layout.pages.flatMap((p) => p.texts.filter((t) => t.link !== undefined));
    expect(refs.length).toBe(6);
    for (const r of refs) {
      const at = layout.anchors![r.link!];
      expect(at).toBeDefined();
      // Le numéro de la section visée est bien là, sur cette page, en gras.
      const number = layout.pages[at.page].texts.find((t) => t.font === "bold" && t.link === undefined && t.text === String(r.link));
      expect(number).toBeDefined();
      expect(number!.y).toBeGreaterThanOrEqual(at.y);
    }
  });

  it("sans page blanche ni grand fond, et la couverture en première page", () => {
    const img = { data: new Uint8Array(), width: 1000, height: 1600 };
    const layout = layoutPaperback(gamebook(6, { cover: "c", images: { c: img } }), print(true), strings, metrics);
    expect(layout.pages.some((p) => p.role === "blank")).toBe(false);
    expect(layout.gutter).toBe(KDP_TRIMS[DEFAULT_PRINT.trim].outside);
    const first = layout.pages[0];
    expect(first.images?.[0].name).toBe("c");
    // À fond perdu : l'image couvre toute la page.
    expect(first.images![0].width).toBeGreaterThanOrEqual(layout.width - 0.01);
    expect(first.images![0].height).toBeGreaterThanOrEqual(layout.height - 0.01);
  });

  it("la version imprimée garde sa reliure et ne rend rien cliquable", () => {
    const layout = layoutPaperback(gamebook(6, { cover: "c", images: { c: { data: new Uint8Array(), width: 10, height: 16 } } }), print(false), strings, metrics);
    expect(layout.screen).toBeUndefined();
    expect(layout.gutter).toBeGreaterThan(KDP_TRIMS[DEFAULT_PRINT.trim].outside);
    expect(layout.pages.length % 2).toBe(0);
    // Pas de couverture dans l'intérieur KDP.
    expect(layout.pages[0].images ?? []).toHaveLength(0);
  });
});

describe("feuille d'aventure (#123)", () => {
  const sheet = { title: "Feuille d’aventure", intro: "Cochez ce que vous notez.", facts: [{ label: "La clé", kind: "bool" as const }, { label: "Pièces", kind: "int" as const }] };

  it("en fin de livre : une case par fait, des lignes pour un compteur", () => {
    const layout = layoutPaperback(gamebook(4, { sheet }), print(false), strings, metrics);
    const at = layout.pages.findIndex((p) => p.texts.some((t) => t.text.includes("aventure")));
    expect(at).toBeGreaterThan(layout.sections![4][1]);
    const page = layout.pages[at];
    expect(page.shapes!.filter((s) => s.kind === "box")).toHaveLength(1);
    expect(page.shapes!.filter((s) => s.kind === "line")).toHaveLength(2);
    expect(page.texts.some((t) => t.text === "Pièces :")).toBe(true);
    expect(layout.entries.some((e) => e.title === sheet.title && e.page === at)).toBe(true);
  });

  it("aucune feuille sans fait ni compteur", () => {
    const layout = layoutPaperback(gamebook(4, { sheet: { ...sheet, facts: [] } }), print(false), strings, metrics);
    expect(layout.pages.some((p) => (p.shapes ?? []).length > 0)).toBe(false);
  });
});
