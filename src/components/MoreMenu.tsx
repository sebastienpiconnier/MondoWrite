import { focusMenuItem } from "./focusMenuItem";
import { shortcutKeyName } from "../shortcuts";
// Menu « ⋯ » commun (1.11.1) : les actions secondaires d'une barre ou d'une ligne, pour n'afficher que l'essentiel
// (règles d'interface d'Apple : divulgation progressive ; même usage sous Windows, barre de commandes et « ⋯ »).
// Posé dans <body> (au-dessus de tout, même d'une colonne qui coupe ce qui dépasse), sous le bouton ou au-dessus
// s'il manque de place. Souris, doigt et clavier : flèches, Début, Fin, Échap rend le focus au bouton.
// Une action destructive (`danger`) est en rouge, en dernier, séparée des autres.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type ButtonHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { portalRoot } from "./portalRoot";
import { useT } from "../i18n";
import { isAppleKeyboard } from "../platform";

export interface MoreItem {
  label: string;
  onSelect: () => void;
  /** Supprimer, mettre à la corbeille : en rouge, à la fin, après un filet. */
  danger?: boolean;
  disabled?: boolean;
  /** Raccourci affiché à droite (Ctrl ou Cmd + …), pour l'apprendre. */
  hint?: string;
  /** Infobulle. */
  title?: string;
  /** Un filet avant cet élément : il commence un nouveau groupe (menu de l'app, #57). */
  rule?: boolean;
  /**
   * Titre d'un groupe qui commence à cet élément (« Cette scène », « Affichage »…) : écrit en petit au-dessus, et
   * nom du groupe pour un lecteur d'écran (décembre 2026 : les menus ⋯ des vues d'écriture devenaient confus).
   */
  section?: string;
}

type Maybe = MoreItem | false | null | undefined;

/** Éléments rangés par groupes titrés : le titre va au premier élément présent de chaque groupe (un groupe vide disparaît). */
export function sections(...groups: [string | undefined, Maybe[]][]): MoreItem[] {
  return groups.flatMap(([section, items]) => items.filter((i): i is MoreItem => !!i).map((item, k) => (k === 0 && section ? { ...item, section } : item)));
}

/** Groupes d'un menu : un nouveau à chaque `section`, et pour la partie rouge (pur, testé). */
export function menuGroups(items: readonly MoreItem[]): { section?: string; items: MoreItem[] }[] {
  const out: { section?: string; items: MoreItem[] }[] = [];
  for (const [k, item] of items.entries()) {
    const startsDanger = item.danger && k > 0 && !items[k - 1].danger;
    if (out.length === 0 || item.section || startsDanger) out.push({ section: item.section, items: [] });
    out[out.length - 1].items.push(item);
  }
  return out;
}

const MENU_WIDTH = 240;

/** Raccourci à afficher dans un menu : « ⌘⇧H » sur un clavier Apple, « Ctrl+Maj+H » ailleurs. */
export function useKeyHint(): (...keys: string[]) => string {
  const t = useT();
  const apple = isAppleKeyboard();
  return (...keys) => {
    const names = keys.map(k => shortcutKeyName(k, apple, t.shortcuts));
    return apple ? names.join("") : names.join("+");
  };
}

interface MoreMenuProps {
  items: (MoreItem | false | null | undefined)[];
  label?: string;
  className?: string;
  icon?: ReactNode;
  triggerProps?: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "children" | "onClick">;
}

export function MoreMenu({ items, label, className = "", icon, triggerProps }: MoreMenuProps) {
  const t = useT();
  const name = label ?? t.app.moreActions;
  const list = items.filter((i): i is MoreItem => !!i);
  const ordered = [...list.filter((i) => !i.danger), ...list.filter((i) => i.danger)];
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; up: boolean; max: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const height = ordered.length * 44 + ordered.filter((i) => i.section).length * 28 + 24;
    const viewH = window.visualViewport?.height ?? window.innerHeight;
    const below = viewH - r.bottom - 14;
    const above = r.top - 14;
    // Vers le haut s'il ne tient pas dessous et qu'il y a plus de place dessus. S'il ne tient d'aucun côté (iPhone,
    // menu long), il prend le côté le plus grand et défile : jamais une entrée hors de l'écran (novembre 2026).
    // Aligné sur le bord droit du bouton (il est le plus souvent au bout d'une barre), sans sortir de l'écran.
    const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    if (height > below && height > above) {
      // Ne tient d'aucun côté (ruban agrandi ouvert, petite fenêtre, iPhone) : il prend toute la hauteur de
      // l'écran, quitte à couvrir son bouton, et ne défile que s'il dépasse encore (décembre 2026).
      const max = viewH - 16;
      setPlace({ left, top: Math.max(8, viewH - 8 - Math.min(height, max)), up: false, max });
      return;
    }
    const up = height > below;
    setPlace({ left, top: up ? r.top - 6 : r.bottom + 6, up, max: Math.max(120, up ? above : below) });
  }, [open, ordered.length]);

  useEffect(() => {
    if (!open || !place) return;
    menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]:not(:disabled)")?.focus();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("resize", close);
    // En capture : le canevas arrête la molette avant qu'elle ne remonte jusqu'à la fenêtre.
    window.addEventListener("wheel", close, { passive: true, capture: true });
    return () => {
      document.removeEventListener("pointerdown", away, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close, { capture: true });
    };
  }, [open]);

  const onKey = (e: ReactKeyboardEvent) => {
    if (focusMenuItem(e)) return;
    if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      buttonRef.current?.focus();
      if (e.key === "Tab") return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  if (ordered.length === 0) return null;
  return (
    <>
      <button
        {...triggerProps}
        ref={buttonRef}
        type="button"
        className={`icon-button more-button nodrag ${className}`}
        aria-label={name}
        title={name}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {icon ?? (
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5.5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="18.5" cy="12" r="1.8" />
          </svg>
        )}
      </button>
      {open &&
        place &&
        createPortal(
          <div
            ref={menuRef}
            className={`more-menu nodrag nowheel${place.up ? " is-up" : ""}`}
            role="menu"
            aria-label={name}
            style={{ left: place.left, top: place.top, width: MENU_WIDTH, maxHeight: place.max }}
            onKeyDown={onKey}
          >
            {menuGroups(ordered).map((group, g) => (
              <div
                key={g}
                className={`more-menu-group${g > 0 ? " has-rule" : ""}`}
                role={group.section ? "group" : "none"}
                aria-label={group.section}
              >
                {group.section && (
                  <div className="more-menu-heading" aria-hidden="true">
                    {group.section}
                  </div>
                )}
                {group.items.map((item, k) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    disabled={item.disabled}
                    title={item.title}
                    className={`${item.danger ? "is-danger" : ""}${item.rule && k > 0 ? " has-rule" : ""}`}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                  >
                    <span>{item.label}</span>
                    {item.hint && <kbd>{item.hint}</kbd>}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          portalRoot(buttonRef.current),
        )}
    </>
  );
}
