// « Je prends cette scène » / « Je la rends » d'un projet partagé (#131, reservations.ts), dans l'onglet Scène du
// Manuscrit et du Scénario. Rien hors d'un projet partagé.
import { useId, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { deviceId } from "../projectLock";
import { sceneHolders, readReservations } from "../reservations";
import { lastEdits } from "../sceneJournal";
import { sinceLabel } from "./heldScenes";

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
  const [asking, setAsking] = useState(false);
  const hintId = useId();
  if (!shared) return null;
  const me = deviceId();
  const holder = sceneHolders(reservations).get(id);
  const mineToo = !!reservations[me] && readReservations(reservations[me]).scenes.some((s) => s.id === id);
  const { reserveScene, returnScene } = useCosmos.getState();

  if (holder && holder.device === me) {
    return (
      <div className="scene-reservation">
        <span>{fmt(t.mine, { since: sinceLabel(holder.since) })}</span>
        <button type="button" className="ghost-button" onClick={() => returnScene(id)}>
          {t.give}
        </button>
      </div>
    );
  }
  if (holder) {
    const name = holder.name || t.someone;
    return (
      <div className="scene-reservation is-held">
        <span>{fmt(t.heldBy, { name, since: sinceLabel(holder.since) })}</span>
        {mineToo && <span>{fmt(t.lost, { name })}</span>}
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
          <span>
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
 * Repère d'une scène dans les listes d'un projet partagé : réservée par un coauteur (cadenas), ou modifiée en dernier
 * par un coauteur. Rien quand c'est cet appareil, ni hors d'un projet partagé.
 */
export function SceneShareMark({ id }: { id: string }) {
  const t = useT().reservations;
  // Une chaîne (sélecteur stable) : « h » ou « e », puis le texte.
  const mark = useCosmos((s) => {
    if (!s.shared) return "";
    const me = deviceId();
    const holder = sceneHolders(s.reservations).get(id);
    if (holder && holder.device !== me) return "h" + fmt(t.heldBy, { name: holder.name || t.someone, since: sinceLabel(holder.since) });
    const edit = lastEdits(s.sceneEdits).get(id);
    if (edit && edit.device !== me) return "e" + fmt(t.editedBy, { name: edit.name || t.someone, when: sinceLabel(edit.at) });
    return "";
  });
  if (!mark) return null;
  const held = mark[0] === "h";
  const text = mark.slice(1);
  return (
    <span className={`scene-share-mark${held ? " is-held" : ""}`} title={text}>
      <span aria-hidden="true">{held ? "🔒" : "✎"}</span>
      <span className="sr-only">{text}</span>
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
