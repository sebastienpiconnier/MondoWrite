// Livre-jeu (#127) : tutoyer ou vouvoyer le lecteur. Réglage du projet (`gamebook` de cosmos.json, gardé dans
// `metaKeep`, écrit seulement quand il diffère du défaut), jeu de textes choisi à l'export, et lecture du texte de
// l'auteur pour « Vérifier ». Fonctions pures, testées.

import { withoutChoices } from "./choices";

export const GAMEBOOK_KEY = "gamebook";

export interface GamebookPrefs {
  /** Tutoyer le lecteur dans les consignes du livre-jeu (vous par défaut, l'usage des livres-jeux). */
  informal: boolean;
}

export const DEFAULT_GAMEBOOK: GamebookPrefs = { informal: false };

const objectOf = (raw: unknown): Record<string, unknown> | null => (raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null);

export function readGamebookPrefs(metaKeep: Readonly<Record<string, unknown>> | null | undefined): GamebookPrefs {
  const raw = objectOf(metaKeep?.[GAMEBOOK_KEY]);
  return { informal: raw?.informal === true };
}

/** Le `metaKeep` avec ces réglages ; le même objet si rien ne change. Les clés inconnues du bloc sont gardées. */
export function withGamebookPrefs(metaKeep: Readonly<Record<string, unknown>>, patch: Partial<GamebookPrefs>): Record<string, unknown> {
  const before = readGamebookPrefs(metaKeep);
  const informal = patch.informal !== undefined ? !!patch.informal : before.informal;
  if (informal === before.informal) return metaKeep as Record<string, unknown>;
  const value: Record<string, unknown> = { ...(objectOf(metaKeep[GAMEBOOK_KEY]) ?? {}) };
  delete value.informal;
  if (informal) value.informal = true;
  const out: Record<string, unknown> = { ...metaKeep };
  if (Object.keys(value).length) out[GAMEBOOK_KEY] = value;
  else delete out[GAMEBOOK_KEY];
  return out;
}

/** Les textes du livre-jeu, au tu quand le projet le demande (`informal` de la langue, qui reprend les mêmes clés). */
export function gamebookTexts<T extends { informal: Partial<T> }>(texts: T, informal: boolean): T {
  return informal ? { ...texts, ...texts.informal } : texts;
}

export type Address = "tu" | "vous";

/** Au moins autant de mots d'adresse avant de se prononcer, et le registre dominant au moins quatre fois l'autre. */
export const ADDRESS_MIN = 10;
const ADDRESS_RATIO = 4;

const TU_RE = /(?<![\p{L}\p{N}])(?:tu|toi|ton|ta|tes|te|t[’'])(?![\p{L}\p{N}])/giu;
const VOUS_RE = /(?<![\p{L}\p{N}])(?:vous|votre|vos|vôtre|vôtres)(?![\p{L}\p{N}])/giu;
const TAG_RE = /<[^>]+>/g;
const ENTITY_RE = /&(?:nbsp|#160|#8217|rsquo);/g;

/** Texte de la narration d'une scène : sans bloc de choix, sans répliques (entre « » ou après un tiret). */
function narration(html: string): string[] {
  const paragraphs = withoutChoices(html)
    .split(/<\/(?:p|li|h[1-6]|blockquote)>/i)
    .map((p) => p.replace(TAG_RE, " ").replace(ENTITY_RE, (e) => (e.includes("8217") || e.includes("rsquo") ? "’" : " ")).trim())
    .filter(Boolean);
  return paragraphs.filter((p) => !/^[—–-]\s/.test(p)).map((p) => p.replace(/«[^»]*»/g, " ").replace(/“[^”]*”/g, " "));
}

/**
 * Comment le texte de l'auteur s'adresse au lecteur (français : tu ou vous), d'après la narration des scènes ;
 * null s'il n'en dit pas assez ou mêle les deux. Les répliques ne comptent pas : un personnage peut vouvoyer.
 */
export function proseAddress(htmls: readonly string[]): Address | null {
  let tu = 0;
  let vous = 0;
  for (const html of htmls) {
    for (const text of narration(html ?? "")) {
      tu += text.match(TU_RE)?.length ?? 0;
      vous += text.match(VOUS_RE)?.length ?? 0;
    }
  }
  if (tu + vous < ADDRESS_MIN) return null;
  if (tu >= vous * ADDRESS_RATIO) return "tu";
  if (vous >= tu * ADDRESS_RATIO) return "vous";
  return null;
}
