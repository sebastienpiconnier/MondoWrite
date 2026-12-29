// Barres de l'iPhone pliant (#273) : une colonne sous l'heure (fermé, ou ouvert à l'horizontale), une rangée à côté
// d'elle (ouvert à la verticale). TopBar.tsx en dessine le cadre et y laisse des places vides ; chaque vue y dépose
// ses actions (mode focus, annuler, nouvelle scène…) sans que TopBar les connaisse, par un portail React.

import { useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRail } from "../safeArea";

/** `actions` : la pilule d'actions ; `title` : la rangée du haut, ouvert à la verticale ; `more` : le panneau de « ⋯ ». */
type SlotName = "actions" | "title" | "more";

const slots = new Map<SlotName, HTMLElement>();
const listeners = new Set<() => void>();
const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};
const refs = Object.fromEntries(
  (["actions", "title", "more"] as const).map((name) => [
    name,
    (el: HTMLElement | null) => {
      if (el) slots.set(name, el);
      else slots.delete(name);
      listeners.forEach((tell) => tell());
    },
  ]),
) as Record<SlotName, (el: HTMLElement | null) => void>;

/** Place vide, remplie par la vue affichée. */
export const RailSlot = ({ name }: { name: SlotName }) => <div className={`rail-slot is-${name}`} ref={refs[name]} />;

const useSlot = (name: SlotName) =>
  useSyncExternalStore(
    subscribe,
    () => slots.get(name) ?? null,
    () => null,
  );

/** Dépose son contenu dans une place de la barre ; rien sur les autres écrans. */
export function InRail({ slot, children }: { slot: SlotName; children: ReactNode }) {
  const el = useSlot(slot);
  const rail = useRail();
  return rail && el ? createPortal(children, el) : null;
}

/** Barre de la scène : dans la rangée du haut quand l'écran est ouvert à la verticale, à sa place sinon. */
export function TitleInRail({ children }: { children: ReactNode }) {
  const el = useSlot("title");
  return useRail() === "top" && el ? createPortal(children, el) : <>{children}</>;
}

const closers = new Set<() => void>();
/** Une action choisie dans le panneau de « ⋯ » le referme. */
export const closeRailMore = () => closers.forEach((close) => close());
export const onRailMoreClose = (close: () => void) => {
  closers.add(close);
  return () => void closers.delete(close);
};

/** Bouton qui ouvre ou ferme un volet, à la place de sa poignée sur le bord. */
export function PanelButton({ kind, open, label, onClick }: { kind: "list" | "info"; open: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" className={`icon-button rail-panel is-${kind}`} aria-label={label} title={label} aria-expanded={open} onClick={onClick}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={kind === "list" ? "M4 5h16v14H4zM10 5v14" : "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01"} />
      </svg>
    </button>
  );
}

/** Bouton « + » de la pilule d'actions. */
export function RailAdd({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} onClick={onClick}>
      <PlusGlyph />
    </button>
  );
}
export const PlusGlyph = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
