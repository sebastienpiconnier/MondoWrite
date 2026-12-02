// Scènes tenues par un coauteur (décembre 2026) : un filet de sa couleur dans la marge, sur toute la hauteur de la
// scène, dans la page du manuscrit et la feuille du scénario. Un dessin posé sur la page (rien dans le document ni
// dans le fichier, jamais imprimé), coupé là où la scène passe d'une page à l'autre, comme le trait de la scène en
// cours (SceneRail), un peu plus loin du texte que lui. La couleur n'est jamais seule : l'étiquette en tête de la
// scène dit qui la tient.

import { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { useCosmos } from "../store";
import { colorOf } from "../authors";
import { heldRanges } from "./heldScenes";
import { numberGutter, railSegments, type RailSegment } from "./SceneRail";

/** Distance du filet au bord gauche du texte, en px (le trait de la scène en cours est à 18). */
const OFFSET = 28;
/** Écart enjambé par le filet (la mention sous l'en-tête) ; l'espace entre deux pages reste plus grand. */
const HELD_GAP = 96;

interface Rail {
  id: string;
  color: string;
  segments: RailSegment[];
}

export function HeldRails({ editor, container, enabled }: { editor: Editor | null; container: () => HTMLElement | null; enabled: boolean }) {
  const [rails, setRails] = useState<{ left: number; list: Rail[] } | null>(null);
  const authors = useCosmos((s) => s.authors);

  useEffect(() => {
    if (!editor || !enabled) return void setRails(null);
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const { view } = editor;
      const ranges = heldRanges(view.state);
      const box = container();
      if (!box || ranges.length === 0) return setRails(null);
      const base = box.getBoundingClientRect();
      const list: Rail[] = [];
      for (const r of ranges) {
        const boxes: { top: number; bottom: number }[] = [];
        view.state.doc.nodesBetween(r.from, r.to, (_node, pos) => {
          const dom = view.nodeDOM(pos);
          if (dom instanceof HTMLElement) {
            const b = dom.getBoundingClientRect();
            boxes.push({ top: b.top - base.top, bottom: b.bottom - base.top });
          }
          return false;
        });
        // La mention « Eddy écrit cette scène » (un widget, pas un bloc) laisse un vide sous l'en-tête : le filet
        // l'enjambe, il ne se coupe qu'entre deux pages.
        const segments = railSegments(boxes, HELD_GAP);
        if (segments.length > 0) list.push({ id: r.id, color: colorOf(useCosmos.getState().authors, r.holder.device), segments });
      }
      const root = view.dom.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(view.dom).paddingLeft) || 0;
      setRails(list.length > 0 ? { left: Math.max(2, root.left + pad - base.left - OFFSET - numberGutter(view.dom)), list } : null);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    later();
    editor.on("transaction", later);
    const resize = new ResizeObserver(later);
    resize.observe(editor.view.dom);
    window.addEventListener("resize", later);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      editor.off("transaction", later);
      resize.disconnect();
      window.removeEventListener("resize", later);
    };
  }, [editor, enabled, container, authors]);

  if (!rails) return null;
  return (
    <>
      {rails.list.flatMap((r) =>
        r.segments.map((s, i) => (
          <div key={`${r.id}:${i}`} className="held-rail" aria-hidden="true" style={{ top: s.top, height: s.height, left: rails.left, ["--author" as string]: `var(--pov-${r.color})` }} />
        )),
      )}
    </>
  );
}
