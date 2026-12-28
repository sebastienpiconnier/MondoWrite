// Volets de gauche (plan, scènes) et de droite (infos) du Manuscrit et du Scénario : qui se montre quand la place
// manque. Un écran tactile de moins de 1000 points de large (iPhone pliant ouvert, iPad debout) n'a la place que
// d'un volet à côté du texte (#273). Ordinateur et grand iPad : les deux, comme avant.

/** Écran tactile où un seul volet s'ouvre à la fois. */
export const ONE_PANEL_QUERY = "(pointer: coarse) and (max-width: 1000px)";
/** Écran tactile peu haut (iPhone pliant ouvert à l'horizontale) : la barre de la scène se passe du ruban. */
export const SHORT_QUERY = "(pointer: coarse) and (max-height: 700px)";

export interface SidePair {
  scenes: boolean;
  side: boolean;
}

/** Volets montrés : les deux choisis mais la place d'un seul, celui de gauche reste. */
export function shownPanels<P extends SidePair>(saved: P, one: boolean): P {
  return one && saved.scenes && saved.side ? { ...saved, side: false } : saved;
}

/** Volets après un appui sur `key`, à partir de ce qui est montré : quand la place manque, ouvrir l'un ferme l'autre. */
export function togglePanels<P extends SidePair>(saved: P, key: keyof P, one: boolean): P {
  const shown = shownPanels(saved, one);
  const next = { ...shown, [key]: !shown[key] };
  if (one && key === "side" && next.side) next.scenes = false;
  if (one && key === "scenes" && next.scenes) next.side = false;
  return next;
}
