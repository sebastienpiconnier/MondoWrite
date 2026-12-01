// Bulle d'une scène tenue par un coauteur (décembre 2026) : un clic dans son texte, ou une frappe refusée, l'ouvre
// près du curseur. Qui la tient et depuis quand, « Lui demander de la rendre » (ou retirer sa demande) et « La
// reprendre… » avec confirmation. Les mêmes actions sont dans l'onglet Scène (chemin au clavier). Ne prend pas le
// focus : on continue de lire ; Échap, un clic ailleurs ou le défilement la ferment.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { deviceId } from "../projectLock";
import { sceneAsks } from "../reservations";
import { HELD_EVENT, sinceLabel, type HeldEventDetail } from "./heldScenes";
import { PersonChip, useSceneHolder } from "./PersonChip";

const WIDTH = 300;

export function HeldBubble() {
  const t = useT().reservations;
  const [at, setAt] = useState<HeldEventDetail | null>(null);
  const [confirm, setConfirm] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const holder = useSceneHolder(at?.id ?? "");
  const asked = useCosmos((s) => (at ? (sceneAsks(s.reservations).get(at.id) ?? []).some((a) => a.device === deviceId()) : false));

  useEffect(() => {
    const open = (e: Event) => {
      const detail = (e as CustomEvent<HeldEventDetail>).detail;
      setConfirm(false);
      setAt(detail);
    };
    window.addEventListener(HELD_EVENT, open);
    return () => window.removeEventListener(HELD_EVENT, open);
  }, []);

  // Une autre vue, un autre projet : la bulle ne montre plus rien de ce qu'on voit.
  const where = useCosmos((s) => `${s.screen}:${s.view}:${s.focusMode}`);
  useEffect(() => setAt(null), [where]);

  useEffect(() => {
    if (!at) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAt(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setAt(null);
    };
    const close = () => setAt(null);
    // Le clic qui ouvre la bulle est déjà passé : on écoute les suivants.
    const timer = setTimeout(() => document.addEventListener("pointerdown", away, true));
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    document.addEventListener("scroll", close, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [at]);

  // La scène est rendue, ou c'est la mienne : plus rien à dire.
  if (!at || !holder || holder.mine) return null;
  const name = holder.name || t.someone;
  const left = Math.max(8, Math.min(at.x - 24, window.innerWidth - WIDTH - 8));
  const below = at.y + 10 + 170 < window.innerHeight;
  const { askScene, reserveScene } = useCosmos.getState();
  return createPortal(
    <div
      ref={ref}
      className="held-bubble"
      role="dialog"
      aria-label={fmt(t.bubbleAria, { name })}
      style={{ left, top: below ? at.y + 10 : undefined, bottom: below ? undefined : window.innerHeight - at.y + 24, width: WIDTH, ["--author" as string]: `var(--pov-${holder.color})` }}
    >
      <p className="held-bubble-head">
        <PersonChip name={name} color={holder.color} />
        <span role="status">
          {fmt(t.writing, { name, since: sinceLabel(holder.since) })} {t.readOnly}
        </span>
      </p>
      {asked && <p className="held-bubble-asked">{fmt(t.asked, { name })}</p>}
      {confirm ? (
        <div className="held-bubble-actions" role="alertdialog" aria-label={t.takeBack}>
          <span>{fmt(t.takeBackConfirm, { name })}</span>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              reserveScene(at.id, true);
              setAt(null);
            }}
          >
            {t.confirm}
          </button>
          <button type="button" className="ghost-button" autoFocus onClick={() => setConfirm(false)}>
            {t.cancel}
          </button>
        </div>
      ) : (
        <div className="held-bubble-actions">
          <button type="button" className="ghost-button" onClick={() => askScene(at.id, asked)}>
            {asked ? t.askCancel : t.ask}
          </button>
          <button type="button" className="ghost-button" onClick={() => setConfirm(true)}>
            {t.takeBack}
          </button>
          <button type="button" className="icon-button held-bubble-close" aria-label={t.close} title={t.close} onClick={() => setAt(null)}>
            ×
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
