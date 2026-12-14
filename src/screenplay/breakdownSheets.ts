// Feuilles de dépouillement (#244) : une feuille par scène du scénario (numéro, en-tête, décor, page, longueur en
// huitièmes, synopsis, personnages qui parlent, éléments des six catégories de la fiche de la scène), puis le CSV,
// une ligne par élément. Fonctions pures : le PDF (export/breakdownPdf.ts) et l'onglet des Statistiques s'en servent.

import type { ScreenplayElement } from "./model";
import type { CardData } from "../types";
import type { Pagination } from "./paginate";
import { BREAKDOWN_FIELDS, type BreakdownField } from "../character";
import { breakdownEntries } from "../ai/structure";
import { eighthsBetween } from "./eighths";
import { headingParts, listScenes, sceneCharacters, sceneSynopsis } from "./scenes";
import { csvSeparator } from "../typoRules";

export interface BreakdownSheetData {
  /** Numéro imprimé : celui écrit dans le Fountain (« 12A »), sinon le rang de la scène. */
  number: string;
  heading: string;
  /** INT., EXT., INT./EXT. tels qu'écrits ; « » quand l'en-tête ne le dit pas. */
  prefix: string;
  location: string;
  time: string;
  /** Page où commence la scène (0 sans pagination). */
  page: number;
  eighths: number;
  synopsis: string;
  characters: string[];
  /** Éléments de chaque catégorie, dans l'ordre de la fiche (une entrée par ligne). */
  fields: Record<BreakdownField, string[]>;
  cardId?: string;
}

const emptyFields = (): Record<BreakdownField, string[]> =>
  Object.fromEntries(BREAKDOWN_FIELDS.map((f) => [f, [] as string[]])) as Record<BreakdownField, string[]>;

/** Une feuille par scène non omise, dans l'ordre du scénario. Une scène sans carte a des catégories vides. */
export function breakdownSheets(elements: ScreenplayElement[], cards: Pick<CardData, "id" | "fiche">[], pagination: Pagination | null): BreakdownSheetData[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  return listScenes(elements).map((scene) => {
    const parts = headingParts(scene.text);
    const card = scene.cardId ? byId.get(scene.cardId) : undefined;
    const fields = emptyFields();
    for (const f of BREAKDOWN_FIELDS) fields[f] = breakdownEntries(card?.fiche?.[f]);
    return {
      number: elements[scene.index].sceneNumber?.trim() || String(scene.number),
      heading: scene.text.trim(),
      prefix: parts.prefix,
      location: parts.location,
      time: parts.time,
      page: pagination ? (pagination.startPage[scene.index] ?? 0) : 0,
      eighths: pagination ? eighthsBetween(pagination, scene.index, scene.end) : 0,
      synopsis: sceneSynopsis(elements, scene.index),
      characters: sceneCharacters(elements, scene).map((c) => c.name),
      fields,
      ...(scene.cardId ? { cardId: scene.cardId } : {}),
    };
  });
}

/** La feuille a-t-elle au moins un élément de dépouillement ? */
export const hasBreakdown = (sheet: BreakdownSheetData) => BREAKDOWN_FIELDS.some((f) => sheet.fields[f].length > 0);

const cell = (value: string, sep: string) => (/["\n\r]/.test(value) || value.includes(sep) ? `"${value.replace(/"/g, '""')}"` : value);

/**
 * CSV du dépouillement : une ligne par élément (scène, en-tête, décor, int./ext., moment, page, huitièmes,
 * catégorie, élément), séparateur de la langue (typoRules.ts), fins de ligne CRLF comme les autres CSV de l'app.
 * `headers` : neuf libellés ; `categories` : libellé de chaque catégorie. La longueur est un nombre de huitièmes
 * (9 pour « 1 1/8 ») : un tableur lit « 5/8 » comme une date (le 5 août dans Excel en français).
 */
export function breakdownCsv(
  sheets: BreakdownSheetData[],
  headers: string[],
  categories: Record<BreakdownField, string>,
  locale = "fr",
): string {
  const sep = csvSeparator(locale);
  const rows = [headers];
  for (const s of sheets) {
    for (const f of BREAKDOWN_FIELDS) {
      for (const entry of s.fields[f]) {
        rows.push([s.number, s.heading, s.location, s.prefix, s.time, s.page > 0 ? String(s.page) : "", s.eighths > 0 ? String(s.eighths) : "", categories[f], entry]);
      }
    }
  }
  return `${rows.map((r) => r.map((v) => cell(v, sep)).join(sep)).join("\r\n")}\r\n`;
}
