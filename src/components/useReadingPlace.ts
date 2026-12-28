// Déplier, replier ou tourner l'appareil change la largeur du texte : les lignes et les pages se recoupent, et la
// page se retrouvait quelques paragraphes plus loin (#273). On retient le paragraphe en haut de l'écran et on l'y ramène.
// Écran tactile seulement : sur ordinateur, redimensionner la fenêtre ne change rien à ce qui se passait.

import { useEffect, type RefObject } from "react";
import { isTouch } from "../platform";

/** Temps laissé aux pages pour se recouper après le changement de largeur (pages.ts mesure à l'image suivante). */
const SETTLE_MS = 700;

interface Place {
  block: Element;
  /** Part du paragraphe déjà passée au-dessus de la ligne de lecture (0 à 1). */
  part: number;
}

/** Haut du texte visible : sous la barre de la scène, collée en haut du Manuscrit. */
function readingLine(box: HTMLElement): number {
  const bar = box.querySelector(".ms-meta");
  const top = box.getBoundingClientRect().top;
  return Math.max(top, bar?.getBoundingClientRect().bottom ?? top) + 8;
}

function readPlace(box: HTMLElement, editor: string): Place | null {
  const dom = box.querySelector(editor);
  if (!dom) return null;
  const line = readingLine(box);
  for (const block of dom.children) {
    if (block.classList.contains("sp-pagebreak")) continue;
    const r = block.getBoundingClientRect();
    if (r.height > 0 && r.bottom > line) return { block, part: Math.max(0, (line - r.top) / r.height) };
  }
  return null;
}

export function useReadingPlace(root: RefObject<HTMLElement | null>, scroller: string, editor: string): void {
  useEffect(() => {
    const host = root.current;
    if (!host || !isTouch()) return;
    const boxOf = () => host.querySelector<HTMLElement>(scroller);
    let width = boxOf()?.clientWidth ?? 0;
    let place: Place | null = null;
    let until = 0;
    let frame = 0;
    let pending = 0;

    const note = () => {
      pending = 0;
      const box = boxOf();
      // Largeur en train de changer : la page a déjà bougé, on garde la place d'avant.
      if (box && performance.now() > until && box.clientWidth === width) place = readPlace(box, editor);
    };
    const onScroll = () => {
      if (!pending) pending = requestAnimationFrame(note);
    };
    const hold = () => {
      frame = 0;
      const box = boxOf();
      if (!box || !place?.block.isConnected) return void (until = 0);
      const r = place.block.getBoundingClientRect();
      const gap = r.top + place.part * r.height - readingLine(box);
      if (Math.abs(gap) > 1) box.scrollTop += gap;
      if (performance.now() < until) frame = requestAnimationFrame(hold);
    };
    const onResize = () => {
      const box = boxOf();
      if (!box || box.clientWidth === width) return;
      width = box.clientWidth;
      if (!place) return;
      until = performance.now() + SETTLE_MS;
      if (!frame) frame = requestAnimationFrame(hold);
    };
    // L'auteur reprend la main : on ne lutte pas contre son doigt ni contre sa frappe.
    const release = () => {
      until = 0;
    };
    note();
    host.addEventListener("scroll", onScroll, { capture: true, passive: true });
    host.addEventListener("touchstart", release, { passive: true });
    host.addEventListener("keydown", release);
    window.addEventListener("resize", onResize);
    return () => {
      host.removeEventListener("scroll", onScroll, { capture: true });
      host.removeEventListener("touchstart", release);
      host.removeEventListener("keydown", release);
      window.removeEventListener("resize", onResize);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(pending);
    };
  }, [root, scroller, editor]);
}
