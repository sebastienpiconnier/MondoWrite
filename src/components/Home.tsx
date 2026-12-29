// Écran d'accueil : on choisit le projet sur lequel travailler, ou on en crée un.
// Affiché à chaque lancement et depuis le bouton « Projets » de la barre du haut.

import { DialogClose } from "./DialogClose";
import { copyNotice, lastProjectCopy, webSince, type CopyNotice } from "../webCopyReminder";
import { openGuide, openVideos } from "../help";
import { LoadingProject } from "./LoadingProject";
import type React from "react";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { interactiveOffered } from "../interactive";
import { useCosmos } from "../store";
import { storage, type ProjectEntry } from "../storage";
import { PROJECT_KINDS, type ProjectKind } from "../types";
import { Settings } from "./Settings";
import { PlusGlyph } from "./railSlots";
import { useRail } from "../safeArea";
import { usePhone } from "./usePhone";
import { ScrivenerChoice } from "./ScrivenerImport";
import { BrandMark, Wordmark } from "./BrandMark";
import { ExamplesPanel } from "./ExamplesPanel";
import { greeting } from "../greeting";
import { hasProfile } from "../profile";
import { MoreMenu } from "./MoreMenu";
import { LIST_TOOLS_MIN, PROJECT_SORTS, hasBothKinds, listProjects, readListPrefs, writeListPrefs, type KindFilter, type ListPrefs, type ProjectSort } from "../projectList";
import { readSpot } from "../resume";
import { vocab } from "../vocab";
import { useProjectCover } from "../projectCovers";
import { BookIcon, ClapIcon, CloudIcon, CloudOffIcon, FolderIcon, GridIcon, HelpIcon, HiddenIcon, HistoryIcon, ImportIcon, ListIcon, PersonIcon, PlayIcon, PlusIcon, SearchIcon, ShelfIcon, SparkIcon, VideoIcon } from "./HomeIcons";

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
  // Version web sans dossier (#223) : projets gardés dans ce navigateur seulement, copie à exporter, place restante.
  const [webCopy, setWebCopy] = useState<CopyNotice | null>(null);
  const projectCount = projects.length + hiddenProjects.length;
  useEffect(() => {
    const local = storage.local;
    if (!local) return;
    let alive = true;
    void (async () => {
      await local.persist();
      const usage = await local.estimate();
      if (alive) setWebCopy(copyNotice({ now: Date.now(), last: lastProjectCopy(), since: webSince(), projects: projectCount, usage }));
    })();
    return () => {
      alive = false;
    };
  }, [projectCount]);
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
  const ids = { title: useId(), recent: useId(), fresh: useId(), search: useId(), sort: useId(), kind: useId() };
  // Recherche, tri et filtre (#27) quand la liste grandit : tri et filtre gardés sur l'appareil, pas la recherche.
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

  const nameOf = (p: ProjectEntry) => p.title || p.name || h.untitled;
  const rail = useRail();
  const railed = usePhone() && !!rail && rail !== "top";
  const tools = projects.length >= LIST_TOOLS_MIN;
  const bothKinds = hasBothKinds(projects);
  // Filtre sur un type absent de la liste (le dernier scénario masqué) : on ne le garde pas en silence.
  const shownPrefs: ListPrefs = { ...prefs, kind: bothKinds ? prefs.kind : "all" };
  const shown = useMemo(() => listProjects(projects, tools ? query : "", shownPrefs, lang, nameOf), [projects, query, shownPrefs.sort, shownPrefs.kind, tools, lang, h.untitled]);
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

  const deletable = (p: ProjectEntry) => !!storage.deleteProject && p.id !== "@dossier";
  const dateOf = (p: ProjectEntry) => (p.openedAt > 0 ? date.format(p.openedAt) : "");
  /** Ce qu'on lit sous le titre : type, dernière ouverture, et sur ordinateur le dossier (deux projets du même titre). */
  const metaOf = (p: ProjectEntry) =>
    [p.kind ? t.kinds[p.kind] : "", p.openedAt > 0 ? fmt(h.openedOn, { date: dateOf(p) }) : "", storage.canPickFolder && p.title && p.name !== p.title ? p.name : ""].filter(Boolean).join(" · ");

  // Section de la page choisie dans la barre latérale : les projets, les grands exemples, les projets masqués.
  const examplesOffered = !!storage.canImportZip;
  const [section, setSection] = useState<"projects" | "examples" | "hidden">("projects");
  const shownSection = section === "hidden" && hiddenProjects.length === 0 ? "projects" : section === "examples" && !examplesOffered ? "projects" : section;
  // Nouveau projet : une fenêtre (dialog natif), sauf quand il n'y a encore aucun projet : le formulaire est alors
  // au milieu de la page, c'est la seule chose à faire.
  const [creating, setCreating] = useState(false);
  const newDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = newDialog.current;
    if (!d) return;
    if (creating && !d.open) d.showModal();
    if (!creating && d.open) d.close();
  }, [creating]);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = confirmDialog.current;
    if (!d) return;
    if (asking && !d.open) d.showModal();
    if (!asking && d.open) d.close();
  }, [asking]);
  const askingProject = asking ? [...projects, ...hiddenProjects].find((p) => p.id === asking) : undefined;

  /** Menu ⋯ d'un projet : le masquer (ou le réafficher), le supprimer après confirmation. */
  const projectMenu = (p: ProjectEntry, hidden: boolean) => (
    <MoreMenu
      className="home-card-menu"
      label={fmt(t.app.moreActionsFor, { title: nameOf(p) })}
      items={[
        hidden ? { label: h.showAgain, disabled: busy, onSelect: () => run(() => showProject(p.id)) } : { label: h.hideShort, title: h.hideHint, disabled: busy, onSelect: () => run(() => hideProject(p.id)) },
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
  );

  /** Un projet en couverture (vue « Couvertures ») ou en ligne (vue « Liste »). */
  const projectItem = (p: ProjectEntry, hidden = false) => (
    <li key={p.id} className={`${prefs.view === "list" ? "home-row" : "home-card"}${hidden ? " is-hidden" : ""}`}>
      <button type="button" className="home-project" disabled={busy} onClick={() => run(() => (hidden ? showProject(p.id) : openProject(p.id)))}>
        <ProjectCover project={p} title={nameOf(p)} small={prefs.view === "list"} />
        <span className="home-project-text">
          <span className="home-project-title">{nameOf(p)}</span>
          <span className="home-project-meta">{metaOf(p)}</span>
        </span>
        {prefs.view === "list" && (
          <>
            <span className="home-row-kind">
              {p.kind === "scenario" ? <ClapIcon size={18} /> : <BookIcon size={18} />}
              {t.kinds[p.kind ?? "roman"]}
            </span>
            <span className="home-row-date">{dateOf(p)}</span>
          </>
        )}
      </button>
      {projectMenu(p, hidden)}
      {failed === p.id && (
        <p className="home-confirm" role="alert">
          {fmt(h.removeFailed, { title: nameOf(p) })}
        </p>
      )}
    </li>
  );

  const newForm = (
    <form onSubmit={submit} className="home-form">
      <label htmlFor={ids.title}>{h.workingTitle}</label>
      <input id={ids.title} type="text" value={title} placeholder={h.titlePlaceholder} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />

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
            <span className="home-kind-icon">{k === "scenario" ? <ClapIcon size={22} /> : <BookIcon size={22} />}</span>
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
            <span className="home-kind-icon">
              <SparkIcon />
            </span>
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
        {/* Sans projet, l'exemple est à côté de « Créer le projet » ; ensuite, dans la barre latérale. */}
        {projects.length === 0 && (
          <>
            <button type="button" className="ghost-button" disabled={busy} onClick={() => run(tryExample)}>
              {h.example}
            </button>
            {offerInteractive && (
              <button type="button" className="ghost-button" disabled={busy} onClick={() => run(tryStoryExample)}>
                {t.interactive.example}
              </button>
            )}
          </>
        )}
      </div>
    </form>
  );

  /** Une entrée de la barre latérale : icône et libellé, toujours écrits (jamais l'icône seule). */
  const navAction = (icon: ReactNode, label: string, onClick: () => void, title?: string) => (
    <li>
      <button type="button" className="home-nav-item" disabled={busy} title={title} onClick={onClick}>
        {icon}
        <span>{label}</span>
      </button>
    </li>
  );
  const navSection = (key: typeof section, icon: ReactNode, label: string, count?: number) => (
    <li>
      <button type="button" className="home-nav-item" aria-current={shownSection === key ? "page" : undefined} onClick={() => setSection(key)}>
        {icon}
        <span>{label}</span>
        {count !== undefined && count > 0 && <span className="home-nav-count">{count}</span>}
      </button>
    </li>
  );

  const startNew = () => (projects.length === 0 ? document.getElementById(ids.title)?.focus() : setCreating(true));
  return (
    <div className={`home${railed ? " is-railed" : ""}`}>
      <LoadingProject />
      {/* iPhone pliant fermé : les entrées de la barre latérale tiennent dans la colonne, sous l'heure. */}
      {railed && (
        <div className="rail-bar">
          <button type="button" className="rail-disc is-strong" disabled={busy} aria-label={h.newTitle} title={h.newTitle} onClick={startNew}>
            <PlusGlyph />
          </button>
          <div className="rail-group">
            <MoreMenu
              label={t.app.moreOptions}
              items={[
                { label: h.navProjects, onSelect: () => setSection("projects") },
                examplesOffered && { label: h.navExamples, onSelect: () => setSection("examples") },
                hiddenProjects.length > 0 && { label: h.navHidden, onSelect: () => setSection("hidden") },
                { label: h.importFountain, rule: true, disabled: busy, onSelect: () => run(importFile) },
                storage.canPickFolder && { label: h.openFolder, disabled: busy, onSelect: () => run(openFolder) },
                !!storage.cloud && { label: storage.cloud.name() ? h.cloudChange : h.cloudChoose, disabled: busy, onSelect: () => run(chooseCloudFolder) },
                !!storage.cloud?.name() && { label: storage.canPickFolder ? h.cloudLeavePc : storage.icloud?.enabled() ? h.cloudLeaveIcloud : h.cloudLeave, disabled: busy, onSelect: () => run(leaveCloudFolder) },
                !!storage.backups && { label: t.backups.homeButton, onSelect: () => useCosmos.getState().openBackups(null) },
                projects.length > 0 && { label: h.example, rule: true, disabled: busy, onSelect: () => run(tryExample) },
                projects.length > 0 && offerInteractive && { label: t.interactive.example, disabled: busy, onSelect: () => run(tryStoryExample) },
                { label: h.paths, onSelect: () => void openGuide("paths") },
                { label: t.help.videos, onSelect: () => void openVideos() },
                !hasProfile(profile) && { label: h.profile.nudgeLink, onSelect: () => useCosmos.getState().setDialog("profile") },
              ]}
            />
            <Settings project={false} />
          </div>
        </div>
      )}
      <header className="topbar home-topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <BrandMark size={34} />
          <span className="brand-text">
            <Wordmark className="brand-name" />
            <span className="brand-tagline">{t.app.tagline}</span>
          </span>
        </div>
        {/* Recherche dans les projets, en haut au milieu (comme la barre d'adresse d'un navigateur). */}
        {tools && shownSection === "projects" && (
          <label className="home-search">
            <SearchIcon />
            <span className="sr-only">{h.listSearch}</span>
            <input id={ids.search} type="search" value={query} placeholder={h.searchPlaceholder} autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
        {!railed && (
          <div className="actions home-actions">
            <Settings project={false} />
          </div>
        )}
      </header>

      <div className="home-body">
        <nav className="home-nav" aria-label={h.navLabel}>
          <button type="button" className="home-new" disabled={busy} onClick={startNew}>
            <PlusIcon />
            <span>{h.newTitle}</span>
          </button>
          <ul className="home-nav-list">
            {navSection("projects", <ShelfIcon />, h.navProjects, projects.length)}
            {examplesOffered && navSection("examples", <SparkIcon />, h.navExamples)}
            {hiddenProjects.length > 0 && navSection("hidden", <HiddenIcon />, h.navHidden, hiddenProjects.length)}
          </ul>
          <ul className="home-nav-list">
            {navAction(<ImportIcon />, h.importFountain, () => run(importFile), storage.pickImport ? h.importHint : h.importHintWeb)}
            {storage.canPickFolder && navAction(<FolderIcon />, h.openFolder, () => run(openFolder))}
            {storage.cloud && navAction(<CloudIcon />, storage.cloud.name() ? h.cloudChange : h.cloudChoose, () => run(chooseCloudFolder), storage.canPickFolder ? h.cloudHintPc : h.cloudHint)}
            {storage.cloud?.name() &&
              navAction(<CloudOffIcon />, storage.canPickFolder ? h.cloudLeavePc : storage.icloud?.enabled() ? h.cloudLeaveIcloud : h.cloudLeave, () => run(leaveCloudFolder), storage.canPickFolder ? h.cloudLeaveHintPc : h.cloudLeaveHint)}
            {/* Sauvegardes hors des projets (#15) : aussi celles d'un projet dont le dossier a disparu. */}
            {storage.backups && navAction(<HistoryIcon />, t.backups.homeButton, () => useCosmos.getState().openBackups(null), t.backups.homeHint)}
          </ul>
          <ul className="home-nav-list">
            {projects.length > 0 && navAction(<PlayIcon />, h.example, () => run(tryExample))}
            {projects.length > 0 && offerInteractive && navAction(<SparkIcon />, t.interactive.example, () => run(tryStoryExample))}
            {/* Les parcours du guide (architecte, jardinier, dossier…) : pour savoir par quoi commencer. */}
            {navAction(<HelpIcon />, h.paths, () => void openGuide("paths"), h.pathsHint)}
            {/* Tutoriels vidéo (#185) : la playlist YouTube de la langue de l'interface, hors de l'app. */}
            {navAction(<VideoIcon />, t.help.videos, () => void openVideos(), t.help.videosHint)}
            {/* Profil encore vide : de quoi le remplir (fenêtre « Toi, l'auteur », aussi dans les Réglages). */}
            {!hasProfile(profile) && navAction(<PersonIcon />, h.profile.nudgeLink, () => useCosmos.getState().setDialog("profile"), h.profile.nudge)}
          </ul>
          {storage.cloud?.name() && <p className="home-nav-note">{fmt(storage.canPickFolder ? h.cloudActivePc : h.cloudActive, { name: storage.cloud.name() ?? "" })}</p>}
        </nav>

        <main className="home-main">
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
                        ? openError && !(storage.canPickFolder && openError.kind !== "icloud" && openError.kind !== "access" && openError.kind !== "other")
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
              {cloudIssue === "waiting" ? h.icloudWaitingPc : cloudIssue === "icloud" ? (storage.canPickFolder ? h.icloudGonePc : h.icloudGone) : fmt(h.cloudGone, { name: storage.cloud?.name() ?? "" })}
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

          {webCopy && (
            <p className={webCopy === "info" ? "home-alert is-info" : "home-alert"} role="status">
              {h.webCopy[webCopy]}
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

          {/* Phrase d'accueil (greeting.ts) : bonjour selon l'heure, le prénom, le dernier projet ouvert. */}
          <h1 className="home-greeting">{welcome}</h1>

          {shownSection === "projects" && projects.length === 0 && (
            <section className="home-panel home-hero" aria-labelledby={ids.fresh}>
              <h2 id={ids.fresh}>{h.newTitle}</h2>
              <p className="sp-empty">{h.newHint}</p>
              {newForm}
            </section>
          )}

          {shownSection === "projects" && projects.length > 0 && (
            <section className="home-shelf" aria-labelledby={ids.recent}>
              {last && spot && (
                <button type="button" className="home-resume" disabled={busy} title={fmt(h.resumeHint, { title: nameOf(last) })} onClick={() => run(() => useCosmos.getState().resumeProject(last.id))}>
                  <ProjectCover project={last} title={nameOf(last)} small />
                  <span className="home-resume-text">
                    <span className="home-resume-title">{h.resume}</span>
                    <span className="home-resume-where">{resumeLine}</span>
                  </span>
                  <span className="home-resume-go">
                    <PlayIcon />
                    <span>{h.resumeAction}</span>
                  </span>
                </button>
              )}
              <div className="home-shelf-head">
                <h2 id={ids.recent}>
                  {h.title}
                  <span className="home-shelf-count">{filtered ? fmt(h.listCount, { n: shown.length, total: projects.length }) : projects.length}</span>
                </h2>
                <div className="home-tools" role="group" aria-label={h.viewLabel}>
                  {bothKinds && (
                    <div className="home-chips" role="group" aria-label={h.listKind}>
                      {(["all", ...PROJECT_KINDS] as KindFilter[]).map((k) => (
                        <button key={k} type="button" className="home-chip" aria-pressed={shownPrefs.kind === k} onClick={() => setPrefs({ ...prefs, kind: k })}>
                          {h.listKinds[k]}
                        </button>
                      ))}
                    </div>
                  )}
                  {projects.length > 1 && (
                    <label className="home-tool">
                      <span>{h.listSort}</span>
                      <select id={ids.sort} value={shownPrefs.sort} onChange={(e) => setPrefs({ ...prefs, sort: e.target.value as ProjectSort })}>
                        {PROJECT_SORTS.map((k) => (
                          <option key={k} value={k}>
                            {h.listSorts[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="home-views" role="group" aria-label={h.viewLabel}>
                    <button type="button" className="home-view" aria-pressed={prefs.view === "grid"} aria-label={h.viewGrid} title={h.viewGrid} onClick={() => setPrefs({ ...prefs, view: "grid" })}>
                      <GridIcon />
                    </button>
                    <button type="button" className="home-view" aria-pressed={prefs.view === "list"} aria-label={h.viewList} title={h.viewList} onClick={() => setPrefs({ ...prefs, view: "list" })}>
                      <ListIcon />
                    </button>
                  </div>
                </div>
              </div>
              {shown.length === 0 ? (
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
                <ul className={`home-list is-${prefs.view}`}>{shown.map((p) => projectItem(p))}</ul>
              )}
            </section>
          )}

          {shownSection === "hidden" && (
            <section className="home-shelf" aria-labelledby={ids.kind}>
              <div className="home-shelf-head">
                <h2 id={ids.kind}>{h.navHidden}</h2>
              </div>
              <p className="sp-empty">{h.hiddenHint}</p>
              <ul className={`home-list is-${prefs.view}`}>{hiddenProjects.map((p) => projectItem(p, true))}</ul>
            </section>
          )}

          {shownSection === "examples" && <ExamplesPanel disabled={busy} />}
        </main>
      </div>

      {/* Nouveau projet, en fenêtre dès qu'il y a des projets. */}
      <dialog ref={newDialog} className="app-dialog home-dialog" aria-labelledby={ids.fresh + "d"} onClose={() => setCreating(false)}>
        {creating && (
          <>
            <DialogClose label={h.newClose} onClose={() => setCreating(false)} />
            <h2 id={ids.fresh + "d"}>{h.newTitle}</h2>
            <p className="sp-empty">{h.newHint}</p>
            {newForm}
          </>
        )}
      </dialog>

      {/* Supprimer un projet : toujours deux gestes. Le focus va d'abord sur « Annuler » : Entrée ne supprime jamais par mégarde. */}
      <dialog ref={confirmDialog} className="app-dialog home-dialog is-confirm" role="alertdialog" aria-labelledby={ids.kind + "c"} onClose={() => setAsking(null)}>
        {askingProject && (
          <>
            <h2 id={ids.kind + "c"}>{h.removeTitle}</h2>
            <p>{storage.canPickFolder ? fmt(h.removeAskPc, { title: nameOf(askingProject), folder: storage.kind === "tauri" ? askingProject.id : askingProject.name }) : fmt(h.removeAsk, { title: nameOf(askingProject) })}</p>
            <div className="assistant-actions app-dialog-actions">
              <button type="button" autoFocus onClick={() => setAsking(null)}>
                {h.removeNo}
              </button>
              <button
                type="button"
                className="is-danger"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const id = askingProject.id;
                    setAsking(null);
                    if (!(await deleteProject(id))) setFailed(id);
                  })
                }
              >
                {h.removeYes}
              </button>
            </div>
          </>
        )}
      </dialog>
      <ScrivenerChoice />
    </div>
  );
}

/** Teinte d'une couverture dessinée : tirée de l'identifiant du projet, stable d'une ouverture à l'autre. */
function coverTint(id: string): number {
  let n = 0;
  for (const c of id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return (n % 8) + 1;
}

/**
 * Couverture d'un projet sur la page d'accueil : la vignette de son image de couverture (projectCovers.ts) si le
 * projet en a une, sinon une couverture dessinée (dos de couleur, titre, type). Décorative : le titre est écrit à côté.
 */
function ProjectCover({ project, title, small = false }: { project: ProjectEntry; title: string; small?: boolean }) {
  const url = useProjectCover(project.id);
  const scenario = project.kind === "scenario";
  if (url) {
    return (
      <span className={`home-cover has-image${small ? " is-small" : ""}`} aria-hidden="true">
        <img src={url} alt="" loading="lazy" decoding="async" />
      </span>
    );
  }
  return (
    <span className={`home-cover is-drawn${scenario ? " is-script" : ""}${small ? " is-small" : ""}`} style={{ "--cover": `var(--plot-${coverTint(project.id)})` } as React.CSSProperties} aria-hidden="true">
      <span className="home-cover-kind">{scenario ? <ClapIcon size={small ? 16 : 20} /> : <BookIcon size={small ? 16 : 20} />}</span>
      {!small && <span className="home-cover-title">{title}</span>}
    </span>
  );
}
