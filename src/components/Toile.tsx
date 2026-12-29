// La toile : on crée une carte n'importe où (double-clic à la souris, bouton « Nouvelle carte »
// au doigt, ou bouton « + »), on tire un fil d'un point de connexion vers une autre
// carte, on double-clique (ou touche, sur écran tactile) un fil pour l'étiqueter.

import { expandCard } from "../motion";
import { useStructureHolder } from "./StructureNotice";
import { EDITABLE, eventElement } from "../eventTarget";
import { isCardCopy } from "../cardClipboard";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  SelectionMode,
  useNodesInitialized,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import { useCommand } from "../commands";
import { heldCardIds, useCosmos } from "../store";
import { filterActive, hiddenCards, hiddenFrames } from "../canvasFilter";
import { boxes, frameBox } from "../projectState";
import { CanvasFilterMenu } from "./CanvasFilterMenu";
import { InboxMenu } from "./InboxMenu";
import { CardNode } from "./CardNode";
import { FrameNode } from "./FrameNode";
import { FrameLabels } from "./FrameLabels";
import { EDGE_PILL_EVENT, FloatingEdge } from "./FloatingEdge";
import { litCards, wireShown } from "../cardLinks";
import { useRail } from "../safeArea";
import { InRail } from "./railSlots";
import { NewCardMenu } from "./NewCardMenu";
import type { CardData, CardType } from "../types";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { CANVAS_STEPS, noteStep } from "../learn";
import { isTouch } from "../platform";
import { useLifted } from "../lifted";
import { documentExtension, imageExtension } from "../media";
import { TEXT_FILE_RE, clipFromText } from "../clip";
import { attachCanvasWheel } from "../canvasWheel";
import { setCanvasCenter } from "../canvasCenter";
import { projectSections } from "../interactive/projectSections";
import { useStoryMap } from "../interactive/useStoryMap";
import { isChoiceEdgeId, readChoiceEdgeId } from "../interactive/storyMap";
import { sceneIdsKey, withSceneArrows } from "../sceneArrows";
import { junctionOrder, projectSetupLetters } from "../projectJunctions";
import { causeOf, linkCircle, setupOf } from "../setups";
import { END_TARGET } from "../interactive/choices";
import { EdgeEditor, STORY_CHOICE_EVENT, TargetPicker, type StoryChoiceAsk } from "./StoryChoices";
import { PaneMenu, type PaneMenuItem } from "./PaneMenu";
import { useVocab } from "../vocab";

/** Fichiers qui deviennent une carte quand on les dépose ou les colle sur le canevas. */
const isIncomingFile = (f: File) =>
  !!documentExtension(f.name) || f.type === "application/pdf" || !!imageExtension(f.name) || f.type.startsWith("image/") || TEXT_FILE_RE.test(f.name) || f.type === "text/plain" || f.type === "text/markdown";

const blankCard = (card: CardData | undefined) =>
  !!card && !card.fichier && !card.title.trim() && !card.image && !(card.html ?? "").replace(/<[^>]*>/g, "").trim();

/**
 * Fichiers déposés ou collés : une carte chacun, dans l'ordre, la première là où l'on est (les suivantes à la
 * première place libre à côté, jamais l'une sur l'autre). `target` : la carte sous le pointeur, qu'un fichier
 * seul peut remplir (PDF ou image dans une carte vide, image sur n'importe quelle carte).
 */
async function addIncomingFiles(files: File[], at: { x: number; y: number } | undefined, target?: string) {
  const store = useCosmos.getState();
  const wanted = files.filter(isIncomingFile);
  const card = target && wanted.length === 1 ? store.nodes.find((n) => n.id === target)?.data : undefined;
  let created: string | null = null;
  for (const [i, file] of wanted.entries()) {
    const here = at && i > 0 ? { x: at.x + 30 * i, y: at.y + 30 * i } : at;
    const bytes = async () => new Uint8Array(await file.arrayBuffer());
    if (documentExtension(file.name) || file.type === "application/pdf") {
      const doc = { name: documentExtension(file.name) ? file.name : "document.pdf", data: await bytes() };
      if (card && (blankCard(card) || (card.type === "document" && !card.fichier))) await store.setCardDocument(card.id, doc);
      else created = (await store.addDocument(doc, here)) ?? created;
    } else if (imageExtension(file.name) || file.type.startsWith("image/")) {
      const image = { name: imageExtension(file.name) ? file.name : `image.${file.type.split("/")[1] || "png"}`, data: await bytes() };
      if (card) await store.setCardImage(card.id, image);
      else created = (await store.addResearchImage(image, here)) ?? created;
    } else {
      created = store.addTextFile(file.name, await file.text(), here) ?? created;
    }
  }
  // Plusieurs cartes : la dernière est montrée (la place libre la plus proche peut être hors de l'écran).
  if (created && wanted.length > 1) useCosmos.setState({ focusId: created });
}

const LONG_PRESS_MS = 500;
const LONG_PRESS_TOLERANCE = 10; // px de mouvement avant d'abandonner

const nodeTypes = { card: CardNode, frame: FrameNode };
const edgeTypes = { floating: FloatingEdge };

interface LabelEditor {
  edgeId: string;
  x: number;
  y: number;
  value: string;
}

/** Bornes du zoom du canevas (React Flow et gestionnaire de la molette). */
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 2;
/** Zoom quand on montre une carte (recherche, « Voir sur le canevas ») : elle et ses voisines. */
/** Zoom d'une carte montrée (recherche, « Voir sur le canevas ») : lisible ; jamais moins que le zoom en cours. */
const REVEAL_ZOOM = 1;
/** Au-delà de ce nombre de cartes, la mise en avant et le recentrage se font sans animation. */
const LARGE_CANVAS = 150;
/** Le canevas a déjà montré ses cartes depuis l'ouverture du projet : revenir du Plan ne les rejoue pas (#265). */
let cardsShown = false;
const OPENING_MS = 450;

/** Cartes visées par Copier ou Dupliquer : celles choisies, sinon celle qui a le focus. */
function chosenCards(target: HTMLElement | Element | null): string[] {
  const { nodes } = useCosmos.getState();
  const selected = nodes.filter((n) => n.selected && !n.hidden).map((n) => n.id);
  if (selected.length > 0) return selected;
  const id = target?.closest?.(".react-flow__node")?.getAttribute("data-id");
  return id && nodes.some((n) => n.id === id) ? [id] : [];
}


export function Toile() {
  const structureHeld = !!useStructureHolder();
  const t = useT();
  const { nodes, edges, onNodesChange, onEdgesChange, onConnect, addCard, renameLink, focusId, setView, undo, redo } =
    useCosmos();
  const frames = useCosmos((s) => s.frames);
  const addFrame = useCosmos((s) => s.addFrame);
  const vocabTypes = useVocab().types;
  // Menu du clic droit sur le fond (#146) : point du clic, à l'écran.
  const [paneMenu, setPaneMenu] = useState<{ x: number; y: number } | null>(null);
  const closePaneMenu = useCallback(() => setPaneMenu(null), []);
  // Cartes enfin mesurées (le canevas s'ouvre, ou une carte vient de naître) : une scène posée dans son cadre
  // d'après une hauteur estimée (écrite dans la vue Scénario, canevas fermé) et qui en dépasse fait ranger de nouveau.
  const measured = useNodesInitialized();
  // Consigne du haut (#59) : elle part une fois les trois gestes faits (créer une carte, tirer un fil, changer un type).
  const hintLearned = useSettings((s) => s.learned.includes("canvasHint"));
  useEffect(() => {
    if (hintLearned) return;
    return useCosmos.subscribe((s, prev) => {
      if (s.screen !== "project" || prev.screen !== "project") return;
      if (s.nodes.length === prev.nodes.length + 1) noteStep("canvasHint", "card", CANVAS_STEPS);
      if (s.edges.length === prev.edges.length + 1) noteStep("canvasHint", "wire", CANVAS_STEPS);
      if (s.nodes !== prev.nodes && s.nodes.length === prev.nodes.length) {
        // Même ordre des cartes : une carte dont le type a changé (pas un simple déplacement).
        const changed = s.nodes.some((n, k) => n.data !== prev.nodes[k].data && n.id === prev.nodes[k].id && n.data.type !== prev.nodes[k].data.type);
        if (changed) noteStep("canvasHint", "type", CANVAS_STEPS);
      }
    });
  }, [hintLearned]);
  useEffect(() => {
    if (!measured) return;
    const frame = requestAnimationFrame(() => useCosmos.getState().refitStory());
    return () => cancelAnimationFrame(frame);
  }, [measured]);
  // Les cadres d'abord : ils se dessinent derrière les cartes.
  // Une carte tenue par un cadre verrouillé ne se déplace pas : React Flow ne la laisse pas glisser.
  // Filtre (cartes masquées, avec leurs fils) et mise en avant (une carte nette, le reste estompé) :
  // des états d'affichage, posés ici sur les nœuds passés à React Flow, jamais dans le projet.
  const filter = useCosmos((s) => s.filter);
  const spotlightId = useCosmos((s) => s.spotlightId);
  const hidden = useMemo(() => hiddenCards(nodes.map((n) => n.data), edges, filter), [nodes, edges, filter]);
  // Cadres vidés par le filtre : ils disparaissent aussi.
  const hiddenFrameIds = useMemo(() => {
    if (!filterActive(filter)) return new Set<string>();
    const cardBoxes = boxes(nodes);
    return hiddenFrames(
      frames.map((f) => ({ id: f.id, box: frameBox(f) })),
      nodes.map((n, i) => ({ id: n.id, box: cardBoxes[i] })),
      hidden,
      true,
    );
  }, [frames, nodes, hidden, filter]);
  const shownFrames = useMemo(
    () => (hiddenFrameIds.size === 0 ? frames : frames.map((f) => (hiddenFrameIds.has(f.id) ? { ...f, hidden: true } : f))),
    [frames, hiddenFrameIds],
  );
  // Fils masqués (réglage du projet) : seuls restent ceux des cartes dont on a rallumé les fils.
  const rail = useRail();
  const hideWires = useCosmos((s) => s.hideWires);
  const wiresShown = useCosmos((s) => s.wiresShown);
  // Suivre les fils (#81) : les cartes ni rallumées ni voisines d'une carte rallumée sont estompées.
  // Préparations mises en avant (pastille d'une carte Scène) : la scène et ses préparations restent nettes.
  const setupFocus = useCosmos((s) => s.setupFocus);
  const lit = useMemo(
    () => (setupFocus ? linkCircle(edges, setupFocus) : litCards(hideWires, wiresShown, edges)),
    [setupFocus, hideWires, wiresShown, edges],
  );
  const allNodes = useMemo(() => {
    const held = heldCardIds(nodes, frames);
    if (held.size === 0 && hidden.size === 0 && !spotlightId && !lit) return [...shownFrames, ...nodes];
    return [
      ...shownFrames,
      ...nodes.map((n) => {
        const lock = held.has(n.id);
        const off = hidden.has(n.id);
        const spot = n.id === spotlightId;
        const faded = !!lit && !lit.has(n.id) && !spot;
        const className = spot ? "is-spotlit" : faded ? "is-faded" : undefined;
        return lock || off || className ? { ...n, ...(lock ? { draggable: false } : {}), ...(off ? { hidden: true } : {}), ...(className ? { className } : {}) } : n;
      }),
    ];
  }, [frames, shownFrames, nodes, hidden, spotlightId, lit]);
  const onlySetups = !!filter.setups;
  const wireEdges = useMemo(() => {
    if (hidden.size === 0 && !hideWires && !onlySetups) return edges;
    const lit = new Set(wiresShown);
    return edges.map((e) =>
      hidden.has(e.source) || hidden.has(e.target) || !wireShown(e, hideWires, lit) || (onlySetups && !setupOf(e) && !causeOf(e)) ? { ...e, hidden: true } : e,
    );
  }, [edges, hidden, hideWires, wiresShown, onlySetups]);
  // Roman interactif (lot 11, #91) : le canevas est la carte des choix. Les flèches de choix se lisent dans les blocs
  // de choix des scènes et s'ajoutent aux fils le temps de l'affichage ; elles ne sont jamais enregistrées comme des fils.
  // Elles restent visibles quand les fils sont masqués (ce sont les chemins de l'histoire), pas quand le filtre cache
  // une de leurs scènes.
  const story = useStoryMap();
  const [choiceSel, setChoiceSel] = useState<string | null>(null);
  // Roman et scénario : un fil entre deux scènes se dessine en flèche, comme un choix du roman interactif.
  const sceneKey = useMemo(() => (story ? "" : sceneIdsKey(nodes)), [story, nodes]);
  const sceneIds = useMemo(() => new Set(sceneKey ? sceneKey.split(" ") : []), [sceneKey]);
  // Lettre de chaque préparation (« prépare A »), la même que sur les pastilles des deux scènes.
  const setupLetterMap = useCosmos((s) => projectSetupLetters(s).byLink);
  const arrowEdges = useMemo(
    () => withSceneArrows(wireEdges, sceneIds, t.toile.prepares, setupLetterMap, t.toile.leadsTo),
    [wireEdges, sceneIds, t.toile.prepares, setupLetterMap, t.toile.leadsTo],
  );
  const shownEdges = useMemo(() => {
    if (!story || story.edges.length === 0) return arrowEdges;
    const choices = story.edges.map((e) => {
      const off = hidden.has(e.source) || hidden.has(e.target);
      const on = e.id === choiceSel;
      return off || on ? { ...e, ...(off ? { hidden: true } : {}), ...(on ? { selected: true } : {}) } : e;
    });
    return [...wireEdges, ...choices];
  }, [wireEdges, arrowEdges, story, hidden, choiceSel]);
  const chosenChoice = useMemo(() => {
    const at = choiceSel ? readChoiceEdgeId(choiceSel) : null;
    return at && story ? (story.graph.find((e) => e.from === at.from && e.index === at.index) ?? null) : null;
  }, [choiceSel, story]);
  // L'étiquette en pilule d'une flèche (FloatingEdge) est du HTML posé au-dessus du fil : son clic arrive ici.
  useEffect(() => {
    const pick = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (isChoiceEdgeId(id)) setChoiceSel(id);
    };
    window.addEventListener(EDGE_PILL_EVENT, pick);
    return () => window.removeEventListener(EDGE_PILL_EVENT, pick);
  }, []);
  // Un choix retiré ailleurs (texte, annulation) : son bandeau se ferme.
  useEffect(() => {
    if (choiceSel && !chosenChoice) setChoiceSel(null);
  }, [choiceSel, chosenChoice]);
  // « Ajouter un choix vers… », « Nouvelle scène après celle-ci », « Fin » : menu ⋯ d'une carte Scène.
  const [picking, setPicking] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const { kind, id } = (e as CustomEvent<StoryChoiceAsk>).detail;
      const store = useCosmos.getState();
      if (kind === "pick") setPicking(id);
      else if (kind === "end") store.addChoiceTo(id, END_TARGET);
      else store.addSceneAfter(id);
    };
    window.addEventListener(STORY_CHOICE_EVENT, on);
    return () => window.removeEventListener(STORY_CHOICE_EVENT, on);
  }, []);
  const isStoryScene = (id: string | null | undefined) => !!id && !!story?.scenes.some((sc) => sc.id === id);
  const canUndo = useCosmos((s) => s.past.length > 0);
  const canRedo = useCosmos((s) => s.future.length > 0);
  const { screenToFlowPosition, fitView, getViewport, setViewport, setCenter, getInternalNode } = useReactFlow();
  // Carte à montrer dès l'ouverture du canevas : lue une fois, au montage.
  const [arrivedFor] = useState(() => !!useCosmos.getState().focusId);
  const wrapper = useRef<HTMLDivElement>(null);
  // À l'ouverture d'un projet : la silhouette des cartes, puis leur contenu (motion.css).
  const [opening, setOpening] = useState(() => !cardsShown);
  useEffect(() => {
    cardsShown = true;
    const timer = window.setTimeout(() => setOpening(false), OPENING_MS);
    return () => {
      window.clearTimeout(timer);
      if (useCosmos.getState().screen !== "project") cardsShown = false;
    };
  }, []);
  // Molette et trackpad : un seul gestionnaire (canvasWheel.ts). Pincement = zoom, même sur une carte ;
  // glissement à deux doigts = déplacement, sauf dans un contenu qui défile vraiment.
  useEffect(() => {
    const root = wrapper.current;
    if (!root) return;
    return attachCanvasWheel({
      root,
      getViewport,
      setViewport: (vp) => void setViewport(vp),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      // Réglage de l'appareil (Réglages) : la molette déplace (par défaut) ou zoome, comme avant.
      mode: () => useSettings.getState().wheelMode,
    });
  }, [getViewport, setViewport]);
  const [labelEditor, setLabelEditor] = useState<LabelEditor | null>(null);
  const edgeCountBeforeConnect = useRef(0);
  const touch = isTouch();
  const theme = useSettings((s) => s.theme);
  // Mode « Sélection » : glisser sur le canevas entoure des cartes au lieu de déplacer la vue (chemin du doigt).
  const [selecting, setSelecting] = useState(false);
  const selectedCards = nodes.filter((n) => n.selected).length;
  const selectedFrames = frames.filter((f) => f.selected).length;

  // Zone Recherche demandée (bouton ou nouvelle source) : on la cadre.
  const focusFrame = useCosmos((s) => s.focusFrame);
  useEffect(() => {
    if (!focusFrame) return;
    const timer = setTimeout(() => {
      fitView({ nodes: [{ id: focusFrame }], duration: 400, maxZoom: 1, padding: 0.15 });
      useCosmos.getState().clearFocusFrame();
    }, 60);
    return () => clearTimeout(timer);
  }, [focusFrame, fitView]);

  // Après « Organiser le canevas » : on cadre tout le projet. Seulement pour une demande arrivée canevas
  // ouvert : la dernière demande reste dans le store, et la rejouer au retour sur le canevas défaisait le
  // centrage sur une carte (« Voir sur le canevas » depuis le Séquencier).
  const fitRequest = useCosmos((s) => s.fitRequest);
  const [fitAtMount] = useState(fitRequest);
  useEffect(() => {
    if (!fitRequest || fitRequest === fitAtMount) return;
    const timer = setTimeout(() => fitView({ padding: 0.12, duration: 500 }), 60);
    return () => clearTimeout(timer);
  }, [fitRequest, fitView]);

  // Carte demandée (recherche, Bible, « Voir sur le canevas ») : la toile se centre sur elle et s'en approche
  // (100 %, ou le zoom en cours s'il est plus fort : on ne recule jamais pour montrer une carte).
  // En arrivant d'une autre vue, les cartes ne sont pas encore mesurées : on attend quelques images.
  useEffect(() => {
    if (!focusId) return;
    let frame = 0;
    let tries = 0;
    const center = () => {
      const node = getInternalNode(focusId);
      if (!node) return setView("toile", null);
      const w = node.measured.width ?? 0;
      const h = node.measured.height ?? 0;
      if ((!w || !h) && tries++ < 20) {
        frame = requestAnimationFrame(center);
        return;
      }
      const { x, y } = node.internals.positionAbsolute;
      // Gros canevas : un saut, sans animation. Safari (app Mac) redessinait toutes les cartes à chaque image
      // du zoom, en même temps que l'estompage de la mise en avant, et pouvait manquer de mémoire.
      const large = useCosmos.getState().nodes.length > LARGE_CANVAS;
      void setCenter(x + w / 2, y + h / 2, { zoom: Math.max(REVEAL_ZOOM, getViewport().zoom), duration: large ? 0 : 400 });
      setView("toile", null);
    };
    frame = requestAnimationFrame(center);
    return () => cancelAnimationFrame(frame);
  }, [focusId, getInternalNode, getViewport, setCenter, setView]);

  const createAt = (clientX: number, clientY: number) => {
    lastCreated.current = Date.now();
    const pos = screenToFlowPosition({ x: clientX, y: clientY });
    addCard({ x: pos.x - 20, y: pos.y - 20 }); // la carte prend le focus elle-même
  };

  // Dépôt sur le canevas : chaque fichier devient une carte adaptée (PDF : Document, image : Image, .md ou
  // .txt : la carte qu'il annonce), là où on l'a lâché. Un seul fichier lâché sur une carte vide la remplit
  // (une image sur n'importe quelle carte devient son image). Un lien ou un texte venu d'un navigateur :
  // une carte Lien, Image, Scène ou Idée selon ce qu'il contient (une seule).
  const onDrop = async (e: React.DragEvent) => {
    const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    const files = [...e.dataTransfer.files];
    if (files.some(isIncomingFile)) {
      e.preventDefault();
      const target = (e.target as HTMLElement).closest(".react-flow__node-card")?.getAttribute("data-id") ?? undefined;
      await addIncomingFiles(files, at, target);
      return;
    }
    // Une image glissée depuis une page web (sans fichier) : son adresse, pour en faire une carte Image.
    const html = e.dataTransfer.getData("text/html");
    const picture = html.replace(/<[^>]*>/g, "").trim() ? null : html.match(/<img[^>]+src=["'](https?:[^"']+)["']/i)?.[1];
    const link = e.dataTransfer.getData("text/uri-list").split("\n").find((l) => l && !l.startsWith("#"));
    const text = picture?.replace(/&amp;/g, "&") || link?.trim() || e.dataTransfer.getData("text/plain");
    if (text && clipFromText(text)) {
      e.preventDefault();
      useCosmos.getState().addResearchClip(text, at, !!picture && text === picture.replace(/&amp;/g, "&"));
    }
  };

  const isPane = (target: EventTarget | null) =>
    target instanceof HTMLElement && target.classList.contains("react-flow__pane");

  // Dernière carte créée (heure) : au doigt, toucher « + » puis un type du menu fait deux tapes de suite, que le
  // navigateur peut rendre en double-clic sur le fond (le menu a disparu entre-temps) : une seconde carte naissait.
  const lastCreated = useRef(0);
  const onDoubleClick = (e: ReactMouseEvent) => {
    if (!isPane(e.target) || useCosmos.getState().dialog || Date.now() - lastCreated.current < 700) return;
    createAt(e.clientX, e.clientY);
  };

  // Bouton « + » et touche N : nouvelle carte au centre de l'écran (le store la décale si la place est prise).
  const createInCenter = () => {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect) return;
    createAt(rect.left + rect.width / 2 - 100, rect.top + rect.height / 2 - 60);
  };

  // Nouveau cadre : autour des cartes sélectionnées, sinon au centre de l'écran.
  const createFrame = () => {
    const rect = wrapper.current?.getBoundingClientRect();
    if (!rect) return;
    addFrame(screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }));
  };

  // Menu Canevas du Mac (1.11.1) : les mêmes gestes que le bouton « + » et le bouton Cadre.
  useCommand("new-card", () => createInCenterRef.current());
  useCommand("new-frame", () => createFrameRef.current());

  // Raccourcis clavier : N (carte) et C (cadre), hors d'un champ ou d'une carte en cours d'écriture.
  // Menu « Nouvelle carte » : au centre de la vue, comme le bouton.
  const centerAt = () => {
    const rect = wrapper.current?.getBoundingClientRect();
    return rect ? screenToFlowPosition({ x: rect.left + rect.width / 2 - 120, y: rect.top + rect.height / 2 - 120 }) : undefined;
  };
  const createKind = (type: CardType) => {
    const store = useCosmos.getState();
    if (type === "idee") createInCenter();
    // Image : la fenêtre Photos, qui propose aussi une image de l'appareil. Document : le choix d'un PDF.
    else if (type === "image") store.openPhotos({ kind: "canvas", at: centerAt() });
    else if (type === "document") void store.pickDocument(undefined, centerAt());
    else {
      const at = centerAt();
      lastCreated.current = Date.now();
      if (at) store.addCard(at, type); // la carte prend le focus de son titre
    }
  };

  // Centre de la vue pour « Du vrac aux cartes », ouvert depuis la barre du haut.
  useEffect(() => {
    setCanvasCenter(() => {
      const rect = wrapper.current?.getBoundingClientRect();
      return rect ? screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : undefined;
    });
    return () => setCanvasCenter(null);
  }, [screenToFlowPosition]);
  // Choix du menu du clic droit (#146) : tout se pose au point du clic.
  const paneMenuItems = (x: number, y: number): PaneMenuItem[] => {
    const store = useCosmos.getState();
    const at = screenToFlowPosition({ x, y });
    const typed = (type: CardType): PaneMenuItem => ({
      label: fmt(t.toile.paneMenu.createType, { type: vocabTypes[type].label }),
      onSelect: () => {
        lastCreated.current = Date.now();
        useCosmos.getState().addCard({ x: at.x - 20, y: at.y - 20 }, type);
      },
    });
    const items: PaneMenuItem[] = [
      { label: t.toile.paneMenu.newHere, hint: "N", onSelect: () => createAt(x, y) },
      typed("scene"),
      typed("personnage"),
      typed("lieu"),
      typed("intrigue"),
    ];
    if (store.cardCopy) items.push({ label: t.toile.paneMenu.paste, rule: true, onSelect: () => useCosmos.getState().pasteCards(at) });
    items.push(
      { label: t.toile.addFrame, hint: "C", rule: !store.cardCopy, onSelect: () => addFrame(at) },
      { label: t.organize.button, onSelect: () => useCosmos.getState().organizeCanvas() },
      { label: t.toile.paneMenu.fit, onSelect: () => void fitView({ padding: 0.12, duration: 500 }) },
    );
    return items;
  };

  const createInCenterRef = useRef(createInCenter);
  createInCenterRef.current = createInCenter;
  const createFrameRef = useRef(createFrame);
  createFrameRef.current = createFrame;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.isComposing) return;
      const target = eventElement(e);
      if (target?.closest(EDITABLE)) return;
      // Une fenêtre ouverte (du store, ou un <dialog> natif) : ses touches lui sont destinées, le canevas
      // derrière ne réagit pas (Cmd/Ctrl + A sélectionnait, Cmd/Ctrl + D dupliquait des cartes cachées).
      if (useCosmos.getState().dialog || document.querySelector("dialog[open]")) return;
      // Alt + flèche droite ou gauche : élargir ou rétrécir les cartes sélectionnées.
      if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        const { nodes: all, resizeCard } = useCosmos.getState();
        const chosen = all.filter((n) => n.selected);
        if (chosen.length === 0) return;
        e.preventDefault();
        for (const n of chosen) resizeCard(n.id, e.key === "ArrowRight" ? 40 : -40);
        return;
      }
      // Ctrl ou Cmd + D : les cartes choisies sont dupliquées à côté (comme « Dupliquer » du menu ⋯).
      if (key === "d" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        const ids = chosenCards(target);
        if (ids.length === 0) return;
        e.preventDefault();
        useCosmos.getState().duplicateCards(ids);
        return;
      }
      // Ctrl ou Cmd + A : toutes les cartes et tous les cadres. Échap : plus rien de sélectionné.
      if (key === "a" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        useCosmos.getState().selectAll();
        return;
      }
      // Cmd/Ctrl + Entrée : la carte choisie s'ouvre en grand (dans son texte, Cmd/Ctrl + Entrée reste un saut de ligne).
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
        const chosen = useCosmos.getState().nodes.filter((n) => n.selected);
        if (chosen.length === 1) {
          e.preventDefault();
          expandCard(chosen[0].id);
        }
        return;
      }
      if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const { nodes: all, frames: boxesNow, clearSelection, spotlightId: lit, setSpotlight, cardMenu, setCardMenu, wiresShown: following, clearCardWires } = useCosmos.getState();
        const chosen = all.some((n) => n.selected) || boxesNow.some((b) => b.selected);
        // Rien d'autre à fermer : Échap ne suit plus aucun fil (les cartes estompées reviennent, #81).
        if (!cardMenu && !lit && !chosen && following.length > 0) clearCardWires();
        if (!cardMenu && !lit && !chosen) useCosmos.getState().focusSetups(null);
        if (cardMenu) setCardMenu(null);
        if (lit) setSpotlight(null);
        if (chosen) clearSelection();
        setSelecting(false);
        return;
      }
      // N et C : la fenêtre ouverte a déjà été écartée plus haut (le « n » de « tu viens » tapé dans une carte
      // agrandie dont le champ n'avait pas encore le focus créait une carte Idée).
      if ((key !== "n" && key !== "c") || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      e.preventDefault();
      if (key === "n") createInCenterRef.current();
      else createFrameRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Dernière position du pointeur sur le canevas : un collage y pose sa carte (sinon, au centre de la vue).
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const pasteAt = () => {
    const rect = wrapper.current?.getBoundingClientRect();
    const p = pointer.current;
    const inside = p && rect && p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
    if (inside) return screenToFlowPosition(p);
    return rect ? screenToFlowPosition({ x: rect.left + rect.width / 2 - 120, y: rect.top + rect.height / 2 - 75 }) : undefined;
  };
  const pasteAtRef = useRef(pasteAt);
  pasteAtRef.current = pasteAt;

  // Copier hors d'un champ, sans texte sélectionné : les cartes choisies (ou celle qui a le focus) sont copiées.
  // Le presse-papiers du système reçoit leur texte lisible ; un collage sur le canevas recrée les cartes.
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const target = eventElement(e);
      if (target?.closest(EDITABLE)) return;
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed && selection.toString().trim()) return;
      const ids = chosenCards(target as HTMLElement | null);
      if (ids.length === 0 || !e.clipboardData) return;
      const text = useCosmos.getState().copyCards(ids);
      if (!text) return;
      e.preventDefault();
      e.clipboardData.setData("text/plain", text);
    };
    window.addEventListener("copy", onCopy);
    return () => window.removeEventListener("copy", onCopy);
  }, []);

  // Coller hors d'un champ : un lien, un texte ou une image devient une carte Lien, Extrait ou Image, là où l'on est.
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const target = eventElement(e);
      if (target?.closest(EDITABLE)) return;
      const data = e.clipboardData;
      if (!data) return;
      const store = useCosmos.getState();
      const at = pasteAtRef.current();
      const files = [...data.files];
      if (files.some(isIncomingFile)) {
        e.preventDefault();
        await addIncomingFiles(files, at);
        return;
      }
      const text = data.getData("text/plain");
      // Cartes copiées dans MondoWrite : on les recrée (là où est le pointeur), avec leurs fils.
      if (isCardCopy(store.cardCopy, text)) {
        e.preventDefault();
        store.pasteCards(at);
        return;
      }
      // Collé sur une carte (elle a le focus : sa vignette, son aperçu, ses boutons) : le texte va dans cette
      // carte, jamais dans une nouvelle.
      const onCard = target?.closest(".react-flow__node")?.getAttribute("data-id");
      if (onCard && store.nodes.some((n) => n.id === onCard) && text.trim()) {
        e.preventDefault();
        store.pasteIntoCard(onCard, text);
        return;
      }
      if (!clipFromText(text)) return;
      e.preventDefault();
      store.addResearchClip(text, at);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  // Appui long sur une carte, ou dans un cadre libre (doigt, stylet ou souris) : elle est sélectionnée et « soulevée » (ombre portée)
  // pour être déplacée ; on peut enchaîner en la faisant glisser sans lever le doigt. L'appui long ne crée
  // plus de carte sur la toile : trop de cartes naissaient par erreur (création : double-clic, clic droit,
  // bouton « Nouvelle carte » ou touche N). Au relâchement, le navigateur émule mousedown/click sous le doigt :
  // on les avale un court instant, sinon ils ouvriraient un menu ou changeraient la sélection.
  useEffect(() => {
    const el = wrapper.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number; id: string; frame: boolean } | null = null;
    let fired = false;
    let swallowUntil = 0;
    // Carte soulevée en cours de déplacement (nous la déplaçons nous-mêmes : le texte de la carte est « nodrag »).
    // Un cadre libre se soulève de même (par son en-tête ou un endroit vide de son intérieur) et emmène ses cartes.
    let moving: { id: string; x: number; y: number; frame: boolean } | null = null;
    const movable = (id: string, frame: boolean) => {
      const store = useCosmos.getState();
      return frame ? store.frames.find((f) => f.id === id && f.data.locked !== true) : store.nodes.find((n) => n.id === id);
    };
    /** Cadre libre le plus petit sous le point (l'intérieur d'un cadre ne reçoit pas le pointeur : on le cherche). */
    const frameAt = (x: number, y: number) => {
      const p = screenToFlowPosition({ x, y });
      let best: { id: string; area: number } | null = null;
      for (const f of useCosmos.getState().frames) {
        if (f.data.locked === true || f.hidden) continue;
        const b = frameBox(f);
        if (p.x < b.x || p.y < b.y || p.x > b.x + b.width || p.y > b.y + b.height) continue;
        if (!best || b.width * b.height < best.area) best = { id: f.id, area: b.width * b.height };
      }
      return best?.id ?? null;
    };
    const endMove = () => {
      if (!moving) return;
      const c = movable(moving.id, moving.frame);
      if (c) useCosmos.getState().onNodesChange([{ type: "position", id: c.id, position: c.position, dragging: false }]);
      moving = null;
    };
    const cancel = () => {
      clearTimeout(timer);
      start = null;
    };
    const down = (e: PointerEvent) => {
      fired = false;
      endMove();
      if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      const target = e.target instanceof Element ? e.target : null;
      const node = target?.closest<HTMLElement>(".react-flow__node-card");
      if (target?.closest("input, select, button, a, textarea, .react-flow__handle, .card-resize, .react-flow__resize-control, .react-flow__edge, .react-flow__edgelabel-renderer, .canvas-dock")) return;
      if (!node) {
        // Cadre : un endroit vide de son intérieur (son en-tête se tire déjà directement, par React Flow).
        if (!target?.closest(".react-flow__pane")) return;
        const frameId = frameAt(e.clientX, e.clientY);
        if (!frameId || !movable(frameId, true)) return;
        if (useLifted.getState().id === frameId && useCosmos.getState().frames.some((f) => f.id === frameId && f.selected)) {
          moving = { id: frameId, x: e.clientX, y: e.clientY, frame: true };
          e.preventDefault();
          return;
        }
        start = { x: e.clientX, y: e.clientY, id: frameId, frame: true };
        timer = setTimeout(lift, LONG_PRESS_MS);
        return;
      }
      // Ni les boutons ni les poignées ; un texte que l'on est en train d'écrire garde son appui long (loupe, sélection).
      // Carte déjà soulevée : on la déplace tout de suite, depuis n'importe quel point (texte compris).
      if (useLifted.getState().id === node.getAttribute("data-id") && node.classList.contains("selected")) {
        moving = { id: node.getAttribute("data-id")!, x: e.clientX, y: e.clientY, frame: false };
        e.preventDefault();
        return;
      }
      const field = target?.closest("textarea, [contenteditable='true']");
      if (field && (field === document.activeElement || field.contains(document.activeElement))) return;
      const id = node.getAttribute("data-id");
      if (!id) return;
      start = { x: e.clientX, y: e.clientY, id, frame: false };
      timer = setTimeout(lift, LONG_PRESS_MS);
    };
    const lift = () => {
      if (!start) return;
      fired = true;
      navigator.vibrate?.(10);
      const { id, frame } = start;
      const store = useCosmos.getState();
      useCosmos.setState({
        nodes: store.nodes.map((n) => (n.selected === (!frame && n.id === id) ? n : { ...n, selected: !frame && n.id === id })),
        frames: store.frames.map((f) => (f.selected === (frame && f.id === id) ? f : { ...f, selected: frame && f.id === id })),
      });
      useLifted.getState().set(id);
      moving = { id, x: start.x, y: start.y, frame };
      start = null;
    };
    const move = (e: PointerEvent) => {
      if (moving) {
        const zoom = getViewport().zoom || 1;
        const dx = (e.clientX - moving.x) / zoom;
        const dy = (e.clientY - moving.y) / zoom;
        moving.x = e.clientX;
        moving.y = e.clientY;
        const c = movable(moving.id, moving.frame);
        if (c && (dx || dy)) {
          useCosmos.getState().onNodesChange([{ type: "position", id: c.id, position: { x: c.position.x + dx, y: c.position.y + dy }, dragging: true }]);
        }
        if (e.cancelable) e.preventDefault();
        // Cadre tiré depuis la toile : en mode Sélection, la toile tracerait aussi un rectangle.
        if (moving.frame) e.stopPropagation();
        return;
      }
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > LONG_PRESS_TOLERANCE) cancel();
    };
    const touchEnd = (e: TouchEvent) => {
      if (fired) {
        if (e.cancelable) e.preventDefault();
        swallowUntil = Date.now() + 400;
      }
      fired = false;
    };
    const swallow = (e: Event) => {
      if (Date.now() < swallowUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const ghostEvents = ["mousedown", "mouseup", "click"] as const;
    ghostEvents.forEach((t) => window.addEventListener(t, swallow, true));
    // Phase de capture : la toile (d3-zoom) stoppe la propagation des événements tactiles.
    el.addEventListener("pointerdown", down, true);
    el.addEventListener("pointermove", move, true);
    const up = () => {
      // Souris : le clic qui suit le relâchement tomberait sur la toile et ôterait la sélection du cadre soulevé.
      if (fired) swallowUntil = Date.now() + 400;
      cancel();
      endMove();
    };
    // Pas de focus ni de sélection de texte pendant qu'on déplace la carte.
    const noFocus = (e: Event) => {
      if (moving) e.preventDefault();
    };
    el.addEventListener("mousedown", noFocus, true);
    // Cadre soulevé depuis son intérieur : le pointeur est sur la toile, que d3-zoom ferait défiler en même temps.
    const noPan = (e: Event) => {
      if (!moving?.frame) return;
      // d3-zoom écoute aussi la fenêtre en phase de capture (souris) : il faut arrêter les écouteurs suivants.
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
    };
    window.addEventListener("mousemove", noPan, true);
    window.addEventListener("touchmove", noPan, { capture: true, passive: false });
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    el.addEventListener("touchend", touchEnd, { capture: true, passive: false });
    return () => {
      cancel();
      el.removeEventListener("pointerdown", down, true);
      el.removeEventListener("pointermove", move, true);
      el.removeEventListener("mousedown", noFocus, true);
      window.removeEventListener("mousemove", noPan, true);
      window.removeEventListener("touchmove", noPan, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      el.removeEventListener("touchend", touchEnd, true);
      ghostEvents.forEach((t) => window.removeEventListener(t, swallow, true));
    };
  }, []);

  const openLabelEditor = (edge: Edge, x: number, y: number) => {
    const rect = wrapper.current?.getBoundingClientRect();
    // L'étiquette enregistrée, jamais celle affichée (une préparation montre « prépare A » sans en avoir).
    const saved = useCosmos.getState().edges.find((e) => e.id === edge.id) ?? edge;
    setLabelEditor({ edgeId: edge.id, x: x - (rect?.left ?? 0), y: y - (rect?.top ?? 0), value: String(saved.label ?? "") });
  };

  // Le filtre actif, en mots : les types masqués, la carte dont on ne voit que le voisinage.
  const filterSummary = [
    filter.types.length === 1 ? t.filter.typesOne : filter.types.length > 1 ? fmt(t.filter.typesMany, { n: filter.types.length }) : "",
    filter.card ? fmt(t.filter.card, { title: nodes.find((n) => n.id === filter.card)?.data.title.trim() || t.bible.untitled }) : "",
    filter.pov ? fmt(t.filter.pov, { name: nodes.find((n) => n.id === filter.pov)?.data.title.trim() || t.bible.untitled }) : "",
    filter.setups ? t.filter.setups : "",
  ]
    .filter(Boolean)
    .join(" · ");

  // Au doigt (iPad), toucher « Délier » retire le focus du champ avant le clic : le blur refermait l'éditeur et
  // le bouton disparaissait avant de recevoir son clic. On note l'appui et le blur l'attend.
  const unlinkPressed = useRef(false);
  const commitLabel = () => {
    if (unlinkPressed.current) return;
    if (labelEditor) renameLink(labelEditor.edgeId, labelEditor.value.trim());
    setLabelEditor(null);
  };
  // Le focus passe du champ au choix « prépare » (ou l'inverse) : l'étiquette s'enregistre, l'éditeur reste ouvert.
  const blurLabel = (e: React.FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.parentElement?.contains(next)) {
      if (labelEditor) renameLink(labelEditor.edgeId, labelEditor.value.trim());
      return;
    }
    commitLabel();
  };
  // Les deux scènes d'un fil dans l'ordre du récit (celle qui vient d'abord prépare, d'ordinaire).
  const storyFirst = (pair: [string, string]): [string, string] => {
    const st = useCosmos.getState();
    const order = junctionOrder(st.kind, st.nodes, st.plan, st.screenplay);
    const rank = (id: string) => {
      const i = order.indexOf(id);
      return i < 0 ? Number.MAX_SAFE_INTEGER : i;
    };
    return rank(pair[1]) < rank(pair[0]) ? [pair[1], pair[0]] : pair;
  };
  // Préparer et payer (#119) : un fil entre deux scènes d'un roman ou d'un scénario peut dire laquelle prépare l'autre.
  const setupEdge = labelEditor && !story ? edges.find((e) => e.id === labelEditor.edgeId) : undefined;
  const setupEnds =
    setupEdge && sceneIds.has(setupEdge.source) && sceneIds.has(setupEdge.target)
      ? storyFirst([setupEdge.source, setupEdge.target]).map((id) => {
          const node = nodes.find((n) => n.id === id);
          return { id, title: String((node?.data as CardData | undefined)?.title ?? "").trim() || t.manuscript.untitled };
        })
      : null;
  // L'autre sens n'est proposé que s'il est déjà choisi (Bible, ou scènes inversées depuis) : il se choisit dans la Bible.
  const setupReversed = !!(setupEnds && setupEdge && setupOf(setupEdge) === setupEnds[1].id);
  // « Entraîne » (#176) : même règle, l'autre sens seulement s'il est déjà choisi.
  const causeReversed = !!(setupEnds && setupEdge && causeOf(setupEdge) === setupEnds[1].id);
  const orderValue = setupEdge ? (setupOf(setupEdge) ? `setup:${setupOf(setupEdge)}` : causeOf(setupEdge) ? `cause:${causeOf(setupEdge)}` : "") : "";

  const historyButtons = (
    <>
      <button type="button" className="icon-button" disabled={!canUndo} aria-label={t.toile.undo} title={t.toile.undoHint} onClick={undo}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 14L4 9l5-5" />
          <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
        </svg>
      </button>
      <button type="button" className="icon-button" disabled={!canRedo} aria-label={t.toile.redo} title={t.toile.redoHint} onClick={redo}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 14l5-5-5-5" />
          <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
        </svg>
      </button>
    </>
  );
  return (
    <div
      className={`toile${selectedCards + selectedFrames > 1 ? " has-multi" : ""}${spotlightId ? " has-spotlight" : ""}${nodes.length > LARGE_CANVAS ? " is-large" : opening ? " is-opening" : ""}`}
      ref={wrapper}
      onDoubleClick={onDoubleClick}
      onPointerMove={(e) => {
        pointer.current = { x: e.clientX, y: e.clientY };
      }}
      onDragOver={(e) => {
        const types = e.dataTransfer.types;
        if (!types.includes("Files") && !types.includes("text/uri-list") && !types.includes("text/plain")) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDrop={onDrop}
    >
      <ReactFlow
        nodes={allNodes}
        // Projet partagé (#131) : un coauteur réorganise, les cartes ne se déplacent pas ici le temps qu'il finisse.
        nodesDraggable={!structureHeld}
        edges={shownEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={(changes) => {
          // Flèches de choix : choisies ici, retirées du bloc de choix de leur scène ; le reste va aux fils.
          const wires = changes.filter((c) => !("id" in c) || !isChoiceEdgeId(c.id));
          const removed: { from: string; index: number }[] = [];
          for (const c of changes) {
            if (!("id" in c) || !isChoiceEdgeId(c.id)) continue;
            if (c.type === "select") setChoiceSel((cur) => (c.selected ? c.id : cur === c.id ? null : cur));
            else if (c.type === "remove") {
              // Suppr sur une carte Scène : React Flow retire d'abord ses flèches. La scène part à la corbeille, ses
              // choix et ceux qui y mènent restent écrits (le vérificateur les signale), comme son texte.
              const edge = story?.edges.find((e) => e.id === c.id);
              const goes = useCosmos.getState().nodes.some((n) => n.selected && (n.id === edge?.source || n.id === edge?.target));
              const at = readChoiceEdgeId(c.id);
              if (at && !goes) removed.push(at);
            }
          }
          // Du plus haut rang au plus bas : retirer un choix ne décale pas ceux qui restent à retirer.
          removed.sort((a, b) => b.index - a.index);
          for (const at of removed) useCosmos.getState().editChoiceAt(at.from, at.index, null);
          if (removed.length) setChoiceSel(null);
          if (wires.length) onEdgesChange(wires);
        }}
        onConnectStart={() => (edgeCountBeforeConnect.current = useCosmos.getState().edges.length)}
        // Roman interactif : entre deux scènes de l'histoire, une flèche tirée est un choix, jamais un fil.
        onConnect={(c) => {
          if (c.source && c.target && c.source !== c.target && isStoryScene(c.source) && isStoryScene(c.target)) useCosmos.getState().addChoiceTo(c.source, c.target);
          else onConnect(c);
        }}
        // Un clic sur le fond rend tout le canevas : fin de la mise en avant, menu de carte fermé.
        onPaneClick={() => {
          const s = useCosmos.getState();
          if (s.spotlightId) s.setSpotlight(null);
          if (s.cardMenu) s.setCardMenu(null);
          setChoiceSel(null);
        }}
        // Double-clic sur une carte, hors de son titre et de son texte (#139) : elle s'ouvre en grand, la même fenêtre
        // pour tous les types (texte, fiche, liens), comme une scène. Dans le texte, le double-clic choisit un mot.
        onNodeDoubleClick={(event, node) => {
          if (node.type !== "card") return;
          const target = event.target as HTMLElement;
          if (target.closest(".card-title, .card-body:not(.is-scene), textarea, input, button, a, [contenteditable=true], .card-links")) return;
          expandCard(node.id);
        }}
        // Clic droit sur une carte, hors de son texte (le menu du navigateur y reste, pour l'orthographe) : son menu.
        onNodeContextMenu={(event, node) => {
          if (node.type !== "card" || (event.target as HTMLElement).closest(".card-body, .card-title")) return;
          event.preventDefault();
          useCosmos.getState().setCardMenu(node.id);
        }}
        // Clic droit sur le canevas : un menu (#146), dont le premier choix crée une carte à cet endroit. Il créait
        // la carte d'un seul geste, et ceux qui attendent un menu au clic droit en créaient sans le vouloir.
        onPaneContextMenu={(event) => {
          event.preventDefault();
          setPaneMenu({ x: event.clientX, y: event.clientY });
        }}
        onConnectEnd={(event, state) => {
          // Roman interactif : une flèche partie d'une scène et lâchée dans le vide crée la scène suivante et son choix.
          if (!state.isValid && !state.toNode && state.fromNode && isStoryScene(state.fromNode.id)) {
            const p = "changedTouches" in event ? event.changedTouches[0] : event;
            const at = screenToFlowPosition({ x: p.clientX, y: p.clientY });
            useCosmos.getState().addSceneAfter(state.fromNode.id, { x: at.x, y: at.y - 40 });
            return;
          }
          // Roman et scénario : un fil parti d'une carte Scène et lâché dans le vide crée la scène suivante, déjà reliée.
          if (!story && !state.isValid && !state.toNode && state.fromNode && sceneIds.has(state.fromNode.id)) {
            const p = "changedTouches" in event ? event.changedTouches[0] : event;
            const at = screenToFlowPosition({ x: p.clientX, y: p.clientY });
            useCosmos.getState().addLinkedScene(state.fromNode.id, { x: at.x, y: at.y - 40 });
            return;
          }
          // Un fil vient d'être créé : on propose tout de suite de l'étiqueter.
          const all = useCosmos.getState().edges;
          if (all.length > edgeCountBeforeConnect.current) {
            const p = "changedTouches" in event ? event.changedTouches[0] : event;
            openLabelEditor(all[all.length - 1], p.clientX, p.clientY);
          }
        }}
        onEdgeDoubleClick={(e, edge) => {
          e.stopPropagation();
          if (isChoiceEdgeId(edge.id)) setChoiceSel(edge.id);
          else openLabelEditor(edge, e.clientX, e.clientY);
        }}
        // Un clic (ou un appui) sur un fil ouvre son étiquette et le bouton « Délier » ; sur un choix, son bandeau.
        onEdgeClick={(e, edge) => (isChoiceEdgeId(edge.id) ? setChoiceSel(edge.id) : openLabelEditor(edge, e.clientX, e.clientY))}
        colorMode={theme}
        connectionMode={ConnectionMode.Loose}
        zoomOnDoubleClick={false}
        // Sélection multiple : Maj + glisser entoure (ou glisser seul en mode Sélection), Ctrl ou Cmd + clic ajoute.
        selectionOnDrag={selecting}
        panOnDrag={!selecting}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={["Meta", "Control"]}
        deleteKeyCode={["Delete", "Backspace"]}
        minZoom={MIN_ZOOM}
        maxZoom={MAX_ZOOM}
        // Arrivée pour montrer une carte (Bible, Plan, recherche depuis une autre vue) : pas de « tout voir »
        // initial, qui passait après le centrage sur un gros projet (toutes les cartes mesurées plus tard).
        fitView={!arrivedFor}
        fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
        defaultEdgeOptions={{
          type: "floating",
          // Zone de toucher plus large autour du fil (20 px par défaut) : à l'index, le fil est trop fin.
          interactionWidth: 32,
          // Variables CSS : les fils suivent le mode clair/sombre.
          style: { stroke: "var(--edge)", strokeWidth: 1.6 },
          labelBgPadding: [8, 4],
          labelBgBorderRadius: 999,
          labelStyle: { fill: "var(--accent-ink)", fontWeight: 500, fontSize: 12 },
          labelBgStyle: { fill: "var(--surface)", stroke: "var(--line-2)" },
        }}
        proOptions={{ hideAttribution: false }}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} />
        <FrameLabels hidden={hiddenFrameIds} />
        <Controls showInteractive={false} position="bottom-right" />
        {chosenChoice && (
          <Panel position="bottom-center" className="choice-map-edge">
            <EdgeEditor key={choiceSel} edge={chosenChoice} onDone={() => setChoiceSel(null)} />
          </Panel>
        )}
        <MiniMap
          position="top-right"
          pannable
          zoomable
          // Classe plutôt que couleur : la teinte vient du CSS (clair/sombre).
          nodeClassName={(n) => (n.type === "frame" ? "minimap-frame" : `minimap-node type-${(n.data as CardData).type}`)}
        />
      </ReactFlow>

      {picking && story && (
        <TargetPicker
          from={picking}
          title={story.scenes.find((sc) => sc.id === picking)?.title.trim() || t.interactive.map.untitled}
          // Numéros du livre-jeu (lot 12), dans leur ordre : ceux qu'on lit sur les cartes.
          scenes={(() => {
            const numbers = projectSections(useCosmos.getState()).numbers;
            return story.scenes
              .map((sc, i) => ({ ...sc, rank: numbers[sc.id] ?? i + 1 }))
              .filter((sc) => sc.id !== picking)
              .sort((a, b) => a.rank - b.rank);
          })()}
          onClose={() => setPicking(null)}
        />
      )}

      {labelEditor && (
        <div className="label-editor" style={{ left: labelEditor.x, top: labelEditor.y }}>
          <input
            autoFocus
            placeholder={t.toile.labelPlaceholder}
            aria-label={t.toile.labelAria}
            value={labelEditor.value}
            onChange={(e) => setLabelEditor({ ...labelEditor, value: e.target.value })}
            onBlur={blurLabel}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitLabel();
              if (e.key === "Escape") setLabelEditor(null);
            }}
          />
          {setupEnds && setupEdge && (
            <select
              className="label-setup"
              aria-label={t.toile.setupAria}
              value={orderValue}
              onChange={(e) => {
                const [kind, id] = e.target.value.split(":");
                const st = useCosmos.getState();
                if (kind === "cause") st.setLinkCause(setupEdge.id, id);
                else st.setLinkSetup(setupEdge.id, kind === "setup" ? id : null);
                // Aucun ordre : « entraîne » part aussi.
                if (!kind) st.setLinkCause(setupEdge.id, null);
              }}
              onBlur={blurLabel}
              onKeyDown={(e) => {
                if (e.key === "Escape") setLabelEditor(null);
              }}
            >
              <option value="">{t.toile.setupNone}</option>
              <option value={`setup:${setupEnds[0].id}`}>{fmt(t.toile.setupOption, { a: setupEnds[0].title, b: setupEnds[1].title })}</option>
              {setupReversed && (
                <option value={`setup:${setupEnds[1].id}`}>{fmt(t.toile.setupOption, { a: setupEnds[1].title, b: setupEnds[0].title })}</option>
              )}
              <option value={`cause:${setupEnds[0].id}`}>{fmt(t.toile.causeOption, { a: setupEnds[0].title, b: setupEnds[1].title })}</option>
              {causeReversed && (
                <option value={`cause:${setupEnds[1].id}`}>{fmt(t.toile.causeOption, { a: setupEnds[1].title, b: setupEnds[0].title })}</option>
              )}
            </select>
          )}
          {/* Délier : le fil part (annulable). Le focus reste dans le champ jusqu'au clic. */}
          <button
            type="button"
            className="label-unlink"
            aria-label={t.toile.unlink}
            title={t.toile.unlink}
            onPointerDown={() => {
              unlinkPressed.current = true;
              setTimeout(() => (unlinkPressed.current = false), 1000);
            }}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              unlinkPressed.current = false;
              useCosmos.getState().removeLink(labelEditor.edgeId);
              setLabelEditor(null);
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M9 7H7a5 5 0 0 0 0 10h2M15 7h2a5 5 0 0 1 3.5 8.5M8 12h3M4 4l16 16" />
            </svg>
            <span>{t.toile.unlinkShort}</span>
          </button>
        </div>
      )}

      {paneMenu && <PaneMenu x={paneMenu.x} y={paneMenu.y} label={t.toile.paneMenu.label} items={paneMenuItems(paneMenu.x, paneMenu.y)} onClose={closePaneMenu} />}

      {/* Une seule rangée en bas à gauche : « Nouvelle carte » puis les outils. Son menu s'ouvre au-dessus. */}
      <div className="canvas-dock">
      <NewCardMenu onCreate={createKind} />

      <div className="history-buttons">
        <button type="button" className="icon-button has-label" aria-label={t.toile.addFrame} title={t.toile.addFrameHint} aria-keyshortcuts="C" onClick={createFrame}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 3.2" aria-hidden="true">
            <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
          </svg>
          <span className="tool-label" aria-hidden="true">{t.toile.frameShort}</span>
        </button>
        <button type="button" className="icon-button has-label" aria-label={t.organize.button} title={t.organize.hint} onClick={() => useCosmos.getState().organizeCanvas()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
            <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
            <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
            <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
          </svg>
          <span className="tool-label" aria-hidden="true">{t.organize.short}</span>
        </button>
        <CanvasFilterMenu />
        <button
          type="button"
          className={`icon-button has-label${hideWires ? " is-on" : ""}`}
          aria-label={t.toile.hideWires}
          aria-pressed={hideWires}
          title={t.toile.hideWiresHint}
          onClick={() => useCosmos.getState().setHideWires(!hideWires)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="5.5" cy="7" r="2.5" />
            <circle cx="18.5" cy="17" r="2.5" />
            <path d="M8 7.5c5 0 3 9 8 9" strokeDasharray={hideWires ? "2 3" : undefined} />
            {hideWires && <path d="M4 20L20 4" />}
          </svg>
          <span className="tool-label" aria-hidden="true">{t.toile.wiresShort}</span>
        </button>
        <InboxMenu />
        <button
          type="button"
          className={`icon-button has-label${selecting ? " is-on" : ""}`}
          aria-label={t.toile.select}
          aria-pressed={selecting}
          title={t.toile.selectHint}
          onClick={() => setSelecting(!selecting)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M4 16v2.5A1.5 1.5 0 0 0 5.5 20H8" />
            <path d="M12 12l8.5 3-3.6 1.4L15.5 20z" />
          </svg>
          <span className="tool-label" aria-hidden="true">{t.toile.selectShort}</span>
        </button>
        {rail ? <InRail slot="actions">{historyButtons}</InRail> : historyButtons}
      </div>
      </div>

      {/* En haut du canevas, l'un sous l'autre : filtre actif, mise en avant, sélection multiple ou aide. */}
      <div className="canvas-top">
      {filterActive(filter) && (
        <div className="filter-banner" role="status">
          <span>{filterSummary}</span>
          <button type="button" className="ghost-button" onClick={() => useCosmos.getState().clearFilter()}>
            {t.filter.showAll}
          </button>
        </div>
      )}
      {/* Suivre les fils (#81) : ce qui est estompé, et le chemin pour tout revoir (souris, doigt, clavier). */}
      {setupFocus && (
        <div className="filter-banner follow-banner" role="status">
          <span>{fmt(t.toile.linksFocus, { title: nodes.find((n) => n.id === setupFocus)?.data.title.trim() || t.manuscript.untitled })}</span>
          <button type="button" className="ghost-button" onClick={() => useCosmos.getState().focusSetups(null)}>
            {t.toile.followClear}
          </button>
        </div>
      )}
      {lit && !setupFocus && (
        <div className="filter-banner follow-banner" role="status">
          <span>{wiresShown.length === 1 ? t.toile.followOne : fmt(t.toile.followMany, { n: wiresShown.length })}</span>
          <button type="button" className="ghost-button" onClick={() => useCosmos.getState().clearCardWires()}>
            {t.toile.followClear}
          </button>
        </div>
      )}
      {spotlightId && <div className="toile-hint is-spotlight">{t.spotlight.hint}</div>}
      {/* Plusieurs cartes choisies : ce qu'on peut en faire d'un coup, aussi au doigt (pas de clavier). */}
      {selectedCards + selectedFrames > 1 && (
        <div className="selection-bar" role="toolbar" aria-label={t.toile.select}>
          <span className="selection-count" aria-live="polite">
            {selectedFrames > 0 ? fmt(t.toile.selectedCountFrames, { n: selectedCards, f: selectedFrames }) : fmt(t.toile.selectedCount, { n: selectedCards })}
          </span>
          {selectedCards > 0 && (
            <button type="button" className="ghost-button" title={t.toile.selectionFrameHint} onClick={createFrame}>
              {t.toile.selectionFrame}
            </button>
          )}
          {selectedCards > 0 && (
            <button
              type="button"
              className="ghost-button"
              title={t.toile.selectionTrashHint}
              onClick={() => {
                const s = useCosmos.getState();
                s.deleteCards(s.nodes.filter((n) => n.selected).map((n) => n.id));
              }}
            >
              {t.toile.selectionTrash}
            </button>
          )}
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              useCosmos.getState().clearSelection();
              setSelecting(false);
            }}
          >
            {t.toile.selectionClear}
          </button>
        </div>
      )}

      <div className="toile-hint" hidden={hintLearned || selectedCards + selectedFrames > 1 || !!spotlightId || filterActive(filter)}>
        {touch ? t.toile.hintTouch : t.toile.hintMouse} · {t.toile.hintLink} · <strong>/</strong> {t.toile.hintTransform}
      </div>
      </div>
    </div>
  );
}
