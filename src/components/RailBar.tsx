// Barre de l'iPhone pliant (#273), wireframes validés le 29 décembre 2026 : sous l'heure, un rond pour revenir aux
// projets, une pilule d'actions (celles de la vue, puis « ⋯ »), et en bas la pilule des quatre vues, en icônes, la vue
// choisie dans un cercle. Garder le doigt sur la pilule montre les noms, comme la barre d'onglets d'iOS ; glisser puis
// lever choisit. Clavier ouvert : la pilule se réduit au rond de la vue, qu'on touche pour la déplier.
// Ouvert à la verticale, la même barre se couche à côté de l'heure et les vues passent en bas, avec leurs noms.

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useCosmos, type View } from "../store";
import { useVocab } from "../vocab";
import type { Rail } from "../safeArea";
import { ViewPill } from "./ViewPill";
import { usePhone } from "./usePhone";
import { onRailMoreClose, RailSlot } from "./railSlots";
import { SharingBadge } from "./SharingBadge";
import { AssistantBadge } from "./AssistantBadge";
import { AtelierBadge } from "./Atelier";
import { AiMenu } from "./AiMenu";
import { ExportMenu } from "./ExportMenu";
import { TodoPanel } from "./TodoPanel";
import { Search } from "./Search";
import { Settings } from "./Settings";

/** Doigt posé sans bouger : les noms des vues se montrent après ce délai (iOS : environ 200 ms). */
const NAMES_MS = 220;

const keyboardOpen = () => document.documentElement.dataset.keyboard === "open";

export function RailBar({ rail, order, current, icons }: { rail: NonNullable<Rail>; order: View[]; current: View; icons: Partial<Record<View, ReactNode>> }) {
  const { t, views } = useVocab();
  const phone = usePhone();
  const status = useCosmos((s) => s.status);
  const save = useCosmos((s) => s.saveNow);
  const title = useCosmos((s) => s.title);
  const setTitle = useCosmos((s) => s.setTitle);
  const setView = useCosmos((s) => s.setView);
  const closeProject = useCosmos((s) => s.closeProject);
  const [more, setMore] = useState(false);
  const [names, setNames] = useState(false);
  const [hot, setHot] = useState<number | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const barRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const held = useRef(false);

  useEffect(() => onRailMoreClose(() => setMore(false)), []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!more && !unfolded) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(".rail-bar, .more-menu, .font-list-menu")) return;
      setMore(false);
      setUnfolded(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMore(false);
      setUnfolded(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [more, unfolded]);

  const go = (v: View) => {
    setView(v);
    setMore(false);
    setUnfolded(false);
  };

  // Noms des vues sous le doigt : seulement en colonne, ouvert à la verticale ils sont toujours écrits.
  const under = (y: number) => {
    const boxes = [...(navRef.current?.querySelectorAll<HTMLElement>(":scope > button") ?? [])].map((b) => b.getBoundingClientRect());
    const at = boxes.findIndex((r) => y >= r.top - 4 && y <= r.bottom + 4);
    return at < 0 ? null : at;
  };
  const release = () => {
    window.clearTimeout(timer.current);
    setNames(false);
    setHot(null);
  };
  const onDown = (e: ReactPointerEvent) => {
    held.current = false;
    // Le clavier et le curseur restent en place : on change de vue, on ne quitte pas le texte pour ça.
    if (keyboardOpen()) return e.preventDefault();
    if (rail === "top" || e.pointerType === "mouse") return;
    const y = e.clientY;
    timer.current = window.setTimeout(() => {
      held.current = true;
      setNames(true);
      setHot(under(y));
    }, NAMES_MS);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (held.current) setHot(under(e.clientY));
  };
  const onUp = (e: ReactPointerEvent) => {
    if (held.current) {
      const at = under(e.clientY);
      const box = navRef.current?.getBoundingClientRect();
      if (at !== null && box && e.clientX > box.left - 24 && e.clientX < box.right + 24) go(order[at]);
    }
    release();
  };

  const search = rail === "top" || !phone;
  const todo = rail !== "top" && !phone && current === "manuscrit";
  return (
    <header ref={barRef} className="rail-bar">
      <button type="button" className="rail-disc tb-back" aria-label={t.home.projects} title={t.home.backHint} onClick={() => closeProject()}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" />
        </svg>
      </button>
      {rail === "top" && (
        <div className="rail-title">
          <RailSlot name="title" />
          <span className="rail-project">{title || t.home.untitled}</span>
        </div>
      )}
      <div className="rail-group">
        <RailSlot name="actions" />
        {search && <Search />}
        {todo && <TodoPanel />}
        <button
          type="button"
          className={`icon-button rail-more is-${status}`}
          aria-label={status === "enregistre" ? t.app.moreOptions : `${t.app.moreOptions} (${t.status[status]})`}
          title={`${t.app.moreOptions} (${t.status[status]})`}
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.8" />
            <circle cx="12" cy="12" r="1.8" />
            <circle cx="19" cy="12" r="1.8" />
          </svg>
        </button>
        {/* Toujours monté : ses raccourcis et ses fenêtres servent même replié. */}
        <div className={`rail-panel-more actions${more ? " is-open" : ""}`}>
          <input
            className="rail-project-name"
            type="text"
            value={title}
            placeholder={t.home.untitled}
            aria-label={t.app.projectTitle}
            autoComplete="off"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
          <button type="button" className="rail-status" title={t.actions.saveHint} onClick={save}>
            <span role="status">{t.status[status]}</span>
          </button>
          <RailSlot name="more" />
          <div className="rail-app-actions">
            <SharingBadge />
            <AssistantBadge />
            <AtelierBadge />
            <AiMenu />
            <ExportMenu />
            {!todo && <TodoPanel />}
            {!search && <Search />}
            <Settings />
          </div>
        </div>
      </div>
      <nav
        ref={navRef}
        className={`views${names ? " is-named" : ""}${unfolded ? " is-unfolded" : ""}`}
        aria-label={t.views.aria}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={release}
        onContextMenu={(e) => e.preventDefault()}
      >
        <ViewPill index={hot ?? order.indexOf(current)} />
        {order.map((v, i) => (
          <button
            key={v}
            type="button"
            className={`${current === v ? "is-current" : ""}${hot === i ? " is-hot" : ""}${hot !== null && hot !== i ? " is-cold" : ""}`}
            aria-label={views[v]}
            aria-current={current === v ? "page" : undefined}
            aria-expanded={current === v && unfolded ? true : undefined}
            onClick={() => {
              // Le doigt resté posé a déjà choisi, en se levant.
              if (held.current) {
                held.current = false;
                return;
              }
              if (keyboardOpen() && !unfolded) setUnfolded(true);
              else go(v);
            }}
          >
            {icons[v]}
            <span className="view-label" aria-hidden="true">
              {views[v]}
            </span>
          </button>
        ))}
      </nav>
    </header>
  );
}
