import { describe, expect, it } from "vitest";
import { passageAt, sceneChecks, smallImages } from "../export/preflight";
import { nthMatch } from "../search";
import type { CardData } from "../types";
import type { SceneComment } from "../comments";

const card = (id: string, over: Partial<CardData> = {}): CardData => ({ id, type: "scene", title: id, html: "", ...over });
const note = (over: Partial<SceneComment>): SceneComment => ({ id: "abcdef", date: "2026-12-27T08:00:00Z", text: "", quote: "", ...over });

describe("bilan avant export (#260)", () => {
  it("projet propre : rien à signaler, une page du livre vide non plus", () => {
    const cards = [card("a"), card("dedicace", { page: "dedicace" })];
    expect(sceneChecks(cards, ["dedicace", "a"], { a: "<p>Il pleut.</p>" }, {}, true)).toEqual([]);
  });

  it("chaque cas, groupé par nature, dans l'ordre du livre", () => {
    const cards = [card("a", { ia: ["title"] }), card("b"), card("c"), card("hors")];
    const manuscript = {
      a: '<p>Un <mark>mot</mark>.</p><p><span data-ia="ia01">Proposé</span></p>',
      b: '<p><mark>début</mark></p><img data-media="x.png" alt="">',
      hors: "<p><mark>ailleurs</mark></p>",
    };
    const comments = { a: [note({ text: "Trop long ?" }), note({ id: "bbbbbb", text: "Vu", resolved: true }), note({ id: "cccccc" })], b: [note({ id: "dddddd", suggestion: "mieux" }), note({ id: "eeeeee", suggestion: "", quote: "à couper" })] };
    const all = sceneChecks(cards, ["b", "a", "c"], manuscript, comments, true);
    expect(all.map((x) => [x.kind, x.cardId, x.text])).toEqual([
      ["empty", "c", ""], ["revisit", "b", "début"], ["revisit", "a", "mot"],
      ["comment", "b", "mieux"], ["comment", "b", "à couper"], ["comment", "a", "Trop long ?"],
      ["ia", "a", "Proposé"], ["noAlt", "b", ""],
    ]);
    expect(sceneChecks(cards, ["b", "a", "c"], manuscript, comments, false).some((x) => x.kind === "noAlt")).toBe(false);
  });

  it("mène au bon passage quand le même texte est écrit plus haut", () => {
    const html = "<p>Il court. Il tombe.</p><p>Puis il rit, et <mark>il <em>court</em></mark> encore.</p>";
    const [found] = sceneChecks([card("a")], ["a"], { a: html }, {}, false);
    expect(found).toMatchObject({ needle: "il court", nth: 1 });
    const texts = ["Il court. Il tombe.", "Puis il rit, et il court encore."];
    expect(nthMatch(texts, found.needle!, found.nth!)).toMatchObject({ index: 1, at: 16 });
  });

  it("un passage sans texte ne se cherche pas", () => {
    expect(passageAt("<p>a b</p>", 4, 5)).toBeNull();
  });

  it("images sous 300 points par pouce, sauf celles déjà réduites à la lecture", () => {
    const img = (width: number, height: number) => ({ data: new Uint8Array(), width, height });
    const place = (name: string, width: number) => ({ name, x: 0, y: 0, width, height: 10 });
    const pages = [{ images: [place("petite.png", 288), place("nette.png", 288)] }, { images: [place("grande.png", 648)] }, {}];
    const images = { "petite.png": img(800, 600), "nette.png": img(1200, 900), "grande.png": img(2000, 2400) };
    expect(smallImages(pages, images, 2400, ["a", "b"], { b: '<img data-media="petite.png">' })).toEqual([{ name: "petite.png", dpi: 200, cardId: "b" }]);
  });
});
