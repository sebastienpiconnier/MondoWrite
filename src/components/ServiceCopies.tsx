// Copies de conflit d'un service de synchronisation (#132, serviceCopies.ts) : bandeau quand le dossier du projet en
// contient, et fenêtre « Deux versions du même fichier » (dialogue `copies`) : comparaison, puis garder l'une ou l'autre.
import { useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { diffText, markdownPlain } from "../textDiff";
import { META_FILE, SCREENPLAY_FILE } from "../storage/paths";
import { copiesService, type ServiceCopy } from "../serviceCopies";
import { storage } from "../storage";
import { DiffView } from "./VersionsDialog";

type T = ReturnType<typeof useT>;

/** Nom du service : celui du dossier du projet s'il est reconnu, sinon « ton service de synchronisation ». */
function serviceName(copies: readonly ServiceCopy[], t: T): string {
  const service = copiesService(copies, storage.syncService?.() ?? null);
  return service ? t.serviceCopies.services[service] : t.serviceCopies.services.several;
}

/** Ce que contient le fichier, dit en clair. */
function fileLabel(copy: ServiceCopy, t: T, titleOf: (id: string) => string | null, sceneWord: (id: string) => string | null): string {
  const s = t.serviceCopies;
  if (copy.original === SCREENPLAY_FILE) return s.screenplay;
  if (copy.original === META_FILE) return s.meta;
  const card = /^(?:cartes|corbeille)\/([^/]+)\.md$/.exec(copy.original)?.[1];
  if (card) {
    const title = titleOf(card);
    if (title !== null) return fmt(s.card, { title: title || t.manuscript.untitled });
  }
  const scene = /^manuscrit\/([^/]+)\.md$/.exec(copy.original)?.[1];
  if (scene) {
    const title = sceneWord(scene);
    if (title !== null) return fmt(s.scene, { title: title || t.manuscript.untitled });
  }
  return fmt(s.other, { path: copy.original });
}

/** Texte comparé : sans les marques du Markdown pour une carte ou une scène, tel quel pour le reste. */
const readable = (path: string, text: string) => (path.endsWith(".md") ? markdownPlain(text) : text);

export function ServiceCopiesNotice() {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const copies = useCosmos((s) => s.serviceCopies);
  const [later, setLater] = useState(0);
  if (copies.length === 0 || later === copies.length) return null;
  const s = t.serviceCopies;
  const count = copies.length === 1 ? s.fileOne : fmt(s.fileMany, { n: copies.length.toLocaleString(lang) });
  return (
    <div className="app-alert is-info" role="status">
      <span>{fmt(s.notice, { service: serviceName(copies, t), count })}</span>
      <button type="button" className="ghost-button" onClick={() => useCosmos.getState().setDialog("copies")}>
        {s.compare}
      </button>
      <button type="button" className="ghost-button" onClick={() => setLater(copies.length)}>
        {t.changes.later}
      </button>
    </div>
  );
}

export function ServiceCopiesDialog() {
  const t = useT();
  const s = t.serviceCopies;
  const copies = useCosmos((st) => st.serviceCopies);
  const texts = useCosmos((st) => st.serviceCopyTexts);
  const known = useCosmos((st) => st.lastFiles);
  const nodes = useCosmos((st) => st.nodes);
  const trash = useCosmos((st) => st.trash);
  const [busy, setBusy] = useState("");
  const titleOf = (id: string) => {
    const card = nodes.find((n) => n.id === id)?.data ?? trash.find((e) => e.id === id);
    return card ? card.title.trim() : null;
  };
  const { keepOriginal, keepServiceCopy } = useCosmos.getState();
  const act = (copy: string, run: (copy: string) => Promise<void>) => async () => {
    setBusy(copy);
    try {
      await run(copy);
    } catch (err) {
      console.error(err);
    } finally {
      setBusy("");
    }
  };
  return (
    <div className="changes-dialog">
      <h2>{s.title}</h2>
      <p className="settings-hint">{s.intro}</p>
      {copies.length === 0 && <p>{s.none}</p>}
      {copies.map((copy) => {
        const label = fileLabel(copy, t, titleOf, titleOf);
        const mine = known[copy.original] ?? "";
        const theirs = texts[copy.copy] ?? "";
        const same = mine === theirs;
        const name = copy.copy.slice(copy.copy.lastIndexOf("/") + 1);
        return (
          <section key={copy.copy} className="changes-scene" aria-label={label}>
            <h3>{label}</h3>
            <p className="settings-hint">
              {serviceName([copy], t)} · {fmt(s.copyName, { name })}
            </p>
            {same ? (
              <p>{s.same}</p>
            ) : (
              <div className={`versions-text${copy.original.endsWith(".md") ? "" : " is-script"}`}>
                <DiffView parts={diffText(readable(copy.original, mine), readable(copy.original, theirs)).parts} removedAria={t.changes.removedAria} addedAria={t.changes.addedAria} />
              </div>
            )}
            <div className="changes-actions">
              <button type="button" className="ghost-button" disabled={!!busy} onClick={act(copy.copy, keepOriginal)}>
                {s.keepMine}
              </button>
              {!same && (
                <button type="button" className="ghost-button" disabled={!!busy} onClick={act(copy.copy, keepServiceCopy)}>
                  {s.keepCopy}
                </button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
