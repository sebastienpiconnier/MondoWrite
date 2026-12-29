// Aide en ligne : le guide de l'utilisateur publié sur GitHub Pages (workflow « Guide »), dans la langue de
// l'interface (français, anglais, espagnol ; l'anglais pour toute autre langue), ouvert dans le navigateur du
// système. F1 mène au chapitre de la vue où l'on est.

import { openExternal } from "./platform";
import { useSettings } from "./settings";
import { useCosmos } from "./store";
import { isPhone, shownView } from "./components/usePhone";

const SITE = "https://sebastienpiconnier.github.io/MondoWrite";

/** Chapitres du guide, avec l'ancre de chaque langue (identifiants des titres h2 ou h3 de docs/guide/guide.<langue>.html). */
export const GUIDE_SECTIONS = {
  start: { fr: "premiers-pas", en: "first-steps", es: "primeros-pasos" },
  paths: { fr: "parcours", en: "paths", es: "recorridos" },
  canvas: { fr: "canevas", en: "canvas", es: "lienzo" },
  bible: { fr: "bible", en: "bible", es: "biblia" },
  plan: { fr: "plan", en: "outline", es: "esquema" },
  manuscript: { fr: "manuscrit", en: "manuscript", es: "manuscrito" },
  screenplay: { fr: "scenario", en: "screenplay", es: "guion" },
  export: { fr: "exporter", en: "export", es: "exportar" },
  settings: { fr: "reglages", en: "settings", es: "ajustes" },
  shortcuts: { fr: "raccourcis", en: "shortcuts", es: "atajos" },
} as const;
export type GuideSection = keyof typeof GUIDE_SECTIONS;

/** Langues dans lesquelles le guide existe (docs/guide/guide.<langue>.html). */
export const GUIDE_LANGS = ["fr", "en", "es"] as const;
type GuideLang = (typeof GUIDE_LANGS)[number];

/** Adresse du guide dans la langue `lang` (l'anglais si le guide n'y existe pas), au chapitre `section` s'il est donné. */
export function guideUrl(lang: string, section?: GuideSection): string {
  const l: GuideLang = (GUIDE_LANGS as readonly string[]).includes(lang) ? (lang as GuideLang) : "en";
  return `${SITE}/${l}/${section ? `#${GUIDE_SECTIONS[section][l]}` : ""}`;
}

/** Chapitre qui parle de ce qu'on a sous les yeux (accueil, vue du projet, fenêtre ouverte). */
export function currentSection(phone = isPhone()): GuideSection {
  const { screen, view: stored, kind, dialog } = useCosmos.getState();
  // La vue affichée, pas celle du store : l'ancienne vue Carnet est le canevas.
  const view = shownView(stored, phone);
  if (screen !== "project") return "start";
  if (dialog === "shortcuts") return "shortcuts";
  if (dialog === "paperback" || dialog === "epub") return "export";
  switch (view) {
    case "bible":
      return "bible";
    case "plan":
      return kind === "scenario" ? "screenplay" : "plan";
    case "manuscrit":
      return kind === "scenario" ? "screenplay" : "manuscript";
    default:
      return "canvas";
  }
}

/**
 * Tutoriels vidéo (#185) : deux playlists YouTube, française et anglaise ; toute autre langue reçoit l'anglaise.
 * Lien externe seulement, jamais de lecteur intégré : ni cookie ni pistage dans l'app, rien ne se charge sans un clic.
 */
export const VIDEO_PLAYLISTS = {
  fr: "https://www.youtube.com/playlist?list=PLDvcnwar0eU0",
  en: "https://www.youtube.com/playlist?list=PLPmm8fFLhj3w",
} as const;

/** Adresse de la playlist des tutoriels pour la langue `lang`. */
export const videosUrl = (lang: string): string => (lang === "fr" ? VIDEO_PLAYLISTS.fr : VIDEO_PLAYLISTS.en);

/** Ouvre la playlist des tutoriels dans le navigateur ou l'app YouTube. */
export const openVideos = () => openExternal(videosUrl(useSettings.getState().lang));

/** Ouvre le guide ; sans chapitre précisé, à celui de la vue en cours. */
export const openGuide = (section: GuideSection | null = currentSection()) =>
  openExternal(guideUrl(useSettings.getState().lang, section ?? undefined));
