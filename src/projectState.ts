// Modèle des nœuds du canevas et passage projet sur disque <-> état du store (fonctions pures).
// Séparé de store.ts pour garder celui-ci centré sur les actions. Rien ici ne lit ni n'écrit l'état.

import { readRoles, rolesToMeta, type Roles } from "./roles";
import { readAiMode, type AiMode } from "./atelier";
import type { AuthorFiles } from "./authors";
import type { Comments } from "./comments";
import { relabelMentions, removeMentions } from "./mentions";
import { readWires, wiresToMeta } from "./wires";
import { causesToMeta, readCauses, readSetups, setupsToMeta } from "./setups";
import { foldNovelNodes, foldScreenplayNotes } from "./sceneNotes";
import { renamedZone } from "./research";
import { authorName, contactLines } from "./profile";
import type { TrashedCard } from "./trash";
import { type Edge, type Node } from "@xyflow/react";
import { nanoid } from "nanoid";
import { isProjectKind, type CardData, type CardLayout, type Frame, type Project, type ProjectKind } from "./types";
import type { Screenplay } from "./screenplay/model";
import { defaultPaper, isPaper, type Paper } from "./screenplay/layout";
import { useSettings } from "./settings";
import { CARD_SIZE, firstFreeCell, type Box } from "./placement";
import { adoptPitchEpisodes, episodeOrder, seasonOf } from "./episodes";
import { adoptEpisodeCards } from "./screenplay/series";
import { adoptStructureCases } from "./screenplay/structureCases";
import { SCREENPLAY_TEMPLATES } from "./screenplay/template";
import { trashCard } from "./trash";
import { dayKey } from "./stats";
import { type Manuscript } from "./manuscript";
import { hasGoals, readGoals, readProgress, type Goals, type Progress } from "./stats";
import { addQuestion, legacyParkedCards } from "./character";
import { PLAN_TEMPLATES, isBeat, isCustomBeat, isEmptyPlan, prunePlan, readPlan, type Plan, type PlanBeat } from "./plan";
import { storyScenes } from "./book";
import { isEmptyPitch, readPitch, type Pitch } from "./pitch";
import { readChutier, type Passage } from "./chutier";
import { cleanPrint, printToMeta, type PrintOptions } from "./export/printOptions";
import { bibleExportToMeta, cleanBibleExport, type BibleExportState } from "./bibleExport";
import { bookStyleToMeta, cleanBookStyle, type BookStyle } from "./export/bookStyles";
import { cleanCoverDesign, coverDesignToMeta, type CoverDesign } from "./export/coverDesign";
import { cleanImageStyle, imageStyleToMeta, type ImageStyleSetting } from "./imageStyle";
import { cleanScriptPrint, scriptPrintToMeta, type ScriptPrint } from "./screenplay/export/scriptPrint";
import { readRevisions, revisionsToMeta, type Revisions } from "./screenplay/revisions";
import { writeTitleField } from "./screenplay/titlePage";
import { headingTitles, initialScreenplay, type SceneCard } from "./screenplay/link";
import { fmt, getT, loadedDictionaries } from "./i18n";
import { allQuestionTexts, extractAnswers } from "./assistant";

export type CardNode = Node<CardData, "card">;
/** Cadre de regroupement sur le canevas. Tenu à part des cartes : toutes les vues lisent `nodes` sans s'en soucier. */
export type FrameNode = Node<{ title: string; kind?: "research"; locked?: boolean; beat?: string; season?: string; episode?: string }, "frame">;

export const FRAME_SIZE = { width: 520, height: 360 };
/** Marge autour des cartes qu'un cadre entoure (plus haute en tête, pour son titre). */
/** Identifiant d'une saison ou d'un épisode lu dans un cadre de cosmos.json (même forme que les notes du Fountain). */
const seriesRef = (v: unknown): string | undefined => (typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined);

export const FRAME_PADDING = { side: 32, top: 64, bottom: 32 };

export const toFrameNode = (frame: Frame): FrameNode => ({
  id: frame.id,
  type: "frame",
  position: { x: frame.x, y: frame.y },
  data: { title: frame.title, ...(frame.kind === "research" ? { kind: "research" as const } : {}), ...(frame.locked ? { locked: true } : {}), ...(frame.beat ? { beat: frame.beat } : {}), ...(frame.season ? { season: frame.season } : {}), ...(frame.episode ? { episode: frame.episode } : {}) },
  width: frame.width,
  height: frame.height,
  // Derrière les cartes ; l'intérieur laisse passer les clics (voir styles.css).
  zIndex: -1,
  dragHandle: ".frame-handle",
  ...lockProps(frame.locked === true),
});

/** Un cadre verrouillé ne se déplace ni ne se supprime au clavier (React Flow). */
export const lockProps = (locked: boolean) => ({ draggable: !locked, deletable: !locked });

export const frameBox = (f: FrameNode): Box => ({
  x: f.position.x,
  y: f.position.y,
  width: f.width ?? f.measured?.width ?? FRAME_SIZE.width,
  height: f.height ?? f.measured?.height ?? FRAME_SIZE.height,
});
/** « carnet » : le Carnet du téléphone (capture, boîte de réception) ; sur un écran plus large, c'est le canevas. */
export type View = "toile" | "plan" | "bible" | "manuscrit" | "carnet";
export type SaveStatus = "enregistre" | "modifie" | "enregistrement" | "erreur";

export const CARD_WIDTH = 240;

export const newId = () => nanoid(10);

/** Même carte si son texte ne change pas (les mentions ne touchent que les cartes concernées). */
export const withHtml = (node: CardNode, html: string): CardNode => (html === node.data.html ? node : { ...node, data: { ...node.data, html } });

export const toNode = (card: CardData, x: number, y: number, width = CARD_WIDTH): CardNode => ({
  id: card.id,
  type: "card",
  position: { x, y },
  data: card,
  style: { width },
  // L'en-tête et l'image déplacent la carte (le titre et le texte restent des zones d'écriture).
  dragHandle: ".card-handle, .card-image",
});

export function fromProject(p: Project) {
  const pos = new Map(p.meta.layout.map((l) => [l.id, l]));
  const nodes = p.cards.map((c, i) => {
    const l = pos.get(c.id);
    return toNode(c, l?.x ?? 80 + (i % 5) * 280, l?.y ?? 80 + Math.floor(i / 5) * 220, l?.width);
  });
  // Fiches des fils (lot 7), rangées dans le fil lui-même pendant le travail.
  const wires = readWires((p.meta as { wires?: unknown }).wires, new Set(p.meta.links.map((l) => l.id)));
  const setups = readSetups((p.meta as { setups?: unknown }).setups, p.meta.links);
  // « Entraîne » (#176) : un fil qui prépare n'entraîne pas en plus.
  const causes = readCauses((p.meta as { causes?: unknown }).causes, p.meta.links);
  const edges: Edge[] = p.meta.links.map((l) => {
    const data = { ...(wires.has(l.id) ? { fiche: wires.get(l.id) } : {}), ...(setups.has(l.id) ? { setup: setups.get(l.id) } : causes.has(l.id) ? { cause: causes.get(l.id) } : {}) };
    return { id: l.id, source: l.source, target: l.target, label: l.label, type: "floating", ...(Object.keys(data).length > 0 ? { data } : {}) };
  });
  const kind: ProjectKind = isProjectKind(p.meta.kind) ? p.meta.kind : "roman";
  const paperChosen = isPaper(p.meta.paper);
  const paper: Paper = isPaper(p.meta.paper) ? p.meta.paper : defaultPaper(useSettings.getState().lang);
  const frames = (p.meta.frames ?? [])
    .filter((f) => typeof f?.id === "string" && [f.x, f.y, f.width, f.height].every((n) => typeof n === "number" && Number.isFinite(n)))
    .map((f) => toFrameNode({ ...f, title: String(f.title ?? ""), kind: f.kind === "research" ? "research" : undefined, locked: f.locked === true, beat: typeof f.beat === "string" && (isBeat(f.beat) || isCustomBeat(f.beat)) ? f.beat : undefined, season: seriesRef(f.season), episode: seriesRef(f.episode) }));
  return { title: p.meta.title, kind, paper, paperChosen, sceneNumbers: p.meta.sceneNumbers === true, underlineHeadings: p.meta.underlineHeadings === true, hideWires: p.meta.hideWires === true, shared: p.meta.shared === true, roles: readRoles(p.meta.roles), reviewCopy: p.meta.reviewCopy === true, aiMode: readAiMode(p.meta.aiMode), journal: p.journal ?? "", comments: p.comments ?? {}, authors: p.authors ?? {}, structure: p.structure ?? {}, reservations: p.reservations ?? {}, sceneEdits: p.sceneEdits ?? {}, markdownCopies: p.meta.markdownCopies !== false, nodes, frames, edges, plan: readPlan(p.meta.plan), manuscript: p.manuscript ?? {}, goals: readGoals(p.meta.goals), progress: readProgress(p.meta.progress), pitch: readPitch(p.meta.pitch), chutier: readChutier(p.meta.chutier), print: cleanPrint(p.meta.print), scriptPdf: cleanScriptPrint(p.meta.scriptPdf), revisions: readRevisions(p.meta.revisions), bibleExport: cleanBibleExport(p.meta.bibleExport), coverDesign: cleanCoverDesign(p.meta.coverDesign), bookStyle: cleanBookStyle(p.meta.bookStyle), imageStyle: cleanImageStyle(p.meta.imageStyle), metaKeep: unknownMeta(p.meta), trash: (p.trash ?? []).filter((c): c is TrashedCard => !!c.trashed) };
}

/** Clés de cosmos.json que cette version lit ou écrit elle-même. */
export const KNOWN_META = new Set(["version", "title", "kind", "paper", "sceneNumbers", "underlineHeadings", "hideWires", "shared", "roles", "reviewCopy", "aiMode", "markdownCopies", "layout", "links", "frames", "plan", "goals", "progress", "pitch", "chutier", "print", "scriptPdf", "revisions", "bibleExport", "coverDesign", "bookStyle", "imageStyle", "wires", "setups", "causes", "viewport"]);

/** Clés inconnues de cosmos.json (écrites par une version plus récente), gardées pour être réécrites. */
export function unknownMeta(meta: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(meta).filter(([key]) => !KNOWN_META.has(key)));
}

/** Rectangles des cartes sur le canevas (hauteur mesurée par React Flow quand elle est connue). */
export const boxes = (nodes: CardNode[]): Box[] =>
  nodes.map((n) => ({
    x: n.position.x,
    y: n.position.y,
    width: typeof n.style?.width === "number" ? n.style.width : CARD_WIDTH,
    height: n.measured?.height ?? CARD_SIZE.height,
  }));

/** Cartes Scène dans l'ordre de la toile, de haut en bas (en attendant le Séquencier). */
export function sceneCards(nodes: CardNode[]): SceneCard[] {
  return nodes
    .filter((n) => n.data.type === "scene")
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
    .map((n) => ({ id: n.id, title: n.data.title, synopsis: n.data.fiche?.synopsis }));
}

/**
 * Cartes Scène du récit dans l'ordre par défaut du plan (celui du canevas), pour les fonctions de plan.ts.
 * Les pages hors récit (dédicace, prologue…) n'y sont pas : voir book.ts.
 */
export const planScenes = (nodes: CardNode[]): string[] => storyScenes(nodes);

/** Premier scénario d'un projet : la page de titre porte aussi l'auteur et les coordonnées du profil de l'appareil. */
export function firstScreenplay(title: string, nodes: CardNode[]): Screenplay {
  const screenplay = initialScreenplay(title, sceneCards(nodes));
  const { profile } = useSettings.getState();
  const author = authorName(profile);
  const contact = contactLines(profile).join("\n");
  if (!author && !contact) return screenplay;
  let titlePage = screenplay.titlePage;
  if (author) {
    titlePage = writeTitleField(titlePage, "credit", getT().screenplay.titlePage.creditDefault);
    titlePage = writeTitleField(titlePage, "author", author);
  }
  if (contact) titlePage = writeTitleField(titlePage, "contact", contact);
  return { ...screenplay, titlePage };
}

/** Cartes Scène dont l'en-tête dit un autre titre que le leur : identifiant → titre de l'en-tête. */
export function headingRenames(nodes: CardNode[], screenplay: Screenplay): Map<string, string> {
  const titles = headingTitles(screenplay);
  const renamed = new Map<string, string>();
  for (const n of nodes) {
    const title = titles.get(n.id);
    if (n.data.type === "scene" && title !== undefined && title !== n.data.title) renamed.set(n.id, title);
  }
  return renamed;
}

/**
 * L'en-tête fait foi : les cartes Scène liées prennent le texte de leur en-tête, et leurs mentions dans les
 * autres cartes suivent (comme un renommage par le titre de la carte, `updateCard`).
 */
export function titlesFromHeadings(nodes: CardNode[], screenplay: Screenplay): CardNode[] {
  const renamed = headingRenames(nodes, screenplay);
  if (renamed.size === 0) return nodes;
  return nodes.map((n) => {
    const title = renamed.get(n.id);
    const node = title === undefined ? n : { ...n, data: { ...n.data, title } };
    return withHtml(node, relabelMentions(node.data.html, renamed));
  });
}

const FRONT_RE = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
/** Paragraphe fait d'un seul passage en gras : l'ancienne forme d'une question de l'assistant dans le texte. */
const BOLD_LINE_RE = /^\*\*[^\n]+\*\*[ \t]*\r?$/m;

/**
 * Le projet a-t-il de quoi reprendre un ancien texte dans une autre langue que celle de l'interface (#192) ?
 * Lu dans les fichiers, avant de les relire, pour ne charger toutes les langues que dans ce cas : un cadre
 * Recherche d'avant (`renamedZone`), une carte Question sans texte (`adoptParkedCards`), un personnage dont le
 * texte a une question en gras (`adoptTextAnswers`). Large exprès : un oui de trop ne coûte qu'un chargement.
 */
export function needsAllLangs(files: Readonly<Record<string, string>>): boolean {
  for (const [path, text] of Object.entries(files)) {
    if (path === "cosmos.json") {
      if (/"kind":\s*"research"/.test(text)) return true;
      continue;
    }
    if (!path.startsWith("cartes/")) continue;
    const front = FRONT_RE.exec(text);
    if (!front) continue;
    const type = /^type:[ \t]*(\S+)/m.exec(front[1])?.[1];
    const body = text.slice(front[0].length);
    if (type === "question" && body.trim() === "") return true;
    if (type === "personnage" && BOLD_LINE_RE.test(body)) return true;
  }
  return false;
}

/**
 * Anciennes cartes Question « à creuser » (créées par l'assistant avant que les questions ne vivent dans
 * la carte du personnage) : leur question passe dans le personnage, et elles quittent le canevas.
 */
export function adoptParkedCards(nodes: CardNode[], edges: Edge[]): { nodes: CardNode[]; edges: Edge[] } {
  const labels = loadedDictionaries().map((d) => d.assistant.linkLabel);
  const found = legacyParkedCards(
    nodes.map((n) => n.data),
    edges.map((e) => ({ source: e.source, target: e.target, label: String(e.label ?? "") })),
    labels,
  );
  if (found.length === 0) return { nodes, edges };
  const gone = new Set(found.map((f) => f.cardId));
  const byCharacter = new Map<string, string[]>();
  for (const f of found) byCharacter.set(f.characterId, [...(byCharacter.get(f.characterId) ?? []), f.question]);
  return {
    nodes: nodes
      .filter((n) => !gone.has(n.id))
      .map((n) => {
        const added = byCharacter.get(n.id);
        if (!added) return n;
        const questions = added.reduce<string[] | undefined>((list, q) => addQuestion(list, q), n.data.questions);
        return { ...n, data: { ...n.data, questions } };
      }),
    edges: edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
  };
}

/** État à adopter quand on ouvre un projet. `dirty` : l'ouverture a produit des changements à enregistrer. */
/**
 * Projets d'avant : les réponses de l'assistant écrites dans le texte d'un personnage (question en gras,
 * réponse dessous) rejoignent ses réponses rangées. Seulement pour les questions connues, dans une des langues.
 * Questions comparées espaces repliées : les anciens projets ont « Que veut-il ? » avec une espace ordinaire,
 * fr.ts une espace fine insécable (et extractAnswers replie déjà le texte lu).
 */
export function adoptTextAnswers(nodes: CardNode[]): CardNode[] {
  const byText = new Map<string, string>();
  for (const d of loadedDictionaries()) for (const [key, text] of Object.entries(allQuestionTexts(d.assistant))) byText.set(text.replace(/\s+/g, " ").trim(), key);
  let changed = false;
  const next = nodes.map((n) => {
    if (n.data.type !== "personnage") return n;
    const found = extractAnswers(n.data.html, (text) => byText.get(text));
    if (!found) return n;
    changed = true;
    const reponses = { ...found.reponses, ...(n.data.reponses ?? {}) };
    return { ...n, data: { ...n.data, html: found.html, reponses } };
  });
  return changed ? next : nodes;
}

export function openProject(p: Project) {
  const read = fromProject(p);
  const parked = adoptParkedCards(read.nodes, read.edges);
  const adopted = { ...parked, nodes: adoptTextAnswers(parked.nodes) };
  // La zone Recherche gardait le titre par défaut d'avant (« Sources ») : elle prend celui d'aujourd'hui.
  const r = getT().research;
  let renamed = false;
  const frames = read.frames.map((f) => {
    if (f.data.kind !== "research") return f;
    const title = renamedZone(f.data.title, loadedDictionaries().flatMap((d) => d.research.oldTitles), r.frameTitle);
    if (title === f.data.title) return f;
    renamed = true;
    return { ...f, data: { ...f.data, title } };
  });
  // Épisodes écrits dans la couverture (avant le lot 6) : ils deviennent des épisodes de la série, plus bas.
  const episodes = adoptPitchEpisodes(read.pitch, adopted.nodes.map((n) => n.data), newId);
  let base = { ...read, ...adopted, frames, pitch: episodes?.pitch ?? read.pitch };
  // Projet scénario sans fichier (créé avant l'éditeur) : on le prépare à partir des cartes Scène.
  const screenplayRead =
    p.screenplay ?? (base.kind === "scenario" ? firstScreenplay(base.title, base.nodes) : null);
  const headed = screenplayRead ? titlesFromHeadings(base.nodes, screenplayRead) : base.nodes;
  // Le corps d'une carte Scène est son texte (manuscrit, ou scène du scénario) : ses anciennes notes
  // passent dans son synopsis (fiche d'un roman, ligne « = … » du Fountain d'un scénario).
  const folded = base.kind === "scenario" ? foldScreenplayNotes(headed, screenplayRead) : { nodes: foldNovelNodes(headed), screenplay: screenplayRead };
  let nodes = folded.nodes;
  let screenplay = folded.screenplay;
  // Série (novembre 2026) : plus de cartes Épisode. Chacune devient un épisode du scénario (section Fountain, même
  // identifiant, synopsis gardé), rangé dans sa saison ; la carte part à la corbeille avec ses fils, d'où l'auteur
  // peut la remettre. Les épisodes de la couverture d'avant le lot 6 aussi (eux n'avaient pas de carte).
  const oldCards = nodes.filter((n) => n.data.type === "episode");
  const pitchCards = episodes?.cards ?? [];
  let seriesAdopted = false;
  if (base.kind === "scenario" && screenplay && (oldCards.length > 0 || pitchCards.length > 0)) {
    const order = episodeOrder([...oldCards.map((n) => n.data), ...pitchCards]);
    const t = getT().season;
    screenplay = adoptEpisodeCards(
      screenplay,
      order.map((c) => ({ id: c.id, title: c.title, season: seasonOf(c), synopsis: c.fiche?.synopsis ?? "" })),
      (n) => fmt(t.seasonDefault, { n }),
      newId,
    );
    const today = dayKey(new Date());
    const gone = new Set(oldCards.map((n) => n.id));
    const trashed = oldCards.map((n) => trashCard(n.data, { x: n.position.x, y: n.position.y }, base.edges, null, today).entry);
    nodes = nodes.filter((n) => !gone.has(n.id));
    for (const id of gone) nodes = nodes.map((n) => withHtml(n, removeMentions(n.data.html, id)));
    base = { ...base, edges: base.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)), trash: [...trashed, ...base.trash.filter((c) => !gone.has(c.id))] };
    seriesAdopted = true;
  } else if (pitchCards.length > 0) {
    // Roman (ou scénario sans texte) : les lignes de la couverture restent des cartes, comme avant.
    const placed = [...nodes];
    for (const card of pitchCards) {
      const at = firstFreeCell([...boxes(placed), ...frames.map(frameBox)]);
      placed.push(toNode(card, at.x, at.y));
    }
    nodes = placed;
  }
  // Actes et séquences = cases de la structure de l'auteur (#148) : ceux qui n'ont pas encore leur note de case la
  // reçoivent, et une structure livrée du même épisode devient celle de l'auteur (« d'après » elle).
  let plan = base.plan;
  if (base.kind === "scenario" && screenplay) {
    const done = adoptStructureCases(screenplay.elements, plan.scriptBeats, structureCaseText());
    if (done.elements !== screenplay.elements) {
      screenplay = { ...screenplay, elements: done.elements };
      if (Object.keys(done.entries).length > 0) plan = { ...plan, scriptBeats: { ...(plan.scriptBeats ?? {}), ...done.entries } };
      base = { ...base, plan };
    }
  }
  // Un scénario fixe son format de page une fois pour toutes (selon la langue du moment), pour que
  // la pagination ne change pas d'un appareil à l'autre.
  const paperChosen = base.paperChosen || base.kind === "scenario";
  return {
    // Un projet qu'on ouvre repart d'un historique vide.
    state: { ...base, paperChosen, nodes, screenplay, savedScreenplay: p.screenplay, currentEpisode: null as string | null, exportPart: null as string | null, past: [], future: [], awaitingLayout: [] as CardLayout[] },
    dirty: renamed || !!episodes || seriesAdopted || screenplay !== p.screenplay || nodes !== base.nodes || paperChosen !== base.paperChosen || adopted.nodes !== read.nodes,
  };
}

/** Libellés de la reprise des actes et séquences en cases de l'auteur (#148), aussi pour une section transformée
 *  dans la feuille (#155). */
export function structureCaseText() {
  const tp = getT().plan;
  return {
    label: (key: string) => tp.beats[key as PlanBeat]?.label ?? key,
    hint: (key: string) => tp.beats[key as PlanBeat]?.hint ?? "",
    tplName: (template: string) => fmt(tp.structureFrom, { name: tp.templates[template as keyof typeof tp.templates] ?? template }),
    builtInOf: (key: string) => SCREENPLAY_TEMPLATES.find((tpl) => (PLAN_TEMPLATES[tpl] as readonly string[]).includes(key)) ?? "",
  };
}

export function toProject(
  s: ProjectSlice,
): Project {
  // Le plan écrit ne cite que des cartes qui existent encore (ou dont le fichier arrive d'iCloud), et celles de la
  // corbeille : remise après une relance de l'app, une scène retrouve sa case et son chapitre, comme dans la session.
  const present = new Set(s.nodes.map((n) => n.id));
  const awaiting = (s.awaitingLayout ?? []).filter((l) => !present.has(l.id));
  const plan = prunePlan(s.plan, new Set([...present, ...awaiting.map((l) => l.id), ...s.trash.map((c) => c.id)]));
  return {
    meta: {
      // Ce qu'une version plus récente a écrit et que celle-ci ignore, d'abord : les clés connues l'emportent.
      ...s.metaKeep,
      version: 1,
      title: s.title,
      kind: s.kind,
      ...(s.paperChosen ? { paper: s.paper } : {}),
      ...(s.sceneNumbers ? { sceneNumbers: true } : {}),
      ...(s.underlineHeadings ? { underlineHeadings: true } : {}),
      ...(s.hideWires ? { hideWires: true } : {}),
      ...(s.shared ? { shared: true } : {}),
      ...(rolesToMeta(s.roles) ? { roles: rolesToMeta(s.roles) } : {}),
      ...(s.reviewCopy ? { reviewCopy: true } : {}),
      // Mode Atelier : écrit seulement s'il est actif (absent = « gardienne »).
      ...(s.aiMode === "atelier" ? { aiMode: "atelier" as const } : {}),
      ...(s.markdownCopies ? {} : { markdownCopies: false }),
      layout: [
        ...s.nodes.map((n) => ({
          id: n.id,
          x: Math.round(n.position.x),
          y: Math.round(n.position.y),
          width: typeof n.style?.width === "number" ? n.style.width : undefined,
        })),
        ...awaiting,
      ],
      links: s.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: String(e.label ?? "") })),
      ...(s.frames.length > 0
        ? {
            frames: s.frames.map((f) => {
              const box = frameBox(f);
              return {
                id: f.id,
                title: f.data.title,
                x: Math.round(box.x),
                y: Math.round(box.y),
                width: Math.round(box.width),
                height: Math.round(box.height),
                ...(f.data.kind === "research" ? { kind: "research" as const } : {}),
                ...(f.data.locked ? { locked: true } : {}),
                ...(f.data.beat ? { beat: f.data.beat } : {}),
                ...(f.data.season ? { season: f.data.season } : {}),
                ...(f.data.episode ? { episode: f.data.episode } : {}),
              };
            }),
          }
        : {}),
      ...(isEmptyPlan(plan) ? {} : { plan }),
      ...(hasGoals(s.goals) ? { goals: s.goals } : {}),
      ...(Object.keys(s.progress).length > 0 ? { progress: s.progress } : {}),
      ...(isEmptyPitch(s.pitch) ? {} : { pitch: s.pitch }),
      ...(s.chutier.length > 0 ? { chutier: s.chutier } : {}),
      ...(printToMeta(s.print) ? { print: printToMeta(s.print) } : {}),
      ...(scriptPrintToMeta(s.scriptPdf) ? { scriptPdf: scriptPrintToMeta(s.scriptPdf) } : {}),
      ...(revisionsToMeta(s.revisions) ? { revisions: revisionsToMeta(s.revisions) } : {}),
      ...(bibleExportToMeta(s.bibleExport) ? { bibleExport: bibleExportToMeta(s.bibleExport) } : {}),
      ...(s.coverDesign && coverDesignToMeta(s.coverDesign) ? { coverDesign: coverDesignToMeta(s.coverDesign) } : {}),
      ...(s.bookStyle && bookStyleToMeta(s.bookStyle) ? { bookStyle: bookStyleToMeta(s.bookStyle) } : {}),
      ...(s.imageStyle && imageStyleToMeta(s.imageStyle) ? { imageStyle: imageStyleToMeta(s.imageStyle) } : {}),
      ...(wiresToMeta(s.edges) ? { wires: wiresToMeta(s.edges) } : {}),
      ...(setupsToMeta(s.edges) ? { setups: setupsToMeta(s.edges) } : {}),
      ...(causesToMeta(s.edges) ? { causes: causesToMeta(s.edges) } : {}),
    },
    cards: s.nodes.map((n) => n.data),
    screenplay: s.screenplay,
    manuscript: s.manuscript,
    ...(s.trash.length > 0 ? { trash: s.trash } : {}),
    ...(s.journal.trim() ? { journal: s.journal } : {}),
    ...(Object.keys(s.comments).length > 0 ? { comments: s.comments } : {}),
    ...(Object.keys(s.authors).length > 0 ? { authors: s.authors } : {}),
    ...(Object.keys(s.structure).length > 0 ? { structure: s.structure } : {}),
    ...(Object.keys(s.reservations).length > 0 ? { reservations: s.reservations } : {}),
    ...(Object.keys(s.sceneEdits).length > 0 ? { sceneEdits: s.sceneEdits } : {}),
  };
}

export const p = (text: string) => `<p>${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</p>`;

/** Ce que l'enregistrement lit dans l'état du store (voir toProject). */
export interface ProjectSlice {
  title: string;
  kind: ProjectKind;
  paper: Paper;
  paperChosen: boolean;
  sceneNumbers: boolean;
  underlineHeadings: boolean;
  /** Fils du canevas masqués (réglage du projet, enregistré). */
  hideWires: boolean;
  /** Projet partagé (#131), dans cosmos.json, hors historique. */
  shared: boolean;
  /** Relecteurs désignés (#130), dans cosmos.json, hors historique. */
  roles: Roles;
  /** Copie envoyée pour relecture (#130). */
  reviewCopy: boolean;
  /** Mode de l'IA du projet (« atelier » : l'IA peut proposer du texte, marqué et journalisé). */
  aiMode: AiMode;
  /** Journal de l'IA (ia-journal.md), tel quel : on n'y fait qu'ajouter des lignes. */
  journal: string;
  /** Commentaires ancrés des scènes (commentaires/<id>.md), hors historique comme le manuscrit. */
  comments: Comments;
  /** Qui écrit dans le projet (auteurs/<appareil>.md, #128) : texte tel quel par appareil, hors historique. */
  authors: AuthorFiles;
  /** Verrou « structure » d'un projet partagé (structure/<appareil>.md, #131), tel quel, hors historique. */
  structure: Record<string, string>;
  /** Scènes réservées d'un projet partagé (reservations/<appareil>.md, #131), telles quelles, hors historique. */
  reservations: Record<string, string>;
  /** Qui a modifié chaque scène en dernier (journal/<appareil>.md, #131), tel quel, hors historique. */
  sceneEdits: Record<string, string>;
  markdownCopies: boolean;
  nodes: CardNode[];
  frames: FrameNode[];
  edges: Edge[];
  screenplay: Screenplay | null;
  plan: Plan;
  manuscript: Manuscript;
  goals: Goals;
  progress: Progress;
  pitch: Pitch;
  chutier: Passage[];
  print: PrintOptions;
  scriptPdf: ScriptPrint;
  revisions: Revisions;
  bibleExport: BibleExportState;
  /** Réglages de la couverture complète du livre broché (#78). Facultatif ici : absent, rien n'est écrit. */
  coverDesign?: CoverDesign;
  /** Style du livre broché et de l'EPUB (#258). Facultatif ici : absent, rien n'est écrit. */
  bookStyle?: BookStyle;
  /** Style des images générées (#208). Facultatif ici : absent, rien n'est écrit. */
  imageStyle?: ImageStyleSetting;
  metaKeep: Record<string, unknown>;
  trash: TrashedCard[];
  /**
   * Place des cartes dont le fichier n'est pas encore arrivé d'iCloud (`storage.pending`). Réécrite telle quelle dans
   * cosmos.json, et leurs scènes gardent leur rang dans le plan : sinon la carte revenait sans place ni case. Jamais
   * enregistré à part ; vidé dès que la carte est là.
   */
  awaitingLayout?: CardLayout[];
}
