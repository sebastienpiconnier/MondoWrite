// Styles du livre dans l'EPUB (#259) : ouverture de chapitre, séparateur de scènes, lettrine, alinéas. La liseuse garde
// la main sur la police, la taille, l'interligne et la couleur du texte : rien n'est imposé au corps du texte, et les
// filets et losanges suivent sa couleur (mode sombre). Module pur.

import { runsText, type Block, type Chapter } from "./doc";
import { numberText, BOOK_STYLE_SPECS, type BookStyle, type DisplayFont } from "./bookStyles";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Police des titres intégrée au fichier, pour les styles qui en ont une. */
export const EPUB_FONTS: Record<DisplayFont, { family: string; file: string; fallback: string }> = {
  plexSansBold: { family: "MW Plex Sans", file: "fonts/titres-plex-sans.ttf", fallback: "sans-serif" },
  cinzel: { family: "MW Cinzel", file: "fonts/titres-cinzel.ttf", fallback: "serif" },
};

/** Losange entre deux filets, à la couleur du texte ; décoratif, donc caché aux lecteurs d'écran. */
const DIAMOND =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 14" width="90" height="14" aria-hidden="true"><path fill="currentColor" d="M45 1L51 7L45 13L39 7Z"/><path fill="none" stroke="currentColor" d="M0 7H32M58 7H90"/></svg>';

/** En-tête d'un chapitre : un seul `h1`, le numéro puis le titre, lus à la suite par un lecteur d'écran. */
export function epubHead(style: BookStyle, chapter: Chapter): string {
  const spec = BOOK_STYLE_SPECS[style];
  const { head } = chapter;
  const over = head ? numberText(spec.number, head.label, head.number) : "";
  const title = head ? head.title : chapter.title;
  const parts = [over ? `<span class="number">${esc(over)}</span>` : "", title ? `<span class="title">${esc(title)}</span>` : ""].filter(Boolean);
  return `<h1${over && !title ? ' class="alone"' : ""}>${parts.join(" ")}</h1>${spec.ornament ? `\n<div class="ornament">${DIAMOND}</div>` : ""}`;
}

/**
 * Séparateur de scènes, annoncé comme tel (`separator`). Le signe est dans la page, pas dans la feuille de style : des
 * liseuses ne savent pas ajouter un contenu par la feuille de style. Le filet est un `hr`.
 */
export function epubBreak(style: BookStyle): string {
  const { scene } = BOOK_STYLE_SPECS[style];
  if (scene === "rule") return '<hr class="scene"/>';
  // Ligne blanche : une liseuse peut couper la page à cet endroit, un petit signe reste donc visible.
  const sign = scene === "diamond" ? DIAMOND : `<span aria-hidden="true">${scene === "blank" ? "*" : "* * *"}</span>`;
  return `<div class="scene" role="separator">${sign}</div>`;
}

/** Le premier paragraphe d'un chapitre reçoit une lettrine : comme dans le livre broché, une lettre et assez de texte. */
export const takesDropCap = (block: Block) => block.kind === "paragraph" && !block.list && !block.quote && !block.center && /^\p{L}/u.test(runsText(block.runs)) && runsText(block.runs).length > 40;

/** Un chapitre porte-t-il un dessin (`svg`) ? Le fichier EPUB doit le déclarer. */
export const hasSvg = (xhtml: string) => xhtml.includes("<svg");

export function epubCss(style: BookStyle): string {
  const spec = BOOK_STYLE_SPECS[style];
  const font = spec.display ? EPUB_FONTS[spec.display] : null;
  const titles = font ? `font-family: "${font.family}", ${font.fallback}; ` : "";
  const weight = spec.display === "plexSansBold" ? "600" : "normal";
  const number: Record<BookStyle, string> = {
    classic: "font-size: 0.55em; letter-spacing: 0.2em; text-transform: uppercase; margin-bottom: 0.6em;",
    literary: "font-size: 0.8em; margin-bottom: 0.3em;",
    contemporary: "font-size: 2.2em; line-height: 1.1; margin-bottom: 0.1em;",
    imaginary: "font-size: 0.55em; letter-spacing: 0.18em; text-transform: uppercase; margin-bottom: 0.5em;",
  };
  return (
    (font ? `@font-face { font-family: "${font.family}"; font-weight: ${weight}; font-style: normal; src: url("${font.file}"); }\n` : "") +
    "body { margin: 5%; }\n" +
    `h1 { ${titles}font-weight: ${weight}; font-size: 1.6em; line-height: 1.25; text-align: center; margin: 2.5em 0 1.6em; -webkit-hyphens: none; hyphens: none; }\n` +
    `h1 span { display: block; }\nh1 .number { ${number[style]} }\nh1.alone .number { font-size: ${style === "contemporary" ? "2.2em" : "1em"}; margin-bottom: 0; }\n` +
    (spec.ornament ? "h1 { margin-bottom: 0.5em; }\n.ornament { text-align: center; margin: 0 0 1.8em; }\n" : "") +
    "h2 { font-size: 1em; font-style: italic; font-weight: normal; text-align: center; margin: 1.5em 0 0.75em; }\n" +
    "p { margin: 0; text-indent: 1.5em; }\np.first, blockquote p { text-indent: 0; }\nblockquote { margin: 1em 1.5em; }\n" +
    ".scene { text-align: center; margin: 1.2em 0; }\n" +
    (spec.scene === "rule" ? "hr.scene { width: 3.2em; height: 0; margin: 1.5em auto; border: 0; border-top: 1px solid; }\n" : "") +
    ".ornament svg, .scene svg { width: 5em; height: 0.8em; }\n" +
    ".cover { text-align: center; margin-top: 30%; }\n.cover p { text-indent: 0; margin-top: 1em; }\n" +
    "body.cover-page { margin: 0; padding: 0; text-align: center; }\n.cover-page img { max-width: 100%; max-height: 100vh; }\n" +
    "figure { margin: 1em 0; text-align: center; }\nfigure img { max-width: 100%; }\n" +
    ".notes { margin-top: 2em; border-top: 1px solid; font-size: 0.9em; }\n.notes p { text-indent: 0; margin-top: 0.5em; }\n"
  );
}

/**
 * Lettrine sur deux lignes, dans une feuille à part : une vieille liseuse qui ne comprend pas une règle peut écarter
 * toute sa feuille, le reste du style ne doit pas partir avec. `initial-letter` cale la lettre sur les lignes, quel que
 * soit l'interligne choisi par le lecteur ; ailleurs, une lettre flottante plus basse que deux lignes serrées.
 */
export function epubDropCss(style: BookStyle): string {
  const spec = BOOK_STYLE_SPECS[style];
  const font = spec.display === "cinzel" ? `font-family: "${EPUB_FONTS.cinzel.family}", serif; ` : "";
  return (
    `p.drop:first-letter { ${font}float: left; font-size: 2.6em; line-height: 0.8; padding: 0 0.08em 0 0; }\n` +
    "@supports (initial-letter: 2) or (-webkit-initial-letter: 2) {\n" +
    "p.drop:first-letter { float: none; font-size: inherit; line-height: inherit; padding: 0; margin: 0 0.15em 0 0; -webkit-initial-letter: 2; initial-letter: 2; }\n}\n"
  );
}
