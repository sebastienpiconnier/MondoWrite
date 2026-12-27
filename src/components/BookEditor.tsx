// Le livre entier dans un seul éditeur, mis en pages comme un livre ou un fichier Word (voir bookDoc.ts).
// Les scènes se suivent sans coupure ; le volet de gauche mène à une scène ou à un chapitre (on y défile).
// Chaque scène garde son fichier : ce qu'on écrit est rangé dans la scène où se trouve le curseur.

import { HeldScenes } from "./heldScenes";
import { HeldRails } from "./HeldRails";
import { useStableEditor } from "./useStableEditor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorContent, createDocument, getHTMLFromFragment, type Editor } from "@tiptap/react";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorState, Selection, TextSelection } from "@tiptap/pm/state";
import { nanoid } from "nanoid";
import { placePassage, takePassage, type Passage } from "../chutier";
import { richTextExtensions } from "./editorKit";
import { commentRange, markComment } from "./commentMark";
import { FootnotePopover } from "./FootnotePopover";
import { MentionNode } from "./MentionNode";
import { FormatBar } from "./FormatBar";
import { FocusWriting, focusKey } from "./focusWriting";
import { HyphenArrows } from "./hyphenArrows";
import { BookKeys, BookUndo, BookStructure, SceneMark, type BookHandlers } from "./bookExtensions";
import { BOOK_MOVE, MoveBlocks } from "./moveBlocks";
import { Pages } from "../screenplay/editor/pages";
import { ReadingMark } from "./readingMark";
import { SCENE_MARK, bookBlocks, changedRange, composeBook, sceneAt, sceneGroups, structureSignature } from "../bookDoc";
import { isBlank } from "../manuscript";
import { isPageKind } from "../book";
import { useCosmos } from "../store";
import { SuggestionMenu } from "./SuggestionMenu";
import { CREATE_TYPES, createQuery, menuPlace, selectedName } from "./createCard";
import { typeColor, type CardType } from "../types";
import { useVocab } from "../vocab";
import { useSettings } from "../settings";
import { getT, useT } from "../i18n";
import type { CardData } from "../types";
import type { Plan } from "../plan";
import { findInText, nthMatch } from "../search";
import { centerSelection } from "./centerSelection";
import { LanguageTool } from "../languagetool/extension";
import { GlossaryMarks } from "./glossaryMarks";
import { GlossaryBubble } from "./GlossaryBubble";
import { LanguageToolBubble, LanguageToolLive } from "./LanguageToolBubble";
import { ThreadFoldExtension, setThreadFold, type ThreadFold } from "../screenplay/editor/threadFold";

/** Page du manuscrit à l'écran, en em : format livre (2:3), environ 250 mots par page. */
export const PAGE = { width: 34, height: 51, marginTop: 5, marginBottom: 5, lineHeight: 1.6 };
/** En dessous de cette largeur (px), la feuille redevient continue. */
const PAGE_MIN_WIDTH = 460;

/** Ce que Manuscript peut demander à l'éditeur. */
export interface BookApi {
  /** Défile jusqu'au début d'une scène (sans placer le curseur : pas de clavier qui s'ouvre sur tablette). */
  scrollToScene: (id: string) => void;
  /** Place le curseur au début du texte d'une scène, au prochain redessin si la structure change. */
  focusScene: (id: string, offset?: number, later?: boolean) => void;
  /** Retire la sélection du texte pour la mettre au chutier (le passage, ou la raison du refus). */
  sendToChutier: () => { passage: Passage } | { error: "empty" | "scene" };
  /** Remet un passage à sa place (à défaut de sa scène, à la fin de `fallback`). Rend où il est allé, ou null. */
  putBack: (passage: Passage, fallback: string | null) => "exact" | "near" | "elsewhere" | null;
  /** Sélectionne un passage du texte d'une scène (onglet « Vérifier ») ; faux s'il n'est pas trouvé tel quel. */
  selectText: (id: string, needle: string) => boolean;
  /** Recherche des vues d'écriture (#85) : sélectionne la `nth` occurrence de la saisie dans la scène ; faux sinon. */
  selectMatch: (id: string, query: string, nth: number) => boolean;
  /** L'éditeur du livre (lecture à voix haute). */
  editor: () => Editor | null;
  /** Scène du curseur et sa place depuis le début de la scène (« Reprendre là où j'en étais », #27). */
  caret: () => { id: string; offset: number } | null;
  /** Insère un HTML au curseur, s'il est dans le texte d'une scène (#240) : rend la scène, ou null. */
  insertHtml: (html: string) => string | null;
  /** Marque la sélection comme passage commenté (une scène à la fois) : le nouveau commentaire, ou la raison du refus. */
  commentSelection: () => { id: string; scene: string; quote: string } | { error: "empty" | "scene" };
  /** Sélectionne le passage d'un commentaire et le fait défiler ; faux si sa marque n'est plus dans le texte. */
  selectComment: (id: string) => boolean;
}

/** Premier ancêtre qui défile vraiment (null : c'est la fenêtre qui défile). */
export function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node: HTMLElement | null = el; node && node !== document.body; node = node.parentElement) {
    const overflow = getComputedStyle(node).overflowY;
    if ((overflow === "auto" || overflow === "scroll") && node.scrollHeight > node.clientHeight + 1) return node;
  }
  return null;
}

/** Création d'une fiche depuis le texte : « /Nom » n'importe où dans une phrase, ou un nom sélectionné puis « / ». */
interface CreateState {
  from: number;
  to: number;
  name: string;
  left: number;
  top?: number;
  bottom?: number;
  /** Nom déjà écrit et sélectionné : le texte reste tel quel. */
  selected?: boolean;
}

const norm = (html: string | undefined) => (isBlank(html) ? "" : (html ?? ""));

export function BookEditor({
  order,
  cards,
  plan,
  current,
  onCurrent,
  handlers,
  api,
  onPlace,
  spell,
  thread = null,
}: {
  order: string[];
  cards: CardData[];
  plan: Plan;
  current: string;
  onCurrent: (id: string) => void;
  handlers: { current: BookHandlers | null };
  api: { current: BookApi | null };
  /** Pages occupées par la scène en cours (null : pas de mise en pages, écran étroit ou mode focus). */
  onPlace: (place: { first: number; last: number } | null) => void;
  /** Correcteur orthographique du navigateur : coupé pendant l'écriture, activé à la demande. */
  spell: boolean;
  /** Lire le récit fil par fil (#117) : scènes gardées et écarts ; null, tout le livre. */
  thread?: ThreadFold | null;
}) {
  const t = useT();
  const { types } = useVocab();
  const lang = useSettings((s) => s.lang);
  const manuscript = useCosmos((s) => s.manuscript);
  const focusMode = useCosmos((s) => s.focusMode);
  const writing = useSettings((s) => s.writing);

  const blocks = useMemo(() => bookBlocks(order, cards, plan), [order, cards, plan]);
  const sig = useMemo(() => structureSignature(blocks), [blocks]);
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const sigRef = useRef(sig);
  sigRef.current = sig;
  const cardsRef = useRef(cards);
  cardsRef.current = cards;
  const currentRef = useRef(current);
  currentRef.current = current;
  const onCurrentRef = useRef(onCurrent);
  onCurrentRef.current = onCurrent;
  const onPlaceRef = useRef(onPlace);
  onPlaceRef.current = onPlace;

  // Ce que l'éditeur a lui-même écrit dans chaque scène : tout autre changement du texte vient de l'extérieur.
  const written = useRef<Map<string, string> | null>(null);
  const docSig = useRef("");
  const initial = useRef<string | null>(null);
  if (initial.current === null) {
    const store = useCosmos.getState().manuscript;
    written.current = new Map(blocks.map((b) => [b.id, norm(store[b.id])]));
    docSig.current = sig;
    initial.current = composeBook(blocks, store);
  }
  // Où remettre le curseur au prochain redessin : une scène et une distance depuis son repère.
  const pending = useRef<{ id: string; offset: number } | null>(null);
  const layout = useRef<{ pages: number; breaks: number[] }>({ pages: 0, breaks: [] });
  const lastGo = useRef(0);
  const editorRef = useRef<Editor | null>(null);
  // Menu « Créer une fiche » : le clavier est géré ici, le focus ne quitte pas le texte.
  const [create, setCreate] = useState<CreateState | null>(null);
  const [createActive, setCreateActive] = useState(0);
  const createRef = useRef<{ state: CreateState | null; active: number; dismissed: number }>({ state: null, active: 0, dismissed: -1 });
  createRef.current.state = create;
  createRef.current.active = createActive;

  const placeOf = (ed: Editor) => {
    const { pages, breaks } = layout.current;
    if (!pages) return null;
    const g = sceneGroups(ed.state.doc).find((x) => x.id === currentRef.current);
    if (!g) return null;
    const pageAt = (pos: number) => 1 + breaks.filter((b) => b <= pos).length;
    return { first: pageAt(g.markerPos), last: Math.max(pageAt(g.markerPos), pageAt(g.end - 1)) };
  };
  // Pages de la scène en cours, envoyées seulement quand elles changent : la mise en pages se refait à chaque
  // transaction, et un objet neuf à chaque mesure redessinait la vue, qui relançait une mesure (boucle de rendus).
  const lastPlace = useRef<string | null>(null);
  const reportPlace = () => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const place = placeOf(ed);
    const key = place ? `${place.first}-${place.last}` : "";
    if (key === lastPlace.current) return;
    lastPlace.current = key;
    onPlaceRef.current(place);
  };

  const editor = useStableEditor({
    extensions: [
      ...richTextExtensions({ link: false, prose: true }),
      // Une mention « @ » venue d'une carte devenue Scène (ou de la carte agrandie) : sans ce nœud, elle
      // redevenait du texte à la première frappe dans le livre, et le lien vers la carte était perdu.
      MentionNode,
      SceneMark,
      // Scènes réservées par un coauteur (#131) : en lecture seule ici.
      HeldScenes.configure({ startOf: (node) => (node.type.name === SCENE_MARK ? String(node.attrs.id ?? "") : undefined) }),
      ReadingMark,
      // Remarques de LanguageTool (à la demande, menu ⋯) : des décorations, rien n'entre dans le texte.
      LanguageTool,
      // Termes du glossaire soulignés (#175) : des décorations, rien n'entre dans le texte.
      GlossaryMarks,
      BookStructure,
      // Texte indicatif dans une scène encore vide, selon la scène (dédicace, prologue, synopsis…).
      Placeholder.configure({
        showOnlyCurrent: false,
        placeholder: ({ editor: ed, pos }) => {
          const groups = sceneGroups(ed.state.doc);
          const g = sceneAt(groups, pos);
          if (!g || g.last !== g.first + 1) return "";
          const card = cardsRef.current.find((c) => c.id === g.id);
          if (!card) return "";
          const m = getT();
          if (isPageKind(card.page)) return m.book.placeholders[card.page];
          const opens = !!blocksRef.current.find((b) => b.id === g.id)?.chapter;
          return card.fiche?.synopsis?.trim() || (opens ? m.book.chapterOpening : m.manuscript.placeholder);
        },
      }),
      // Vraies pages, comme dans un livre : la hauteur des blocs est mesurée à l'écran, le chapitre ouvre une page.
      Pages.configure({
        // Mesurée en em du texte : un texte plus petit (#216) tient plus de lignes sur une page de même taille.
        geometry: () => {
          const scale = useSettings.getState().writing.textSize || 1;
          const lines = (PAGE.height - PAGE.marginTop - PAGE.marginBottom) / PAGE.lineHeight;
          return { lines: (lines * PAGE.lineHeight) / scale, pageLines: PAGE.height / scale, marginTop: PAGE.marginTop / scale };
        },
        // Pendant un filtre par fil (#117), la feuille passe en continu : les scènes cachées fausseraient les pages.
        enabled: (dom) => !useCosmos.getState().focusMode && !useCosmos.getState().threadFilter && (dom.closest(".ms-main")?.clientWidth ?? 0) - 32 > PAGE_MIN_WIDTH,
        item: (type, node) =>
          type === SCENE_MARK
            ? { margin: 0, keep: node.attrs.chapterId ? 4 : node.attrs.breakBefore ? 2 : 0, before: !!node.attrs.newPage }
            : type === "sceneImage"
              ? // Image seule sur sa page (#87) : elle ouvre une page ; dans le texte, elle ne se coupe jamais.
                { margin: 0, keep: 0, before: node.attrs.place === "page" }
              : { margin: 0, keep: type === "heading" ? 3 : 0, split: type === "paragraph" },
        firstPage: () => 1,
        label: (page) => String(page),
        numberAt: "bottom",
        onLayout: (pages, breaks) => {
          layout.current = { pages, breaks };
          reportPlace();
        },
      }),
      BookUndo,
      // Flèche bas bloquée par une césure (Chromium).
      HyphenArrows,
      BookKeys.configure({ handlers: () => handlers.current }),
      // Alt Maj ↑ ↓ : le paragraphe (ou la sélection) monte ou descend, et peut passer dans la scène voisine (#145).
      MoveBlocks.configure({ rules: BOOK_MOVE }),
      ThreadFoldExtension.configure({ start: (node) => (node.type.name === SCENE_MARK ? String(node.attrs.id) : undefined) }),
      // Mode focus : la phrase ou le paragraphe en cours en pleine encre, le reste estompé.
      FocusWriting.configure({ mode: () => (useCosmos.getState().focusMode ? useSettings.getState().writing.highlight : "off") }),
    ],
    content: initial.current,
    immediatelyRender: true,
    editorProps: {
      attributes: { class: "ms-editor", "aria-label": getT().manuscript.bookAria, spellcheck: String(spell) },
      handleKeyDown: (_view, event) => {
        const c = createRef.current;
        if (!c.state) {
          // Un nom sélectionné puis « / » : le menu s'ouvre, le texte ne bouge pas.
          const ed = editorRef.current;
          if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || !ed || ed.isDestroyed) return false;
          // La sélection de ProseMirror peut retarder sur celle du navigateur : on la relit avant de décider.
          (ed.view as unknown as { domObserver?: { flush?: () => void } }).domObserver?.flush?.();
          const { from, to } = ed.state.selection;
          const name = selectedName(ed.state, cardsRef.current);
          if (!name) return false;
          setCreateActive(0);
          setCreate({ from, to, name, selected: true, ...menuPlace(ed.view, to) });
          event.preventDefault();
          return true;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const n = CREATE_TYPES.length;
          setCreateActive((c.active + (event.key === "ArrowDown" ? 1 : n - 1)) % n);
        } else if (event.key === "Enter" || event.key === "Tab") {
          pickCreateRef.current(c.active);
        } else if (event.key === "Escape") {
          c.dismissed = c.state.from;
          setCreate(null);
        } else return false;
        event.preventDefault();
        return true;
      },
    },
    // On range le texte dans la ou les scènes touchées, pas dans tout le livre.
    onUpdate: ({ editor: ed, transaction }) => {
      const range = changedRange(transaction);
      if (!range) return;
      const memo = written.current!;
      for (const g of sceneGroups(ed.state.doc)) {
        if (g.markerPos > range.to || g.end < range.from) continue;
        const html = scenesHtml(ed, g.first, g.last);
        const text = norm(html);
        if (memo.get(g.id) === text) continue;
        memo.set(g.id, text);
        useCosmos.getState().setManuscriptText(g.id, html);
      }
    },
    onSelectionUpdate: ({ editor: ed }) => {
      const g = sceneAt(sceneGroups(ed.state.doc), ed.state.selection.head);
      if (g && g.id !== currentRef.current) onCurrentRef.current(g.id);
    },
  });
  editorRef.current = editor;

  // Lire le récit fil par fil (#117) : les scènes hors du fil se cachent, l'écart se lit devant les autres.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(setThreadFold(editor.state, thread));
  }, [editor, thread]);

  /** Remplace « /Nom » par le nom seul (ou garde le nom sélectionné), crée la fiche en arrière-plan : on continue d'écrire, aucun lien ne reste. */
  const pickCreate = (index: number) => {
    const c = createRef.current.state;
    const ed = editorRef.current;
    if (!c || !ed || ed.isDestroyed) return;
    const type = CREATE_TYPES[index];
    if (!type) return;
    setCreate(null);
    if (c.selected) ed.chain().focus().setTextSelection(c.to).run();
    else ed.chain().focus().insertContentAt({ from: c.from, to: c.to }, { type: "text", text: c.name.trim() }).run();
    spaceAfter(ed);
    useCosmos.getState().addTitledCard(type, c.name.trim());
  };
  /** Une espace après le nom pour continuer la phrase, sauf si le texte qui suit en commence déjà une ou une ponctuation. */
  const spaceAfter = (ed: NonNullable<typeof editorRef.current>) => {
    const { state } = ed;
    const pos = state.selection.to;
    const next = pos < state.doc.content.size ? state.doc.textBetween(pos, Math.min(pos + 1, state.doc.content.size), "\n", "\n") : "";
    if (!next || /[\p{L}\p{N}]/u.test(next)) ed.chain().insertContentAt(pos, " ").run();
  };
  /** Bouton de la barre de mise en forme : crée la fiche du nom sélectionné, le texte ne bouge pas. */
  const createFromSelection = (type: CardType) => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const name = selectedName(ed.state, cardsRef.current);
    if (!name) return;
    useCosmos.getState().addTitledCard(type, name);
    ed.chain().focus().setTextSelection(ed.state.selection.to).run();
    spaceAfter(ed);
  };
  const pickCreateRef = useRef(pickCreate);
  pickCreateRef.current = pickCreate;

  // Détection du « / » à chaque déplacement du curseur ou frappe.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const detect = () => {
      const sel = editor.state.selection;
      const open = createRef.current.state;
      // Menu ouvert sur un nom sélectionné : il reste tant que la sélection ne bouge pas.
      if (open?.selected && sel.from === open.from && sel.to === open.to) return;
      const { $from, empty } = sel;
      const found = empty && $from.parent.isTextblock ? createQuery($from.parent.textBetween(0, $from.parentOffset, undefined, "\ufffc"), cardsRef.current) : null;
      const from = found ? $from.pos - found.length : -1;
      if (!found || from === createRef.current.dismissed) {
        if (!found) createRef.current.dismissed = -1;
        setCreate(null);
        return;
      }
      if (!createRef.current.state) setCreateActive(0);
      setCreate({ from, to: $from.pos, name: found.name, ...menuPlace(editor.view, $from.pos) });
    };
    editor.on("update", detect);
    editor.on("selectionUpdate", detect);
    return () => {
      editor.off("update", detect);
      editor.off("selectionUpdate", detect);
    };
  }, [editor]);

  /** Redessine le livre depuis les cartes : structure changée (scène coupée, chapitre ouvert…) ou texte modifié ailleurs. */
  const rebuild = () => {
    const ed = editorRef.current;
    if (!ed || ed.isDestroyed) return;
    const { state, view } = ed;
    let target = pending.current;
    pending.current = null;
    // Redessin sans destination (chapitre supprimé, ordre changé…) : le livre reste où il est, il ne saute pas au début.
    const keepScroll = !target;
    const scroller = keepScroll ? scrollParent(view.dom) : null;
    const scrollTop = scroller ? scroller.scrollTop : window.scrollY;
    if (!target) {
      const g = sceneAt(sceneGroups(state.doc), state.selection.head);
      if (g) target = { id: g.id, offset: state.selection.head - g.markerPos };
    }
    const store = useCosmos.getState().manuscript;
    const doc = createDocument(composeBook(blocksRef.current, store), ed.schema);
    written.current = new Map(blocksRef.current.map((b) => [b.id, norm(store[b.id])]));
    docSig.current = sigRef.current;
    let selection = Selection.atStart(doc);
    const g = target ? sceneGroups(doc).find((x) => x.id === target!.id) : undefined;
    if (g && target) selection = Selection.near(doc.resolve(target.offset < 0 ? g.end - 1 : Math.min(g.markerPos + Math.max(target.offset, 2), doc.content.size)), target.offset < 0 ? -1 : 1);
    // Un état neuf : l'historique d'annulation repart de zéro (il ne sait pas défaire une scène coupée).
    view.updateState(EditorState.create({ doc, plugins: state.plugins, selection }));
    // Les sauts de page sont recalculés juste après le redessin : la hauteur du livre change et, sur un long
    // livre, la vue reculait de plusieurs chapitres. On replace donc la vue maintenant, puis après la mise en page.
    const place = () => {
      if (ed.isDestroyed) return;
      if (keepScroll) {
        if (scroller) scroller.scrollTop = scrollTop;
        else window.scrollTo(0, scrollTop);
      } else if (g) view.dom.querySelector(`[data-scene-id="${CSS.escape(g.id)}"]`)?.scrollIntoView({ block: "center" });
    };
    place();
    requestAnimationFrame(() => {
      place();
      requestAnimationFrame(place);
    });
    window.setTimeout(place, 200);
  };

  // Structure changée (ordre, chapitres, pages hors récit) : on redessine.
  useEffect(() => {
    if (sig !== docSig.current) rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, editor]);

  // Texte changé hors de l'éditeur (case cochée depuis « À faire », Rechercher et remplacer, scène restaurée) : l'éditeur suit.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const memo = written.current!;
    if (blocks.some((b) => norm(manuscript[b.id]) !== memo.get(b.id))) rebuild();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manuscript, editor]);

  // Interface demandée par Manuscript : défiler jusqu'à une scène, y placer le curseur.
  useEffect(() => {
    api.current = {
      editor: () => (editorRef.current && !editorRef.current.isDestroyed ? editorRef.current : null),
      insertHtml: (html) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || !ed.isEditable) return null;
        const g = sceneAt(sceneGroups(ed.state.doc), ed.state.selection.head);
        if (!g) return null;
        // Le texte inséré passe par onUpdate, comme une frappe : il rejoint le manuscrit de la scène.
        return ed.chain().focus().insertContent(html).scrollIntoView().run() ? g.id : null;
      },
      caret: () => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return null;
        const head = ed.state.selection.head;
        const g = sceneAt(sceneGroups(ed.state.doc), head);
        return g ? { id: g.id, offset: Math.max(0, head - g.markerPos) } : null;
      },
      scrollToScene: (id) => {
        lastGo.current = Date.now();
        editorRef.current?.view.dom.querySelector(`[data-scene-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start" });
      },
      focusScene: (id, offset = 2, later = false) => {
        pending.current = { id, offset };
        // `later` : la structure va changer, le curseur se place au redessin.
        if (later) return;
        // La structure ne change pas toujours (scène déjà là) : on place le curseur tout de suite.
        const ed = editorRef.current;
        const g = ed && !ed.isDestroyed ? sceneGroups(ed.state.doc).find((x) => x.id === id) : undefined;
        if (ed && g) {
          pending.current = null;
          ed.chain().setTextSelection(offset < 0 ? g.end - 1 : Math.min(g.markerPos + offset, ed.state.doc.content.size)).focus().run();
        }
      },
      sendToChutier: () => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return { error: "empty" as const };
        const out = takePassage(ed.state, nanoid(), new Date().toISOString());
        if ("error" in out) return out;
        ed.view.dispatch(out.tr.scrollIntoView());
        ed.view.focus();
        return { passage: out.passage };
      },
      commentSelection: () => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return { error: "empty" as const };
        const out = markComment(ed.state, sceneGroups(ed.state.doc));
        if ("error" in out) return out;
        ed.view.dispatch(out.tr);
        return { id: out.id, scene: out.scene ?? "", quote: out.quote };
      },
      selectComment: (id) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return false;
        const range = commentRange(ed.state.doc, id);
        if (!range) return false;
        ed.chain().focus().setTextSelection(range).scrollIntoView().run();
        return true;
      },
      selectText: (id, needle) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || !needle) return false;
        const g = sceneGroups(ed.state.doc).find((x) => x.id === id);
        if (!g) return false;
        // Le passage tel quel (citation, recherche par le sens), sinon sans casse ni accents (recherche par les mots, #85).
        const exact = (text: string) => {
          const at = text.indexOf(needle.replace(/\s/g, " "));
          return at >= 0 ? { at, length: needle.length } : null;
        };
        const find = (match: (text: string) => { at: number; length: number } | null) => {
          let found: { from: number; to: number } | null = null;
          // Paragraphe par paragraphe : le texte d'un bloc, puis sa position dans le document.
          ed.state.doc.nodesBetween(g.markerPos, g.end, (node, pos) => {
            if (found || !node.isTextblock) return !found;
            // Espaces insécables (typographie française) comparées comme des espaces : même longueur, mêmes positions.
            const hit = match(node.textContent.replace(/\s/g, " "));
            if (hit) {
              // Position dans le document d'un caractère du bloc (le texte peut être coupé par une mise en forme).
              const map = (target: number) => {
                let seen = 0;
                let result = -1;
                node.forEach((child, childOffset) => {
                  if (result >= 0) return;
                  const len = child.textContent.length;
                  if (child.isText && target <= seen + len) result = pos + 1 + childOffset + (target - seen);
                  seen += len;
                });
                return result >= 0 ? result : pos + 1 + target;
              };
              found = { from: map(hit.at), to: map(hit.at + hit.length) };
            }
            return false;
          });
          return found as { from: number; to: number } | null;
        };
        // Plusieurs mots : la saisie entière dans toute la scène avant le premier mot trouvé.
        const found = find(exact) ?? find((text) => findInText(text, needle, true)) ?? find((text) => findInText(text, needle));
        if (!found) return false;
        const { from, to } = found;
        // Au milieu de l'écran (#85), pas au bord où `scrollIntoView` le laissait.
        ed.chain().focus(undefined, { scrollIntoView: false }).setTextSelection({ from, to }).run();
        centerSelection(ed.view);
        return true;
      },
      selectMatch: (id, query, nth) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed || !query) return false;
        const g = sceneGroups(ed.state.doc).find((x) => x.id === id);
        if (!g) return false;
        // Les paragraphes de la scène, comptés comme la liste des résultats (`findPassages`).
        const blocks: { node: PMNode; pos: number }[] = [];
        ed.state.doc.nodesBetween(g.markerPos, g.end, (node, pos) => {
          if (node.isTextblock) {
            if (node.textContent.trim()) blocks.push({ node, pos });
            return false;
          }
          return true;
        });
        const hit = nthMatch(blocks.map((b) => b.node.textContent), query, nth);
        if (!hit) return false;
        const { node, pos } = blocks[hit.index];
        // Position dans le document d'un caractère du bloc (le texte peut être coupé par une mise en forme).
        const map = (target: number) => {
          let seen = 0;
          let result = -1;
          node.forEach((child, childOffset) => {
            if (result >= 0) return;
            const len = child.textContent.length;
            if (child.isText && target <= seen + len) result = pos + 1 + childOffset + (target - seen);
            seen += len;
          });
          return result >= 0 ? result : pos + 1 + target;
        };
        ed.chain().focus(undefined, { scrollIntoView: false }).setTextSelection({ from: map(hit.at), to: map(hit.at + hit.length) }).run();
        centerSelection(ed.view);
        return true;
      },
      putBack: (passage, fallback) => {
        const ed = editorRef.current;
        if (!ed || ed.isDestroyed) return null;
        const placed = placePassage(ed.state, passage, fallback);
        if (!placed) return null;
        const size = placed.tr.doc.content.size;
        try {
          // Le passage remis est sélectionné : on voit tout de suite où il est revenu.
          placed.tr.setSelection(TextSelection.create(placed.tr.doc, Math.min(placed.from, size), Math.min(placed.to, size)));
        } catch {
          /* positions hors d'un texte : le curseur reste où il est */
        }
        ed.view.dispatch(placed.tr.scrollIntoView());
        ed.view.focus();
        return placed.where;
      },
    };
    return () => {
      api.current = null;
    };
  }, [api, editor]);

  // Défiler dans le livre : la scène en cours suit (le volet de gauche la montre), sauf juste après un choix dans ce volet.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const main = editor.view.dom.closest<HTMLElement>(".ms-main");
    let frame = 0;
    const spy = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      // Juste après un choix : le défilement qu'il provoque (et son inertie) ne change pas la scène.
      if (Date.now() - lastGo.current < 800) {
        lastGo.current = Date.now();
        return;
      }
      const top = (main ? main.getBoundingClientRect().top : 0) + 96;
      let found: string | null = null;
      for (const el of editor.view.dom.querySelectorAll<HTMLElement>("[data-scene-id]")) {
        if (el.getBoundingClientRect().top <= top) found = el.dataset.sceneId ?? null;
        else break;
      }
      if (found && found !== currentRef.current) onCurrentRef.current(found);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(spy);
    };
    const targets: EventTarget[] = [main ?? window, window];
    targets.forEach((target) => target.addEventListener("scroll", schedule, { passive: true }));
    return () => {
      targets.forEach((target) => target.removeEventListener("scroll", schedule));
      if (frame) cancelAnimationFrame(frame);
    };
  }, [editor]);

  // Langue changée : le texte indicatif et les repères se redessinent. Le correcteur suit son réglage.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setOptions({ editorProps: { ...editor.options.editorProps, attributes: { class: "ms-editor", "aria-label": t.manuscript.bookAria, spellcheck: String(spell) } } });
    editor.view.dom.setAttribute("spellcheck", String(spell));
    editor.view.dispatch(editor.state.tr.setMeta("cosmos:lang", lang));
  }, [lang, t, editor, spell]);

  // Pages occupées par la scène en cours : à jour quand elle change.
  useEffect(() => {
    reportPlace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, editor, focusMode]);

  const pageBox = useCallback(() => editor?.view.dom.closest<HTMLElement>(".ms-page") ?? null, [editor]);
  // Mode focus : mise en valeur redessinée quand le réglage change ; machine à écrire et voile de la ligne.
  const [veil, setVeil] = useState<{ top: number; bottom: number } | null>(null);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta(focusKey, Date.now()));
    const follow = () => {
      if (!focusMode || editor.isDestroyed) return setVeil(null);
      const { view } = editor;
      const page = view.dom.closest<HTMLElement>(".ms-page");
      const main = view.dom.closest<HTMLElement>(".ms-main");
      if (!page || !main) return;
      let caret: { top: number; bottom: number };
      try {
        caret = view.coordsAtPos(view.state.selection.head);
      } catch {
        return;
      }
      // Machine à écrire : la ligne du curseur se tient aux deux cinquièmes de la hauteur.
      // Sur iPad en portrait (et téléphone), ce n'est pas .ms-main qui défile mais un parent, voire la fenêtre :
      // on cherche le premier ancêtre réellement défilant, à défaut la fenêtre elle-même.
      if (writing.typewriter) {
        const scroller = scrollParent(main);
        const box = scroller ? scroller.getBoundingClientRect() : { top: 0, height: window.innerHeight };
        const delta = caret.top - (box.top + box.height * 0.4);
        if (Math.abs(delta) > 1) {
          if (scroller) scroller.scrollTop += delta;
          else window.scrollBy(0, delta);
          caret = view.coordsAtPos(view.state.selection.head);
        }
      }
      if (writing.highlight !== "line") return setVeil(null);
      const top = page.getBoundingClientRect().top;
      setVeil({ top: caret.top - top - 2, bottom: caret.bottom - top + 2 });
    };
    follow();
    editor.on("selectionUpdate", follow);
    editor.on("update", follow);
    editor.on("focus", follow);
    return () => {
      editor.off("selectionUpdate", follow);
      editor.off("update", follow);
      editor.off("focus", follow);
    };
  }, [editor, focusMode, writing]);

  return (
    <>
      <EditorContent editor={editor} />
      <HeldRails editor={editor} container={pageBox} enabled={!focusMode} />
      {create && (
        <SuggestionMenu
          title={t.manuscript.createTitle}
          className="book-create"
          style={{ position: "fixed", left: create.left, top: create.top ?? "auto", bottom: create.bottom ?? "auto" }}
          items={CREATE_TYPES.map((type) => ({ key: type, label: `« ${create.name.trim()} »`, hint: types[type].label, color: typeColor(type) }))}
          active={createActive}
          onPick={pickCreate}
        />
      )}
      {editor && <FootnotePopover editor={editor} />}
      {editor && <LanguageToolBubble editor={editor} />}
      {editor && <GlossaryBubble editor={editor} />}
      {editor && <LanguageToolLive editor={editor} />}
      {editor && <FormatBar editor={editor} atelier={cards.find((c) => c.id === current)?.title ?? ""} onChutier={() => handlers.current?.onChutier()} onComment={() => handlers.current?.onComment()} onCreate={{ name: (state) => selectedName(state, cardsRef.current), run: createFromSelection }} />}
      {veil && (
        <>
          <div className="ms-veil" aria-hidden="true" style={{ top: 0, height: Math.max(0, veil.top) }} />
          <div className="ms-veil" aria-hidden="true" style={{ top: veil.bottom, bottom: 0 }} />
        </>
      )}
    </>
  );
}

/** HTML des blocs d'une scène (du premier bloc de texte au repère suivant). */
function scenesHtml(ed: Editor, first: number, last: number): string {
  const { doc, schema } = ed.state;
  const nodes: PMNode[] = [];
  for (let i = first; i < last; i++) nodes.push(doc.child(i));
  return getHTMLFromFragment(Fragment.fromArray(nodes), schema);
}
