// Marges de sécurité (heure, caméra, barre du bas) lues dans la fenêtre d'iOS. La page les connaît par env(), mais
// WebKit ne les met pas à jour quand l'appareil tourne ou se déplie (bug 191363) : l'iPhone Duo ouvert à l'horizontale
// gardait la marge du haut de la position verticale, et l'heure passait sur le bouton des réglages (#273).
// Les valeurs vont dans --safe-t, --safe-r, --safe-b, --safe-l ; sans réponse, celles d'env() (styles.css) restent.

import { isMobileOS, isTauri } from "./platform";

/** Haut, droite, bas, gauche, en points. */
export type Insets = [number, number, number, number];

const NAMES = ["--safe-t", "--safe-r", "--safe-b", "--safe-l"] as const;
/** iOS pose ses marges pendant l'animation de rotation : on les relit jusqu'à ce qu'elle soit finie. */
const RETRIES = [0, 120, 350, 800];
const TOUCH_EVERY_MS = 1500;

/** Valeurs à écrire, ou rien si la réponse n'est pas utilisable. */
export function insetValues(insets: unknown): string[] | null {
  if (!Array.isArray(insets) || insets.length !== 4) return null;
  if (!insets.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return null;
  return insets.map((n) => `${Math.round(n * 100) / 100}px`);
}

export function watchSafeArea(): void {
  if (!isTauri() || !isMobileOS()) return;
  const root = document.documentElement;
  const read = async () => {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const values = insetValues(await invoke("safe_area"));
      if (values) NAMES.forEach((name, i) => root.style.getPropertyValue(name) !== values[i] && root.style.setProperty(name, values[i]));
    } catch {
      // Android, ou app plus ancienne que la page : env() suffit.
    }
  };
  let timers: number[] = [];
  const refresh = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers = RETRIES.map((ms) => window.setTimeout(() => void read(), ms));
  };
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
