import { describe, expect, it } from "vitest";
import { BOOK_STYLES, BOOK_STYLE_SPECS, bookStyleToMeta, cleanBookStyle, numberText, roman, type BookStyle } from "../export/bookStyles";
import { DEFAULT_PRINT, INCH, layoutPaperback, type BookDoc, type BookStrings, type Metrics, type PrintOptions } from "../export/paperback";
import { epubBreak, epubCss, epubHead } from "../export/epubStyles";
import { toEpub } from "../export/text";
import type { Block, ExportDoc } from "../export/doc";
import { fr } from "../i18n/fr";

const metrics: Metrics = { width: (s, _f, size) => [...s].length * size * 0.5, capHeight: 0.65, displayCapHeight: 0.7, bearing: () => 0.04 };
const strings = Object.fromEntries(["copyright", "rights", "reproduction", "fiction", "isbn", "contents", "thanksTitle", "thanksText", "stayInTouch", "website", "newsletter", "alsoBy"].map((k) => [k, k])) as unknown as BookStrings;
const lorem = "Le vent soufflait sur la lande et la gardienne du phare montait les marches une à une sans se presser.";
const para = (n = 1, text = lorem): Block => ({ kind: "paragraph", runs: [{ text: Array(n).fill(text).join(" ") }] });
const cut: Block = { kind: "paragraph", runs: [{ text: "* * *" }] };
const book = (blocks: Block[], over: Partial<{ title: string; label: string; number: number; section: number }> = {}): BookDoc => ({
  title: "Kerlaouen", author: "Inès Morvan", lang: "fr", year: 2026,
  sections: [{ kind: "chapter", label: "Chapitre 14", title: "Le phare", toc: "x", number: 14, blocks, ...over }],
});
const lay = (b: BookDoc, style: BookStyle, o: Partial<PrintOptions> = {}) => layoutPaperback(b, { ...DEFAULT_PRINT, dropCap: BOOK_STYLE_SPECS[style].dropCap, ...o }, strings, metrics, undefined, style);
const story = (b: BookDoc, style: BookStyle, o?: Partial<PrintOptions>) => lay(b, style, o).pages.filter((p) => p.role === "story");

describe("styles du livre (#258)", () => {
  it("se relit sans surprise, et rien ne s'écrit pour Classique", () => {
    expect(cleanBookStyle("literary")).toBe("literary");
    for (const raw of [undefined, null, "Littéraire", 3]) expect(cleanBookStyle(raw)).toBe("classic");
    expect(bookStyleToMeta("classic")).toBeUndefined();
    expect(bookStyleToMeta("imaginary")).toBe("imaginary");
  });

  it("chiffres romains, au-delà de cinquante chapitres aussi", () => {
    expect([1, 4, 9, 14, 40, 49, 58, 90, 104].map(roman)).toEqual(["I", "IV", "IX", "XIV", "XL", "XLIX", "LVIII", "XC", "CIV"]);
    expect(numberText("labelRoman", "Chapitre 14", 14)).toBe("Chapitre XIV");
    expect(numberText("roman", "", undefined)).toBe("");
  });

  it("chaque style écrit le numéro à sa façon, titre centré", () => {
    const head = (style: BookStyle, over = {}) => story(book([para(3)], over), style)[0].texts.slice(0, 2).map((t) => t.text);
    expect(head("classic")).toEqual(["CHAPITRE 14", "Le phare"]);
    expect(head("literary")).toEqual(["XIV", "Le phare"]);
    expect(head("contemporary")).toEqual(["14", "Le phare"]);
    expect(head("imaginary")).toEqual(["CHAPITRE XIV", "Le phare"]);
    expect(head("contemporary", { title: "" })[0]).toBe("14");
    expect(head("literary", { label: "", number: undefined })[0]).toBe("Le phare");
    for (const style of BOOK_STYLES) {
      const layout = lay(book([para(3)]), style);
      const page = layout.pages.find((p) => p.role === "story")!;
      const middle = (layout.width + (layout.gutter - 0.6) * INCH) / 2;
      for (const t of page.texts.slice(0, 2)) expect(t.x + ([...t.text].length * t.size * 0.5 + (t.spacing ?? 0) * ([...t.text].length - 1)) / 2).toBeCloseTo(middle, 3);
      expect(page.texts[1].font).toBe(BOOK_STYLE_SPECS[style].display ? "display" : "regular");
    }
  });

  it("lettrine : calée sur les capitales de la première ligne et sur la deuxième, au ras de la marge", () => {
    for (const letter of ["A", "J", "L", "O", "É"]) {
      const page = story(book([para(3, letter + lorem.slice(1))]), "imaginary")[0];
      const cap = page.texts.find((t) => t.text === letter && t.size > 20)!;
      const lines = [...new Set(page.texts.filter((t) => t.size === 10.5).map((t) => t.y))].sort((a, b) => a - b);
      expect(cap.font).toBe("display");
      expect(cap.y).toBeCloseTo(lines[1], 6);
      expect(cap.y - cap.size * 0.7).toBeCloseTo(lines[0] - 10.5 * 0.65, 6);
      const third = page.texts.filter((t) => t.y === lines[2]);
      expect(cap.x + cap.size * 0.04).toBeCloseTo(Math.min(...third.map((t) => t.x)), 6);
    }
    // Un dialogue n'a pas de lettrine, un style sans lettrine non plus ; la case de l'auteur décide.
    const big = (b: BookDoc, s: BookStyle, o?: Partial<PrintOptions>) => story(b, s, o)[0].texts.some((t) => [...t.text].length === 1 && t.size > 30);
    expect(big(book([para(3, "« Tu l’as vue partir ? » demanda Marek sans lever les yeux de ses filets.")]), "imaginary")).toBe(false);
    expect(big(book([para(3)]), "literary")).toBe(false);
    expect(big(book([para(3)]), "literary", { dropCap: true })).toBe(true);
  });

  it("séparateurs : filet, losange, ligne blanche sans signe au milieu d'une page", () => {
    const shapes = (style: BookStyle) => story(book([para(2), cut, para(2)]), style)[0].shapes?.map((s) => s.kind) ?? [];
    expect(shapes("classic")).toEqual([]);
    expect(shapes("contemporary")).toEqual(["rule"]);
    expect(shapes("imaginary")).toEqual(["rule", "diamond", "rule", "rule", "diamond", "rule"]);
    expect(shapes("literary")).toEqual([]);
    expect(story(book([para(2), cut, para(2)]), "literary")[0].texts.some((t) => t.text === "*")).toBe(false);
  });

  it("ligne blanche au changement de page : un astérisque en haut de la page suivante, quelle que soit la place", () => {
    let turned = 0;
    for (let n = 1; n < 45; n++) {
      const pages = story(book([...Array.from({ length: n }, () => para(1, "Court.")), cut, para(3)]), "literary");
      const stars = pages.flatMap((p, i) => p.texts.filter((t) => t.text === "*").map((t) => ({ i, first: t.y === Math.min(...p.texts.filter((x) => !x.muted).map((x) => x.y)) })));
      const at = pages.findIndex((p) => p.texts.some((t) => t.text === "Le"));
      const alone = !pages[at].texts.some((t) => t.text === "Court.");
      // Le texte d'après commence une page : le signe est là, en premier. Sinon, la ligne blanche suffit.
      expect(stars).toEqual(alone ? [{ i: at, first: true }] : []);
      if (alone) turned++;
    }
    expect(turned).toBeGreaterThan(1);
  });

  it("un livre-jeu garde la mise en page classique", () => {
    const b = book([para(3), cut, para(2)], { section: 1 });
    expect(lay(b, "imaginary", { dropCap: true })).toEqual(lay(b, "classic"));
  });
});

describe("style du livre dans l'EPUB (#259)", () => {
  const unzip = (data: Uint8Array) => new TextDecoder().decode(data);
  const doc: ExportDoc = { title: "Kerlaouen", author: "Inès", lang: "fr", chapters: [{ title: "Dédicace", front: true, blocks: [para()] }, { title: "Chapitre 1 · Un & deux", head: { label: "Chapitre 1", title: "Un & deux", number: 1 }, blocks: [para(), para(), cut, para()] }] };
  const meta = { id: "urn:uuid:x", modified: "2026-10-08T12:00:00Z", contents: "Sommaire", strings: fr.exports.epubBook };
  const epub = (style?: BookStyle, dropCap = true) => unzip(toEpub(doc, { ...meta, ...(style ? { look: { style, dropCap, ...(BOOK_STYLE_SPECS[style].display ? { font: new Uint8Array([1, 2]) } : {}) } } : {}) }));

  it("sans style (livre-jeu), le fichier d'avant", () => {
    expect(epub()).toContain("<h1>Chapitre 1 · Un &amp; deux</h1>");
    expect(epub()).toContain("body { font-family: serif;");
    expect(epub()).not.toContain("separator");
  });

  it("en-tête, séparateur, alinéas et lettrine", () => {
    const out = epub("imaginary");
    expect(out).toContain('<h1><span class="number">Chapitre I</span> <span class="title">Un &amp; deux</span></h1>');
    expect(out).toContain('<div class="scene" role="separator"><svg');
    expect(out.match(/<p class="first drop">/g)).toHaveLength(1);
    expect(out.match(/<p class="first">/g)).toHaveLength(2);
    expect(out).toContain('<item id="font" href="fonts/titres-cinzel.ttf" media-type="font/ttf"/>');
    expect(out).toContain('href="ch2.xhtml" media-type="application/xhtml+xml" properties="svg"/>');
    expect(epub("imaginary", false)).not.toContain('class="first drop"');
    expect(epub("literary")).not.toContain('id="font"');
    expect(epubBreak("contemporary")).toBe('<hr class="scene"/>');
    expect(epubBreak("literary")).toContain(">*</span>");
    expect(epubHead("contemporary", { title: "Chapitre 2", head: { label: "Chapitre 2", title: "", number: 2 }, blocks: [] })).toBe('<h1 class="alone"><span class="number">2</span></h1>');
  });

  it("n'impose rien au texte : ni police, ni taille, ni interligne, ni couleur", () => {
    for (const style of BOOK_STYLES) {
      const css = epubCss(style);
      expect(css).not.toMatch(/(^|[ ;{])(color|background)/m);
      for (const rule of css.split("\n").filter((l) => /^(body|p)[ .]/.test(l) && !l.includes("first-letter"))) expect(rule).not.toMatch(/font|line-height/);
    }
  });
});
