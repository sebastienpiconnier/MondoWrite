// @vitest-environment happy-dom
// Aller-retour du texte de l'auteur (HTML de l'éditeur -> Markdown du fichier -> HTML) : ce qui est tapé
// ne doit jamais être relu comme de la syntaxe Markdown, ni se déformer d'un enregistrement à l'autre.

import { describe, expect, it } from "vitest";
import { htmlToMarkdown, markdownToHtml } from "../storage/markdown";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const para = (line: string) => `<p>${esc(line)}</p>`;
const textOf = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
const reopened = (html: string) => markdownToHtml(htmlToMarkdown(html));

describe("aller-retour Markdown du texte de l'auteur", () => {
  const LINES = [
    "12.",
    "1.",
    "3)",
    "1) Premier point",
    "1917. La guerre continue.",
    "<TODO> finir la scène",
    "<Nom du lieu>",
    "voir <plus tard>",
    "<!-- à revoir -->",
    "<div>bloc</div> et <b>gras</b>",
    "3 < 5 et 7 > 2",
    "<3",
    "~20 ans, puis ~30 ans~",
    "~~pas barré~~",
    "&amp; tapé tel quel, &nbsp; aussi, et Dupont & fils",
    "https://fr.wikipedia.org/wiki/Guerre_de_Cent_Ans",
    "Voir https://exemple.com/a_b_c?x=1&y=2.",
    "un_nom_de_fichier et __init__",
    "- Bonjour, dit-elle.",
  ];
  for (const line of LINES) {
    it(`garde ${JSON.stringify(line)}`, () => {
      const back = reopened(para(line));
      expect(textOf(back)).toBe(line);
      expect(back).not.toMatch(/<(ol|ul|del|s|h\d|blockquote)\b/);
      // Stable : un second enregistrement écrit le même fichier.
      expect(htmlToMarkdown(back)).toBe(htmlToMarkdown(para(line)));
    });
  }

  it("garde un numéro seul entre deux paragraphes", () => {
    const back = reopened("<p>Avant.</p><p>7.</p><p>Après.</p>");
    expect(back.match(/<p>/g)).toHaveLength(3);
    expect(textOf(back)).toContain("7.");
  });

  it("garde un lien dont le texte est l'adresse", () => {
    const url = "https://fr.wikipedia.org/wiki/Guerre_de_Cent_Ans";
    const html = `<p><a href="${url}">${url}</a></p>`;
    expect(htmlToMarkdown(html)).toBe(`<${url}>`);
    expect(reopened(html)).toContain(`<a href="${url}">${url}</a>`);
  });

  it("garde les vraies mises en forme", () => {
    expect(htmlToMarkdown("<ol><li><p>un</p></li><li><p>deux</p></li></ol>")).toMatch(/^1\.\s+un\s+2\.\s+deux$/);
    expect(htmlToMarkdown("<p><s>barré</s> et <mark>à reprendre</mark></p>")).toBe("~~barré~~ et <mark>à reprendre</mark>");
    expect(htmlToMarkdown('<p><a href="https://exemple.com/a_b">ici</a></p>')).toBe("[ici](https://exemple.com/a_b)");
  });
});

describe("texte barré", () => {
  it("reste barré après enregistrement", () => {
    const back = markdownToHtml(htmlToMarkdown("<p>un <s>mot</s> barré</p>"));
    expect(back).toContain("<del>mot</del>");
  });
});
