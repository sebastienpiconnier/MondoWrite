// Fenêtres par-dessus l'app : la liste des raccourcis clavier (Cmd/Ctrl + /) et « À propos de MondoWrite ».
// Ouvertes depuis les Réglages ou au clavier ; <dialog> natif : Échap ferme, le focus est retenu dedans.

import { CoauthorChangesDialog } from "./CoauthorChanges";
import { ServiceCopiesDialog } from "./ServiceCopies";
import { SynopsisDialog } from "./SynopsisDialog";
import { closeExpandedCard } from "../motion";
import { DialogClose } from "./DialogClose";
import { BrandMark, Wordmark } from "./BrandMark";
import { useEffect, useRef, useState } from "react";
import { useCosmos, type CosmosState } from "../store";
import { useT } from "../i18n";
import { shortcutScore } from "../shortcutSearch";
import { shortcutKeyName, SHORTCUT_GROUPS, type ShortcutGroup } from "../shortcuts";
import { isAppleKeyboard, isTouch, openExternal } from "../platform";
import { openBugReport } from "../reportBug";
import { canRateInStore, openStoreReviewPage } from "../storeReview";
import { version } from "../../package.json";
import { TrashList } from "./TrashList";
import { DocumentViewer } from "./DocumentViewer";
import { PhotoSearch } from "./PhotoSearch";
import { UpdateSettings } from "./Updates";
import { ExpandedCard } from "./ExpandedCard";
import { ReplacePanel } from "./ReplacePanel";
import { EpubPanel } from "./EpubPanel";
import { PaperbackPanel } from "./PaperbackPanel";
import { StatsPanel } from "./StatsPanel";
import { GoToPanel } from "./GoToPanel";
import { InsertIntoSceneDialog } from "./InsertIntoScene";
import { CommandPalette } from "./CommandPalette";
import { ScriptPdfPanel } from "./ScriptPdfPanel";
import { BibleExportDialog } from "./BibleExportDialog";
import { ProfileDialog } from "./ProfileDialog";
import { VracDialog } from "./VracDialog";
import { CastDialog } from "./CastDialog";
import { VersionsDialog } from "./VersionsDialog";
import { PlayDialog } from "./PlayDialog";
import { BackupsDialog } from "./BackupsDialog";
import { SynonymsPanel } from "./SynonymsPanel";
import { NamePicker } from "./NamePicker";
import { RevisionPanel } from "./RevisionPanel";
import { WebPagePanel } from "./WebPagePanel";

const REPO = "https://github.com/sebastienpiconnier/MondoWrite";

type DialogName = NonNullable<CosmosState["dialog"]>;

// Fenêtres où l'on ne remplit rien (#263) : un clic à côté les ferme aussi. Ailleurs, une saisie se perdrait.
const READ_ONLY = new Set<DialogName>(["about", "backups", "card", "changes", "commands", "copies", "document", "goto", "insert", "names", "shortcuts", "stats", "synonyms", "synopsis", "trash", "versions"]);
// Fenêtres ouvertes sur leur croix : on y lit d'abord. Les autres s'ouvrent sur leur premier champ ou bouton.
const FOCUS_CLOSE = new Set<DialogName>(["about", "card", "document", "play", "stats", "versions"]);

const DIALOG_CLASS: Partial<Record<DialogName, string>> = {
  document: "is-document",
  photos: "is-photos",
  card: "is-card",
  replace: "is-replace",
  paperback: "is-replace is-paperback",
  epub: "is-replace is-paperback",
  stats: "is-stats",
  goto: "is-goto",
  commands: "is-goto",
  insert: "is-goto",
  synonyms: "is-replace is-names",
  names: "is-replace is-names",
  scriptPdf: "is-stats is-script-pdf",
  bibleExport: "is-stats is-script-pdf is-bible-export",
  profile: "is-replace is-profile",
  vrac: "is-replace is-vrac",
  cast: "is-replace is-vrac is-cast",
  versions: "is-stats is-versions",
  changes: "is-stats is-versions",
  copies: "is-stats is-versions",
  backups: "is-replace is-backups",
  revisions: "is-replace is-revisions",
  play: "is-play",
  webPage: "is-replace is-web-page",
  synopsis: "is-stats is-synopsis",
};

export function Dialogs() {
  const dialog = useCosmos((s) => s.dialog);
  const expanded = useCosmos((s) => (s.dialog === "card" ? s.nodes.find((n) => n.id === s.expandedId)?.data : undefined));
  const setDialog = useCosmos((s) => s.setDialog);
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const t = useT();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const cross = closeRef.current;
    const onCross = !!dialog && (FOCUS_CLOSE.has(dialog) || (dialog === "shortcuts" && isTouch()));
    if (dialog && !el.open) {
      // showModal donne le focus au premier bouton de la fenêtre. La croix, première dans la page, se retire le temps
      // de l'ouverture : « Aller à » ou « Rechercher » s'ouvrent toujours dans leur champ.
      if (cross && !onCross) cross.disabled = true;
      el.showModal?.();
      if (cross) cross.disabled = false;
    }
    if (!dialog && el.open) el.close();
    // Fenêtre sans rien d'autre à focaliser : la croix, sans défiler.
    if (dialog && (onCross || !el.contains(document.activeElement) || document.activeElement === el)) {
      cross?.focus({ preventScroll: true });
      el.scrollTop = 0;
    }
  }, [dialog]);

  // « Noter MondoWrite » (À propos) : iPhone et iPad seulement, la commande de l'app le dit (src/storeReview.ts).
  const [canRate, setCanRate] = useState(false);
  useEffect(() => {
    if (dialog === "about") void canRateInStore().then(setCanRate);
  }, [dialog]);

  // La carte agrandie a disparu (supprimée, annulée) : la fenêtre se ferme.
  useEffect(() => {
    if (dialog === "card" && !expanded) setDialog(null);
  }, [dialog, expanded, setDialog]);

  const close = () => (dialog === "card" ? closeExpandedCard() : setDialog(null));
  const downOnBackdrop = useRef(false);

  return (
    <dialog
      ref={ref}
className={`app-dialog${dialog && DIALOG_CLASS[dialog] ? ` ${DIALOG_CLASS[dialog]}` : ""}`}
      aria-labelledby="app-dialog-title"
      onClose={() => setDialog(null)}
      // Échap sur la carte agrandie : elle retourne sur le canevas, comme par la croix.
      onCancel={(e) => {
        if (dialog !== "card" || e.target !== e.currentTarget) return;
        e.preventDefault();
        close();
      }}
      // Fenêtre à lire : un clic à côté (sur le fond) la ferme. Seulement si le bouton a aussi été
      // enfoncé sur le fond : une sélection de texte qui finit hors de la fenêtre n'est pas un clic à côté.
      onPointerDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        const fromBackdrop = downOnBackdrop.current;
        downOnBackdrop.current = false;
        if (dialog && READ_ONLY.has(dialog) && fromBackdrop && e.target === e.currentTarget) close();
      }}
    >
      {dialog && <DialogClose buttonRef={closeRef} label={dialog === "card" ? t.card.closeExpanded : undefined} onClose={close} />}
      {dialog === "card" && expanded && <ExpandedCard card={expanded} />}
      {dialog === "shortcuts" && <ShortcutList />}
      {dialog === "trash" && <TrashList />}
      {dialog === "replace" && <ReplacePanel />}
      {dialog === "epub" && <EpubPanel />}
      {dialog === "paperback" && <PaperbackPanel />}
      {dialog === "stats" && <StatsPanel />}
      {dialog === "versions" && <VersionsDialog />}
      {dialog === "changes" && <CoauthorChangesDialog />}
      {dialog === "copies" && <ServiceCopiesDialog />}
      {dialog === "play" && <PlayDialog />}
      {dialog === "webPage" && <WebPagePanel />}
      {dialog === "synopsis" && <SynopsisDialog />}
      {dialog === "backups" && <BackupsDialog />}
      {dialog === "goto" && <GoToPanel />}
      {dialog === "insert" && <InsertIntoSceneDialog />}
      {dialog === "commands" && <CommandPalette />}
      {dialog === "synonyms" && <SynonymsPanel />}
      {dialog === "names" && <NamePicker />}
      {dialog === "revisions" && <RevisionPanel />}
      {dialog === "scriptPdf" && <ScriptPdfPanel />}
      {dialog === "bibleExport" && <BibleExportDialog />}
      {dialog === "profile" && <ProfileDialog onDone={() => setDialog(null)} />}
      {dialog === "document" && <DocumentViewer />}
      {dialog === "photos" && <PhotoSearch />}
      {dialog === "vrac" && <VracDialog />}
      {dialog === "cast" && <CastDialog />}
      {dialog === "about" && (
        <div className="about">
          <div className="about-brand">
            <BrandMark size={72} />
            <h2 id="app-dialog-title">
              <Wordmark /> <span className="about-version">{version}</span>
            </h2>
          </div>
          <p className="about-tagline">{t.app.tagline}</p>
          {/* Nouvelle version : recherche à la demande (app de bureau). */}
          <div className="about-updates">
            <UpdateSettings withAuto={false} />
          </div>
          <p>{t.about.intro}</p>
          <ul>
            {t.about.pillars.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <h3>{t.about.creditsTitle}</h3>
          <p>{t.about.author}</p>
          <p>{t.about.credits}</p>
          <p>{t.about.license}</p>
          {canRate && (
            <>
              <h3>{t.about.review.heading}</h3>
              <p>{t.about.review.intro}</p>
              <p>
                <button type="button" className="ghost-button" onClick={() => void openStoreReviewPage()}>
                  {t.about.review.button}
                </button>
              </p>
            </>
          )}
          <h3>{t.about.bug.heading}</h3>
          <p>{t.about.bug.intro}</p>
          <p>
            <button type="button" className="ghost-button" onClick={openBugReport}>
              {t.about.bug.button}
            </button>
          </p>
          <p>
            {t.about.source}{" "}
            <a className="about-link" href={REPO} onClick={(e) => (e.preventDefault(), void openExternal(REPO))}>
              {REPO}
            </a>
          </p>
        </div>
      )}
    </dialog>
  );
}

function ShortcutList() {
  const t = useT();
  const [query, setQuery] = useState("");
  const apple = isAppleKeyboard();
  const groups = (Object.keys(SHORTCUT_GROUPS) as ShortcutGroup[]).map(group => {
    const rows = SHORTCUT_GROUPS[group].map(([item, keys]) => {
      const displayKeys = keys.map(k => shortcutKeyName(k, apple, t.shortcuts));
      const score = shortcutScore(query, t.shortcuts.items[item], t.shortcuts.groups[group], [...displayKeys, ...keys], t.shortcuts.shift);
      return { item, displayKeys, score };
    }).filter(row => Number.isFinite(row.score)).sort((a, b) => a.score - b.score);
    return { group, rows };
  }).filter(({ rows }) => rows.length);
  return <>
    <h2 id="app-dialog-title">{t.shortcuts.title}</h2>
    {/* Au doigt, pas de focus d’office : le clavier virtuel couvrirait la liste des raccourcis. */}
    <input className="goto-input" type="search" autoFocus={!isTouch()} autoComplete="off" spellCheck={false}
      aria-label={t.shortcuts.filter} placeholder={t.shortcuts.filter} value={query}
      onChange={e => setQuery(e.target.value)} />
    {!groups.length && <p role="status">{t.shortcuts.empty}</p>}
    <div className="shortcut-groups">
      {groups.map(({ group, rows }) => <section key={group}>
        <h3>{t.shortcuts.groups[group]}</h3>
        <dl>{rows.map(({ item, displayKeys }) => <div key={item}>
          <dt>{t.shortcuts.items[item]}</dt>
          <dd>{displayKeys.map((k, i) => <kbd key={i}>{k}</kbd>)}</dd>
        </div>)}</dl>
      </section>)}
    </div>
  </>;
}
