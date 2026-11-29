// @vitest-environment happy-dom
// Glossaire dans le texte (#175) : termes et variantes retrouvés, soulignés par des décorations, bulle au curseur.

import { describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { findTerms, glossaryPattern, glossaryTerms, variantsOf } from "../glossary";
import { GlossaryMarks, glossaryMeta, glossaryState, termAt } from "../components/glossaryMarks";
import type { CardData } from "../types";

const card = (id: string, type: CardData["type"], title: string, fiche?: Record<string, string>): CardData => ({ id, type, title, html: "", ...(fiche ? { fiche } : {}) });

const terms = glossaryTerms([
  card("t1", "terme", "Brumier", { definition: "Gardien des feux.", variantes: "brumière\nbrumiers" }),
  card("t2", "terme", "Vieux brumier"),
  card("t3", "terme", "Pêche"),
  card("p1", "personnage", "Brumier"),
  card("t4", "terme", "  "),
]);
const pattern = glossaryPattern(terms);
const words = (text: string) => findTerms(text, pattern).map((m) => `${text.slice(m.from, m.to)}:${m.id}`);

describe("termes retrouvés dans le texte", () => {
  it("cartes Terme titrées seulement, avec leurs variantes", () => {
    expect(terms.map((t) => t.id)).toEqual(["t1", "t2", "t3"]);
    expect(terms[0].forms).toEqual(["Brumier", "brumière", "brumiers"]);
    expect(variantsOf("a, b ;c\n\n d")).toEqual(["a", "b", "c", "d"]);
  });

  it("sans casse, accents gardés, mot entier, la forme la plus longue d'abord", () => {
    expect(words("Le BRUMIER et la brumière virent deux brumiers.")).toEqual(["BRUMIER:t1", "brumière:t1", "brumiers:t1"]);
    expect(words("Un vieux  brumier passa.")).toEqual(["vieux  brumier:t2"]);
    expect(words("brumierie, sous-brumier, brumier-chef, embrumier")).toEqual([]);
    expect(words("La pêche, pas la peche.")).toEqual(["pêche:t3"]);
    expect(findTerms("rien", null)).toEqual([]);
  });
});

describe("dans l'éditeur", () => {
  const make = (html: string) => {
    const editor = new Editor({ extensions: [StarterKit, GlossaryMarks], content: html });
    editor.view.dispatch(glossaryMeta(editor.state.tr, { terms }));
    return editor;
  };
  const marked = (editor: Editor) => [...editor.view.dom.querySelectorAll(".glossary-term")].map((e) => e.textContent);

  it("souligne les termes, puis suit la frappe dans le paragraphe touché", () => {
    const editor = make("<p>Le brumier veille.</p><p>Rien ici.</p>");
    expect(marked(editor)).toEqual(["brumier"]);
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertContent(" Une brumière arrive.");
    expect(marked(editor)).toEqual(["brumier", "brumière"]);
    // Le mot abîmé n'est plus souligné.
    editor.commands.setTextSelection({ from: 5, to: 7 });
    editor.commands.deleteSelection();
    expect(marked(editor)).toEqual(["brumière"]);
    editor.destroy();
  });

  it("le curseur dans un terme ouvre sa bulle, ailleurs la ferme ; sans termes, rien", () => {
    const editor = make("<p>Le brumier veille.</p>");
    editor.commands.setTextSelection(6);
    expect(glossaryState(editor.state).active).toMatchObject({ id: "t1", from: 4, to: 11 });
    expect(termAt(editor.state, 4)?.id).toBe("t1");
    editor.commands.setTextSelection(14);
    expect(glossaryState(editor.state).active).toBeNull();
    editor.view.dispatch(glossaryMeta(editor.state.tr, { terms: [] }));
    expect(marked(editor)).toEqual([]);
    editor.destroy();
  });

  it("rien n'entre dans le texte", () => {
    const editor = make("<p>Le brumier veille.</p>");
    expect(editor.getHTML()).toBe("<p>Le brumier veille.</p>");
    editor.destroy();
  });
});
