// Glossaire dans le texte (#175, étape suivante) : les cartes Terme et leurs variantes, retrouvées dans le texte
// d'une scène pour être soulignées en pointillé (décorations de l'éditeur, jamais une marque : rien n'entre dans le
// fichier). Fonctions pures.

import type { CardData } from "./types";

export interface GlossaryTerm {
  id: string;
  title: string;
  definition: string;
  /** Le mot et ses variantes (pluriel, féminin, dérivés), tels qu'écrits dans la fiche. */
  forms: string[];
}

export interface GlossaryMatch {
  from: number;
  to: number;
  id: string;
}

/** Une forme de moins de deux lettres soulignerait trop de texte. */
const MIN_FORM = 2;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Variantes d'une fiche : une par ligne (on accepte aussi la virgule et le point-virgule). */
export const variantsOf = (raw: string | undefined): string[] =>
  (raw ?? "")
    .split(/[\n,;]+/)
    .map((v) => v.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/** Les termes du projet : cartes Terme titrées, dans l'ordre du titre. */
export function glossaryTerms(cards: readonly Pick<CardData, "id" | "type" | "title" | "fiche">[]): GlossaryTerm[] {
  const out: GlossaryTerm[] = [];
  for (const c of cards) {
    if (c.type !== "terme") continue;
    const title = c.title.replace(/\s+/g, " ").trim();
    if (!title) continue;
    const forms = [...new Set([title, ...variantsOf(c.fiche?.variantes)])].filter((f) => f.length >= MIN_FORM);
    if (forms.length === 0) continue;
    out.push({ id: c.id, title, definition: (c.fiche?.definition ?? "").trim(), forms });
  }
  return out;
}

/** Empreinte des termes : ce qui change le soulignement ou la bulle (pour ne recalculer que si elle change). */
export const glossaryKey = (terms: readonly GlossaryTerm[]): string => JSON.stringify(terms.map((t) => [t.id, t.title, t.definition, t.forms]));

export interface GlossaryPattern {
  re: RegExp;
  /** Forme en minuscules → identifiant du terme (la première carte l'emporte si deux termes partagent une forme). */
  byForm: Map<string, string>;
}

/**
 * Une seule expression pour tous les termes : sans casse, accents gardés (« pêche » n'est pas « peche »), formes les
 * plus longues d'abord (« vieux brumier » avant « brumier »), jamais au milieu d'un mot (lettres, chiffres, et un
 * trait d'union collé : « brumier-chef » n'est pas « brumier »).
 */
export function glossaryPattern(terms: readonly GlossaryTerm[]): GlossaryPattern | null {
  const byForm = new Map<string, string>();
  for (const t of terms) for (const f of t.forms) if (!byForm.has(f.toLocaleLowerCase())) byForm.set(f.toLocaleLowerCase(), t.id);
  if (byForm.size === 0) return null;
  const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map((f) => escape(f).replace(/ /g, "\\s+"));
  const re = new RegExp(`(?<![\\p{L}\\p{N}_]-?)(?:${forms.join("|")})(?!-?[\\p{L}\\p{N}_])`, "giu");
  return { re, byForm };
}

/** Les termes trouvés dans un texte, positions dans ce texte. */
export function findTerms(text: string, pattern: GlossaryPattern | null): GlossaryMatch[] {
  if (!pattern || !text) return [];
  const out: GlossaryMatch[] = [];
  pattern.re.lastIndex = 0;
  for (const m of text.matchAll(pattern.re)) {
    const id = pattern.byForm.get(m[0].replace(/\s+/g, " ").toLocaleLowerCase());
    if (id && m.index !== undefined) out.push({ from: m.index, to: m.index + m[0].length, id });
  }
  return out;
}
