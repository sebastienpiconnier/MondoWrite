// Les exports du scénario. Le PDF, le FDX et le Word sont chargés à la demande (import dynamique) :
// leurs bibliothèques et les polices ne pèsent pas sur le démarrage de l'app.

import type { LockedPage } from "../revisions";
import type { Screenplay } from "../model";
import { LAYOUTS, type Paper } from "../layout";
import { serialize } from "../serialize";
import type { TypesetStrings } from "./typeset";
import type { Revisions } from "../revisions";

export type ExportFormat = "pdf" | "fountain" | "fdx" | "docx" | "docxReview";
export const EXPORT_FORMATS: ExportFormat[] = ["pdf", "fountain", "fdx", "docx", "docxReview"];
/** Extension du fichier : les deux présentations Word (#249) donnent un .docx. */
export const extensionOf = (format: ExportFormat) => (format === "docxReview" ? "docx" : format);

export interface ExportedFile {
  /** Nom proposé, extension comprise. */
  name: string;
  extension: string;
  mime: string;
  data: Uint8Array;
}

export interface ExportOptions {
  /** Titre du projet : sert de nom de fichier. */
  title: string;
  paper: Paper;
  locale: string;
  strings: TypesetStrings;
  /** Numéroter les scènes dans le PDF et le FDX. */
  numberScenes?: boolean;
  /** Souligner les en-têtes de scène dans le PDF et le FDX. */
  underlineHeadings?: boolean;
  /** scenario.fountain tel qu'il est sur disque, quand le scénario n'a pas changé depuis. */
  source?: string;
  /** PDF seulement : choix de la fenêtre « Exporter le scénario en PDF » (en-tête déjà rempli). */
  /** PDF seulement : épisodes d'une série, imprimés l'un après l'autre avec chacun sa page de titre (`seriesBooks`). */
  books?: Screenplay[] | null;
  /** Révisions (#18) : passes écrites dans le FDX ; pour le PDF, `label` donne l'en-tête d'une passe et `only` les pages d'une passe. */
  revisions?: Revisions;
  revisionPdf?: { label: (pass: number) => string; only?: number | null; paper?: (pass: number) => readonly [number, number, number] | null };
  locked?: LockedPage[] | null;
  /** Word (#249) : auteur des commentaires et texte des commentaires ancrés (ouverts) de l'app. */
  commentAuthor?: string;
  comment?: (id: string) => { text: string; date?: string } | null;
  print?: { titlePage: boolean; synopsis: boolean; sections: boolean; notes: boolean; character: string; header: string; watermark: string };
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MIME: Record<ExportFormat, string> = {
  docx: DOCX,
  docxReview: DOCX,
  pdf: "application/pdf",
  fountain: "text/plain",
  fdx: "application/xml",
};

/** Nom de fichier valable sur tous les systèmes (ni chemin, ni caractère interdit sous Windows) ; une virgule devient un tiret. */
export function fileName(title: string, fallback: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s*[,，、]\s*/g, " - ")
    .replace(/\s+/g, " ")
    .replace(/(\s-){2,}/g, " -")
    .replace(/^[-. ]+|[-. ]+$/g, "");
  return safe || fallback;
}

/**
 * Fountain exporté : sans les notes propres à MondoWrite (lien vers la carte `[[cosmos:<id>]]`, saisons, épisodes,
 * cases, actes, commentaires, scènes omises, révisions, marque `[[ia]]`), qui ne servent qu'à l'app et
 * encombreraient le fichier dans un autre logiciel. Les notes de l'auteur restent. Une section qui n'aurait plus
 * de titre garde son marqueur suivi d'une espace.
 */
export function fountainForExport(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const clean = line.replace(/[ \t]*\[\[(?:cosmos:[^\]]*|ia)\]\]/g, "");
      return clean === line ? line : /^#+$/.test(clean.trim()) ? `${clean.trim()} ` : clean;
    })
    .join("\n");
}

export async function exportScreenplay(
  screenplay: Screenplay,
  format: ExportFormat,
  options: ExportOptions,
): Promise<ExportedFile> {
  const encode = (text: string) => new TextEncoder().encode(text);
  let data: Uint8Array;
  if (format === "fountain") {
    // Le fichier tel quel, moins les notes propres à MondoWrite.
    data = encode(fountainForExport(options.source ?? serialize(screenplay)));
  } else if (format === "fdx") {
    const { buildFdx } = await import("./fdx");
    data = encode(buildFdx(screenplay, options.locale, options.numberScenes, options.underlineHeadings, options.revisions));
  } else if (format === "docx" || format === "docxReview") {
    // Courier Prime embarquée (licence SIL OFL), comme dans le PDF.
    const [{ buildDocx }, regular, bold] = await Promise.all([
      import("./docx"),
      import("../../assets/fonts/CourierPrime-Regular.ttf?inline"),
      import("../../assets/fonts/CourierPrime-Bold.ttf?inline"),
    ]);
    const bytes = (uri: string) => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    data = buildDocx(screenplay, {
      layout: LAYOUTS[options.paper],
      locale: options.locale,
      numberScenes: options.numberScenes,
      underlineHeadings: options.underlineHeadings,
      review: format === "docxReview",
      fonts: { regular: bytes(regular.default), bold: bytes(bold.default) },
      commentAuthor: options.commentAuthor,
      comment: options.comment,
    });
  } else {
    const { buildPdf } = await import("./pdf");
    data = await buildPdf(screenplay, {
      layout: LAYOUTS[options.paper],
      locale: options.locale,
      strings: options.strings,
      numberScenes: options.numberScenes,
      underlineHeadings: options.underlineHeadings,
      ...(options.print ?? {}),
      ...(options.books ? { books: options.books } : {}),
      ...(options.revisionPdf ? { revision: options.revisionPdf } : {}),
      ...(options.locked ? { locked: options.locked } : {}),
    });
  }
  const extension = extensionOf(format);
  return { name: `${fileName(options.title, "scenario")}.${extension}`, extension, mime: MIME[format], data };
}
