// Export Word (.docx) du scénario (#249) : pour faire relire ou annoter le texte par quelqu'un qui n'a pas de
// logiciel de scénario. Un style Word nommé par élément (En-tête de scène, Action, Personnage, Parenthèse,
// Dialogue, Transition) : on peut continuer à écrire dans Word sans casser la mise en forme.
// Fonction pure (les octets des polices sont reçus), testée ; chargée seulement à l'export.
//
// Ce qui diffère du PDF, exprès :
// - Word refait lui-même les coupures de lignes et de pages : pas de (À SUIVRE) / (SUITE) aux répliques coupées,
//   et le nombre de pages peut varier. Le PDF reste la référence pour le minutage ;
// - les enchaînements sont confiés à Word (« paragraphe solidaire du suivant ») : le personnage reste avec sa
//   réplique, un en-tête de scène ne reste jamais seul en bas de page ;
// - les notes de l'auteur `[[…]]` et les commentaires ouverts de l'app deviennent des commentaires Word ;
// - présentation « relecture » : interligne 1,5 et marge droite élargie, pour annoter à la main.

import { zip } from "../../export/zip";
import { fontKey, obfuscateFont } from "../../export/bibleDocx";
import type { Layout } from "../layout";
import type { Screenplay, ScreenplayElement } from "../model";
import { printable } from "./typeset";

export interface DocxComment {
  text: string;
  /** Date ISO, facultative. */
  date?: string;
}

export interface DocxOptions {
  layout: Layout;
  locale: string;
  numberScenes?: boolean;
  underlineHeadings?: boolean;
  /** Présentation « relecture » : interligne plus large et marge droite élargie. */
  review?: boolean;
  /** Courier Prime embarquée (TTF) ; absente : Word prend la police la plus proche. */
  fonts?: { regular?: Uint8Array; bold?: Uint8Array };
  /** Auteur des commentaires Word (nom du profil) et texte des commentaires ancrés de l'app (ouverts seulement). */
  commentAuthor?: string;
  comment?: (id: string) => DocxComment | null;
  /** Date des notes Fountain (qui n'en ont pas) : fixe dans les tests. */
  now?: string;
}

export const FONT = "Courier Prime";
const TWIP = 1440; // par pouce
const CHAR = TWIP / 10; // Courier 12 : 10 caractères par pouce
/** Marge droite de la présentation « relecture », en pouces. */
export const REVIEW_RIGHT_MARGIN = 2.5;

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"`;

// ---------- Texte : emphase Fountain et notes ----------

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/**
 * Emphase Fountain : `***gras italique***`, `**gras**`, `*italique*`, `_souligné_`, `\*` et `\_` littéraux.
 * Un marqueur sans son pendant reste tel quel (une étoile isolée n'est pas une erreur de l'auteur).
 */
export function fountainRuns(text: string): Run[] {
  const tokens: { kind: "text" | "***" | "**" | "*" | "_"; value: string }[] = [];
  let buf = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\" && (text[i + 1] === "*" || text[i + 1] === "_")) {
      buf += text[++i];
      continue;
    }
    if (c === "*" || c === "_") {
      let kind: "***" | "**" | "*" | "_" = "_";
      if (c === "*") kind = text.startsWith("***", i) ? "***" : text.startsWith("**", i) ? "**" : "*";
      if (buf) tokens.push({ kind: "text", value: buf });
      buf = "";
      tokens.push({ kind, value: kind });
      i += kind.length - 1;
      continue;
    }
    buf += c;
  }
  if (buf) tokens.push({ kind: "text", value: buf });

  // Un marqueur en nombre impair : le dernier redevient du texte.
  for (const kind of ["***", "**", "*", "_"] as const) {
    const at = tokens.map((t, i) => (t.kind === kind ? i : -1)).filter((i) => i >= 0);
    if (at.length % 2 === 1) tokens[at[at.length - 1]].kind = "text";
  }
  const state = { bold: false, italic: false, underline: false };
  const runs: Run[] = [];
  for (const t of tokens) {
    if (t.kind === "text") {
      const run: Run = { text: t.value };
      if (state.bold) run.bold = true;
      if (state.italic) run.italic = true;
      if (state.underline) run.underline = true;
      const last = runs[runs.length - 1];
      if (last && !!last.bold === !!run.bold && !!last.italic === !!run.italic && !!last.underline === !!run.underline) last.text += run.text;
      else runs.push(run);
    } else if (t.kind === "***") {
      state.bold = !state.bold;
      state.italic = !state.italic;
    } else if (t.kind === "**") state.bold = !state.bold;
    else if (t.kind === "*") state.italic = !state.italic;
    else state.underline = !state.underline;
  }
  return runs;
}

/** Notes de l'auteur `[[…]]` d'un texte (jamais les notes propres à l'app, `cosmos:…` et `ia`). */
export function authorNotes(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\[\[([\s\S]*?)\]\]/g)) {
    const inner = m[1].trim();
    if (inner && !/^cosmos:/.test(inner) && inner !== "ia") out.push(inner);
  }
  return out;
}

// ---------- Styles ----------

/** Identifiants des styles Word (anglais : ce sont aussi les noms que montre Word). */
export const STYLES = {
  sceneHeading: "SceneHeading",
  action: "Action",
  character: "Character",
  parenthetical: "Parenthetical",
  dialogue: "Dialogue",
  transition: "Transition",
  centered: "Centered",
} as const;

type StyleKind = keyof typeof STYLES;

interface Geometry {
  pageW: number;
  pageH: number;
  margin: { top: number; bottom: number; left: number; right: number };
  /** Largeur du texte, en twips. */
  textW: number;
  line: number;
}

function geometry(layout: Layout, review: boolean): Geometry {
  const pageW = layout.paper === "a4" ? 11906 : 12240;
  const pageH = layout.paper === "a4" ? 16838 : 15840;
  const right = review ? REVIEW_RIGHT_MARGIN : layout.margin.right;
  const margin = {
    top: Math.round(layout.margin.top * TWIP),
    bottom: Math.round(layout.margin.bottom * TWIP),
    left: Math.round(layout.margin.left * TWIP),
    right: Math.round(right * TWIP),
  };
  return { pageW, pageH, margin, textW: pageW - margin.left - margin.right, line: review ? 360 : 240 };
}

function stylesXml(g: Geometry, layout: Layout, lang: string): string {
  const line = `<w:spacing w:before="0" w:after="0" w:line="${g.line}" w:lineRule="exact"/>`;
  /** Retraits d'un élément de réplique : même place que dans le PDF, la droite rognée si la page est plus étroite. */
  const ind = (left: number, columns: number) =>
    `<w:ind w:left="${left * CHAR}" w:right="${Math.max(0, g.textW - (left + columns) * CHAR)}"/>`;
  const style = (id: string, name: string, pPr: string, rPr = "", next = "Action") =>
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="${next}"/><w:qFormat/>` +
    `<w:pPr>${pPr}</w:pPr>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}</w:style>`;
  const before = `<w:spacing w:before="${g.line}"/>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="${esc(lang)}"/></w:rPr></w:rPrDefault>` +
    `<w:pPrDefault><w:pPr>${line}</w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr><w:widowControl/></w:pPr></w:style>` +
    style(STYLES.sceneHeading, "Scene Heading", `<w:keepNext/><w:keepLines/>${before}<w:outlineLvl w:val="0"/>`, "<w:b/><w:caps/>") +
    style(STYLES.action, "Action", before) +
    style(STYLES.character, "Character", `<w:keepNext/><w:keepLines/>${before}${ind(layout.indent.character, layout.columns.character)}`, "<w:caps/>", STYLES.dialogue) +
    style(STYLES.parenthetical, "Parenthetical", `<w:keepNext/><w:keepLines/>${ind(layout.indent.parenthetical, layout.columns.parenthetical)}`, "", STYLES.dialogue) +
    style(STYLES.dialogue, "Dialogue", ind(layout.indent.dialogue, layout.columns.dialogue), "", STYLES.character) +
    style(STYLES.transition, "Transition", `${before}<w:jc w:val="right"/>`, "<w:caps/>", STYLES.sceneHeading) +
    style(STYLES.centered, "Centered", `${before}<w:jc w:val="center"/>`) +
    style("ScriptTitle", "Script Title", `<w:spacing w:after="${g.line}"/><w:jc w:val="center"/>`, "<w:b/><w:caps/>", "TitleCredit") +
    style("TitleCredit", "Title Page Credit", `<w:spacing w:after="${g.line}"/><w:jc w:val="center"/>`, "", "TitleCredit") +
    style("TitleContact", "Title Page Contact", "", "", "TitleContact") +
    `<w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="right"/></w:pPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="CommentText"><w:name w:val="annotation text"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>` +
    `<w:style w:type="character" w:styleId="CommentReference"><w:name w:val="annotation reference"/><w:rPr><w:sz w:val="16"/></w:rPr></w:style>` +
    `</w:styles>`
  );
}

// ---------- Corps ----------

const STYLE_OF: Partial<Record<ScreenplayElement["type"], StyleKind>> = {
  sceneHeading: "sceneHeading",
  action: "action",
  character: "character",
  parenthetical: "parenthetical",
  dialogue: "dialogue",
  transition: "transition",
  centered: "centered",
};
const UPPERCASE = new Set(["sceneHeading", "character", "transition"]);
const SPEECH = new Set(["parenthetical", "dialogue"]);

function runXml(run: Run): string {
  const rPr = `${run.bold ? "<w:b/>" : ""}${run.italic ? "<w:i/>" : ""}${run.underline ? '<w:u w:val="single"/>' : ""}`;
  const parts = run.text.split("\n").map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`);
  return `<w:r>${rPr ? `<w:rPr>${rPr}</w:rPr>` : ""}${parts.join("<w:br/>")}</w:r>`;
}

interface Comment {
  id: number;
  text: string;
  date: string;
}

export function buildDocx(screenplay: Screenplay, options: DocxOptions): Uint8Array {
  const { layout, locale } = options;
  const review = !!options.review;
  const g = geometry(layout, review);
  const now = options.now ?? new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const comments: Comment[] = [];
  const addComment = (text: string, date?: string) => {
    const c: Comment = { id: comments.length, text, date: (date ?? now).replace(/\.\d+(?=Z|[+-]\d\d:?\d\d$)/, "") };
    comments.push(c);
    return c.id;
  };

  const els = screenplay.elements;
  /** Notes autonomes (`[[…]]` seules sur leur ligne) en attente du prochain paragraphe imprimé. */
  let pending: number[] = [];
  let pageBreak = false;
  let scene = 0;

  /** Un paragraphe d'élément ; rien s'il n'a pas de texte imprimable. `pPr` : réglages ajoutés (cellule de dialogue double). */
  const paragraph = (el: ScreenplayElement, pPr = ""): string | null => {
    const kind = STYLE_OF[el.type];
    if (!kind) return null;
    let text = printable(el.text);
    if (text === "") return null;
    if (UPPERCASE.has(el.type)) text = text.toLocaleUpperCase(locale);
    const ids = [...pending, ...authorNotes(el.text).map((n) => addComment(n))];
    for (const id of el.comments ?? []) {
      const c = options.comment?.(id);
      if (c && c.text.trim()) ids.push(addComment(c.text.trim(), c.date));
    }
    pending = [];
    const underline = el.type === "sceneHeading" && !!options.underlineHeadings && el.omitted === undefined;
    let runs = fountainRuns(text).map((r) => runXml(underline ? { ...r, underline: true } : r));
    // Numéro de scène dans la marge gauche (retrait suspendu), comme le PDF.
    let number = "";
    if (el.type === "sceneHeading") {
      const n = el.sceneNumber ?? (options.numberScenes ? String(scene) : "");
      if (n) {
        number = `<w:ind w:left="0" w:hanging="${CHAR * 7}"/>`;
        runs = [`<w:r><w:t xml:space="preserve">${esc(n)}</w:t></w:r><w:r><w:tab/></w:r>`, ...runs];
      }
    }
    const props = `<w:pPr><w:pStyle w:val="${STYLES[kind]}"/>${pageBreak ? "<w:pageBreakBefore/>" : ""}${number}${pPr}</w:pPr>`;
    pageBreak = false;
    const start = ids.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join("");
    const end = ids.map((id) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`).join("");
    return `<w:p>${props}${start}${runs.join("")}${end}</w:p>`;
  };
  const speechEnd = (start: number) => {
    let end = start + 1;
    while (end < els.length && SPEECH.has(els[end].type)) end++;
    return end;
  };

  const body: string[] = [];
  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    if (el.type === "sceneHeading") scene++;
    if (el.type === "pageBreak") {
      if (body.length > 0) pageBreak = true;
      continue;
    }
    if (el.type === "note") {
      const text = printable(`[[${el.text}]]`, true).replace(/^\[\[|\]\]$/g, "").trim();
      if (text && !/^cosmos:/.test(el.text.trim()) && el.text.trim() !== "ia") pending.push(addComment(text));
      continue;
    }
    // Dialogue simultané : les deux répliques côte à côte, dans un tableau sans bordure de deux colonnes.
    if (el.type === "character" && !el.dual) {
      const middle = speechEnd(i);
      if (els[middle]?.type === "character" && els[middle].dual) {
        const end = speechEnd(middle);
        const half = Math.floor(g.textW / 2);
        const cell = (from: number, to: number) => {
          const ps = els.slice(from, to).map((e) =>
            paragraph(e, e.type === "character" ? '<w:ind w:left="0" w:right="0"/><w:jc w:val="center"/>' : `<w:ind w:left="${e.type === "parenthetical" ? CHAR * 3 : 0}" w:right="${e.type === "parenthetical" ? CHAR * 3 : 0}"/>`),
          ).filter((p): p is string => p !== null);
          return `<w:tc><w:tcPr><w:tcW w:w="${half}" w:type="dxa"/></w:tcPr>${ps.length ? ps.join("") : "<w:p/>"}</w:tc>`;
        };
        body.push(
          `<w:tbl><w:tblPr><w:tblW w:w="${half * 2}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="${CHAR * 2}" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
            `<w:tblGrid><w:gridCol w:w="${half}"/><w:gridCol w:w="${half}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${cell(i, middle)}${cell(middle, end)}</w:tr></w:tbl>`,
        );
        i = end - 1;
        continue;
      }
    }
    const p = paragraph(el);
    if (p) body.push(p);
  }
  // Notes restées en fin de texte : sur un dernier paragraphe vide.
  if (pending.length > 0) {
    body.push(`<w:p><w:pPr><w:pStyle w:val="${STYLES.action}"/></w:pPr>${pending.map((id) => `<w:commentRangeStart w:id="${id}"/><w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`).join("")}</w:p>`);
  }
  if (body.length === 0) body.push(`<w:p><w:pPr><w:pStyle w:val="${STYLES.action}"/></w:pPr></w:p>`);

  // ---------- Page de titre : sa propre section, sans numéro de page ----------
  const field = (...names: string[]) => {
    const key = Object.keys(screenplay.titlePage).find((k) => names.includes(k.trim().toLowerCase()));
    return key ? printable(screenplay.titlePage[key]) : "";
  };
  const lines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);
  const title = field("title");
  const credits = [field("credit"), field("author", "authors"), field("source")].filter(Boolean);
  const bottom = [field("contact"), field("draft date"), field("copyright")].filter(Boolean);
  const pgSz = `<w:pgSz w:w="${g.pageW}" w:h="${g.pageH}"/>`;
  const pgMar = `<w:pgMar w:top="${g.margin.top}" w:right="${g.margin.right}" w:bottom="${g.margin.bottom}" w:left="${g.margin.left}" w:header="720" w:footer="720" w:gutter="0"/>`;
  const titlePage: string[] = [];
  if (title || credits.length > 0 || bottom.length > 0) {
    // Le titre au tiers de la page, comme le PDF.
    const third = Math.round((g.pageH - g.margin.top - g.margin.bottom) / 3);
    const para = (style: string, text: string, pPr = "") => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${pPr}</w:pPr>${fountainRuns(text).map((r) => runXml(r)).join("")}</w:p>`;
    let first = true;
    const spaced = () => {
      if (!first) return "";
      first = false;
      return `<w:spacing w:before="${third}"/>`;
    };
    if (title) titlePage.push(...lines(title).map((l) => para("ScriptTitle", l, spaced())));
    for (const text of credits) titlePage.push(...lines(text).map((l) => para("TitleCredit", l, spaced())));
    // Contact et date en bas à gauche : un cadre ancré au bas de la marge.
    const frame = `<w:framePr w:w="${g.textW}" w:wrap="around" w:vAnchor="margin" w:hAnchor="margin" w:xAlign="left" w:yAlign="bottom"/>`;
    for (const text of bottom) titlePage.push(...lines(text).map((l) => para("TitleContact", l, frame)));
    // La section de la page de titre se ferme sur un paragraphe vide.
    titlePage.push(`<w:p><w:pPr><w:sectPr>${pgSz}${pgMar}<w:cols w:space="720"/></w:sectPr></w:pPr></w:p>`);
  }
  // Corps : numéros en haut à droite (« 2. »), pas sur la première page.
  const bodySect =
    `<w:sectPr><w:headerReference w:type="default" r:id="rHdr1"/><w:headerReference w:type="first" r:id="rHdr2"/>${pgSz}${pgMar}<w:pgNumType w:start="1"/><w:titlePg/></w:sectPr>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${titlePage.join("")}${body.join("")}${bodySect}</w:body></w:document>`;

  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>.</w:t></w:r></w:p></w:hdr>`;
  const emptyHeader = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:pStyle w:val="Header"/></w:pPr></w:p></w:hdr>`;

  const author = options.commentAuthor?.trim() || "MondoWrite";
  const initials = author.split(/\s+/).map((w) => w[0] ?? "").join("").slice(0, 3).toUpperCase() || "MW";
  const commentsXml =
    comments.length > 0
      ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${NS}>` +
        comments
          .map(
            (c) =>
              `<w:comment w:id="${c.id}" w:author="${esc(author)}" w:initials="${esc(initials)}" w:date="${esc(c.date)}">` +
              c.text.split("\n").map((l, k) => `<w:p><w:pPr><w:pStyle w:val="CommentText"/></w:pPr>${k === 0 ? '<w:r><w:rPr><w:rStyle w:val="CommentReference"/></w:rPr><w:annotationRef/></w:r>' : ""}<w:r><w:t xml:space="preserve">${esc(l)}</w:t></w:r></w:p>`).join("") +
              `</w:comment>`,
          )
          .join("") +
        `</w:comments>`
      : null;

  // ---------- Police embarquée ----------
  const fontRels: { id: string; target: string; type: string }[] = [];
  const fontFiles: { path: string; data: Uint8Array }[] = [];
  const embeds = (["regular", "bold"] as const)
    .filter((slot) => options.fonts?.[slot])
    .map((slot, k) => {
      const key = fontKey(k + 1);
      const id = `rFont${k + 1}`;
      fontRels.push({ id, target: `fonts/font${k + 1}.odttf`, type: `${REL}/font` });
      fontFiles.push({ path: `word/fonts/font${k + 1}.odttf`, data: obfuscateFont(options.fonts![slot]!, key) });
      return `<w:embed${slot === "regular" ? "Regular" : "Bold"} r:id="${id}" w:fontKey="${key}"/>`;
    })
    .join("");
  const fontTable = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}"><w:font w:name="${FONT}"><w:altName w:val="Courier New"/><w:charset w:val="00"/><w:family w:val="modern"/><w:pitch w:val="fixed"/>${embeds}</w:font></w:fonts>`;
  const settings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${fontFiles.length ? "<w:embedTrueTypeFonts/>" : ""}<w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  const rels = (list: { id: string; target: string; type: string }[]) =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map((r) => `<Relationship Id="${r.id}" Type="${r.type}" Target="${r.target}"/>`).join("")}</Relationships>`;
  const docRels = [
    { id: "rStyles", target: "styles.xml", type: `${REL}/styles` },
    { id: "rSettings", target: "settings.xml", type: `${REL}/settings` },
    { id: "rFonts", target: "fontTable.xml", type: `${REL}/fontTable` },
    { id: "rHdr1", target: "header1.xml", type: `${REL}/header` },
    { id: "rHdr2", target: "header2.xml", type: `${REL}/header` },
    ...(commentsXml ? [{ id: "rComments", target: "comments.xml", type: `${REL}/comments` }] : []),
  ];
  const override = (part: string, type: string) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`;
  const core =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `${title ? `<dc:title>${esc(title.replace(/\n/g, " "))}</dc:title>` : ""}<dc:language>${esc(locale)}</dc:language></cp:coreProperties>`;
  const types =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>` +
    override("/word/document.xml", "document.main") +
    override("/word/styles.xml", "styles") +
    override("/word/settings.xml", "settings") +
    override("/word/fontTable.xml", "fontTable") +
    override("/word/header1.xml", "header") +
    override("/word/header2.xml", "header") +
    (commentsXml ? override("/word/comments.xml", "comments") : "") +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;

  return zip([
    { path: "[Content_Types].xml", data: types },
    {
      path: "_rels/.rels",
      data: rels([
        { id: "rId1", target: "word/document.xml", type: `${REL}/officeDocument` },
        { id: "rId2", target: "docProps/core.xml", type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" },
      ]),
    },
    { path: "docProps/core.xml", data: core },
    { path: "word/document.xml", data: documentXml },
    { path: "word/_rels/document.xml.rels", data: rels(docRels) },
    { path: "word/styles.xml", data: stylesXml(g, layout, locale) },
    { path: "word/settings.xml", data: settings },
    { path: "word/fontTable.xml", data: fontTable },
    ...(fontRels.length ? [{ path: "word/_rels/fontTable.xml.rels", data: rels(fontRels) }] : []),
    { path: "word/header1.xml", data: header },
    { path: "word/header2.xml", data: emptyHeader },
    ...(commentsXml ? [{ path: "word/comments.xml", data: commentsXml }] : []),
    ...fontFiles,
  ]);
}
