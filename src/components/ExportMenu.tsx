// Bouton « Exporter » : le scénario (PDF au format standard, Fountain, Final Draft) ou le manuscrit
// d'un roman (PDF, Word, EPUB, Markdown), la bible du projet dans les deux cas, et le canevas (PNG, PDF
// standard ou grand format, Word, Markdown).
// Menu de vrais boutons : souris, doigt et clavier (Échap referme, le focus revient sur le bouton).

import { useInteractive } from "../interactive/useInteractive";
import { interactiveScenes, interactiveSlugs } from "../interactive/scenes";
import { readFactLabels } from "../interactive/facts";
import { projectToInk } from "../interactive/ink";
import { useEffect, useId, useRef, useState } from "react";
import { useCommand } from "../commands";
import { authorName, contactLines } from "../profile";
import { fmt, useT } from "../i18n";
import { useVocab } from "../vocab";
import { useCosmos } from "../store";
import { exportBooksOf, exportScriptOf } from "./useExportScript";
import { useSettings } from "../settings";
import { SCREENPLAY_FILE, storage } from "../storage";
import { EXPORT_FORMATS, exportScreenplay, type ExportFormat, type ExportedFile } from "../screenplay/export";
import { MANUSCRIPT_FORMATS, exportDocument, type DocFormat } from "../export";
import { canvasOf, manuscriptOf, withShunn } from "../export/projectDocs";
import { BOOK_STYLES, type BookStyle } from "../export/bookStyles";
import { projectEpubCover } from "../export/projectCover";
import { canvasBounds } from "../export/canvas";
import { boxes, frameBox } from "../projectState";
import { fileName } from "../screenplay/export";
import { usePhone } from "./usePhone";
import { bibleOrder } from "../bibleParts";
import { bibleOf } from "../export/projectDocs";
import { ExportChecks } from "./ExportChecks";
import { noteProjectCopy } from "../webCopyReminder";

/** Formats du canevas : image, PDF standard ou grand format, texte des cartes. */
const CANVAS_FORMATS = ["png", "pdf", "pdfLarge", "docx", "md"] as const;
type CanvasFormat = (typeof CANVAS_FORMATS)[number];

/** Le calque des cartes de React Flow, une fois le canevas à l'écran (on y passe au besoin). */
async function canvasViewport(): Promise<HTMLElement | null> {
  const s = useCosmos.getState();
  if (s.view !== "toile") s.setView("toile");
  // L'export montre tout le canevas : ni filtre, ni carte mise en avant (états d'affichage seulement).
  s.clearFilter();
  s.setSpotlight(null);
  await new Promise((r) => setTimeout(r, 60));
  for (let i = 0; i < 40; i++) {
    const el = document.querySelector<HTMLElement>(".toile .react-flow__viewport");
    // Les cartes sont mesurées : React Flow les montre (visibility) dès qu'il connaît leur taille.
    if (el && el.querySelector(".react-flow__node") && !el.querySelector(".react-flow__node[style*='visibility: hidden']")) return el;
    await new Promise((r) => setTimeout(r, 50));
  }
  return document.querySelector<HTMLElement>(".toile .react-flow__viewport");
}

/** Échec déjà annoncé par son propre message (histoire qui ne se compile pas). */
class CompileReported extends Error {}

export function ExportMenu() {
  const { t: all, kind } = useVocab();
  const t = all.screenplay.export;
  const x = useT().exports;
  const [open, setOpen] = useState(false);
  // Barre des menus du Mac (Fichier > Exporter…).
  useCommand("export", () => setOpen(true));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  // Avancement de l'export du canevas (0 à 100), montré dans le menu le temps du dessin.
  const [progress, setProgress] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  // Téléphone (novembre 2026) : les exports directs seulement. Les fenêtres de réglages (PDF du scénario,
  // livre broché, Bible) ne tiennent pas sur l'écran, et l'image du canevas est trop lourde à fabriquer.
  const phone = usePhone();
  const bookStyle = useCosmos((s) => s.bookStyle);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  /** Fabrique le fichier, puis le fait enregistrer par le système. `empty` : message si rien à exporter. */
  const run = async (label: string, build: () => Promise<ExportedFile | null>, empty = x.emptyManuscript, key?: string) => {
    if (busy) return;
    setBusy(true);
    setMessage(t.working);
    try {
      const file = await build();
      if (!file) {
        setMessage(empty);
        return;
      }
      const saved = await storage.saveAs(file, label);
      // Version web sans dossier (#223) : une copie du projet est enregistrée, l'accueil ne la rappelle plus.
      if (saved && key === "project-zip") noteProjectCopy();
      setMessage(saved ? t.done : "");
      if (saved) setOpen(false);
    } catch (err) {
      if (err instanceof CompileReported) return;
      console.error(err);
      setMessage(t.failed);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const info = () => {
    const { title } = useCosmos.getState();
    const { lang, author } = useSettings.getState();
    return { title: title.trim() || all.home.untitled, author: author.trim(), lang };
  };
  // Mêmes documents que les copies Markdown du dossier projet (export/projectDocs.ts).
  const ctx = () => ({ t: all, lang: useSettings.getState().lang, author: useSettings.getState().author });

  const screenplayFile = (format: ExportFormat) => async () => {
    const state = useCosmos.getState();
    const { screenplay: full, savedScreenplay, lastFiles, title, paper, sceneNumbers, underlineHeadings } = state;
    // Série : l'épisode ouvert, ou la partie choisie dans la fenêtre PDF (useExportScript).
    const screenplay = exportScriptOf(state);
    if (!screenplay) return null;
    return exportScreenplay(screenplay, format, {
      title,
      paper,
      locale: useSettings.getState().lang,
      strings: { more: all.screenplay.more, contd: all.screenplay.contd },
      numberScenes: sceneNumbers,
      underlineHeadings,
      // Scénario inchangé depuis le disque : on exporte le fichier lui-même, à l'octet près.
      source: full === savedScreenplay && screenplay === full ? lastFiles[SCREENPLAY_FILE] : undefined,
      // Toute la série ou une saison en PDF : une page de titre par épisode.
      books: format === "pdf" ? exportBooksOf(state, all) : null,
      // Final Draft garde les passes de révision (#18).
      revisions: state.revisions,
      // Word (#249) : les commentaires encore ouverts deviennent des commentaires Word, signés du nom du profil.
      commentAuthor: useSettings.getState().author,
      comment: (id) => {
        for (const list of Object.values(state.comments)) {
          const c = list.find((x) => x.id === id);
          if (c) return c.resolved ? null : { text: c.text, date: c.date };
        }
        return null;
      },
    });
  };

  const manuscriptFile = (format: DocFormat) => async () => {
    // Le manuscrit porte les coordonnées du profil sur sa page de garde (pas la bible ni l'EPUB).
    const contact = format === "epub" ? [] : contactLines(useSettings.getState().profile);
    const base = manuscriptOf(useCosmos.getState(), ctx(), contact);
    if (base.chapters.length === 0) return null;
    // Format Shunn pour le PDF : « Nom / TITRE / page » en tête, nombre de mots arrondi, « par Untel ».
    const { lang, profile } = useSettings.getState();
    const shunned = format === "pdf" ? withShunn(base, useCosmos.getState().manuscript, all, lang, authorName(profile)) : base;
    // Images dans le texte des scènes (#87) : lues dans medias/ ; le Markdown les cite seulement.
    const doc = format === "md" ? shunned : await (await import("../export/images")).withImages(shunned, (n) => storage.mediaUrl(n));
    // Couverture de l'EPUB (#257) : le premier plat du livre broché, avec ses réglages.
    const cover = format === "epub" ? await projectEpubCover(doc.title, doc.author) : null;
    // Style du livre (#259), partagé avec le livre broché ; le texte suivi d'un roman interactif ne sert qu'à relire.
    const { bookStyle, print } = useCosmos.getState();
    const look = format === "epub" && !interactive ? { style: bookStyle, dropCap: print.dropCap } : undefined;
    return exportDocument({ ...doc, ...(cover ? { cover } : {}) }, format, { name: doc.title, paper: useCosmos.getState().paper, contents: x.contents, ...(look ? { look } : {}) });
  };

  const canvasFile = (format: CanvasFormat) => async (): Promise<ExportedFile | null> => {
    const { nodes, title } = useCosmos.getState();
    if (nodes.length === 0) return null;
    const base = info();
    const name = fmt(x.canvasName, { title: base.title });
    const file = (extension: string, mime: string, data: Uint8Array): ExportedFile => ({ name: `${fileName(name, "mondowrite")}.${extension}`, extension, mime, data });
    if (format === "docx" || format === "md") {
      const doc = canvasOf(useCosmos.getState(), ctx());
      const full = format === "md" ? doc : await (await import("../export/images")).withImages(doc, (n) => storage.mediaUrl(n));
      return exportDocument(full, format, { name, paper: useCosmos.getState().paper, contents: x.contents });
    }
    // Image : on dessine le canevas tel qu'il est affiché, sans sélection ni poignées.
    useCosmos.getState().clearSelection();
    const viewport = await canvasViewport();
    const measured = useCosmos.getState();
    const cardBoxes = boxes(measured.nodes);
    const frameBoxes = measured.frames.map(frameBox);
    const bounds = canvasBounds([...cardBoxes, ...frameBoxes]);
    if (!viewport || !bounds) return null;
    // Place de chaque carte et cadre : le dessin par morceaux n'y met que ceux qui touchent chaque morceau.
    const byId = new Map([...measured.nodes.map((n, i) => [n.id, cardBoxes[i]] as const), ...measured.frames.map((f, i) => [f.id, frameBoxes[i]] as const)]);
    const image = await import("../export/canvasImage");
    // Un gros canevas prend quelques secondes : l'avancement, de dix en dix.
    let shown = -1;
    const canvas = await image.renderCanvas(viewport, bounds, format === "pdfLarge" ? "large" : "standard", byId, (part) => {
      const n = Math.floor(part * 10) * 10;
      if (n === shown || n >= 100) return;
      shown = n;
      setProgress(n);
      setMessage(fmt(x.canvasProgress, { n }));
    });
    try {
      if (format === "png") return file("png", "image/png", await image.canvasPng(canvas));
      return file("pdf", "application/pdf", await image.canvasPdf(canvas, format === "pdfLarge" ? "large" : "standard", title.trim() || base.title));
    } finally {
      // Mémoire du canvas rendue avant l'enregistrement (iOS la compte pour tous les canvas de la page).
      image.releaseCanvas(canvas);
    }
  };
  const canvasLabels: Record<CanvasFormat, string> = { png: x.canvasPng, pdf: x.canvasPdf, pdfLarge: x.canvasPdfLarge, docx: x.canvasDocx, md: x.canvasMd };

  // Téléphone : la Bible entière, comme la bible de travail (toutes les rubriques, masquées comprises), sans fenêtre.
  const bibleFile = (format: DocFormat) => async (): Promise<ExportedFile | null> => {
    const { lang, author, bibleSections } = useSettings.getState();
    const doc = bibleOf(useCosmos.getState(), { t: all, lang, author }, bibleOrder({ ...bibleSections, hidden: [] }));
    if (doc.chapters.length === 0) return null;
    const full = format === "md" ? doc : await (await import("../export/images")).withImages(doc, (n) => storage.mediaUrl(n));
    return exportDocument(full, format, { name: fmt(x.bibleName, { title: info().title }), paper: useCosmos.getState().paper, contents: x.contents });
  };

  // Roman interactif (lot 3) : l'histoire en Ink, lisible par Inky et les autres outils d'Ink.
  const interactive = useInteractive();
  const inkFile = async (): Promise<ExportedFile | null> => {
    const { nodes, plan, manuscript, metaKeep } = useCosmos.getState();
    const scenes = interactiveScenes(nodes, plan);
    if (scenes.length === 0) return null;
    const ink = projectToInk(scenes, interactiveSlugs(nodes, plan), manuscript, readFactLabels(metaKeep), all.interactive.map.defaultLabel).ink;
    return { name: `${fileName(info().title, "mondowrite")}.ink`, extension: "ink", mime: "text/plain", data: new TextEncoder().encode(ink) };
  };
  const inkItem = { key: "ms-ink", label: all.interactive.play.exportInk, build: inkFile };
  // Lot 7 : une page web autonome où l'histoire se lit et se joue.
  const webFile = async (): Promise<ExportedFile | null> => {
    const { storyWebFile, StoryCompileError } = await import("../interactive/webExport");
    try {
      return await storyWebFile(info().title, info().author);
    } catch (err) {
      if (err instanceof StoryCompileError) {
        setMessage(all.interactive.web.compileFailed);
        throw new CompileReported();
      }
      throw err;
    }
  };
  // #122 : sur ordinateur et tablette, la fenêtre du thème ; sur téléphone, la page aux réglages gardés.
  const webItem = phone
    ? { key: "ms-web", label: all.interactive.web.menu, build: webFile }
    : { key: "ms-web", label: all.interactive.web.menuDialog, open: () => useCosmos.getState().setDialog("webPage") };
  // Lot 8 : le livre-jeu, sections mélangées et numérotées.
  // Le livre-jeu imprimé passe par le livre broché (même typographie, formats KDP) : ici, l'EPUB seulement.
  const gamebookItems = [
    ...(["epub"] as const).map((f) => ({
      key: `ms-gamebook-${f}`,
      label: all.interactive.gamebook[f],
      build: async () => (await import("../interactive/gamebookExport")).gamebookFile(f, info().title, info().author),
    })),
    // #123 : le livre-jeu en PDF pour l'écran (renvois cliquables), à part du livre broché pour KDP.
    { key: "ms-gamebook-pdf", label: all.interactive.gamebook.pdf, build: async () => (await import("../interactive/gamebookExport")).gamebookScreenFile() },
  ];

  type Group = { title: string; empty?: string; style?: boolean; checks?: boolean; items: { key: string; label: string; extension?: string; build?: () => Promise<ExportedFile | null>; open?: () => void }[] };
  // Roman interactif : l'histoire d'abord (page web, livre-jeu, livre broché, Ink), puis le texte à la suite, qui
  // ne sert qu'à relire (il n'a pas les choix).
  const linearItems = MANUSCRIPT_FORMATS.map((f) => ({ key: `ms-${f}`, extension: f, label: x[f], build: manuscriptFile(f) }));
  const paperbackItem = { key: "ms-paperback", label: all.paperback.menu, open: () => useCosmos.getState().setDialog("paperback") };
  const storyGroups = (withPaperback: boolean): Group[] => [
    { title: all.interactive.exports.story, items: [webItem, ...gamebookItems, ...(withPaperback ? [paperbackItem] : []), inkItem], checks: true },
    { title: all.interactive.exports.linear, items: linearItems },
  ];
  const phoneGroups: Group[] = [
    ...(kind === "scenario"
      ? [{ title: x.screenplay, items: EXPORT_FORMATS.map((f) => ({ key: `sp-${f}`, label: t[f], build: screenplayFile(f) })) }]
      : interactive
        ? storyGroups(false)
        : [{ title: x.manuscript, items: linearItems, style: true, checks: true }]),
    { title: x.bible, empty: x.emptyBible, items: (["docx", "md", "html"] as const).map((f) => ({ key: `bible-${f}`, extension: f, label: x[f], build: bibleFile(f) })) },
    { title: x.project, items: [{ key: "project-zip", extension: "zip", label: x.projectZip, build: () => useCosmos.getState().projectZip() }] },
  ];

  const groups: Group[] = phone ? phoneGroups : [
    ...(kind === "scenario"
      ? [{
          title: x.screenplay,
          // Le PDF a sa fenêtre (contenu, en-tête, filigrane…), qui enregistre elle-même le fichier.
          items: EXPORT_FORMATS.map((f) =>
            f === "pdf" ? { key: "sp-pdf", label: t.pdfMenu, open: () => useCosmos.getState().setDialog("scriptPdf") } : { key: `sp-${f}`, label: t[f], build: screenplayFile(f) },
          ),
        }]
      : interactive
        ? storyGroups(true)
        : [
            {
              title: x.manuscript,
              // Livre broché : une fenêtre de réglages, qui enregistre elle-même ses deux PDF.
              items: [...linearItems, paperbackItem],
              style: true,
              checks: true,
            },
          ]),
    // La Bible a sa fenêtre (pour qui, parties, rendu, aperçu, PDF, Word ou Markdown).
    { title: x.bible, items: [{ key: "bible", label: all.bibleExport.menu, open: () => useCosmos.getState().setDialog("bibleExport") }] },
    {
      title: x.project,
      items: [
        { key: "project-zip", extension: "zip", label: x.projectZip, build: () => useCosmos.getState().projectZip() },
        // Copie pour un relecteur (#130) : elle s'ouvre en mode Relecteur, sans en sortir.
        { key: "project-review", extension: "zip", label: all.reviewer.exportItem, build: () => useCosmos.getState().projectZip({ review: true }) },
      ],
    },
    { title: x.canvas, empty: x.emptyCanvas, items: CANVAS_FORMATS.map((f) => ({ key: `canvas-${f}`, extension: f === "pdfLarge" ? "pdf" : f, label: canvasLabels[f], build: canvasFile(f) })) },
  ] as Group[];
  const failed = message === t.failed || message === all.interactive.web.compileFailed || message === x.emptyManuscript || message === x.emptyCanvas || message === x.emptyBible;

  return (
    <div className="settings export-menu" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="ghost-button tb-iconable"
        aria-label={t.button}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          setMessage("");
          setOpen(!open);
        }}
      >
        <svg className="tb-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 15V4M8 8l4-4 4 4" />
          <path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" />
        </svg>
        <span className="tb-label">{t.button}</span>
      </button>
      {open && (
        <div className="settings-panel export-panel" id={panelId} role="group" aria-label={t.menuAria}>
          {busy && progress !== null && (
            // Visible seulement : le message est déjà annoncé par la zone d'état ci-dessous.
            <div className="export-progress" aria-hidden="true">
              <span>{fmt(x.canvasProgress, { n: progress })}</span>
              <span className="export-progress-bar">
                <span style={{ width: `${progress}%` }} />
              </span>
            </div>
          )}
          {groups.map((group) => (
            <div key={group.title} className="export-group" role="group" aria-label={group.title}>
              <span className="eyebrow">{group.title}</span>
              {group.items.map((item) => (
                <button key={item.key} type="button" className="ghost-button" disabled={busy} onClick={() => {
                    if (item.open) {
                      setOpen(false);
                      item.open();
                    } else if (item.build) void run(`${group.title}, ${item.label}`, item.build, group.empty, item.key);
                  }}>
                  <span>{item.label}</span>
                  {item.extension && <small>{item.extension.toUpperCase()}</small>}
                </button>
              ))}
              {group.style && (
                <label className="export-style">
                  <span>{x.bookStyle}</span>
                  <select value={bookStyle} disabled={busy} onChange={(e) => useCosmos.getState().setBookStyle(e.target.value as BookStyle)}>
                    {BOOK_STYLES.map((id) => (
                      <option key={id} value={id}>
                        {all.paperback.styles[id]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {/* Bilan (#260) : ce menu fabrique l'EPUB directement, le livre broché a le sien dans sa fenêtre. */}
              {group.checks && <ExportChecks alt onGo={() => setOpen(false)} />}
            </div>
          ))}
        </div>
      )}
      {/* Annoncé aux lecteurs d'écran ; visible seulement en cas d'échec. */}
      <span className={failed ? "export-error" : "sr-only"} role="status">
        {message}
      </span>
    </div>
  );
}
