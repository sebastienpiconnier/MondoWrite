// Mini-système de traduction, sans dépendance.
// - Les textes vivent dans fr.ts (référence) et en.ts, tenus complets par TypeScript ; les langues de la
//   communauté sont des fichiers `Translation` (partiels, complétés par l'anglais), inscrits dans langs.ts
//   par `npm run i18n -- new <code>` (voir TRANSLATING.md).
// - Chaque langue est un fichier chargé à la demande (#192, langs.ts) : au lancement, seule celle de l'interface.
// - Les composants lisent les textes avec useT() ; le code hors React avec getT().
// - La langue choisie est un réglage de l'appareil (voir settings.ts), jamais stockée
//   dans le projet : un projet écrit en français s'ouvre aussi dans l'interface anglaise.

import { useEffect, useSyncExternalStore } from "react";
import type { Messages } from "./fr";
import { dictionary, langsVersion, loadAllLangs, subscribeLangs } from "./langs";
import { useSettings } from "../settings";

export type { Messages };
export { LANGS, LANG_NAMES, langCoverage, offeredLangs, detectLang, isLang, loadLang, loadAllLangs, loadedDictionaries, type Lang } from "./langs";

/** Remplace les {variables} : fmt("Type : {type}", { type: "Lieu" }). */
export function fmt(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? String(vars[key]) : m));
}

export function useT(): Messages {
  return dictionary(useSettings((s) => s.lang));
}

export function getT(): Messages {
  return dictionary(useSettings.getState().lang);
}

/** Menu des langues : dès qu'il est montré (`wanted`), lit toutes les langues (part traduite de chacune) et redessine à leur arrivée. */
export function useAllLangs(wanted: boolean): void {
  useSyncExternalStore(subscribeLangs, langsVersion);
  useEffect(() => {
    if (wanted) void loadAllLangs().catch((err) => console.error(err));
  }, [wanted]);
}
