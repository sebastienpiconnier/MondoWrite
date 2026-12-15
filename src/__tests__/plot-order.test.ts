import { describe, expect, it } from "vitest";
import { byPlotRank, hasPlotOrder, movedPlot, plotRank, readRank, withRank } from "../plotOrder";
import { readFiche } from "../character";
import { scenePlots } from "../plotColors";
import { timeline } from "../timeline";
import { useCosmos } from "../store";
import type { CardData } from "../types";

const node = (id: string, type: string, fiche?: Record<string, string>) => ({ id, data: { id, type, title: id, html: "", ...(fiche ? { fiche } : {}) } }) as never;

describe("ordre des intrigues du projet (#158)", () => {
  it("lit un rang entier positif, rien d'autre", () => {
    expect(readRank("3")).toBe(3);
    expect(readRank(" 12 ")).toBe(12);
    expect(readRank("0")).toBeNull();
    expect(readRank("-1")).toBeNull();
    expect(readRank("1.5")).toBeNull();
    expect(readRank(3)).toBeNull();
    expect(plotRank({ fiche: { rang: "2" } })).toBe(2);
    expect(plotRank({})).toBe(Infinity);
  });

  it("garde le rang d'une intrigue à la lecture, clé cachée ailleurs ignorée", () => {
    expect(readFiche({ rang: "2", nature: "Principale" }, "intrigue")).toEqual({ nature: "Principale", rang: "2" });
    expect(readFiche({ rang: "abc" }, "intrigue")).toBeUndefined();
    expect(readFiche({ rang: "2" }, "personnage")).toBeUndefined();
  });

  it("trie les rangées d'abord, les autres dans l'ordre reçu", () => {
    const rank: Record<string, number> = { c: 1, a: 2 };
    expect(byPlotRank(["a", "b", "c", "d"], (x) => rank[x] ?? Infinity)).toEqual(["c", "a", "b", "d"]);
    expect(byPlotRank(["b", "d"], () => Infinity)).toEqual(["b", "d"]);
  });

  it("monte et descend d'un cran", () => {
    expect(movedPlot(["a", "b", "c"], "c", "up")).toEqual(["a", "c", "b"]);
    expect(movedPlot(["a", "b", "c"], "a", "down")).toEqual(["b", "a", "c"]);
    expect(movedPlot(["a", "b", "c"], "a", "up")).toBeNull();
    expect(movedPlot(["a", "b", "c"], "c", "down")).toBeNull();
    expect(movedPlot(["a"], "z", "up")).toBeNull();
  });

  it("pose et retire un rang sans toucher au reste de la fiche", () => {
    expect(withRank({ couleur: "3" }, 1)).toEqual({ couleur: "3", rang: "1" });
    expect(withRank({ rang: "1" }, null)).toBeUndefined();
  });

  it("les scènes suivent l'ordre du projet, l'étoile garde la tête", () => {
    const nodes = [node("s", "scene"), node("t", "scene", { intrigue: "a" }), node("a", "intrigue", { rang: "3" }), node("b", "intrigue", { rang: "1" }), node("c", "intrigue")];
    const edges = [
      { source: "s", target: "c" },
      { source: "s", target: "a" },
      { source: "b", target: "s" },
      { source: "t", target: "b" },
      { source: "t", target: "a" },
    ];
    expect(scenePlots("s", nodes, edges)).toEqual(["b", "a", "c"]);
    expect(scenePlots("t", nodes, edges)).toEqual(["a", "b"]);
    // Sans ordre choisi : celui des fils, comme avant.
    const plain = [node("s", "scene"), node("a", "intrigue"), node("b", "intrigue"), node("c", "intrigue")];
    expect(scenePlots("s", plain, edges)).toEqual(["c", "a", "b"]);
    expect(hasPlotOrder(nodes.map((n: { data: CardData }) => n.data))).toBe(true);
    expect(hasPlotOrder(plain.map((n: { data: CardData }) => n.data))).toBe(false);
  });

  it("la chronologie met les intrigues dans l'ordre du projet", () => {
    const cards = [node("s1", "scene"), node("s2", "scene"), node("a", "intrigue", { rang: "2" }), node("b", "intrigue", { rang: "1" }), node("c", "intrigue")].map((n: { data: CardData }) => n.data);
    const links = [
      { source: "s1", target: "a" },
      { source: "s2", target: "a" },
      { source: "s1", target: "c" },
      { source: "s2", target: "c" },
    ];
    const plots = timeline(cards, links, {}, ["s1", "s2"], "fr").find((g) => g.type === "intrigue")!;
    expect(plots.rows.map((r) => r.card.id)).toEqual(["b", "a", "c"]);
  });

  it("le store range toutes les intrigues en une étape d'historique", () => {
    const s = useCosmos.getState();
    useCosmos.setState({ nodes: [node("a", "intrigue", { couleur: "2" }), node("b", "intrigue"), node("p", "personnage")], past: [], future: [] });
    s.setPlotOrder(["b", "a"]);
    const after = useCosmos.getState();
    expect(after.nodes.map((n) => n.data.fiche?.rang)).toEqual(["2", "1", undefined]);
    expect(after.nodes[0].data.fiche?.couleur).toBe("2");
    expect(after.past.length).toBe(1);
    // Rien ne change : pas d'étape.
    after.setPlotOrder(["b", "a"]);
    expect(useCosmos.getState().past.length).toBe(1);
  });
});
