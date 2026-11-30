// Projet partagé (#131) : un coauteur réorganise, canevas et plan sont en lecture seule ici (structureLock.ts).
import { useEffect, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { deviceId } from "../projectLock";
import { structureHolder } from "../structureLock";

/** Le coauteur qui a la main sur la structure, ou null. Relu toutes les 15 s (la main se rend seule). */
export function useStructureHolder(): { device: string; name: string } | null {
  const shared = useCosmos((s) => s.shared);
  const structure = useCosmos((s) => s.structure);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!shared) return;
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [shared]);
  // Une réorganisation refusée relit l'heure tout de suite.
  const refused = useCosmos((s) => s.structureRefused);
  useEffect(() => {
    if (refused) setNow(Date.now());
  }, [refused]);
  return shared ? structureHolder(structure, deviceId(), now) : null;
}

export function StructureNotice() {
  const t = useT().shared;
  const holder = useStructureHolder();
  if (!holder) return null;
  return (
    <div className="app-alert is-info" role="status">
      <span>{fmt(t.heldBy, { name: holder.name || t.someone })}</span>
    </div>
  );
}
