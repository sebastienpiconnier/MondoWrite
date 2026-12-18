// @vitest-environment happy-dom
// Import Scrivener, finitions (#28, docs/plan-import-scrivener.md) : les anciennes versions des chapitres rangées
// hors du Manuscrit (« Version 1 », « Archives ») deviennent des versions des scènes, et ce que l'import laisse
// (commentaires hors du manuscrit, instantanés des fiches, modèles) est cité dans le rapport.

import { describe, expect, it } from "vitest";
import { strToU8 } from "fflate";
import { buildScrivener, readScrivenerSource } from "../import/scrivener";
import { chapterNumber, versionKey } from "../import/scrivener/mapping";
import { readVersionFile } from "../versions";

let n = 0;
const newId = () => `id${String(++n).padStart(6, "0")}`;
const rtf = (body: string) => `{\\rtf1\\ansi\\ansicpg1252{\\fonttbl\\f0\\fnil Palatino;}\\pard\\f0\\fs26 ${body}}`;
const U = (k: string) => `${[...k].map((c) => c.charCodeAt(0).toString(16)).join("").padEnd(8, "0").slice(0, 8)}-0000-0000-0000-000000000000`.toUpperCase();
const item = (uuid: string, type: string, title: string, children = "", attrs = "") =>
  `<BinderItem UUID="${U(uuid)}" Type="${type}"${attrs}><Title>${title}</Title>${children ? `<Children>${children}</Children>` : ""}</BinderItem>`;
const scrivx = (binder: string, extra = "") => `<?xml version="1.0" encoding="UTF-8"?><ScrivenerProject Version="2.0"><Binder>${binder}</Binder>${extra}</ScrivenerProject>`;
const files = (entries: Record<string, string>) => new Map(Object.entries(entries).map(([k, v]) => [k, strToU8(v)]));
const data = (uuid: string, file: string) => `Roman.scriv/Files/Data/${U(uuid)}/${file}`;

describe("titres", () => {
  it("retrouve le chapitre d'une ancienne version par son titre, sans numéro ni mention de version", () => {
    expect(versionKey("Chapitre 1 - Le départ")).toBe("le depart");
    expect(versionKey("Le départ (v1)")).toBe("le depart");
    expect(versionKey("Le départ - ancienne version")).toBe("le depart");
    expect(versionKey("Chapter 3")).toBe("");
  });

  it("lit le numéro d'un chapitre dans son titre", () => {
    expect(chapterNumber("Chapitre 3 - La fuite")).toBe("3");
    expect(chapterNumber("Chapter IV")).toBe("iv");
    expect(chapterNumber("12. La fuite")).toBe("12");
    expect(chapterNumber("La fuite")).toBe("");
  });
});

describe("anciennes versions des chapitres", () => {
  const modified = ` Modified="2025-03-10 18:05:00 +0100"`;
  const source = readScrivenerSource(
    files({
      "Roman.scriv/Roman.scrivx": scrivx(
        item("draft", "DraftFolder", "Manuscrit", item("c1", "Text", "Chapitre 1 - Le départ") + item("c2", "Text", "Chapitre 2 - L’arrivée")) +
          item(
            "research",
            "ResearchFolder",
            "Recherche",
            item("v1", "Folder", "Version 1", item("v1c1", "Text", "Chapitre 1 - Le départ", "", modified) + item("v1c2", "Text", "Chapitre 2", "", modified) + item("vrac", "Text", "Notes en vrac")) +
              item("homonym", "Text", "Le départ"),
          ) +
          item("arch", "Folder", "Archives", item("a1", "Text", "Le départ (v1)", "", modified)),
      ),
      [data("c1", "content.rtf")]: rtf("Il part.\\\n***\\\nIl arrive.\\\n"),
      [data("c2", "content.rtf")]: rtf("La gare.\\\n"),
      [data("v1c1", "content.rtf")]: rtf("Il partait.\\\n***\\\nIl arrivait.\\\n"),
      [data("v1c2", "content.rtf")]: rtf("La vieille gare.\\\n"),
      [data("vrac", "content.rtf")]: rtf("Une idée.\\\n"),
      [data("homonym", "content.rtf")]: rtf("Une note sur le départ.\\\n"),
      [data("a1", "content.rtf")]: rtf("Un tout premier jet, sans coupure.\\\n"),
    }),
  )!;
  const { project, report, versions } = buildScrivener(source, { newId })!;
  const [first, second] = project.meta.plan!.chapters!;
  const of = (id: string) => versions.filter(([c]) => c === id).map(([, name, text]) => readVersionFile(name, text)!);

  it("fait de chaque ancienne version une version des scènes du chapitre, datée de sa dernière modification", () => {
    const scene1 = of(first.scenes[0]);
    expect(scene1.map((v) => v.title)).toEqual(["Ancienne version Scrivener : Version 1", "Ancienne version Scrivener : Archives"]);
    expect(scene1[0].text).toContain("Il partait.");
    expect(scene1[0].date).toBe("2025-03-10T18:05:00+01:00");
    // Même découpage : chaque scène reçoit son morceau ; découpage différent : tout va à la première scène.
    expect(of(first.scenes[1]).map((v) => v.text.trim())).toEqual(["Il arrivait."]);
    expect(scene1[1].text).toContain("Un tout premier jet");
    // Deux versions à la même seconde ne s'écrasent pas.
    expect(scene1.map((v) => v.name)).toEqual(["2025-03-10-180500.md", "2025-03-10-180500-2.md"]);
  });

  it("retrouve un chapitre par son seul numéro", () => {
    expect(of(second.scenes[0]).map((v) => v.text.trim())).toEqual(["La vieille gare."]);
  });

  it("ne fait plus de grandes cartes Idée des anciennes versions, mais garde les autres notes", () => {
    const ideas = project.cards.filter((c) => c.type === "idee").map((c) => c.title);
    expect(ideas).toEqual(expect.arrayContaining(["Notes en vrac", "Le départ"]));
    expect(ideas).not.toContain("Chapitre 1 - Le départ");
    expect(ideas).not.toContain("Le départ (v1)");
    // Le dossier Archives, vidé, ne laisse pas de cadre vide.
    expect(project.meta.frames?.map((f) => f.title)).not.toContain("Archives");
    expect(report.oldVersions).toBe(3);
    expect(report.versions).toBe(0);
  });
});

describe("rapport : rien ne disparaît sans être cité", () => {
  const source = readScrivenerSource(
    files({
      "Roman.scriv/Roman.scrivx": scrivx(
        item("draft", "DraftFolder", "Manuscrit", item("c1", "Text", "Chapitre 1")) +
          item("notes", "Folder", "Notes", item("n1", "Text", "Idée")) +
          item("chars", "Folder", "Personnages", item("p1", "Text", "Inès")) +
          item("tpl", "Folder", "Modèles", item("t1", "Text", "Character Sketch") + item("t2", "Text", "Setting Sketch")),
        `<TemplateFolderUUID>${U("tpl")}</TemplateFolderUUID>`,
      ),
      [data("c1", "content.rtf")]: rtf("Il part.\\\n"),
      [data("n1", "content.rtf")]: rtf(`Une {\\field{\\*\\fldinst{HYPERLINK "scrivcmt://k1"}}{\\fldrslt piste}}.{\\Scrv_fn=\\text=En 1998.\\end_Scrv_fn}\\\n`),
      [data("n1", "content.comments")]: `<Comments><Comment ID="k1">{\\rtf1\\ansi \\'c0 creuser.}</Comment></Comments>`,
      [data("p1", "content.rtf")]: rtf("Gardienne de phare.\\\n"),
      [`Roman.scriv/Snapshots/${U("p1")}.snapshots/index.xml`]: `<Snapshots><Snapshot><Title>Avant</Title><Date>2025-06-01 11:36:07 +0200</Date></Snapshot></Snapshots>`,
      [`Roman.scriv/Snapshots/${U("p1")}.snapshots/2025-06-01-11-36-07+0200.rtf`]: rtf("Ancienne fiche.\\\n"),
    }),
  )!;
  const { project, report } = buildScrivener(source, { newId })!;

  it("garde le texte d'une note et compte son commentaire et sa note de bas de page, laissés", () => {
    const idea = project.cards.find((c) => c.title === "Idée")!;
    expect(idea.html).toContain("piste");
    expect(report.outsideNotes).toBe(2);
    expect(report.comments).toBe(0);
  });

  it("compte les instantanés d'une fiche et les modèles de documents", () => {
    expect(report.outsideSnapshots).toBe(1);
    expect(report.templates).toBe(2);
    expect(project.cards.some((c) => c.title === "Character Sketch")).toBe(false);
  });
});
