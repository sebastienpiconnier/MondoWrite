// « Je prends cette scène » / « Je la rends » d'un projet partagé (#131, reservations.ts), dans l'onglet Scène du
// Manuscrit et du Scénario. Rien hors d'un projet partagé.
import { useId, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { deviceId } from "../projectLock";
import { sceneHolders, readReservations } from "../reservations";
import { lastEdits } from "../sceneJournal";
import { sinceLabel } from "./heldScenes";
import { PersonChip, SceneHolderChip, useSceneHolder } from "./PersonChip";
import { colorOf } from "../authors";
import { holdersCount, sceneAsks, type HolderFilter } from "../reservations";

export function SceneReservation({ id }: { id: string }) {
  return (
    <>
      <SceneReservationControls id={id} />
      <SceneEditedBy id={id} />
    </>
  );
}

function SceneReservationControls({ id }: { id: string }) {
  const t = useT().reservations;
  const shared = useCosmos((s) => s.shared);
  const reservations = useCosmos((s) => s.reservations);
  const authors = useCosmos((s) => s.authors);
  const [asking, setAsking] = useState(false);
  const hintId = useId();
  if (!shared) return null;
  const me = deviceId();
  const holder = sceneHolders(reservations).get(id);
  const mineToo = !!reservations[me] && readReservations(reservations[me]).scenes.some((s) => s.id === id);
  const asks = sceneAsks(reservations).get(id) ?? [];
  const { reserveScene, returnScene, askScene } = useCosmos.getState();
  const chip = (device: string, name: string, label: string) => <PersonChip name={name || t.someone} color={colorOf(authors, device)} label={label} />;

  if (holder && holder.device === me) {
    const names = asks.map((a) => a.name || t.someone);
    return (
      <div className="scene-reservation is-mine">
        {chip(me, holder.name, fmt(t.heldByMe, { since: sinceLabel(holder.since) }))}
        <span>{fmt(t.mine, { since: sinceLabel(holder.since) })}</span>
        {names.length > 0 && <strong className="scene-reservation-asked">{fmt(names.length > 1 ? t.askedByMany : t.askedByOne, { names: names.join(", ") })}</strong>}
        <button type="button" className="ghost-button" onClick={() => returnScene(id)}>
          {t.give}
        </button>
      </div>
    );
  }
  if (holder) {
    const name = holder.name || t.someone;
    const mineAsk = asks.some((a) => a.device === me);
    return (
      <div className="scene-reservation is-held" style={{ ["--author" as string]: `var(--pov-${colorOf(authors, holder.device)})` }}>
        {chip(holder.device, holder.name, fmt(t.heldBy, { name, since: sinceLabel(holder.since) }))}
        <span>{fmt(t.writing, { name, since: sinceLabel(holder.since) })}</span>
        {mineToo && <span>{fmt(t.lost, { name })}</span>}
        {mineAsk && <span role="status">{fmt(t.asked, { name })}</span>}
        {asking ? (
          <span role="alertdialog" aria-label={t.takeBack} className="scene-reservation-ask">
            <span>{fmt(t.takeBackConfirm, { name })}</span>
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                reserveScene(id, true);
                setAsking(false);
              }}
            >
              {t.confirm}
            </button>
            <button type="button" className="ghost-button" autoFocus onClick={() => setAsking(false)}>
              {t.cancel}
            </button>
          </span>
        ) : (
          <span className="scene-reservation-actions">
            {mineAsk ? (
              <button type="button" className="ghost-button" onClick={() => askScene(id, true)}>
                {t.askCancel}
              </button>
            ) : (
              <button type="button" className="ghost-button" onClick={() => askScene(id)}>
                {t.ask}
              </button>
            )}
            {mineToo && (
              <button type="button" className="ghost-button" onClick={() => returnScene(id)}>
                {t.give}
              </button>
            )}
            <button type="button" className="ghost-button" onClick={() => setAsking(true)}>
              {t.takeBack}
            </button>
          </span>
        )}
      </div>
    );
  }
  return (
    <div className="scene-reservation">
      <button type="button" className="ghost-button" aria-describedby={hintId} onClick={() => reserveScene(id)}>
        {t.take}
      </button>
      <small id={hintId} className="settings-hint">
        {t.takeHint}
      </small>
    </div>
  );
}

/**
 * Repère d'une scène dans les listes d'un projet partagé : la pastille de la personne qui la tient (moi compris :
 * on voit d'un coup d'œil ce qui est à soi et ce qui est aux autres), sinon « ✎ » si un coauteur l'a modifiée en
 * dernier. Rien hors d'un projet partagé.
 */
export function SceneShareMark({ id }: { id: string }) {
  const t = useT().reservations;
  const held = useSceneHolder(id);
  const edited = useCosmos((s) => {
    if (!s.shared) return "";
    const edit = lastEdits(s.sceneEdits).get(id);
    return edit && edit.device !== deviceId() ? fmt(t.editedBy, { name: edit.name || t.someone, when: sinceLabel(edit.at) }) : "";
  });
  if (held) return <SceneHolderChip id={id} className="scene-share-mark" />;
  if (!edited) return null;
  return (
    <span className="scene-share-mark" title={edited}>
      <span aria-hidden="true">✎</span>
      <span className="sr-only">{edited}</span>
    </span>
  );
}

/** « Modifiée par Eddy, mardi » sous la réservation, dans l'onglet Scène. */
export function SceneEditedBy({ id }: { id: string }) {
  const t = useT().reservations;
  const text = useCosmos((s) => {
    if (!s.shared) return "";
    const edit = lastEdits(s.sceneEdits).get(id);
    if (!edit) return "";
    return edit.device === deviceId() ? fmt(t.editedByMe, { when: sinceLabel(edit.at) }) : fmt(t.editedBy, { name: edit.name || t.someone, when: sinceLabel(edit.at) });
  });
  return text ? <small className="scene-edited-by">{text}</small> : null;
}

/** « Scènes réservées » : toutes, les miennes, les libres, celles de chaque coauteur. Seulement si des scènes sont prises. */
export function HolderFilterSelect({ value, onChange, className }: { value: HolderFilter; onChange: (v: HolderFilter) => void; className?: string }) {
  const t = useT().reservations;
  // Une chaîne (sélecteur stable) : les coauteurs qui tiennent des scènes, et si j'en tiens.
  const key = useCosmos((s) => {
    if (!s.shared) return "";
    const holders = sceneHolders(s.reservations);
    if (holders.size === 0) return "";
    const me = deviceId();
    return JSON.stringify({ mine: [...holders.values()].filter((h) => h.device === me).length, others: holdersCount(holders, me) });
  });
  if (!key) return null;
  const { mine, others } = JSON.parse(key) as { mine: number; others: { device: string; name: string; n: number }[] };
  const count = (n: number) => fmt(n === 1 ? t.countOne : t.countMany, { n });
  return (
    <label className={`ms-pov-filter ${className ?? ""}`}>
      <span>{t.filter}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as HolderFilter)}>
        <option value="">{t.filterAll}</option>
        {mine > 0 && <option value="mine">{`${t.filterMine} · ${count(mine)}`}</option>}
        {others.map((o) => (
          <option key={o.device} value={`d:${o.device}`}>
            {`${fmt(t.filterOf, { name: o.name || t.someone })} · ${count(o.n)}`}
          </option>
        ))}
        <option value="free">{t.filterFree}</option>
      </select>
    </label>
  );
}
