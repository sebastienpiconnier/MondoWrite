import { describe, expect, it } from "vitest";
import { groupCharacters, roleKey } from "../characterGroups";
import { readSections } from "../bibleSections";
import type { CardData } from "../types";

const card = (id: string, type: CardData["type"], fiche?: Record<string, string>, title = id): CardData => ({ id, type, title, html: "", ...(fiche ? { fiche } : {}) });
const keys = (groups: ReturnType<typeof groupCharacters>) => groups.map((g) => [g.label, g.cards.map((c) => c.id), g.also.map((c) => c.id)]);

describe("personnages regroupés dans la Bible (#162)", () => {
  it("replie les rôles : casse, accents et espaces", () => {
    expect(roleKey("  Allié ", "fr")).toBe(roleKey("ALLIE", "fr"));
    expect(roleKey("Mentor  secret", "fr")).toBe("mentor secret");
  });

  it("par rôle : première forme gardée, principaux d'abord, « Sans rôle » à la fin", () => {
    const cards = [
      card("ines", "personnage", { principal: "oui", role: "Protagoniste" }),
      card("yann", "personnage", { role: "allié" }),
      card("lea", "personnage", { role: "Antagoniste" }),
      card("tom", "personnage", { role: "Allié" }),
      card("x", "personnage"),
    ];
    expect(keys(groupCharacters(cards, "role", cards, [], "fr"))).toEqual([
      ["Protagoniste", ["ines"], []],
      ["allié", ["yann", "tom"], []],
      ["Antagoniste", ["lea"], []],
      ["", ["x"], []],
    ]);
  });

  it("par groupe : fiche dans le premier groupe, renvoi dans les autres", () => {
    const chars = [card("ines", "personnage", { principal: "oui" }), card("yann", "personnage"), card("lea", "personnage"), card("x", "personnage")];
    const all = [...chars, card("g1", "groupe", undefined, "Les gardiens"), card("g2", "groupe", undefined, "Famille Morvan"), card("lieu", "lieu")];
    const edges = [
      { source: "yann", target: "g2" },
      { source: "g1", target: "yann" },
      { source: "ines", target: "g1" },
      { source: "lea", target: "g2" },
      { source: "x", target: "lieu" },
    ];
    expect(keys(groupCharacters(chars, "groupe", all, edges, "fr"))).toEqual([
      ["Les gardiens", ["ines", "yann"], []],
      ["Famille Morvan", ["lea"], ["yann"]],
      ["", ["x"], []],
    ]);
  });

  it("pas de groupe sans nom quand tout le monde est rangé", () => {
    const cards = [card("a", "personnage", { role: "Mentor" })];
    expect(groupCharacters(cards, "role", cards, [], "fr").map((g) => g.key)).toEqual(["mentor"]);
  });

  it("le réglage se relit, une valeur inconnue est ignorée", () => {
    expect(readSections({ order: [], hidden: [], groupBy: "role" }).groupBy).toBe("role");
    expect(readSections({ order: [], hidden: [], groupBy: "faction" }).groupBy).toBeUndefined();
  });
});
