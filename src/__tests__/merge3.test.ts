// Fusion à trois (#131) : chacun a touché à autre chose, on garde les deux ; la même chose des deux côtés, null.
import { describe, expect, it } from "vitest";
import { fountainBlocks, mergeFountain, mergeMeta, mergeProjectFile } from "../merge3";

const j = (v: unknown) => JSON.stringify(v, null, 2);

describe("cosmos.json, clé par clé", () => {
  const base = { title: "Le Phare", layout: { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }, links: [{ id: "l1", source: "a", target: "b" }] };

  it("deux changements différents sont gardés", () => {
    const mine = { ...base, layout: { ...base.layout, a: { x: 50, y: 0 } } };
    const theirs = { ...base, layout: { ...base.layout, c: { x: 0, y: 200 } }, links: [...base.links, { id: "l2", source: "b", target: "c" }] };
    expect(JSON.parse(mergeMeta(j(base), j(mine), j(theirs))!)).toEqual({
      title: "Le Phare",
      layout: { a: { x: 50, y: 0 }, b: { x: 100, y: 0 }, c: { x: 0, y: 200 } },
      links: [{ id: "l1", source: "a", target: "b" }, { id: "l2", source: "b", target: "c" }],
    });
  });

  it("la même carte déplacée des deux côtés : null", () => {
    const mine = { ...base, layout: { ...base.layout, a: { x: 50, y: 0 } } };
    const theirs = { ...base, layout: { ...base.layout, a: { x: 0, y: 80 } } };
    expect(mergeMeta(j(base), j(mine), j(theirs))).toBeNull();
  });

  it("un fil retiré ici, intact ailleurs : retiré ; retiré ici mais renommé ailleurs : null", () => {
    const mine = { ...base, links: [] };
    expect(JSON.parse(mergeMeta(j(base), j(mine), j({ ...base, title: "Phare" }))!)).toEqual({ ...base, title: "Phare", links: [] });
    expect(mergeMeta(j(base), j(mine), j({ ...base, links: [{ ...base.links[0], label: "aime" }] }))).toBeNull();
  });

  it("une liste sans identifiants changée des deux côtés : null (ordre du plan)", () => {
    const b = { plan: { beats: { x: ["a", "b"] } } };
    expect(mergeMeta(j(b), j({ plan: { beats: { x: ["b", "a"] } } }), j({ plan: { beats: { x: ["a", "b", "c"] } } }))).toBeNull();
  });

  it("un JSON illisible : null", () => {
    expect(mergeMeta("{", "{}", "{}")).toBeNull();
  });
});

const fountain = (...blocks: string[]) => blocks.join("\n\n");
const t1 = "INT. PHARE - NUIT [[cosmos:aaa111]]\n\nLa lanterne tourne.";
const t2 = "EXT. FALAISE - JOUR [[cosmos:bbb222]]\n\nLe vent.";
const t3 = "INT. CUISINE - JOUR [[cosmos:ccc333]]\n\nUn bol.";

describe("scenario.fountain, scène par scène", () => {
  it("découpe et recolle sans rien changer", () => {
    const text = fountain("Title: Le Phare", t1, "# Acte 1 [[cosmos:act:x1]]", t2);
    expect(fountainBlocks(text).map((b) => b.id)).toEqual(["^", "n:aaa111", "n:act:x1", "n:bbb222"]);
    expect(mergeFountain(text, text, text)).toBe(text);
    expect(mergeFountain(t1, t1, t1)).toBe(t1);
  });

  it("deux scènes différentes réécrites : les deux gardées", () => {
    const base = fountain(t1, t2);
    const mine = fountain(t1.replace("tourne", "s'arrête"), t2);
    const theirs = fountain(t1, t2.replace("vent", "vent hurle"));
    expect(mergeFountain(base, mine, theirs)).toBe(fountain(t1.replace("tourne", "s'arrête"), t2.replace("vent", "vent hurle")));
  });

  it("une scène ajoutée ailleurs prend sa place après sa voisine", () => {
    const base = fountain(t1, t2);
    const mine = fountain(t1.replace("tourne", "s'arrête"), t2);
    const theirs = fountain(t1, t3, t2);
    expect(mergeFountain(base, mine, theirs)).toBe(fountain(t1.replace("tourne", "s'arrête"), t3, t2));
  });

  it("une scène ajoutée en fin ici, une autre ailleurs : les deux, séparées d'une ligne vide", () => {
    const merged = mergeFountain(t1, fountain(t1, t2), fountain(t1, t3))!;
    expect(merged).toBe(fountain(t1, t2, t3));
  });

  it("la même scène réécrite des deux côtés : null", () => {
    expect(mergeFountain(fountain(t1, t2), fountain(t1.replace("tourne", "A"), t2), fountain(t1.replace("tourne", "B"), t2))).toBeNull();
  });

  it("scènes réordonnées ici, une autre réécrite ailleurs : l'ordre d'ici, le texte d'ailleurs", () => {
    const base = fountain(t1, t2, t3);
    expect(mergeFountain(base, fountain(t3, t1, t2), fountain(t1, t2.replace("vent", "calme"), t3))).toBe(fountain(t3, t1, t2.replace("vent", "calme")));
  });

  it("ordre changé des deux côtés autrement : null", () => {
    expect(mergeFountain(fountain(t1, t2, t3), fountain(t3, t1, t2), fountain(t2, t1, t3))).toBeNull();
  });

  it("seuls cosmos.json et scenario.fountain se fusionnent", () => {
    expect(mergeProjectFile("cartes/a.md", "a", "b", "c")).toBeNull();
    expect(mergeProjectFile("scenario.fountain", null, t1, t1)).toBeNull();
    expect(mergeProjectFile("cosmos.json", "{}", '{"a":"x"}', '{"b":"y"}')).toBe(j({ a: "x", b: "y" }));
  });
});
