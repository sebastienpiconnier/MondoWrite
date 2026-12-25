// Roman interactif, lot 8 : fabrique le livre-jeu du projet ouvert (EPUB ou PDF), par les exports ordinaires.

import { exportDocument } from "../export";
import { projectEpubCover } from "../export/projectCover";
import { fmt, getT } from "../i18n";
import { fileName, type ExportedFile } from "../screenplay/export";
import { storage } from "../storage";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { readFactLabels, storyFacts } from "./facts";
import { gamebookTexts, readGamebookPrefs } from "./address";
import { gamebookBook, gamebookDoc } from "./gamebook";
import type { AdventureSheet, BookDoc } from "../export/paperback";
import { interactiveScenes, interactiveSlugs } from "./scenes";
import { projectSections } from "./projectSections";

/** Le livre-jeu du projet ouvert (document commun aux exports), ou null s'il n'y a pas encore de scène. */
function projectGamebook(title: string, author: string, sheet = false) {
  const t = getT();
  const state = useCosmos.getState();
  const { nodes, plan, manuscript, metaKeep } = state;
  const scenes = interactiveScenes(nodes, plan);
  if (scenes.length === 0) return null;
  return gamebookDoc({
    title,
    author,
    lang: useSettings.getState().lang,
    scenes,
    slugs: interactiveSlugs(nodes, plan),
    manuscript,
    factLabels: readFactLabels(metaKeep),
    texts: gamebookTexts(t.interactive.gamebook, readGamebookPrefs(metaKeep).informal),
    numbers: projectSections(state).numbers,
    sheet,
  }).doc;
}

/** Feuille d'aventure (#123) : les faits et les compteurs du livre, ou rien s'il n'en a pas. */
function adventureSheet(): AdventureSheet | undefined {
  const t = getT();
  const { nodes, plan, manuscript, metaKeep } = useCosmos.getState();
  const lang = useSettings.getState().lang;
  const scenes = interactiveScenes(nodes, plan);
  const facts = storyFacts(manuscript, scenes.map((s) => s.id), new Set(interactiveSlugs(nodes, plan).values()), readFactLabels(metaKeep), lang);
  if (facts.length === 0) return undefined;
  const texts = gamebookTexts(t.interactive.gamebook, readGamebookPrefs(metaKeep).informal);
  return { title: texts.sheetTitle, intro: texts.sheetIntro, facts: facts.map((f) => ({ label: f.label, kind: f.kind })) };
}

/** Le livre broché d'un roman interactif : les pages du livre (`base`, celles du roman), puis le livre-jeu. */
export function gamebookPaperback(base: BookDoc, screen = false): BookDoc {
  const sheet = adventureSheet();
  const doc = projectGamebook(base.title, base.author, !!sheet);
  if (!doc) return { ...base, sections: base.sections.filter((s) => s.kind === "page") };
  // Pour l'écran, la couverture du projet en première page (#123).
  const cover = screen ? useCosmos.getState().pitch.visuel : undefined;
  return { ...gamebookBook(base, doc), ...(sheet ? { sheet } : {}), ...(cover ? { cover } : {}) };
}

/** Le livre-jeu, ou null s'il n'y a pas encore de scène. */
export async function gamebookFile(format: "epub" | "pdf", title: string, author: string): Promise<ExportedFile | null> {
  const doc = projectGamebook(title, author);
  if (!doc) return null;
  const t = getT();
  const full = await (await import("../export/images")).withImages(doc, (n) => storage.mediaUrl(n));
  const cover = format === "epub" ? await projectEpubCover(title, author) : null;
  return exportDocument({ ...full, ...(cover ? { cover } : {}) }, format, { name: fmt(t.interactive.gamebook.name, { title }), paper: useCosmos.getState().paper, contents: t.exports.contents });
}

/**
 * Le livre-jeu en PDF pour l'écran (#123) : la mise en page du livre broché (format et réglages du projet), avec la
 * couverture en première page, sans page blanche ni marge de reliure, et des renvois cliquables, en gras et soulignés.
 */
export async function gamebookScreenFile(): Promise<ExportedFile | null> {
  const t = getT();
  const state = useCosmos.getState();
  const { lang, author } = useSettings.getState();
  const { bookOf } = await import("../export/projectDocs");
  const { bookImageNames } = await import("../export/paperback");
  const base = bookOf(state, { t, lang, author }, new Date().getFullYear());
  const doc = gamebookPaperback(base, true);
  if (!doc.sections.some((s) => s.kind === "chapter" && s.section !== undefined)) return null;
  const names = bookImageNames(doc);
  const { loadImages, PRINT_SIDE } = await import("../export/images");
  const images = names.length > 0 ? await loadImages(names, (n) => storage.mediaUrl(n), PRINT_SIDE) : {};
  const prepared = await (await import("../export/paperbackPdf")).preparePaperback({ ...doc, images }, { ...state.print, screen: true }, t.paperback.book);
  const title = state.title.trim() || t.home.untitled;
  return { name: `${fileName(fmt(t.interactive.gamebook.name, { title }), "mondowrite")}.pdf`, extension: "pdf", mime: "application/pdf", data: await prepared.save() };
}
