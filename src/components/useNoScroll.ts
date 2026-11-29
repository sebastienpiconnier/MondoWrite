// Vues d'écriture : la racine et ses ancêtres ne défilent jamais, seule la colonne du texte défile.
// Un `scrollIntoView` (ou le focus d'un éditeur) fait aussi défiler les ancêtres en `overflow: hidden`
// quand la colonne ne peut pas aller plus loin : avec le ruban agrandi au-dessus du texte, toute la vue
// remontait sous la barre du haut et le haut du ruban devenait inaccessible (passage du séquencier au Scénario).

import { useEffect, type RefObject } from "react";

/** Ancêtres (racine comprise) qui ne défilent pas d'eux-mêmes : ceux dont `overflow` n'est ni auto ni scroll. */
export function pinnedAncestors(from: HTMLElement | null): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let el = from; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    const scrolls = (v: string) => v === "auto" || v === "scroll";
    if (!scrolls(style.overflowY) && !scrolls(style.overflowX)) out.push(el);
  }
  return out;
}

/** Remet à zéro tout défilement de la racine et des ancêtres qui ne doivent pas défiler. */
/** `ready` : relancé quand la racine paraît (une vue qui rend d'abord null). */
export function useNoScroll(ref: RefObject<HTMLElement | null>, ready: unknown = true) {
  useEffect(() => {
    const els = pinnedAncestors(ref.current);
    const reset = (e: Event) => {
      const el = e.currentTarget as HTMLElement;
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
    };
    for (const el of els) {
      el.addEventListener("scroll", reset);
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
    }
    return () => els.forEach((el) => el.removeEventListener("scroll", reset));
  }, [ref, ready]);
}
