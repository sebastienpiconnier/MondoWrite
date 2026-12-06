// Langues disponibles et détection. Sans dépendance vers les réglages
// (settings.ts l'importe : pas d'import circulaire).
//
// Deux sortes de langues :
// - les langues tenues par le projet (français, référence, et anglais) : complètes, TypeScript refuse de
//   compiler tant qu'une chaîne de fr.ts manque dans en.ts ;
// - les langues de la communauté (TRANSLATING.md) : une traduction peut être partielle. Ce qui n'est pas
//   encore traduit s'affiche en anglais (`complete`), et le menu des Réglages dit la part traduite.
//   Nouvelle langue : `npm run i18n -- new de`, qui crée le fichier et l'inscrit ci-dessous.

import type { Messages } from "./fr";
import { allStrings, complete, FREE_LISTS, missingPaths, translatedShare } from "./coverage";

export { allStrings, complete, FREE_LISTS };

/** Une chaîne, une liste ou un groupe de Messages, chacun facultatif : une traduction en cours. */
export type DeepPartial<T> = T extends string
  ? string
  : T extends readonly (infer U)[]
    ? readonly DeepPartial<U>[]
    : { [K in keyof T]?: DeepPartial<T[K]> };

/** Fichier d'une langue de la communauté : au moins son nom, dans la langue elle-même. */
export type Translation = DeepPartial<Messages> & {
  /** `same` : chemins gardés identiques à l'anglais à dessein, comptés comme traduits (coverage.ts). */
  meta: { name: string; same?: readonly string[] };
};

/**
 * Un fichier par langue, chargé à la demande (#192) : au lancement, seule la langue de l'interface est lue
 * (et l'anglais, qui complète une langue de la communauté). Les autres arrivent quand on en a besoin :
 * menu des langues, ouverture d'un projet (reprise des anciens textes dans toutes les langues).
 * Langues de la communauté par étiquette BCP 47 (`de`, `pt-BR`), après la ligne repère.
 */
const LOADERS = {
  fr: () => import("./fr").then((m) => m.fr),
  en: () => import("./en").then((m) => m.en),
  // i18n:loaders (ligne repère pour scripts/i18n.mjs, ne pas retirer)
  es: () => import("./es").then((m) => m.es),
  ca: () => import("./ca").then((m) => m.ca),
} satisfies Record<string, () => Promise<Messages | Translation>>;

export type Lang = keyof typeof LOADERS;
export const LANGS = Object.keys(LOADERS) as Lang[];

/** Nom de chaque langue dans la langue elle-même (le `meta.name` de son fichier : un test le vérifie). */
export const LANG_NAMES: Record<Lang, string> = {
  fr: "Français",
  en: "English",
  // i18n:names (ligne repère pour scripts/i18n.mjs, ne pas retirer)
  es: "Español",
  ca: "Català",
};

const isCommunity = (code: string): boolean => code !== "fr" && code !== "en";

/** Fichiers déjà lus, tels qu'écrits. */
const files: Partial<Record<Lang, Messages | Translation>> = {};
/** Dictionnaires complets (une langue de la communauté complétée par l'anglais), fabriqués une fois. */
const dicts: Partial<Record<Lang, Messages>> = {};
/** Langues de la communauté déjà lues (partielles ou non), avec leur fichier tel qu'écrit. */
export const COMMUNITY_LANGS: Record<string, Translation> = {};

let version = 0;
const listeners = new Set<() => void>();
/** Pour `useSyncExternalStore` : prévenu quand une langue de plus est lue. */
export const subscribeLangs = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const langsVersion = (): number => version;

/** Inscrit le fichier d'une langue (chargement à la demande, ou d'un coup dans les tests). */
export function registerLang(code: Lang, file: Messages | Translation): void {
  if (files[code] === file) return;
  files[code] = file;
  if (isCommunity(code)) COMMUNITY_LANGS[code] = file as Translation;
  // L'anglais complète les langues de la communauté, et la part traduite se lit avec le français : à refaire.
  for (const key of LANGS) if (isCommunity(key)) delete dicts[key];
  coverageCache.clear();
  version++;
  for (const fn of listeners) fn();
}

const pending = new Map<Lang, Promise<void>>();
function fetchLang(code: Lang): Promise<void> {
  if (files[code]) return Promise.resolve();
  let wait = pending.get(code);
  if (!wait) {
    wait = LOADERS[code]().then(
      (file) => registerLang(code, file),
      (err) => {
        pending.delete(code);
        throw err;
      },
    );
    pending.set(code, wait);
  }
  return wait;
}

/** La langue peut s'afficher : son fichier est lu (et l'anglais, pour une langue de la communauté). */
export const isLangReady = (code: Lang): boolean => Boolean(files[code]) && (!isCommunity(code) || Boolean(files.en));
/** Lit une langue, et l'anglais qui la complète si elle est de la communauté. */
export const loadLang = (code: Lang): Promise<void> => Promise.all(isCommunity(code) ? [fetchLang(code), fetchLang("en")] : [fetchLang(code)]).then(() => undefined);
/** Lit toutes les langues : menu des langues (noms et part traduite), reprise des anciens projets. */
export const loadAllLangs = (): Promise<void> => Promise.all(LANGS.map(fetchLang)).then(() => undefined);

/**
 * Textes d'une langue. Une langue pas encore lue (ce qui n'arrive pas : `setLang` et le lancement
 * attendent son fichier) s'affiche dans une langue déjà lue plutôt que de planter.
 */
export function dictionary(code: Lang): Messages {
  const known = dicts[code];
  if (known) return known;
  const file = files[code];
  if (file && !isCommunity(code)) return (dicts[code] = file as Messages);
  if (file && files.en) return (dicts[code] = complete(files.en as Messages, file));
  const fallback = (files.en ?? files.fr) as Messages | undefined;
  if (!fallback) throw new Error("i18n : aucune langue n'est encore chargée");
  return fallback;
}

/** Dictionnaires des langues déjà lues (toutes après `loadAllLangs`). */
export const loadedDictionaries = (): Messages[] => LANGS.filter(isLangReady).map(dictionary);

/** Chaînes encore en anglais dans une traduction (chemins), voir coverage.ts. */
export const untranslated = (partial: unknown, reference: unknown = files.en, french: unknown = files.fr) => missingPaths(partial, reference, french);
/** Part traduite, de 0 à 1 (les chaînes identiques partout, « PDF », ne comptent pas). Demande l'anglais et le français lus. */
export const coverage = (partial: unknown) => translatedShare(partial, files.en, files.fr);

const coverageCache = new Map<string, number>();
/**
 * Part traduite d'une langue (1 pour le français et l'anglais), calculée à la première demande ;
 * null tant que son fichier, l'anglais ou le français ne sont pas lus (`loadAllLangs`).
 */
export function langCoverage(code: string): number | null {
  if (!isCommunity(code)) return 1;
  const file = COMMUNITY_LANGS[code];
  if (!file || !files.en || !files.fr) return null;
  let share = coverageCache.get(code);
  if (share === undefined) coverageCache.set(code, (share = coverage(file)));
  return share;
}

/**
 * Part traduite à partir de laquelle une langue de la communauté est proposée (menu des Réglages, langue du
 * système au premier lancement). En développement (`npm run dev`), toutes le sont, pour que le traducteur
 * voie son travail. Une langue déjà choisie reste valable même sous le seuil.
 */
export const MIN_COVERAGE = 0.5;
const DEV = (() => {
  try {
    return Boolean(import.meta.env?.DEV);
  } catch {
    return false;
  }
})();
/** Langues proposées : tenues, ou de la communauté traduites à MIN_COVERAGE au moins (part connue une fois lues). */
export const offeredLangs = (): Lang[] => LANGS.filter((code) => DEV || (langCoverage(code) ?? 0) >= MIN_COVERAGE);

export const isLang = (v: unknown): v is Lang => typeof v === "string" && Object.prototype.hasOwnProperty.call(LOADERS, v);

/** Langue disponible pour une étiquette du système : la variante exacte (pt-BR), sinon la langue de base (pt). */
export function matchLang(tag: string | undefined, langs: readonly string[] = offeredLangs()): Lang | null {
  if (!tag) return null;
  const wanted = tag.toLowerCase().replace(/_/g, "-");
  const exact = langs.find((l) => l.toLowerCase() === wanted);
  if (exact) return exact as Lang;
  const base = wanted.split("-")[0];
  const same = langs.find((l) => l.toLowerCase() === base);
  return (same as Lang | undefined) ?? null;
}

/**
 * Langue du système si elle est disponible, sinon anglais. Une langue de la communauté pas encore lue
 * est retenue sous réserve : `confirmDetected` la garde ou revient à l'anglais une fois sa part connue.
 */
export function detectLang(): Lang {
  const prefs = typeof navigator !== "undefined" ? [...(navigator.languages ?? []), navigator.language] : [];
  const langs = LANGS.filter((code) => DEV || (langCoverage(code) ?? 1) >= MIN_COVERAGE);
  for (const tag of prefs) {
    const found = matchLang(tag, langs);
    if (found) return found;
  }
  return "en";
}

/** Premier lancement : lit la langue détectée ; trop peu traduite (sous MIN_COVERAGE), c'est l'anglais. */
export async function confirmDetected(code: Lang): Promise<Lang> {
  await loadLang(code);
  if (!isCommunity(code) || DEV) return code;
  await fetchLang("fr");
  if ((langCoverage(code) ?? 0) >= MIN_COVERAGE) return code;
  return "en";
}
