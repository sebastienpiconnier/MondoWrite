// Mouvements courts de l'interface (#265) : ce que le CSS seul ne sait pas faire (src/styles/motion.css fait le reste).
// Durées et courbes sont lues dans les jetons de src/styles.css. Rien ne bouge si l'auteur a choisi « Réduire les
// animations », et aucun mouvement ne retient un clic ni une touche : l'état de l'app change tout de suite, seule
// l'image suit.

import { useLayoutEffect, useRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useCosmos } from "./store";

/** Au-delà, une liste se réordonne d'un coup : trop de rangées à déplacer. */
export const MAX_MOVING = 100;

export const calm = () => typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches;
const canAnimate = () => !calm() && typeof Element.prototype.animate === "function";

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}
/** Durée d'un jeton, en millisecondes (le navigateur peut l'écrire « .32s »). */
export function durationMs(value: string): number {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? (/ms$/.test(value) ? n : n * 1000) : 0;
}

export interface Spot {
  left: number;
  top: number;
}

/** Déplacement propre à chaque rangée : le sien, moins celui de la case qui la contient (elle bouge aussi). Rien si une
    rangée est arrivée ou partie : seul un changement d'ordre s'anime. */
export function rowMoves(before: Map<string, Spot>, after: Map<string, Spot>, parentOf: (key: string) => string | undefined): Map<string, Spot> {
  const moves = new Map<string, Spot>();
  if (before.size !== after.size || after.size > MAX_MOVING) return moves;
  for (const key of after.keys()) if (!before.has(key)) return moves;
  const total = (key: string | undefined): Spot => {
    const a = key === undefined ? undefined : before.get(key);
    const b = key === undefined ? undefined : after.get(key);
    return a && b ? { left: a.left - b.left, top: a.top - b.top } : { left: 0, top: 0 };
  };
  for (const key of after.keys()) {
    const own = total(key);
    const up = total(parentOf(key));
    const left = own.left - up.left;
    const top = own.top - up.top;
    if (Math.abs(left) > 1 || Math.abs(top) > 1) moves.set(key, { left, top });
  }
  return moves;
}

const ROWS = "[data-flip]";
const keyOf = (el: Element) => (el as HTMLElement).dataset.flip ?? "";

function spots(root: HTMLElement): Map<string, Spot> {
  const base = root.getBoundingClientRect();
  const out = new Map<string, Spot>();
  for (const el of root.querySelectorAll(ROWS)) {
    const r = el.getBoundingClientRect();
    if (r.height > 0) out.set(keyOf(el), { left: r.left - base.left, top: r.top - base.top });
  }
  return out;
}

/** Les scènes cèdent la place : quand l'ordre change, chaque rangée `data-flip` glisse de son ancienne place à la nouvelle. */
export function useReorderMotion(ref: RefObject<HTMLElement | null>, order: string) {
  const last = useRef(order);
  const before = useRef<Map<string, Spot> | null>(null);
  // Pendant le rendu, la page montre encore l'ancien ordre : c'est le moment de noter les places.
  if (last.current !== order) {
    last.current = order;
    before.current = ref.current && canAnimate() ? spots(ref.current) : null;
  }
  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    const root = ref.current;
    if (!from || !root) return;
    const rows = new Map([...root.querySelectorAll<HTMLElement>(ROWS)].map((el) => [keyOf(el), el]));
    const parentOf = (key: string) => {
      const up = rows.get(key)?.parentElement?.closest(ROWS);
      return up && root.contains(up) ? keyOf(up) : undefined;
    };
    const duration = durationMs(token("--duree-ample"));
    const easing = token("--courbe-arrivee") || "ease-out";
    for (const [key, by] of rowMoves(from, spots(root), parentOf))
      rows.get(key)?.animate([{ translate: `${by.left}px ${by.top}px` }, { translate: "0px 0px" }], { duration, easing });
  }, [order, ref]);
}

// ---------------------------------------------------------------------------------------------
// Carte agrandie : la carte du canevas devient la fenêtre, et y retourne.

const cardOnCanvas = (id: string) => document.querySelector<HTMLElement>(`.toile:not(.is-large) .react-flow__node[data-id="${CSS.escape(id)}"] .card`);
const onScreen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;

/** Le dernier morphing lancé : lui seul retire `data-morph` à sa fin. */
let lastMorph = 0;

function morph(id: string, change: () => void, opening: boolean) {
  const card = cardOnCanvas(id);
  // Téléphone (la carte y prend tout l'écran), vue sans canevas, navigateur trop ancien : ouverture ordinaire.
  if (!card || calm() || !document.startViewTransition || innerWidth <= 720 || !onScreen(card.getBoundingClientRect())) return change();
  const root = document.documentElement;
  const dialog = () => document.querySelector<HTMLElement>("dialog.app-dialog.is-card");
  const from = opening ? card : dialog();
  if (!from) return change();
  let to: HTMLElement | null = null;
  const mine = ++lastMorph;
  root.dataset.morph = opening ? "open" : "close";
  from.style.viewTransitionName = "card";
  const clean = () => {
    from.style.viewTransitionName = "";
    if (to) to.style.viewTransitionName = "";
  };
  const transition = document.startViewTransition(() => {
    from.style.viewTransitionName = "";
    // Zustand change l'état d'un coup : flushSync pour que la page suive avant la seconde image.
    flushSync(change);
    to = opening ? dialog() : cardOnCanvas(id);
    if (to) to.style.viewTransitionName = "card";
  });
  // Une ouverture interrompue par une autre n'est pas une erreur.
  transition.ready.catch(() => {});
  void transition.finished.catch(() => {}).then(() => {
    clean();
    if (mine === lastMorph) delete root.dataset.morph;
  });
}

/** Ouvre une carte en grand, depuis sa place sur le canevas si elle y est. */
export function expandCard(id: string) {
  morph(id, () => useCosmos.getState().expandCard(id), true);
}

/** Referme la carte agrandie : elle retourne à sa place sur le canevas. */
export function closeExpandedCard() {
  const s = useCosmos.getState();
  const close = () => useCosmos.getState().setDialog(null);
  if (s.expandedId) morph(s.expandedId, close, false);
  else close();
}

// ---------------------------------------------------------------------------------------------
// Corbeille : une copie de la carte, posée au-dessus du canevas, devient la corbeille du message.

interface Look {
  rect: DOMRect;
  background: string;
  radius: string;
}

/** Place et allure d'une carte visible sur le canevas, lues avant qu'elle ne le quitte. */
export function lookOfCard(id: string): Look | null {
  if (!canAnimate()) return null;
  const card = cardOnCanvas(id);
  const rect = card?.getBoundingClientRect();
  if (!card || !rect || !onScreen(rect)) return null;
  const css = getComputedStyle(card);
  return { rect, background: css.backgroundColor, radius: css.borderTopLeftRadius };
}

const FULL = "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)";
const BIN = "polygon(0% 0%, 100% 0%, 88% 100%, 12% 100%)";

/** La copie va de la carte au bac de la corbeille (`back` : le chemin inverse). Rend la fin du mouvement. */
export function flyToBin(card: Look, bin: Element, back = false): Promise<unknown> {
  const to = bin.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "trash-ghost";
  ghost.setAttribute("aria-hidden", "true");
  document.body.append(ghost);
  const box = (r: DOMRect) => ({ left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const frames: Keyframe[] = [
    { ...box(card.rect), background: card.background, borderRadius: card.radius, clipPath: FULL },
    { ...box(to), background: getComputedStyle(bin).color, borderRadius: "2px", clipPath: BIN },
  ];
  const run = ghost.animate(back ? frames.reverse() : frames, { duration: durationMs(token("--duree-ample")), easing: token("--courbe-elan") || "ease-in-out", fill: "both" });
  return run.finished.catch(() => {}).then(() => ghost.remove());
}

/** « Annuler » : la corbeille redevient la carte, dès que celle-ci est revenue sur le canevas. */
export function flyFromBin(id: string, bin: Element | null) {
  if (!bin || !canAnimate()) return;
  // Le message se referme avec le clic : sa corbeille est lue tout de suite.
  const stand = document.createElement("div");
  const r = bin.getBoundingClientRect();
  const color = getComputedStyle(bin).color;
  Object.assign(stand.style, { position: "fixed", visibility: "hidden", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, color });
  document.body.append(stand);
  let tries = 0;
  const look = () => {
    const card = lookOfCard(id);
    // React Flow mesure la carte avant de la montrer : quelques images d'attente au plus.
    if (!card && ++tries < 8) return void requestAnimationFrame(look);
    if (!card) return stand.remove();
    const el = cardOnCanvas(id);
    const hidden = el?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: durationMs(token("--duree-ample")) });
    void flyToBin(card, stand, true).then(() => (hidden?.cancel(), stand.remove()));
  };
  requestAnimationFrame(look);
}
