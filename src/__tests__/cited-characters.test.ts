// Personnages à relier à une scène (#161) : ceux que le texte nomme sans fil, jamais ceux qui parlent ni ceux déjà reliés.
import { describe, expect, it } from "vitest";
import { actionText, citedToCheck, citedWithoutLink, speaks } from "../citedCharacters";
import { checkStory } from "../review/checks";
import type { CardData } from "../types";
import type { ScreenplayElement } from "../screenplay/model";

const card = (id: string, title: string, type: CardData["type"] = "personnage", surnoms?: string): CardData => ({ id, type, title, html: "", ...(surnoms ? { fiche: { surnoms } } : {}) });
const ines = card("p1", "Inès Morvan");
const yann = card("p2", "Yann Le Goff", "personnage", "le Vieux");
const phare = card("l1", "Le phare", "lieu");

describe("citedToCheck", () => {
  it("roman : un personnage nommé par son titre, son prénom ou un surnom", () => {
    const html = "<p>Inès monte au phare. Le Vieux l’attend en haut.</p>";
    expect(citedToCheck({ html }, [ines, yann, phare], new Set()).map((c) => c.id)).toEqual(["p1", "p2"]);
  });

  it("jamais un personnage déjà relié, ni une autre carte qu'un personnage", () => {
    expect(citedToCheck({ html: "<p>Inès et Yann regardent le phare.</p>" }, [ines, yann, phare], new Set(["p1"])).map((c) => c.id)).toEqual(["p2"]);
  });

  it("scénario : celui qui parle n'est pas « à vérifier » (il a déjà sa pastille)", () => {
    expect(citedToCheck({ plain: "INÈS entre. Yann dort." }, [ines, yann], new Set(), ["INÈS"]).map((c) => c.id)).toEqual(["p2"]);
  });

  it("scénario : l'action est du texte brut, ses chevrons ne cachent rien", () => {
    expect(citedToCheck({ plain: "<Yann> dort." }, [yann], new Set()).map((c) => c.id)).toEqual(["p2"]);
  });

  it("rien sans texte", () => {
    expect(citedToCheck({}, [ines], new Set())).toEqual([]);
  });
});

describe("speaks", () => {
  it("titre entier ou prénom, sans casse ni accents", () => {
    expect(speaks(ines, ["INES"])).toBe(true);
    expect(speaks(ines, ["INÈS MORVAN"])).toBe(true);
    expect(speaks(ines, ["YANN"])).toBe(false);
    expect(speaks(ines, [])).toBe(false);
  });
});

describe("actionText", () => {
  it("seulement les actions de la scène, jamais les répliques", () => {
    const els: ScreenplayElement[] = [
      { type: "sceneHeading", text: "INT. PHARE - NUIT" },
      { type: "action", text: "Inès entre." },
      { type: "character", text: "INÈS" },
      { type: "dialogue", text: "Où est Yann ?" },
      { type: "action", text: "Silence." },
      { type: "sceneHeading", text: "EXT. QUAI - JOUR" },
      { type: "action", text: "Yann attend." },
    ];
    expect(actionText(els, { index: 0, end: 5 })).toBe("Inès entre.\nSilence.");
  });
});

describe("citedWithoutLink et « Vérifier »", () => {
  const scene1 = card("s1", "L'arrivée", "scene");
  const scene2 = card("s2", "La nuit", "scene");
  const cards = [ines, yann, scene1, scene2];
  const scenes = [
    { id: "s1", html: "<p>Inès arrive. Yann l’attend.</p>" },
    { id: "s2", html: "<p>Personne.</p>" },
  ];

  it("une ligne par scène qui nomme sans fil, un fil dans un sens ou l'autre suffit", () => {
    expect(citedWithoutLink(scenes, cards, [{ source: "p1", target: "s1" }])).toEqual([{ scene: "s1", cards: [yann] }]);
    expect(citedWithoutLink(scenes, cards, [{ source: "s1", target: "p2" }, { source: "p1", target: "s1" }])).toEqual([]);
  });

  it("un point de « Vérifier » par scène, qui garde les cartes à relier", () => {
    const cited = citedWithoutLink(scenes, cards, []).map((c) => ({ scene: c.scene, cards: c.cards }));
    const findings = checkStory(cards, [], "roman", {}, { cited }).filter((f) => f.rule === "citedUnlinked");
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ sceneId: "s1", names: ["L'arrivée", "Inès Morvan", "Yann Le Goff"], ids: ["p1", "p2"] });
  });
});
