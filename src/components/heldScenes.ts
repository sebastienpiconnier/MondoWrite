// Scènes réservées par un coauteur (#131, reservations.ts) dans les éditeurs du Manuscrit et du Scénario : en
// lecture seule ici, grisées, avec « Réservée par Camille depuis mardi » en tête. Rien n'entre dans le fichier : des
// décorations, et la frappe, le collage, le dépôt et les touches d'effacement refusés dans la scène.
// Le store refuse aussi d'écrire leur texte (setManuscriptText, setSceneText) : c'est le filet.

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { useCosmos } from "../store";
import { deviceId } from "../projectLock";
import { heldByOthers, type Holder } from "../reservations";
import { fmt, getT } from "../i18n";
import { useSettings } from "../settings";
import { colorOf, initialOf } from "../authors";
import { afterHiddenSynopses } from "../screenplay/editor/hiddenSynopsis";

const key = new PluginKey<{ ranges: Range[]; set: DecorationSet }>("cosmosHeldScenes");

export interface Range {
  id: string;
  from: number;
  to: number;
  /** Fin du bloc qui ouvre la scène (repère du livre, en-tête du scénario) : la mention se pose juste après. */
  head: number;
  holder: Holder;
}

/** Scènes tenues par un coauteur, vues d'ici (vide hors d'un projet partagé). */
const heldNow = (): Map<string, Holder> => {
  const s = useCosmos.getState();
  return s.shared ? heldByOthers(s.reservations, deviceId()) : new Map();
};

/** « mardi », ou la date au-delà d'une semaine. */
export function sinceLabel(since: number, now = Date.now(), lang = useSettings.getState().lang): string {
  const days = (now - since) / 86_400_000;
  if (days < 1 && new Date(since).toDateString() === new Date(now).toDateString()) return getT().reservations.today;
  return new Intl.DateTimeFormat(lang, days < 7 ? { weekday: "long" } : { day: "numeric", month: "long" }).format(since);
}

function rangesOf(doc: PMNode, startOf: (node: PMNode) => string | null | undefined, held: Map<string, Holder>): Range[] {
  if (held.size === 0) return [];
  const out: Range[] = [];
  let open: Range | null = null;
  doc.forEach((node, pos) => {
    const start = startOf(node);
    if (start !== undefined) {
      if (open) out.push(open);
      const holder = start ? held.get(start) : undefined;
      // Scénario : la mention se pose après les synopsis cachés de l'en-tête. Posée entre eux, elle cassait la règle
      // qui les cache (`.sp-sceneHeading + .sp-preserved`) : le synopsis paraissait deux fois (décembre 2026).
      open = start && holder ? { id: start, from: pos, to: pos + node.nodeSize, head: afterHiddenSynopses(doc, pos + node.nodeSize), holder } : null;
      return;
    }
    if (open) open.to = pos + node.nodeSize;
  });
  if (open) out.push(open);
  return out;
}

/** Couleur d'un coauteur (`--pov-N`), lue dans son fichier d'auteur. */
const colorVar = (device: string) => `--author: var(--pov-${colorOf(useCosmos.getState().authors, device)})`;

function decorate(doc: PMNode, ranges: Range[]): DecorationSet {
  if (ranges.length === 0) return DecorationSet.empty;
  const t = getT().reservations;
  const decos: Decoration[] = [];
  for (const r of ranges) {
    const name = r.holder.name || t.someone;
    const text = fmt(t.writing, { name, since: sinceLabel(r.holder.since) });
    const style = colorVar(r.holder.device);
    decos.push(
      Decoration.widget(
        r.head,
        () => {
          // Étiquette de la couleur du coauteur, avec son initiale : on comprend avant de lire.
          const el = document.createElement("div");
          el.className = "held-scene-note";
          el.contentEditable = "false";
          el.setAttribute("style", style);
          const chip = document.createElement("span");
          chip.className = "person-chip";
          chip.setAttribute("aria-hidden", "true");
          chip.textContent = initialOf(name);
          const label = document.createElement("span");
          label.textContent = `${text} ${t.readOnly}`;
          el.append(chip, label);
          return el;
        },
        // Après le synopsis montré sous l'en-tête (#147), qui se pose au même endroit avec side -1.
        { side: 1, key: `held:${r.id}:${text}:${style}` },
      ),
    );
    doc.nodesBetween(r.from, r.to, (node, pos) => {
      if (pos >= r.from && pos + node.nodeSize <= r.to) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: "is-held", style, "data-held": r.id }));
      return false;
    });
  }
  return DecorationSet.create(doc, decos);
}

/** Scènes tenues dans le document (début, fin, qui), pour le filet de la marge. */
export const heldRanges = (state: EditorState): readonly Range[] => key.getState(state)?.ranges ?? [];

/** Événement d'une scène tenue touchée (clic, frappe refusée) : la bulle « Lui demander de la rendre » s'ouvre. */
export const HELD_EVENT = "cosmos-held-scene";
export interface HeldEventDetail {
  id: string;
  x: number;
  y: number;
}

const rangeAt = (state: EditorState, pos: number) => (reviewing() ? undefined : heldRanges(state).find((r) => pos >= r.from && pos < r.to));

function signal(view: { coordsAtPos: (pos: number) => { left: number; bottom: number } }, id: string, pos: number, x?: number, y?: number) {
  let at = { x: x ?? 0, y: y ?? 0 };
  if (x === undefined) {
    try {
      const c = view.coordsAtPos(pos);
      at = { x: c.left, y: c.bottom };
    } catch {
      return;
    }
  }
  window.dispatchEvent(new CustomEvent<HeldEventDetail>(HELD_EVENT, { detail: { id, ...at } }));
}

/** Mode Relecteur (#130) : tout le texte est tenu, seuls les commentaires y entrent. */
const reviewing = () => useCosmos.getState().reviewer;
const touches = (state: EditorState, from: number, to: number) => reviewing() || (key.getState(state)?.ranges ?? []).some((r) => from < r.to && to > r.from);
const selectionTouches = (state: EditorState) => touches(state, state.selection.from, Math.max(state.selection.to, state.selection.from + 1));

/**
 * La sélection de la page aussi : juste après un clic ou une flèche, ProseMirror n'a pas encore relu où est le curseur
 * (selectionchange arrive plus tard) ; une frappe rapide passait alors pour une frappe ailleurs.
 */
function caretTouches(view: { state: EditorState; dom: HTMLElement; posAtDOM: (node: Node, offset: number) => number }): boolean {
  if (selectionTouches(view.state)) return true;
  const sel = view.dom.ownerDocument.getSelection();
  if (!sel?.anchorNode || !view.dom.contains(sel.anchorNode)) return false;
  try {
    const pos = view.posAtDOM(sel.anchorNode, sel.anchorOffset);
    return touches(view.state, pos, pos + 1);
  } catch {
    return false;
  }
}

function caretPos(view: { state: EditorState; dom: HTMLElement; posAtDOM: (node: Node, offset: number) => number }): number {
  const sel = view.dom.ownerDocument.getSelection();
  if (sel?.anchorNode && view.dom.contains(sel.anchorNode)) {
    try {
      return view.posAtDOM(sel.anchorNode, sel.anchorOffset);
    } catch {
      /* la sélection de l'éditeur */
    }
  }
  return view.state.selection.from;
}

export const HELD_META = "cosmosHeldScenes";

/** Éditeur du scénario : un en-tête ouvre une scène (sa carte), une section ouvre autre chose. */
export const heldStart = (node: PMNode): string | null | undefined =>
  node.type.name === "sceneHeading" ? String(node.attrs.cardId ?? "") : node.type.name === "preserved" && node.attrs.kind === "section" ? null : undefined;

/**
 * `startOf` dit si un bloc de premier niveau ouvre une scène (son identifiant de carte), ouvre autre chose qui
 * n'est pas une scène (null : une section du scénario), ou continue ce qui précède (undefined).
 */
export const HeldScenes = Extension.create<{ startOf: (node: PMNode) => string | null | undefined }>({
  name: "cosmosHeldScenes",
  addOptions: () => ({ startOf: () => undefined }),
  addProseMirrorPlugins() {
    const { startOf } = this.options;
    const build = (doc: PMNode) => {
      const ranges = rangesOf(doc, startOf, heldNow());
      return { ranges, set: decorate(doc, ranges) };
    };
    return [
      new Plugin({
        key,
        state: {
          init: (_c, state) => build(state.doc),
          apply: (tr, value, _old, state) => (tr.docChanged || tr.getMeta(HELD_META) ? build(state.doc) : value),
        },
        props: {
          decorations: (state) => key.getState(state)?.set,
          handleTextInput: (view, from, to) => touches(view.state, from, Math.max(to, from + 1)),
          // Un clic dans une scène tenue ouvre la bulle (le curseur se pose quand même : on peut lire, copier).
          handleClick: (view, pos, event) => {
            const r = rangeAt(view.state, pos);
            if (r) signal(view, r.id, pos, event.clientX, event.clientY);
            return false;
          },
          handlePaste: (view) => selectionTouches(view.state),
          handleDrop: (view, event) => {
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
            return !!at && touches(view.state, at.pos, at.pos + 1);
          },
          // La frappe est arrêtée avant que le navigateur ne touche au texte (sinon ProseMirror relit la page et
          // le curseur repart ailleurs) ; handleTextInput reste pour les autres chemins.
          handleDOMEvents: {
            beforeinput: (view, event) => {
              if (!caretTouches(view)) return false;
              event.preventDefault();
              const pos = caretPos(view);
              const r = rangeAt(view.state, pos);
              if (r) signal(view, r.id, pos);
              return true;
            },
          },
          handleKeyDown: (view, event) => {
            // Une lettre aussi : refusée seulement à beforeinput, Chromium remettait le curseur au début du document,
            // et la lettre suivante s'écrivait dans une autre scène (décembre 2026). Arrêtée dès l'appui.
            const printable = event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.isComposing;
            const erase = printable || event.key === "Backspace" || event.key === "Delete" || event.key === "Enter" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "x");
            // Relecteur : ni mise en forme, ni collage, ni changement de type d'élément (Tab) ; commenter (Alt) reste.
            const format = (event.metaKey || event.ctrlKey) && !event.altKey && ["b", "i", "u", "d", "v", "e"].includes(event.key.toLowerCase());
            if (reviewing() && (format || event.key === "Tab")) {
              event.preventDefault();
              return true;
            }
            if (!erase || !caretTouches(view)) return false;
            event.preventDefault();
            const pos = caretPos(view);
            const r = rangeAt(view.state, pos);
            if (r) signal(view, r.id, pos);
            return true;
          },
        },
        // Réservations changées (relecture du dossier, « Je la rends ») : les décorations suivent.
        view: (view) => {
          let last = heldNow();
          const unsubscribe = useCosmos.subscribe((s, prev) => {
            if (s.reservations === prev.reservations && s.shared === prev.shared && s.reviewer === prev.reviewer && s.authors === prev.authors) return;
            const next = heldNow();
            if (next.size === 0 && last.size === 0) return;
            last = next;
            if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(HELD_META, true));
          });
          return { destroy: unsubscribe };
        },
      }),
    ];
  },
});

/** Qui tient la scène `id`, vu d'ici (null : personne d'autre, ou projet non partagé). Pour la carte agrandie. */
export function useHeldBy(id: string): Holder | null {
  const key = useCosmos((s) => {
    if (!s.shared) return "";
    const h = heldByOthers(s.reservations, deviceId()).get(id);
    return h ? JSON.stringify(h) : "";
  });
  return key ? (JSON.parse(key) as Holder) : null;
}

/** Texte de la carte agrandie non modifiable : scène tenue par un coauteur, ou mode Relecteur. */
export const useReadOnlyScene = (held: Holder | null) => useCosmos((s) => s.reviewer) || !!held;

/** Mention « Réservée par … » posée au-dessus d'un éditeur (carte agrandie). */
export function heldText(holder: Holder): string {
  const t = getT().reservations;
  return fmt(t.heldBy, { name: holder.name || t.someone, since: sinceLabel(holder.since) });
}
