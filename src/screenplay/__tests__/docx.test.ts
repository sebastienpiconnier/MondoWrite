// @vitest-environment happy-dom
// Export Word du scénario (#249) : styles par élément, enchaînements, commentaires, deux présentations.

import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { LAYOUTS } from "../layout";
import { parse } from "../parse";
import { exportScreenplay } from "../export";
import { REVIEW_RIGHT_MARGIN, STYLES, authorNotes, buildDocx, fountainRuns } from "../export/docx";
import courtFr from "./fixtures/court-fr.fountain?raw";

const letter = LAYOUTS.letter;
const now = "2026-12-18T12:00:00Z";
const open = (bytes: Uint8Array) => {
  const files = unzipSync(bytes);
  return (path: string) => (files[path] ? strFromU8(files[path]) : null);
};
const paragraphs = (xml: string) => [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map((m) => m[1]);
const styleOf = (p: string) => /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1];
const textOf = (p: string) => [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");

const SCRIPT = `Title: Le Phare
Author: Camille

INT. PHARE - NUIT

Inès monte l'escalier. *Lentement.*

INÈS
(à voix basse)
Tu es là ?

YANN ^
Toujours.

[[Vérifier la date du naufrage]]

> FONDU AU NOIR.
`;

describe("emphase Fountain", () => {
  it("gras, italique, souligné, gras italique", () => {
    expect(fountainRuns("a **b** *c* _d_ ***e***")).toEqual([
      { text: "a " },
      { text: "b", bold: true },
      { text: " " },
      { text: "c", italic: true },
      { text: " " },
      { text: "d", underline: true },
      { text: " " },
      { text: "e", bold: true, italic: true },
    ]);
  });
  it("un marqueur isolé ou échappé reste du texte", () => {
    expect(fountainRuns("5 * 3")).toEqual([{ text: "5 * 3" }]);
    expect(fountainRuns("\\*pas\\* d'italique")).toEqual([{ text: "*pas* d'italique" }]);
  });
  it("notes de l'auteur, jamais celles de l'app", () => {
    expect(authorNotes("Texte [[à revoir]] [[cosmos:comment:abc]] [[ia]]")).toEqual(["à revoir"]);
  });
});

describe("export Word du scénario", () => {
  it("un style par élément, dans l'ordre du texte", () => {
    const read = open(buildDocx(parse(courtFr), { layout: letter, locale: "fr", now }));
    const doc = read("word/document.xml")!;
    const styles = paragraphs(doc).map(styleOf).filter(Boolean);
    expect(styles).toContain(STYLES.sceneHeading);
    expect(styles).toContain(STYLES.character);
    expect(styles).toContain(STYLES.dialogue);
    expect(styles).toContain(STYLES.parenthetical);
    expect(styles).toContain(STYLES.transition);
    // Chaque style existe et porte son nom anglais (celui que Word montre).
    const xml = read("word/styles.xml")!;
    for (const [id, name] of [[STYLES.sceneHeading, "Scene Heading"], [STYLES.character, "Character"], [STYLES.dialogue, "Dialogue"], [STYLES.parenthetical, "Parenthetical"], [STYLES.transition, "Transition"], [STYLES.action, "Action"]]) {
      expect(xml).toMatch(new RegExp(`w:styleId="${id}"><w:name w:val="${name}"/>`));
    }
  });

  it("enchaînements : en-tête, personnage et parenthèse solidaires du suivant", () => {
    const xml = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now }))("word/styles.xml")!;
    const style = (id: string) => new RegExp(`w:styleId="${id}">[\\s\\S]*?</w:style>`).exec(xml)![0];
    for (const id of [STYLES.sceneHeading, STYLES.character, STYLES.parenthetical]) expect(style(id)).toContain("<w:keepNext/>");
    expect(style(STYLES.dialogue)).not.toContain("<w:keepNext/>");
    // Retraits du PDF : personnage à 2,2 pouces de la marge, dialogue à 1 pouce, 3,5 pouces de large.
    expect(style(STYLES.character)).toContain('w:left="3168"');
    expect(style(STYLES.dialogue)).toContain('w:left="1440" w:right="2160"');
  });

  it("majuscules, emphase et page de titre", () => {
    const read = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now }));
    const ps = paragraphs(read("word/document.xml")!);
    expect(textOf(ps.find((p) => styleOf(p) === "ScriptTitle")!)).toBe("Le Phare");
    expect(textOf(ps.find((p) => styleOf(p) === STYLES.sceneHeading)!)).toBe("INT. PHARE - NUIT");
    const action = ps.find((p) => styleOf(p) === STYLES.action && textOf(p).startsWith("Inès"))!;
    expect(action).toMatch(/<w:i\/><\/w:rPr><w:t xml:space="preserve">Lentement.<\/w:t>/);
    expect(textOf(ps.find((p) => styleOf(p) === STYLES.transition)!)).toBe("FONDU AU NOIR.");
    // La page de titre a sa section ; le corps est numéroté en haut à droite, sauf sa première page.
    expect(read("word/document.xml")!.match(/<w:sectPr>/g)).toHaveLength(2);
    expect(read("word/document.xml")).toMatch(/<w:titlePg\/><\/w:sectPr><\/w:body>/);
    expect(read("word/header1.xml")).toContain(" PAGE ");
  });

  it("dialogue simultané : deux colonnes côte à côte", () => {
    const doc = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now }))("word/document.xml")!;
    const table = /<w:tbl>[\s\S]*?<\/w:tbl>/.exec(doc)![0];
    expect(table.match(/<w:tc>/g)).toHaveLength(2);
    expect(table).toContain("INÈS");
    expect(table).toContain("YANN");
    expect(table).toContain("Toujours.");
  });

  it("notes et commentaires ouverts deviennent des commentaires Word", () => {
    const sp = parse(SCRIPT);
    const action = sp.elements.find((e) => e.type === "action")!;
    action.comments = ["c1", "c2"];
    const read = open(
      buildDocx(sp, {
        layout: letter,
        locale: "fr",
        now,
        commentAuthor: "Camille Martin",
        comment: (id) => (id === "c1" ? { text: "Trop long ?", date: "2026-12-01T10:00:00.123Z" } : null),
      }),
    );
    const comments = read("word/comments.xml")!;
    expect(comments).toContain("Trop long ?");
    expect(comments).toContain("Vérifier la date du naufrage");
    expect(comments).toContain('w:author="Camille Martin" w:initials="CM"');
    expect(comments).toContain('w:date="2026-12-01T10:00:00Z"');
    expect(read("word/document.xml")!.match(/<w:commentReference /g)).toHaveLength(2);
    expect(read("[Content_Types].xml")).toContain("/word/comments.xml");
  });

  it("sans note ni commentaire : pas de partie comments", () => {
    const read = open(buildDocx(parse(courtFr), { layout: letter, locale: "fr", now }));
    expect(read("word/comments.xml")).toBeNull();
    expect(read("word/_rels/document.xml.rels")).not.toContain("comments");
  });

  it("présentation relecture : interligne 1,5 et marge droite élargie", () => {
    const std = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now }));
    const rev = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now, review: true }));
    expect(std("word/styles.xml")).toContain('w:line="240" w:lineRule="exact"');
    expect(rev("word/styles.xml")).toContain('w:line="360" w:lineRule="exact"');
    expect(std("word/document.xml")).toContain('w:right="1440"');
    expect(rev("word/document.xml")).toContain(`w:right="${REVIEW_RIGHT_MARGIN * 1440}"`);
  });

  it("numéros de scène et en-têtes soulignés, comme le PDF", () => {
    const doc = open(buildDocx(parse(SCRIPT), { layout: letter, locale: "fr", now, numberScenes: true, underlineHeadings: true }))("word/document.xml")!;
    const heading = paragraphs(doc).find((p) => styleOf(p) === STYLES.sceneHeading)!;
    expect(textOf(heading)).toBe("1INT. PHARE - NUIT");
    expect(heading).toContain("<w:tab/>");
    expect(heading).toContain('<w:u w:val="single"/>');
  });

  it("A4 : format de page et police embarquée", () => {
    const read = open(buildDocx(parse(SCRIPT), { layout: LAYOUTS.a4, locale: "fr", now, fonts: { regular: new Uint8Array(64).fill(7), bold: new Uint8Array(64).fill(9) } }));
    expect(read("word/document.xml")).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(read("word/fontTable.xml")).toContain("<w:embedRegular");
    expect(read("word/fontTable.xml")).toContain("<w:embedBold");
    expect(read("word/settings.xml")).toContain("<w:embedTrueTypeFonts/>");
  });

  it("exportScreenplay : extension .docx pour les deux présentations", async () => {
    const options = { title: "Le Phare", paper: "letter" as const, locale: "fr", strings: { more: "(À SUIVRE)", contd: "(SUITE)" } };
    for (const format of ["docx", "docxReview"] as const) {
      const file = await exportScreenplay(parse(SCRIPT), format, options);
      expect(file.name).toBe("Le Phare.docx");
      expect(file.extension).toBe("docx");
      expect(file.mime).toContain("wordprocessingml");
      expect(open(file.data)("word/fonts/font1.odttf")).not.toBeNull();
    }
  });
});
