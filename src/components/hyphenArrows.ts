// Flèche bas et césure : quand une ligne commence au milieu d'un mot coupé (« par-tout »), Chromium garde le curseur
// à la même position du texte, dessiné au bout de la ligne d'avant, et chaque nouvel appui vise encore cette ligne :
// le curseur ne descend plus. On laisse faire le navigateur, et on descend nous-mêmes s'il n'a pas bougé.

import { Extension } from "@tiptap/react";
import { Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

const LETTER = /\p{L}/u;

/** Haut et bas du caractère qui suit `pos`. Le premier d'une ligne après une césure a deux cadres : le trait d'union
 * au bout de la ligne d'avant, que rend `coordsAtPos`, puis la lettre. On garde le dernier. */
function charBox(view: EditorView, pos: number): { top: number; bottom: number } {
  const { node, offset } = view.domAtPos(pos, 1);
  if (node.nodeType === Node.TEXT_NODE && offset < (node.nodeValue ?? "").length) {
    const range = document.createRange();
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    const rects = range.getClientRects();
    if (rects.length) return rects[rects.length - 1];
  }
  return view.coordsAtPos(pos, 1);
}

/** La position est-elle celle d'une césure : au milieu d'un mot, entre deux lignes de l'écran ? */
function atHyphen(view: EditorView, pos: number): boolean {
  const $pos = view.state.doc.resolve(pos);
  if (!$pos.parent.isTextblock || pos <= $pos.start() || pos >= $pos.end()) return false;
  const around = view.state.doc.textBetween(pos - 1, pos + 1, "\n", " ");
  if (around.length !== 2 || !LETTER.test(around[0]) || !LETTER.test(around[1])) return false;
  const before = charBox(view, pos - 1);
  return charBox(view, pos).top - before.top > (before.bottom - before.top) / 2;
}

/** Début de la ligne qui suit celle qu'ouvre `pos` ; à la fin du paragraphe, le texte suivant ; null s'il n'y a rien. */
function nextLine(view: EditorView, pos: number): number | null {
  const { doc } = view.state;
  const $pos = doc.resolve(pos);
  const line = charBox(view, pos);
  const half = (line.bottom - line.top) / 2;
  for (let at = pos + 1; at < $pos.end(); at++) if (charBox(view, at).top - line.top > half) return at;
  return Selection.findFrom(doc.resolve($pos.after()), 1, true)?.head ?? null;
}

export const HyphenArrows = Extension.create({
  name: "hyphenArrows",
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleDOMEvents: {
          keydown(view, event) {
            if (event.key !== "ArrowDown" || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
            const { selection, doc } = view.state;
            if (!(selection instanceof TextSelection)) return false;
            const native = view.dom.ownerDocument.getSelection();
            const node = native?.focusNode;
            const offset = native?.focusOffset;
            // Le navigateur déplace le curseur juste après cet évènement : on regarde ensuite.
            setTimeout(() => {
              if (event.defaultPrevented || view.isDestroyed || view.state.doc !== doc || !view.state.selection.eq(selection)) return;
              if (native?.focusNode !== node || native?.focusOffset !== offset || !atHyphen(view, selection.head)) return;
              const to = nextLine(view, selection.head);
              if (to === null) return;
              view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, event.shiftKey ? selection.anchor : to, to)).scrollIntoView());
            });
            return false;
          },
        },
      },
    }),
  ],
});
