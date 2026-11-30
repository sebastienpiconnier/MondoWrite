// Voir les changements des coauteurs (#135, seenScenes.ts) : bandeau à l'ouverture d'un projet partagé, et fenêtre
// « Changements de tes coauteurs » (dialogue `changes`) : une comparaison par scène, Accepter, Revenir à ma version.
import { useMemo, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { diffText, markdownPlain } from "../textDiff";
import { changeAuthors, structureChanges, type SceneChange, type StructureChange } from "../seenScenes";
import { heldByOthers } from "../reservations";
import { deviceId } from "../projectLock";
import { sinceLabel } from "./heldScenes";
import { DiffView } from "./VersionsDialog";

/** Changements à relire, recalculés quand le texte, le journal ou la dernière visite changent. */
export function useCoauthorChanges(): SceneChange[] {
  const shared = useCosmos((s) => s.shared);
  const seen = useCosmos((s) => s.seen);
  const edits = useCosmos((s) => s.sceneEdits);
  const manuscript = useCosmos((s) => s.manuscript);
  const screenplay = useCosmos((s) => s.screenplay);
  const nodes = useCosmos((s) => s.nodes);
  return useMemo(
    () => (shared && seen ? useCosmos.getState().coauthorChanges() : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shared, seen, edits, manuscript, screenplay, nodes],
  );
}

/** Réorganisations des coauteurs depuis la dernière visite (seulement listées). */
export function useStructureChanges(): StructureChange[] {
  const shared = useCosmos((s) => s.shared);
  const structure = useCosmos((s) => s.structure);
  const since = useCosmos((s) => s.lastVisit);
  return useMemo(() => (shared ? structureChanges(structure, deviceId(), since) : []), [shared, structure, since]);
}

/** « Eddy a réorganisé le canevas ou le plan depuis ta dernière visite. » */
function movedSentence(moves: readonly StructureChange[], t: ReturnType<typeof useT>, lang: string): string {
  const names = [...new Set(moves.map((m) => m.name || t.reservations.someone))];
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
  return fmt(t.changes.moved, { names: list, verb: names.length > 1 ? t.changes.movedMany : t.changes.movedOne });
}

/** « Camille et Eddy ont modifié 3 scènes depuis ta dernière visite. » */
export function changesSentence(changes: readonly SceneChange[], t: ReturnType<typeof useT>, lang: string): string {
  const c = t.changes;
  const names = changeAuthors(changes).map((n) => n || t.reservations.someone);
  const list = new Intl.ListFormat(lang, { type: "conjunction" }).format(names);
  const count = changes.length === 1 ? c.sceneOne : fmt(c.sceneMany, { n: changes.length.toLocaleString(lang) });
  return fmt(c.notice, { names: list, verb: names.length > 1 ? c.haveMany : c.hasOne, count });
}

export function CoauthorNotice() {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const on = useCosmos((s) => s.changesNotice);
  const changes = useCoauthorChanges();
  const moves = useStructureChanges();
  if (!on || (changes.length === 0 && moves.length === 0)) return null;
  const { setChangesNotice, setDialog } = useCosmos.getState();
  return (
    <div className="app-alert is-info" role="status">
      <span>{[changes.length > 0 ? changesSentence(changes, t, lang) : "", moves.length > 0 ? movedSentence(moves, t, lang) : ""].filter(Boolean).join(" ")}</span>
      <button
        type="button"
        className="ghost-button"
        onClick={() => {
          setChangesNotice(false);
          setDialog("changes");
        }}
      >
        {t.changes.see}
      </button>
      <button type="button" className="ghost-button" onClick={() => setChangesNotice(false)}>
        {t.changes.later}
      </button>
    </div>
  );
}

export function CoauthorChangesDialog() {
  const t = useT();
  const c = t.changes;
  const changes = useCoauthorChanges();
  const moves = useStructureChanges();
  const kind = useCosmos((s) => s.kind);
  const nodes = useCosmos((s) => s.nodes);
  const reservations = useCosmos((s) => s.reservations);
  const [message, setMessage] = useState("");
  const held = heldByOthers(reservations, deviceId());
  const plain = (text: string) => (kind === "scenario" ? text : markdownPlain(text));
  const titleOf = (id: string) => nodes.find((n) => n.id === id)?.data.title.trim() || t.manuscript.untitled;
  const { acceptChanges, revertChange, openInManuscript, setDialog } = useCosmos.getState();
  return (
    <div className="changes-dialog">
      <h2>{c.title}</h2>
      <p className="settings-hint">{c.intro}</p>
      {message && (
        <p role="status" className="changes-message">
          {message}
        </p>
      )}
      {moves.length > 0 && (
        <section className="changes-scene" aria-label={c.structureTitle}>
          <h3>{c.structureTitle}</h3>
          <p className="settings-hint">{c.structureHint}</p>
          <ul>
            {moves.map((m) => (
              <li key={m.device}>{fmt(c.structureLine, { name: m.name || t.reservations.someone, when: sinceLabel(m.at) })}</li>
            ))}
          </ul>
        </section>
      )}
      {changes.length === 0 ? (
        moves.length === 0 && <p>{c.none}</p>
      ) : (
        <>
          <button type="button" className="ghost-button" onClick={() => acceptChanges(changes.map((x) => x.id))}>
            {c.acceptAll}
          </button>
          {changes.map((change) => {
            const name = change.by.name || t.reservations.someone;
            const holder = held.get(change.id);
            const diff = diffText(plain(change.before), plain(change.after));
            return (
              <section key={change.id} className="changes-scene" aria-label={titleOf(change.id)}>
                <h3>{titleOf(change.id)}</h3>
                <p className="settings-hint">
                  {fmt(c.by, { name, when: sinceLabel(change.by.at) })}
                  {!change.before.trim() && ` ${c.newScene}`}
                </p>
                <div className={`versions-text${kind === "scenario" ? " is-script" : ""}`}>
                  <DiffView parts={diff.parts} removedAria={c.removedAria} addedAria={c.addedAria} />
                </div>
                <div className="changes-actions">
                  <button type="button" className="ghost-button" onClick={() => acceptChanges([change.id])}>
                    {c.accept}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    disabled={!!holder}
                    title={holder ? fmt(c.held, { name: holder.name || t.reservations.someone }) : undefined}
                    onClick={async () => {
                      if (await revertChange(change.id)) setMessage(fmt(c.reverted, { name }));
                    }}
                  >
                    {c.revert}
                  </button>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setDialog(null);
                      openInManuscript(change.id);
                    }}
                  >
                    {c.open}
                  </button>
                </div>
                {holder && <p className="settings-hint">{fmt(c.held, { name: holder.name || t.reservations.someone })}</p>}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
