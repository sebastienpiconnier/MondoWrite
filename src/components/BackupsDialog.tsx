// Fenêtre « Sauvegardes » (#14, #15, backups.ts) : les copies que l'app garde hors des projets, datées, et « Ouvrir
// cette sauvegarde », qui en fait un nouveau projet (jamais par-dessus l'actuel). Ouverte depuis Réglages › Ce projet
// (les sauvegardes du projet ouvert), depuis la page des projets et le menu Fichier du Mac (tous les projets : aussi
// ceux dont le dossier a disparu, c'est là qu'on en a besoin).

import { useEffect, useMemo, useState } from "react";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { fmt, useT } from "../i18n";
import { storage } from "../storage";
import { backupDate, orphanBackups, sortBackups, type BackupInfo } from "../backups";
import { quote } from "../typoRules";
import { MoreMenu } from "./MoreMenu";

interface Listed {
  key: string;
  info: BackupInfo | null;
  names: string[];
}

export function BackupsDialog() {
  const t = useT();
  const b = t.backups;
  const lang = useSettings((s) => s.lang);
  const key = useCosmos((s) => s.backupsFor);
  const inProject = useCosmos((s) => s.screen === "project");
  const title = useCosmos((s) => s.title);
  const [list, setList] = useState<Listed[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Projets connus de l'appareil (pour reconnaître les sauvegardes de projets disparus), null si illisible.
  const [known, setKnown] = useState<string[] | null>(null);
  // Suppression demandée : toujours deux gestes, le focus d'abord sur « Annuler ».
  const [asking, setAsking] = useState<{ keys: string[]; text: string } | null>(null);

  const load = async () => {
    try {
      const all = (await storage.backups?.list()) ?? [];
      setList(all.map((p) => ({ ...p, names: sortBackups(p.names) })));
      setFailed(false);
      setKnown(await storage.list().then((l) => l.map((e) => e.id)).catch(() => null));
    } catch (err) {
      console.error(err);
      setList([]);
      setFailed(true);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const when = useMemo(() => new Intl.DateTimeFormat(lang, { dateStyle: "full", timeStyle: "short" }), [lang]);
  const dateOf = (name: string) => {
    const d = backupDate(name);
    return d ? when.format(d) : name;
  };
  const countOf = (n: number) => (n === 1 ? b.countOne : fmt(b.count, { n }));
  // Le projet ouvert peut se sauvegarder tout de suite, seulement depuis ses propres sauvegardes.
  const own = inProject && !!key && storage.backups?.key() === key;

  const backupNow = async () => {
    setBusy("now");
    setNotice(null);
    const ok = await useCosmos.getState().backupNow();
    setNotice(ok ? b.done : b.failed);
    await load();
    setBusy(null);
  };
  const open = async (projectKey: string, name: string) => {
    setBusy(`${projectKey}/${name}`);
    setNotice(null);
    // Réussie, l'ouverture ferme la fenêtre ; manquée, on le dit ici.
    if (!(await useCosmos.getState().openBackup(projectKey, name))) setNotice(b.openFailed);
    setBusy(null);
  };

  const titleOf = (p: Listed) => p.info?.title || b.untitled;
  const askProject = (p: Listed) =>
    setAsking({ keys: [p.key], text: p.names.length === 1 ? fmt(b.askProjectOne, { title: titleOf(p) }) : fmt(b.askProject, { n: p.names.length, title: titleOf(p) }) });
  const orphans = list && known ? list.filter((p) => orphanBackups([p.key], known).length > 0) : [];
  const askOrphans = () =>
    setAsking({
      keys: orphans.map((p) => p.key),
      text:
        orphans.length === 1
          ? fmt(b.askOrphansOne, { titles: titleOf(orphans[0]) })
          : fmt(b.askOrphans, { n: orphans.length, titles: orphans.map((p) => quote(titleOf(p), lang)).join(", ") }),
    });
  const removeAsked = async () => {
    if (!asking || !storage.backups) return;
    const keys = asking.keys;
    setAsking(null);
    setBusy("remove");
    try {
      for (const k of keys) await storage.backups.removeAll(k);
      setNotice(b.removed);
    } catch (err) {
      console.error(err);
      setNotice(b.removeFailed);
    }
    await load();
    setBusy(null);
  };
  const projectMenu = (p: Listed) => (
    <MoreMenu label={fmt(b.projectMenu, { title: titleOf(p) })} items={[{ label: b.removeProject, danger: true, disabled: busy !== null, onSelect: () => askProject(p) }]} />
  );

  const rows = (p: Listed) => (
    <ul className="backups-list">
      {p.names.map((name) => (
        <li key={name} className="backups-row">
          <span className="backups-date">{dateOf(name)}</span>
          <button type="button" className="ghost-button" disabled={busy !== null} aria-describedby="backups-open-hint" onClick={() => void open(p.key, name)}>
            {busy === `${p.key}/${name}` ? b.opening : b.open}
          </button>
        </li>
      ))}
    </ul>
  );

  const shown = key ? list?.filter((p) => p.key === key) : list;
  return (
    <div className="backups">
      <h2 id="app-dialog-title">{b.title}</h2>
      <p className="settings-hint">{b.intro}</p>
      <p className="settings-hint" id="backups-open-hint">
        {b.openHint}
      </p>
      {own && (
        <p>
          <button type="button" className="ghost-button" disabled={busy !== null} onClick={() => void backupNow()}>
            {b.backupNow}
          </button>
        </p>
      )}
      {notice && (
        <p className="settings-hint" role="status">
          {notice}
        </p>
      )}
      {asking && (
        <div className="backups-confirm" role="alertdialog" aria-labelledby="backups-confirm-text">
          <p id="backups-confirm-text">{asking.text}</p>
          <div className="app-dialog-actions">
            <button type="button" className="ghost-button" autoFocus onClick={() => setAsking(null)}>
              {b.removeNo}
            </button>
            <button type="button" className="ghost-button is-danger" onClick={() => void removeAsked()}>
              {b.removeYes}
            </button>
          </div>
        </div>
      )}
      {list === null ? (
        <p className="settings-hint">{b.loading}</p>
      ) : failed ? (
        <p className="settings-hint" role="alert">
          {b.loadFailed}
        </p>
      ) : key ? (
        <section aria-labelledby="backups-this">
          <div className="backups-head">
            <h3 id="backups-this">{own && title ? title : (shown?.[0]?.info?.title ?? b.thisProject)}</h3>
            {shown?.[0] && shown[0].names.length > 0 && projectMenu(shown[0])}
          </div>
          {shown && shown[0] && shown[0].names.length > 0 ? rows(shown[0]) : <p className="settings-hint">{b.none}</p>}
          <p>
            <button type="button" className="link-button" onClick={() => useCosmos.setState({ backupsFor: null })}>
              {b.showAll}
            </button>
          </p>
        </section>
      ) : list.length === 0 ? (
        <p className="settings-hint">{b.noneAtAll}</p>
      ) : (
        <section aria-label={b.allProjects}>
          {orphans.length > 0 && (
            <p className="backups-orphans">
              <span className="settings-hint">{orphans.length === 1 ? b.orphansHintOne : fmt(b.orphansHint, { n: orphans.length })}</span>
              <button type="button" className="ghost-button is-danger" disabled={busy !== null} onClick={askOrphans}>
                {b.removeOrphans}
              </button>
            </p>
          )}
          {[...list]
            .sort((x, y) => (y.names[0] ?? "").localeCompare(x.names[0] ?? ""))
            .map((p) => (
              <div key={p.key} className="backups-item">
                <details className="backups-project">
                  <summary>
                    {titleOf(p)} <span className="backups-count">{countOf(p.names.length)}</span>
                  </summary>
                  {rows(p)}
                </details>
                {projectMenu(p)}
              </div>
            ))}
        </section>
      )}
    </div>
  );
}
