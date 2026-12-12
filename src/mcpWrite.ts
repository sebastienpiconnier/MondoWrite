// Assistant externe par MCP, écriture (#62, lot 3, docs/plan-mcp.md) : les demandes du serveur `--mcp` sont
// appliquées ici, dans l'app ouverte, par les actions du store. Tout ce que l'assistant écrit est marqué « IA »
// (champs `ia` d'une carte, `<span data-ia>` d'un texte, note [[ia]] du Fountain), noté dans `ia-journal.md`, et fait
// une seule étape d'annulation. Avant de remplacer le texte d'une scène, une version en est gardée.
// La première partie (résolution, marques, Fountain) est pure et testée ; `applyMcpRequest` agit sur le store.

import { canInsertIntoScene, type InsertWhere } from "./insertCard";
import type { Messages } from "./i18n";
import { CARD_TYPES, type CardData, type CardType, type ProjectKind } from "./types";
import { vocab } from "./vocab";
import { ARC_TYPES, CARD_REF_FIELDS, CHOICE_FIELDS, SCENE_STATUSES, isCardRefField, sheetFields } from "./character";
import { IA_TYPES, withIaField } from "./atelier";
import { markdownToHtml } from "./storage/markdown";
import { newId } from "./projectState";
import { parse } from "./screenplay/parse";
import type { Screenplay, ScreenplayElement } from "./screenplay/model";
import { headingOf, sceneBody, setSceneBody } from "./screenplay/sceneText";
import { synopsisEnd } from "./screenplay/scenes";
import { blocks, moveBlock } from "./screenplay/sequence";
import { sceneEnd } from "./screenplay/sceneText";
import { allEpisodes, episodeOfCard, episodeScript, seriesOf } from "./screenplay/series";
import { SCREENPLAY_TEMPLATES, applyTemplate, isScreenplayTemplate, screenplayPlan, type ScreenplayTemplate } from "./screenplay/template";
import { NOVEL_TEMPLATES, beatText, templateBeats, type Plan, type PlanTemplate } from "./plan";
import { COMMENT_TYPES, type Comments } from "./comments";
import { PITCH_TEXTS, formOf, type Pitch, type PitchText } from "./pitch";
import { pitchLabels } from "./feasibility";
import { PAGE_KINDS, type PageKind } from "./book";
import { WIRE_FIELDS, type WireField } from "./wires";
import { readGoals, type Goals } from "./stats";
import type { ReplaceRequest } from "./replace";
import { foldName } from "./names";
import { countWords } from "./manuscript";
import { END_TARGET, choicesIn, cleanLabel, withChoices, withEnding, withoutChoices, type ChoiceLine } from "./interactive/choices";
import { condIdentifiers, effectSource, parseCond, parseEffect } from "./interactive/conditions";
import { condFor, effectFor, isFactName, type Fact } from "./interactive/facts";

/** Une demande du serveur (fichier `req-<id>.json` de la file). */
export interface McpRequest {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  /** Nom du client MCP (Claude Desktop…), pour le journal. */
  client?: string;
}

export interface McpAnswer {
  ok: boolean;
  text: string;
}

const fold = (s: string) => foldName(s).replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").trim();

// ---------- Résolution (pur) ----------

/** Une carte par son identifiant, son titre exact (sans casse ni accents), puis un titre qui le contient. */
export function findCard<T extends Pick<CardData, "id" | "title">>(cards: readonly T[], wanted: string): T | null {
  const w = wanted.trim();
  if (!w) return null;
  const f = fold(w);
  return cards.find((c) => c.id === w) ?? cards.find((c) => fold(c.title) === f) ?? (f.length >= 3 ? cards.find((c) => fold(c.title).includes(f)) : undefined) ?? null;
}

/** Noms anglais courants des types, pour une IA qui ne connaît pas les clés de MondoWrite. */
const ENGLISH_TYPES: Record<string, CardType> = {
  idea: "idee", character: "personnage", place: "lieu", location: "lieu", setting: "lieu", scene: "scene", plot: "intrigue", subplot: "intrigue",
  storyline: "intrigue", group: "groupe", faction: "groupe", object: "objet", item: "objet", prop: "objet", event: "evenement", rule: "regle",
  term: "terme", word: "terme", glossary: "terme", jargon: "terme", slang: "terme",
  snippet: "fragment", fragment: "fragment", excerpt: "fragment", passage: "fragment",
  secret: "secret", theme: "theme", question: "question", link: "lien", episode: "episode",
};

/** Types qu'on ne crée pas par l'assistant : ils demandent un fichier (image, PDF). */
const NO_CREATE: ReadonlySet<CardType> = new Set(["image", "document"]);

/** Type d'une carte d'après sa clé, son libellé (dans la langue de l'interface) ou son nom anglais. */
export function cardTypeOf(wanted: string, t: Messages, kind: ProjectKind): CardType | null {
  const f = fold(wanted);
  if (!f) return null;
  const types = vocab(t, kind).types;
  const byKey = CARD_TYPES.find((type) => type === f);
  if (byKey) return byKey;
  const byLabel = CARD_TYPES.find((type) => fold(types[type].label) === f || fold(types[type].section) === f);
  return byLabel ?? ENGLISH_TYPES[f.replace(/s$/, "")] ?? ENGLISH_TYPES[f] ?? null;
}

/** Valeurs permises d'un champ à choix, avec leurs libellés : la valeur écrite est toujours la clé. */
function choicesOf(key: string, t: Messages): Record<string, string> | null {
  if (key in CHOICE_FIELDS) {
    const labels = (t.fiche.values as Record<string, Record<string, string>>)[key] ?? {};
    return Object.fromEntries((CHOICE_FIELDS as Record<string, readonly string[]>)[key].map((v) => [v, labels[v] ?? v]));
  }
  if (key === "statut") return Object.fromEntries(SCENE_STATUSES.map((v) => [v, t.sceneStatus.values[v]]));
  if (key === "arcType") return Object.fromEntries(ARC_TYPES.map((v) => [v, t.character.arcTypes[v]]));
  if (key === "principal") return { oui: "oui" };
  return null;
}

export interface FieldsResult {
  /** Clés de la fiche → valeurs telles qu'elles s'écrivent dans le fichier. */
  fiche: Record<string, string>;
  /** Ce qui n'a pas pu entrer dans la fiche (champ inconnu, valeur hors liste), à dire à l'IA. */
  refused: string[];
}

/**
 * Autres noms qu'un assistant donne à un champ (repliés par `fold`) : « Révélé dans » pour la révélation d'un secret.
 * Seulement des noms sans ambiguïté pour le type qui a ce champ.
 */
const FIELD_ALIASES: Record<string, readonly string[]> = {
  revelation: ["revelation", "revele", "revele dans", "revele par", "revelee dans", "quand il eclate", "eclate", "reveal", "revealed", "revealed in", "revealed by"],
  indices: ["indice", "clue", "clues", "hints"],
};

/** Les champs de la fiche d'un type, avec leur libellé (« revelation (Quand et comment il éclate) ») : dit ce qui s'écrit. */
export function fieldList(type: CardType, t: Messages): string {
  const maps: Record<string, string>[] = [(t.fiche.typeLabels as Record<string, Record<string, string>>)[type] ?? {}, t.fiche.fields, t.character.fields];
  return (sheetFields(type) as readonly string[]).map((k) => {
    const label = maps.find((m) => m[k])?.[k];
    return label ? `${k} (${label})` : k;
  }).join(", ");
}

/**
 * Champs donnés par l'IA (par clé ou par libellé) → champs de la fiche d'une carte de ce type. Un champ à choix
 * n'accepte qu'une de ses valeurs (clé ou libellé) ; un champ-référence (point de vue…) prend le titre d'une carte
 * du bon type et garde son identifiant.
 */
export function resolveFields(type: CardType, fields: unknown, t: Messages, cards: readonly CardData[]): FieldsResult {
  const out: FieldsResult = { fiche: {}, refused: [] };
  if (!fields || typeof fields !== "object") return out;
  const keys = sheetFields(type) as readonly string[];
  // Tous les libellés d'un champ comptent : celui propre au type (« Objectif de la scène ») comme le général (« Ce qu'il veut »).
  // Le moteur d'un personnage a ses propres libellés (« Veut », « A besoin de »), ceux que l'auteur voit dans la Bible.
  const labelMaps: Record<string, string>[] = [(t.fiche.typeLabels as Record<string, Record<string, string>>)[type] ?? {}, t.fiche.fields, t.character.fields, t.character.motor.labels];
  const labelled = (k: string, f: string) => labelMaps.some((m) => m[k] && fold(m[k]) === f);
  for (const [name, raw] of Object.entries(fields as Record<string, unknown>)) {
    const value = str(raw);
    const f = fold(name);
    const key = keys.find((k) => fold(k) === f) ?? keys.find((k) => labelled(k, f)) ?? keys.find((k) => FIELD_ALIASES[k]?.includes(f));
    if (!key) {
      out.refused.push(name);
      continue;
    }
    if (!value) {
      out.fiche[key] = "";
      continue;
    }
    const choices = choicesOf(key, t);
    if (choices) {
      const fv = fold(value);
      const pick = Object.entries(choices).find(([k, label]) => fold(k) === fv || fold(label) === fv)?.[0];
      if (pick) out.fiche[key] = pick;
      else out.refused.push(`${name} (${Object.values(choices).join(", ")})`);
      continue;
    }
    if (isCardRefField(key)) {
      const target = findCard(cards.filter((c) => c.type === CARD_REF_FIELDS[key]), value);
      if (target) out.fiche[key] = target.id;
      else out.refused.push(`${name} : ${value}`);
      continue;
    }
    out.fiche[key] = value;
  }
  return out;
}

/** Markdown de l'IA → HTML d'un éditeur, chaque paragraphe marqué « IA » (une seule marque pour tout le passage). */
export function iaHtml(md: string, markId: string = newId()): string {
  // Sans les retours entre blocs que laisse le Markdown (ceux de l'éditeur n'en ont pas).
  const html = markdownToHtml(md.replace(/\r\n/g, "\n")).replace(/(<\/(?:p|h[1-3]|ul|ol|li|blockquote)>)\s+/g, "$1").trim();
  if (!html) return "";
  // Le contenu de chaque bloc de texte passe dans <span data-ia> : titres, paragraphes, éléments de liste.
  return html.replace(/<(p|h[1-3]|li)>([\s\S]*?)<\/\1>/g, (all, tag: string, inner: string) => (inner.trim() && !inner.startsWith("<p>") ? `<${tag}><span data-ia="${markId}">${inner}</span></${tag}>` : all));
}

/** Texte Fountain d'une scène (sans en-tête) → éléments marqués « IA ». Un en-tête de scène est refusé : null. */
export function iaFountain(text: string): ScreenplayElement[] | null {
  // Une ligne vide en tête : jamais lu comme une page de titre.
  const elements = parse(`\n${text.replace(/\r\n/g, "\n")}`).elements.filter((el) => el.type !== "pageBreak" || el.text);
  if (elements.some((el) => el.type === "sceneHeading" || el.type === "section")) return null;
  return elements.map((el) => (IA_TYPES.has(el.type) && el.text.trim() ? { ...el, ia: true } : el));
}

/** Synopsis Fountain d'une scène remplacé par une ligne marquée « IA ». Même scénario si la scène n'existe pas. */
export function withIaSynopsis(sp: Screenplay, cardId: string, synopsis: string): Screenplay {
  const at = headingOf(sp.elements, cardId);
  if (at < 0) return sp;
  const end = synopsisEnd(sp.elements, at);
  const line: ScreenplayElement[] = synopsis.trim() ? [{ type: "synopsis", text: synopsis.trim().replace(/\s+/g, " "), ia: true }] : [];
  return { ...sp, elements: [...sp.elements.slice(0, at + 1), ...line, ...sp.elements.slice(end)] };
}

/** Corps d'une scène Fountain : ajout à la fin ou remplacement par les éléments de l'IA. */
export function withSceneText(sp: Screenplay, cardId: string, added: ScreenplayElement[], replace: boolean): Screenplay {
  const at = headingOf(sp.elements, cardId);
  if (at < 0) return sp;
  const body = replace ? added : [...sceneBody(sp.elements, at), ...added];
  return { ...sp, elements: setSceneBody(sp.elements, at, body) };
}

// ---------- Passages cités, coupure, série, gabarits, couverture (pur) ----------

/** Texte comparé sans les différences de frappe : espaces insécables et apostrophes courbes (même longueur). */
const loose = (s: string) => s.replace(/[\u00a0\u202f]/g, " ").replace(/[’‘]/g, "'");

/**
 * Pose la marque d'un commentaire (`<span data-comment>`) sur un passage cité mot pour mot, dans un seul nœud de
 * texte (pas à cheval sur une mise en forme). null si le passage n'est pas trouvé tel quel.
 */
export function markQuoteInHtml(html: string, quote: string, id: string): string | null {
  const q = loose(quote.trim());
  if (!q) return null;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const at = loose(node.data).indexOf(q);
    if (at < 0) continue;
    const middle = node.splitText(at);
    middle.splitText(q.length);
    const span = doc.createElement("span");
    span.setAttribute("data-comment", id);
    middle.parentNode!.replaceChild(span, middle);
    span.appendChild(middle);
    return doc.body.innerHTML;
  }
  return null;
}

/** Scénario : le commentaire `id` noté sur l'action ou la réplique de la scène qui contient le passage cité. */
export function commentInScene(sp: Screenplay, cardId: string, quote: string, id: string): Screenplay | null {
  const at = headingOf(sp.elements, cardId);
  const q = loose(quote.trim());
  if (at < 0 || !q) return null;
  const end = sceneEnd(sp.elements, at);
  for (let i = at + 1; i < end; i++) {
    const el = sp.elements[i];
    if (!COMMENT_TYPES.has(el.type) || !loose(el.text).includes(q)) continue;
    const elements = sp.elements.slice();
    elements[i] = { ...el, comments: [...(el.comments ?? []), id] };
    return { ...sp, elements };
  }
  return null;
}

/** Roman : le texte d'une scène coupé avant le paragraphe (bloc de premier niveau) qui contient `at`. */
export function splitHtmlAt(html: string, at: string): [string, string] | null {
  const q = loose(at.trim());
  if (!q) return null;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const blocks = Array.from(doc.body.children);
  const i = blocks.findIndex((b) => loose(b.textContent ?? "").includes(q));
  if (i <= 0) return null;
  return [blocks.slice(0, i).map((b) => b.outerHTML).join(""), blocks.slice(i).map((b) => b.outerHTML).join("")];
}

export interface SeriesPart {
  kind: "season" | "episode";
  id: string;
  label: string;
}

/** Une saison (« saison 2 », titre, identifiant) ou un épisode (« 2.3 », numéro, titre, identifiant) d'une série. */
export function findSeriesPart(sp: Screenplay, wanted: string): SeriesPart | null {
  const w = wanted.trim();
  if (!w) return null;
  const seasons = seriesOf(sp.elements).filter((s) => s.id);
  const seasonNo = (id: string | null) => seasons.findIndex((s) => s.id === id) + 1;
  const season = /^(saison|season|s)\s*(\d+)$/i.exec(w);
  if (season) {
    const s = seasons[Number(season[2]) - 1];
    return s?.id ? { kind: "season", id: s.id, label: s.title || `saison ${season[2]}` } : null;
  }
  const episodes = allEpisodes(sp.elements);
  const label = (e: (typeof episodes)[number]) => `épisode ${seasonNo(e.season) ? `${seasonNo(e.season)}.` : ""}${e.number}${e.title ? ` « ${e.title} »` : ""}`;
  const pair = /^(?:ép(?:isode)?\.?\s*|e\s*)?(\d+)[.x](\d+)$/i.exec(w) ?? /^s(\d+)\s*e(\d+)$/i.exec(w);
  if (pair) {
    const e = episodes.find((x) => seasonNo(x.season) === Number(pair[1]) && x.number === Number(pair[2]));
    return e ? { kind: "episode", id: e.id, label: label(e) } : null;
  }
  const single = /^(?:ép(?:isode)?\.?\s*|episode\s*|e\s*)?(\d+)$/i.exec(w);
  if (single) {
    // Un seul numéro : son rang dans toute la série.
    const e = episodes[Number(single[1]) - 1];
    return e ? { kind: "episode", id: e.id, label: label(e) } : null;
  }
  const byId = episodes.find((e) => e.id === w);
  if (byId) return { kind: "episode", id: byId.id, label: label(byId) };
  const s = seasons.find((x) => x.id === w);
  if (s?.id) return { kind: "season", id: s.id, label: s.title };
  const ep = findCard(episodes, w);
  if (ep) return { kind: "episode", id: ep.id, label: label(ep) };
  const st = findCard(seasons.map((x) => ({ id: x.id!, title: x.title })), w);
  return st ? { kind: "season", id: st.id, label: st.title } : null;
}

/** Gabarit par sa clé ou son nom (dans la langue de l'interface) ; null : aucun (« aucun », « libre »). */
export function templateOf(wanted: string, kind: ProjectKind, t: Messages): PlanTemplate | ScreenplayTemplate | null | undefined {
  const f = fold(wanted);
  if (["aucun", "none", "rien", "sans"].includes(f)) return kind === "scenario" ? null : "libre";
  const list: readonly string[] = kind === "scenario" ? SCREENPLAY_TEMPLATES : NOVEL_TEMPLATES;
  const names = t.plan.templates as Record<string, string>;
  const key = list.find((k) => fold(k) === f) ?? list.find((k) => fold(names[k] ?? "") === f) ?? (f.length >= 4 ? list.find((k) => fold(names[k] ?? "").includes(f)) : undefined);
  if (!key) return f === "libre" && kind === "scenario" ? null : undefined;
  return key as PlanTemplate;
}

/** Cases du gabarit en place pour cette scène (plan d'un roman ; sections de son épisode dans un scénario). */
export function beatsFor(kind: ProjectKind, plan: Plan, sp: Screenplay | null, sceneId: string, t: Messages): { key: string; label: string }[] {
  const dict = t.plan.beats as Record<string, { label: string; hint: string }>;
  if (kind !== "scenario") return templateBeats(plan.template, plan.custom).map((key) => ({ key, label: beatText(key, dict, plan.custom).label }));
  if (!sp) return [];
  const local = screenplayPlan(episodeScript(sp, episodeOfCard(sp, sceneId)).elements);
  return templateBeats(local.template, local.custom).map((key) => ({ key, label: beatText(key, dict, local.custom).label }));
}

/** Champ de la couverture par sa clé ou son libellé. */
export function pitchKeyOf(wanted: string, kind: ProjectKind, pitch: Pitch, t: Messages): PitchText | null {
  const f = fold(wanted);
  const labels = pitchLabels(t.pitch, formOf(kind, pitch)).fields as Record<string, string>;
  const english: Record<string, PitchText> = { summary: "resume", synopsis: "resume", comparables: "comps", intent: "intention", "note d'intention": "intention" };
  return PITCH_TEXTS.find((k) => fold(k) === f) ?? PITCH_TEXTS.find((k) => labels[k] && fold(labels[k]) === f) ?? english[f] ?? null;
}

/**
 * Mentions écrites par l'IA : `[[Titre]]` devient une vraie mention de la carte (`[@Titre](cosmos:<id>)`, la forme
 * du disque), une carte inconnue redevient du texte simple. Rend aussi les cartes citées (pour tirer leur fil).
 */
export function withMentions<T extends Pick<CardData, "id" | "title">>(md: string, cards: readonly T[]): { md: string; ids: string[] } {
  const ids: string[] = [];
  const out = md.replace(/\[\[([^\[\]\n]{1,120})\]\]/g, (_all, name: string) => {
    const card = findCard(cards, name);
    if (!card || !card.title.trim()) return name;
    if (!ids.includes(card.id)) ids.push(card.id);
    return `[@${card.title.trim().replace(/[[\]]/g, "")}](cosmos:${card.id})`;
  });
  return { md: out, ids };
}

/**
 * Roman : remplace un passage cité mot pour mot (dans un seul nœud de texte) par le texte de l'IA, marqué
 * `<span data-ia>`. null si le passage n'est pas trouvé tel quel.
 */
export function replaceQuoteInHtml(html: string, quote: string, text: string, markId: string = newId()): string | null {
  const q = loose(quote.trim());
  if (!q) return null;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const at = loose(node.data).indexOf(q);
    if (at < 0) continue;
    const middle = node.splitText(at);
    middle.splitText(q.length);
    const span = doc.createElement("span");
    span.setAttribute("data-ia", markId);
    span.textContent = text;
    middle.parentNode!.replaceChild(span, middle);
    return doc.body.innerHTML;
  }
  return null;
}

/** Scénario : le passage cité remplacé dans l'élément de la scène qui le contient, élément marqué « IA ». */
export function replaceQuoteInScene(sp: Screenplay, cardId: string, quote: string, text: string): Screenplay | null {
  const at = headingOf(sp.elements, cardId);
  const q = loose(quote.trim());
  if (at < 0 || !q) return null;
  const end = sceneEnd(sp.elements, at);
  for (let i = synopsisEnd(sp.elements, at); i < end; i++) {
    const el = sp.elements[i];
    if (!IA_TYPES.has(el.type)) continue;
    const pos = loose(el.text).indexOf(q);
    if (pos < 0) continue;
    const elements = sp.elements.slice();
    elements[i] = { ...el, text: el.text.slice(0, pos) + text + el.text.slice(pos + q.length), ia: true };
    return { ...sp, elements };
  }
  return null;
}

/** Page du livre par sa clé ou son libellé (« Dédicace »). */
export function pageKindOf(wanted: string, t: Messages): PageKind | null {
  const f = fold(wanted);
  const kinds = t.book.kinds as Record<string, string>;
  return PAGE_KINDS.find((k) => fold(k) === f || fold(kinds[k] ?? "") === f) ?? null;
}

/** Champs de la fiche d'un fil par clé ou libellé. */
function wireFieldsOf(fields: unknown, t: Messages): { set: [WireField, string][]; refused: string[] } {
  const out = { set: [] as [WireField, string][], refused: [] as string[] };
  if (!fields || typeof fields !== "object") return out;
  const labels = t.bible.wireFields as Record<string, string>;
  for (const [name, raw] of Object.entries(fields as Record<string, unknown>)) {
    const f = fold(name);
    const key = WIRE_FIELDS.find((k) => fold(k) === f || fold(labels[k] ?? "") === f);
    if (key) out.set.push([key, str(raw)]);
    else out.refused.push(name);
  }
  return out;
}

// ---------- Application dans le store ----------

/** Ce que l'application lit et appelle : le store (passé par l'appelant, pour garder ce module testable). */
/**
 * Scénario : déplace la scène reliée à `id` juste avant ou après celle reliée à `target`, avec son texte (blocs du
 * séquencier, `moveBlock`). Rend le même scénario si l'une des deux n'y est pas ou si rien ne bouge.
 */
export function moveScreenplayScene(sp: Screenplay, id: string, target: string, side: "before" | "after"): Screenplay {
  const list = blocks(sp.elements);
  const from = list.findIndex((b) => b.kind === "scene" && b.cardId === id);
  const at = list.findIndex((b) => b.kind === "scene" && b.cardId === target);
  if (from < 0 || at < 0 || from === at) return sp;
  // Place visée une fois le bloc retiré de la liste.
  const base = at > from ? at - 1 : at;
  const to = side === "before" ? base : base + 1;
  const elements = moveBlock(sp.elements, from, to);
  return elements === sp.elements ? sp : { ...sp, elements };
}

export interface McpStore {
  kind: ProjectKind;
  cards: () => CardData[];
  screenplay: () => Screenplay | null;
  manuscript: () => Record<string, string>;
  /** Scènes dans l'ordre du récit, numérotées comme les voit l'IA (instantané). */
  scenes: () => { n: number; id: string; title: string }[];
  /** Une seule étape d'annulation pour tout ce que fait `fn`. */
  batch: <T>(fn: () => T) => T;
  addTitledCard: (type: CardType, title: string) => string;
  updateCard: (id: string, patch: Partial<Omit<CardData, "id">>) => void;
  linkCards: (source: string, target: string, label: string) => void;
  addQuestionAbout: (title: string, cardIds: string[]) => string;
  setManuscriptText: (id: string, html: string) => void;
  setScreenplay: (sp: Screenplay, undoable?: boolean) => void;
  keepVersion: (cardId: string, title?: string) => Promise<string | null>;
  log: (target: string, words: number, client: string) => void;
  /** Roman : une scène avant ou après une autre (case et chapitre de la voisine). Faux si rien ne bouge. */
  moveBookScene: (id: string, target: string, side: "before" | "after") => boolean;
  /** Roman : chapitres dans l'ordre du récit, numérotés. */
  chapters: () => { n: number; id: string; title: string }[];
  startChapterAt: (sceneId: string) => string | null;
  renameChapter: (id: string, title: string) => void;
  deleteChapter: (id: string) => void;
  moveChapter: (id: string, before: string | null) => void;
  edges: () => { id: string; source: string; target: string }[];
  plan: () => Plan;
  pitch: () => Pitch;
  comments: () => Comments;
  /** Commentaire de l'assistant sur un passage déjà marqué dans le texte (sans prendre le focus de l'auteur). */
  addComment: (cardId: string, id: string, quote: string, text: string) => void;
  resolveComment: (cardId: string, id: string, resolved: boolean) => void;
  addEpisode: (season: string | null) => string | null;
  addSeason: () => string | null;
  renameSeriesPart: (id: string, title: string) => void;
  setEpisodeSynopsis: (id: string, text: string) => void;
  moveSeriesPart: (id: string, way: -1 | 1) => void;
  placeInEpisode: (id: string, episode: string) => void;
  placeInBeat: (id: string, beat: string) => void;
  setPlanTemplate: (template: PlanTemplate) => void;
  nextMergeable: (id: string) => string | null;
  joinScenes: (from: string, into: string) => boolean;
  /** « Insérer dans une scène… » (#240) : le texte d'une carte Fragment ou Idée rejoint la scène, la carte part à la corbeille. */
  insertCardIntoScene: (card: string, scene: string, where: InsertWhere) => boolean;
  splitScene: (afterId: string, html: string) => string | null;
  trash: (ids: string[]) => void;
  removeLink: (id: string) => void;
  /** Rechercher et remplacer ; rend le nombre de remplacements. */
  replace: (req: ReplaceRequest) => number;
  /** « Renommer partout », avec les garde-fous de la fenêtre : rend les remplacements faits et ceux laissés. */
  rename: (id: string, name: string) => { count: number; skipped: number };
  setCoverIa: (key: PitchText, text: string, client: string) => void;
  /** Cadre titré autour de ces cartes (ou vide). Rend son identifiant. */
  frame: (title: string, ids: string[]) => string;
  organize: () => void;
  trashed: () => CardData[];
  restore: (id: string) => void;
  renameLink: (id: string, label: string) => void;
  setWireFiche: (id: string, field: WireField, value: string) => void;
  /** Préparer et payer (#119) : la scène qui prépare l'autre bout du fil, ou null. */
  setLinkSetup: (id: string, setup: string | null) => void;
  frames: () => { id: string; title: string }[];
  renameFrame: (id: string, title: string) => void;
  deleteFrame: (id: string) => void;
  setTitle: (title: string) => void;
  goals: () => Goals;
  setGoals: (goals: Goals) => void;
  /** Roman interactif montré à l'auteur (#84, lot 6) : noms des scènes et faits ; null sinon. */
  interactive?: () => McpInteractive | null;
}

export interface McpInteractive {
  /** Nom de chaque scène dans les choix (`sceneSlugs`). */
  slugs: ReadonlyMap<string, string>;
  facts: readonly Fact[];
  /** Fait au libellé donné : le même s'il existe (libellé ou nom), sinon créé. Rend son nom. */
  createFact: (label: string) => string | null;
  /** Oublie le libellé d'un fait (un fait qu'aucun choix n'emploie disparaît alors de la liste). */
  forgetFact: (name: string) => void;
}

/** Un fait désigné par son libellé ou son nom (sans casse ni accents). */
function findFact(facts: readonly Fact[], wanted: string): Fact | null {
  const w = foldName(wanted);
  return facts.find((f) => foldName(f.label) === w || foldName(f.name) === w) ?? null;
}

/** Roman interactif : un choix demandé par l'assistant, écrit dans la syntaxe du bloc `choix`. */
export function choiceFromRequest(
  raw: unknown,
  ix: McpInteractive,
  sceneOf: (wanted: string) => { id: string } | null,
): { line: Extract<ChoiceLine, { kind: "choice" }> } | { error: string } {
  if (!raw || typeof raw !== "object") return { error: "Chaque choix est un objet { text, to, only_if?, only_if_not?, gives?, condition?, effects? }." };
  const c = raw as Record<string, unknown>;
  const label = cleanLabel(str(c.text ?? c.label));
  // `text: ""` (donné exprès) fait un simple « Continuer » ; sans `text`, c'est un oubli.
  if (!label && typeof (c.text ?? c.label) !== "string") return { error: "Un choix sans texte : donne `text`, ce que lit le lecteur (\"\" pour un simple « Continuer »)." };
  const to = str(c.to);
  let target: string;
  if (!to || /^(end|fin|END)$/i.test(to)) target = END_TARGET;
  else {
    const scene = sceneOf(to);
    const slug = scene ? ix.slugs.get(scene.id) : undefined;
    if (!slug) return { error: `Scène visée introuvable : « ${to} ». Donne un numéro, un titre, ou « end ».` };
    target = slug;
  }
  // Un fait demandé : il doit exister (ou se créer) ; jamais une condition écrite à la main.
  const factName = (wanted: string): string | null => findFact(ix.facts, wanted)?.name ?? ix.createFact(wanted);
  let cond: string | undefined;
  const onlyIf = str(c.only_if);
  const onlyIfNot = str(c.only_if_not);
  if (onlyIf && onlyIfNot) return { error: "Donne `only_if` ou `only_if_not`, pas les deux." };
  if (onlyIf || onlyIfNot) {
    const name = factName(onlyIf || onlyIfNot);
    if (!name) return { error: `Fait impossible à nommer : « ${onlyIf || onlyIfNot} ».` };
    cond = condFor(name, !!onlyIfNot);
  }
  // Condition plus riche (novembre 2026) : faits et compteurs par leur nom, comparés à un nombre, « and », « or »,
  // « not » et parenthèses. Lue avant d'être écrite : jamais une expression que MondoWrite ne sait pas relire.
  const written = str(c.condition ?? c.if);
  if (written) {
    const parsed = parseCond(written);
    if (!parsed) return { error: `Condition illisible : « ${written} ». Écris des noms de faits ou de compteurs, des nombres, and, or, not, ==, !=, <, <=, >, >= et des parenthèses.` };
    const unknown = condIdentifiers(parsed).filter((n) => !isFactName(n) || n === END_TARGET);
    if (unknown.length) return { error: `Nom impossible dans une condition : ${unknown.join(", ")}.` };
    cond = cond ? `${cond} and (${written.trim()})` : written.trim();
  }
  let effects: string[] | undefined;
  const gives = str(c.gives);
  if (gives) {
    const name = factName(gives);
    if (!name) return { error: `Fait impossible à nommer : « ${gives} ».` };
    effects = [effectFor(name)];
  }
  const rawEffects = Array.isArray(c.effects) ? c.effects : c.effects ? [c.effects] : [];
  const slugNames = new Set(ix.slugs.values());
  for (const raw of rawEffects) {
    const e = parseEffect(str(raw));
    if (!e) return { error: `Effet illisible : « ${str(raw)} ». Écris \`fait = true\`, \`fait = false\`, \`compteur = 3\`, \`compteur += 1\` ou \`compteur -= 1\`.` };
    if (slugNames.has(e.name)) return { error: `« ${e.name} » est le nom d'une scène : un fait ou un compteur doit porter un autre nom.` };
    effects = [...(effects ?? []), effectSource(e)];
  }
  // Renvoi caché (lot 12) : pas imprimé, le texte de la scène dit comment trouver la suite.
  const hidden = c.hidden === true;
  // Type de fin (lot 14), seulement pour un choix qui finit l'histoire.
  const ending = target === END_TARGET && (c.ending === "good" || c.ending === "bad") ? c.ending : undefined;
  return { line: { kind: "choice", label, target, ...(cond ? { cond } : {}), ...(effects ? { effects } : {}), ...(hidden ? { hidden: true } : {}), ...(ending ? { ending } : {}) } };
}

/** Choix demandés par l'assistant (set_choices, create_scene) : lus et vérifiés, ou la première erreur. */
function choicesFromRequest(list: unknown[], store: McpStore, ix: McpInteractive): { lines: Extract<ChoiceLine, { kind: "choice" }>[] } | { error: string } {
  const lines: Extract<ChoiceLine, { kind: "choice" }>[] = [];
  for (const raw of list) {
    const got = choiceFromRequest(raw, store.interactive?.() ?? ix, (w) => findScene(store, w));
    if ("error" in got) return got;
    lines.push(got.line);
  }
  return { lines };
}

/**
 * Ce qui cloche dans des choix écrits à la main (un bloc `choix` dans le texte d'une scène) : destination inconnue,
 * condition ou effet que MondoWrite ne relit pas. Des remarques, jamais un refus : la scène visée peut venir ensuite.
 */
export function choiceRemarks(lines: readonly ChoiceLine[], slugs: ReadonlyMap<string, string>): string[] {
  const names = new Set(slugs.values());
  const out: string[] = [];
  for (const l of lines) {
    if (l.kind !== "choice") continue;
    const label = l.label.trim() || "…";
    if (l.target !== END_TARGET && !names.has(l.target)) out.push(`« ${label} » mène à « ${l.target} », qu'aucune scène ne porte (noms : titre en minuscules, sans accents, « _ » entre les mots)`);
    if (l.cond?.trim() && !parseCond(l.cond)) out.push(`« ${label} » : condition « ${l.cond.trim()} » illisible`);
    for (const e of l.effects ?? []) if (!parseEffect(e)) out.push(`« ${label} » : effet « ${e} » illisible`);
  }
  return out;
}

const plainWords = (html: string) => countWords(html);

/** Une scène désignée par son numéro dans le récit, son identifiant ou son titre. */
function findScene(store: McpStore, wanted: string): { n: number; id: string; title: string } | null {
  const scenes = store.scenes();
  const n = /^\d+$/.test(wanted.trim()) ? Number(wanted.trim()) : NaN;
  return scenes.find((s) => s.n === n) ?? findCard(scenes, wanted);
}

const fail = (text: string): McpAnswer => ({ ok: false, text });

/** Un chapitre désigné par son numéro, son identifiant ou son titre. */
function findChapter(store: McpStore, wanted: string): { n: number; id: string; title: string } | null {
  const list = store.chapters();
  const w = wanted.trim().replace(/^(chapitre|chapter|ch\.?)\s*/i, "");
  const n = /^\d+$/.test(w) ? Number(w) : NaN;
  return list.find((c) => c.n === n) ?? list.find((c) => c.id === w) ?? findCard(list.filter((c) => c.title), wanted);
}

const chapterName = (c: { n: number; title: string }) => (c.title ? `chapitre ${c.n} « ${c.title} »` : `chapitre ${c.n}`);
const PAGE_NO_CHOICES = "Une page du livre (titre, prologue…) n'a pas de choix : le lecteur commence à la première scène du récit. Le mode d'emploi du livre-jeu est écrit par MondoWrite à l'export. / Book pages have no choices.";
const INTERACTIVE_NO_CHAPTERS = "Un roman interactif n'a pas de chapitres : ses scènes se suivent par les choix, pas par l'ordre du livre. / Interactive novels have no chapters.";
const NO_CHAPTERS = "Un scénario n'a pas de chapitres : ses parties sont les saisons, épisodes et sections du séquencier. / Screenplays have no chapters.";

/** Applique une demande d'écriture. Rend le message que l'IA reçoit. */
export async function applyMcpRequest(req: McpRequest, store: McpStore, t: Messages): Promise<McpAnswer> {
  const a = req.args ?? {};
  const client = req.client || "MCP";
  const cards = store.cards();
  const typeLabel = (type: CardType) => vocab(t, store.kind).types[type].label;
  // Texte de l'IA avec ses mentions `[[Titre]]` ; les cartes citées reçoivent leur fil, comme une mention tapée.
  const rich = (md: string, from: string | null) => {
    const m = withMentions(md, store.cards());
    if (from) for (const id of m.ids) if (id !== from) store.linkCards(from, id, "");
    return iaHtml(m.md);
  };

  switch (req.tool) {
    case "create_card": {
      const type = cardTypeOf(str(a.type), t, store.kind);
      const title = str(a.title);
      if (!type || NO_CREATE.has(type)) return fail(`Type inconnu ou impossible à créer ici : « ${str(a.type)} ». / Unknown type.`);
      if (type === "scene") return fail("Pour une scène, utilise create_scene. / Use create_scene for scenes.");
      if (!title) return fail("Il faut un titre. / A title is needed.");
      const fields = resolveFields(type, a.fields, t, cards);
      const notes = str(a.notes);
      const id = store.batch(() => {
        const id = store.addTitledCard(type, title);
        const fiche = Object.fromEntries(Object.entries(fields.fiche).filter(([, v]) => v));
        let ia: string[] = withIaField(undefined, "title");
        for (const key of Object.keys(fiche)) ia = withIaField(ia, key);
        store.updateCard(id, { ...(notes ? { html: rich(notes, id) } : {}), ...(Object.keys(fiche).length > 0 ? { fiche } : {}), ia });
        return id;
      });
      store.log(title, countWords(`<p>${title} ${notes} ${Object.values(fields.fiche).join(" ")}</p>`), client);
      const refused = fields.refused.length > 0 ? ` Champs non repris : ${fields.refused.join(" ; ")}. Champs de la fiche : ${fieldList(type, t)}.` : "";
      return { ok: true, text: `Carte créée : « ${title} » (${typeLabel(type)}), id \`${id}\`.${refused}` };
    }

    case "update_card": {
      const card = findCard(cards, str(a.card));
      if (!card) return fail(`Carte introuvable : « ${str(a.card)} ». / Card not found.`);
      let type = card.type;
      if (str(a.type)) {
        const wanted = cardTypeOf(str(a.type), t, store.kind);
        if (!wanted || NO_CREATE.has(wanted)) return fail(`Type inconnu ou impossible ici : « ${str(a.type)} ». / Unknown type.`);
        if (NO_CREATE.has(card.type)) return fail("Une carte Image ou Document garde son type.");
        type = wanted;
      }
      const fields = resolveFields(type, a.fields, t, cards);
      const notes = str(a.notes);
      const replace = str(a.notes_mode) === "replace";
      const title = str(a.title);
      store.batch(() => {
        // Le type d'abord : une Scène qui devient autre chose garde son texte dans ses notes (updateCard).
        if (type !== card.type) store.updateCard(card.id, { type });
        const now = store.cards().find((c) => c.id === card.id) ?? card;
        let ia = now.ia;
        const fiche = { ...(now.fiche ?? {}) };
        for (const [key, value] of Object.entries(fields.fiche)) {
          if (value) {
            fiche[key] = value;
            ia = withIaField(ia, key);
          } else delete fiche[key];
        }
        if (title) ia = withIaField(ia, "title");
        const html = notes ? (replace ? rich(notes, card.id) : `${now.html ?? ""}${rich(notes, card.id)}`) : undefined;
        store.updateCard(card.id, {
          ...(title ? { title } : {}),
          ...(Object.keys(fields.fiche).length > 0 ? { fiche: Object.keys(fiche).length > 0 ? fiche : undefined } : {}),
          ...(html !== undefined ? { html } : {}),
          ia,
        });
      });
      store.log(title || card.title, countWords(`<p>${title} ${notes} ${Object.values(fields.fiche).join(" ")}</p>`), client);
      const refused = fields.refused.length > 0 ? ` Champs non repris : ${fields.refused.join(" ; ")}. Champs de la fiche : ${fieldList(type, t)}.` : "";
      const retyped = type !== card.type ? ` Elle est maintenant : ${typeLabel(type)}.` : "";
      return { ok: true, text: `Carte modifiée : « ${title || card.title} ».${retyped}${refused}` };
    }

    case "link_cards": {
      const from = findCard(cards, str(a.from));
      const to = findCard(cards, str(a.to));
      if (!from || !to) return fail(`Carte introuvable : « ${!from ? str(a.from) : str(a.to)} ».`);
      if (from.id === to.id) return fail("Une carte ne se relie pas à elle-même.");
      store.batch(() => store.linkCards(from.id, to.id, str(a.label).slice(0, 80)));
      store.log(`${from.title} → ${to.title}`, 0, client);
      return { ok: true, text: `Fil tiré : « ${from.title} » → « ${to.title} »${str(a.label) ? ` (${str(a.label)})` : ""}. (Rien n'est fait si elles étaient déjà reliées.)` };
    }

    case "add_question": {
      const question = str(a.question);
      if (!question) return fail("Il faut une question.");
      const about = (Array.isArray(a.about) ? a.about : []).map((x) => findCard(cards, str(x))).filter((c): c is CardData => c !== null);
      const id = store.batch(() => {
        const id = store.addQuestionAbout(question, about.map((c) => c.id));
        store.updateCard(id, { ia: ["title"] });
        return id;
      });
      store.log(question, countWords(`<p>${question}</p>`), client);
      return { ok: true, text: `Question posée à l'auteur (carte \`${id}\`)${about.length > 0 ? `, reliée à ${about.map((c) => `« ${c.title} »`).join(", ")}` : ""}.` };
    }

    case "create_scene": {
      const page = str(a.page) ? pageKindOf(str(a.page), t) : null;
      if (str(a.page) && (!page || store.kind === "scenario")) return fail(store.kind === "scenario" ? "Les pages du livre sont celles d'un roman." : `Page inconnue. Au choix : ${PAGE_KINDS.map((k) => (t.book.kinds as Record<string, string>)[k] ?? k).join(", ")}.`);
      const title = str(a.title) || (page ? ((t.book.kinds as Record<string, string>)[page] ?? "") : "");
      if (!title) return fail("Il faut un titre (scénario : un en-tête « INT. LIEU - JOUR »).");
      const synopsis = str(a.synopsis);
      const text = str(a.text);
      const body = store.kind === "scenario" && text ? iaFountain(text) : [];
      if (body === null) return fail("Le texte ne doit pas contenir d'en-tête de scène ni de section : une scène à la fois.");
      const id = store.batch(() => {
        const id = store.addTitledCard("scene", "");
        // Le titre après coup : dans un scénario, c'est lui qui fait entrer l'en-tête dans le Fountain (fin du récit).
        store.updateCard(id, { title, ia: ["title"], ...(page ? { page } : {}) });
        if (store.kind === "scenario") {
          let sp = store.screenplay();
          if (sp && synopsis) sp = withIaSynopsis(sp, id, synopsis);
          if (sp && body.length > 0) sp = withSceneText(sp, id, body, true);
          if (sp && sp !== store.screenplay()) store.setScreenplay(sp, true);
        } else if (synopsis) {
          store.updateCard(id, { fiche: { synopsis }, ia: ["title", "synopsis"] });
        }
        return id;
      });
      let note = "";
      if (store.kind !== "scenario" && text) {
        const ix = store.interactive?.() ?? null;
        // Un bloc de choix sur une page du livre, ou hors d'un roman interactif, n'a pas de sens : il est retiré.
        const keep = !!ix && !page;
        const html = store.batch(() => {
          const h = rich(text, id);
          store.setManuscriptText(id, keep ? h : withoutChoices(h));
          return h;
        });
        const lines = choicesIn(html);
        if (lines.length && !keep) note = ` Bloc de choix retiré : ${ix ? PAGE_NO_CHOICES : "ce projet n'est pas un roman interactif."}`;
        else if (lines.length && ix) {
          const remarks = choiceRemarks(lines, (store.interactive?.() ?? ix).slugs);
          if (remarks.length) note = ` À regarder dans les choix : ${remarks.join(" ; ")}.`;
        }
      }
      const wanted = Array.isArray(a.choices) ? a.choices : null;
      if (wanted && store.kind !== "scenario" && !page) {
        const ix = store.interactive?.() ?? null;
        if (!ix) note += " Choix ignorés : ce projet n'est pas un roman interactif.";
        else {
          const got = choicesFromRequest(wanted, store, ix);
          if ("error" in got) note += ` Choix non posés : ${got.error}`;
          else store.batch(() => store.setManuscriptText(id, withChoices(store.manuscript()[id] ?? "", got.lines)));
        }
      }
      store.log(title, countWords(`<p>${synopsis} ${text}</p>`), client);
      const n = store.scenes().find((s) => s.id === id)?.n;
      const slug = !page ? store.interactive?.()?.slugs.get(id) : undefined;
      return {
        ok: true,
        text: (page ? `Page du livre créée : « ${title} » (id \`${id}\`).` : `Scène créée : « ${title} »${n ? `, scène ${n}` : ""} (id \`${id}\`${slug ? `, nom dans les choix \`${slug}\`` : ""}).`) + note,
      };
    }

    case "set_scene_fields": {
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const card = store.cards().find((c) => c.id === scene.id);
      if (!card || card.type !== "scene") return fail("Cette scène n'a pas de carte : impossible d'écrire sa fiche d'ici.");
      const fields = resolveFields("scene", a.fields, t, store.cards());
      // Scénario : le synopsis vit dans le Fountain (ligne « = »), jamais dans la fiche.
      const synopsis = store.kind === "scenario" && "synopsis" in fields.fiche ? fields.fiche.synopsis : null;
      if (synopsis !== null) delete fields.fiche.synopsis;
      if (Object.keys(fields.fiche).length === 0 && synopsis === null) {
        const labels = { ...t.fiche.fields, ...((t.fiche.typeLabels as Record<string, Record<string, string>>).scene ?? {}) } as Record<string, string>;
        const known = (sheetFields("scene") as readonly string[]).map((k) => (labels[k] ? `${k} (${labels[k]})` : k)).join(", ");
        return fail(`Aucun champ reconnu${fields.refused.length ? ` : ${fields.refused.join(" ; ")}` : ""}. Champs de la fiche d'une scène : ${known}.`);
      }
      store.batch(() => {
        if (Object.keys(fields.fiche).length > 0) {
          let ia = card.ia;
          const fiche = { ...(card.fiche ?? {}) };
          for (const [key, value] of Object.entries(fields.fiche)) {
            if (value) {
              fiche[key] = value;
              // Un champ à choix ou une référence (statut, point de vue) n'est pas un texte de l'IA : pas de marque.
              if (!choicesOf(key, t) && !isCardRefField(key)) ia = withIaField(ia, key);
            } else delete fiche[key];
          }
          store.updateCard(card.id, { fiche: Object.keys(fiche).length > 0 ? fiche : undefined, ia });
        }
        if (synopsis !== null) {
          const sp = store.screenplay();
          if (sp) store.setScreenplay(withIaSynopsis(sp, card.id, synopsis), true);
        }
      });
      const written = [...Object.keys(fields.fiche), ...(synopsis !== null ? ["synopsis"] : [])];
      store.log(scene.title, countWords(`<p>${Object.values(fields.fiche).join(" ")} ${synopsis ?? ""}</p>`), client);
      const refused = fields.refused.length > 0 ? ` Champs non repris : ${fields.refused.join(" ; ")}.` : "";
      return { ok: true, text: `Fiche de la scène ${scene.n} « ${scene.title} » : ${written.join(", ")}.${refused}` };
    }

    case "set_scene_synopsis": {
      const scene = findScene(store, str(a.scene));
      const synopsis = str(a.synopsis);
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte : impossible de l'écrire d'ici.");
      store.batch(() => {
        if (store.kind === "scenario") {
          const sp = store.screenplay();
          if (sp) store.setScreenplay(withIaSynopsis(sp, scene.id, synopsis), true);
        } else {
          const card = store.cards().find((c) => c.id === scene.id);
          if (!card) return;
          const fiche = { ...(card.fiche ?? {}), synopsis };
          store.updateCard(card.id, { fiche, ia: withIaField(card.ia, "synopsis") });
        }
      });
      store.log(scene.title, countWords(`<p>${synopsis}</p>`), client);
      return { ok: true, text: `Synopsis de la scène ${scene.n} écrit.` };
    }

    case "write_scene": {
      const scene = findScene(store, str(a.scene));
      const text = typeof a.text === "string" ? a.text : "";
      const replace = str(a.mode) === "replace";
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte : impossible de l'écrire d'ici.");
      if (!text.trim() && !replace) return fail("Il faut du texte.");
      // Le filet : la scène telle qu'elle était, avant que l'IA la remplace (le manuscrit d'un roman n'est pas dans
      // l'historique d'annulation).
      let kept = false;
      let remarks: string[] = [];
      let choicesKept = false;
      if (replace) kept = (await store.keepVersion(scene.id, t.mcp.versionTitle)) !== null;
      if (store.kind === "scenario") {
        const added = iaFountain(text);
        if (added === null) return fail("Le texte ne doit pas contenir d'en-tête de scène ni de section : utilise create_scene pour une nouvelle scène.");
        const sp = store.screenplay();
        if (!sp) return fail("Ce scénario n'a pas encore de texte.");
        store.batch(() => store.setScreenplay(withSceneText(sp, scene.id, added, replace), true));
      } else {
        const before = store.manuscript()[scene.id] ?? "";
        const ix = store.interactive?.() ?? null;
        const isPage = !!store.cards().find((c) => c.id === scene.id)?.page;
        // Refusé avant tout : un bloc de choix là où il n'a pas de sens (rien n'est encore écrit, aucun fil tiré).
        if (/```\s*choix/i.test(text) && (!ix || isPage)) return fail(ix ? PAGE_NO_CHOICES : "Ce projet n'est pas un roman interactif : pas de bloc `choix`. / Not an interactive novel.");
        let added = "";
        let newLines: ChoiceLine[] = [];
        // Roman interactif : les choix restent en fin de scène. Un texte sans bloc garde ceux d'avant ; un texte qui
        // en apporte un les remplace (ou s'y ajoute, en ajout).
        const oldLines = choicesIn(before);
        let lines: ChoiceLine[] = oldLines;
        store.batch(() => {
          added = rich(text, scene.id);
          newLines = choicesIn(added);
          const body = replace ? withoutChoices(added) : `${withoutChoices(before)}${withoutChoices(added)}`;
          lines = newLines.length ? (replace ? newLines : [...oldLines, ...newLines]) : oldLines;
          store.setManuscriptText(scene.id, lines.length ? withChoices(body, lines) : body);
        });
        if (ix && !isPage) {
          remarks = choiceRemarks(lines, (store.interactive?.() ?? ix).slugs);
          choicesKept = !newLines.length && oldLines.length > 0;
        }
      }
      const words = store.kind === "scenario" ? (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) : plainWords(withoutChoices(iaHtml(text)));
      store.log(scene.title, words, client);
      return {
        ok: true,
        text:
          `Scène ${scene.n} « ${scene.title} » ${replace ? "réécrite" : "complétée"} (${words} mots, marqués IA).${kept ? " Version d'avant gardée (Versions de la scène)." : ""}` +
          (choicesKept ? " Ses choix sont gardés (set_choices pour les changer)." : "") +
          (remarks.length ? ` À regarder dans les choix : ${remarks.join(" ; ")}.` : ""),
      };
    }

    case "move_scene": {
      const scene = findScene(store, str(a.scene));
      const side = str(a.before) ? "before" : str(a.after) ? "after" : null;
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (!side) return fail("Indique `before` ou `after` : la scène à côté de laquelle la poser.");
      const target = findScene(store, str(side === "before" ? a.before : a.after));
      if (!target) return fail(`Scène de repère introuvable : « ${str(side === "before" ? a.before : a.after)} ».`);
      if (scene.id.startsWith("@") || target.id.startsWith("@")) return fail("Une de ces scènes n'a pas de carte : impossible de la déplacer d'ici.");
      if (scene.id === target.id) return fail("Une scène ne se déplace pas par rapport à elle-même.");
      let moved: boolean;
      if (store.kind === "scenario") {
        const sp = store.screenplay();
        const next = sp ? moveScreenplayScene(sp, scene.id, target.id, side) : sp;
        moved = !!next && next !== sp;
        if (moved && next) store.batch(() => store.setScreenplay(next, true));
      } else {
        moved = store.batch(() => store.moveBookScene(scene.id, target.id, side));
      }
      if (!moved) return { ok: true, text: `La scène « ${scene.title} » est déjà à cette place.` };
      const n = store.scenes().find((s) => s.id === scene.id)?.n;
      return { ok: true, text: `Scène « ${scene.title} » déplacée ${side === "before" ? "avant" : "après"} « ${target.title} »${n ? ` : c'est maintenant la scène ${n}` : ""}. Les numéros des scènes ont changé : relis le plan avant d'en désigner une par son numéro.` };
    }

    case "create_chapter": {
      if (store.kind === "scenario") return fail(NO_CHAPTERS);
      if (store.interactive?.()) return fail(INTERACTIVE_NO_CHAPTERS);
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const title = str(a.title);
      const id = store.batch(() => {
        const id = store.startChapterAt(scene.id);
        if (id && title) store.renameChapter(id, title);
        return id;
      });
      if (!id) return fail(`Impossible de commencer un chapitre à « ${scene.title} » (page hors récit, ou un chapitre y commence déjà).`);
      const chapter = store.chapters().find((c) => c.id === id);
      return { ok: true, text: `Nouveau ${chapter ? chapterName(chapter) : "chapitre"}, à partir de la scène « ${scene.title} ». Les chapitres suivants sont renumérotés.` };
    }

    case "rename_chapter": {
      if (store.kind === "scenario") return fail(NO_CHAPTERS);
      const chapter = findChapter(store, str(a.chapter));
      if (!chapter) return fail(`Chapitre introuvable : « ${str(a.chapter)} ».`);
      const title = str(a.title);
      store.batch(() => store.renameChapter(chapter.id, title));
      return { ok: true, text: title ? `Chapitre ${chapter.n} renommé « ${title} ».` : `Chapitre ${chapter.n} : titre retiré, il garde son numéro.` };
    }

    case "move_chapter": {
      if (store.kind === "scenario") return fail(NO_CHAPTERS);
      const chapter = findChapter(store, str(a.chapter));
      if (!chapter) return fail(`Chapitre introuvable : « ${str(a.chapter)} ».`);
      const wanted = str(a.before);
      const before = wanted ? findScene(store, wanted) : null;
      if (wanted && !before) return fail(`Scène de repère introuvable : « ${wanted} ».`);
      store.batch(() => store.moveChapter(chapter.id, before?.id ?? null));
      return { ok: true, text: `${chapterName(chapter)} déplacé ${before ? `avant la scène « ${before.title} »` : "à la fin du récit"}, avec toutes ses scènes. Numéros des chapitres et des scènes recalculés.` };
    }

    case "delete_chapter": {
      if (store.kind === "scenario") return fail(NO_CHAPTERS);
      const chapter = findChapter(store, str(a.chapter));
      if (!chapter) return fail(`Chapitre introuvable : « ${str(a.chapter)} ».`);
      store.batch(() => store.deleteChapter(chapter.id));
      return { ok: true, text: `${chapterName(chapter)} retiré : ses scènes rejoignent le chapitre précédent. Aucune scène ni aucun texte n'a été supprimé.` };
    }

    case "add_comment": {
      const scene = findScene(store, str(a.scene));
      const quote = str(a.quote);
      const text = str(a.text);
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte : impossible de la commenter d'ici.");
      if (!quote || !text) return fail("Il faut le passage cité (`quote`) et le commentaire (`text`).");
      const id = newId();
      if (store.kind === "scenario") {
        const sp = store.screenplay();
        const next = sp ? commentInScene(sp, scene.id, quote, id) : null;
        if (!next) return fail("Passage introuvable mot pour mot dans une action ou une réplique de cette scène (le nom d'un personnage, une didascalie ou l'en-tête ne se commentent pas).");
        store.batch(() => store.setScreenplay(next, true));
      } else {
        const html = store.manuscript()[scene.id] ?? "";
        const next = markQuoteInHtml(html, quote, id);
        if (!next) return fail("Passage introuvable mot pour mot dans le texte de la scène. Cite un passage d'un seul tenant, sans changer de mise en forme (gras, italique).");
        store.setManuscriptText(scene.id, next);
      }
      store.addComment(scene.id, id, quote, `${client}\u00a0: ${text}`);
      return { ok: true, text: `Commentaire posé sur la scène ${scene.n} « ${scene.title} » (id \`${id}\`).` };
    }

    case "resolve_comment": {
      const wanted = str(a.comment);
      const resolved = a.resolved !== false;
      const hit = Object.entries(store.comments()).flatMap(([cardId, list]) => list.filter((c) => c.id === wanted).map(() => cardId))[0];
      if (!hit) return fail(`Commentaire introuvable : « ${wanted} » (identifiants dans read_comments).`);
      store.resolveComment(hit, wanted, resolved);
      return { ok: true, text: resolved ? "Commentaire résolu." : "Commentaire rouvert." };
    }

    case "keep_version": {
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte.");
      const name = await store.keepVersion(scene.id, str(a.title) || t.mcp.versionTitle);
      return name ? { ok: true, text: `Version gardée pour la scène ${scene.n} (${name}).` } : fail("Rien à garder : la scène n'a pas encore de texte.");
    }

    case "create_episode": {
      if (store.kind !== "scenario") return fail("Les épisodes sont ceux d'un scénario de série. Pour un roman, utilise create_chapter.");
      const sp = store.screenplay();
      let season: string | null = null;
      if (str(a.season) && sp) {
        const part = findSeriesPart(sp, /^\d+$/.test(str(a.season)) ? `saison ${str(a.season)}` : str(a.season));
        if (part?.kind !== "season") return fail(`Saison introuvable : « ${str(a.season)} ».`);
        season = part.id;
      }
      const title = str(a.title);
      const synopsis = str(a.synopsis);
      const seasonOnly = a.season_only === true;
      const id = store.batch(() => {
        const id = seasonOnly ? store.addSeason() : store.addEpisode(season);
        if (id && title) store.renameSeriesPart(id, title);
        if (id && synopsis && !seasonOnly) store.setEpisodeSynopsis(id, synopsis);
        return id;
      });
      if (!id) return fail("Impossible de créer la partie demandée.");
      const now = store.screenplay();
      const part = now ? findSeriesPart(now, id) : null;
      return { ok: true, text: `${seasonOnly ? "Saison" : "Épisode"} créé${part ? ` : ${part.label}` : ""} (id \`${id}\`).` };
    }

    case "update_episode": {
      if (store.kind !== "scenario") return fail("Les épisodes sont ceux d'un scénario de série.");
      const sp = store.screenplay();
      const part = sp ? findSeriesPart(sp, str(a.episode)) : null;
      if (!part) return fail(`Épisode ou saison introuvable : « ${str(a.episode)} ».`);
      const done: string[] = [];
      store.batch(() => {
        if (typeof a.title === "string") {
          store.renameSeriesPart(part.id, str(a.title));
          done.push("renommé");
        }
        if (typeof a.synopsis === "string" && part.kind === "episode") {
          store.setEpisodeSynopsis(part.id, str(a.synopsis));
          done.push("synopsis écrit");
        }
        const way = str(a.move);
        if (way === "up" || way === "down") {
          store.moveSeriesPart(part.id, way === "up" ? -1 : 1);
          done.push(way === "up" ? "monté d'un cran" : "descendu d'un cran");
        }
      });
      if (done.length === 0) return fail("Rien à faire : donne `title`, `synopsis` ou `move`.");
      return { ok: true, text: `${part.label} : ${done.join(", ")}.` };
    }

    case "place_scene": {
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte.");
      const done: string[] = [];
      if (str(a.episode)) {
        const sp = store.screenplay();
        const part = store.kind === "scenario" && sp ? findSeriesPart(sp, str(a.episode)) : null;
        if (part?.kind !== "episode") return fail(`Épisode introuvable : « ${str(a.episode)} ».`);
        store.batch(() => store.placeInEpisode(scene.id, part.id));
        done.push(`dans ${part.label}`);
      }
      if (str(a.beat)) {
        const beats = beatsFor(store.kind, store.plan(), store.screenplay(), scene.id, t);
        const f = fold(str(a.beat));
        const beat = beats.find((b) => b.key === str(a.beat) || fold(b.label) === f) ?? beats.find((b) => fold(b.label).includes(f));
        if (!beat) return fail(beats.length ? `Case introuvable. Cases du gabarit : ${beats.map((b) => b.label).join(", ")}.` : "Aucun gabarit en place : pose-le d'abord (set_template).");
        store.batch(() => store.placeInBeat(scene.id, beat.key));
        done.push(`dans la case « ${beat.label} »`);
      }
      if (done.length === 0) return fail("Indique `beat` ou `episode`.");
      return { ok: true, text: `Scène « ${scene.title} » rangée ${done.join(" et ")}. Les numéros des scènes ont pu changer.` };
    }

    case "set_template": {
      const tpl = templateOf(str(a.template), store.kind, t);
      if (tpl === undefined) {
        const list = (store.kind === "scenario" ? SCREENPLAY_TEMPLATES : NOVEL_TEMPLATES).map((k) => (t.plan.templates as Record<string, string>)[k] ?? k);
        return fail(`Gabarit inconnu. Au choix : ${list.join(", ")}.`);
      }
      const name = tpl ? ((t.plan.templates as Record<string, string>)[tpl] ?? tpl) : "aucun";
      if (store.kind === "scenario") {
        const sp = store.screenplay();
        if (!sp) return fail("Ce scénario n'a pas encore de texte.");
        if (allEpisodes(sp.elements).length > 0) return fail("Dans une série, chaque épisode a son gabarit : choisis-le dans le séquencier de MondoWrite.");
        const next = applyTemplate(sp, tpl && isScreenplayTemplate(tpl) ? tpl : null, (key) => (t.plan.beats as Record<string, { label: string }>)[key]?.label ?? key);
        if (next !== sp) store.batch(() => store.setScreenplay(next, true));
      } else {
        store.batch(() => store.setPlanTemplate(tpl as PlanTemplate));
      }
      return { ok: true, text: `Gabarit « ${name} » en place. Les rangements des autres gabarits sont gardés. Range les scènes avec place_scene.` };
    }

    case "merge_scenes": {
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const next = scene.id.startsWith("@") ? null : store.nextMergeable(scene.id);
      if (!next) return fail("Pas de scène suivante à fusionner (roman : elle doit être dans le même chapitre ; scénario : juste après, sans section entre les deux).");
      const nextTitle = store.scenes().find((s) => s.id === next)?.title ?? "";
      const ok = store.batch(() => store.joinScenes(next, scene.id));
      if (!ok) return fail("Fusion impossible.");
      return { ok: true, text: `« ${nextTitle} » fusionnée dans la scène « ${scene.title} ». Sa carte est à la corbeille. Les numéros des scènes ont changé.` };
    }

    case "insert_card_into_scene": {
      const card = findCard(cards.filter((c) => canInsertIntoScene(c.type)), str(a.card));
      if (!card) return fail(`Carte Fragment ou Idée introuvable : « ${str(a.card)} ».`);
      const scene = findScene(store, str(a.scene));
      if (!scene || scene.id.startsWith("@")) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const where: InsertWhere = str(a.where) === "start" ? "start" : "end";
      const ok = store.batch(() => store.insertCardIntoScene(card.id, scene.id, where));
      if (!ok) return fail("Insertion impossible : la carte est vide, ou la scène est réservée par un coauteur.");
      return { ok: true, text: `Le texte de « ${card.title || typeLabel(card.type)} » est ${where === "start" ? "au début" : "à la fin"} de la scène « ${scene.title} ». La carte est à la corbeille.` };
    }

    case "split_scene": {
      if (store.kind === "scenario") return fail("Dans un scénario, crée la nouvelle scène (create_scene) avec son texte, puis place-la (move_scene).");
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const parts = splitHtmlAt(store.manuscript()[scene.id] ?? "", str(a.at));
      if (!parts) return fail("Paragraphe introuvable, ou c'est le premier de la scène : cite le début exact d'un paragraphe qui n'est pas le premier.");
      const title = str(a.title);
      const id = store.batch(() => {
        const id = store.splitScene(scene.id, parts[1]);
        if (id && title) store.updateCard(id, { title, ia: ["title"] });
        return id;
      });
      if (!id) return fail("Coupure impossible.");
      store.setManuscriptText(scene.id, parts[0]);
      return { ok: true, text: `Scène coupée : la suite est une nouvelle scène${title ? ` « ${title} »` : ""} juste après (id \`${id}\`).` };
    }

    case "trash_card": {
      const card = findCard(cards, str(a.card));
      if (!card) return fail(`Carte introuvable : « ${str(a.card)} ».`);
      store.batch(() => store.trash([card.id]));
      return { ok: true, text: `« ${card.title || typeLabel(card.type)} » est dans la corbeille (l'auteur peut la remettre).` };
    }

    case "unlink_cards": {
      const from = findCard(cards, str(a.from));
      const to = findCard(cards, str(a.to));
      if (!from || !to) return fail(`Carte introuvable : « ${str(from ? a.to : a.from)} ».`);
      const wires = store.edges().filter((e) => (e.source === from.id && e.target === to.id) || (e.source === to.id && e.target === from.id));
      if (wires.length === 0) return fail("Ces deux cartes ne sont pas reliées.");
      store.batch(() => wires.forEach((e) => store.removeLink(e.id)));
      return { ok: true, text: `Fil retiré entre « ${from.title} » et « ${to.title} ».` };
    }

    case "rename_everywhere": {
      const card = findCard(cards, str(a.card));
      const name = str(a.name);
      if (!card) return fail(`Carte introuvable : « ${str(a.card)} ».`);
      if (!name) return fail("Il faut le nouveau nom.");
      const { count, skipped } = store.rename(card.id, name);
      return { ok: true, text: `« ${card.title} » devient « ${name} » : ${count} remplacement${count > 1 ? "s" : ""}.${skipped ? ` ${skipped} occurrence${skipped > 1 ? "s" : ""} en tête de phrase laissée${skipped > 1 ? "s" : ""} (le nom est aussi un mot ordinaire) : à vérifier.` : ""}` };
    }

    case "replace_text": {
      const find = typeof a.find === "string" ? a.find : "";
      const replacement = typeof a.replace === "string" ? a.replace : "";
      if (!find.trim()) return fail("Il faut le texte à chercher.");
      let sceneId: string | null = null;
      if (str(a.scene)) {
        const scene = findScene(store, str(a.scene));
        if (!scene || scene.id.startsWith("@")) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
        sceneId = scene.id;
      }
      const n = store.replace({ find, replacement, sceneId, cards: !sceneId && a.cards === true, matchCase: a.match_case === true, wholeWord: a.whole_word === true });
      return { ok: true, text: n ? `${n} remplacement${n > 1 ? "s" : ""}.` : "Aucune occurrence." };
    }

    case "set_cover": {
      const key = pitchKeyOf(str(a.field), store.kind, store.pitch(), t);
      if (!key) return fail(`Champ de la couverture inconnu. Au choix : ${PITCH_TEXTS.join(", ")}.`);
      const text = str(a.text);
      if (!text) return fail("Il faut le texte.");
      store.setCoverIa(key, text, client);
      return { ok: true, text: `Couverture : « ${key} » écrit, marqué IA.` };
    }

    case "create_frame": {
      const wanted = Array.isArray(a.cards) ? a.cards.map(str) : [];
      const found = wanted.map((w) => findCard(cards, w));
      const missing = wanted.filter((_, i) => !found[i]);
      const ids = found.flatMap((c) => (c ? [c.id] : []));
      const id = store.batch(() => store.frame(str(a.title), ids));
      return { ok: true, text: `Cadre « ${str(a.title)} » posé${ids.length ? ` autour de ${ids.length} carte${ids.length > 1 ? "s" : ""}` : ""} (id \`${id}\`).${missing.length ? ` Introuvables : ${missing.join(", ")}.` : ""}` };
    }

    case "organize_canvas": {
      store.batch(() => store.organize());
      return { ok: true, text: "Canevas rangé (une seule annulation le défait)." };
    }

    case "replace_passage": {
      const scene = findScene(store, str(a.scene));
      const quote = typeof a.quote === "string" ? a.quote : "";
      const text = typeof a.text === "string" ? a.text.trim() : "";
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      if (scene.id.startsWith("@")) return fail("Cette scène n'a pas de carte : impossible de l'écrire d'ici.");
      if (!quote.trim()) return fail("Il faut le passage à remplacer (`quote`), cité mot pour mot.");
      if (/\n/.test(text) || /\n/.test(quote.trim())) return fail("Un passage tient dans un paragraphe (ou un élément du scénario). Pour plus, utilise write_scene.");
      let next: string | Screenplay | null;
      if (store.kind === "scenario") {
        const sp = store.screenplay();
        next = sp ? replaceQuoteInScene(sp, scene.id, quote, text) : null;
      } else {
        next = replaceQuoteInHtml(store.manuscript()[scene.id] ?? "", quote, text);
      }
      if (!next) return fail("Passage introuvable mot pour mot dans le texte de la scène (sans changer de mise en forme au milieu).");
      const kept = (await store.keepVersion(scene.id, t.mcp.versionTitle)) !== null;
      if (typeof next === "string") store.setManuscriptText(scene.id, next);
      else {
        const sp = next;
        store.batch(() => store.setScreenplay(sp, true));
      }
      store.log(scene.title, countWords(`<p>${text}</p>`), client);
      return { ok: true, text: `Passage remplacé dans la scène ${scene.n} « ${scene.title} », marqué IA.${kept ? " Version d'avant gardée." : ""}` };
    }

    case "update_link": {
      const from = findCard(cards, str(a.from));
      const to = findCard(cards, str(a.to));
      if (!from || !to) return fail(`Carte introuvable : « ${str(from ? a.to : a.from)} ».`);
      const wire = store.edges().find((e) => (e.source === from.id && e.target === to.id) || (e.source === to.id && e.target === from.id));
      if (!wire) return fail("Ces deux cartes ne sont pas reliées : tire d'abord le fil (link_cards).");
      const fields = wireFieldsOf(a.fields, t);
      const label = typeof a.label === "string" ? a.label.trim() : null;
      // Préparer et payer (#119) : `setup` nomme la scène qui prépare l'autre (vide : pas d'ordre).
      let setup: string | null | undefined;
      if (typeof a.setup === "string") {
        if (from.type !== "scene" || to.type !== "scene") return fail("`setup` ne vaut que pour un fil entre deux cartes Scène.");
        if (!a.setup.trim()) setup = null;
        else {
          const which = findCard([from, to], a.setup);
          if (!which) return fail(`\`setup\` doit nommer l'une des deux scènes : « ${from.title} » ou « ${to.title} ».`);
          setup = which.id;
        }
      }
      if (label === null && fields.set.length === 0 && setup === undefined) return fail(`Rien à faire : donne \`label\`, \`setup\` ou \`fields\` (${WIRE_FIELDS.join(", ")}).`);
      store.batch(() => {
        if (label !== null) store.renameLink(wire.id, label);
        for (const [key, value] of fields.set) store.setWireFiche(wire.id, key, value);
        if (setup !== undefined) store.setLinkSetup(wire.id, setup);
      });
      const refused = fields.refused.length ? ` Champs non repris : ${fields.refused.join(", ")}.` : "";
      return { ok: true, text: `Fil entre « ${from.title} » et « ${to.title} » modifié.${refused}` };
    }

    case "restore_card": {
      const trashed = store.trashed();
      const card = findCard(trashed, str(a.card));
      if (!card) return fail(trashed.length ? `Pas dans la corbeille : « ${str(a.card)} ». Dans la corbeille : ${trashed.slice(0, 20).map((c) => c.title || c.id).join(", ")}.` : "La corbeille est vide.");
      store.batch(() => store.restore(card.id));
      return { ok: true, text: `« ${card.title || card.id} » est sortie de la corbeille, avec ses fils${card.type === "scene" && store.kind === "scenario" ? " et sa scène" : ""}.` };
    }

    case "add_character_question": {
      const character = findCard(cards.filter((c) => c.type === "personnage"), str(a.character));
      const question = str(a.question);
      if (!character) return fail(`Personnage introuvable : « ${str(a.character)} ».`);
      if (!question) return fail("Il faut une question.");
      const list = character.questions ?? [];
      if (list.some((q) => fold(q) === fold(question))) return { ok: true, text: "Cette question est déjà gardée dans sa fiche." };
      store.batch(() => store.updateCard(character.id, { questions: [...list, question] }));
      store.log(character.title, countWords(`<p>${question}</p>`), client);
      return { ok: true, text: `Question gardée « À creuser » dans la fiche de « ${character.title} ».` };
    }

    case "update_frame": {
      const frames = store.frames();
      const w = str(a.frame);
      const frame = frames.find((f) => f.id === w) ?? findCard(frames.filter((f) => f.title), w);
      if (!frame) return fail(`Cadre introuvable : « ${w} ».${frames.length ? ` Cadres : ${frames.slice(0, 30).map((f) => f.title || f.id).join(", ")}.` : ""}`);
      if (a.remove === true) {
        store.batch(() => store.deleteFrame(frame.id));
        const still = store.frames().some((f) => f.id === frame.id);
        return still ? fail("Ce cadre est verrouillé : l'auteur doit d'abord le déverrouiller.") : { ok: true, text: `Cadre « ${frame.title} » retiré ; ses cartes restent à leur place.` };
      }
      if (typeof a.title !== "string") return fail("Donne `title` pour le renommer, ou `remove: true` pour le retirer.");
      store.batch(() => store.renameFrame(frame.id, str(a.title)));
      return { ok: true, text: `Cadre renommé « ${str(a.title)} ».` };
    }

    case "set_choices": {
      const ix = store.interactive?.() ?? null;
      if (!ix) return fail("Ce projet n'est pas un roman interactif (ou l'option est coupée dans MondoWrite) : il n'a pas de choix. / Not an interactive novel.");
      const scene = findScene(store, str(a.scene));
      if (!scene) return fail(`Scène introuvable : « ${str(a.scene)} ».`);
      const list = Array.isArray(a.choices) ? a.choices : [];
      const append = str(a.mode) === "append";
      if (list.length === 0 && append) return fail("Donne au moins un choix dans `choices`.");
      if (list.length > 12) return fail("Au plus 12 choix par scène.");
      if (store.cards().find((c) => c.id === scene.id)?.page) return fail(PAGE_NO_CHOICES);
      return store.batch(() => {
        const got = choicesFromRequest(list, store, ix);
        if ("error" in got) return fail(got.error);
        const lines = got.lines;
        const html = store.manuscript()[scene.id] ?? "";
        // Les lignes écrites à la main (renvois, compteurs) restent ; « replace » ne retire que les choix.
        const kept = choicesIn(html).filter((l) => append || l.kind !== "choice");
        // Type de fin de la scène (lot 14) : posé sur ses choix « Fin » et ses renvois de fin, ou en `-> END #bad`.
        const endArg = str(a.ending);
        const all = endArg === "good" || endArg === "bad" || endArg === "neutral" ? withEnding([...kept, ...lines], endArg === "neutral" ? null : endArg) : [...kept, ...lines];
        store.setManuscriptText(scene.id, withChoices(html, all));
        store.log(scene.title, lines.reduce((n, l) => n + l.label.split(/\s+/).filter(Boolean).length, 0), client);
        const shown = lines.map((l) => `« ${l.label} »`).join(", ");
        return {
          ok: true,
          text: lines.length
            ? `Scène ${scene.n} : ${lines.length} choix ${append ? "ajouté(s)" : "posé(s)"} (${shown}). Lis « review » pour vérifier le chemin du lecteur.`
            : `Scène ${scene.n} : choix retirés (la scène finit l'histoire).`,
        };
      });
    }

    case "remove_fact": {
      const ix = store.interactive?.() ?? null;
      if (!ix) return fail("Ce projet n'est pas un roman interactif (ou l'option est coupée dans MondoWrite) : il n'a pas de faits. / Not an interactive novel.");
      const fact = findFact(ix.facts, str(a.fact));
      if (!fact) return fail(`Fait introuvable : « ${str(a.fact)} ». Faits : ${ix.facts.map((f) => `${f.label} (\`${f.name}\`)`).join(", ") || "aucun"}.`);
      const used = fact.given + fact.needed;
      if (used > 0) return fail(`« ${fact.label} » sert encore dans ${used} choix : retire-le d'abord de ces choix (set_choices), puis recommence. / Still used by ${used} choice(s).`);
      store.batch(() => ix.forgetFact(fact.name));
      return { ok: true, text: `Fait « ${fact.label} » (\`${fact.name}\`) retiré de la liste.` };
    }

    case "set_project": {
      const done: string[] = [];
      const title = str(a.title);
      let goals: Goals | null = null;
      if (a.goals && typeof a.goals === "object") {
        const raw = { ...store.goals() } as Record<string, unknown>;
        for (const [k, v] of Object.entries(a.goals as Record<string, unknown>)) raw[k] = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v === "" || v === 0 ? undefined : v;
        goals = readGoals(raw);
      }
      if (!title && !goals) return fail("Donne `title` ou `goals` (daily, total, deadline AAAA-MM-JJ, session, scene, chapter).");
      if (title) {
        store.setTitle(title);
        done.push(`titre « ${title} »`);
      }
      if (goals) {
        store.setGoals(goals);
        const parts = Object.entries(goals).map(([k, v]) => `${k} ${v}`);
        done.push(parts.length ? `objectifs : ${parts.join(", ")}` : "objectifs retirés");
      }
      return { ok: true, text: `Projet : ${done.join(" ; ")}.` };
    }
  }
  return fail(`Outil inconnu : ${req.tool}`);
}
