// Manuscrit (vue Manuscrit d'un projet roman) : on écrit une scène à la fois, dans l'ordre du Plan.
// À gauche les scènes, regroupées par chapitre, et leur nombre de mots ; au centre le texte, mis en
// pages comme un livre (la numérotation continue d'une scène à l'autre) ; à droite les statistiques
// et objectifs, puis « Dans cette scène » : les personnages et lieux cités, et les notes de la carte.
// Le titre reste celui de la carte ; le texte vit dans manuscrit/<id>.md.
//
// Chapitrage à la manière de NEO : Entrée deux fois (sur une ligne vide) coupe la scène, la suite du texte
// part dans une nouvelle scène du même chapitre ; Entrée une troisième fois, au début de cette nouvelle
// scène encore vide, en fait l'ouverture d'un nouveau chapitre. Retour arrière dans la scène vide annule
// la coupure. Une scène peut aussi devenir une page du livre (page de titre, dédicace, prologue…, voir book.ts).

import { useReorderMotion } from "../motion";
import { canInsertIntoScene, setCaretInserter } from "../insertCard";
import { HolderFilterSelect, SceneReservation, SceneShareMark } from "./SceneReservation";
import { deviceId } from "../projectLock";
import { keptByHolder, sceneHolders, type HolderFilter } from "../reservations";
import { useNoScroll } from "./useNoScroll";
import { usePlotColor } from "./usePlotColor";
import { useInteractive } from "../interactive/useInteractive";
import { projectSections } from "../interactive/projectSections";
import { openPlay } from "../interactive/playState";
import { interactiveSlugs } from "../interactive/scenes";
import { dropContinueTo } from "../interactive/choices";
import { appendChoiceRow } from "./choicesNode";
import { requestTextImage } from "./sceneImage";
import { useTouchGestures } from "./useTouchGestures";
import { panelAfterSwipe } from "../touchGestures";
import { useStoryFindings } from "./useStoryFindings";
import { usePageSpell } from "./usePageSpell";
import { sceneStatus } from "../character";
import { SceneStatusPicker, StatusDot } from "./SceneStatusPicker";
import { SceneSetupsBox } from "./SceneSetups";
import { SceneLinks } from "./LinkedCards";
import { SideParts, type SidePart } from "./SideParts";
import { PovPicker } from "./PovPicker";
import { SceneIssue } from "./SceneIssue";
import { narratorCounts } from "../pov";
import { BookEditor, PAGE, type BookApi } from "./BookEditor";
import type { BookHandlers } from "./bookExtensions";
import { SynopsisField } from "./SynopsisField";
import { DirectionsSuggest, novelSceneText } from "./Atelier";
import { MoreMenu, sections as menuGroupsOf, useKeyHint } from "./MoreMenu";
import { usePhone } from "./usePhone";
import { useMediaQuery } from "./useMediaQuery";
import { useReadingPlace } from "./useReadingPlace";
import { ONE_PANEL_QUERY, SHORT_QUERY, shownPanels, togglePanels } from "../sidePanels";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettled } from "./useSettled";
import { setCaretSource } from "../resume";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { EdgeHandle } from "./EdgeHandle";
import { useRail } from "../safeArea";
import { closeRailMore, InRail, PanelButton, TitleInRail } from "./railSlots";
import { fmt, getT, useT } from "../i18n";
import { checkImages, checkManuscript, type Finding } from "../review/checks";
import { ReviewPanel, SideTabs, useOpenFindings, type SideTab } from "./ReviewPanel";
import { CommentsPanel } from "./CommentsPanel";
import type { Editor } from "@tiptap/react";
import { commentStyle } from "./commentMark";
import { commentIdsIn, openCount } from "../comments";
import { useAiReviewReveal, useOpenAiQuestions } from "./AiReview";
import type { SceneRef } from "../ai/review";
import { useCommand } from "../commands";
import { ReaderBar, useReaderItems } from "./ReaderBar";
import { StoryRibbon } from "./StoryRibbon";
import { RibbonBoard, useBoard } from "./Frise";
import { useTextPlayhead } from "./useTextPlayhead";
import { startReading } from "./useReader";
import { proseUtterances, type ReadNode } from "../reading";
import { sceneAt, sceneGroups } from "../bookDoc";
import { LanguageToolStatus, useLanguageTool } from "./LanguageToolBubble";
import { flushSync } from "react-dom";
import { chapterDropTarget, chapterNumbers, chapterOf, groupByChapter, type Chapter } from "../plan";
import { PAGE_KINDS, bookOrder, isPageKind, type PageKind } from "../book";
import { countWords, orphanTexts } from "../manuscript";
import { Chutier } from "./Chutier";
import { FocusBar, FocusButton, FocusCounter, useFocusChrome } from "./FocusBar";
import { FOCUS_COLUMN_EM } from "../focusText";
import type { Passage } from "../chutier";
import { plainText } from "../search";
import { manuscriptStats, pagesFor } from "../stats";
import { keptByThread, threadGaps, threadPresence } from "../threadFilter";
import type { ThreadFold } from "../screenplay/editor/threadFold";
import { ThreadBanner, gapText } from "./ThreadBanner";
import { StatsBox } from "./StatsBox";

const COUNTER_KEY = "mondowrite.manuscript.counter";
/** Texte lu par le filtre par fil quand seuls les fils comptent (objet stable : pas de recalcul à la frappe). */
const NO_TEXT: Record<string, string> = {};
type CounterScope = "scene" | "chapter" | "book";
function readCounter(): CounterScope {
  try {
    const raw = localStorage.getItem(COUNTER_KEY);
    if (raw === "scene" || raw === "chapter" || raw === "book") return raw;
  } catch {
    /* ignoré */
  }
  return "scene";
}

const PANELS_KEY = "mondowrite.manuscript.panels";
type Panels = { scenes: boolean; side: boolean; meta: boolean };
function readPanels(): Panels {
  try {
    const raw = JSON.parse(localStorage.getItem(PANELS_KEY) ?? "null");
    if (raw && typeof raw === "object") return { scenes: raw.scenes !== false, side: raw.side !== false, meta: raw.meta !== false };
  } catch {
    /* ignoré */
  }
  // Téléphone : la page d'abord ; le plan et les infos s'ouvrent avec leurs boutons.
  const phone = typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches;
  return { scenes: !phone, side: !phone, meta: true };
}

/** Pause dans la frappe avant de refaire « Vérifier » sur tout le livre. */
const REVIEW_PAUSE_MS = 700;

function sceneDropSide(row: HTMLElement, y: number) {
  const box = row.getBoundingClientRect();
  return y < box.top + box.height / 2 ? "before" : "after";
}

export function Manuscript() {
  const t = useT();
  const m = t.manuscript;
  // Volets escamotables (plan à gauche, infos à droite) : on garde le choix d'une fois sur l'autre.
  const onePanel = useMediaQuery(ONE_PANEL_QUERY);
  const [chosenPanels, setPanels] = useState(readPanels);
  const savedPanels = shownPanels(chosenPanels, onePanel);
  const toggleSaved = (key: keyof Panels) =>
    setPanels((p) => {
      const next = togglePanels(p, key, onePanel);
      try {
        localStorage.setItem(PANELS_KEY, JSON.stringify(next));
      } catch {
        /* stockage indisponible : le choix vaut pour la session */
      }
      return next;
    });
  const lang = useSettings((s) => s.lang);
  // Présentation › volets (barre des menus du Mac, 1.11.1).
  useCommand("toggle-scenes", () => togglePanel("scenes"));
  useCommand("toggle-side", () => togglePanel("side"));
  const nodes = useCosmos((s) => s.nodes);
  const plan = useCosmos((s) => s.plan);
  const manuscript = useCosmos((s) => s.manuscript);
  const updateCard = useCosmos((s) => s.updateCard);
  const addTitledCard = useCosmos((s) => s.addTitledCard);
  const splitScene = useCosmos((s) => s.splitScene);
  const startChapterAt = useCosmos((s) => s.startChapterAt);
  const deletePlanChapter = useCosmos((s) => s.deletePlanChapter);
  const movePlanChapter = useCosmos((s) => s.movePlanChapter);
  const chapterDrag = useRef<number | null>(null);
  const boundaryFocus = useRef<HTMLButtonElement | null>(null);
  const [chapterOver, setChapterOver] = useState<{ index: number; side: "before" | "after" } | null>(null);
  const setSceneChapter = useCosmos((s) => s.setSceneChapter);
  // La scène glissée reste dans une ref : le dépôt peut précéder le rendu suivant.
  const sceneDragRef = useRef<string | null>(null);
  const plotColor = usePlotColor();
  const [sceneDrag, setSceneDrag] = useState<string | null>(null);
  const [sceneOver, setSceneOver] = useState<{ id: string; side: "before" | "after" } | null>(null);
  const b = t.book;
  const focusMode = useCosmos((s) => s.focusMode);
  // Mode focus à la iA Writer : barre et pointeur cachés pendant la frappe, compteur à la pause.
  const rootRef = useRef<HTMLDivElement>(null);
  const chrome = useFocusChrome(focusMode, rootRef);
  useNoScroll(rootRef);
  useReadingPlace(rootRef, ".ms-main", ".ms-editor");
  const key = useKeyHint();
  const phone = usePhone();
  const rail = useRail();
  const short = useMediaQuery(SHORT_QUERY);
  const setFocusMode = useCosmos((s) => s.setFocusMode);
  // Au doigt (iPhone, iPad) : écarter deux doigts entre en mode focus, les pincer en sort ; glisser un doigt de côté
  // ouvre ou ferme les volets.
  useTouchGestures(rootRef, {
    onPinch: (kind) => setFocusMode(kind === "spread"),
    onSwipe: (dir) => {
      if (useCosmos.getState().focusMode) return;
      const move = panelAfterSwipe(dir, { left: panels.scenes, right: panels.side });
      if (move) togglePanel(move.side === "left" ? "scenes" : "side");
    },
  });
  const writing = useSettings((s) => s.writing);
  const target = useCosmos((s) => s.manuscriptTarget);
  const revealCard = useCosmos((s) => s.revealCard);
  const restoreScene = useCosmos((s) => s.restoreScene);

  const cards = useMemo(() => nodes.map((n) => n.data), [nodes]);
  // Tout le livre : pages de début, récit dans l'ordre du Plan, pages de fin.
  const order = useMemo(() => bookOrder(nodes, plan), [nodes, plan]);
  const sceneListRef = useRef<HTMLElement>(null);
  useReorderMotion(sceneListRef, order.join(" "));
  const trash = useCosmos((s) => s.trash);
  const orphans = useMemo(() => orphanTexts(manuscript, order, trash.map((c) => c.id)), [manuscript, order, trash]);
  // Point de vue (1.13.0) : « Ses scènes en point de vue » ne garde dans le volet que les scènes d'un narrateur
  // (les autres repliées en une ligne) et les flèches passent de l'une à l'autre. État d'affichage, rien d'écrit.
  const narrators = useMemo(() => {
    const counts = narratorCounts(cards);
    return cards
      .filter((c) => counts.has(c.id))
      .map((c) => ({ id: c.id, name: c.title.trim() || m.untitled, n: counts.get(c.id)! }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, lang));
  }, [cards, lang, m.untitled]);
  const [povFilter, setPovFilter] = useState<string | null>(null);
  const povOn = povFilter && narrators.some((x) => x.id === povFilter) ? povFilter : null;
  const told = useMemo(() => new Set(povOn ? cards.filter((c) => c.type === "scene" && !c.page && c.fiche?.pov === povOn).map((c) => c.id) : []), [cards, povOn]);
  // « Scènes réservées » d'un projet partagé (décembre 2026) : le volet seul, comme le point de vue.
  const [holderFilter, setHolderFilter] = useState<HolderFilter>("");
  const reservations = useCosmos((s) => (s.shared ? s.reservations : null));
  const heldKeep = useMemo(() => (reservations ? keptByHolder(order, sceneHolders(reservations), deviceId(), holderFilter) : null), [reservations, order, holderFilter]);
  /** Scènes d'un groupe du volet : celles du narrateur, et les autres repliées par suites. */
  const withFolds = (ids: string[]): (string | { fold: string[] })[] => {
    const first = threadFold?.kept ?? (povOn ? told : null);
    const keep = first && heldKeep ? new Set([...first].filter((id) => heldKeep.has(id))) : (first ?? heldKeep);
    if (!keep) return ids;
    const out: (string | { fold: string[] })[] = [];
    for (const id of ids) {
      const last = out[out.length - 1];
      if (keep.has(id) || (threadFold && !threadFold.known.has(id))) out.push(id);
      else if (last && typeof last !== "string") last.fold.push(id);
      else out.push({ fold: [id] });
    }
    return out;
  };

  const [chosen, setChosen] = useState<string | null>(null);
  const current = chosen && order.includes(chosen) ? chosen : (order[0] ?? null);
  const card = cards.find((c) => c.id === current);
  const currentRef = useRef<string | null>(null);
  currentRef.current = current;
  const [draft, setDraft] = useState("");
  const mainRef = useRef<HTMLDivElement>(null);
  // Scène tout juste née d'une coupure (deux fois Entrée) : une Entrée de plus en fait un chapitre.
  const [fresh, setFresh] = useState<{ id: string; from: string } | null>(null);
  const [said, setSaid] = useState("");
  // Coupure qu'on vient de faire (scène ou chapitre) : annoncée à l'écran, avec « Annuler ».
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  // Compteur de mots de la barre : scène, chapitre ou livre, au clic. Correcteur orthographique : à la demande.
  const [counter, setCounter] = useState(readCounter);
  // Correcteur : seulement si les Réglages le veulent aussi dans le manuscrit (suivi en direct).
  const spell = usePageSpell();
  const chutier = useCosmos((s) => s.chutier);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 10000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const handlers = useRef<BookHandlers | null>(null);
  const bookApi = useRef<BookApi | null>(null);
  /** « Insérer une image… » (#87) : au curseur du livre. */
  const interactive = useInteractive();
  // Ruban agrandi (#173) : réglage de l'appareil, jamais en mode focus ni sur téléphone ni dans un roman interactif.
  const boardOpen = useBoard((s) => s.open);
  const board = boardOpen && !focusMode && !phone && !interactive;
  // Ruban agrandi : les volets se ferment pour lui laisser la place ; rouverts à la main, ils passent par-dessus le
  // texte sur toute la hauteur (frise.css) sans le décaler, et les volets d'avant reviennent quand on le réduit.
  const [boardPanels, setBoardPanels] = useState({ scenes: false, side: false });
  useEffect(() => {
    if (board) setBoardPanels({ scenes: false, side: false });
  }, [board]);
  const panels: Panels = board ? { ...savedPanels, ...boardPanels } : savedPanels;
  // Sa tête de lecture suit le livre qu'on fait défiler : la scène passée sous la ligne de lecture, et sa part déjà lue.
  const manuscriptText = useCosmos((s) => s.manuscript);
  const playhead = useTextPlayhead(
    board,
    () => {
      const dom = bookApi.current?.editor()?.view.dom;
      const box = dom?.closest<HTMLElement>(".ms-main");
      if (!dom || !box) return null;
      const tops = [...dom.querySelectorAll<HTMLElement>("[data-scene-id]")].map((el) => ({ id: el.dataset.sceneId ?? "", top: el.getBoundingClientRect().top })).filter((x) => x.id);
      return { box, tops, end: dom.getBoundingClientRect().bottom };
    },
    manuscriptText,
  );
  const togglePanel = (key: keyof Panels) => {
    if (board && key !== "meta") setBoardPanels((b) => ({ ...b, [key]: !b[key] }));
    else toggleSaved(key);
  };
  const sections = useCosmos((s) => (interactive ? projectSections(s) : null));
  const insertImage = () => {
    const ed = bookApi.current?.editor();
    if (ed) requestTextImage(ed);
  };
  // LanguageTool (à la demande) : la scène en cours (celle de la barre), sinon celle du curseur.
  const getBookEditor = useCallback(() => bookApi.current?.editor(), []);
  const ltScope = useCallback((ed: Editor) => {
    const groups = sceneGroups(ed.state.doc);
    const scene = groups.find((x) => x.id === currentRef.current) ?? sceneAt(groups, ed.state.selection.from);
    return scene ? { from: scene.markerPos, to: scene.end } : null;
  }, []);
  const lt = useLanguageTool(getBookEditor, ltScope);

  // Onglet « Vérifier » : points à regarder dans le texte (rien n'est corrigé tout seul).
  const [sideTab, setSideTab] = useState<SideTab>("scene");
  // « Vérifier » relit tout le livre (mots les plus employés, répétitions) : rien n'est calculé tant que l'onglet
  // n'est pas ouvert, et ouvert, on attend une pause dans la frappe plutôt que de le refaire à chaque lettre
  // (l'écriture était saccadée dans un long manuscrit).
  const reviewOpen = sideTab === "review";
  const storyFindings = useStoryFindings(reviewOpen);
  const settledManuscript = useSettled(manuscript, REVIEW_PAUSE_MS, reviewOpen);
  const findings = useMemo(
    () => [
      ...(reviewOpen ? checkManuscript(settledManuscript, order, cards, lang) : []),
      // Un roman interactif a déjà ce contrôle dans `storyFindings`.
      ...(reviewOpen && !interactive ? checkImages(settledManuscript, order, (id) => cards.find((c) => c.id === id)?.title.trim() || m.untitled) : []),
      ...storyFindings,
    ],
    [reviewOpen, settledManuscript, order, cards, lang, storyFindings, interactive, m.untitled],
  );
  const findingsCount = useOpenFindings(findings) + useOpenAiQuestions();
  // Le compteur n'a de sens que relevé : onglet fermé, le bouton n'en montre pas.
  const openFindings = reviewOpen ? findingsCount : 0;
  const openReview = () => {
    setSideTab("review");
    if (!panels.side) togglePanel("side");
  };
  useCommand("review", openReview);
  const mergeNextRef = useRef<() => void>(() => {});
  useCommand("merge-next", () => mergeNextRef.current());
  useCommand("insert-image", () => insertImage());
  // « Insérer une idée ici… » (#240) : la fenêtre liste les Idées écrites, le texte de la carte entre au curseur.
  const openInsertCard = () => {
    const scene = bookApi.current?.caret()?.id ?? currentRef.current;
    if (scene && useCosmos.getState().canInsertInto(scene)) useCosmos.getState().openInsertAtCaret(scene);
  };
  useCommand("insert-card", () => openInsertCard());
  useEffect(() => {
    setCaretInserter((cardId) => {
      const st = useCosmos.getState();
      const card = st.nodes.find((n) => n.id === cardId)?.data;
      const scene = bookApi.current?.caret()?.id;
      if (!card || !scene || !canInsertIntoScene(card.type) || !st.canInsertInto(scene)) return false;
      const before = st.manuscript[scene] ?? "";
      if (bookApi.current?.insertHtml(card.html ?? "") !== scene) return false;
      return st.absorbCard(cardId, scene, before);
    });
    return () => setCaretInserter(null);
  }, []);

  // Commentaires ancrés (1.13.0) : l'onglet du volet, le surlignage des passages ouverts, le passage choisi.
  const comments = useCosmos((s) => s.comments);
  const commentFocus = useCosmos((s) => s.commentFocus);
  const openComments = () => {
    setSideTab("comments");
    if (!panels.side) togglePanel("side");
  };
  const openIds = useMemo(() => Object.values(comments).flatMap((list) => list.filter((c) => !c.resolved).map((c) => c.id)), [comments]);
  const currentHtml = useCosmos((s) => (current ? s.manuscript[current] : undefined));
  const commentAnchors = useMemo(() => commentIdsIn(currentHtml), [currentHtml]);
  const highlight = useMemo(() => commentStyle(openIds, commentFocus?.id ?? null), [openIds, commentFocus]);
  const goToComment = (id: string) => {
    if (!bookApi.current?.selectComment(id)) return;
    const owner = Object.entries(useCosmos.getState().comments).find(([, list]) => list.some((c) => c.id === id))?.[0];
    if (owner) useCosmos.getState().setCommentFocus({ cardId: owner, id });
  };
  // Choisi depuis « À faire » : la scène s'ouvre (openInManuscript), puis le volet et le passage.
  useEffect(() => {
    if (!commentFocus?.reveal) return;
    const { cardId, id } = commentFocus;
    openComments();
    useCosmos.getState().setCommentFocus({ cardId, id });
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => bookApi.current?.selectComment(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentFocus]);
  // Un clic ou un toucher dans un passage commenté ouvre son commentaire dans le volet. Écouté sur le document :
  // l'éditeur du livre naît après le premier rendu, et renaît quand la structure du livre change.
  const openCommentsRef = useRef(openComments);
  openCommentsRef.current = openComments;
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest("[data-comment]")) return;
      // L'éditeur se lit sur la page elle-même (TipTap le pose sur son élément) : jamais un éditeur périmé.
      const ed = (e.target.closest(".ms-page .ProseMirror") as (HTMLElement & { editor?: Editor }) | null)?.editor;
      if (!ed || ed.isDestroyed) return;
      // La position se lit sous le pointeur : la sélection de l'éditeur, elle, suit le clic un peu plus tard.
      const at = ed.view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (!at) return;
      const $pos = ed.state.doc.resolve(at.pos);
      const ids = [...$pos.marks(), ...($pos.nodeAfter?.marks ?? [])].filter((m) => m.type.name === "comment").map((m) => String(m.attrs.id));
      const s = useCosmos.getState();
      for (const id of ids) {
        const owner = Object.entries(s.comments).find(([, list]) => list.some((c) => c.id === id && !c.resolved));
        if (!owner) continue;
        s.setCommentFocus({ cardId: owner[0], id });
        openCommentsRef.current();
        return;
      }
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  // Une relecture par l'IA vient de partir : ses questions arrivent dans l'onglet « Vérifier ».
  useAiReviewReveal(openReview);
  const goToScene = (id: string, needle?: string) => {
    setChosen(id);
    // Au redessin suivant : la scène est dans l'éditeur, on y sélectionne le passage.
    window.requestAnimationFrame(() => {
      if (!needle || !bookApi.current?.selectText(id, needle)) bookApi.current?.scrollToScene(id);
    });
  };
  const goToFinding = (f: Finding) => {
    if (f.sceneId) goToScene(f.sceneId, f.needle);
  };
  // Question de l'IA : la scène (sa carte existe encore), et le passage cité s'il y en a un.
  const goToAiScene = (ref: SceneRef, quote?: string) => {
    if (!ref.cardId || !cards.some((c) => c.id === ref.cardId)) return false;
    goToScene(ref.cardId, quote);
    return true;
  };
  // Pages occupées par la scène en cours, mesurées par l'éditeur (null : feuille continue).
  const [place, setPlace] = useState<{ first: number; last: number } | null>(null);

  // Arrivée depuis « À faire » : la bonne scène.
  useEffect(() => {
    // Cible déjà prise (l'effet rejoué par le mode strict de React) : ne pas défiler loin du passage choisi (#85).
    if (!target || useCosmos.getState().manuscriptTarget !== target) return;
    const { manuscriptNeedle: needle, manuscriptCaret: caret, manuscriptNth: nth } = useCosmos.getState();
    useCosmos.getState().clearManuscriptTarget();
    setChosen(target);
    // « Reprendre là où j'en étais » (#27) : le curseur à sa place (au redessin si le livre n'est pas encore là).
    if (caret) {
      window.requestAnimationFrame(() => bookApi.current?.focusScene(target, Math.max(caret.offset, 2)));
      return;
    }
    // Le livre est déjà dessiné : on y défile jusqu'à la scène demandée, et au passage cherché s'il y en a un
    // (recherche : sa `nth` occurrence dans la scène, #85).
    window.requestAnimationFrame(() => {
      const api = bookApi.current;
      if (needle && nth !== null && api?.selectMatch(target, needle, nth)) return;
      if (!needle || !api?.selectText(target, needle)) api?.scrollToScene(target);
    });
  }, [target]);

  // Où est le curseur (#27) : lu au moment où l'on relève la position (changement de vue, enregistrement, retour
  // aux projets). La scène choisie dans le volet l'emporte, sauf quand on écrit dans le livre ; le curseur ne compte
  // que s'il est dans cette scène.
  useEffect(() => {
    setCaretSource(() => {
      const caret = bookApi.current?.caret();
      // Curseur dans le livre (on écrit) : sa scène l'emporte sur celle du volet, que le défilement peut avoir
      // fait passer à la précédente (#144, le curseur au milieu de l'écran, le haut de l'écran sur la scène d'avant).
      const writing = !!caret && !!document.activeElement?.closest(".ProseMirror") && useCosmos.getState().nodes.some((n) => n.id === caret.id && n.data.type === "scene");
      const id = writing ? caret.id : currentRef.current;
      if (!id) return null;
      const label = useCosmos.getState().nodes.find((n) => n.id === id)?.data.title.trim() || undefined;
      return { scene: id, offset: caret && caret.id === id ? caret.offset : undefined, label };
    });
    return () => setCaretSource(null);
  }, []);

  // Rechercher et remplacer (Cmd/Ctrl + Maj + H) : la scène en cours est proposée.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        useCosmos.getState().openReplace({ sceneId: currentRef.current });
      }
      // Garder une version de la scène (Cmd/Ctrl + Alt + S ; Alt change la lettre sur Mac, d'où e.code).
      if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === "KeyS" && currentRef.current) {
        e.preventDefault();
        useCosmos.getState().openVersions(currentRef.current, true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);


  // Mode focus : Cmd/Ctrl+Maj+F le bascule, Échap le quitte ; quitter la vue le termine.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setFocusMode(!useCosmos.getState().focusMode);
      } else if (e.key === "Escape" && useCosmos.getState().focusMode && !useCosmos.getState().dialog) {
        setFocusMode(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      setFocusMode(false);
    };
  }, [setFocusMode]);
  const stats = useMemo(() => manuscriptStats(manuscript, order), [manuscript, order]);
  // Lire le récit fil par fil (#117) : seulement les scènes d'une carte, l'écart entre elles en pages du livre.
  const threadFilter = useCosmos((s) => s.threadFilter);
  const edges = useCosmos((s) => s.edges);
  const threadCard = threadFilter ? cards.find((c) => c.id === threadFilter.id) : undefined;
  // Le texte ne compte que pour « aussi celles qui la citent » : sans cela, rien à relire à chaque frappe.
  const citedText = threadFilter?.cited ? manuscript : NO_TEXT;
  const threadKeptIds = useMemo(
    () => (threadFilter && threadCard ? keptByThread(threadPresence(threadFilter.id, cards, edges, citedText, order), order, threadFilter.cited) : null),
    [threadFilter, threadCard, cards, edges, order, citedText],
  );
  // Scènes du livre quand le filtre a été posé : une scène née depuis (coupure) reste montrée.
  const [threadKnown, setThreadKnown] = useState<{ for: unknown; ids: Set<string> } | null>(null);
  if (threadFilter && threadKnown?.for !== threadFilter) setThreadKnown({ for: threadFilter, ids: new Set(order) });
  else if (!threadFilter && threadKnown) setThreadKnown(null);
  const threadFold = useMemo<ThreadFold | null>(() => {
    if (!threadKeptIds || !threadKnown) return null;
    const kept = new Set(threadKeptIds);
    const gaps = threadGaps(order, kept, (id) => stats.perScene.get(id) ?? 0);
    return { kept, known: threadKnown.ids, gap: (id) => { const g = gaps.get(id); return g ? gapText(g.scenes, pagesFor(g.size), getT()) : null; } };
  }, [threadKeptIds, threadKnown, order, stats]);
  const numbers = useMemo(() => chapterNumbers(plan, order), [plan, order]);
  const chapterName = (chapter: Chapter) => {
    const n = numbers.get(chapter.id) ?? 0;
    return chapter.title.trim() ? fmt(t.chapters.numberedTitle, { n, title: chapter.title.trim() }) : fmt(t.chapters.numbered, { n });
  };

  // Lecture à voix haute : à partir du curseur s'il est dans la scène en cours, sinon du début de cette scène,
  // et jusqu'à la fin du livre.
  const startListening = () => {
    const ed = bookApi.current?.editor();
    if (!ed) return;
    const nodes: ReadNode[] = [];
    ed.state.doc.forEach((node) => nodes.push({ type: node.type.name, text: node.textContent }));
    const groups = sceneGroups(ed.state.doc);
    const scene = groups.find((g) => g.id === current);
    const here = sceneAt(groups, ed.state.selection.from);
    const from = here && here.id === current ? ed.state.selection.$from.index(0) : (scene?.first ?? 0);
    startReading(ed, proseUtterances(nodes, from));
  };
  // « Écouter » et « Voix de la lecture… » du menu ⋯ (#54), avant tout retour anticipé (c'est un hook).
  const readerItems = useReaderItems(startListening);

  const num = (n: number) => new Intl.NumberFormat(lang).format(n);
  const words = (n: number) => fmt(new Intl.PluralRules(lang).select(n) === "one" ? m.wordsOne : m.wordsMany, { n: num(n) });
  // Une scène choisie dans le volet de gauche : on défile jusqu'à elle dans le livre.
  const go = (id: string) => {
    setChosen(id);
    bookApi.current?.scrollToScene(id);
  };
  // Filtre par fil posé : on va à la première scène du fil si la scène en cours n'en est pas.
  const firstKept = threadKeptIds?.[0] ?? null;
  useEffect(() => {
    if (!threadFilter || !firstKept || (current && threadKeptIds?.includes(current))) return;
    requestAnimationFrame(() => go(firstKept));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadFilter, firstKept]);

  if (!current || !card) {
    return (
      <div className="empty-view ms-empty">
        <h1>{m.empty}</h1>
        <p>{m.emptyBody}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) setChosen(addTitledCard("scene", draft.trim()));
            setDraft("");
          }}
        >
          <input value={draft} placeholder={m.newScene} aria-label={m.newScene} onChange={(e) => setDraft(e.target.value)} />
          <button type="submit" disabled={!draft.trim()}>
            {m.add}
          </button>
        </form>
        <Orphans ids={orphans} manuscript={manuscript} onRestore={restoreScene} />
      </div>
    );
  }

  const pageKind: PageKind | null = isPageKind(card.page) ? card.page : null;
  /** Remet un passage du chutier dans le texte, à sa place d'origine si on la retrouve. */
  const putBack = (p: Passage) => {
    const where = bookApi.current?.putBack(p, currentRef.current);
    if (!where) return;
    useCosmos.getState().removePassage(p.id);
    const text = where === "exact" ? b.chutier.back : where === "near" ? b.chutier.backNear : b.chutier.backElsewhere;
    setSaid(text);
    setNotice(where === "exact" ? null : { text });
  };
  // « Fusionner avec la scène suivante » (#23, menu ⋯ et Édition du Mac) : le message « Annuler » est celui du store.
  const mergeNext = () => {
    if (!current || isPageKind(card?.page) || interactive) return;
    if (useCosmos.getState().mergeWithNext(current)) {
      setChosen(current);
      bookApi.current?.focusScene(current, -1);
      setSaid(b.joined);
    }
  };
  mergeNextRef.current = mergeNext;
  // Retire le « Continuer » vers une scène rejointe, et range les choix restants en fin de scène.
  const unContinue = (id: string, slug: string) => {
    const html = useCosmos.getState().manuscript[id];
    const fixed = dropContinueTo(html, slug);
    if (fixed !== (html ?? "")) useCosmos.getState().setManuscriptText(id, fixed);
  };
  handlers.current = {
    onSceneBreak: (id, rest) => {
      const next = splitScene(id, rest);
      if (!next) return false;
      // Roman interactif : la scène coupée mène à la nouvelle par « Continuer » (sinon elle deviendrait une impasse).
      // Ses choix sont partis avec la suite du texte : ils finissent maintenant la nouvelle scène.
      const slug = interactive ? (interactiveSlugs(useCosmos.getState().nodes, useCosmos.getState().plan).get(next) ?? "") : "";
      if (slug)
        setTimeout(() => {
          const editor = bookApi.current?.editor();
          if (editor) appendChoiceRow(editor, id, `* [] -> ${slug}`);
        }, 0);
      setFresh({ id: next, from: id });
      setChosen(next);
      bookApi.current?.focusScene(next);
      setSaid(b.newScene);
      setNotice({
        text: b.newScene,
        undo: () => {
          useCosmos.getState().joinScenes(next, id);
          if (slug) unContinue(id, slug);
          setFresh(null);
          setChosen(id);
          bookApi.current?.focusScene(id, -1);
          setSaid(b.breakUndone);
        },
      });
      return true;
    },
    onChapterBreak: (id) => {
      if (fresh?.id !== id || interactive) return false;
      const chapter = startChapterAt(id);
      setFresh(null);
      setSaid(b.newChapter);
      if (chapter)
        setNotice({
          text: b.newChapter,
          undo: () => {
            deletePlanChapter(chapter);
            setSaid(b.breakUndone);
          },
        });
      return true;
    },
    onChutier: () => {
      const out = bookApi.current?.sendToChutier();
      if (!out) return;
      if ("error" in out) {
        const text = out.error === "scene" ? b.chutier.oneScene : b.chutier.nothing;
        setSaid(text);
        setNotice({ text });
        return;
      }
      useCosmos.getState().addPassage(out.passage);
      setSaid(b.chutier.sent);
      setNotice({ text: b.chutier.sent, undo: () => putBack(out.passage) });
    },
    onComment: () => {
      const out = bookApi.current?.commentSelection();
      if (!out) return;
      if ("error" in out) {
        const text = out.error === "scene" ? t.comments.oneScene : t.comments.emptySelection;
        setSaid(text);
        setNotice({ text });
        return;
      }
      useCosmos.getState().addComment(out.scene, out.id, out.quote);
      openComments();
    },
    onJoin: (from, into, offset) => {
      const a = cards.find((c) => c.id === from);
      const z = cards.find((c) => c.id === into);
      if (!a || !z || isPageKind(a.page) || isPageKind(z.page)) return false;
      // Une scène qui ouvre un chapitre ne se fond pas dans la précédente (sauf vide : c'est l'annulation d'une coupure).
      const opens = chapterOf(plan, from)?.id !== chapterOf(plan, into)?.id;
      const hasText = plainText(useCosmos.getState().manuscript[from] ?? "") !== "";
      if (opens && hasText) return false;
      // Roman interactif : on ne rejoint qu'une scène vide (l'annulation d'une coupure), et son « Continuer » part avec.
      if (interactive && hasText) return false;
      const fromSlug = interactive ? (interactiveSlugs(useCosmos.getState().nodes, useCosmos.getState().plan).get(from) ?? "") : "";
      const undo = useCosmos.getState().joinScenes(from, into);
      if (!undo) return false;
      if (fromSlug) unContinue(into, fromSlug);
      // L'étape d'historique de la fusion : « Annuler » ne défait qu'elle, jamais un geste fait depuis.
      undo.step = useCosmos.getState().past.at(-1) ?? null;
      setFresh(null);
      setChosen(into);
      bookApi.current?.focusScene(into, offset, true);
      setSaid(b.joined);
      // Annuler : la fiche revient de la corbeille et chaque scène retrouve son texte et ses commentaires d'avant.
      setNotice({
        text: b.joined,
        undo: () => {
          if (!useCosmos.getState().nodes.some((n) => n.id === from) && !useCosmos.getState().trash.some((c) => c.id === from)) return setNotice(null);
          useCosmos.getState().undoMerge(undo);
          setChosen(from);
          bookApi.current?.focusScene(from, 0);
          setSaid(b.joinUndone);
        },
      });
      return true;
    },
  };
  const story = order.filter((id) => !isPageKind(cards.find((c) => c.id === id)?.page));
  const storyGroups = groupByChapter(plan, story);
  const chapterIndices = new Map(storyGroups.map(({ ids }, index) => [ids[0], index]));
  const moveChapterGroup = (from: number, to: number) => {
    const chapter = storyGroups[from]?.chapter;
    const before = chapterDropTarget(storyGroups, from, to);
    if (chapter && before !== undefined) movePlanChapter(chapter.id, before);
  };
  const stepChapter = (button: HTMLButtonElement, index: number, delta: number) => {
    if (!storyGroups[index + delta]) return;
    const sidebar = button.closest<HTMLElement>(".ms-scenes");
    if (!sidebar) return;
    const top = button.getBoundingClientRect().top;
    const chapterId = storyGroups[index].chapter!.id;
    flushSync(() => moveChapterGroup(index, index + delta));
    // Une scène déplacée peut réunir deux fragments d'un même chapitre et recréer son en-tête.
    const moved = button.isConnected ? button : sidebar.querySelector<HTMLButtonElement>(
      `[data-chapter-id="${CSS.escape(chapterId)}"] [data-direction="${button.dataset.direction}"]`,
    );
    if (!moved) return;
    const active = moved.disabled ? moved.parentElement?.querySelector<HTMLButtonElement>("button:enabled") : moved;
    active?.focus({ preventScroll: true });
    boundaryFocus.current = active && active !== moved ? active : null;
    // Garder la commande sous le pointeur, même si le chapitre dépassé remplit plusieurs écrans.
    const anchor = () => { sidebar.scrollTop += moved.getBoundingClientRect().top - top; };
    anchor();
    const scroll = sidebar.scrollTop;
    // Sur tablette, la barre d’enregistrement peut changer de hauteur au rendu suivant.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (moved.isConnected && sidebar.scrollTop === scroll && document.activeElement === active) anchor();
    }));
  };
  // Roman interactif (lot 12) : le numéro de la section dans le livre-jeu, celui des cartes et des choix.
  const storyNumber = (id: string) => sections?.numbers[id] ?? story.indexOf(id) + 1;
  const pageLabel = (id: string) => {
    const kind = cards.find((c) => c.id === id)?.page;
    return isPageKind(kind) ? b.kinds[kind] : null;
  };
  // Page de titre encore vide : elle reçoit le titre du projet et le nom de l'auteur (profil de l'appareil).
  const fillTitlePage = (id: string) => {
    if (plainText(useCosmos.getState().manuscript[id] ?? "")) return;
    const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const { title: projectTitle } = useCosmos.getState();
    const author = useSettings.getState().author.trim();
    useCosmos.getState().setManuscriptText(id, `<h2>${esc(projectTitle.trim() || t.home.untitled)}</h2>${author ? `<p>${esc(author)}</p>` : ""}`);
  };
  const setPageKind = (value: string) => {
    if (isPageKind(value)) {
      setSceneChapter(current, null);
      if (value === "titre") fillTitlePage(current);
      updateCard(current, { page: value, ...(card.title.trim() ? {} : { title: b.kinds[value] }) });
    } else {
      updateCard(current, { page: undefined });
    }
  };
  const addPage = (value: string) => {
    if (!isPageKind(value)) return;
    const id = addTitledCard("scene", b.kinds[value]);
    updateCard(id, { page: value });
    if (value === "titre") fillTitlePage(id);
    go(id);
  };

  const at = order.indexOf(current);
  // Flèches : la scène d'avant et d'après, parmi celles du narrateur si le filtre est posé.
  const inView = (id: string) => (threadFold ? threadFold.kept.has(id) || !threadFold.known.has(id) : !povOn || told.has(id));
  const prevId = order.slice(0, Math.max(at, 0)).reverse().find(inView) ?? null;
  const nextId = order.slice(at + 1).find(inView) ?? null;
  const title = card.title.trim() || m.untitled;
  const chapter = chapterOf(plan, current);
  // La scène ouvre son chapitre : le titre du chapitre s'affiche au-dessus, comme dans un livre.
  const opensChapter = !pageKind && !!chapter && (at === 0 || chapterOf(plan, order[at - 1])?.id !== chapter.id);
  const sceneWords = countWords(manuscript[current]);
  // Ce que compte le compteur : la scène, son chapitre (si elle en a un) ou tout le livre.
  const scopes: CounterScope[] = chapter ? ["scene", "chapter", "book"] : ["scene", "book"];
  const countScope: CounterScope = scopes.includes(counter) ? counter : "scene";
  const nextScope = scopes[(scopes.indexOf(countScope) + 1) % scopes.length];
  const counted =
    countScope === "book"
      ? stats.words
      : countScope === "chapter" && chapter
        ? order.reduce((sum, id) => sum + (chapterOf(plan, id)?.id === chapter.id ? (stats.perScene.get(id) ?? 0) : 0), 0)
        : sceneWords;

  // Menu ⋯ de la scène : dans sa barre, ou dans le « ⋯ » de la barre latérale (iPhone pliant).
  const sceneMenu = () =>
    menuGroupsOf(
      [undefined, [{ label: t.focus.enter, hint: key("Mod", "Shift", "F"), onSelect: () => setFocusMode(true) }, ...readerItems]],
      [
        t.app.menuSections.scene,
        [
          // Pas de chapitre ni de fusion dans un roman interactif : l'ordre du livre n'y est pas celui de la lecture.
          !interactive && !pageKind && !opensChapter && { label: b.startChapter, onSelect: () => startChapterAt(current) },
          // Fusionner (#23) : la scène suivante du même chapitre rejoint celle-ci ; sa carte part à la corbeille.
          !interactive && !pageKind && !!useCosmos.getState().nextMergeable(current) && { label: t.merge.menu, onSelect: () => mergeNext() },
          { label: t.textImage.insert, onSelect: () => insertImage() },
          // Une Idée au curseur (#240).
          useCosmos.getState().canInsertInto(current) && { label: t.insertCard.here, onSelect: () => openInsertCard() },
          { label: t.versions.keepMenu, hint: key("Mod", "Alt", "S"), onSelect: () => useCosmos.getState().openVersions(current, true) },
          { label: t.versions.listMenu, onSelect: () => useCosmos.getState().openVersions(current) },
        ],
      ],
      [
        t.app.menuSections.story,
        [
          // Roman interactif (lot 2) : un choix en fin de la scène du curseur.
          interactive && !pageKind && { label: t.interactive.play.openHere, onSelect: () => openPlay(current) },
          interactive && !pageKind && { label: t.interactive.choices.add, onSelect: () => bookApi.current?.editor()?.chain().focus().addChoice().run() },
        ],
      ],
      [
        t.app.menuSections.find,
        [
          { label: t.replace.button, title: t.replace.buttonHint, hint: key("Mod", "Shift", "H"), onSelect: () => useCosmos.getState().openReplace({ sceneId: current }) },
          { label: t.goto.button, title: t.goto.buttonHint, hint: key("Mod", "G"), onSelect: () => useCosmos.getState().setDialog("goto") },
          { label: openFindings > 0 ? fmt(t.review.buttonCount, { n: openFindings }) : t.review.button, title: t.review.buttonHint, onSelect: openReview },
          lt.available && !pageKind && { label: t.languageTool.menu, onSelect: () => void lt.run() },
          lt.bulk && { label: t.languageTool.menuBook, onSelect: () => void lt.run("all") },
          lt.available && lt.hasIssues && { label: t.languageTool.clear, onSelect: lt.clear },
        ],
      ],
      [
        t.app.menuSections.view,
        [
          // Structure (titres des chapitres, séparateurs de scènes, repères d'un roman interactif) : cachée pour lire d'une traite.
          { label: writing.showStructure ? t.screenplay.structureHide : t.screenplay.structureShow, onSelect: () => { const st = useSettings.getState(); st.setWriting({ ...st.writing, showStructure: !st.writing.showStructure }); } },
          { label: t.synopsisView.menu, onSelect: () => useCosmos.getState().setDialog("synopsis") },
          { label: useSettings.getState().plotColors ? t.plan.plotColorsOff : t.plan.plotColorsOn, onSelect: () => useSettings.getState().setPlotColors(!useSettings.getState().plotColors) },
          !phone && !interactive && { label: boardOpen ? t.frise.shrink : t.frise.expand, onSelect: () => useBoard.getState().setOpen(!boardOpen) },
          !phone && { label: t.projectStats.button, title: t.projectStats.buttonHint, onSelect: () => useCosmos.getState().setDialog("stats") },
        ],
      ],
      [
        undefined,
        [
          {
            // La carte part à la corbeille ; son texte reste dans manuscrit/ et revient avec elle.
            label: t.trash.remove,
            title: fmt(t.trash.removeAria, { title }),
            danger: true,
            onSelect: () => {
              const next = order[at + 1] ?? order[at - 1] ?? null;
              useCosmos.getState().deleteCard(current);
              if (next) go(next);
            },
          },
        ],
      ],
    );

  return (
    <div className={`manuscript${panels.scenes ? "" : " hide-scenes"}${panels.side ? "" : " hide-side"}${panels.meta || rail ? "" : " hide-meta"}${focusMode ? " is-focus" : ""}${board ? " has-board" : ""}${writing.showStructure ? "" : " hide-structure"}${focusMode && writing.typewriter ? " is-typewriter" : ""}${!focusMode && writing.typewriterAlways ? " is-typewriter-always" : ""}${chrome.quiet ? " is-quiet" : ""}${chrome.typing ? " is-typing" : ""}${chrome.pointerOff ? " is-pointer-off" : ""}`}
      ref={rootRef}
      style={focusMode ? { ["--focus-col" as string]: FOCUS_COLUMN_EM[writing.column] } : undefined}
    >
      {focusMode && <FocusBar />}
      {focusMode && <FocusCounter text={words(sceneWords)} words={stats.words} num={num} />}
      <LanguageToolStatus status={lt.status} />
      <nav ref={sceneListRef} className="sp-scenes ms-scenes" data-native-reorder aria-label={m.scenesAria}>
        <h2 className="sp-box-title">{m.scenesTitle}</h2>
        <p className="ms-total">{words(stats.words)}</p>
        <p className="ms-drag-hint">{m.sceneHint}</p>
        {narrators.length > 0 && (
          <label className="ms-pov-filter">
            <span>{m.povFilter}</span>
            <select value={povOn ?? ""} onChange={(e) => setPovFilter(e.target.value || null)}>
              <option value="">{m.povAll}</option>
              {narrators.map((x) => (
                <option key={x.id} value={x.id}>
                  {fmt(m.povOption, { name: x.name, n: x.n })}
                </option>
              ))}
            </select>
          </label>
        )}
        <HolderFilterSelect value={holderFilter} onChange={setHolderFilter} />
        {groupByChapter(plan, order).map((group) => {
          const chapter = group.chapter;
          // Les pages liminaires et finales ne sont pas des destinations. Un groupe mixte se repère par sa première scène du récit.
          const head = group.ids.find((id) => chapterIndices.has(id));
          const index = head === undefined ? undefined : chapterIndices.get(head);
          const movable = index !== undefined && storyGroups.length > 1;
          const title = chapter ? chapterName(chapter) : "";
          return <div
            key={`${chapter?.id ?? "none"}-${group.ids[0]}`}
            className={chapter ? "ms-chapter" : undefined}
            data-chapter-id={chapter?.id}
            data-drop-target={chapterOver?.index === index ? chapterOver?.side : undefined}
            onDragOver={(event) => {
              if (chapterDrag.current === null || index === undefined || index === chapterDrag.current) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const side = index > chapterDrag.current ? "after" : "before";
              setChapterOver((previous) => previous?.index === index && previous.side === side ? previous : { index, side });
            }}
            onDragLeave={(event) => {
              if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
              setChapterOver((previous) => previous?.index === index ? null : previous);
            }}
            onDrop={(event) => {
              const from = chapterDrag.current;
              if (from === null || index === undefined) return;
              event.preventDefault();
              setChapterOver(null);
              chapterDrag.current = null;
              moveChapterGroup(from, index);
            }}
          >
            {chapter && (
              <h3 className="ms-chapter-title">
                <span
                  draggable={movable}
                  onDragStart={(event) => {
                    if (index === undefined) return;
                    chapterDrag.current = index;
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", title);
                  }}
                  onDragEnd={() => {
                    chapterDrag.current = null;
                    setChapterOver(null);
                  }}
                >{title}</span>
                <span className="ms-words">{num(group.ids.reduce((sum, id) => sum + (stats.perScene.get(id) ?? 0), 0))}</span>
                {movable && (
                  <span className="ms-chapter-order">
                    {(["up", "down"] as const).map((direction) => {
                      const delta = direction === "up" ? -1 : 1;
                      const disabled = !storyGroups[index + delta];
                      const label = fmt(direction === "up" ? b.chapterUp : b.chapterDown, { title });
                      return (
                        <button
                          key={direction}
                          type="button"
                          className="ms-chapter-move"
                          data-direction={direction}
                          aria-label={label}
                          title={label}
                          disabled={disabled}
                          aria-disabled={disabled}
                          aria-keyshortcuts="ArrowUp ArrowDown"
                          onClick={(event) => stepChapter(event.currentTarget, index, delta)}
                          onKeyDown={(event) => {
                            // Entrée maintenue à une extrémité ne doit pas inverser le sens du déplacement.
                            if (event.key === "Enter" && event.repeat && boundaryFocus.current === event.currentTarget) {
                              event.preventDefault();
                              return;
                            }
                            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                            event.preventDefault();
                            stepChapter(event.currentTarget, index, event.key === "ArrowUp" ? -1 : 1);
                          }}
                        >
                          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d={direction === "up" ? "m6 15 6-6 6 6" : "m6 9 6 6 6-6"} />
                          </svg>
                        </button>
                      );
                    })}
                  </span>
                )}
              </h3>
            )}
            <ol className="sp-scene-list">
              {withFolds(group.ids).map((entry) => {
                if (typeof entry !== "string") {
                  // Scènes d'autres narrateurs : une ligne, jamais cachées sans trace ; la toucher montre tout et y mène.
                  const label = fmt(entry.fold.length === 1 ? m.povFoldOne : m.povFoldMany, { n: num(entry.fold.length) });
                  return (
                    <li key={`fold-${entry.fold[0]}`} className="ms-fold">
                      <button
                        type="button"
                        className="link-button"
                        title={m.povFoldHint}
                        onClick={() => {
                          setPovFilter(null);
                          setHolderFilter("");
                          useCosmos.getState().setThreadFilter(null);
                          go(entry.fold[0]);
                        }}
                      >
                        {label}
                      </button>
                    </li>
                  );
                }
                const id = entry;
                const c = cards.find((x) => x.id === id);
                const count = stats.perScene.get(id) ?? 0;
                const movable = story.includes(id);
                const name = c?.title.trim() || m.untitled;
                const step = (way: "up" | "down") => {
                  if (!useCosmos.getState().stepBookScene(id, way)) return false;
                  setSaid(fmt(m.sceneMoved, { title: name }));
                  return true;
                };
                const drop = sceneOver?.id === id && sceneDrag !== id ? ` is-drop-${sceneOver.side}` : "";
                return (
                  <li
                    key={id}
                    data-flip={id}
                    className={`${sceneDrag === id ? "is-dragged" : ""}${drop}${plotColor(id).className}`}
                    style={plotColor(id).style}
                    title={plotColor(id).label}
                    draggable={movable}
                    onDragStart={(e) => {
                      if (!movable) return;
                      e.stopPropagation();
                      sceneDragRef.current = id;
                      setSceneDrag(id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", name);
                    }}
                    onDragEnd={() => {
                      sceneDragRef.current = null;
                      setSceneDrag(null);
                      setSceneOver(null);
                    }}
                    onDragOver={(e) => {
                      const from = sceneDragRef.current;
                      if (!from || !movable || from === id) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "move";
                      // Moitié haute : avant cette scène ; moitié basse : après (même chapitre qu'elle).
                      const side = sceneDropSide(e.currentTarget, e.clientY);
                      setSceneOver((o) => (o?.id === id && o.side === side ? o : { id, side }));
                    }}
                    onDragLeave={() => setSceneOver((o) => (o?.id === id ? null : o))}
                    onDrop={(e) => {
                      const from = sceneDragRef.current;
                      const side = sceneDropSide(e.currentTarget, e.clientY);
                      sceneDragRef.current = null;
                      setSceneDrag(null);
                      setSceneOver(null);
                      if (!from || !movable) return;
                      e.preventDefault();
                      e.stopPropagation();
                      if (useCosmos.getState().moveBookScene(from, id, side)) setSaid(fmt(m.sceneMoved, { title: cards.find((x) => x.id === from)?.title.trim() || m.untitled }));
                    }}
                  >
                    {plotColor(id).label && <span className="sr-only">{plotColor(id).label}</span>}
                    <button
                      type="button"
                      className={`${id === current ? "is-current" : ""}${movable ? " is-movable" : ""}`}
                      aria-current={id === current ? "true" : undefined}
                      aria-keyshortcuts={movable ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
                      title={movable ? m.sceneDrag : undefined}
                      onClick={() => go(id)}
                      onKeyDown={(e) => {
                        // Au clavier : Alt + flèche déplace la scène d'un cran (le focus reste sur elle).
                        if (!movable || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                        e.preventDefault();
                        const button = e.currentTarget;
                        if (step(e.key === "ArrowUp" ? "up" : "down")) requestAnimationFrame(() => button.isConnected ? button.focus() : document.querySelector<HTMLButtonElement>(`[data-scene="${id}"]`)?.focus());
                      }}
                      data-scene={id}
                    >
                      {movable && <span className="ms-grip" aria-hidden="true" />}
                      <span className="ms-name">
                        {pageLabel(id) ? (
                          <em>{c?.title.trim() && c.title.trim() !== pageLabel(id) ? `${pageLabel(id)} · ${c.title.trim()}` : pageLabel(id)}</em>
                        ) : (
                          <>
                            {storyNumber(id)}. {c?.title.trim() || m.untitled}
                          </>
                        )}
                      </span>
                      {c && <StatusDot card={c} />}
                      {c && <SceneShareMark id={c.id} />}
                      {count > 0 && <span className="ms-words">{num(count)}</span>}
                    </button>
                    {/* Scène en cours : ses flèches (doigt, souris), en plus du glisser et d'Alt + flèche. */}
                    {id === current && movable && story.length > 1 && (
                      <span className="sp-scene-moves">
                        {(["up", "down"] as const).map((way) => {
                          const label = fmt(way === "up" ? t.plan.moveUp : t.plan.moveDown, { title: name });
                          const edge = way === "up" ? story[0] === id : story[story.length - 1] === id;
                          return (
                            <button key={way} type="button" className="icon-button" disabled={edge} aria-label={label} title={label} onClick={() => step(way)}>
                              <span aria-hidden="true">{way === "up" ? "↑" : "↓"}</span>
                            </button>
                          );
                        })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>;
        })}
        <label className="ms-add-page">
          <span className="sr-only">{b.addPage}</span>
          <select value="" onChange={(e) => addPage(e.target.value)}>
            <option value="">{b.addPage}</option>
            {PAGE_KINDS.map((k) => (
              <option key={k} value={k}>
                {b.kinds[k]}
              </option>
            ))}
          </select>
        </label>
        <Orphans ids={orphans} manuscript={manuscript} onRestore={restoreScene} />
      </nav>

      {/* Poignées sur les bords : plan à gauche, infos à droite, barre de la scène en haut. */}
      <EdgeHandle side="left" open={panels.scenes} label={m.panelScenes} onClick={() => togglePanel("scenes")} />
      <EdgeHandle side="right" open={panels.side} label={m.panelSide} onClick={() => togglePanel("side")} />

      {board && (
        <div className="ms-board">
          <RibbonBoard currentId={playhead?.id ?? current} progress={playhead?.frac ?? 0} onGo={go} />
        </div>
      )}
      {!panels.meta && <EdgeHandle side="top" open={panels.meta} label={m.panelMeta} onClick={() => togglePanel("meta")} />}
      <div className="ms-main" ref={mainRef}>
        <div className="ms-sheet">
          {/* Une barre discrète : les compteurs sont dans les colonnes, la page ressemble à un livre. */}
          <div className="ms-meta-wrap">
          <div className="ms-meta-anchor">
          {panels.meta && <EdgeHandle side="top" open={panels.meta} label={m.panelMeta} onClick={() => togglePanel("meta")} />}
          <TitleInRail>
          <div className="ms-meta" role="toolbar" aria-label={b.toolbar}>
            {rail && <PanelButton kind="list" open={panels.scenes} label={m.panelScenes} onClick={() => togglePanel("scenes")} />}
            {/* Ruban du récit, en tête de la barre (il reste en vue en défilant) : chaque case du gabarit à la place
                que ses scènes prennent. */}
            {/* Pas de ruban sur téléphone ni sur un écran tactile peu haut : la place va au texte (« Agrandir le ruban »
                reste dans le menu ⋯). */}
            {!interactive && !board && !phone && !short && <StoryRibbon currentId={current} onGo={go} />}
            <button type="button" className="icon-button" disabled={!prevId} aria-label={m.previous} title={m.previous} onClick={() => prevId && go(prevId)}>
              <span aria-hidden="true">←</span>
            </button>
            <button type="button" className="icon-button" disabled={!nextId} aria-label={m.next} title={m.next} onClick={() => nextId && go(nextId)}>
              <span aria-hidden="true">→</span>
            </button>
            <input
              className="ms-title"
              value={card.title}
              placeholder={pageKind ? b.kinds[pageKind] : m.untitled}
              aria-label={m.sceneTitle}
              onChange={(e) => updateCard(current, { title: e.target.value })}
            />
            {/* Une seule ligne au-dessus de la page (#54) : type de page, statut et point de vue sont dans l'onglet
                « Scène » de la colonne de droite ; Écouter et les voix dans le menu ⋯. */}
            {rail ? (
              <InRail slot="actions">
                <FocusButton className="icon-button" title={t.focus.enter} onClick={() => setFocusMode(true)} />
              </InRail>
            ) : (
              <FocusButton className="icon-button" title={`${t.focus.enter} (${key("Mod", "Shift", "F")})`} onClick={() => setFocusMode(true)} />
            )}
            <ReaderBar menu buttonClass="ghost-button ms-start-chapter" onStart={startListening} />
            {/* Mode Atelier : trois pistes pour la suite de la scène (rien n'est écrit dans le manuscrit). */}
            {!pageKind && <DirectionsSuggest sceneId={current} title={title} text={plainText(manuscript[current] ?? "")} synopsis={card.fiche?.synopsis} />}
            {/* Un clic change ce que le compteur compte : la scène, son chapitre, tout le livre. */}
            <button
              type="button"
              className="ghost-button ms-counter"
              aria-live="polite"
              title={fmt(b.counter.title, { scope: b.counter.of[countScope], next: b.counter.to[nextScope] })}
              onClick={() => {
                setCounter(nextScope);
                try {
                  localStorage.setItem(COUNTER_KEY, nextScope);
                } catch {
                  /* le choix vaut pour la session */
                }
              }}
            >
              {words(counted)} · {b.counter[countScope]}
            </button>
            {/* Le reste (1.11.1) : une seule rangée pour la barre, la corbeille en dernier et en rouge. */}
            {rail ? (
              <InRail slot="more">
                <MoreMenu className="rail-scene-menu" label={t.app.menuSections.scene} icon={<span>{t.app.menuSections.scene}…</span>} items={sceneMenu().map((item) => ({ ...item, onSelect: () => { closeRailMore(); item.onSelect(); } }))} />
              </InRail>
            ) : (
              <MoreMenu items={sceneMenu()} />
            )}
            {rail && <PanelButton kind="info" open={panels.side} label={m.panelSide} onClick={() => togglePanel("side")} />}
          </div>
          </TitleInRail>
          </div>
          {/* Lire le récit fil par fil (#117) : le bandeau reste collé avec la barre pendant qu'on lit. */}
          {threadFilter && <ThreadBanner card={threadCard} shown={threadKeptIds?.length ?? 0} total={story.length} />}
          </div>
          {/* Tout le livre dans un seul éditeur, mis en pages ; le volet de gauche mène à une scène ou à un chapitre. */}
          <div
            className={`ms-page${focusMode && (writing.highlight === "sentence" || writing.highlight === "paragraph") ? " is-dimmed" : ""}`}
            style={{ ["--ms-width" as string]: PAGE.width, ["--ms-height" as string]: PAGE.height }}
          >
            <BookEditor order={order} cards={cards} plan={plan} current={current} onCurrent={setChosen} handlers={handlers} api={bookApi} onPlace={setPlace} spell={spell} thread={threadFold} />
          </div>
          {notice && (
            <div className="ms-notice" role="status">
              <span>{notice.text}</span>
              {notice.undo ? (
                <button
                  type="button"
                  className="ghost-button"
                  onClick={() => {
                    notice.undo?.();
                    setNotice(null);
                  }}
                >
                  {b.undoBreak}
                </button>
              ) : null}
            </div>
          )}
          {!pageKind && <p className="ms-hint">{b.enterHint}</p>}
          <div className="sr-only" aria-live="polite">
            {said}
          </div>
        </div>
      </div>

      {highlight && <style>{highlight}</style>}
      <aside className="sp-side" aria-label={sideTab === "review" ? t.review.tabReview : sideTab === "comments" ? t.comments.title : m.inScene}>
        <SideTabs tab={sideTab} onTab={setSideTab} count={openFindings} comments={openCount(comments[current])} />
        {sideTab === "comments" ? (
          <CommentsPanel sceneId={current} anchors={commentAnchors} empty={t.comments.empty} onGo={goToComment} onNotice={setNotice} />
        ) : sideTab === "review" ? (
          <ReviewPanel
            findings={findings}
            kind="text"
            where={(f) => cards.find((c) => c.id === f.sceneId)?.title.trim() || m.untitled}
            onGo={goToFinding}
            onAiScene={goToAiScene}
          />
        ) : (
        (() => {
          const P = t.sidePanel.parts;
          const parts: SidePart[] = [{ key: "props", title: P.props, node: (
        <section className="sp-box ms-scene-props" aria-label={b.sceneProps}>
          <label className="ms-kind">
            <span className="sr-only">{b.pageKind}</span>
            <select value={pageKind ?? ""} onChange={(e) => setPageKind(e.target.value)} title={b.pageKind}>
              <option value="">{b.scene}</option>
              {PAGE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {b.kinds[k]}
                </option>
              ))}
            </select>
          </label>
          {!pageKind && (
            <span className="scene-pills">
              <SceneStatusPicker card={card} />
              <PovPicker card={card} />
            </span>
          )}
          {/* « Pour X, la scène finit » (#171), rempli en écrivant ; pas dans un roman interactif. */}
          {!pageKind && !interactive && <SceneIssue card={card} />}
          {/* Projet partagé (#131) : « Je prends cette scène ». */}
          {!pageKind && <SceneReservation id={card.id} />}
        </section>
          ) }];
          if (!pageKind) parts.push({ key: "setups", title: P.setups, node: <SceneSetupsBox id={card.id} /> });
          // Personnages, intrigues, lieu de la scène, reliés sans tirer de fil (#137).
          if (!pageKind) parts.push({ key: "links", title: P.links, node: <SceneLinks id={card.id} /> });
          // « Cités dans le texte » retiré : les rubriques reliées (#137) disent déjà qui et quoi.
          parts.push({ key: "synopsis", title: P.synopsis, node: (
        <section className="sp-box">
          <h2 className="sp-box-title">{m.synopsis}</h2>
          {/* Le synopsis de la scène (ses anciennes notes y sont passées) : il s'affiche aussi en filigrane dans une scène vide. */}
          <SynopsisField
            value={card.fiche?.synopsis ?? ""}
            scene={title}
            // Vidé : la clé quitte la fiche (setFiche), jamais `synopsis: ""` écrit dans la carte.
            onSave={(text) => useCosmos.getState().setFiche(current, "synopsis", text)}
            ia={card.ia?.includes("synopsis")}
            atelier={{ sceneId: current, text: novelSceneText(current) }}
          />
          <button type="button" className="chip" onClick={() => revealCard(current)}>
            {fmt(m.show, { title })}
          </button>
        </section>
          ) });
          parts.push({ key: "chutier", title: P.chutier, ownFold: true, node: <Chutier passages={chutier} cards={cards} onPutBack={putBack} /> });
          parts.push({ key: "stats", title: P.stats, ownFold: true, node: (
        <StatsBox stats={stats} done={story.filter((id) => sceneStatus(cards.find((c) => c.id === id) ?? { type: "idee" }) === "fini").length} chapters={numbers.size} sceneWords={sceneWords} place={place} chapterWords={chapter ? order.reduce((sum, id) => sum + (chapterOf(plan, id)?.id === chapter.id ? (stats.perScene.get(id) ?? 0) : 0), 0) : undefined} />
          ) });
          return <SideParts parts={parts} />;
        })()
        )}
      </aside>
    </div>
  );
}

/** Textes dont la carte a été supprimée : jamais effacés, on peut recréer la carte. */
function Orphans({ ids, manuscript, onRestore }: { ids: string[]; manuscript: Record<string, string>; onRestore: (id: string) => void }) {
  const m = useT().manuscript;
  if (ids.length === 0) return null;
  return (
    <section aria-label={m.orphans}>
      <h2 className="sp-box-title">{m.orphans}</h2>
      <p className="sp-empty">{m.orphansHint}</p>
      {ids.map((id) => {
        const text = plainText(manuscript[id]);
        return (
          <div key={id} className="ms-orphan">
            <span>{text.length > 90 ? `${text.slice(0, 90)}…` : text}</span>
            <button type="button" onClick={() => onRestore(id)}>
              {m.restore}
            </button>
          </div>
        );
      })}
    </section>
  );
}
