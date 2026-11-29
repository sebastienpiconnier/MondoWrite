// Promesses ouvertes (#176, partie 2) : une scène promet quelque chose (le fusil accroché au mur) sans qu'on sache
// encore quelle scène le paiera. La promesse vit dans la fiche de la scène, clé cachée `promesses` (hors de
// `SHEET_FIELDS`, comme `issues` : ni exportée, ni montrée par `CardSheet`, ni envoyée à l'IA), une promesse par
// ligne. Une version d'avant la garde comme un champ inconnu. Quand l'auteur choisit la scène qui paie, la promesse
// devient une préparation ordinaire (fil, lettre) et quitte la fiche. Fonctions pures.

export const PROMISES = "promesses";
/** Longueur d'une promesse (comme le nom d'un lien) et nombre de promesses gardées par scène. */
export const PROMISE_MAX = 60;
const MAX_PROMISES = 20;

const clean = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, PROMISE_MAX);

/** Promesses d'une scène, dans l'ordre où elles ont été posées : lignes non vides, sans doublon. */
export function readPromises(text: string | undefined): string[] {
  const out: string[] = [];
  for (const line of (text ?? "").split("\n")) {
    const p = clean(line);
    if (p && !out.includes(p)) out.push(p);
    if (out.length >= MAX_PROMISES) break;
  }
  return out;
}

const write = (fiche: Record<string, string> | undefined, list: string[]): Record<string, string> | undefined => {
  const next = { ...(fiche ?? {}) };
  if (list.length > 0) next[PROMISES] = list.join("\n");
  else delete next[PROMISES];
  return Object.keys(next).length > 0 ? next : undefined;
};

/** Fiche avec une promesse de plus (la même fiche si elle est vide ou déjà là). */
export function withPromise(fiche: Record<string, string> | undefined, text: string): Record<string, string> | undefined {
  const p = clean(text);
  const list = readPromises(fiche?.[PROMISES]);
  if (!p || list.includes(p) || list.length >= MAX_PROMISES) return fiche;
  return write(fiche, [...list, p]);
}

/** Fiche sans la promesse de rang `index` (la même fiche si le rang n'existe pas). */
export function withoutPromise(fiche: Record<string, string> | undefined, index: number): Record<string, string> | undefined {
  const list = readPromises(fiche?.[PROMISES]);
  if (index < 0 || index >= list.length) return fiche;
  return write(fiche, list.filter((_, i) => i !== index));
}

/** Toutes les promesses encore ouvertes du projet : scène, rang dans sa fiche, texte. */
export function openPromises(cards: readonly { id: string; type: string; fiche?: Record<string, string> }[]): { scene: string; index: number; text: string }[] {
  return cards.flatMap((c) => (c.type === "scene" ? readPromises(c.fiche?.[PROMISES]).map((text, index) => ({ scene: c.id, index, text })) : []));
}
