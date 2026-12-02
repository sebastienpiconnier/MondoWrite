// Bandeau d'un projet partagé ouvert sur iPhone ou iPad dans un dossier hors d'iCloud (#129) : rien n'est imposé, le
// mode Relecteur est conseillé. « Continuer à écrire » l'écarte pour ce projet sur cet appareil.

import { useState } from "react";
import { useCosmos } from "../store";
import { useT } from "../i18n";
import { storage } from "../storage";
import { dismissForeignCloud, foreignCloudDismissed, showsForeignCloudNotice } from "../collabMobile";

export function ForeignCloudNotice() {
  const t = useT();
  const f = t.foreignCloud;
  const shared = useCosmos((s) => s.shared);
  const reviewer = useCosmos((s) => s.reviewer);
  const id = storage.current?.() ?? null;
  const [dismissed, setDismissed] = useState(() => foreignCloudDismissed(id));
  const foreign = !!storage.foreignCloud?.();
  if (!showsForeignCloudNotice({ foreign, shared, reviewer, dismissed })) return null;
  return (
    <div className="app-alert is-info" role="status">
      <span>{f.notice}</span>
      <span className="app-alert-actions">
        <button type="button" className="ghost-button" onClick={() => useCosmos.getState().setReviewer(true)}>
          {f.review}
        </button>
        <button
          type="button"
          className="ghost-button"
          onClick={() => {
            dismissForeignCloud(id);
            setDismissed(true);
          }}
        >
          {f.keepWriting}
        </button>
      </span>
    </div>
  );
}
