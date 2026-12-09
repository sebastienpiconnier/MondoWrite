// Style des images générées (#207 à #210), choisi une fois pour le projet : gardé sous `imageStyle` dans
// cosmos.json, à part de `pitch` (une version d'avant le garde comme clé inconnue). Module léger, lu par le store
// et par la relecture des demandes de l'assistant (MCP). Les clés et valeurs sont écrites dans le fichier : ne
// jamais les renommer ni les traduire. Fonctions pures.

/** Styles préréglés (consignes dans ai/imageGen.ts, `STYLE_LINES`). */
export const IMAGE_STYLES = ["photo", "painting", "illustration", "graphic", "watercolor", "engraving", "vintage", "noir"] as const;
export type ImageStyle = (typeof IMAGE_STYLES)[number];

// ---------- Genres (pastille Genre de la couverture) ----------

/** Familles de genres reconnues dans la pastille Genre (puis Ton) de la couverture, dans l'ordre où on les cherche. */
export const COVER_GENRES = ["thriller", "horror", "romcom", "romance", "fantasy", "scifi", "historical", "youth", "literary"] as const;
export type CoverGenre = (typeof COVER_GENRES)[number];

/** Mots qui désignent chaque famille (français, anglais, espagnol), repliés : sans accents, en minuscules. */
const GENRE_WORDS: Record<CoverGenre, string[]> = {
  thriller: ["thriller", "polar", "policier", "crime", "criminal", "suspense", "enquete", "detective", "espionnage", "spy", "roman noir", "mystery", "mystere", "misterio", "novela negra"],
  horror: ["horreur", "horror", "epouvante", "gothique", "gothic", "terror", "terreur"],
  romcom: ["comedie romantique", "romantic comedy", "romcom", "rom com", "feel good", "feelgood", "chick lit", "comedia romantica"],
  romance: ["romance", "romantique", "romantic", "sentimental", "love story", "romantica"],
  fantasy: ["fantasy", "fantastique", "fantastico", "merveilleux", "magie", "magic", "magia", "conte", "fairy tale", "dragon", "fantasia"],
  scifi: ["science fiction", "sci fi", "sf", "anticipation", "dystopie", "dystopia", "distopia", "cyberpunk", "space opera", "post apocalyptique", "post apocalyptic", "ciencia ficcion"],
  historical: ["historique", "historical", "historico", "historia", "saga familiale", "epoque"],
  youth: ["jeunesse", "young adult", "ya", "ado", "adolescent", "enfant", "children", "middle grade", "teen", "juvenil", "infantil"],
  literary: ["litterature", "litteraire", "literary", "literaria", "drame", "drama", "contemporain", "contemporary", "general fiction", "autofiction"],
};

/** Styles conseillés pour chaque famille, du plus courant au moins courant ; le premier est celui d'« auto ». */
export const GENRE_STYLES: Record<CoverGenre, ImageStyle[]> = {
  thriller: ["photo", "noir", "graphic"],
  horror: ["photo", "noir", "engraving"],
  romcom: ["illustration", "watercolor"],
  romance: ["photo", "watercolor", "illustration"],
  fantasy: ["painting", "engraving", "illustration"],
  scifi: ["painting", "photo", "graphic"],
  historical: ["painting", "photo", "engraving"],
  youth: ["illustration", "painting"],
  literary: ["graphic", "watercolor", "photo"],
};

const foldWords = (s: string) => ` ${s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** Famille du genre écrit par l'auteur (« Thriller psychologique » : thriller), ou null s'il n'y en a pas de connue. */
export function coverGenre(...texts: (string | undefined)[]): CoverGenre | null {
  for (const text of texts) {
    if (!text?.trim()) continue;
    const folded = foldWords(text);
    const found = COVER_GENRES.find((g) => GENRE_WORDS[g].some((w) => folded.includes(` ${w} `)));
    if (found) return found;
  }
  return null;
}

/**
 * Choix possibles : « auto » suit le genre de la couverture (le premier style conseillé), « none » laisse la
 * description décider seule, « custom » prend la consigne de l'auteur (`custom`).
 */
export const STYLE_CHOICES = ["auto", ...IMAGE_STYLES, "none", "custom"] as const;
export type StyleChoice = (typeof STYLE_CHOICES)[number];

/** Longueur de la consigne personnalisée (#209) : courte, l'auteur la relit dans la fenêtre. */
export const CUSTOM_STYLE_MAX = 240;

export interface ImageStyleSetting {
  style: StyleChoice;
  /** Consigne personnalisée, gardée même quand un autre choix est fait (on y revient sans la réécrire). */
  custom: string;
}

export const DEFAULT_IMAGE_STYLE: ImageStyleSetting = { style: "auto", custom: "" };

export const isStyleChoice = (v: unknown): v is StyleChoice => typeof v === "string" && (STYLE_CHOICES as readonly string[]).includes(v);
export const isImageStyle = (v: unknown): v is ImageStyle => typeof v === "string" && (IMAGE_STYLES as readonly string[]).includes(v);

/** Consigne personnalisée nettoyée : une ligne, bornée, sans caractère de contrôle. */
export const cleanCustomStyle = (v: unknown): string =>
  typeof v === "string"
    ? v
        .replace(/[\p{Cc}\p{Cf}]+/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, CUSTOM_STYLE_MAX)
        .trim()
    : "";

/** Réglage relu (cosmos.json) : toute valeur inconnue reprend sa valeur par défaut. */
export function cleanImageStyle(raw: unknown): ImageStyleSetting {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return { style: isStyleChoice(p.style) ? p.style : DEFAULT_IMAGE_STYLE.style, custom: cleanCustomStyle(p.custom) };
}

/** Ce qui s'écrit dans cosmos.json : rien tant que l'auteur n'a rien changé. */
export function imageStyleToMeta(s: ImageStyleSetting): ImageStyleSetting | undefined {
  const clean = cleanImageStyle(s);
  if (clean.style === DEFAULT_IMAGE_STYLE.style && !clean.custom) return undefined;
  return clean.custom ? clean : { style: clean.style, custom: "" };
}

/** Le même réglage (comparaison après nettoyage). */
export const sameImageStyle = (a: ImageStyleSetting, b: ImageStyleSetting) => {
  const x = cleanImageStyle(a);
  const y = cleanImageStyle(b);
  return x.style === y.style && (x.style !== "custom" || x.custom === y.custom);
};
