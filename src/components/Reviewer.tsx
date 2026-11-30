// Mode Relecteur (#130, reviewer.ts) : réglage du projet ouvert sur cet appareil (Réglages › Ce projet), bandeau
// tant qu'il est allumé, et « Reprendre les commentaires d'un .zip » pour l'auteur qui reçoit la relecture.
import { useId, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { storage } from "../storage";

export function ReviewerSettings() {
  const t = useT().reviewer;
  const reviewer = useCosmos((s) => s.reviewer);
  const [said, setSaid] = useState("");
  const ids = { box: useId(), hint: useId(), importHint: useId() };
  const bring = async () => {
    const file = await storage.pickFile(t.importLabel, ["zip"]);
    if (!file) return;
    const out = await useCosmos.getState().importComments(file.data);
    if (!out) setSaid(t.importFailed);
    else if (out.added === 0) setSaid(t.importNone);
    else setSaid(out.detached > 0 ? fmt(t.importedDetached, { n: out.added, d: out.detached }) : fmt(t.imported, { n: out.added }));
  };
  return (
    <>
      <label className="settings-check" htmlFor={ids.box}>
        <input id={ids.box} type="checkbox" checked={reviewer} aria-describedby={ids.hint} onChange={(e) => useCosmos.getState().setReviewer(e.target.checked)} />
        {t.label}
      </label>
      <p className="settings-hint" id={ids.hint}>
        {t.hint}
      </p>
      {!reviewer && (
        <>
          <button type="button" className="ghost-button" aria-describedby={ids.importHint} onClick={() => void bring()}>
            {t.importTitle}
          </button>
          <p className="settings-hint" id={ids.importHint}>
            {t.importHint}
          </p>
          {said && (
            <p className="settings-hint" role="status">
              {said}
            </p>
          )}
        </>
      )}
    </>
  );
}

export function ReviewerNotice() {
  const t = useT().reviewer;
  const on = useCosmos((s) => s.reviewer && s.screen === "project");
  if (!on) return null;
  return (
    <div className="app-alert is-info" role="status">
      <span>{t.banner}</span>
      <button type="button" className="ghost-button" onClick={() => useCosmos.getState().setReviewer(false)}>
        {t.stop}
      </button>
    </div>
  );
}
