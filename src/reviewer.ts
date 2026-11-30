// Mode Relecteur (#130, docs/plan-collaboration.md, lot B) : réglage de l'appareil, projet par projet, jamais écrit
// dans le projet. Le relecteur lit, commente et suggère ; il ne modifie pas le texte des scènes.

const KEY = "mondowrite.reviewer";
const MAX = 200;

function read(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Ce projet s'ouvre-t-il en relecteur sur cet appareil ? */
export const isReviewerOf = (projectId: string | null | undefined): boolean => !!projectId && read().includes(projectId);

export function setReviewerOf(projectId: string, on: boolean): void {
  const list = read().filter((id) => id !== projectId);
  if (on) list.unshift(projectId);
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // Stockage refusé : le réglage vaut pour la séance.
  }
}
