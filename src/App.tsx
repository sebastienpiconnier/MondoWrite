import { openGuide } from "./help";
import { CoauthorNotice } from "./components/CoauthorChanges";
import { ServiceCopiesNotice } from "./components/ServiceCopies";
import { ForeignCloudNotice } from "./components/ForeignCloudNotice";
import { SHARED_SYNC_MS, pollsSharedFolder } from "./collabMobile";
import { ReviewerNotice } from "./components/Reviewer";
import { HeldBubble } from "./components/HeldBubble";
import { useEffect } from "react";
import { listenForNativeDragScroll } from "./components/nativeDragScroll";
import { sendCommand } from "./commands";
import { openPalette } from "./commandList";
import { captureSpot } from "./resume";
import { SPOT_DELAY_MS, noteOpenProject } from "./crashResume";
import { forgetPlace, keepPlace } from "./components/keepPlaceRun";
import { reviewProjectClosed, reviewProjectOpened } from "./storeReview";
import { nextZoom, useSettings } from "./settings";
import { ReactFlowProvider } from "@xyflow/react";
import { useCosmos, type CosmosState } from "./store";
import { TopBar } from "./components/TopBar";
import { Toile } from "./components/Toile";
import { Bible } from "./components/Bible";
import { ScreenplayView } from "./components/ScreenplayView";
import { Sequencier } from "./components/Sequencier";
import { Plan } from "./components/Plan";
import { Manuscript } from "./components/Manuscript";
import { Home } from "./components/Home";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Tour } from "./components/Tour";
import { Dialogs } from "./components/Dialogs";
import { ConfirmChapter } from "./components/ConfirmChapter";
import { TrashNotice } from "./components/TrashList";
import { AssistantNotice } from "./components/AssistantNotice";
import { AskNotice } from "./components/AskNotice";
import { AssistantImages } from "./components/AssistantImages";
import { UpdateNotice, useLaunchUpdateCheck } from "./components/Updates";
import { PwaNotice } from "./components/PwaNotice";
import { fmt, useT } from "./i18n";
import { storage } from "./storage";
import { forgetMediaUrls } from "./components/useMediaUrl";
import { StructureNotice } from "./components/StructureNotice";
import { ConflictNotice } from "./components/ConflictNotice";
import { RetroInvite } from "./components/StructureTools";
import { ScrivenerReportNotice } from "./components/ScrivenerImport";
import { StoryImportReport } from "./components/StoryImportReport";
import { NotesImportReport } from "./components/NotesImportReport";
import { shownView, usePhone } from "./components/usePhone";
import { toggleFullscreen } from "./fullscreen";
import { isMobileOS } from "./platform";
import { findOrSearch } from "./writingFind";
import { rememberCover } from "./projectCovers";

const AUTOSAVE_DELAY = 2500; // ms après la dernière modification (800 faisait clignoter « Non enregistré » à chaque pause)
/** Ce qui s'écrit dans le projet : toute modification de l'un d'eux relance le délai de la sauvegarde auto. */
const SAVED_KEYS = [
  "nodes", "frames", "edges", "screenplay", "title", "kind", "paper", "sceneNumbers", "underlineHeadings",
  "manuscript", "plan", "pitch", "trash", "goals", "progress", "print", "scriptPdf", "revisions", "bibleExport", "coverDesign", "bookStyle", "imageStyle", "hideWires", "shared", "roles", "reviewCopy", "aiMode", "journal", "comments", "authors", "structure", "reservations", "sceneEdits", "markdownCopies", "chutier",
  "paperChosen", "metaKeep", "awaitingLayout",
] as const satisfies readonly (keyof CosmosState)[];

export function App() {
  const t = useT();
  useEffect(listenForNativeDragScroll, []);
  // Vignette de la couverture du projet ouvert, pour la vue « Couvertures » de l'accueil (projectCovers.ts).
  useEffect(() => {
    const sync = (s: CosmosState) => {
      const id = s.screen === "project" ? storage.current?.() : null;
      if (id) void rememberCover(id, s.pitch.visuel, (name) => storage.readMedia(name));
    };
    sync(useCosmos.getState());
    return useCosmos.subscribe((s, before) => {
      if (s.screen !== before.screen || s.pitch.visuel !== before.pitch.visuel) sync(s);
    });
  }, []);
  const storedView = useCosmos((s) => s.view);
  // Téléphone : Carnet à la place du canevas et du Plan (usePhone.ts).
  const phone = usePhone();
  const view = shownView(storedView, phone);
  const kind = useCosmos((s) => s.kind);
  const loaded = useCosmos((s) => s.loaded);
  const screen = useCosmos((s) => s.screen);
  const focusMode = useCosmos((s) => s.focusMode);
  const status = useCosmos((s) => s.status);
  const saveError = useCosmos((s) => s.saveError);
  const closeProject = useCosmos((s) => s.closeProject);
  const start = useCosmos((s) => s.start);
  const save = useCosmos((s) => s.saveNow);
  const lockedBy = useCosmos((s) => s.lockedBy);
  const takeOver = useCosmos((s) => s.takeOver);
  // App de bureau : une nouvelle version est cherchée peu après le lancement (une fois par jour au plus).
  useLaunchUpdateCheck();

  // Au lancement : la liste des projets, puis l'accueil.
  useEffect(() => {
    start();
  }, [start]);

  // « Reprendre là où j'en étais » (#27) : la vue (et la scène de la vue qu'on quitte) relevées à chaque changement ;
  // la même position fait suivre la scène en cours d'une vue à l'autre (#144).
  useEffect(
    () =>
      useCosmos.subscribe((s, prev) => {
        if (s.screen === "project" && prev.screen !== "project") forgetPlace();
        // Projet ouvert noté pour le rouvrir si WebKit plante et que la page se recharge (#215).
        if (s.screen !== prev.screen) noteOpenProject(s.screen === "project" ? storage.current?.() : null);
        if (s.screen !== "project" || prev.screen !== "project" || s.view === prev.view) return;
        captureSpot(storage.current?.(), s.view);
        // Garder sa place (#144) : la scène où l'on écrivait suit d'une vue à l'autre.
        keepPlace(s, prev);
      }),
    [],
  );

  // Plantage de WebKit (#215) : la page rechargée rouvre le projet là où était le curseur. La position n'était relevée
  // qu'en changeant de vue, après un enregistrement ou en quittant le projet ; elle l'est aussi quand le curseur bouge
  // (le correcteur sélectionne la faute juste avant de planter), un court instant après.
  useEffect(() => {
    if (screen !== "project") return;
    let timer = 0;
    const onSelection = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => captureSpot(storage.current?.(), useCosmos.getState().view), SPOT_DELAY_MS);
    };
    document.addEventListener("selectionchange", onSelection);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, [screen]);

  // Note sur l'App Store (iPhone et iPad, src/storeReview.ts) : jours d'utilisation comptés à l'ouverture d'un
  // projet ; la fenêtre d'iOS n'est demandée qu'au retour à l'accueil, une fois l'accueil affiché.
  useEffect(
    () =>
      useCosmos.subscribe((s, prev) => {
        if (s.screen === prev.screen) return;
        if (s.screen === "project") void reviewProjectOpened();
        else if (s.screen === "home" && prev.screen === "project") window.setTimeout(() => void reviewProjectClosed(), 1500);
      }),
    [],
  );

  // De retour à l'accueil : les images lues appartenaient au projet qu'on quitte.
  useEffect(() => {
    if (screen === "home") forgetMediaUrls();
  }, [screen]);

  // Projet ouvert : on surveille son dossier (app de bureau). Un fichier changé dans un autre logiciel est
  // repris aussitôt, ou devient un conflit s'il a aussi été modifié ici. Même relecture au retour dans la fenêtre.
  useEffect(() => {
    if (screen !== "project") return;
    const sync = () => void useCosmos.getState().syncFromDisk();
    let stop: (() => void) | null = null;
    let cancelled = false;
    storage
      .watch?.(sync)
      .then((unwatch) => {
        if (cancelled) unwatch();
        else stop = unwatch;
      })
      .catch((err) => console.error(err));
    window.addEventListener("focus", sync);
    // iPhone/iPad : au retour dans l'app (focus n'est pas toujours émis), relecture des changements venus d'iCloud.
    const visible = () => document.visibilityState === "visible" && sync();
    document.addEventListener("visibilitychange", visible);
    // iPhone/iPad, projet partagé (#129) : pas de surveillance du dossier, donc une relecture régulière tant que l'app est
    // au premier plan, pour voir arriver les changements des coauteurs sans quitter l'app.
    const poll = window.setInterval(() => {
      const shared = useCosmos.getState().shared;
      if (pollsSharedFolder({ mobile: isMobileOS(), shared, visible: document.visibilityState === "visible" })) sync();
    }, SHARED_SYNC_MS);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener("visibilitychange", visible);
      cancelled = true;
      stop?.();
      window.removeEventListener("focus", sync);
    };
  }, [screen]);

  // Sauvegarde automatique : chaque modification relance le délai,
  // on enregistre quand l'auteur marque une pause.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useCosmos.subscribe((s, prev) => {
      if (!s.loaded || s.screen !== "project" || s.status !== "modifie") return;
      // Tout ce qui s'enregistre relance le délai, y compris la frappe dans le Manuscrit (sinon on enregistrait
      // toutes les 2,5 s en pleine saisie, copies Markdown et version du jour comprises).
      const same = SAVED_KEYS.every((k) => s[k] === prev[k]);
      if (same && s.status === prev.status) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Le projet a pu être fermé entre-temps (« Projets » enregistre déjà) : rien à faire.
        const now = useCosmos.getState();
        if (now.screen === "project" && now.status === "modifie") void now.save();
      }, AUTOSAVE_DELAY);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, []);

  // Cmd/Ctrl + S : sauvegarde immédiate. Cmd/Ctrl + Z, Maj + Z ou Y : annuler, rétablir.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // F1 : le guide de l'utilisateur (aide en ligne), partout. Sur Mac, aussi dans le menu Aide.
      if (e.key === "F1" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void openGuide();
        return;
      }
      // F11 : plein écran, le geste habituel de Windows et de Linux (sur Mac, la touche est au système).
      if (e.key === "F11" && !e.metaKey && !e.ctrlKey && !e.altKey && !isMobileOS()) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }
      // F3, Maj + F3 : occurrence suivante ou précédente de la recherche, dans le Manuscrit et le Scénario (#85).
      if (e.key === "F3" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (useCosmos.getState().screen !== "project" || useCosmos.getState().view !== "manuscrit") return;
        e.preventDefault();
        findOrSearch(e.shiftKey ? -1 : 1);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      // Cmd/Ctrl + / : la liste des raccourcis, partout (accueil compris).
      if (key === "/" || e.code === "Slash") {
        e.preventDefault();
        const { dialog, setDialog } = useCosmos.getState();
        setDialog(dialog === "shortcuts" ? null : "shortcuts");
        return;
      }
      // Cmd/Ctrl + virgule : les réglages (convention du Mac), accueil compris.
      if (key === "," && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        sendCommand("settings");
        return;
      }
      // Cmd/Ctrl + K : la palette de commandes (#26), partout (accueil compris) ; une seconde fois la referme.
      if (key === "k" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        if (useCosmos.getState().dialog === "commands") useCosmos.getState().setDialog(null);
        else openPalette();
        return;
      }
      if (useCosmos.getState().screen !== "project") return;
      // Cmd/Ctrl + 1 à 4 : Canevas, Plan, Bible, Manuscrit.
      const views = ["toile", "plan", "bible", "manuscrit"] as const;
      const digit = /^Digit([1-4])$/.exec(e.code)?.[1] ?? (/^[1-4]$/.test(key) ? key : null);
      // Rechercher et remplacer : les vues Manuscrit et Scénario l'ouvrent elles-mêmes, avec la scène en cours.
      if (e.shiftKey && !e.altKey && key === "h" && useCosmos.getState().view !== "manuscrit") {
        e.preventDefault();
        useCosmos.getState().openReplace();
        return;
      }
      // Cmd/Ctrl + plus, moins, zéro : zoom de la page du manuscrit ou du scénario (vue Manuscrit seulement).
      const zoomStep = e.altKey ? null : key === "+" || key === "=" ? 1 : key === "-" || e.code === "Minus" ? -1 : !e.shiftKey && (key === "0" || e.code === "Digit0" || e.code === "Numpad0") ? 0 : null;
      if (zoomStep !== null && useCosmos.getState().view === "manuscrit") {
        e.preventDefault();
        const { writing, setWriting } = useSettings.getState();
        setWriting({ ...writing, zoom: nextZoom(writing.zoom, zoomStep) });
        return;
      }
      // Cmd/Ctrl + Alt + G, avec Maj : la même chose que F3, que le Mac garde pour lui (#85). Lu par `e.code` : Alt
      // change la lettre sur Mac.
      if (e.altKey && e.code === "KeyG" && useCosmos.getState().view === "manuscrit") {
        e.preventDefault();
        findOrSearch(e.shiftKey ? -1 : 1);
        return;
      }
      // Cmd/Ctrl + G : aller à une page, une scène, un chapitre (Manuscrit ou Scénario), depuis n'importe quelle vue.
      if (key === "g" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        useCosmos.getState().setDialog("goto");
        return;
      }
      if (digit && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        useCosmos.getState().setView(views[Number(digit) - 1]);
        return;
      }
      if (key === "s") {
        e.preventDefault();
        save();
        return;
      }
      // Annuler / rétablir : dans un champ ou un éditeur, c'est leur propre historique qui répond.
      if (key !== "z" && key !== "y") return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']")) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) useCosmos.getState().redo();
      else useCosmos.getState().undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save]);

  if (!loaded) return <div className="loading">{t.app.loading}</div>;
  // Échec d'enregistrement : la cause, quand le système la donne, et ce qu'on peut y faire.
  const saveMessage =
    saveError === "full"
      ? t.app.saveFull
      : saveError === "missing"
        ? t.app.saveMissing
        : saveError === "permission"
          ? t.app.saveDenied
          : storage.canPickFolder
            ? t.app.saveFailedFolder
            : t.app.saveFailed;
  if (screen === "home")
    return (
      <>
        <Home />
        <UpdateNotice />
        <PwaNotice />
        <Dialogs />
      <ConfirmChapter />
      </>
    );

  return (
    <ReactFlowProvider>
      <div className={`app${focusMode && view === "manuscrit" ? "" : " has-tabbar"}`}>
        {/* Mode focus (scénario ou manuscrit) : la barre du haut s'efface, la page prend la place. */}
        {!(focusMode && view === "manuscrit") && <TopBar />}
        {status === "erreur" && (
          <div className="app-alert" role="alert">
            <span>{saveMessage}</span>
            <span className="app-alert-actions">
              <button type="button" className="ghost-button" onClick={save}>
                {t.app.retry}
              </button>
              {storage.canPickFolder && (saveError === "missing" || saveError === "permission") && (
                <button type="button" className="ghost-button" onClick={() => void useCosmos.getState().relocateProject()}>
                  {t.app.relocate}
                </button>
              )}
              <button type="button" className="ghost-button" onClick={() => void useCosmos.getState().exportProjectCopy()}>
                {t.app.exportCopy}
              </button>
              <button type="button" className="ghost-button" onClick={() => closeProject(true)}>
                {t.app.leaveUnsaved}
              </button>
            </span>
          </div>
        )}
        {lockedBy && (
          <div className="app-alert" role="alert">
            <span>{fmt(t.app.lockedBy, { device: lockedBy })}</span>
            <span className="app-alert-actions">
              <button type="button" className="ghost-button" title={t.app.takeOverHint} onClick={() => void takeOver()}>
                {t.app.takeOver}
              </button>
            </span>
          </div>
        )}
        <ConflictNotice />
        <StructureNotice />
        <CoauthorNotice />
        <ServiceCopiesNotice />
        <ForeignCloudNotice />
        <ReviewerNotice />
        <HeldBubble />
        <ScrivenerReportNotice />
        <StoryImportReport />
        <NotesImportReport />
        <RetroInvite />
        <main className="app-main">
          {/* Une vue qui plante laisse la barre du haut et les autres vues (#190). */}
          <ErrorBoundary resetKey={`${view}:${kind}`}>
            {view === "toile" && <Toile />}
            {view === "bible" && <Bible />}
            {view === "plan" && (kind === "scenario" ? <Sequencier /> : <Plan />)}
            {/* Même vue, deux ateliers : prose pour un roman (à venir), format cinéma pour un scénario. */}
            {view === "manuscrit" && (kind === "scenario" ? <ScreenplayView /> : <Manuscript />)}
          </ErrorBoundary>
        </main>
      </div>
      <Tour />
      <TrashNotice />
      <AssistantNotice />
      <AskNotice />
      <AssistantImages />
      {/* Le mode focus n'est pas dérangé : le bandeau attend qu'on en sorte. */}
      {!focusMode && <UpdateNotice />}
      {!focusMode && <PwaNotice />}
      <Dialogs />
      <ConfirmChapter />
    </ReactFlowProvider>
  );
}
