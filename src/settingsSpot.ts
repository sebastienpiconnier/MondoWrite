// Ouvrir les Réglages à un endroit précis (onglet, volet, champ) depuis ailleurs dans l'app : pastille « Partagé »,
// repère « Atelier »… Sans cela, les Réglages s'ouvraient sur le dernier onglet choisi, loin du réglage visé.

import { useEffect, useRef } from "react";

export type SettingsTab = "project" | "general" | "writing" | "ai";

/** Volets des Réglages qu'on peut viser (identifiants fixes : un seul panneau de Réglages est monté à la fois). */
export const SETTINGS_SECTIONS = {
  together: "settings-section-together",
  projectAi: "settings-section-project-ai",
  profile: "settings-section-profile",
  app: "settings-section-app",
} as const;
export type SettingsSection = keyof typeof SETTINGS_SECTIONS;

export type SettingsSpot = { tab: SettingsTab; section?: SettingsSection; focus?: string };

const EVENT = "mondowrite:settings-spot";

export function openSettingsAt(spot: SettingsSpot) {
  window.dispatchEvent(new CustomEvent<SettingsSpot>(EVENT, { detail: spot }));
}

export function useSettingsSpot(handler: (spot: SettingsSpot) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const on = (e: Event) => ref.current((e as CustomEvent<SettingsSpot>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
}

/** Après le rendu : ouvre le volet, le fait venir en vue, puis donne le focus au champ visé ou au titre du volet. */
export function revealSettingsSpot(spot: SettingsSpot, tries = 6) {
  const fold = spot.section ? (document.getElementById(SETTINGS_SECTIONS[spot.section]) as HTMLDetailsElement | null) : null;
  const target = spot.focus ? document.getElementById(spot.focus) : null;
  if ((spot.section && !fold) || (spot.focus && !target)) {
    if (tries > 0) requestAnimationFrame(() => revealSettingsSpot(spot, tries - 1));
    return;
  }
  if (fold) fold.open = true;
  const into = (target ?? fold?.querySelector("summary") ?? null) as HTMLElement | null;
  into?.focus({ preventScroll: true });
  (fold ?? into)?.scrollIntoView({ block: "start", behavior: "smooth" });
}
