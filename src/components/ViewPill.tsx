// La pastille des vues (#265) : elle s'étire vers la vue choisie. Le bord avant part tout de suite, le bord arrière un
// peu après (motion.css). Les libellés n'ont pas tous la même largeur : la place se mesure sur le bouton choisi.

import { useLayoutEffect, useRef, useState } from "react";

interface Place {
  index: number;
  left: number;
  right: number;
  top: number;
  height: number;
  /** Sens du dernier changement de vue ; rien si seule la barre a changé de taille. */
  way: "" | "is-forward" | "is-back";
}

export function ViewPill({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const edgeRef = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const bar = ref.current?.parentElement;
    if (!bar) return;
    const measure = () => {
      const button = bar.querySelectorAll<HTMLElement>(":scope > button")[index];
      // Barre cachée (clavier du téléphone) : la pastille garde sa place.
      if (!button?.offsetWidth) return;
      const left = button.offsetLeft;
      const next = { left, right: bar.clientWidth - left - button.offsetWidth, top: button.offsetTop, height: button.offsetHeight };
      setPlace((was) => {
        if (was && was.index === index && was.left === next.left && was.right === next.right && was.top === next.top && was.height === next.height) return was;
        return { ...next, index, way: !was || was.index === index ? "" : index > was.index ? "is-forward" : "is-back" };
      });
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    watch.observe(bar);
    // Le bord occupé par le système passe de droite à gauche (iPhone pliant, #273) : les boutons glissent sans changer
    // de taille. Le témoin, large comme ce bord, change, lui.
    if (edgeRef.current) watch.observe(edgeRef.current);
    for (const button of bar.querySelectorAll(":scope > button")) watch.observe(button);
    return () => watch.disconnect();
  }, [index]);
  return (
    <span ref={ref} aria-hidden="true" className={`view-pill${place ? ` is-placed ${place.way}` : ""}`} style={place ? { left: place.left, right: place.right, top: place.top, height: place.height } : undefined}>
      <span ref={edgeRef} className="view-pill-edge" />
    </span>
  );
}
