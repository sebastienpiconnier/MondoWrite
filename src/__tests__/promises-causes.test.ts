// #176, parties 2 et 3 : promesses ouvertes (fiche de la scène) et « entraîne » (bloc causes).

import { describe, expect, it } from "vitest";
import type { Edge } from "@xyflow/react";
import { PROMISES, openPromises, readPromises, withPromise, withoutPromise } from "../promises";
import { readFiche } from "../character";
import { causeOf, causeProblems, causesToMeta, effectOf, readCauses, setupOf } from "../setups";

describe("promesses ouvertes", () => {
  it("une par ligne, nettoyées, sans doublon", () => {
    expect(readPromises(" le fusil \n\nla  lettre\nle fusil")).toEqual(["le fusil", "la lettre"]);
    expect(readPromises(undefined)).toEqual([]);
  });

  it("ajouter, retirer, et la même fiche quand rien ne change", () => {
    const a = withPromise({ statut: "brouillon" }, "le fusil");
    expect(a).toEqual({ statut: "brouillon", [PROMISES]: "le fusil" });
    expect(withPromise(a, "le fusil")).toBe(a);
    expect(withPromise(a, "  ")).toBe(a);
    const b = withPromise(a, "la lettre");
    expect(readPromises(b?.[PROMISES])).toEqual(["le fusil", "la lettre"]);
    expect(withoutPromise(b, 0)?.[PROMISES]).toBe("la lettre");
    expect(withoutPromise(withoutPromise(b, 0), 0)).toEqual({ statut: "brouillon" });
    expect(withoutPromise(withPromise(undefined, "x"), 0)).toBeUndefined();
    expect(withoutPromise(b, 5)).toBe(b);
  });

  it("relues dans la fiche d'une scène seulement", () => {
    expect(readFiche({ promesses: "le fusil\nla lettre" }, "scene")?.[PROMISES]).toBe("le fusil\nla lettre");
    expect(readFiche({ promesses: "le fusil" }, "personnage")?.[PROMISES]).toBeUndefined();
  });

  it("toutes les promesses ouvertes du projet", () => {
    const cards = [
      { id: "s1", type: "scene", fiche: { promesses: "a\nb" } },
      { id: "p1", type: "personnage", fiche: { promesses: "c" } },
    ];
    expect(openPromises(cards)).toEqual([
      { scene: "s1", index: 0, text: "a" },
      { scene: "s1", index: 1, text: "b" },
    ]);
  });
});

describe("« entraîne »", () => {
  const edges = [
    { id: "w1", source: "a", target: "b", data: { cause: "b" } },
    { id: "w2", source: "a", target: "c", data: { cause: "a", setup: "a" } },
    { id: "w3", source: "c", target: "d", data: { cause: "zz" } },
  ];

  it("cause et effet, quel que soit le sens du fil ; une préparation l'emporte", () => {
    expect([causeOf(edges[0]), effectOf(edges[0])]).toEqual(["b", "a"]);
    expect(causeOf(edges[1])).toBeNull();
    expect(setupOf(edges[1])).toBe("a");
    expect(causeOf(edges[2])).toBeNull();
    expect(causesToMeta(edges)).toEqual({ w1: "b" });
    expect(causesToMeta([edges[1]])).toBeUndefined();
  });

  it("relu pour un fil qui existe et un bout valide", () => {
    const links = [{ id: "w1", source: "a", target: "b" }];
    expect([...readCauses({ w1: "a", w9: "a" }, links)]).toEqual([["w1", "a"]]);
    expect(readCauses({ w1: "z" }, links).size).toBe(0);
  });

  it("une scène entraînée qui arrive avant sa cause est signalée ; hors du récit, jamais", () => {
    expect(causeProblems(edges, ["a", "b", "c"])).toEqual([{ linkId: "w1", cause: "b", effect: "a", causeRank: 2, effectRank: 1 }]);
    expect(causeProblems(edges, ["b", "a"])).toEqual([]);
    expect(causeProblems(edges, ["a"])).toEqual([]);
  });
});

describe("flèche « entraîne » sur le canevas", () => {
  it("va de la cause vers la scène entraînée, avec « entraîne » sans étiquette", async () => {
    const { withSceneArrows } = await import("../sceneArrows");
    const edges: Edge[] = [{ id: "w1", source: "s1", target: "s2", data: { cause: "s2" } }];
    const [e] = withSceneArrows(edges, new Set(["s1", "s2"]), "prépare", undefined, "entraîne");
    expect(e.className).toContain("is-cause");
    expect(e.label).toBe("entraîne");
    expect(e.markerStart).toBeTruthy();
    expect(e.markerEnd).toBeUndefined();
  });
});
