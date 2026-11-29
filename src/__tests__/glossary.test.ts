// @vitest-environment happy-dom
// Type Terme et rubrique Glossaire (#175).

import { describe, expect, it } from "vitest";
import { PART_OF } from "../bibleParts";
import { BIBLE_ORDER, CARD_TYPES, type CardData } from "../types";
import { readFiche, sheetFields } from "../character";
import { cardToFile, fileToCard } from "../storage/markdown";
import { buildBiblePack, type PackSource } from "../export/biblePack";
import { bibleDoc } from "../export/doc";
import { defaultsFor } from "../bibleExport";
import { cardTypeOf } from "../mcpWrite";
import { demoProject } from "../demo";
import { fromProject } from "../projectState";
import { fr } from "../i18n/fr";
import { en } from "../i18n/en";

const card = (id: string, type: CardData["type"], title: string, fiche?: Record<string, string>, html = ""): CardData => ({ id, type, title, html, ...(fiche ? { fiche } : {}) });

describe("type Terme", () => {
  it("un type de l'Univers, après les règles, avec sa fiche courte", () => {
    expect(CARD_TYPES).toContain("terme");
    expect(BIBLE_ORDER.indexOf("terme")).toBe(BIBLE_ORDER.indexOf("regle") + 1);
    expect(PART_OF.terme).toBe("univers");
    expect(sheetFields("terme")).toEqual(expect.arrayContaining(["definition", "origine", "variantes"]));
    expect(fr.types.terme.section).toBe("Glossaire");
    expect(en.types.terme.section).toBe("Glossary");
  });

  it("garde sa fiche dans son fichier, et rien d'autre", () => {
    const c = card("t1", "terme", "Brumier", { definition: "Gardien des feux de brume.", origine: "De « brume ».", variantes: "brumière\nbrumiers" });
    expect(fileToCard(cardToFile(c))).toEqual(c);
    expect(readFiche({ definition: "x", nature: "y" }, "terme")).toEqual({ definition: "x" });
  });

  it("l'assistant externe reconnaît le type par sa clé, son libellé ou son nom anglais", () => {
    for (const w of ["terme", "Terme", "term", "glossary"]) expect(cardTypeOf(w, fr, "roman")).toBe("terme");
  });
});

describe("glossaire exporté", () => {
  const source = (): PackSource => {
    const s = fromProject(demoProject());
    const extra = [
      card("t1", "terme", "Velours", { definition: "Le loup, chez les bûcherons.", variantes: "veloure\nvelourets" }),
      card("t2", "terme", "Avoine", { definition: "Ce qu’on donne en chemin.", origine: "Patois du bois" }),
    ];
    const nodes = [...s.nodes, ...extra.map((data) => ({ ...s.nodes[0], id: data.id, data }))];
    return { title: s.title, kind: "roman", nodes, edges: s.edges, plan: s.plan, manuscript: s.manuscript, pitch: s.pitch, screenplay: null, goals: s.goals };
  };
  const ctx = { t: fr, lang: "fr", author: "Camille", date: new Date(2026, 10, 29) };

  it("PDF : une section Glossaire dans l'Univers, par ordre alphabétique, définition et détails", () => {
    const pack = buildBiblePack(source(), defaultsFor("moi"), ctx);
    const glossary = pack.sections.find((x) => x.title === "Glossaire");
    expect(glossary?.part).toBe("univers");
    const list = glossary!.blocks[0];
    expect(list.kind).toBe("list");
    if (list.kind !== "list") return;
    expect(list.items.map((i) => i.text)).toEqual(["Avoine", "Velours"]);
    expect(list.items[0].note).toBe("Ce qu’on donne en chemin. · Origine du mot : Patois du bois");
    expect(list.items[1].note).toContain("Variantes : veloure, velourets");
  });

  it("sans terme, pas de section Glossaire", () => {
    const s = source();
    const pack = buildBiblePack({ ...s, nodes: s.nodes.filter((n) => n.data.type !== "terme") }, defaultsFor("moi"), ctx);
    expect(pack.sections.some((x) => x.title === "Glossaire")).toBe(false);
  });

  it("Word et Markdown : la rubrique Glossaire, dans l'ordre alphabétique", () => {
    const s = source();
    const cards = s.nodes.map((n) => n.data);
    const strings = { sections: Object.fromEntries(CARD_TYPES.map((t) => [t, fr.types[t].section])) as Record<CardData["type"], string>, untitled: "?", linkedTo: "Relié à", fields: { ...fr.character.fields, ...fr.fiche.fields } };
    const doc = bibleDoc({ title: s.title, author: "", lang: "fr" } as never, cards, s.edges as never, strings as never, {}, ["terme"]);
    const text = JSON.stringify(doc);
    expect(text).toContain("Glossaire");
    expect(text.indexOf("Avoine")).toBeLessThan(text.indexOf("Velours"));
  });
});
