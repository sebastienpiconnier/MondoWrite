// Style des images générées (#207 à #210) : réglage du projet, consigne, demandes de l'assistant.

import { describe, expect, it } from "vitest";
import { CUSTOM_STYLE_MAX, DEFAULT_IMAGE_STYLE, IMAGE_STYLES, STYLE_CHOICES, cleanImageStyle, imageStyleToMeta, sameImageStyle } from "../imageStyle";
import { imagePrompt, properNames, styleOptions } from "../ai/imageGen";
import { readImageSpec, type ImageContext } from "../assistantImages";
import { imageStyleText } from "../mcpSnapshot";
import { KNOWN_META, fromProject, toProject } from "../projectState";
import { getT } from "../i18n";
import type { CardData, Project } from "../types";

const names = properNames([{ type: "personnage", title: "Inès Morvan", fiche: {} } as CardData]);

describe("réglage du projet (imageStyle de cosmos.json)", () => {
  it("absent ou illisible : « auto », rien n'est écrit tant qu'on n'a rien changé", () => {
    expect(cleanImageStyle(undefined)).toEqual(DEFAULT_IMAGE_STYLE);
    expect(cleanImageStyle({ style: "cubisme", custom: 3 })).toEqual(DEFAULT_IMAGE_STYLE);
    expect(imageStyleToMeta(DEFAULT_IMAGE_STYLE)).toBeUndefined();
    expect(imageStyleToMeta({ style: "watercolor", custom: "" })).toEqual({ style: "watercolor", custom: "" });
  });

  it("la consigne personnalisée est gardée même avec un autre choix, nettoyée et bornée", () => {
    expect(imageStyleToMeta({ style: "photo", custom: "  encre\n et   lavis " })).toEqual({ style: "photo", custom: "encre et lavis" });
    expect(cleanImageStyle({ style: "custom", custom: "x".repeat(400) }).custom).toHaveLength(CUSTOM_STYLE_MAX);
    expect(sameImageStyle({ style: "custom", custom: "sépia " }, { style: "custom", custom: "sépia" })).toBe(true);
    expect(sameImageStyle({ style: "photo", custom: "a" }, { style: "photo", custom: "b" })).toBe(true);
    expect(sameImageStyle({ style: "photo", custom: "" }, { style: "noir", custom: "" })).toBe(false);
  });

  it("aller-retour par cosmos.json", () => {
    const base: Project = { meta: { version: 1, title: "T", layout: [], links: [] }, cards: [], screenplay: null };
    const read = fromProject({ ...base, meta: { ...base.meta, imageStyle: { style: "custom", custom: "gravure colorée" } } });
    expect(read.imageStyle).toEqual({ style: "custom", custom: "gravure colorée" });
    const slice = { ...read, screenplay: null, awaitingLayout: [] };
    expect(toProject(slice).meta.imageStyle).toEqual({ style: "custom", custom: "gravure colorée" });
    expect("imageStyle" in toProject({ ...slice, imageStyle: DEFAULT_IMAGE_STYLE }).meta).toBe(false);
    expect(KNOWN_META.has("imageStyle")).toBe(true);
    expect(fromProject(base).imageStyle).toEqual(DEFAULT_IMAGE_STYLE);
  });

  it("tous les choix ont un libellé dans les deux langues de référence", () => {
    const g = getT().imageGen;
    for (const s of IMAGE_STYLES) expect(g.styles[s]).toBeTruthy();
    expect(STYLE_CHOICES).toEqual(["auto", ...IMAGE_STYLES, "none", "custom"]);
  });
});

describe("consigne : un style pour tous les sujets (#207)", () => {
  it("« auto » suit le genre pour tous les sujets, rien sans genre reconnu", () => {
    expect(styleOptions("auto", "", "fantasy")).toEqual({ style: "painting" });
    expect(styleOptions("auto", "", null)).toEqual({});
    expect(styleOptions("none", "encre", "fantasy")).toEqual({});
    expect(styleOptions("noir", "", "romcom")).toEqual({ style: "noir" });
    for (const subject of ["portrait", "place", "object", "mood", "scene", "cover"] as const) {
      expect(imagePrompt(subject, "Une lande", names, styleOptions("auto", "", "fantasy"))).toContain("Style: rich digital painting");
    }
  });

  it("un portrait sans style garde le rendu d'avant, un portrait stylé le perd", () => {
    expect(imagePrompt("portrait", "34 ans", names)).toContain("Style: realistic illustration.");
    const styled = imagePrompt("portrait", "34 ans", names, { style: "watercolor" });
    expect(styled).toContain("Style: soft watercolour painting");
    expect(styled).not.toContain("realistic illustration");
    expect(imagePrompt("place", "Une lande", names)).not.toContain("Style:");
  });

  it("le style personnalisé (#209) : noms retirés, borné, règles toujours après", () => {
    const prompt = imagePrompt("scene", "Le soir", names, styleOptions("custom", "encre et lavis comme Inès les aime", null));
    expect(prompt).toContain("Style: encre et lavis comme les aime");
    expect(prompt).not.toContain("Inès");
    expect(prompt.indexOf("Style:")).toBeLessThan(prompt.indexOf("Rules:"));
    expect(styleOptions("custom", "   ", null)).toEqual({});
    const long = imagePrompt("mood", "x", names, { customStyle: "mot ".repeat(200) });
    expect(long.split("\n").find((l) => l.startsWith("Style:"))!.length).toBeLessThanOrEqual(CUSTOM_STYLE_MAX + 8);
  });
});

describe("assistant (#210)", () => {
  const ctx: ImageContext = { kind: "roman", findCard: () => null, findScene: () => null, hasCover: false };
  it("sans style : celui du projet ; un style connu passe ; « custom » et l'inconnu sont refusés", () => {
    const plain = readImageSpec({ prompt: "Une lande", target: "cover" }, ctx);
    expect("error" in plain || plain.style).toBeFalsy();
    expect(readImageSpec({ prompt: "Une lande", target: "cover", style: "project" }, ctx)).not.toHaveProperty("style");
    expect(readImageSpec({ prompt: "Une lande", target: "cover", style: "noir" }, ctx)).toMatchObject({ style: "noir" });
    expect(readImageSpec({ prompt: "Une lande", target: "cover", style: "none" }, ctx)).toMatchObject({ style: "none" });
    expect(readImageSpec({ prompt: "Une lande", target: "cover", style: "custom" }, ctx)).toHaveProperty("error");
    expect(readImageSpec({ prompt: "Une lande", target: "cover", style: "cubisme" }, ctx)).toHaveProperty("error");
  });

  it("project_overview dit le style du projet, avec la clé à passer", () => {
    const t = getT();
    expect(imageStyleText({ style: "watercolor", custom: "" }, {}, t)).toBe(`watercolor (${t.imageGen.styles.watercolor})`);
    expect(imageStyleText({ style: "auto", custom: "" }, { genre: "Fantasy" }, t)).toBe(`auto → painting (${t.imageGen.styles.painting})`);
    expect(imageStyleText({ style: "auto", custom: "" }, {}, t)).toContain("auto (");
    expect(imageStyleText({ style: "custom", custom: "encre et lavis" }, {}, t)).toBe("custom, « encre et lavis »");
    expect(imageStyleText({ style: "custom", custom: "" }, {}, t)).toBe("none");
  });
});
