// Contenu de la fenêtre « Corbeille » : les cartes supprimées, à remettre à leur place ou à supprimer
// pour de bon. Chaque geste est une étape d'annulation, comme la suppression elle-même.

import { TrashBin } from "./TrashBin";
import { flyFromBin, flyToBin, lookOfCard } from "../motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { typeColor } from "../types";
import { useVocab } from "../vocab";

export function TrashList() {
  const { t, types } = useVocab();
  const lang = useSettings((s) => s.lang);
  const trash = useCosmos((s) => s.trash);
  const restore = useCosmos((s) => s.restoreFromTrash);
  const purge = useCosmos((s) => s.purgeTrash);
  const x = t.trash;
  const day = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    return new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", year: "numeric" }).format(new Date(y, m - 1, d));
  };

  return (
    <div className="trash">
      <h2 id="app-dialog-title">{x.title}</h2>
      {trash.length === 0 ? (
        <p className="muted">{x.empty}</p>
      ) : (
        <>
          <p className="muted">{x.intro}</p>
          <ul className="trash-list">
            {trash.map((card) => {
              const title = card.title.trim() || t.bible.untitled;
              return (
                <li key={card.id}>
                  <span className="card-dot" style={{ background: typeColor(card.type) }} />
                  <span className="trash-name">
                    <strong>{title}</strong>
                    <span className="muted">
                      {types[card.type].label} · {fmt(x.deletedOn, { date: day(card.trashed.date) })}
                      {card.trashed.scene ? ` · ${x.withScene}` : ""}
                    </span>
                  </span>
                  <button type="button" className="ghost-button" aria-label={fmt(x.restoreAria, { title })} onClick={() => restore(card.id)}>
                    {x.restore}
                  </button>
                  <button type="button" className="ghost-button is-danger" aria-label={fmt(x.purgeAria, { title })} onClick={() => purge(card.id)}>
                    {x.purge}
                  </button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="link-button trash-purge" onClick={() => purge()}>
            {x.purgeAll}
          </button>
        </>
      )}
    </div>
  );
}

/** Durée d'affichage du message après une suppression (en pause tant que le pointeur ou le focus y sont). */
export const TRASH_NOTICE_MS = 4000;

/** Message après une suppression : la carte est dans la corbeille ; Annuler ou aller la voir. */
export function TrashNotice() {
  const t = useT();
  const notice = useCosmos((s) => s.trashNotice);
  const clear = useCosmos((s) => s.clearTrashNotice);
  // Le message s'efface seul après quatre secondes ; la corbeille, elle, garde la carte. Survol ou focus
  // clavier le mettent en pause (le temps d'atteindre « Annuler »), le compte repart en sortant.
  const [paused, setPaused] = useState({ pointer: false, focus: false });
  const held = paused.pointer || paused.focus;
  useEffect(() => {
    setPaused({ pointer: false, focus: false });
  }, [notice?.at]);
  useEffect(() => {
    if (!notice || held) return;
    const timer = window.setTimeout(() => {
      if (useCosmos.getState().trashNotice?.at === notice.at) clear();
    }, TRASH_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice, clear, held]);
  // Carte supprimée du canevas (#265) : au moment où l'état change, la page la montre encore. Sa place et son allure sont
  // lues là ; sa copie devient ensuite la corbeille du message. Une seule copie, même pour plusieurs cartes.
  const binRef = useRef<HTMLSpanElement>(null);
  const gone = useRef<{ at: number; id: string; look: NonNullable<ReturnType<typeof lookOfCard>> } | null>(null);
  const [filling, setFilling] = useState(0);
  useEffect(
    () =>
      useCosmos.subscribe((s, prev) => {
        if (s.trashNotice === prev.trashNotice) return;
        gone.current = null;
        if (!s.trashNotice || s.trashNotice.merged) return;
        const kept = new Set(s.nodes.map((n) => n.id));
        for (const n of prev.nodes) {
          const look = kept.has(n.id) ? null : lookOfCard(n.id);
          if (look) {
            gone.current = { at: s.trashNotice.at, id: n.id, look };
            break;
          }
        }
      }),
    [],
  );
  useLayoutEffect(() => {
    const from = gone.current;
    if (!notice || from?.at !== notice.at || !binRef.current) return;
    setFilling(notice.at);
    void flyToBin(from.look, binRef.current);
  }, [notice]);
  if (!notice) return null;
  const merged = notice.merged;
  const text = merged?.inserted
    ? merged.into
      ? fmt(t.insertCard.done, { into: merged.into })
      : t.insertCard.doneUntitled
    : merged
      ? (notice.title && merged.into ? fmt(t.merge.done, { from: notice.title, into: merged.into }) : t.merge.doneUntitled) : notice.count > 1 ? fmt(t.trash.movedMany, { n: notice.count }) : notice.title ? fmt(t.trash.moved, { title: notice.title }) : t.trash.movedUntitled;
  return (
    <div
      className="trash-notice"
      role="status"
      key={notice.at}
      onPointerEnter={(e) => e.pointerType === "mouse" && setPaused((p) => ({ ...p, pointer: true }))}
      onPointerLeave={() => setPaused((p) => ({ ...p, pointer: false }))}
      onFocus={() => setPaused((p) => ({ ...p, focus: true }))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused((p) => ({ ...p, focus: false }));
      }}
    >
      {!merged && <TrashBin binRef={binRef} filling={filling === notice.at} />}
      <span>{text}</span>
      <button
        type="button"
        className="ghost-button trash-undo"
        onClick={() => {
          const back = gone.current;
          if (back?.at === notice.at) flyFromBin(back.id, binRef.current);
          if (merged) useCosmos.getState().undoMerge(merged.undo);
          else useCosmos.getState().undo();
          clear();
        }}
      >
        {t.trash.undo}
      </button>
      <button type="button" className="ghost-button trash-open" onClick={() => useCosmos.getState().setDialog("trash")}>
        {t.trash.see}
      </button>
      <button type="button" className="icon-button trash-notice-close" aria-label={t.gallery.close} title={t.gallery.close} onClick={clear}>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
