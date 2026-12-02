// Projet partagé (#131, décembre 2026) : un coauteur me demande de rendre une scène que je tiens. Jusqu'ici la
// demande ne se voyait que dans l'onglet Scène et le menu « Partagé » : une fenêtre la montre dès qu'elle arrive,
// avec « Je la rends », « Voir la scène » et « Plus tard ». « Plus tard » la masque pour la séance ; une nouvelle
// demande (autre scène, autre personne, ou la même refaite) la fait revenir. Rien n'est enregistré.

import { useMemo, useState } from "react";
import { fmt, useT } from "../i18n";
import { useCosmos } from "../store";
import { deviceId } from "../projectLock";
import { sceneAsks, sceneHolders } from "../reservations";

/** Une demande : scène, qui la fait, quand (sa clé change si elle est refaite). */
interface PendingAsk {
  id: string;
  device: string;
  name: string;
  key: string;
}

export function AskNotice() {
  const t = useT();
  const r = t.reservations;
  const shared = useCosmos((s) => s.shared && s.screen === "project");
  const reviewer = useCosmos((s) => s.reviewer);
  const reservations = useCosmos((s) => s.reservations);
  const nodes = useCosmos((s) => s.nodes);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const pending = useMemo<PendingAsk[]>(() => {
    if (!shared || reviewer) return [];
    const me = deviceId();
    const holders = sceneHolders(reservations);
    const out: PendingAsk[] = [];
    for (const [id, asks] of sceneAsks(reservations)) {
      if (holders.get(id)?.device !== me) continue;
      for (const a of asks) out.push({ id, device: a.device, name: a.name, key: `${id}:${a.device}:${a.at}` });
    }
    return out;
  }, [shared, reviewer, reservations]);
  const ask = pending.find((a) => !seen.has(a.key));
  if (!ask) return null;
  const title = nodes.find((n) => n.id === ask.id)?.data.title.trim() || t.manuscript.untitled;
  const others = pending.filter((a) => a.id === ask.id && a.key !== ask.key && !seen.has(a.key));
  const names = [ask, ...others].map((a) => a.name || r.someone).join(", ");
  // Tout ce qui concerne cette scène se règle d'un coup.
  const settle = () => setSeen((prev) => new Set([...prev, ask.key, ...others.map((a) => a.key)]));
  return (
    <div className="trash-notice ask-notice" role="alertdialog" aria-label={fmt(r.askPopup, { name: names, title })}>
      <span>{fmt(r.askPopup, { name: names, title })}</span>
      <button
        type="button"
        className="ghost-button trash-undo"
        onClick={() => {
          useCosmos.getState().returnScene(ask.id);
          settle();
        }}
      >
        {r.askGive}
      </button>
      <button
        type="button"
        className="ghost-button"
        onClick={() => {
          useCosmos.getState().openInManuscript(ask.id);
          settle();
        }}
      >
        {r.askOpen}
      </button>
      <button type="button" className="icon-button trash-notice-close" aria-label={r.askLater} title={r.askLater} onClick={settle}>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
