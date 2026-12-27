// Bouton « Réglages » : langue de l'interface et apparence (système, claire, sombre).
// Listes déroulantes natives : accessibles au clavier, au lecteur d'écran et au doigt.
// #57 : le bouton ouvre d'abord le menu de l'app (Réglages…, Corbeille, Sauvegardes, Commandes, aide, À propos),
// le seul chemin vers ces fenêtres sur PC, iPad et iPhone, qui n'ont pas de barre des menus. Les onglets des
// Réglages ne gardent que des réglages.

import { inBrowser } from "../capabilities";
import { ReviewerSettings, SharingList } from "./Reviewer";
import { SPELLCHECK_MODES, isSpellcheckMode } from "../writingAids";
import { openGuide, openVideos } from "../help";
import { isTypographySetting } from "../typography";
import { typoOptions } from "../typoRules";
import { offersChatGPT, useChatGPTSettings } from "./ChatGPTSettings";
import { UpdateSettings } from "./Updates";
import { usePhone } from "./usePhone";
import { storage } from "../storage";
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useCommand } from "../commands";
import { LANG_NAMES, langCoverage, offeredLangs, isLang, useAllLangs, useT } from "../i18n";
import { openExternal } from "../platform";
import { MoreMenu, useKeyHint } from "./MoreMenu";
import { openPalette } from "../commandList";
import { unlearnAll } from "../learn";
import { canUpdate, REPO } from "../updates";

/** Guide des traducteurs sur GitHub. */
const TRANSLATE_URL = `https://github.com/${REPO}/blob/main/TRANSLATING.md`;
import { useSettings, PAGE_ZOOMS, TEXT_SIZES, PAGE_FONTS, LINE_SPACINGS, PALETTES, type LineSpacing, type PageFont, type ThemePref, type WheelMode, type PlotPalette } from "../settings";
import { FOCUS_HIGHLIGHTS } from "../focusText";
import { useCosmos } from "../store";
import { PROJECT_KINDS, isProjectKind } from "../types";
import { showsInteractive } from "../interactive";
import { readGamebookPrefs } from "../interactive/address";
import { PAPERS, isPaper } from "../screenplay/layout";
import { AI_PROVIDERS, aiErrorText, PROVIDERS, isAiProvider, isLoopback, isReady, listModels } from "../ai/providers";
import { canEmbed, isEmbedModel, proposeEmbedModel } from "../ai/semantic";
import { appleAvailability, isOffered, type FmAvailability } from "../ai/apple";
import { ATELIER_SETTING_ID } from "./Atelier";
import { SETTINGS_SECTIONS, revealSettingsSpot, useSettingsSpot, type SettingsTab } from "../settingsSpot";
import { aiConfig } from "../settings";
import { fmt } from "../i18n";
import { SOURCE_INFO } from "../imageSources";
import { ImageModelField, ImageStyleField, useProjectGenre } from "./ImageGen";
import { canGenerateImages } from "../ai/imageGen";
import { McpAppSettings, McpProjectSetting, useMcpProjectVisible } from "./McpSettings";
import { sharedPeople } from "../roles";
import { deviceId } from "../projectLock";
import { SettingsDisclosure } from "./SettingsDisclosure";
import { ApiCredential } from "./ApiCredential";
import { SystemFontField } from "./SystemFontField";
import { LT_CUSTOM_DEFAULT, LT_SERVERS, isLtServer, ltLeavesDevice, ltLive } from "../languagetool/api";

/** `project` : afficher aussi les réglages du projet ouvert (faux à l'accueil). */
/** Valeur du choix « Autre modèle… » de la liste. */
const OTHER_MODEL = "\u0000other";


export function Settings({ project = true }: { project?: boolean }) {
  const trashCount = useCosmos((s) => s.trash.length);
  const t = useT();
  const phone = usePhone();
  const key = useKeyHint();
  const { lang, themePref, palette, setPalette, setLang, setThemePref, author, ai, setAi, photos, writing, setWriting, languageTool, setLanguageTool } = useSettings();
  const [models, setModels] = useState<string[]>([]);
  // Modèle saisi à la main (absent de la liste du service).
  const [typing, setTyping] = useState(false);
  const [aiStatus, setAiStatus] = useState("");
  // iPhone et iPad : synchronisation par iCloud Drive (proposée seulement si iCloud est disponible).
  // null : pas encore su (évite d'afficher un instant le message « iCloud n'est pas activé »).
  const [icloudOk, setIcloudOk] = useState<boolean | null>(null);
  const [icloudOn, setIcloudOn] = useState(() => storage.icloud?.enabled() ?? false);
  useEffect(() => {
    void storage.icloud?.available().then(setIcloudOk);
  }, []);
  const [testing, setTesting] = useState(false);
  // Apple Foundation Models (1.10.0) : null tant qu'on ne sait pas ; « unsupported » hors d'un appareil Apple qui le connaît.
  const [apple, setApple] = useState<FmAvailability | null>(null);
  const [appleChecking, setAppleChecking] = useState(false);
  const checkApple = () => {
    setAppleChecking(true);
    void appleAvailability(true)
      .then(setApple)
      .finally(() => setAppleChecking(false));
  };
  const provider = ai.provider;
  const config = aiConfig(ai);
  const embedModel = (provider && ai.embedModels?.[provider]) || "";
  // Toujours sur les réglages du moment (pas ceux du rendu) : une clé collée pendant le chargement des
  // modèles n'est pas effacée quand le modèle proposé s'écrit ensuite.
  const patchAi = (field: "keys" | "models" | "urls" | "embedModels", value: string, forProvider = provider) => {
    if (!forProvider) return;
    const now = useSettings.getState().ai;
    setAi({ ...now, [field]: { ...now[field], [forProvider]: value } });
  };
  /** Pas encore de modèle choisi pour ce service (réglages du moment) : on propose le premier de la liste. */
  const proposeModel = (forProvider: NonNullable<typeof provider>, list: string[]) => {
    const now = aiConfig({ ...useSettings.getState().ai, provider: forProvider });
    // Un modèle d'embedding ne sait pas converser : on propose d'abord un autre modèle.
    const chat = list.find((m) => !isEmbedModel(m)) ?? list[0];
    if (now && !now.model.trim() && chat) patchAi("models", chat, forProvider);
    // Recherche par le sens (service local) : un modèle dont le nom dit « embed », s'il y en a un.
    const embedNow = useSettings.getState().ai.embedModels?.[forProvider] ?? "";
    const embedding = proposeEmbedModel(list);
    if (canEmbed(forProvider) && !embedNow.trim() && embedding) patchAi("embedModels", embedding, forProvider);
  };
  const test = async () => {
    if (!config || testing) return;
    setTesting(true);
    setAiStatus(t.ai.testing);
    try {
      const list = await listModels(config);
      setModels(list);
      setTyping(false);
      setAiStatus(fmt(t.ai.testOk, { n: list.length }));
      proposeModel(config.provider, list);
    } catch (err) {
      console.error(err);
      setAiStatus(aiErrorText(err, t.ai.errors));
    } finally {
      setTesting(false);
    }
  };
  const kind = useCosmos((s) => s.kind);
  const setKind = useCosmos((s) => s.setKind);
  const paper = useCosmos((s) => s.paper);
  const setPaper = useCosmos((s) => s.setPaper);
  const sceneNumbers = useCosmos((s) => s.sceneNumbers);
  const scriptPdf = useCosmos((s) => s.scriptPdf);
  const underlineHeadings = useCosmos((s) => s.underlineHeadings);
  const markdownCopies = useCosmos((s) => s.markdownCopies);
  const shared = useCosmos((s) => s.shared);
  const aiMode = useCosmos((s) => s.aiMode);
  const reviewing = useCosmos((s) => s.reviewer);
  const collaborators = useCosmos((s) => s.authors);
  const mcpProject = useMcpProjectVisible();
  const mcpAccess = useSettings((s) => (mcpProject ? (s.mcp.projects[storage.current?.() ?? ""] ?? "") : ""));
  const others = sharedPeople(collaborators, {}, deviceId()).filter((p) => !p.me).map((p) => p.name || t.sharing.someone);
  const togetherSummary = reviewing ? t.settings.reviewing : !shared ? t.settings.notShared : others.length > 0 ? fmt(t.settings.sharedWith, { names: others.join(", ") }) : t.settings.sharedAlone;
  const aiSummary = [aiMode === "atelier" ? t.settings.atelierOn : t.settings.atelierOff, mcpAccess ? t.settings.mcpOpen : ""].filter(Boolean).join(" · ");
  // Roman interactif (lot 0) : réglage de l'appareil, et projet ouvert qui en est un (clé gardée dans metaKeep).
  const experimental = useSettings((s) => s.experimental);
  const metaKeep = useCosmos((s) => s.metaKeep);
  const interactiveProject = showsInteractive(metaKeep, experimental);
  const setSceneNumbers = useCosmos((s) => s.setSceneNumbers);
  const [open, setOpen] = useState(false);
  // Menu des langues : les fichiers des autres langues (part traduite) sont lus à la première ouverture du panneau.
  useAllLangs(open);
  const chatgptControls = useChatGPTSettings(provider === "chatgpt", open);
  // Barre des menus du Mac (Réglages…) et Cmd/Ctrl + virgule : ouvrir.
  useCommand("settings", () => setOpen(true));
  // Ouvrir à un endroit précis (pastille « Partagé », repère « Atelier ») : onglet, volet, champ.
  useSettingsSpot((spot) => {
    setOpen(true);
    setTab(spot.tab);
    requestAnimationFrame(() => revealSettingsSpot(spot));
  });
  const wheelMode = useSettings((s) => s.wheelMode);
  const plotPalette = useSettings((s) => s.plotPalette);
  const finePointer = typeof window !== "undefined" && !!window.matchMedia?.("(any-pointer: fine)").matches;
  // Augmenter le contraste (réglage du système) : la palette Contraste s'impose, on le dit sous le choix.
  const [moreContrast, setMoreContrast] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-contrast: more)").matches);
  useEffect(() => {
    const q = window.matchMedia?.("(prefers-contrast: more)");
    if (!q) return;
    const on = () => setMoreContrast(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const ids = { panel: useId(), lang: useId(), theme: useId(), palette: useId(), kind: useId(), kindHint: useId(), paper: useId(), paperHint: useId(), numbers: useId(), numbersHint: useId(), author: useId(), pixabay: useId(), unsplash: useId(), photosHint: useId(), ai: useId(), aiModel: useId(), aiHint: useId(), aiEmbed: useId(), aiEmbedHint: useId(), updates: useId(), copies: useId(), copiesHint: useId(), shared: useId(), sharedHint: useId(), typography: useId(), typographyHint: useId(), spell: useId(), spellHint: useId(), suggestions: useId(), suggestionsHint: useId(), glossary: useId(), glossaryHint: useId(), focusHl: useId(), focusTw: useId(), typewriterAlways: useId(), typewriterAlwaysHint: useId(), icloud: useId(), icloudHint: useId(), wheel: useId(), plotPalette: useId(), plotPaletteHint: useId(), pageZoom: useId(), textSize: useId(), pageFont: useId(), lineSpacing: useId(), pageLookHint: useId(), atelierHint: useId(), lt: useId(), ltHint: useId(), ltUser: useId(), ltKey: useId(), ltKeyHint: useId(), ltUrl: useId(), ltUrlHint: useId(), ltLive: useId(), ltLiveHint: useId(), informalHint: useId() };

  // Fermeture : Échap (retour du focus sur le bouton) ou clic/appui à l'extérieur.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        rootRef.current?.querySelector<HTMLElement>(".settings-button")?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      // Dehors, ou sur le bouton lui-même (il rouvre le menu de l'app) : le panneau se ferme. La liste des polices est
      // posée dans <body> (hors du panneau) : la toucher ne le ferme pas, sinon aucune police ne pouvait être choisie.
      if (e.target instanceof Element && e.target.closest(".font-list-menu")) return;
      if (!rootRef.current?.contains(e.target as Node) || (e.target instanceof Element && e.target.closest(".settings-button"))) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  // Service local : à l'ouverture des réglages, la liste des modèles installés se charge d'elle-même.
  const localUrl = provider && PROVIDERS[provider].local && !PROVIDERS[provider].device ? `${provider}|${config?.url ?? ""}` : "";
  const listed = useRef("");
  // Modèle d'Apple : disponibilité redemandée à chaque ouverture (Apple Intelligence activée, modèle téléchargé entre-temps).
  useEffect(() => {
    if (open) checkApple();
  }, [open]);
  useEffect(() => {
    if (!open || !localUrl || !config || listed.current === localUrl) return;
    listed.current = localUrl;
    const asked = localUrl;
    const stale = () => listed.current !== asked || useSettings.getState().ai.provider !== config.provider;
    listModels(config)
      .then((list) => {
        if (stale()) return; // adresse ou service changés entre-temps
        setModels(list);
        setAiStatus("");
        proposeModel(config.provider, list);
      })
      .catch((err) => {
        if (stale()) return;
        setModels([]);
        // Échec : on pourra réessayer (bouton, ou en rouvrant les réglages), et on le dit.
        listed.current = "";
        setAiStatus(fmt(t.ai.listFailed, { error: aiErrorText(err, t.ai.errors) }));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, localUrl]);

  // Onglet affiché : « Ce projet » quand un projet est ouvert, sinon « Général ». Gardé tant que l'app tourne.
  const tabs: [SettingsTab, string][] = [
    ...(project ? [["project", t.kinds.section] as [SettingsTab, string]] : []),
    ["general", t.settings.tabGeneral],
    ["writing", t.settings.writingSection],
    ["ai", t.settings.tabAi],
  ];
  const [chosenTab, setTab] = useState<SettingsTab>(project ? "project" : "general");
  const tab: SettingsTab = tabs.some(([k]) => k === chosenTab) ? chosenTab : "general";
  const onTabKey = (e: ReactKeyboardEvent) => {
    const at = tabs.findIndex(([k]) => k === tab);
    const go = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (go === null) return;
    e.preventDefault();
    const next = tabs[(go + tabs.length) % tabs.length][0];
    setTab(next);
    document.getElementById(`${ids.panel}-tab-${next}`)?.focus();
  };

  const autoUpdates = useSettings((st) => st.updates.auto);
  // Résumés des volets de l'onglet Général (cachés une fois le volet ouvert).
  const lookSummary = [LANG_NAMES[lang], { system: t.settings.themeSystem, light: t.settings.themeLight, dark: t.settings.themeDark }[themePref], t.settings.palettes[palette]].join(" · ");
  const photoKeys = (["pixabay", "unsplash"] as const).filter((k) => photos.keys[k].trim()).map((k) => SOURCE_INFO[k].name);
  const photosSummary = photoKeys.length ? fmt(t.settings.photosKeys, { sources: new Intl.ListFormat(lang, { type: "conjunction" }).format(photoKeys) }) : t.settings.photosNoKey;
  const appSummary = [storage.icloud && icloudOk ? (icloudOn ? t.settings.icloudOnShort : t.settings.icloudOffShort) : "", canUpdate() ? (autoUpdates ? t.settings.updatesAuto : t.settings.updatesManual) : ""].filter(Boolean).join(" · ");
  const themes: { value: ThemePref; label: string }[] = [
    { value: "system", label: t.settings.themeSystem },
    { value: "light", label: t.settings.themeLight },
    { value: "dark", label: t.settings.themeDark },
  ];

  return (
    <div className="settings" ref={rootRef}>
      <MoreMenu
        className="settings-button"
        label={t.settings.menu}
        icon={
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="17" r="2" />
          </svg>
        }
        items={[
          { label: t.settings.open, hint: key("Mod", ","), onSelect: () => setOpen(true) },
          project && { label: fmt(t.trash.open, { n: trashCount }), rule: true, onSelect: () => useCosmos.getState().setDialog("trash") },
          // Sauvegardes hors du projet (#14, #15) : app seulement ; celles du projet ouvert, ou de tous à l'accueil.
          !!storage.backups && { label: t.backups.settingsButton, rule: !project, onSelect: () => useCosmos.getState().openBackups(project ? (storage.backups?.key() ?? null) : null) },
          { label: `${t.palette.title}…`, title: t.palette.open, hint: key("Mod", "K"), onSelect: () => openPalette() },
          // Visite guidée : dans un projet, elle s'ouvre sur place ; à l'accueil, avec le projet d'exemple. Pas sur téléphone.
          !phone && {
            label: t.tour.open,
            rule: true,
            onSelect: () => {
              const { screen, setTour, tryExample } = useCosmos.getState();
              // La visite fait aussi revenir les aides déjà apprises (#59) : consigne du canevas, touches du scénario.
              unlearnAll();
              if (screen === "project") setTour(0);
              else void tryExample();
            },
          },
          { label: `${t.help.guide} ↗`, title: t.help.guideHint, hint: "F1", rule: phone, onSelect: () => void openGuide(null) },
          { label: `${t.help.videos} ↗`, title: t.help.videosHint, onSelect: () => void openVideos() },
          { label: t.shortcuts.open, onSelect: () => useCosmos.getState().setDialog("shortcuts") },
          { label: t.about.open, onSelect: () => useCosmos.getState().setDialog("about") },
        ]}
      />

      {open && (
        <div className="settings-panel" id={ids.panel} role="group" aria-label={t.settings.title}>
          {/* Onglets (1.11.1) : une chose à la fois, comme la fenêtre Réglages d'une app Mac ; flèches au clavier. */}
          <div className="settings-tabs" role="tablist" aria-label={t.settings.title} onKeyDown={onTabKey}>
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${ids.panel}-tab-${key}`}
                aria-controls={`${ids.panel}-${key}`}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                className={tab === key ? "is-current" : undefined}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          {project && (
            <section className="settings-col" role="tabpanel" id={`${ids.panel}-project`} aria-labelledby={`${ids.panel}-tab-project`} hidden={tab !== "project"}>
          {/* Réglage du projet (enregistré dans cosmos.json) */}
          <div className="settings-field-row">
            <label htmlFor={ids.kind}>{t.kinds.label}</label>
            <select
              id={ids.kind}
              value={kind}
              aria-describedby={ids.kindHint}
              onChange={(e) => isProjectKind(e.target.value) && setKind(e.target.value)}
            >
              {PROJECT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.kinds[k]}
                </option>
              ))}
            </select>
          </div>
          <p className="settings-hint" id={ids.kindHint}>
            {t.kinds.hint}
          </p>
          {interactiveProject && <p className="settings-hint">{t.interactive.projectNote}</p>}
          {interactiveProject && (
            <>
              <label className="settings-check">
                <input
                  type="checkbox"
                  checked={readGamebookPrefs(metaKeep).informal}
                  aria-describedby={ids.informalHint}
                  onChange={(e) => useCosmos.getState().setGamebookPrefs({ informal: e.target.checked })}
                />
                {t.interactive.informal}
              </label>
              <p className="settings-hint" id={ids.informalHint}>
                {t.interactive.informalHint}
              </p>
            </>
          )}
          {/* Le reste en volets repliables, un ouvert à la fois (décembre 2026 : l'onglet devenait une longue liste). */}
          {kind === "scenario" && (
            <SettingsDisclosure title={t.settings.projectScript} summary={t.settings.projectScriptSummary} name={ids.panel + "-project-sections"}>
              <div className="settings-field-row">
                <label htmlFor={ids.paper}>{t.kinds.paper}</label>
                <select
                  id={ids.paper}
                  value={paper}
                  aria-describedby={ids.paperHint}
                  onChange={(e) => isPaper(e.target.value) && setPaper(e.target.value)}
                >
                  {PAPERS.map((p) => (
                    <option key={p} value={p}>
                      {p === "letter" ? t.kinds.paperLetter : t.kinds.paperA4}
                    </option>
                  ))}
                </select>
              </div>
              <p className="settings-hint" id={ids.paperHint}>
                {t.kinds.paperHint}
              </p>
              <h3 className="settings-group-heading">{t.settings.sceneHeadings}</h3>
              <label className="settings-check" htmlFor={ids.numbers}>
                <input
                  id={ids.numbers}
                  type="checkbox"
                  checked={sceneNumbers}
                  aria-describedby={ids.numbersHint}
                  onChange={(e) => setSceneNumbers(e.target.checked)}
                />
                {t.kinds.sceneNumbers}
              </label>
              <p className="settings-hint" id={ids.numbersHint}>
                {t.kinds.sceneNumbersHint}
              </p>
              <label className="settings-check">
                <input type="checkbox" checked={underlineHeadings} onChange={(e) => useCosmos.getState().setUnderlineHeadings(e.target.checked)} />
                {t.kinds.underlineHeadings}
              </label>
              <h3 className="settings-group-heading">{t.settings.continuations}</h3>
              {/* (À SUIVRE) et (SUITE) : les mêmes réglages que la fenêtre PDF (scriptPdf), écran et PDF. */}
              <label className="settings-check">
                <input type="checkbox" checked={scriptPdf.breaks} onChange={(e) => useCosmos.getState().setScriptPdf({ breaks: e.target.checked })} />
                {t.settings.continuedSpeech}
                <small className="screenplay-mark">{t.screenplay.more} / {t.screenplay.contd}</small>
              </label>
              <label className="settings-check">
                <input type="checkbox" checked={scriptPdf.resumes} onChange={(e) => useCosmos.getState().setScriptPdf({ resumes: e.target.checked })} />
                {t.settings.afterAction}
                <small className="screenplay-mark">{t.screenplay.contd}</small>
              </label>
            </SettingsDisclosure>
          )}
          {/* Copies Markdown du projet (markdown/) : seulement là où il y a un vrai dossier (pas le navigateur). */}
          {storage.copies && (
            <SettingsDisclosure title={t.settings.projectFiles} summary={markdownCopies ? t.settings.markdownOn : t.settings.markdownOff} name={ids.panel + "-project-sections"}>
              <label className="settings-check" htmlFor={ids.copies}>
                <input id={ids.copies} type="checkbox" checked={markdownCopies} aria-describedby={ids.copiesHint} onChange={(e) => useCosmos.getState().setMarkdownCopies(e.target.checked)} />
                {t.copies.setting}
              </label>
              <p className="settings-hint" id={ids.copiesHint}>
                {t.copies.hint}
              </p>
            </SettingsDisclosure>
          )}
          {/* Écrire à plusieurs : projet partagé (#131), avec qui (#130), mode Relecteur, commentaires d'un .zip. */}
          <SettingsDisclosure id={SETTINGS_SECTIONS.together} title={t.settings.projectTogether} summary={togetherSummary} name={ids.panel + "-project-sections"}>
            {storage.copies && (
              <>
              <label className="settings-check" htmlFor={ids.shared}>
                <input id={ids.shared} type="checkbox" checked={shared} aria-describedby={ids.sharedHint} onChange={(e) => useCosmos.getState().setShared(e.target.checked)} />
                {t.shared.setting}
              </label>
              <p className="settings-hint" id={ids.sharedHint}>
                {t.shared.hint}
              </p>
              </>
            )}
            {shared && <SharingList />}
            <ReviewerSettings />
          </SettingsDisclosure>
          {/* IA pour ce projet : assistant externe (#62) et mode Atelier (1.8.0, seulement quand une IA est branchée
              ou s'il est déjà actif, pour pouvoir l'arrêter). */}
          {(mcpProject || isReady(config) || aiMode === "atelier") && (
            <SettingsDisclosure id={SETTINGS_SECTIONS.projectAi} title={t.settings.projectAi} summary={aiSummary} name={ids.panel + "-project-sections"}>
              <McpProjectSetting />
              {canGenerateImages(config?.provider ?? null) && <ProjectImageStyle />}
              {(isReady(config) || aiMode === "atelier") && (
                <>
              <label className="settings-check" htmlFor={ATELIER_SETTING_ID}>
                <input
                  id={ATELIER_SETTING_ID}
                  type="checkbox"
                  checked={aiMode === "atelier"}
                  aria-describedby={ids.atelierHint}
                  onChange={(e) => useCosmos.getState().setAiMode(e.target.checked ? "atelier" : "gardienne")}
                />
                {t.atelier.settingOn}
              </label>
              <div className="settings-hint" id={ids.atelierHint}>
                <p>{aiMode === "atelier" ? t.atelier.settingHint : t.atelier.settingOff}</p>
                {aiMode !== "atelier" && <p>{t.atelier.settingHint}</p>}
                <p>{t.atelier.settingKdp}</p>
              </div>
                </>
              )}
            </SettingsDisclosure>
          )}
            </section>
          )}

          <section className="settings-col" role="tabpanel" id={`${ids.panel}-general`} aria-labelledby={`${ids.panel}-tab-general`} hidden={tab !== "general"}>
          {/* Réglages de l'appareil, en volets (un seul ouvert à la fois), comme Ce projet et Écriture. */}
          <SettingsDisclosure title={t.settings.lookSection} summary={lookSummary} name={ids.panel + "-general-sections"} initiallyOpen>
          <label htmlFor={ids.lang}>{t.settings.language}</label>
          <select id={ids.lang} value={lang} onChange={(e) => isLang(e.target.value) && setLang(e.target.value)}>
            {(offeredLangs().includes(lang) ? offeredLangs() : [...offeredLangs(), lang]).map((code) => (
              // Chaque langue est écrite dans sa propre langue (« English », « Français »).
              <option key={code} value={code} lang={code}>
                {(langCoverage(code) ?? 1) < 1
                  ? fmt(t.settings.languagePartial, { name: LANG_NAMES[code], percent: new Intl.NumberFormat(lang, { style: "percent" }).format(Math.floor((langCoverage(code) ?? 1) * 100) / 100) })
                  : LANG_NAMES[code]}
              </option>
            ))}
          </select>
          {/* Guide des traducteurs (TRANSLATING.md) : toute langue est la bienvenue. */}
          <button type="button" className="link-button settings-link" onClick={() => void openExternal(TRANSLATE_URL)}>
            {t.settings.translateHelp} <span aria-hidden="true">↗</span>
          </button>
          <span className="settings-label" id={ids.theme}>{t.settings.theme}</span>
          <div role="group" aria-labelledby={ids.theme} className="appearance-modes">
            {themes.map(({ value, label }) => (
              <button key={value} type="button" aria-pressed={themePref === value} onClick={() => setThemePref(value)}>{label}</button>
            ))}
          </div>
          <span className="settings-label" id={ids.palette}>{t.settings.palette}</span>
          <div role="group" aria-labelledby={ids.palette} className="appearance-palettes">
            {PALETTES.map((id) => (
              <button key={id} type="button" aria-pressed={palette === id} onClick={() => setPalette(id)}>
                <span className="palette-sample" data-palette={id} aria-hidden="true" />
                {t.settings.palettes[id]}
              </button>
            ))}
          </div>
          {moreContrast && <p className="settings-hint">{t.settings.paletteSystemContrast}</p>}
          {/* Couleurs des intrigues pour les daltoniens (#157), réglage de l'appareil. */}
          <label htmlFor={ids.plotPalette}>{t.settings.plotPalette}</label>
          <select id={ids.plotPalette} aria-describedby={ids.plotPaletteHint} value={plotPalette} onChange={(e) => useSettings.getState().setPlotPalette(e.target.value as PlotPalette)}>
            <option value="standard">{t.settings.plotPaletteStandard}</option>
            <option value="bold">{t.settings.plotPaletteBold}</option>
          </select>
          <p className="settings-hint" id={ids.plotPaletteHint}>{t.settings.plotPaletteHint}</p>
          {/* Seulement avec une souris ou un trackpad : au doigt, déplacer et pincer ne changent pas. */}
          {finePointer && (
            <>
              <label htmlFor={ids.wheel}>{t.settings.wheel}</label>
              <select id={ids.wheel} value={wheelMode} onChange={(e) => useSettings.getState().setWheelMode(e.target.value as WheelMode)}>
                <option value="pan">{t.settings.wheelPan}</option>
                <option value="zoom">{t.settings.wheelZoom}</option>
              </select>
            </>
          )}
          </SettingsDisclosure>
          {/* Le nom d'auteur vient du profil (fenêtre « Toi, l'auteur », ProfileDialog). */}
          <SettingsDisclosure id={SETTINGS_SECTIONS.profile} title={t.settings.profileSection} summary={author || t.settings.authorNone} name={ids.panel + "-general-sections"}>
          <div className="settings-label" id={ids.author}>{t.settings.author}</div>
          <p className="settings-value" aria-labelledby={ids.author}>{author || t.settings.authorNone}</p>
          <p className="settings-hint">{t.settings.authorHint}</p>
          <button
            type="button"
            className="ghost-button"
            onClick={() => {
              setOpen(false);
              useCosmos.getState().setDialog("profile");
            }}
          >
            {t.settings.profileEdit}
          </button>
          </SettingsDisclosure>
          {/* Projets dans iCloud et mises à jour : seulement là où ils existent (app de bureau, Mac, iPhone, iPad). */}
          {(canUpdate() || (storage.icloud && icloudOk !== null)) && (
            <SettingsDisclosure id={SETTINGS_SECTIONS.app} title={t.settings.appSection} summary={appSummary} name={ids.panel + "-general-sections"}>
              {icloudOk === false && storage.icloud && (
                <p className="settings-hint" id={ids.icloudHint}>
                  {storage.canPickFolder ? t.settings.icloudOffMac : t.settings.icloudOff}
                </p>
              )}
              {icloudOk && storage.icloud && (
                <>
                  <label className="settings-check" htmlFor={ids.icloud}>
                    <input
                      id={ids.icloud}
                      type="checkbox"
                      aria-describedby={ids.icloudHint}
                      checked={icloudOn}
                      onChange={(e) => {
                        setIcloudOn(e.target.checked);
                        void useCosmos.getState().setIcloud(e.target.checked);
                      }}
                    />
                    {t.settings.icloud}
                  </label>
                  <p className="settings-hint" id={ids.icloudHint}>
                    {storage.canPickFolder ? t.settings.icloudHintMac : t.settings.icloudHint}
                  </p>
                </>
              )}
              {/* Mises à jour : app de bureau seulement (rien dans le navigateur ni sur mobile). */}
              <UpdateSettings checkboxId={ids.updates} heading={false} />
            </SettingsDisclosure>
          )}
          {/* Photos libres : Openverse sans clé ; Pixabay et Unsplash avec la clé de l'auteur, sur cet appareil seulement. */}
          <SettingsDisclosure title={t.photos.settingsSection} summary={photosSummary} name={ids.panel + "-general-sections"}>
          {(["pixabay", "unsplash"] as const).map((source) => (
            <Fragment key={source}>
              <label htmlFor={ids[source]}>{fmt(t.photos.settingsKey, { source: SOURCE_INFO[source].name })}</label>
              <input
                id={ids[source]}
                type="password"
                value={photos.keys[source]}
                autoComplete="off"
                spellCheck={false}
                aria-describedby={ids.photosHint}
                onChange={(e) => useSettings.getState().setPhotoKey(source, e.target.value)}
              />
            </Fragment>
          ))}
          <p className="settings-hint" id={ids.photosHint}>
            {t.photos.settingsHint}
          </p>
          </SettingsDisclosure>
          </section>

          <section className="settings-col" role="tabpanel" id={`${ids.panel}-writing`} aria-labelledby={`${ids.panel}-tab-writing`} hidden={tab !== "writing"}>
          <SettingsDisclosure title={t.settings.pageAppearance} summary={[new Intl.NumberFormat(lang, { style: "percent" }).format(writing.zoom), writing.textSize !== 1 ? fmt(t.settings.textSizeSummary, { size: new Intl.NumberFormat(lang, { style: "percent" }).format(writing.textSize) }) : "", t.settings.pageFonts[writing.pageFont], t.settings.lineSpacings[writing.lineSpacing]].filter(Boolean).join(" · ")} name={ids.panel + "-writing-sections"} initiallyOpen>
            <div className="settings-field-row">
              <label htmlFor={ids.pageZoom}>{t.settings.pageZoom}</label>
              <select id={ids.pageZoom} value={String(writing.zoom)} onChange={(e) => setWriting({ ...writing, zoom: Number(e.target.value) })}>
                {/* Une valeur relue hors des crans reste proposée, sinon la liste afficherait autre chose. */}
                {(PAGE_ZOOMS.includes(writing.zoom as (typeof PAGE_ZOOMS)[number]) ? PAGE_ZOOMS : [...PAGE_ZOOMS, writing.zoom].sort((a, b) => a - b)).map((z) => (
                  <option key={z} value={String(z)}>
                    {new Intl.NumberFormat(lang, { style: "percent" }).format(z)}
                  </option>
                ))}
              </select>
            </div>
            {/* Taille du texte du Manuscrit (#216) : le texte seul change, la page garde sa taille. */}
            <div className="settings-field-row">
              <label htmlFor={ids.textSize}>{t.settings.textSize}</label>
              <select id={ids.textSize} value={String(writing.textSize)} aria-describedby={ids.pageLookHint} onChange={(e) => setWriting({ ...writing, textSize: Number(e.target.value) })}>
                {(TEXT_SIZES.includes(writing.textSize as (typeof TEXT_SIZES)[number]) ? TEXT_SIZES : [...TEXT_SIZES, writing.textSize].sort((a, b) => a - b)).map((z) => (
                  <option key={z} value={String(z)}>
                    {new Intl.NumberFormat(lang, { style: "percent" }).format(z)}
                  </option>
                ))}
              </select>
            </div>
            {/* Police et interligne de la page du Manuscrit (#24) : à l'écran seulement. */}
            <div className="settings-field-row">
              <label htmlFor={ids.pageFont}>{t.settings.pageFont}</label>
              <select id={ids.pageFont} value={writing.pageFont} aria-describedby={ids.pageLookHint} onChange={(e) => setWriting({ ...writing, pageFont: e.target.value as PageFont })}>
                {PAGE_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {t.settings.pageFonts[f]}
                  </option>
                ))}
              </select>
            </div>
            {writing.pageFont === "system" && <SystemFontField />}
            <div className="settings-field-row">
              <label htmlFor={ids.lineSpacing}>{t.settings.lineSpacing}</label>
              <select id={ids.lineSpacing} value={writing.lineSpacing} aria-describedby={ids.pageLookHint} onChange={(e) => setWriting({ ...writing, lineSpacing: e.target.value as LineSpacing })}>
                {LINE_SPACINGS.map((l) => (
                  <option key={l} value={l}>
                    {t.settings.lineSpacings[l]}
                  </option>
                ))}
              </select>
            </div>
            <p className="settings-hint" id={ids.pageLookHint}>
              {t.settings.pageLookHint}
            </p>
          </SettingsDisclosure>
          <SettingsDisclosure title={t.settings.typingTools} summary={t.settings.typingSummary} name={ids.panel + "-writing-sections"}>
            {/* Machine à écrire hors du mode focus (#267) ; celle du mode focus se règle dans sa barre. */}
            <label className="settings-check" htmlFor={ids.typewriterAlways}>
              <input id={ids.typewriterAlways} type="checkbox" aria-describedby={ids.typewriterAlwaysHint} checked={writing.typewriterAlways} onChange={(e) => setWriting({ ...writing, typewriterAlways: e.target.checked })} />
              {t.settings.typewriterAlways}
            </label>
            <p className="settings-hint" id={ids.typewriterAlwaysHint}>{t.settings.typewriterAlwaysHint}</p>
            {/* Typographie à la frappe (manuscrit, cartes, Bible) : selon la langue, ou choisie, ou aucune. */}
            <div className="settings-field-row">
              <label htmlFor={ids.typography}>{t.settings.typography}</label>
              <select
                id={ids.typography}
                aria-describedby={ids.typographyHint}
                value={writing.typography}
                onChange={(e) => isTypographySetting(e.target.value) && setWriting({ ...writing, typography: e.target.value })}
              >
                <option value="auto">{t.settings.typographyModes.auto}</option>
                {typoOptions(lang).map(({ code, language, quotes }) => (
                  <option key={code} value={code}>
                    {fmt(t.settings.typographyLang, { language, quotes })}
                  </option>
                ))}
                <option value="off">{t.settings.typographyModes.off}</option>
              </select>
            </div>
            <p className="settings-hint" id={ids.typographyHint}>{t.settings.typographyHint}</p>
            {/* Correcteur et suggestions du système (writingAids.ts) : réglages de l'appareil. */}
            <div className="settings-field-row">
              <label htmlFor={ids.spell}>{t.settings.spellcheck}</label>
              <select
                id={ids.spell}
                aria-describedby={ids.spellHint}
                value={writing.spellcheck}
                onChange={(e) => isSpellcheckMode(e.target.value) && setWriting({ ...writing, spellcheck: e.target.value })}
              >
                {SPELLCHECK_MODES.map((v) => (
                  <option key={v} value={v}>
                    {t.settings.spellcheckModes[v]}
                  </option>
                ))}
              </select>
            </div>
            <p className="settings-hint" id={ids.spellHint}>{t.settings.spellcheckHint}</p>
            {writing.spellcheck === "all" && ltLive(languageTool) && <p className="settings-hint">{t.settings.spellcheckByLt}</p>}
            <label className="settings-check" htmlFor={ids.suggestions}>
              <input id={ids.suggestions} type="checkbox" aria-describedby={ids.suggestionsHint} checked={writing.suggestions} onChange={(e) => setWriting({ ...writing, suggestions: e.target.checked })} />
              {t.settings.suggestions}
            </label>
            <p className="settings-hint" id={ids.suggestionsHint}>{t.settings.suggestionsHint}</p>
            <label className="settings-check" htmlFor={ids.glossary}>
              <input id={ids.glossary} type="checkbox" aria-describedby={ids.glossaryHint} checked={writing.glossary} onChange={(e) => setWriting({ ...writing, glossary: e.target.checked })} />
              {t.settings.glossary}
            </label>
            <p className="settings-hint" id={ids.glossaryHint}>{t.settings.glossaryHint}</p>
            <SettingsDisclosure title="LanguageTool">
              {/* LanguageTool (à la demande, menu ⋯ du manuscrit et du scénario) : service, compte Premium, serveur personnel. */}
              <div className="settings-field-row">
                <label htmlFor={ids.lt}>{t.languageTool.server}</label>
                <select id={ids.lt} aria-describedby={ids.ltHint} value={languageTool.server} onChange={(e) => isLtServer(e.target.value) && setLanguageTool({ server: e.target.value })}>
                  {LT_SERVERS.map((v) => (
                    <option key={v} value={v}>
                      {t.languageTool.servers[v]}
                    </option>
                  ))}
                </select>
              </div>
              {languageTool.server !== "off" && (
                <p className="settings-hint" id={ids.ltHint}>
                  {ltLeavesDevice(languageTool) ? t.languageTool.hint : t.languageTool.hintLocal}
                </p>
              )}
              {languageTool.server === "premium" && (
                <>
                  <label htmlFor={ids.ltUser}>{t.languageTool.username}</label>
                  <input id={ids.ltUser} type="text" inputMode="email" autoComplete="off" spellCheck={false} value={languageTool.username} onChange={(e) => setLanguageTool({ username: e.target.value })} />
                  <label htmlFor={ids.ltKey}>{t.languageTool.key}</label>
                  <input id={ids.ltKey} type="password" autoComplete="off" spellCheck={false} aria-describedby={ids.ltKeyHint} value={languageTool.key} onChange={(e) => setLanguageTool({ key: e.target.value })} />
                  <p className="settings-hint" id={ids.ltKeyHint}>{t.languageTool.keyHint}</p>
                </>
              )}
              {(languageTool.server === "premium" || languageTool.server === "custom") && (
                <>
                  <label className="settings-check" htmlFor={ids.ltLive}>
                    <input id={ids.ltLive} type="checkbox" aria-describedby={ids.ltLiveHint} checked={languageTool.live} onChange={(e) => setLanguageTool({ live: e.target.checked })} />
                    {t.languageTool.live}
                  </label>
                  <p className="settings-hint" id={ids.ltLiveHint}>
                    {ltLeavesDevice(languageTool) ? t.languageTool.liveHint : t.languageTool.liveHintLocal}
                  </p>
                </>
              )}
              {languageTool.server === "public" && <p className="settings-hint">{t.languageTool.livePublic}</p>}
              {languageTool.server === "custom" && (
                <>
                  <label htmlFor={ids.ltUrl}>{t.languageTool.url}</label>
                  <input
                    id={ids.ltUrl}
                    type="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={LT_CUSTOM_DEFAULT}
                    aria-describedby={ids.ltUrlHint}
                    value={languageTool.url}
                    onChange={(e) => setLanguageTool({ url: e.target.value })}
                  />
                  <p className="settings-hint" id={ids.ltUrlHint}>{t.languageTool.urlHint}</p>
                  {/* Version web (#227) : un serveur personnel doit accepter les appels de cette page. */}
                  {inBrowser() && <p className="settings-hint">{fmt(t.languageTool.webOrigin, { origin: location.origin })}</p>}
                </>
              )}
            </SettingsDisclosure>
          </SettingsDisclosure>
          {/* Mode focus sur téléphone : sa barre n'a que la sortie, ses réglages sont donc ici. */}
          {phone && (
          <SettingsDisclosure title={t.settings.workspace} summary={t.focus.highlights[writing.highlight]} name={ids.panel + "-writing-sections"}>
              <>
                <div className="settings-field-row">
                  <label htmlFor={ids.focusHl}>{t.settings.focusHighlight}</label>
                  <select id={ids.focusHl} value={writing.highlight} onChange={(e) => setWriting({ ...writing, highlight: e.target.value as typeof writing.highlight })}>
                    {FOCUS_HIGHLIGHTS.map((h) => (
                      <option key={h} value={h}>
                        {t.focus.highlights[h]}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="settings-check" htmlFor={ids.focusTw}>
                  <input id={ids.focusTw} type="checkbox" checked={writing.typewriter} onChange={(e) => setWriting({ ...writing, typewriter: e.target.checked })} />
                  {t.settings.focusTypewriter}
                </label>
              </>
          </SettingsDisclosure>
          )}
          </section>

          <section className="settings-col" role="tabpanel" id={`${ids.panel}-ai`} aria-labelledby={`${ids.panel}-tab-ai`} hidden={tab !== "ai"}>
          {/* IA facultative : un service au choix, en ligne ou sur la machine */}
          <label htmlFor={ids.ai}>{t.ai.provider}</label>
          <select
            id={ids.ai}
            value={provider ?? ""}
            aria-describedby={ids.aiHint}
            onChange={(e) => {
              setAi({ ...ai, provider: isAiProvider(e.target.value) ? e.target.value : null });
              setModels([]);
              setAiStatus("");
            }}
          >
            <option value="">{t.ai.none}</option>
            {AI_PROVIDERS.filter((p) => p !== "chatgpt" || offersChatGPT()).filter((p) => p !== "apple" || p === provider || (apple !== null && isOffered(apple))).map((p) =>
              p === "apple" && apple !== "available" ? (
                // Proposé grisé (raison sous la liste) ; gardé s'il est déjà choisi, pour pouvoir en changer.
                <option key={p} value={p} disabled={p !== provider}>
                  {fmt(t.apple.unavailableOption, { name: t.ai.providers[p] })}
                </option>
              ) : (
                <option key={p} value={p}>
                  {t.ai.providers[p]}
                </option>
              ),
            )}
          </select>
          <p className="settings-hint" id={ids.aiHint}>
            {!provider ? t.ai.hintNone : provider === "chatgpt" ? t.ai.chatgpt.hint : PROVIDERS[provider].device ? t.apple.hint : !PROVIDERS[provider].local ? t.ai.hintCloud : isLoopback(config?.url ?? "") ? t.ai.hintLocal : t.ai.hintRemote}
          </p>
          {/* Version web (#227) : Ollama et LM Studio refusent par défaut les appels d'une page web. */}
          {inBrowser() && (provider === "ollama" || provider === "lmstudio") && (
            <p className="settings-hint">{fmt(t.ai.webOrigin[provider], { origin: location.origin })}</p>
          )}
          {/* Apple Intelligence proposé grisé : la raison, et de quoi vérifier de nouveau. */}
          {provider !== "apple" && apple !== null && isOffered(apple) && apple !== "available" && (
            <>
              <p className="settings-hint" role="status">
                {appleChecking ? t.apple.checking : t.apple.availability[apple]}
              </p>
              <button type="button" className="ghost-button" disabled={appleChecking} onClick={checkApple}>
                {t.apple.recheck}
              </button>
            </>
          )}
          {provider && config && PROVIDERS[provider].device && (
            <>
              <p className="settings-hint" role="status">
                {appleChecking || apple === null ? t.apple.checking : t.apple.availability[apple]}
              </p>
              <p className="settings-hint">{t.apple.small}</p>
              <button type="button" className="ghost-button" disabled={appleChecking} onClick={checkApple}>
                {t.apple.recheck}
              </button>
              <p className="settings-hint">{t.apple.noSemantic}</p>
            </>
          )}
          {provider === "chatgpt" && chatgptControls}
          {provider && provider !== "chatgpt" && config && !PROVIDERS[provider].device && (
            <>
              {tab === "ai" && (
                <ApiCredential
                  key={provider}
                  value={config.key}
                  onChange={(value) => patchAi("keys", value)}
                  server={PROVIDERS[provider].local ? {
                    url: config.url,
                    placeholder: PROVIDERS[provider].url,
                    onChange: (url) => patchAi("urls", url),
                  } : undefined}
                />
              )}
              <label htmlFor={ids.aiModel}>{t.ai.model}</label>
              {/* Une liste déroulante dès que les modèles sont connus : un champ avec suggestions n'aurait
                  montré que ceux qui commencent comme le modèle déjà choisi (souvent un seul). */}
              {models.length > 0 && !typing ? (
                <select
                  id={ids.aiModel}
                  value={config.model}
                  onChange={(e) => (e.target.value === OTHER_MODEL ? setTyping(true) : patchAi("models", e.target.value))}
                >
                  {!config.model.trim() && <option value="">{t.ai.chooseModel}</option>}
                  {[...new Set([...(config.model.trim() ? [config.model] : []), ...models])].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value={OTHER_MODEL}>{t.ai.otherModel}</option>
                </select>
              ) : (
                <input id={ids.aiModel} type="text" value={config.model} autoComplete="off" spellCheck={false} onChange={(e) => patchAi("models", e.target.value)} />
              )}
              <button type="button" className="ghost-button" disabled={testing} onClick={() => void test()}>
                {t.ai.test}
              </button>
              {/* Recherche par le sens : seulement sur la machine (le texte ne part pas en ligne). */}
              {canEmbed(provider) ? (
                <>
                  <label htmlFor={ids.aiEmbed}>{t.semantic.embedModel}</label>
                  {models.length > 0 ? (
                    <select id={ids.aiEmbed} value={embedModel} aria-describedby={ids.aiEmbedHint} onChange={(e) => patchAi("embedModels", e.target.value)}>
                      <option value="">{t.semantic.noEmbedModel}</option>
                      {[...new Set([...(embedModel ? [embedModel] : []), ...models])].map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input id={ids.aiEmbed} type="text" value={embedModel} aria-describedby={ids.aiEmbedHint} autoComplete="off" spellCheck={false} onChange={(e) => patchAi("embedModels", e.target.value)} />
                  )}
                  <p className="settings-hint" id={ids.aiEmbedHint}>
                    {t.semantic.embedHint}
                  </p>
                </>
              ) : (
                <p className="settings-hint">{t.semantic.cloudOnly}</p>
              )}
              {/* Images de référence du mode Atelier (1.10.0) : modèle d'image, ou la phrase qui dit que le service n'en fait pas. */}
              <ImageModelField provider={provider} />
              <p className="settings-hint" role="status">
                {aiStatus}
              </p>
            </>
          )}
          {/* Assistant externe par MCP (#62) : indépendant du service choisi ci-dessus (l'IA est celle de l'auteur). */}
          <McpAppSettings />
          </section>
        </div>
      )}
    </div>
  );
}

/** Style des images du projet (#208, #209) : proposé par défaut à chaque génération, fenêtre ou assistant IA. */
function ProjectImageStyle() {
  const t = useT();
  const value = useCosmos((s) => s.imageStyle);
  const genre = useProjectGenre();
  const id = useId();
  return (
    <div className="image-gen-style settings-image-style">
      <ImageStyleField id={id} label={t.imageGen.settingsLabel} value={value} genre={genre} describedBy={`${id}-hint`} onChange={(next) => useCosmos.getState().setImageStyle(next)} />
      <p className="settings-hint" id={`${id}-hint`}>
        {t.imageGen.settingsHint}
      </p>
    </div>
  );
}
