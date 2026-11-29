// Termes du glossaire soulignés dans le texte des scènes (#175) : des décorations, jamais des marques, donc rien
// n'entre dans le fichier ni dans les exports. Les termes arrivent par une méta (`setGlossary`), posée par la vue
// quand les cartes Terme ou le réglage changent ; à la frappe, seuls les paragraphes touchés sont relus.
// La bulle d'un terme (GlossaryBubble) s'ouvre quand le curseur entre dans un terme (clic, toucher, flèches) ou
// au survol de la souris ; Échap la ferme avant tout autre usage de la touche.

import { Extension } from "@tiptap/react";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { findTerms, glossaryPattern, type GlossaryPattern, type GlossaryTerm } from "../glossary";

export interface GlossaryActive {
  id: string;
  from: number;
  to: number;
  /** Ouverte par la souris (elle se ferme quand la souris s'en va) ou par le curseur. */
  hover?: boolean;
}

interface GlossaryState {
  terms: GlossaryTerm[];
  pattern: GlossaryPattern | null;
  decos: DecorationSet;
  active: GlossaryActive | null;
}

type GlossaryMeta = { terms: GlossaryTerm[] } | { active: GlossaryActive | null };

export const glossaryKey = new PluginKey<GlossaryState>("glossary");

const EMPTY: GlossaryState = { terms: [], pattern: null, decos: DecorationSet.empty, active: null };

/** Un caractère par position du bloc : le texte tel quel, un repère pour un nœud en ligne (mention, note, image). */
function blockText(node: PMNode): string {
  let text = "";
  node.forEach((child) => {
    text += child.isText ? child.text ?? "" : "￼".repeat(child.nodeSize);
  });
  return text;
}

/** Un bloc à relire : du texte, jamais un bloc de code (bloc de choix d'un roman interactif). */
const readable = (node: PMNode) => node.isTextblock && !node.type.spec.code;

function blockDecos(node: PMNode, pos: number, pattern: GlossaryPattern | null): Decoration[] {
  if (!pattern || !readable(node)) return [];
  return findTerms(blockText(node), pattern).map((m) => Decoration.inline(pos + 1 + m.from, pos + 1 + m.to, { class: "glossary-term", "data-term": m.id }, { id: m.id }));
}

function allDecos(doc: PMNode, pattern: GlossaryPattern | null): DecorationSet {
  if (!pattern) return DecorationSet.empty;
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      decos.push(...blockDecos(node, pos, pattern));
      return false;
    }
    return true;
  });
  return DecorationSet.create(doc, decos);
}

/** Les zones du document d'après que la transaction a changées (dans le document final). */
function changedRanges(tr: Transaction): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  const maps = tr.mapping.maps;
  maps.forEach((map, i) => {
    map.forEach((_a, _b, start, end) => {
      const rest = tr.mapping.slice(i + 1);
      out.push({ from: rest.map(start, -1), to: rest.map(end, 1) });
    });
  });
  return out;
}

/** Les paragraphes touchés relus : leurs anciennes décorations remplacées par les nouvelles. */
function refresh(decos: DecorationSet, tr: Transaction, pattern: GlossaryPattern | null): DecorationSet {
  let set = decos.map(tr.mapping, tr.doc);
  if (!pattern) return set;
  const doc = tr.doc;
  const seen = new Set<number>();
  for (const r of changedRanges(tr)) {
    const from = Math.max(0, Math.min(r.from, doc.content.size));
    const to = Math.max(from, Math.min(r.to, doc.content.size));
    doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isTextblock) return true;
      if (seen.has(pos)) return false;
      seen.add(pos);
      set = set.remove(set.find(pos, pos + node.nodeSize));
      set = set.add(doc, blockDecos(node, pos, pattern));
      return false;
    });
  }
  return set;
}

/** Le terme sous une position : celui dont la décoration la contient (bords compris). */
export const termAt = (state: EditorState, pos: number): GlossaryActive | null => termAtIn(glossaryState(state).decos, pos);

export const glossaryState = (state: EditorState): GlossaryState => glossaryKey.getState(state) ?? EMPTY;

export const glossaryMeta = (tr: Transaction, meta: GlossaryMeta) => tr.setMeta(glossaryKey, meta);

export const GlossaryMarks = Extension.create({
  name: "glossaryMarks",
  // Avant les claviers des éditeurs : Échap ferme la bulle avant de quitter le mode focus.
  priority: 1000,
  addProseMirrorPlugins() {
    return [
      new Plugin<GlossaryState>({
        key: glossaryKey,
        state: {
          init: () => EMPTY,
          apply(tr, value, _old, next) {
            const meta = tr.getMeta(glossaryKey) as GlossaryMeta | undefined;
            if (meta && "terms" in meta) {
              const pattern = glossaryPattern(meta.terms);
              return { terms: meta.terms, pattern, decos: allDecos(tr.doc, pattern), active: null };
            }
            let state = value;
            if (tr.docChanged) state = { ...state, decos: refresh(state.decos, tr, state.pattern), active: null };
            if (meta && "active" in meta) return { ...state, active: meta.active };
            // Le curseur posé dans un terme (clic, toucher, flèches) ouvre sa bulle ; ailleurs, il la ferme.
            if (tr.selectionSet && !tr.docChanged && state.pattern) {
              const sel = next.selection;
              // Strictement dedans : le curseur posé juste après un mot qu'on vient d'écrire n'ouvre rien.
              const hit = sel.empty ? termAtIn(state.decos, sel.from, true) : null;
              const active = hit ?? (state.active?.hover ? state.active : null);
              if (active?.id !== state.active?.id || active?.from !== state.active?.from) return { ...state, active };
            }
            return state;
          },
        },
        props: {
          decorations(state) {
            const st = glossaryState(state);
            return st.pattern ? st.decos : null;
          },
          handleKeyDown(view, event) {
            if (event.key !== "Escape" || !glossaryState(view.state).active) return false;
            view.dispatch(glossaryMeta(view.state.tr, { active: null }));
            return true;
          },
        },
      }),
    ];
  },
});

/** Le terme d'un jeu de décorations sous une position. */
function termAtIn(decos: DecorationSet, pos: number, inside = false): GlossaryActive | null {
  for (const d of decos.find(pos, pos)) {
    const id = (d.spec as { id?: string }).id;
    if (id && (inside ? d.from < pos && pos < d.to : d.from <= pos && pos <= d.to)) return { id, from: d.from, to: d.to };
  }
  return null;
}
