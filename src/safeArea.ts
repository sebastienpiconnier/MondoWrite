// Marges de sécurité (heure, caméra, barre du bas). La page les connaît par env(), mais WebKit ne les met pas toujours
// à jour quand l'appareil tourne ou se déplie (bug 191363) : l'iPhone Duo ouvert à l'horizontale gardait la marge du
// haut de la position verticale, et l'heure passait sur le bouton des réglages (#273). Trois étapes :
// 1. les valeurs de la fenêtre d'iOS (commande safe_area), sinon celles d'env() ;
// 2. `settleInsets` remet du bon côté une marge qui ne va pas avec la forme de l'écran, d'où qu'elle vienne ;
// 3. elles vont dans --safe-t, --safe-r, --safe-b, --safe-l ; un bord large d'un seul côté pose aussi `data-rail`
//    sur <html> : les vues s'y rangent en colonne (styles/rail.css, TopBar.tsx).

import { useSyncExternalStore } from "react";
import { isMobileOS, isTauri, isTouch } from "./platform";

/** Haut, droite, bas, gauche, en points. */
export type Insets = [number, number, number, number];
/** Où est l'heure : sur un côté (les barres sont en colonne), en haut à droite d'un grand écran debout, ou ailleurs. */
export type Rail = "left" | "right" | "top" | null;

const NAMES = ["--safe-t", "--safe-r", "--safe-b", "--safe-l"] as const;
/** iOS pose ses marges pendant l'animation de rotation : on les relit jusqu'à ce qu'elle soit finie. */
const RETRIES = [0, 120, 350, 800];
const TOUCH_EVERY_MS = 1500;
/** À partir de là, un bord porte l'heure et la caméra, pas seulement un arrondi ou une petite barre d'état. */
const BAND = 60;
const FREE = 20;
/** Air entre la colonne des vues et le contenu : sans elle, les boutons touchaient son trait. */
const RAIL_GAP = 8;

/** Valeurs utilisables, ou rien. */
export function readInsets(insets: unknown): Insets | null {
  if (!Array.isArray(insets) || insets.length !== 4) return null;
  if (!insets.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return null;
  return insets.map((n) => Math.round(n * 100) / 100) as Insets;
}

/**
 * Marges cohérentes avec la forme de l'écran. Sur un écran large et court, iOS met l'heure sur le côté, jamais en haut ;
 * sur un grand écran debout, en haut, jamais sur le côté. Une marge restée de l'autre position change de bord. Les
 * iPhone ordinaires (moins de 450 points de large, ou bien plus hauts que larges) et l'iPad (barre d'état plus fine que
 * `BAND`) ne sont pas concernés. Fonction pure, testée.
 */
export function settleInsets([top, right, bottom, left]: Insets, width: number, height: number): Insets {
  const upright = width >= 600 && height > width;
  const wide = width >= 450 && height < width * 1.6 && !upright;
  if (wide && top >= BAND && right < FREE && left < FREE) return [0, top, bottom, left];
  if (upright && top < FREE && Math.max(right, left) >= BAND) return [Math.max(right, left), 0, bottom, 0];
  return [top, right, bottom, left];
}

/** Bord où ranger les barres : celui de l'heure, s'il est seul (un iPhone ordinaire couché en a deux, égaux). */
export function railSide([top, right, , left]: Insets, width: number, height: number): Rail {
  if (width >= 600 && height > width && top >= BAND) return "top";
  if (right >= BAND && left < FREE) return "right";
  if (left >= BAND && right < FREE) return "left";
  return null;
}

let rail: Rail = null;
const listeners = new Set<() => void>();
/** Bord où les vues sont en colonne, ou rien. */
export const useRail = () =>
  useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => rail,
    () => null,
  );

/** Témoins invisibles, larges et hauts comme les marges d'env() : leur taille se lit, et prévient quand elle change. */
function envProbe(onChange: () => void): () => Insets {
  const make = (width: string, height: string) => {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.className = "safe-probe";
    el.style.width = `var(${width})`;
    el.style.height = `var(${height})`;
    document.body.append(el);
    return el;
  };
  const a = make("--env-r", "--env-t");
  const b = make("--env-l", "--env-b");
  if (typeof ResizeObserver !== "undefined") {
    const watch = new ResizeObserver(onChange);
    watch.observe(a);
    watch.observe(b);
  }
  return () => {
    const [ra, rb] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
    return [ra.height, ra.width, rb.height, rb.width];
  };
}

export function watchSafeArea(): void {
  if (!isMobileOS() && !isTouch()) return;
  const root = document.documentElement;
  const native = async () => {
    if (!isTauri() || !isMobileOS()) return null;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return readInsets(await invoke("safe_area"));
    } catch {
      return null; // Android, ou app plus ancienne que la page : env() suffit.
    }
  };
  const read = async () => {
    const found = (await native()) ?? readInsets(fromEnv());
    if (!found) return;
    // clientHeight et non innerHeight : le clavier ne doit pas faire passer un écran debout pour un écran couché.
    const insets = settleInsets(found, root.clientWidth, root.clientHeight);
    const side = railSide(insets, root.clientWidth, root.clientHeight);
    if (side === "left" || side === "right") {
      const i = side === "right" ? 1 : 3;
      root.style.setProperty("--rail-w", `${insets[i]}px`);
      insets[i] += RAIL_GAP;
    }
    NAMES.forEach((name, i) => {
      const value = `${insets[i]}px`;
      if (root.style.getPropertyValue(name) !== value) root.style.setProperty(name, value);
    });
    if (side === rail) return;
    rail = side;
    if (side) root.dataset.rail = side;
    else delete root.dataset.rail;
    listeners.forEach((tell) => tell());
  };
  let timers: number[] = [];
  const refresh = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers = RETRIES.map((ms) => window.setTimeout(() => void read(), ms));
  };
  const fromEnv = envProbe(() => void read());
  refresh();
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  // Écran partagé : passer de gauche à droite ne change pas la taille, donc aucun « resize ». Le premier toucher suffit.
  let last = 0;
  document.addEventListener(
    "pointerdown",
    () => {
      if (Date.now() - last < TOUCH_EVERY_MS) return;
      last = Date.now();
      void read();
    },
    { capture: true, passive: true },
  );
}
