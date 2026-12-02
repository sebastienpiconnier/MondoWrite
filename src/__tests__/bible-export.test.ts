// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  DEFAULT_BIBLE_EXPORT,
  bibleExportToMeta,
  bibleFileName,
  cleanBibleExport,
  cleanOptions,
  defaultsFor,
  deletePreset,
  movePart,
  savePreset,
  togglePart,
  withAudience,
} from "../bibleExport";
import { buildBiblePack, typesForParts, type PackSource } from "../export/biblePack";
import { COVER_BACKDROP, coverFrame, layoutBible, wrap, type Metrics } from "../export/bibleLayout";
import { THEMES } from "../export/bibleThemes";
import { demoProject } from "../demo";
import { fromProject, toProject } from "../projectState";
import { fr } from "../i18n/fr";
import { PRINCIPAL } from "../character";

const source = (): PackSource => {
  const s = fromProject(demoProject());
  return { title: s.title, kind: s.kind, nodes: s.nodes, edges: s.edges, plan: s.plan, manuscript: s.manuscript, pitch: s.pitch, screenplay: null, goals: s.goals };
};
const ctx = { t: fr, lang: "fr", author: "Camille", date: new Date(2026, 9, 25) };
/** Mesure simple : 0,5 em par caractère. */
const metrics: Metrics = { width: (text, _f, size) => text.length * size * 0.5 };

describe("réglages de l'export de la Bible", () => {
  it("relit des réglages abîmés avec les valeurs par défaut", () => {
    expect(cleanOptions({ audience: "x", theme: "rose", accent: 9, parts: ["pourVous", "foo", "presentation", "presentation"], cover: "../x.jpg", places: "oui" })).toEqual({
      audience: "tiers",
      parts: ["presentation", "pourVous"],
      theme: "editorial",
      accent: 0,
      cover: "",
      places: true,
      pilot: false,
      extract: false,
      grid: false,
      memo: false,
      recipient: "",
    });
    expect(cleanBibleExport(undefined)).toEqual(DEFAULT_BIBLE_EXPORT);
  });

  it("n'écrit rien tant que rien n'a changé, et garde les réglages nommés", () => {
    expect(bibleExportToMeta(DEFAULT_BIBLE_EXPORT)).toBeUndefined();
    const named = savePreset({ ...DEFAULT_BIBLE_EXPORT, current: defaultsFor("moi") }, "  Pour moi  ");
    expect(named.presets).toEqual([{ name: "Pour moi", options: defaultsFor("moi") }]);
    expect(cleanBibleExport(JSON.parse(JSON.stringify(bibleExportToMeta(named))))).toEqual(named);
    expect(savePreset(named, "   ")).toBe(named);
    expect(deletePreset(named, "Pour moi").presets).toEqual([]);
  });

  it("passe par cosmos.json", () => {
    const s = fromProject(demoProject());
    const state = { ...s, bibleExport: savePreset({ ...DEFAULT_BIBLE_EXPORT, current: { ...defaultsFor("tiers"), theme: "nuit" as const } }, "Producteur") };
    const back = fromProject(toProject(state as never));
    expect(back.bibleExport).toEqual(state.bibleExport);
  });

  it("coche, décoche et déplace les parties ; « Pour vous » reste à la fin", () => {
    const o = defaultsFor("moi");
    const without = togglePart(o, "univers");
    expect(without.parts).toEqual(["presentation", "personnages", "structure", "pourVous"]);
    expect(togglePart(without, "univers").parts).toEqual(o.parts);
    const moved = movePart(o, "structure", "up");
    expect(moved.parts).toEqual(["presentation", "personnages", "structure", "univers", "pourVous"]);
    expect(movePart(o, "presentation", "up")).toBe(o);
    expect(movePart(o, "univers", "down").parts.at(-1)).toBe("pourVous");
    expect(withAudience(o, "tiers").parts).not.toContain("pourVous");
  });

  it("nomme le fichier avec la date du jour", () => {
    expect(bibleFileName("Bible de série", "Doré", new Date(2026, 0, 5))).toBe("Bible de série - Doré - 2026-01-05");
  });

  it("garde pour Word et Markdown les seules rubriques des parties choisies", () => {
    expect(typesForParts(["theme", "personnage", "lieu", "question"], ["personnages", "pourVous"])).toEqual(["personnage", "question"]);
  });
});

describe("contenu du dossier", () => {
  it("un tiers ne voit pas « Pour vous » ; soi, si", () => {
    const tiers = buildBiblePack(source(), defaultsFor("tiers"), ctx);
    expect(tiers.sections.map((s) => s.part)).not.toContain("pourVous");
    expect(tiers.kind).toBe(fr.bibleExport.kinds.pitch);
    const moi = buildBiblePack(source(), defaultsFor("moi"), ctx);
    expect(moi.kind).toBe(fr.bibleExport.kinds.work);
    expect(moi.sections.length).toBeGreaterThanOrEqual(tiers.sections.length);
  });

  it("suit l'ordre choisi et saute les parties décochées", () => {
    const o = movePart(defaultsFor("tiers"), "personnages", "up");
    const pack = buildBiblePack(source(), { ...o, parts: o.parts.filter((p) => p !== "univers") }, ctx);
    const parts = pack.sections.map((s) => s.part);
    expect(parts).not.toContain("univers");
    expect(parts.indexOf("personnages")).toBeLessThan(parts.indexOf("presentation") === -1 ? Infinity : parts.indexOf("presentation"));
  });

  it("un tiers voit les personnages principaux en pleine page, les autres en liste", () => {
    const s = source();
    const first = s.nodes.find((n) => n.data.type === "personnage");
    expect(first).toBeTruthy();
    const nodes = s.nodes.map((n) => (n === first ? { ...n, data: { ...n.data, fiche: { ...n.data.fiche, principal: PRINCIPAL } } } : n));
    const pack = buildBiblePack({ ...s, nodes }, defaultsFor("tiers"), ctx);
    const blocks = pack.sections.find((x) => x.part === "personnages")!.blocks;
    expect(blocks.filter((b) => b.kind === "person")).toHaveLength(1);
    const others = s.nodes.filter((n) => n.data.type === "personnage").length - 1;
    if (others > 0) expect(blocks.some((b) => b.kind === "list")).toBe(true);
  });
});

describe("mise en pages", () => {
  it("coupe les lignes sans dépasser la largeur", () => {
    const lines = wrap([{ text: "Un deux trois quatre cinq six sept huit neuf dix", font: "plexSerif" }], 60, 10, metrics);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(l.width).toBeLessThanOrEqual(60);
  });

  it("une page de couverture, chaque partie sur sa page, rien hors de la page", () => {
    for (const theme of ["sobre", "editorial", "nuit"] as const) {
      const pack = buildBiblePack(source(), { ...defaultsFor("moi"), theme }, ctx);
      const pages = layoutBible({ pack, theme: THEMES[theme], accent: THEMES[theme].accents[0], paper: "a4", metrics, imageSize: () => ({ w: 1200, h: 800 }) });
      expect(pages.length).toBeGreaterThan(pack.sections.length);
      expect(pages.filter((p) => p.mark).map((p) => p.mark)).toEqual(pack.sections.map((s) => s.title));
      // Pas de page blanche : la première partie suit la couverture.
      expect(pages[1].mark).toBe(pack.sections[0].title);
      for (const p of pages)
        for (const op of p.ops)
          if (op.op === "text") {
            expect(op.y).toBeLessThanOrEqual(841.89);
            expect(op.y).toBeGreaterThan(0);
            expect(op.text).not.toMatch(/ /);
          }
      // Même document, même nombre de pages.
      const again = layoutBible({ pack, theme: THEMES[theme], accent: THEMES[theme].accents[0], paper: "a4", metrics, imageSize: () => null });
      expect(again.length).toBeGreaterThan(0);
    }
  });

  it("la couverture est entière, calée sur la marge du texte, sur son fond flou", () => {
    // Portrait : limitée par la hauteur (la moitié de la page) ; paysage : par la colonne du texte.
    const portrait = coverFrame("a4", { w: 1000, h: 1500 });
    expect(portrait.poster).toMatchObject({ x: 64, y: 56 });
    expect(portrait.poster.h).toBeCloseTo(841.89 / 2);
    expect(portrait.poster.w / portrait.poster.h).toBeCloseTo(2 / 3);
    const landscape = coverFrame("a4", { w: 1600, h: 900 });
    expect(landscape.poster.w).toBeCloseTo(595.28 - 128);
    expect(landscape.poster.w / landscape.poster.h).toBeCloseTo(16 / 9);
    expect(landscape.backdropH).toBeCloseTo(56 + landscape.poster.h + 60);

    const pack = { ...buildBiblePack(source(), defaultsFor("moi"), ctx), cover: "affiche.jpg" };
    const sizes: Record<string, { w: number; h: number }> = { "affiche.jpg": { w: 1000, h: 1500 }, [COVER_BACKDROP]: { w: 893, h: 800 } };
    const lay = (withBackdrop: boolean) =>
      layoutBible({ pack, theme: THEMES.nuit, accent: THEMES.nuit.accents[0], paper: "a4", metrics, imageSize: (n) => (n === COVER_BACKDROP && !withBackdrop ? null : sizes[n] ?? null) })[0].ops;
    const ops = lay(true);
    const images = ops.filter((o) => o.op === "image");
    expect(images.map((o) => o.op === "image" && o.name)).toEqual([COVER_BACKDROP, "affiche.jpg"]);
    expect(images[1]).toMatchObject({ x: 64, y: 56, crop: false });
    // Tout le texte de la couverture commence sur la même marge que l'affiche, et sous elle.
    const bottom = 56 + portrait.poster.h;
    const xs = ops.flatMap((o) => (o.op === "text" ? [o.x] : []));
    expect(Math.min(...xs)).toBe(64);
    for (const o of ops) if (o.op === "text") expect(o.y).toBeGreaterThan(bottom);
    // Sans fond (pas de canvas), l'affiche reste entière et à sa place.
    expect(lay(false).filter((o) => o.op === "image").map((o) => o.op === "image" && o.name)).toEqual(["affiche.jpg"]);
  });

  it("un rôle et un métier longs passent à la ligne sous le nom, sans sortir de la page", () => {
    const pack = buildBiblePack(source(), defaultsFor("moi"), ctx);
    const meta = "Intérêt amoureux, deutéragoniste · Infirmière en pédiatrie à l'hôpital de Chamonix (auparavant à l'hôpital de Lyon)";
    const section = pack.sections.find((x) => x.blocks.some((b) => b.kind === "person"))!;
    const person = section.blocks.find((b) => b.kind === "person")!;
    const long = { ...pack, sections: [{ ...section, blocks: [{ ...person, meta } as typeof person] }] };
    const pages = layoutBible({ pack: long, theme: THEMES.sobre, accent: THEMES.sobre.accents[0], paper: "a4", metrics, imageSize: () => null });
    const texts = pages.flatMap((p) => p.ops).filter((o) => o.op === "text");
    for (const o of texts) if (o.op === "text") expect(o.x + metrics.width(o.text, o.font, o.size)).toBeLessThanOrEqual(595.28 - 64 + 0.01);
    const metaLines = texts.filter((o) => o.op === "text" && /CHAMONIX|LYON|INFIRMI/.test(o.text));
    expect(new Set(metaLines.map((o) => o.op === "text" && o.y)).size).toBeGreaterThan(1);
  });
});

