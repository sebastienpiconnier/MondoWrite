// Écran d'accueil : on choisit le projet sur lequel travailler, ou on en crée un.
// Affiché à chaque lancement et depuis le bouton « Projets » de la barre du haut.
// Disposition (novembre 2026, d'après la maquette « Liquid Glass ») : barre latérale (bibliothèque filtrée par type,
// raccourcis pour commencer, dossier cloud, profil), puis la page : phrase d'accueil, reprise, projets en couvertures
// ou en lignes, nouveau projet et grands exemples. Sur téléphone, la barre latérale passe au-dessus, en pastilles.

import { openGuide } from "../help";
import { LoadingProject } from "./LoadingProject";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { interactiveOffered } from "../interactive";
import { useCosmos } from "../store";
import { storage, type ProjectEntry } from "../storage";
import { PROJECT_KINDS, type ProjectKind } from "../types";
import { Settings } from "./Settings";
import { ScrivenerChoice } from "./ScrivenerImport";
import { BrandMark, Wordmark } from "./BrandMark";
import { ExamplesPanel } from "./ExamplesPanel";
import { greeting } from "../greeting";
import { authorName, hasProfile } from "../profile";
import { MoreMenu } from "./MoreMenu";
import { LIST_TOOLS_MIN, PROJECT_SORTS, coverTone, hasBothKinds, kindCounts, listProjects, readListPrefs, writeListPrefs, type KindFilter, type ListPrefs, type ProjectSort, type ProjectView } from "../projectList";
import { readSpot } from "../resume";
import { vocab } from "../vocab";
import { sendCommand } from "../commands";
import { useNativeHomeToolbar } from "../nativeToolbar";
import { readCoverThumbs } from "../coverThumbs";

/**
 * Couverture d'un projet : son image (`pitch.visuel`, vignette gardée sur l'appareil par coverThumbs.ts) si elle
 * est connue, sinon une couverture dessinée (teinte tirée de son identifiant, type en petites capitales, titre).
 */
function Cover({ p, title, kindLabel, thumb, small = false }: { p: ProjectEntry; title: string; kindLabel: string; thumb?: string; small?: boolean }) {
  const kind = p.kind ?? "roman";
  if (thumb) {
    return (
      <span className={`home-cover has-image${small ? " is-small" : ""}`} aria-hidden="true">
        <img src={thumb} alt="" loading="lazy" decoding="async" />
      </span>
    );
  }
  return (
    <span className={`home-cover is-${kind}${small ? " is-small" : ""}`} style={{ "--cover": `var(--pov-${coverTone(p.id)})` } as CSSProperties} aria-hidden="true">
      {/* Petite couverture (reprise) : la teinte seule, le titre est écrit à côté. */}
      {!small && <span className="home-cover-kind">{kindLabel}</span>}
      {!small && <span className="home-cover-title">{title}</span>}
    </span>
  );
}

export function Home() {
  const t = useT();
  const h = t.home;
  const lang = useSettings((s) => s.lang);
  const profile = useSettings((s) => s.profile);
  // Roman interactif (lot 0) : proposé seulement si l'auteur a activé l'option expérimentale.
  const offerInteractive = useSettings((s) => interactiveOffered(s.experimental));
  const projects = useCosmos((s) => s.projects);
  // Calculée à l'affichage de la page (l'heure du moment) ; la tournure ne change pas d'un rendu à l'autre.
  const welcome = useMemo(() => greeting(t.home.greeting, new Date(), profile.firstName, projects), [t, profile.firstName, projects]);
  const hiddenProjects = useCosmos((s) => s.hiddenProjects);
  const openFailed = useCosmos((s) => s.openFailed);
  const openError = useCosmos((s) => s.openError);
  const notice = useCosmos((s) => s.homeNotice);
  const importNotice = useCosmos((s) => s.importNotice);
  const { openProject, openFolder, createProject, tryExample, tryStoryExample, hideProject, showProject, deleteProject, importFile, chooseCloudFolder, leaveCloudFolder, gatherStrayProjects } = useCosmos.getState();

  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<ProjectKind>("roman");
  const [interactive, setInteractive] = useState(false);
  // Option coupée entre-temps : on ne crée jamais un roman interactif qui ne serait plus proposé.
  const wantsInteractive = interactive && offerInteractive;
  const [busy, setBusy] = useState(false);
  // Projets synchronisés devenus inaccessibles (iCloud coupé, dossier cloud introuvable) : on le dit, sans alarmer.
  const [cloudIssue, setCloudIssue] = useState<"icloud" | "folder" | "waiting" | null>(null);
  // Projets restés dans un doublon « projets 2 » créé par iCloud : on propose de les remettre avec les autres.
  const [stray, setStray] = useState(0);
  useEffect(() => {
    let alive = true;
    void storage.cloudIssue?.().then((issue) => alive && setCloudIssue(issue));
    void storage.strayProjects?.().then((n) => alive && setStray(n)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [projects]);
  /** Projet dont la suppression attend une confirmation (deux gestes, jamais un seul clic ni un seul toucher). */
  const [asking, setAsking] = useState<string | null>(null);
  /** Projet dont la suppression a échoué : un message sous sa ligne. */
  const [failed, setFailed] = useState<string | null>(null);
  const ids = { title: useId(), recent: useId(), fresh: useId(), search: useId(), sort: useId(), kind: useId(), side: useId() };
  const titleRef = useRef<HTMLInputElement>(null);
  const examplesRef = useRef<HTMLDivElement>(null);
  const hiddenRef = useRef<HTMLDetailsElement>(null);
  // Recherche, tri, filtre (#27) et présentation : tri, filtre et présentation gardés sur l'appareil, pas la recherche.
  const [query, setQuery] = useState("");
  const [prefs, setPrefsState] = useState<ListPrefs>(() => readListPrefs());
  const setPrefs = (next: ListPrefs) => {
    setPrefsState(next);
    writeListPrefs(next);
  };
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium" });

  /** Une seule action à la fois : pas de double ouverture pendant qu'un dialogue du système est affiché. */
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => createProject({ title: title.trim() || h.untitled, kind, interactive: wantsInteractive }));
  };

  /** « Nouveau projet » de la barre : amène le formulaire et place le curseur dans le titre. */
  const goToNew = () => {
    const field = titleRef.current;
    if (!field) return;
    field.scrollIntoView({ block: "center", behavior: "smooth" });
    field.focus({ preventScroll: true });
  };
  const reveal = (el: HTMLElement | null) => el?.scrollIntoView({ block: "start", behavior: "smooth" });

  // Barre d'outils native du Mac (nativeToolbar.ts) : présentation, recherche, nouveau projet et Réglages y passent.
  const native = useNativeHomeToolbar(
    { viewLabel: h.view, grid: h.viewGrid, list: h.viewList, search: h.listSearch, newProject: h.newTitle, settings: t.settings.open },
    prefs.view,
    query,
    ({ action, value }) => {
      if (action === "view") setPrefs({ ...prefs, view: value === "list" ? "list" : "grid" });
      else if (action === "search") setQuery(value);
      else if (action === "new") goToNew();
      else sendCommand("settings");
    },
  );

  const nameOf = (p: ProjectEntry) => p.title || p.name || h.untitled;
  // La recherche native est toujours là : elle filtre alors dès le premier projet.
  const tools = projects.length >= LIST_TOOLS_MIN;
  const searching = tools || native;
  const bothKinds = hasBothKinds(projects);
  const counts = useMemo(() => kindCounts(projects), [projects]);
  // Vignettes des vraies couvertures, relues quand la liste change (retour d'un projet compris).
  const thumbs = useMemo(() => readCoverThumbs(), [projects]);
  // Filtre sur un type absent de la liste (le dernier scénario masqué) : on ne le garde pas en silence.
  const kindShown: KindFilter = bothKinds ? prefs.kind : "all";
  const sortShown: ProjectSort = tools ? prefs.sort : "recent";
  const view: ProjectView = prefs.view;
  const shown = useMemo(() => listProjects(projects, searching ? query : "", { sort: sortShown, kind: kindShown }, lang, nameOf), [projects, query, sortShown, kindShown, searching, lang, h.untitled]);
  const filtered = shown.length !== projects.length;
  // « Reprendre là où j'en étais » (#27) : le dernier projet ouvert, s'il a une position gardée sur l'appareil.
  const last = useMemo(() => projects.reduce<ProjectEntry | null>((best, p) => (p.openedAt > (best?.openedAt ?? 0) ? p : best), null), [projects]);
  const spot = last ? readSpot(last.id) : null;
  const resumeLine = (() => {
    if (!last || !spot) return "";
    const views = vocab(t, last.kind ?? "roman").views;
    const view = views[spot.view];
    return spot.view === "manuscrit" && spot.label ? fmt(h.resumeScene, { title: nameOf(last), view, scene: spot.label }) : fmt(h.resumeWhere, { title: nameOf(last), view });
  })();
  const kindHints: Record<ProjectKind, string> = { roman: h.novelHint, scenario: h.screenplayHint };
  const kindNames: Record<ProjectKind, string> = { roman: h.novel, scenario: h.screenplay };
  const signed = authorName(profile);

  const deletable = (p: ProjectEntry) => !!storage.deleteProject && p.id !== "@dossier";
  const metaOf = (p: ProjectEntry) =>
    [
      p.kind ? t.kinds[p.kind] : "",
      p.openedAt > 0 ? fmt(h.openedOn, { date: date.format(p.openedAt) }) : "",
      // Sur ordinateur, le nom du dossier aide à distinguer deux projets du même titre.
      storage.canPickFolder && p.title && p.name !== p.title ? p.name : "",
    ]
      .filter(Boolean)
      .join(" · ");

  /** Un projet : l'ouvrir, le masquer (ou le réafficher), le supprimer après confirmation. En couverture ou en ligne. */
  const projectItem = (p: ProjectEntry, hidden = false, asCover = false) => (
    <li key={p.id} className={`${hidden ? "is-hidden" : ""}${asCover ? " home-tile" : ""}`.trim() || undefined}>
      <button type="button" className="home-project" disabled={busy} onClick={() => run(() => openProject(p.id))}>
        {asCover && <Cover p={p} title={nameOf(p)} kindLabel={t.kinds[p.kind ?? "roman"]} thumb={thumbs[p.id]?.data} />}
        <span className="home-project-title">{nameOf(p)}</span>
        <span className="home-project-meta">{metaOf(p)}</span>
      </button>
      {hidden && (
        <button type="button" className="ghost-button home-show" disabled={busy} aria-label={fmt(h.showAgainLabel, { title: nameOf(p) })} onClick={() => run(() => showProject(p.id))}>
          {h.showAgain}
        </button>
      )}
      {/* Masquer et supprimer dans un menu (1.11.1) : ils avaient le même poids que le projet lui-même. Supprimer
          demande toujours une confirmation. */}
      {asking !== p.id && (
        <MoreMenu
          className={asCover ? "home-tile-more" : ""}
          label={fmt(t.app.moreActionsFor, { title: nameOf(p) })}
          items={[
            !hidden && { label: h.hideShort, title: h.hideHint, disabled: busy, onSelect: () => run(() => hideProject(p.id)) },
            deletable(p) && {
              label: h.removeShort,
              title: fmt(h.remove, { title: nameOf(p) }),
              danger: true,
              disabled: busy,
              onSelect: () => {
                setFailed(null);
                setAsking(p.id);
              },
            },
          ]}
        />
      )}
      {asking === p.id && (
        <div className="home-confirm" role="alert" ref={(el) => el?.scrollIntoView({ block: "nearest" })}>
          <p>{storage.canPickFolder ? fmt(h.removeAskPc, { title: nameOf(p), folder: p.id }) : fmt(h.removeAsk, { title: nameOf(p) })}</p>
          <div className="home-buttons">
            <button
              type="button"
              className="ghost-button is-danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  setAsking(null);
                  if (!(await deleteProject(p.id))) setFailed(p.id);
                })
              }
            >
              {h.removeYes}
            </button>
            {/* Le focus va d'abord sur « Annuler » : Entrée ne supprime jamais par mégarde. */}
            <button type="button" className="ghost-button" autoFocus onClick={() => setAsking(null)}>
              {h.removeNo}
            </button>
          </div>
        </div>
      )}
      {failed === p.id && (
        <p className="home-confirm" role="alert">
          {fmt(h.removeFailed, { title: nameOf(p) })}
        </p>
      )}
    </li>
  );

  const kindButton = (k: KindFilter) => (
    <li key={k}>
      <button type="button" className="home-nav-item" aria-pressed={kindShown === k} onClick={() => setPrefs({ ...prefs, kind: k })}>
        <span>{h.listKinds[k]}</span>
        <span className="home-nav-count">{counts[k]}</span>
      </button>
    </li>
  );

  return (
    <div className="home">
      <LoadingProject />
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <BrandMark size={34} />
          <span className="brand-text">
            <Wordmark className="brand-name" />
            <span className="brand-tagline">{t.app.tagline}</span>
          </span>
        </div>
        <div className="actions home-actions">
          <Settings project={false} />
        </div>
      </header>

      <div className="home-body">
        <nav className="home-sidebar" aria-labelledby={ids.side}>
          <h2 id={ids.side} className="sr-only">
            {h.sideLabel}
          </h2>
          {/* Barre native du Mac : la barre du haut HTML s'efface, le logo passe en tête de la barre latérale. */}
          {native && (
            <div className="brand home-side-brand">
              <BrandMark size={30} />
              <span className="brand-text">
                <Wordmark className="brand-name" />
                <span className="brand-tagline">{t.app.tagline}</span>
              </span>
            </div>
          )}
          {/* Bibliothèque : le filtre par type, dès qu'il y a des romans et des scénarios. */}
          {bothKinds && (
            <div className="home-nav-group">
              <h3 className="home-nav-title">{h.library}</h3>
              <ul className="home-nav">{(["all", "roman", "scenario"] as KindFilter[]).map(kindButton)}</ul>
            </div>
          )}
          <div className="home-nav-group">
            <h3 className="home-nav-title">{h.start}</h3>
            <ul className="home-nav">
              <li>
                <button type="button" className="home-nav-item" onClick={goToNew}>
                  {h.newTitle}
                </button>
              </li>
              {storage.canImportZip && (
                <li>
                  <button type="button" className="home-nav-item" onClick={() => reveal(examplesRef.current)}>
                    {h.examplesTitle}
                  </button>
                </li>
              )}
              {storage.canPickFolder && (
                <li>
                  <button type="button" className="home-nav-item" disabled={busy} onClick={() => run(openFolder)}>
                    {h.openFolder}
                  </button>
                </li>
              )}
              <li>
                <button type="button" className="home-nav-item" disabled={busy} title={h.importHint} onClick={() => run(importFile)}>
                  {h.importFountain}
                </button>
              </li>
              {/* Sauvegardes hors des projets (#15) : aussi celles d'un projet dont le dossier a disparu. */}
              {storage.backups && (
                <li>
                  <button type="button" className="home-nav-item" disabled={busy} title={t.backups.homeHint} onClick={() => useCosmos.getState().openBackups(null)}>
                    {t.backups.homeButton}
                  </button>
                </li>
              )}
              {hiddenProjects.length > 0 && (
                <li>
                  <button
                    type="button"
                    className="home-nav-item"
                    onClick={() => {
                      if (hiddenRef.current) hiddenRef.current.open = true;
                      reveal(hiddenRef.current);
                    }}
                  >
                    {fmt(h.hiddenTitle, { n: hiddenProjects.length })}
                  </button>
                </li>
              )}
            </ul>
          </div>
          {storage.cloud && (
            <div className="home-nav-group">
              <h3 className="home-nav-title">{h.cloudTitle}</h3>
              {storage.cloud.name() && <p className="home-nav-note">{fmt(storage.canPickFolder ? h.cloudActivePc : h.cloudActive, { name: storage.cloud.name() ?? "" })}</p>}
              <ul className="home-nav">
                <li>
                  <button type="button" className="home-nav-item" disabled={busy} title={storage.canPickFolder ? h.cloudHintPc : h.cloudHint} onClick={() => run(chooseCloudFolder)}>
                    {storage.cloud.name() ? h.cloudChange : h.cloudChoose}
                  </button>
                </li>
                {storage.cloud.name() && (
                  <li>
                    <button type="button" className="home-nav-item" disabled={busy} title={storage.canPickFolder ? h.cloudLeaveHintPc : h.cloudLeaveHint} onClick={() => run(leaveCloudFolder)}>
                      {storage.canPickFolder ? h.cloudLeavePc : storage.icloud?.enabled() ? h.cloudLeaveIcloud : h.cloudLeave}
                    </button>
                  </li>
                )}
              </ul>
            </div>
          )}
          {/* Profil de l'auteur : son nom s'il est rempli, sinon l'invitation à le remplir (fenêtre « Toi, l'auteur »). */}
          <button type="button" className="home-profile" aria-label={h.profileOpen} onClick={() => useCosmos.getState().setDialog("profile")}>
            <span className="home-profile-mark" aria-hidden="true">
              {signed ? (
                signed.trim().charAt(0).toUpperCase()
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
                </svg>
              )}
            </span>
            <span className="home-profile-text">
              <span className="home-profile-name">{hasProfile(profile) && signed ? signed : h.profile.nudgeLink}</span>
              <span className="home-profile-hint">{h.profileLabel}</span>
            </span>
          </button>
        </nav>

        <main className="home-main">
          {/* Phrase d'accueil (greeting.ts) : bonjour selon l'heure, le prénom, le dernier projet ouvert. */}
          <h1 className="home-greeting">{welcome}</h1>
          {(openFailed || notice || importNotice) && (
            <p className="home-alert" role="alert">
              {importNotice === "taken"
                ? h.importTaken
                : importNotice === "empty"
                  ? h.importEmpty
                  : importNotice === "scrivener"
                    ? h.importScrivener
                    : importNotice === "scrivenerOld"
                      ? h.importScrivenerOld
                      : openFailed
                        ? openError && !(storage.canPickFolder && openError.kind !== "icloud" && openError.kind !== "other")
                          ? h.openFailedWhy[openError.kind]
                          : storage.canPickFolder
                            ? t.app.openFailed
                            : h.openFailed
                        : h.notAProject}
              {/* Un accroc passager (iCloud) se règle souvent en relisant : le geste est là, sans relancer l'app (1.30.1). */}
              {openFailed && openError && !importNotice && (
                <>
                  {" "}
                  <button type="button" className="link-button" disabled={busy} onClick={() => run(() => openProject(openError.id))}>
                    {h.retryOpen}
                  </button>
                </>
              )}
            </p>
          )}

          {cloudIssue && (
            <p className="home-alert is-info" role="status">
              {cloudIssue === "waiting"
                ? h.icloudWaitingPc
                : cloudIssue === "icloud"
                  ? storage.canPickFolder
                    ? h.icloudGonePc
                    : h.icloudGone
                  : fmt(h.cloudGone, { name: storage.cloud?.name() ?? "" })}
              {/* Le choix du dossier s'ouvre dans le dossier iCloud de l'app (syncFolderHint) : le geste qui dépanne. */}
              {storage.cloud && storage.canPickFolder && (
                <>
                  {" "}
                  <button type="button" className="link-button" disabled={busy} onClick={() => run(chooseCloudFolder)}>
                    {h.cloudFind}
                  </button>
                </>
              )}
            </p>
          )}

          {stray > 0 && (
            <p className="home-alert is-info" role="status">
              {stray === 1 ? h.strayOne : fmt(h.strayMany, { n: stray })}{" "}
              <button
                type="button"
                className="link-button"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await gatherStrayProjects();
                    setStray((await storage.strayProjects?.().catch(() => 0)) ?? 0);
                  })
                }
              >
                {h.strayGather}
              </button>
            </p>
          )}

          {last && spot && (
            <button type="button" className="home-resume" disabled={busy} title={fmt(h.resumeHint, { title: nameOf(last) })} onClick={() => run(() => useCosmos.getState().resumeProject(last.id))}>
              <Cover p={last} title={nameOf(last)} kindLabel={t.kinds[last.kind ?? "roman"]} thumb={thumbs[last.id]?.data} small />
              <span className="home-resume-text">
                <span className="home-resume-title">{h.resume}</span>
                <span className="home-resume-where">{resumeLine}</span>
              </span>
            </button>
          )}

          <section className="home-section" aria-labelledby={ids.recent}>
            <div className="home-toolbar">
              <h2 id={ids.recent}>{h.title}</h2>
              {filtered && (
                <span className="home-tool-count" role="status">
                  {fmt(h.listCount, { n: shown.length, total: projects.length })}
                </span>
              )}
              <div className="home-toolbar-end">
                {tools && (
                  <>
                    {!native && (
                      <label className="home-tool home-tool-search">
                        <span className="sr-only">{h.listSearch}</span>
                        <input id={ids.search} type="search" value={query} placeholder={h.listSearchPlaceholder} autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
                      </label>
                    )}
                    <label className="home-tool">
                      <span className="sr-only">{h.listSort}</span>
                      <select id={ids.sort} value={sortShown} onChange={(e) => setPrefs({ ...prefs, sort: e.target.value as ProjectSort })}>
                        {PROJECT_SORTS.map((k) => (
                          <option key={k} value={k}>
                            {h.listSorts[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {projects.length > 0 && !native && (
                  <div className="home-views" role="group" aria-label={h.view}>
                    {(["grid", "list"] as ProjectView[]).map((v) => (
                      <button key={v} type="button" className="home-view" aria-pressed={view === v} aria-label={v === "grid" ? h.viewGrid : h.viewList} title={v === "grid" ? h.viewGrid : h.viewList} onClick={() => setPrefs({ ...prefs, view: v })}>
                        {v === "grid" ? (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                            <rect x="4" y="4" width="7" height="7" rx="1.5" />
                            <rect x="13" y="4" width="7" height="7" rx="1.5" />
                            <rect x="4" y="13" width="7" height="7" rx="1.5" />
                            <rect x="13" y="13" width="7" height="7" rx="1.5" />
                          </svg>
                        ) : (
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                            <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                )}
                {!native && (
                  <button type="button" className="home-new" onClick={goToNew}>
                    {h.newTitle}
                  </button>
                )}
              </div>
            </div>

            {projects.length === 0 ? (
              <p className="sp-empty">{h.empty}</p>
            ) : shown.length === 0 ? (
              <p className="sp-empty">
                {h.listNone}{" "}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setQuery("");
                    setPrefs({ ...prefs, kind: "all" });
                  }}
                >
                  {h.listClear}
                </button>
              </p>
            ) : (
              <ul className={view === "grid" ? "home-grid" : "home-list"}>{shown.map((p) => projectItem(p, false, view === "grid"))}</ul>
            )}
            {hiddenProjects.length > 0 && (
              <details className="home-hidden" ref={hiddenRef}>
                <summary>{fmt(h.hiddenTitle, { n: hiddenProjects.length })}</summary>
                <ul className="home-list">{hiddenProjects.map((p) => projectItem(p, true))}</ul>
              </details>
            )}
          </section>

          <section className="home-section home-new-section" aria-labelledby={ids.fresh}>
            <h2 id={ids.fresh}>{h.newTitle}</h2>
            <p className="sp-empty">{h.newHint}</p>
            <form onSubmit={submit} className="home-form">
              <label htmlFor={ids.title}>{h.workingTitle}</label>
              <input ref={titleRef} id={ids.title} type="text" value={title} placeholder={h.titlePlaceholder} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />

              <fieldset className="home-kinds">
                <legend>{h.youWrite}</legend>
                {PROJECT_KINDS.map((k) => (
                  <label key={k} className={`home-kind${kind === k && !wantsInteractive ? " is-selected" : ""}`}>
                    <input
                      type="radio"
                      name="kind"
                      value={k}
                      checked={kind === k && !wantsInteractive}
                      onChange={() => {
                        setKind(k);
                        setInteractive(false);
                      }}
                    />
                    <span className="home-kind-name">{kindNames[k]}</span>
                    <span className="home-kind-hint">{kindHints[k]}</span>
                  </label>
                ))}
                {offerInteractive && (
                  <label className={`home-kind${wantsInteractive ? " is-selected" : ""}`}>
                    <input
                      type="radio"
                      name="kind"
                      value="interactive"
                      checked={wantsInteractive}
                      onChange={() => {
                        setKind("roman");
                        setInteractive(true);
                      }}
                    />
                    <span className="home-kind-name">{t.interactive.kind}</span>
                    <span className="home-kind-hint">{t.interactive.kindHint}</span>
                  </label>
                )}
              </fieldset>

              {storage.canPickFolder && <p className="settings-hint">{storage.cloud?.name() ? fmt(h.folderHintCloud, { name: storage.cloud.name() ?? "" }) : h.folderHint}</p>}
              <div className="home-buttons">
                <button type="submit" className="home-create" disabled={busy}>
                  {h.create}
                </button>
                <button type="button" className="ghost-button" disabled={busy} onClick={() => run(tryExample)}>
                  {h.example}
                </button>
                {offerInteractive && (
                  <button type="button" className="ghost-button" disabled={busy} onClick={() => run(tryStoryExample)}>
                    {t.interactive.example}
                  </button>
                )}
                {/* Les parcours du guide (architecte, jardinier, dossier…) : pour savoir par quoi commencer. */}
                <button type="button" className="link-button" title={h.pathsHint} onClick={() => void openGuide("paths")}>
                  {h.paths}
                </button>
              </div>
            </form>
          </section>

          <div className="home-section home-examples-wrap" ref={examplesRef}>
            <ExamplesPanel disabled={busy} />
          </div>
        </main>
      </div>
      <ScrivenerChoice />
    </div>
  );
}
