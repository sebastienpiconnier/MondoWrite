// Conversion entre une carte (en mémoire) et un fichier Markdown avec frontmatter.
//
// Exemple de fichier cartes/<id>.md :
// ---
// id: k3x9a
// type: personnage
// title: "Inès Morvan"
// image: k3x9a7bq2m.jpg     (facultatif : un fichier du dossier medias/)
// fichier: k3x9a7bq2m.pdf   (facultatif, carte Document : le PDF, dans medias/)
// fiche: {"age":"34"}       (facultatif, personnage : caractéristiques standard, voir character.ts)
// questions: ["…"]          (facultatif : questions gardées pour plus tard)
// corbeille: {…}             (seulement dans corbeille/ : jour, place, fils et scène du scénario)
// images: ["a.jpg","b.png"] (facultatif : photos supplémentaires de la fiche)
// page: dedicace            (facultatif, carte Scène : page hors récit du livre, voir book.ts)
// ia: ["synopsis"]          (facultatif, mode Atelier : champs proposés par l'IA et acceptés, voir atelier.ts)
// iaImages: {"a.png":"openai, gpt-image-2.6-flare"}  (facultatif, mode Atelier : images générées gardées, voir ai/imageGen.ts)
// ---
// Gardienne remplaçante. Ne supporte pas le **silence**.
// Elle remplace [@Yann Le Goff](cosmos:p4t8w2zq1c).     (mention d'une autre carte)

import { readReponses } from "../assistant";
import { readTrashInfo } from "../trash";
import { marked } from "marked";
import TurndownService from "turndown";
import { CARD_TYPES, type CardData, type CardType } from "../types";
import { isDocumentName, isMediaName } from "../media";
import { MENTION_SCHEME, isCardId, mentionTarget } from "../mentions";
import { readFiche, readQuestions } from "../character";
import { isPageKind } from "../book";
import { isIaId, readIaFields } from "../atelier";
import { isCommentId } from "../comments";
import { cleanNote, putFootnotes, readFootnotes, takeFootnotes } from "../footnotes";
import { iaImagesOf, readIaImages } from "../ai/imageGen";
import { cleanAlt, imageMarkdown, isImagePlace, mediaFromSrc } from "../sceneImages";
import { CHOICES_LANG } from "../interactive/choices";

const turndown = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", emDelimiter: "*" });
// Échappement : turndown laisse passer des textes que le Markdown relirait comme de la syntaxe. Un paragraphe
// réduit à « 12. » ou « 3) » devenait une liste vide (et disparaissait), « <TODO> » une balise (retirée),
// « ~mot~ » un passage barré, « &amp; » une entité, et les « _ » d'une adresse écrite en clair recevaient
// des « \\ » à chaque enregistrement.
const URL_RE = /https?:\/\/[^\s<>]+/g;
const URL_TAIL_RE = /[.,;:!?)\]»”’'"]+$/;
const baseEscape = turndown.escape.bind(turndown);
const escapeText = (text: string) =>
  baseEscape(text)
    .replace(/^(\d+)\.$/gm, "$1\\.")
    .replace(/^(\d+)\)(?=\s|$)/gm, "$1\\)")
    .replace(/<(?=[a-zA-Z/!?])/g, "\\<")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/~/g, "\\~");
turndown.escape = (text) => {
  let out = "";
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(URL_TAIL_RE, "");
    // Une adresse que l'échappement changerait s'écrit en lien automatique (`<adresse>`), lue telle quelle.
    if (escapeText(url) === url) continue;
    out += `${escapeText(text.slice(last, m.index))}<${url}>`;
    last = m.index + url.length;
  }
  return out + escapeText(text.slice(last));
};
// Lien dont le texte est l'adresse : le lien automatique, sans échappement dans l'adresse.
turndown.addRule("autolink", {
  filter: (node) => {
    const href = node.nodeName === "A" ? node.getAttribute("href") : null;
    return !!href && /^https?:\/\/[^\s<>]+$/.test(href) && node.textContent === href;
  },
  replacement: (_content, node) => `<${(node as HTMLElement).getAttribute("href")}>`,
});
// Texte barré (Cmd/Ctrl+Maj+D, <s> dans l'éditeur) : turndown n'a pas de règle pour lui et ne gardait que le texte.
turndown.addRule("strike", {
  filter: ["s", "del"],
  replacement: (content) => (content ? `~~${content}~~` : ""),
});
// Une mention s'écrit comme un lien Markdown vers la carte citée.
turndown.addRule("mention", {
  filter: (node) => node.nodeName === "SPAN" && !!node.getAttribute("data-mention"),
  replacement: (content, node) => `[${content}](${MENTION_SCHEME}${(node as HTMLElement).getAttribute("data-mention")})`,
});

// Case à cocher de l'éditeur (<li data-type="taskItem" data-checked>) : la case standard du Markdown.
turndown.addRule("taskItem", {
  filter: (node) => node.nodeName === "LI" && (node as HTMLElement).getAttribute("data-type") === "taskItem",
  replacement: (content, node) => {
    const checked = (node as HTMLElement).getAttribute("data-checked") === "true";
    const text = content.replace(/^\n+|\n+$/g, "").replace(/\n+/g, "\n    ");
    return `- [${checked ? "x" : " "}] ${text}\n`;
  },
});
// « À reprendre » : gardé en HTML (<mark>), lisible dans tout éditeur Markdown.
turndown.keep(["mark"]);
// Passage proposé par l'IA (mode Atelier) : gardé en HTML autour de son Markdown, `<span data-ia="id">…</span>`.
// Sans cette règle, turndown ne garderait que le texte et la marque se perdrait au premier enregistrement.
turndown.addRule("ia", {
  filter: (node) => node.nodeName === "SPAN" && isIaId((node as HTMLElement).getAttribute("data-ia")),
  replacement: (content, node) => (content ? `<span data-ia="${(node as HTMLElement).getAttribute("data-ia")}">${content}</span>` : ""),
});

// Passage commenté (1.13.0) : même chose, `<span data-comment="id">…</span>`, le commentaire est dans commentaires/.
turndown.addRule("comment", {
  filter: (node) => node.nodeName === "SPAN" && isCommentId((node as HTMLElement).getAttribute("data-comment")),
  replacement: (content, node) => (content ? `<span data-comment="${(node as HTMLElement).getAttribute("data-comment")}">${content}</span>` : ""),
});

// Image dans le texte d'une scène (sceneImages.ts) : `![description](../medias/nom "place")`, seule sur sa ligne.
turndown.addRule("sceneImage", {
  filter: (node) => node.nodeName === "IMG" && isMediaName((node as HTMLElement).getAttribute("data-media")),
  replacement: (_content, node) => {
    const el = node as HTMLElement;
    const place = el.getAttribute("data-place");
    return `\n\n${imageMarkdown(el.getAttribute("data-media")!, el.getAttribute("alt") ?? "", isImagePlace(place) ? place : "inline")}\n\n`;
  },
});

// Choix d'un roman interactif (interactive/choices.ts) : un bloc de code ```choix, en fin de scène.
turndown.addRule("choices", {
  filter: (node) => node.nodeName === "PRE" && (node as HTMLElement).getAttribute("data-choices") === "true",
  replacement: (_content, node) => {
    const text = ((node as HTMLElement).textContent ?? "").replace(/`{3,}/g, "``").replace(/\s+$/, "");
    return `\n\n\`\`\`${CHOICES_LANG}\n${text}\n\`\`\`\n\n`;
  },
});

export function htmlToMarkdown(html: string): string {
  if (!html || html === "<p></p>") return "";
  // Notes de bas de page : `[^n]` à leur place, définitions en fin de texte (footnotes.ts).
  const { html: body, notes } = takeFootnotes(html);
  return putFootnotes(turndown.turndown(body).trim(), notes);
}

export function markdownToHtml(md: string): string {
  if (!md.trim()) return "";
  return sanitizeHtml(marked.parse(readFootnotes(md), { async: false }) as string);
}

// Les fichiers .md viennent du disque : on ne garde que les balises de mise en forme
// pour qu'un fichier piégé ne puisse pas injecter de script dans l'app.
const ALLOWED = new Set([
  "P", "BR", "HR", "STRONG", "B", "EM", "I", "S", "DEL", "CODE", "PRE", "BLOCKQUOTE",
  "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "A", "MARK",
]);

/**
 * Case à cocher venue du Markdown (`- [ ] …` donne <li><input type="checkbox">…</li>) : elle devient la case
 * de l'éditeur (<li data-type="taskItem" data-checked>, dans <ul data-type="taskList">). Rend vrai si c'en était une.
 */
function adoptCheckbox(li: Element): boolean {
  const input = li.querySelector(":scope > input[type='checkbox'], :scope > p > input[type='checkbox']");
  if (!input) return false;
  const checked = input.hasAttribute("checked");
  input.remove();
  li.setAttribute("data-type", "taskItem");
  li.setAttribute("data-checked", checked ? "true" : "false");
  li.parentElement?.setAttribute("data-type", "taskList");
  return true;
}

/** Attributs gardés : uniquement les marques des cases à cocher, avec leurs valeurs connues. */
const keepAttribute = (el: Element, name: string, value: string) =>
  (el.tagName === "A" && name === "href" && /^https?:\/\//i.test(value)) ||
  (el.tagName === "UL" && name === "data-type" && value === "taskList") ||
  (el.tagName === "LI" && name === "data-type" && value === "taskItem") ||
  (el.tagName === "LI" && name === "data-checked" && (value === "true" || value === "false"));

export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const clean = (el: Element) => {
    for (const child of Array.from(el.children)) {
      if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "TEMPLATE"].includes(child.tagName)) {
        child.remove();
        continue;
      }
      // Lien vers une carte : il devient une mention (seul attribut gardé : un identifiant vérifié).
      const mention = child.tagName === "A" ? mentionTarget(child.getAttribute("href")) : null;
      if (mention) {
        const span = doc.createElement("span");
        span.setAttribute("data-mention", mention);
        span.textContent = child.textContent;
        child.replaceWith(span);
        continue;
      }
      // Bloc de choix (roman interactif) : du texte seul, marqué ; marked le donne en <pre><code class="language-choix">.
      if (child.tagName === "PRE" && (child.getAttribute("data-choices") === "true" || child.querySelector(`:scope > code.language-${CHOICES_LANG}`))) {
        const pre = doc.createElement("pre");
        pre.setAttribute("data-choices", "true");
        pre.textContent = (child.textContent ?? "").replace(/\n+$/, "");
        child.replaceWith(pre);
        continue;
      }
      if (child.tagName === "LI") adoptCheckbox(child);
      clean(child); // descendants d'abord, puis l'élément lui-même
      // Marque de l'IA (mode Atelier) : seulement avec un identifiant sûr, et rien d'autre que lui.
      if (child.tagName === "SPAN" && isIaId(child.getAttribute("data-ia"))) {
        for (const attr of Array.from(child.attributes)) if (attr.name !== "data-ia") child.removeAttribute(attr.name);
        continue;
      }
      // Appel de note de bas de page : seulement son texte, borné, et rien dedans (le numéro vient de sa place).
      if (child.tagName === "SUP" && child.hasAttribute("data-footnote")) {
        const text = cleanNote(child.getAttribute("data-footnote") ?? "");
        for (const attr of Array.from(child.attributes)) child.removeAttribute(attr.name);
        child.setAttribute("data-footnote", text);
        child.textContent = "";
        continue;
      }
      // Passage commenté : de même, seulement l'identifiant du commentaire.
      if (child.tagName === "SPAN" && isCommentId(child.getAttribute("data-comment"))) {
        for (const attr of Array.from(child.attributes)) if (attr.name !== "data-comment") child.removeAttribute(attr.name);
        continue;
      }
      // Image d'une scène : seulement un fichier de medias/ (jamais une adresse web ni un chemin), sa description et
      // sa place ; tout autre <img> disparaît.
      if (child.tagName === "IMG") {
        const name = mediaFromSrc(child.getAttribute("src")) ?? (isMediaName(child.getAttribute("data-media")) ? child.getAttribute("data-media") : null);
        if (!name) {
          child.remove();
          continue;
        }
        const place = child.getAttribute("data-place") ?? child.getAttribute("title");
        const img = doc.createElement("img");
        img.setAttribute("data-media", name);
        img.setAttribute("alt", cleanAlt(child.getAttribute("alt")));
        if (isImagePlace(place) && place !== "inline") img.setAttribute("data-place", place);
        child.replaceWith(img);
        continue;
      }
      // Les anciens passages `<span data-rev>` (1.23.0, retirés ensuite) perdent leur balise et gardent leur texte.
      if (!ALLOWED.has(child.tagName)) {
        child.replaceWith(...Array.from(child.childNodes));
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        if (!keepAttribute(child, attr.name, attr.value)) child.removeAttribute(attr.name);
      }
    }
  };
  clean(doc.body);
  // Une image seule dans son paragraphe (ce que donne marked) devient un bloc à part entière.
  for (const p of Array.from(doc.body.querySelectorAll("p"))) {
    const only = p.children.length === 1 && p.firstElementChild?.tagName === "IMG" && !p.textContent?.trim();
    if (only) p.replaceWith(p.firstElementChild!);
  }
  return doc.body.innerHTML;
}

export function cardToFile(card: CardData): string {
  // Champs de fiche inconnus d'abord : un champ connu du même nom (impossible en principe) l'emporte.
  const fiche = card.keep?.fiche ? { ...card.keep.fiche, ...(card.fiche ?? {}) } : card.fiche;
  const front = [
    "---",
    `id: ${card.id}`,
    // Type inconnu (version plus récente) : la carte s'affiche en Idée, mais garde son type tant qu'on n'en change pas.
    `type: ${card.type === "idee" && card.keep?.type ? card.keep.type : card.type}`,
    `title: ${JSON.stringify(card.title)}`,
    ...(card.image ? [`image: ${card.image}`] : []),
    ...(card.fichier ? [`fichier: ${card.fichier}`] : []),
    ...(card.type === "scene" && isPageKind(card.page) ? [`page: ${card.page}`] : []),
    ...(fiche && Object.keys(fiche).length > 0 ? [`fiche: ${JSON.stringify(fiche)}`] : []),
    ...(card.images && card.images.length > 0 ? [`images: ${JSON.stringify(card.images)}`] : []),
    ...(card.questions && card.questions.length > 0 ? [`questions: ${JSON.stringify(card.questions)}`] : []),
    ...(card.reponses && Object.keys(card.reponses).length > 0 ? [`reponses: ${JSON.stringify(card.reponses)}`] : []),
    ...(card.trashed ? [`corbeille: ${JSON.stringify(card.trashed)}`] : []),
    // Carnet (iPhone) : carte capturée, encore à ranger sur le canevas.
    ...(card.inbox ? ["inbox: true"] : []),
    // Mode Atelier : champs dont la valeur vient de l'IA (« title », « synopsis », clés de la fiche).
    ...(card.ia && card.ia.length > 0 ? [`ia: ${JSON.stringify(card.ia)}`] : []),
    // Mode Atelier : images générées gardées, seulement celles que la carte porte encore.
    ...(iaImagesOf(card) ? [`iaImages: ${JSON.stringify(iaImagesOf(card))}`] : []),
    // Ce qu'une version plus récente a écrit et que celle-ci ignore : réécrit tel quel.
    ...Object.entries(card.keep?.front ?? {}).map(([key, value]) => `${key}: ${value}`),
    "---",
  ].join("\n");
  return `${front}\n${htmlToMarkdown(card.html)}\n`;
}

const FRONT_RE = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/;

export function fileToCard(text: string): CardData | null {
  const m = text.replace(/\r\n/g, "\n").match(FRONT_RE);
  if (!m) return null;
  const fields: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  // L'identifiant donne des noms de fichiers (cartes/<id>.md, manuscrit/<id>.md) : jamais de chemin.
  if (!isCardId(fields.id)) return null;
  let title = fields.title ?? "";
  try {
    // Un titre édité à la main peut être « 1984 » ou « null » : seul un texte entre guillemets est relu en JSON.
    const parsed: unknown = JSON.parse(title);
    if (typeof parsed === "string") title = parsed;
  } catch {
    /* titre non quoté : on le garde tel quel */
  }
  // Ancienne carte « source » (avant octobre 2026) : un Lien si elle a une adresse, une Image si elle a une
  // image, une Idée sinon (un passage copié). Elle est réécrite sous son nouveau type.
  if (fields.type === "source") fields.type = /"url"\s*:\s*"https?:/i.test(fields.fiche ?? "") ? "lien" : isMediaName(fields.image) ? "image" : "idee";
  const type = (CARD_TYPES.includes(fields.type as CardType) ? fields.type : "idee") as CardType;
  const card: CardData = { id: fields.id, type, title, html: markdownToHtml(m[2]) };
  // Le nom vient du disque : on n'accepte qu'un simple nom de fichier image, jamais un chemin.
  if (isMediaName(fields.image)) card.image = fields.image;
  // Document d'une carte (PDF) : même prudence, un simple nom de fichier de medias/.
  if (isDocumentName(fields.fichier)) card.fichier = fields.fichier;
  if (isPageKind(fields.page)) card.page = fields.page;
  // Comme pour `image` : seuls de simples noms de fichiers images, jamais un chemin.
  const gallery = parseJson(fields.images);
  if (Array.isArray(gallery)) {
    const names = [...new Set(gallery.filter((n): n is string => isMediaName(n)))];
    if (names.length > 0) card.images = names;
  }
  const rawFiche = parseJson(fields.fiche);
  const fiche = readFiche(rawFiche, type);
  if (fiche) card.fiche = fiche;
  const questions = readQuestions(parseJson(fields.questions));
  if (questions) card.questions = questions;
  const reponses = readReponses(parseJson(fields.reponses));
  if (reponses) card.reponses = reponses;
  const trashed = readTrashInfo(parseJson(fields.corbeille));
  if (trashed) card.trashed = trashed;
  if (fields.inbox === "true") card.inbox = true;
  const ia = readIaFields(parseJson(fields.ia));
  if (ia) card.ia = ia;
  const iaImages = readIaImages(parseJson(fields.iaImages));
  if (iaImages) card.iaImages = iaImages;
  const keep = keepUnknown(fields, rawFiche, fiche);
  if (fields.type && fields.type !== type && KEY_RE.test(fields.type)) keep.type = fields.type;
  if (Object.keys(keep).length > 0) card.keep = keep;
  return card;
}

/** Lignes du frontmatter que cette version écrit elle-même. */
const KNOWN_FRONT = new Set(["id", "type", "title", "image", "fichier", "page", "fiche", "images", "questions", "reponses", "corbeille", "inbox", "ia", "iaImages"]);
const KEY_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;

/**
 * Ce que cette version ne comprend pas, à garder pour le réécrire tel quel : lignes inconnues du
 * frontmatter (clé simple, valeur d'une ligne) et champs de fiche inconnus (textes). Rien n'est affiché.
 */
function keepUnknown(fields: Record<string, string>, rawFiche: unknown, fiche: Record<string, string> | undefined): NonNullable<CardData["keep"]> {
  const keep: NonNullable<CardData["keep"]> = {};
  const front = Object.fromEntries(Object.entries(fields).filter(([key, value]) => !KNOWN_FRONT.has(key) && KEY_RE.test(key) && value.length <= 20000));
  if (Object.keys(front).length > 0) keep.front = front;
  if (rawFiche && typeof rawFiche === "object" && !Array.isArray(rawFiche)) {
    const extra = Object.fromEntries(
      Object.entries(rawFiche as Record<string, unknown>).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string" && KEY_RE.test(entry[0]) && !(fiche && entry[0] in fiche) && entry[1].length <= 20000,
      ),
    );
    if (Object.keys(extra).length > 0) keep.fiche = extra;
  }
  return keep;
}

/** Valeur JSON d'une ligne du frontmatter, ou undefined si elle est absente ou illisible. */
function parseJson(text: string | undefined): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
