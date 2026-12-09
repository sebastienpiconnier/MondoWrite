// Contenu du PDF de la Bible (Bible v2) : la Bible du projet lue comme un dossier, pour un lecteur donné.
// « moi » : bible de travail, tout ce qui est rempli ; « tiers » : dossier de présentation (roman) ou bible de
// série (scénario), sans ce qui ne sert qu'à l'auteur. Ce module ne fait que choisir et ordonner le contenu
// (fonctions pures) ; bibleLayout.ts le met en pages, biblePdf.ts le dessine. Rien n'est inventé : une case
// vide n'apparaît pas, une partie vide non plus.

import { fmt, type Messages } from "../i18n";
import { vocab } from "../vocab";
import type { CardData, ProjectKind } from "../types";
import type { Plan } from "../plan";
import { beatText, chapterNumbers, templateBeats } from "../plan";
import { bookOrder } from "../book";
import type { Pitch } from "../pitch";
import { NOVEL_CHIPS, formOf, isSeriesForm, readEpisodes, type PitchText } from "../pitch";
import { feasibilityText, pitchLabels } from "../feasibility";
import { paginate } from "../screenplay/paginate";
import { LAYOUTS, type Paper } from "../screenplay/layout";
import { allEpisodes, seriesOf } from "../screenplay/series";
import { seriesLinks, appearances, bySeason, episodeCast, episodeGrid, episodeNumbers, episodeOrder, episodeThreads, manySeasons, pivotOf } from "../episodes";
import { bookWords, type Manuscript } from "../manuscript";
import type { Screenplay } from "../screenplay/model";
import { listScenes, sceneCharacters, sceneSynopsis } from "../screenplay/scenes";
import { beatOf, sectionLabel } from "../screenplay/template";
import { screenplaySceneTexts, timeline } from "../timeline";
import type { CardNode } from "../projectState";
import { CHARACTER_FIELDS, CHARACTER_HEAD_FIELDS, ficheText, ficheValue, isCardRefField, isPrincipal, isSettledQuestion, motorFields, nicknames, sheetFields } from "../character";
import { valueLabels } from "./projectDocs";
import { wireFicheOf } from "../wires";
import { PART_OF, partNumber, type PartKey } from "../bibleParts";
import { COVER_NONE, type BibleExportOptions } from "../bibleExport";
import { isMediaName } from "../media";
import { punct } from "../typoRules";
import { htmlToBlocks, runsText, type Block } from "./doc";

export interface PackRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export interface Cell {
  label: string;
  value: string;
}

export type PackBlock =
  | { kind: "h2"; text: string }
  | { kind: "h3"; text: string; sub?: string }
  | { kind: "lead"; text: string }
  | { kind: "para"; runs: PackRun[]; small?: boolean; muted?: boolean }
  | { kind: "label"; text: string }
  | { kind: "chips"; items: string[] }
  | { kind: "cells"; items: Cell[] }
  | { kind: "arc"; from: Cell; to: Cell }
  | { kind: "person"; name: string; meta: string; hook: string; image: string | null; initials: string }
  | { kind: "thumbs"; items: { image: string; caption: string }[] }
  | { kind: "list"; items: { mark: string; text: string; note?: string }[]; columns: 1 | 2 }
  /**
   * Grille des fils : une ligne par intrigue, une colonne par partie du pilote ou par épisode (numérotée,
   * légende dessous). `marks` : numéros des colonnes quand ce ne sont pas 1, 2, 3… (numéros des épisodes).
   */
  | { kind: "grid"; cols: string[]; marks?: string[]; rows: { label: string; cells: boolean[] }[] }
  | { kind: "rule" }
  | { kind: "pageBreak" };

export interface PackSection {
  part: PartKey;
  /** « 2 · Personnages » */
  kicker: string;
  title: string;
  blocks: PackBlock[];
}

export interface BiblePack {
  /**
   * Pages à ajouter à la fin du PDF (0 : aucune) : le début du pilote (scénario) ou du manuscrit (roman, lot 6).
   * La dernière section les annonce.
   */
  annexPages: number;
  title: string;
  author: string;
  /** « Dossier de présentation », « Bible de série », « Bible de travail » */
  kind: string;
  tagline: string;
  /** « Roman · Thriller · 85 000 mots » */
  meta: string;
  /** « Octobre 2026 » */
  date: string;
  cover: string | null;
  sections: PackSection[];
}

export interface PackSource {
  title: string;
  kind: ProjectKind;
  nodes: CardNode[];
  edges: { source: string; target: string; label?: unknown; data?: Record<string, unknown> }[];
  plan: Plan;
  manuscript: Manuscript;
  pitch: Pitch;
  screenplay: Screenplay | null;
  goals?: { total?: number };
  /** Format de page du scénario, pour les pages de la faisabilité d'un film (Letter par défaut). */
  paper?: Paper;
}

export interface PackContext {
  t: Messages;
  lang: string;
  author: string;
  date: Date;
  /** Profil de l'appareil : parcours et œuvres pour la page « L'auteur » d'un dossier envoyé (jamais dans le projet). */
  profile?: { bio?: string; works?: string };
}

/** Pages du pilote jointes en annexe, au plus. */
export const PILOT_PAGES = 10;
/** Pages du manuscrit jointes en extrait (roman), au plus. */
export const EXTRACT_PAGES = 10;
/** Colonnes de la grille des fils, au plus (au-delà, elle serait illisible). */
const MAX_GRID_COLS = 16;

/** Images des lieux en vignettes, au plus. */
export const MAX_THUMBS = 4;

const clean = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** HTML d'une carte → paragraphes (listes en tirets), titres internes en gras. */
function paras(html: string): PackBlock[] {
  return htmlToBlocks(html).flatMap((b: Block): PackBlock[] => {
    if (b.kind === "image") return [];
    const runs = b.runs.map((r) => ({ text: r.text, ...(r.bold || b.kind === "heading" ? { bold: true } : {}), ...(r.italic ? { italic: true } : {}) }));
    if (b.kind === "paragraph" && b.list) runs.unshift({ text: b.list === "number" ? `${b.index ?? 1}. ` : "– " });
    return runsText(runs).trim() ? [{ kind: "para", runs }] : [];
  });
}

const firstSentence = (html: string) => {
  const text = clean(htmlToBlocks(html).map((b) => ("runs" in b ? runsText(b.runs) : "")).join(" "));
  const m = text.match(/^.{1,180}?[.!?…](\s|$)/);
  return m ? m[0].trim() : text.length > 180 ? `${text.slice(0, 179)}…` : text;
};

const initials = (name: string) =>
  name
    .split(/[\s-]+/)
    .filter((w) => /^\p{Lu}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join("") || (name.trim()[0] ?? "?").toUpperCase();

export function buildBiblePack(s: PackSource, options: BibleExportOptions, ctx: PackContext): BiblePack {
  const { t, lang } = ctx;
  const e = t.bibleExport;
  const v = vocab(t, s.kind);
  const forMe = options.audience === "moi";
  const cards = s.nodes.map((n) => n.data);
  const byType = (type: CardData["type"]) => cards.filter((c) => c.type === type).sort((a, b) => a.title.localeCompare(b.title, lang));
  const titleOf = (id: string) => cards.find((c) => c.id === id)?.title.trim() ?? "";
  // Forme du projet (pastille Format) : un film n'a ni saison ni épisodes, une série n'a pas de faisabilité.
  const form = formOf(s.kind, s.pitch);
  const film = form === "film";
  const series = s.kind === "scenario" && !film;
  const labels = pitchLabels(t.pitch, form);
  const kindLabel = forMe ? e.kinds.work : film ? e.kinds.film : s.kind === "scenario" && isSeriesForm(form) ? e.kinds.series : e.kinds.pitch;
  const num = (n: number) => new Intl.NumberFormat(lang).format(n);
  // Épisodes de la série : sections du scénario (screenplay/series.ts), lues comme des cartes Épisode le temps de
  // l'export (numéro, saison, synopsis) ; à défaut, les anciennes cartes Épisode (lot 6), dans l'ordre de la saison.
  const sectionEpisodes: CardData[] =
    s.kind === "scenario" && s.screenplay
      ? seriesOf(s.screenplay.elements).flatMap((season, k) =>
          season.episodes.map((ep) => ({ id: ep.id, type: "episode" as const, title: ep.title, html: "", fiche: { numero: String(ep.number), saison: String(k + 1), ...(ep.synopsis ? { synopsis: ep.synopsis } : {}) } })),
        )
      : [];
  const episodes = s.kind === "scenario" ? (sectionEpisodes.length > 0 ? sectionEpisodes : episodeOrder(cards)) : [];
  const gridCards = sectionEpisodes.length > 0 ? [...cards.filter((c) => c.type !== "episode"), ...sectionEpisodes] : cards;
  // Fils virtuels des épisodes-sections (intrigues et personnages de leurs scènes), le temps de l'export.
  const epEdges =
    sectionEpisodes.length > 0 && s.screenplay
      ? [
          ...s.edges,
          ...seriesLinks(
            allEpisodes(s.screenplay.elements).map((ep) => ({
              id: ep.id,
              scenes: listScenes(s.screenplay!.elements.slice(ep.start, ep.end)).map((sc) => ({
                cardId: sc.cardId,
                speakers: sceneCharacters(s.screenplay!.elements.slice(ep.start, ep.end), sc).map((c) => c.name),
              })),
            })),
            cards,
            s.edges,
          ),
        ]
      : s.edges;
  // Comme la couverture de la Bible : seulement les scènes qui ont une carte.
  const words = bookWords(s.manuscript, cards);

  // Ligne de couverture : roman ou série, genre, volume (mots écrits, ou objectif).
  const volume = s.kind === "scenario" ? "" : s.goals?.total ? fmt(e.wordsTarget, { n: num(s.goals.total) }) : words > 0 ? fmt(e.words, { n: num(words) }) : "";
  const meta = [s.kind === "scenario" ? clean(s.pitch.format) || (film ? "" : e.series) : e.novel, clean(s.pitch.genre), volume].filter(Boolean).join(" · ");

  const sections: PackSection[] = [];
  const section = (part: PartKey, title: string, blocks: PackBlock[]) => {
    if (blocks.length > 0) sections.push({ part, kicker: fmt(t.bible.partTitle, { n: partNumber(part), part: t.bible.parts[part] }), title, blocks });
  };

  for (const part of options.parts) {
    const blocks: PackBlock[] = [];

    if (part === "presentation") {
      const p = s.pitch;
      if (clean(p.logline)) blocks.push({ kind: "label", text: t.pitch.fields.logline }, { kind: "lead", text: clean(p.logline) });
      // Pastilles : les valeurs seules ; statut, « d'après » et crédits avec leur libellé (une valeur seule serait obscure).
      const chips = (["genre", "cible", "format", "forme", "pilote", "pov", "temps", "ton"] as const)
        .filter((k) => (k !== "format" || s.kind !== "scenario") && (s.kind !== "scenario" || !(NOVEL_CHIPS as readonly string[]).includes(k)) && ((k !== "forme" && k !== "pilote") || !film))
        .map((k) => clean(p[k]))
        .filter(Boolean);
      if (chips.length > 0) blocks.push({ kind: "chips", items: chips });
      const facts = (["dapres", "credits", "statut"] as const).map((k) => ({ label: t.pitch.fields[k], value: clean(p[k]) })).filter((f) => f.value);
      if (facts.length > 0) blocks.push({ kind: "para", small: true, muted: true, runs: facts.flatMap((f, i) => [...(i > 0 ? [{ text: " · " }] : []), { text: `${f.label} : `, bold: true }, { text: f.value }]) });
      const presentationTexts: readonly PitchText[] = film
        ? ["resume", "pourquoi", "nestPas", "comps", "intention", "noteRealisation"]
        : s.kind === "scenario"
          ? ["resume", "pourquoi", "promesse", "nestPas", "comps", "intention"]
          : ["resume", "comps", "intention"];
      // Pour un tiers, une phrase sur le destinataire termine la note d'intention (réglage de l'export).
      const recipient = forMe ? "" : clean(options.recipient);
      for (const key of presentationTexts) {
        const text = (p[key] ?? "").trim();
        if (!text && !(key === "intention" && recipient)) continue;
        blocks.push({ kind: "label", text: labels.fields[key] });
        for (const line of text.split(/\n+/).map((l) => l.trim()).filter(Boolean)) blocks.push({ kind: "para", runs: [{ text: line }] });
        if (key === "intention" && recipient) blocks.push({ kind: "para", runs: [{ text: recipient }] });
      }
      const themes = byType("theme");
      if (themes.length > 0) {
        blocks.push({ kind: "label", text: v.types.theme.section });
        if (forMe) for (const th of themes) blocks.push({ kind: "h3", text: th.title.trim() || t.bible.untitled }, ...paras(th.html));
        else blocks.push({ kind: "para", runs: [{ text: themes.map((th) => th.title.trim()).filter(Boolean).join(" · ") }] });
      }
      // Autres supports (lot 7) : un argument de vente, pour un tiers seulement.
      if (!forMe && series) blocks.push(...pitchText("supports"));
      section(part, e.titles.presentation, blocks);
    }

    if (part === "personnages") {
      const all = byType("personnage").filter((c) => c.title.trim() || !forMe);
      const principals = all.filter(isPrincipal);
      // Personne n'est coché « principal » : tout le monde a sa fiche.
      const full = forMe || principals.length === 0 ? [...principals, ...all.filter((c) => !isPrincipal(c))] : principals;
      const others = full === principals ? all.filter((c) => !isPrincipal(c)) : [];
      // Bible de série : tout le monde en une page, d'un coup d'œil, avant les fiches.
      // Avec des épisodes, le mémo dit aussi où chacun paraît (pivot ou relié par un fil).
      const seen = series ? appearances(gridCards, epEdges) : new Map<string, string[]>();
      const memoNote = (c: CardData) => {
        const where = seen.get(c.id) ?? [];
        const inEps = where.length === 0 ? "" : where.length === 1 ? fmt(e.inEpisode, { n: where[0] }) : fmt(e.inEpisodes, { list: where.join(", ") });
        return [clean(c.fiche?.accroche), inEps].filter(Boolean).join(" · ");
      };
      const memo = all.filter((c) => c.title.trim() && memoNote(c));
      // Ce qui tient la bande ensemble (lot 7, Final Draft) : en tête de la partie.
      if (series) blocks.push(...pitchText("ensemble"));
      if (s.kind === "scenario" && options.memo && memo.length >= 2) {
        blocks.push({ kind: "label", text: e.memo }, { kind: "list", columns: 2, items: memo.map((c) => ({ mark: "", text: c.title.trim(), note: memoNote(c) })) }, { kind: "pageBreak" });
      }
      // Les fiches s'enchaînent, séparées d'un filet (roman comme scénario) : une page par personnage
      // laissait des pages presque vides.
      full.forEach((c, i) => {
        if (i > 0) blocks.push({ kind: "rule" });
        blocks.push(...characterBlocks(c));
      });
      if (others.length > 0) {
        blocks.push({ kind: "rule" }, { kind: "label", text: e.alsoTitle });
        blocks.push({ kind: "list", columns: 1, items: others.map((c) => ({ mark: "", text: c.title.trim() || t.bible.untitled, note: clean(c.fiche?.accroche) || firstSentence(c.html) })) });
      }
      section(part, v.types.personnage.section, blocks);
    }

    if (part === "univers") {
      const places = byType("lieu");
      if (series) blocks.push(...pitchText("arene", false), ...pitchText("avantPilote"));
      if (options.places) {
        const thumbs = places.flatMap((c) => [c.image, ...(c.images ?? [])].filter((n): n is string => !!n && isMediaName(n)).map((image) => ({ image, caption: c.title.trim() })));
        // Une image par lieu d'abord, puis les autres.
        const firstOf = thumbs.filter((th, i) => thumbs.findIndex((x) => x.caption === th.caption) === i);
        const picked = [...firstOf, ...thumbs.filter((th) => !firstOf.includes(th))].slice(0, MAX_THUMBS);
        if (picked.length > 0) blocks.push({ kind: "thumbs", items: picked });
      }
      for (const c of places) {
        const facts = (["epoque", "ambiance", "importance", "evenements"] as const).map((k) => ({ label: t.fiche.fields[k], value: clean(c.fiche?.[k]) })).filter((x) => x.value);
        blocks.push({ kind: "h3", text: c.title.trim() || t.bible.untitled, sub: clean(c.fiche?.epoque) });
        blocks.push(...paras(c.html));
        const rest = facts.filter((f) => f.label !== t.fiche.fields.epoque);
        if (rest.length > 0) blocks.push({ kind: "para", small: true, runs: rest.flatMap((f, i) => [...(i > 0 ? [{ text: " · " }] : []), { text: `${f.label} : `, bold: true }, { text: f.value }]) });
      }
      // Les cartes du monde (lot 7) : groupes, objets, événements, règles.
      for (const type of ["groupe", "objet", "evenement", "regle"] as const) blocks.push(...worldBlocks(type));
      section(part, s.kind === "scenario" ? e.titles.universeScript : e.titles.universe, blocks);
      // Glossaire (#175) : à part, en fin d'Univers, par ordre alphabétique. Le mot, sa définition, puis origine et variantes.
      section(part, v.types.terme.section, glossaryBlocks());
    }

    if (part === "structure") {
      if (series) {
        blocks.push(...pitchText("mecanique"), ...pitchText("episodeType"), ...pitchText("saison"), ...pitchText("finSaison"), ...episodeBlocks(), ...(form === "miniserie" ? [] : pitchText("suite")));
      }
      // Film : le traitement (en option), le récit en entier avant les intrigues.
      if (film) blocks.push(...pitchText("traitement"));
      for (const c of byType("intrigue")) {
        blocks.push({ kind: "h3", text: c.title.trim() || t.bible.untitled, sub: clean(c.fiche?.nature) });
        const cells = (["question", "enjeu", "declencheur", "tournant", "resolution"] as const).map((k) => ({ label: t.fiche.fields[k], value: clean(c.fiche?.[k]) })).filter((x) => x.value);
        if (cells.length > 0) blocks.push({ kind: "cells", items: cells });
        if (forMe) blocks.push(...paras(c.html));
      }
      blocks.push(...worldBlocks("secret"));
      if (s.kind === "scenario" && options.grid) {
        // Les fils de la saison (intrigues × épisodes) ; sans épisodes reliés, ceux du pilote.
        const season = seasonGrid();
        blocks.push(...(season.length > 0 ? season : threadGrid()));
      }
      blocks.push(...planBlocks());
      // Film : ce que demandera le tournage, d'après le scénario tant que l'auteur ne l'a pas écrit lui-même.
      if (film) {
        const feasibility = (s.pitch.faisabilite ?? "").trim() || feasibilityFromScript();
        if (feasibility) blocks.push({ kind: "h2", text: labels.fields.faisabilite }, ...feasibility.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l): PackBlock => ({ kind: "para", runs: [{ text: l }] })));
      }
      if (s.kind === "scenario") {
        // Écrire la série (ou le film) : ce qu'un scénariste qui rejoint l'écriture doit savoir.
        const rules = (["aFaire", "aEviter"] as const).map((k) => ({ label: labels.fields[k], value: clean(s.pitch[k]) })).filter((x) => x.value);
        const pistes = pitchText("pistes");
        if (rules.length > 0 || pistes.length > 0) {
          blocks.push({ kind: "h2", text: film ? t.pitch.filmTitle : t.pitch.seriesTitle });
          if (rules.length > 0) blocks.push({ kind: "cells", items: rules });
          blocks.push(...pistes);
        }
      }
      section(part, e.titles.structure, blocks);
    }

    if (part === "pourVous") {
      // Questions ouvertes d'abord ; une question décidée dit ce qui a été décidé ; une abandonnée n'est plus listée.
      const asked = byType("question").filter((c) => c.fiche?.etat !== "abandonnee");
      const questions = [
        ...[...asked.filter((c) => !isSettledQuestion(c)), ...asked.filter(isSettledQuestion)].map((c) =>
          isSettledQuestion(c) ? { mark: "✓", text: c.title.trim() || firstSentence(c.html), note: clean(c.fiche?.decision) } : { mark: "?", text: c.title.trim() || firstSentence(c.html) },
        ),
        ...byType("personnage").flatMap((c) => (c.questions ?? []).map((q) => ({ mark: "?", text: `${c.title.trim()} : ${q}` }))),
      ].filter((q) => q.text);
      if (questions.length > 0) blocks.push({ kind: "label", text: v.types.question.section }, { kind: "list", columns: 1, items: questions });
      const ideas = byType("idee").filter((c) => c.title.trim() || c.html.replace(/<[^>]+>/g, "").trim());
      if (ideas.length > 0) {
        blocks.push({ kind: "label", text: v.types.idee.section });
        for (const c of ideas) blocks.push(...(c.title.trim() ? [{ kind: "h3" as const, text: c.title.trim() }] : []), ...paras(c.html));
      }
      const sources = [...byType("lien"), ...byType("document"), ...byType("image")].filter((c) => c.title.trim() || c.fiche?.url);
      if (sources.length > 0) {
        blocks.push({ kind: "label", text: e.sources });
        blocks.push({ kind: "list", columns: 1, items: sources.map((c) => ({ mark: "–", text: c.title.trim() || clean(c.fiche?.url), note: [clean(c.fiche?.auteur), clean(c.fiche?.publication), clean(c.fiche?.url), clean(c.fiche?.retenir)].filter(Boolean).join(" · ") })) });
      }
      section(part, t.bible.parts.pourVous, blocks);
    }
  }

  // Page « L'auteur » d'un dossier envoyé : pourquoi il porte la série, parcours, œuvres (profil de l'appareil).
  if (!forMe) {
    const why = s.kind === "scenario" ? pitchText("pourquoiMoi") : [];
    const bio = (ctx.profile?.bio ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const works = (ctx.profile?.works ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean);
    const blocks: PackBlock[] = [
      ...why,
      ...bio.map((l): PackBlock => ({ kind: "para", runs: [{ text: l }] })),
      ...(works.length > 0 ? [{ kind: "label", text: e.works } as PackBlock, { kind: "list", columns: 1, items: works.map((w) => ({ mark: "–", text: w })) } as PackBlock] : []),
    ];
    if (blocks.length > 0) sections.push({ part: "presentation", kicker: e.authorKicker, title: ctx.author.trim() || e.authorKicker, blocks });
  }

  // Annexe : les premières pages du pilote (scénario), annoncées par une page ; biblePdf.ts les ajoute après.
  const pilotPages = options.pilot && s.kind === "scenario" && listScenes(s.screenplay?.elements ?? []).length > 0 ? PILOT_PAGES : 0;
  if (pilotPages > 0) sections.push({ part: "structure", kicker: e.annex, title: film ? e.firstPagesTitle : e.pilotTitle, blocks: [{ kind: "para", runs: [{ text: e.pilotNote }] }] });
  // Roman : le début du manuscrit au format Shunn, pour un éditeur (dialogue : PDF du menu Exporter).
  const extractPages = options.extract && s.kind === "roman" && words > 0 ? EXTRACT_PAGES : 0;
  if (extractPages > 0) sections.push({ part: "structure", kicker: e.annex, title: e.extractTitle, blocks: [{ kind: "para", runs: [{ text: e.extractNote }] }] });

  return {
    annexPages: pilotPages || extractPages,
    title: s.title.trim() || t.home.untitled,
    author: ctx.author.trim(),
    kind: kindLabel,
    tagline: clean(s.pitch.tagline),
    meta,
    date: new Intl.DateTimeFormat(lang, { month: "long", year: "numeric" }).format(ctx.date),
    cover: coverOf(options.cover, s.pitch.visuel),
    sections,
  };

  /** Un texte de la couverture sous son libellé (un paragraphe par ligne). */
  function pitchText(key: PitchText, withLabel = true): PackBlock[] {
    const text = (s.pitch[key] ?? "").trim();
    if (!text) return [];
    const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l): PackBlock => ({ kind: "para", runs: [{ text: l }] }));
    return withLabel ? [{ kind: "label", text: labels.fields[key] }, ...lines] : lines;
  }

  /** Faisabilité d'un film lue dans le scénario (feasibility.ts), comme la couverture la propose. */
  function feasibilityFromScript(): string {
    const elements = s.screenplay?.elements ?? [];
    return feasibilityText(elements, cards, paginate(elements, LAYOUTS[s.paper ?? "letter"]), t.pitch, lang);
  }

  /**
   * Épisodes : pour un tiers, une liste courte (titre, synopsis, pivot), sans séquencier ni traitement ;
   * pour soi, chaque épisode avec ses intrigues, ses personnages et ses notes. Projet pas encore repris
   * (anciennes lignes de la couverture) : ces lignes.
   */
  function episodeBlocks(): PackBlock[] {
    if (episodes.length === 0) {
      const lines = readEpisodes(s.pitch.episodes);
      return lines.length === 0 ? [] : [{ kind: "label", text: t.pitch.fields.episodes }, { kind: "list", columns: 1, items: lines.map((ep, i) => ({ mark: String(i + 1), text: ep.title, note: ep.synopsis })) }];
    }
    const numbers = episodeNumbers(episodes);
    const named = (c: CardData) => c.title.trim() || t.bible.untitled;
    const pivotNote = (c: CardData) => {
      const pivot = pivotOf(c, cards);
      return pivot?.title.trim() ? `${t.fiche.fields.pivot} : ${pivot.title.trim()}` : "";
    };
    // Repère de la saison (lot 7) : mi-saison, fin de saison.
    const marker = (c: CardData) => (c.fiche?.repere === "milieu" || c.fiche?.repere === "final" ? t.fiche.values.repere[c.fiche.repere] : "");
    // Dès deux saisons, un intertitre par saison.
    const seasons = manySeasons(episodes) ? bySeason(episodes) : [{ season: 0, episodes }];
    const seasonLabel = (n: number): PackBlock[] => (n > 0 ? [{ kind: "label", text: fmt(e.season, { n }) }] : []);
    if (!forMe)
      return [
        { kind: "label", text: v.types.episode.section },
        ...seasons.flatMap(({ season, episodes: list }): PackBlock[] => [
          ...seasonLabel(season),
          { kind: "list", columns: 1, items: list.map((c) => ({ mark: numbers.get(c.id)!, text: named(c), note: [marker(c), clean(c.fiche?.synopsis), pivotNote(c)].filter(Boolean).join(" · ") })) },
        ]),
      ];
    const out: PackBlock[] = [{ kind: "h2", text: v.types.episode.section }];
    for (const c of episodes) {
      const opens = seasons.find((g) => g.episodes[0] === c);
      if (seasons.length > 1 && opens) out.push(...seasonLabel(opens.season));
      out.push({ kind: "h3", text: `${numbers.get(c.id)}. ${named(c)}`, sub: [marker(c), pivotOf(c, cards)?.title.trim()].filter(Boolean).join(" · ") });
      if (clean(c.fiche?.synopsis)) out.push({ kind: "para", runs: [{ text: clean(c.fiche?.synopsis) }] });
      const facts = [
        { label: v.types.intrigue.section, value: episodeThreads(c, gridCards, epEdges).map(named).join(", ") },
        { label: v.types.personnage.section, value: episodeCast(c, gridCards, epEdges).map(named).join(", ") },
      ].filter((f) => f.value);
      if (facts.length > 0) out.push({ kind: "para", small: true, runs: facts.flatMap((f, i) => [...(i > 0 ? [{ text: " · " }] : []), { text: `${f.label} : `, bold: true }, { text: f.value }]) });
      out.push(...paras(c.html));
    }
    return out;
  }

  /**
   * Cartes du monde d'un type (lot 7) : titre (et sous-titre : la date d'un événement, la nature d'un groupe),
   * texte, fiche en une ligne, cartes reliées par un fil. La certitude ne sert qu'à l'auteur.
   */
  function worldBlocks(type: "groupe" | "objet" | "evenement" | "regle" | "secret"): PackBlock[] {
    const list = byType(type).filter((c) => c.title.trim() || c.html.replace(/<[^>]+>/g, "").trim());
    if (list.length === 0) return [];
    const subKey = type === "evenement" ? "quand" : type === "groupe" ? "nature" : "";
    const labels = { ...t.fiche.fields, ...((t.fiche.typeLabels as Partial<Record<string, Record<string, string>>>)[type] ?? {}) } as Record<string, string>;
    const values = valueLabels(t);
    const out: PackBlock[] = [{ kind: "label", text: v.types[type].section }];
    for (const c of list) {
      out.push({ kind: "h3", text: c.title.trim() || t.bible.untitled, sub: subKey ? clean(c.fiche?.[subKey]) : undefined });
      out.push(...paras(c.html));
      const facts = sheetFields(type)
        .filter((k) => k !== subKey && (forMe || k !== "certitude"))
        .map((k) => ({ label: labels[k] ?? k, value: clean(isCardRefField(k) ? ficheValue(c, k, cards) : c.fiche?.[k] ? ficheText(k, c.fiche[k], values) : "") }))
        .filter((x) => x.value);
      if (facts.length > 0) out.push({ kind: "para", small: true, runs: facts.flatMap((f, i) => [...(i > 0 ? [{ text: " · " }] : []), { text: `${f.label} : `, bold: true }, { text: f.value }]) });
      const near = s.edges.flatMap((ed) => (ed.source === c.id ? [ed.target] : ed.target === c.id ? [ed.source] : [])).map(titleOf).filter(Boolean);
      if (near.length > 0) out.push({ kind: "para", small: true, muted: true, runs: [{ text: `${t.bible.linkedTo} : `, bold: true }, { text: [...new Set(near)].join(", ") }] });
    }
    return out;
  }

  /** Glossaire (#175) : une ligne par terme, dans l'ordre alphabétique (byType), définition et détails dessous. */
  function glossaryBlocks(): PackBlock[] {
    const terms = byType("terme").filter((c) => c.title.trim());
    if (terms.length === 0) return [];
    const labels = { ...t.fiche.fields, ...((t.fiche.typeLabels as Partial<Record<string, Record<string, string>>>).terme ?? {}) } as Record<string, string>;
    const colon = punct(":", lang);
    const items = terms.map((c) => {
      const variants = (c.fiche?.variantes ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean).join(", ");
      const details = [
        clean(c.fiche?.origine) ? `${labels.origine}${colon} ${clean(c.fiche?.origine)}` : "",
        variants ? `${labels.variantes}${colon} ${variants}` : "",
      ].filter(Boolean);
      const note = [clean(c.fiche?.definition) || firstSentence(c.html), ...details].filter(Boolean).join(" · ");
      return { mark: "", text: c.title.trim(), note: note || undefined };
    });
    return [{ kind: "list", columns: 1, items }];
  }

  /** Grille des fils de la saison : intrigues × épisodes, s'il y a au moins deux épisodes et un fil. */
  function seasonGrid(): PackBlock[] {
    if (episodes.length < 2 || episodes.length > MAX_GRID_COLS) return [];
    const grid = episodeGrid(gridCards, epEdges);
    if (grid.rows.length === 0) return [];
    return [{ kind: "label", text: e.gridSeason }, { kind: "grid", cols: episodes.map((c) => c.title.trim() || t.bible.untitled), marks: grid.cols, rows: grid.rows }];
  }

  /** Grille des fils du pilote : intrigues × parties du scénario (sections, ou scènes s'il n'y en a pas). */
  function threadGrid(): PackBlock[] {
    const elements = s.screenplay?.elements ?? [];
    const threads = byType("intrigue").filter((c) => c.title.trim());
    if (threads.length === 0) return [];
    const beatLabels = t.plan.beats as Record<string, { label: string }>;
    const cols: { label: string; ids: string[] }[] = [];
    let current: { label: string; ids: string[] } | null = null;
    for (const el of elements) {
      if (el.type === "section") {
        const key = beatOf(el.text);
        current = { label: (key && beatLabels[key]?.label) || sectionLabel(el.text), ids: [] };
        cols.push(current);
      } else if (el.type === "sceneHeading" && el.cardId) {
        if (!current) {
          current = { label: "", ids: [] };
          cols.push(current);
        }
        current.ids.push(el.cardId);
      }
    }
    let parts = cols.filter((c) => c.ids.length > 0);
    // Sans sections : une colonne par scène, si elles ne sont pas trop nombreuses.
    if (parts.length <= 1) parts = parts.flatMap((c) => c.ids).map((id) => ({ label: titleOf(id), ids: [id] }));
    if (parts.length < 2 || parts.length > MAX_GRID_COLS) return [];
    const order = parts.flatMap((c) => c.ids);
    const rows = timeline(cards, s.edges, screenplaySceneTexts(elements), order, lang).find((g) => g.type === "intrigue")?.rows ?? [];
    const grid = rows
      .filter((r) => r.count > 0)
      .map((r) => {
        let at = 0;
        const cells = parts.map((c) => {
          const here = r.cells.slice(at, at + c.ids.length).some((x) => x !== "none");
          at += c.ids.length;
          return here;
        });
        return { label: r.card.title.trim(), cells };
      });
    if (grid.length === 0) return [];
    return [
      { kind: "label", text: film ? e.gridFilm : e.grid },
      { kind: "grid", cols: parts.map((c, i) => c.label || String(i + 1)), rows: grid },
    ];
  }

  function characterBlocks(c: CardData): PackBlock[] {
    const f = c.fiche ?? {};
    const name = c.title.trim() || t.bible.untitled;
    const metaLine = [clean(f.role), clean(f.age), clean(f.metier)].filter(Boolean).join(" · ");
    const out: PackBlock[] = [{ kind: "person", name, meta: metaLine, hook: clean(f.accroche), image: c.image && isMediaName(c.image) ? c.image : null, initials: initials(name) }];
    out.push(...paras(c.html));
    const labels = t.character.motor.labels as Record<string, string>;
    const motor = motorFields(c).map((k) => ({ label: labels[k] ?? k, value: clean(f[k]) })).filter((x) => x.value);
    if (motor.length > 0) out.push({ kind: "cells", items: motor });
    const stakes = (["enjeuExt", "enjeuRel", "enjeuInt"] as const).map((k) => ({ label: t.character.fields[k], value: clean(f[k]) })).filter((x) => x.value);
    if (stakes.length > 0) out.push({ kind: "cells", items: stakes });
    // Paradoxe et dilemme (lot 7, Final Draft) : aussi pour un tiers, ils disent le personnage en deux cases.
    const depth = (["paradoxe", "dilemme"] as const).map((k) => ({ label: t.character.fields[k], value: clean(f[k]) })).filter((x) => x.value);
    if (depth.length > 0) out.push({ kind: "cells", items: depth });
    if (clean(f.debut) || clean(f.fin)) out.push({ kind: "arc", from: { label: t.character.fields.debut, value: clean(f.debut) }, to: { label: t.character.fields.fin, value: clean(f.fin) } });
    else if (clean(f.arc)) out.push({ kind: "para", runs: [{ text: `${t.character.fields.arc} : `, bold: true }, { text: clean(f.arc) }] });
    // Le reste de la fiche : tout pour soi ; pour un tiers, seulement la voix.
    const shown = new Set<string>([...motorFields(c), ...CHARACTER_HEAD_FIELDS, "role", "age", "metier", "relations", "surnoms", "enjeuExt", "enjeuRel", "enjeuInt", "paradoxe", "dilemme"]);
    const extra = CHARACTER_FIELDS.filter((k) => !shown.has(k) && forMe).map((k) => ({ label: t.character.fields[k], value: clean(f[k]) })).filter((x) => x.value);
    for (const x of extra) out.push({ kind: "para", small: true, runs: [{ text: `${x.label} : `, bold: true }, { text: x.value }] });
    // Relations : les fils vers les autres personnages, puis le champ de la fiche.
    const rel = s.edges
      .filter((ed) => (ed.source === c.id || ed.target === c.id) && cards.find((x) => x.id === (ed.source === c.id ? ed.target : ed.source))?.type === "personnage")
      .map((ed) => {
        const other = titleOf(ed.source === c.id ? ed.target : ed.source);
        const label = clean(String(ed.label ?? ""));
        // Fiche du fil (lot 7) : ce qui se joue entre eux, entre parenthèses.
        const stake = clean(wireFicheOf(ed)?.enjeu);
        return `${label ? `${label} ${other}` : other}${stake ? ` (${stake})` : ""}`;
      })
      .filter(Boolean);
    const relText = [...rel, clean(f.relations)].filter(Boolean).join(" · ");
    if (relText) out.push({ kind: "para", small: true, muted: true, runs: [{ text: `${t.character.fields.relations} : `, bold: true }, { text: relText }] });
    if (forMe && nicknames(c).length > 0 && !metaLine.includes(nicknames(c)[0])) out.push({ kind: "para", small: true, muted: true, runs: [{ text: `${t.character.fields.surnoms} : `, bold: true }, { text: nicknames(c).join(", ") }] });
    return out;
  }

  function planBlocks(): PackBlock[] {
    const out: PackBlock[] = [];
    if (s.kind === "scenario") {
      const elements = s.screenplay?.elements ?? [];
      const scenes = listScenes(elements);
      if (scenes.length === 0) return out;
      out.push({ kind: "label", text: e.scenes }, { kind: "list", columns: 1, items: scenes.map((sc) => ({ mark: String(sc.number), text: clean(sc.text) || t.bible.untitled, note: clean(sceneSynopsis(elements, sc.index)) })) });
      return out;
    }
    const order = bookOrder(s.nodes, s.plan).filter((id) => {
      const c = cards.find((x) => x.id === id);
      return c?.type === "scene" && !c.page;
    });
    if (order.length === 0) return out;
    const sceneTitle = (id: string) => titleOf(id) || t.bible.untitled;
    const synopsis = (id: string) => clean(cards.find((c) => c.id === id)?.fiche?.synopsis);
    const chapters = s.plan.chapters ?? [];
    if (chapters.length > 0) {
      const numbers = chapterNumbers(s.plan, order);
      const items = chapters
        .filter((ch) => ch.scenes.some((id) => order.includes(id)))
        .sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0))
        .map((ch) => ({
          mark: String(numbers.get(ch.id) ?? ""),
          text: ch.title.trim() || fmt(t.chapters.numbered, { n: numbers.get(ch.id) ?? 0 }),
          note: ch.scenes.filter((id) => order.includes(id)).map(sceneTitle).join(" · "),
        }));
      out.push({ kind: "label", text: e.plan }, { kind: "list", columns: 2, items });
      return out;
    }
    const beats = templateBeats(s.plan.template, s.plan.custom);
    if (s.plan.template !== "libre" && beats.some((b) => (s.plan.beats[b] ?? []).length > 0)) {
      const beatLabels = t.plan.beats as Record<string, { label: string }>;
      for (const b of beats) {
        const ids = (s.plan.beats[b] ?? []).filter((id) => order.includes(id));
        if (ids.length === 0) continue;
        out.push({ kind: "label", text: beatText(b, beatLabels as Record<string, { label: string; hint: string }>, s.plan.custom).label });
        out.push({ kind: "list", columns: 1, items: ids.map((id) => ({ mark: String(order.indexOf(id) + 1), text: sceneTitle(id), note: synopsis(id) })) });
      }
      return out;
    }
    out.push({ kind: "label", text: e.plan }, { kind: "list", columns: 1, items: order.map((id, i) => ({ mark: String(i + 1), text: sceneTitle(id), note: synopsis(id) })) });
    return out;
  }
}

/** Parties visibles par type de carte, pour les exports Word et Markdown (même choix que le PDF). */
export const typesForParts = <T extends CardData["type"]>(types: readonly T[], parts: readonly PartKey[]): T[] =>
  parts.flatMap((part) => types.filter((type) => PART_OF[type] === part));

/** Image de couverture du PDF : celle choisie, sinon celle de la couverture du projet, sauf « Aucune » (#52). */
export function coverOf(choice: string, visual: string | undefined): string | null {
  if (choice === COVER_NONE) return null;
  if (choice && isMediaName(choice)) return choice;
  return visual && isMediaName(visual) ? visual : null;
}

/** Images dont le document a besoin (couverture, portraits, vignettes des lieux). */
export function packImageNames(pack: BiblePack): string[] {
  const names = new Set<string>();
  if (pack.cover) names.add(pack.cover);
  for (const s of pack.sections)
    for (const b of s.blocks) {
      if (b.kind === "person" && b.image) names.add(b.image);
      if (b.kind === "thumbs") for (const it of b.items) names.add(it.image);
    }
  return [...names];
}
