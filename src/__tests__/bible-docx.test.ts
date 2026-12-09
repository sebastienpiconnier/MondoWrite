// @vitest-environment happy-dom
// Bible au format Word avec la mise en page du PDF (#211).

import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { buildBiblePack, packImageNames, type PackSource } from "../export/biblePack";
import { FONT_FACES, bibleToDocx, fontKey, obfuscateFont, solidPng } from "../export/bibleDocx";
import { THEMES, themeFiles, type FontFile } from "../export/bibleThemes";
import { COVER_BACKDROP } from "../export/bibleLayout";
import { defaultsFor } from "../bibleExport";
import { demoProject, DEMO_IMAGES } from "../demo";
import { fromProject } from "../projectState";
import { fr } from "../i18n/fr";
import { crc32 } from "../export/zip";
import { woffToSfnt } from "../export/woff";
import type { DocImage } from "../export/doc";

// Node seulement (le projet n'a pas les types de Node) : même astuce que palettes-contrast.test.ts.
const fs = (await import(/* @vite-ignore */ "node:" + "fs")) as { readFileSync: (path: string) => Uint8Array; writeFileSync: (path: string, data: Uint8Array) => void };
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;

const source = (): PackSource => {
  const s = fromProject(demoProject());
  return { title: s.title, kind: s.kind, nodes: s.nodes, edges: s.edges, plan: s.plan, manuscript: s.manuscript, pitch: s.pitch, screenplay: null, goals: s.goals };
};
const ctx = { t: fr, lang: "fr", author: "Camille", date: new Date(2026, 9, 25) };

/** Images de la démo (JPEG du dépôt si on les trouve, sinon des octets quelconques : seule la structure compte ici). */
function demoImages(names: string[]): Record<string, DocImage> {
  const out: Record<string, DocImage> = {};
  for (const name of names) {
    let data: Uint8Array;
    try {
      data = new Uint8Array(fs.readFileSync(`src/assets/demo/${name.replace(/^dore-/, "")}`));
    } catch {
      data = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    }
    out[name] = { data, ...(jpegSize(data) ?? { width: 800, height: 1200 }) };
  }
  return out;
}

/** Dimensions d'un JPEG (marqueur SOF), pour des images de démo à leurs vraies proportions. */
function jpegSize(d: Uint8Array): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < d.length) {
    if (d[i] !== 0xff) return null;
    const m = d[i + 1];
    const len = (d[i + 2] << 8) | d[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: (d[i + 5] << 8) | d[i + 6], width: (d[i + 7] << 8) | d[i + 8] };
    i += 2 + len;
  }
  return null;
}

const FONT_PATHS: Record<FontFile, string> = {
  crimson: "src/assets/fonts/CrimsonText-Regular.ttf",
  crimsonItalic: "src/assets/fonts/CrimsonText-Italic.ttf",
  crimsonBold: "src/assets/fonts/CrimsonText-Bold.ttf",
  plexSerif: "node_modules/@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-400-normal.woff",
  plexSerifItalic: "node_modules/@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-400-italic.woff",
  plexSerifBold: "node_modules/@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-600-normal.woff",
  plexSans: "node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff",
  plexSansBold: "node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff",
  grotesk: "node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff",
};
async function realFonts(files: FontFile[]): Promise<Partial<Record<FontFile, Uint8Array>>> {
  const out: Partial<Record<FontFile, Uint8Array>> = {};
  for (const f of files) {
    const raw = new Uint8Array(fs.readFileSync(FONT_PATHS[f]));
    out[f] = FONT_PATHS[f].endsWith(".woff") ? await woffToSfnt(raw) : raw;
  }
  return out;
}

const parse = (text: string) => new DOMParser().parseFromString(text, "application/xml");
const wellFormed = (text: string) => parse(text).getElementsByTagName("parsererror").length === 0;

describe("Bible en Word (#211)", () => {
  it("PNG d'une couleur : signature, IHDR 1 × 1, CRC justes", () => {
    const png = solidPng([0.08, 0.1, 0.18]);
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    let at = 8;
    const types: string[] = [];
    while (at < png.length) {
      const len = new DataView(png.buffer, png.byteOffset + at).getUint32(0);
      const type = strFromU8(png.slice(at + 4, at + 8));
      const crc = new DataView(png.buffer, png.byteOffset + at + 8 + len).getUint32(0);
      expect(crc).toBe(crc32(png.slice(at + 4, at + 8 + len)));
      types.push(type);
      at += 12 + len;
    }
    expect(types).toEqual(["IHDR", "IDAT", "IEND"]);
  });

  it("obfuscation des polices : 32 premiers octets, réversible, clé stable", () => {
    const data = Uint8Array.from({ length: 64 }, (_, i) => i);
    const key = fontKey(1);
    expect(key).toMatch(/^\{[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\}$/);
    expect(fontKey(1)).toBe(key);
    const once = obfuscateFont(data, key);
    expect([...once.slice(32)]).toEqual([...data.slice(32)]);
    expect([...once.slice(0, 32)]).not.toEqual([...data.slice(0, 32)]);
    expect([...obfuscateFont(once, key)]).toEqual([...data]);
    // Premier octet : passé avec le dernier octet du GUID.
    const last = parseInt(key.replace(/[{}-]/g, "").slice(30, 32), 16);
    expect(once[0]).toBe(data[0] ^ last);
  });

  it("chaque police du rendu a sa famille déclarée", () => {
    for (const theme of Object.keys(THEMES) as (keyof typeof THEMES)[]) for (const f of themeFiles(theme)) expect(FONT_FACES[f].family).toBeTruthy();
  });

  for (const theme of ["sobre", "editorial", "nuit"] as const) {
    it(`document complet et bien formé (${theme})`, async () => {
      const options = { ...defaultsFor("moi"), theme, accent: 1 };
      const pack = buildBiblePack(source(), options, ctx);
      const images = demoImages(packImageNames(pack));
      images[COVER_BACKDROP] = { data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 1190, height: 900 };
      const fonts = await realFonts(themeFiles(theme));
      const bytes = bibleToDocx({ pack, options, paper: "a4", lang: "fr", images, fonts });
      if (env.BIBLE_DOCX_OUT) fs.writeFileSync(`${env.BIBLE_DOCX_OUT}/bible-${theme}.docx`, bytes);
      const files = unzipSync(bytes);
      const names = Object.keys(files);
      for (const part of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/settings.xml", "word/fontTable.xml", "word/header1.xml", "word/footer1.xml", "docProps/core.xml"]) expect(names).toContain(part);
      for (const name of names.filter((n) => n.endsWith(".xml") || n.endsWith(".rels"))) expect(wellFormed(strFromU8(files[name])), name).toBe(true);

      const doc = strFromU8(files["word/document.xml"]);
      // Une partie par page : un surtitre avec saut de page avant, un Titre 1 par partie.
      expect(doc.split("<w:pageBreakBefore/>").length - 1).toBe(pack.sections.length - 1);
      // La couverture est une section à part (sans en-tête), le reste a l'en-tête et le folio.
      expect(doc.split("<w:sectPr>").length - 1).toBe(2);
      expect(doc.split('<w:pStyle w:val="BiblePart"/>').length - 1).toBe(pack.sections.length);
      expect(doc).toContain(pack.title.replace(/&/g, "&amp;"));
      // Toutes les relations du document existent dans l'archive.
      const rels = strFromU8(files["word/_rels/document.xml.rels"]);
      for (const m of rels.matchAll(/Target="([^"]+)"/g)) expect(names).toContain(`word/${m[1]}`);
      for (const m of doc.matchAll(/r:(?:embed|id)="([^"]+)"/g)) expect(rels).toContain(`Id="${m[1]}"`);
      // Polices du rendu embarquées et déclarées, réglage d'embarquement posé.
      const table = strFromU8(files["word/fontTable.xml"]);
      const fontFiles = names.filter((n) => n.startsWith("word/fonts/"));
      expect(fontFiles).toHaveLength(themeFiles(theme).length);
      for (const f of themeFiles(theme)) expect(table).toContain(`w:name="${FONT_FACES[f].family}"`);
      expect(strFromU8(files["word/settings.xml"])).toContain("<w:embedTrueTypeFonts/>");
      // Une police dés-obfusquée redevient le fichier TrueType d'origine.
      const keys = [...table.matchAll(/w:fontKey="([^"]+)"/g)].map((m) => m[1]);
      const plain = obfuscateFont(files["word/fonts/font1.odttf"], keys[0]);
      expect([...plain.slice(0, 4)]).toEqual([0, 1, 0, 0]);
      // En-tête : titre de la partie par STYLEREF ; Nuit : le bandeau (images posées derrière le texte).
      const header = strFromU8(files["word/header1.xml"]);
      // Un nom de style qui ne dépend pas de la langue de Word (« heading 1 » s'appelle « Titre 1 » en français).
      expect(header).toContain('STYLEREF "Bible Part"');
      expect(strFromU8(files["word/styles.xml"])).toContain('<w:name w:val="Bible Part"/>');
      expect(header.includes("<wp:anchor")).toBe(theme === "nuit");
      // Styles nommés du rendu : police d'affichage et couleur d'accent.
      const styles = strFromU8(files["word/styles.xml"]);
      const accent = THEMES[theme].accents[1].paper.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
      expect(styles).toContain(`w:color w:val="${accent}"`);
      expect(styles).toContain(`w:ascii="${FONT_FACES[THEMES[theme].fonts.display].family}"`);
    });
  }

  it("sans polices ni images : un document quand même, sans embarquement", () => {
    const options = { ...defaultsFor("tiers"), cover: "none" };
    const pack = buildBiblePack(source(), options, ctx);
    const files = unzipSync(bibleToDocx({ pack, options, paper: "letter", lang: "fr", images: {}, fonts: {} }));
    expect(Object.keys(files).some((n) => n.startsWith("word/fonts/"))).toBe(false);
    expect(strFromU8(files["word/settings.xml"])).not.toContain("embedTrueTypeFonts");
    expect(strFromU8(files["word/document.xml"])).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
    expect(DEMO_IMAGES.foret).toBeTruthy();
  });
});
