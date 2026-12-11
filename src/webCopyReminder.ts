// Version web sans dossier (#223) : les projets ne sont que dans ce navigateur. L'accueil le dit, rappelle d'exporter une
// copie (.zip) quand la dernière date, et prévient quand la place accordée par le navigateur s'épuise. Pur, sauf la
// date de la dernière copie, gardée sur l'appareil (réglage de l'appareil, jamais dans un projet).

const LAST_COPY_KEY = "cosmos:derniere-copie";
/** Sans copie depuis ce délai (ou jamais, une fois ce délai passé depuis le premier lancement) : rappel. */
export const COPY_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;
/** Part de la place accordée au-delà de laquelle l'accueil prévient. */
export const QUOTA_WARNING = 0.8;
const FIRST_SEEN_KEY = "cosmos:web-depuis";

export type CopyNotice = "info" | "copy" | "quota";

/**
 * Ce que l'accueil affiche : la place d'abord (urgent), puis le rappel de copie, sinon la simple information.
 * `last` : date de la dernière copie exportée (null : jamais) ; `since` : premier lancement de la version web ici.
 */
export function copyNotice(input: { now: number; last: number | null; since: number; projects: number; usage: { usage: number; quota: number } | null }): CopyNotice | null {
  if (input.projects === 0) return null;
  if (input.usage && input.usage.usage / input.usage.quota >= QUOTA_WARNING) return "quota";
  const from = input.last ?? input.since;
  return input.now - from >= COPY_REMINDER_MS ? "copy" : "info";
}

function readNumber(key: string): number | null {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

/** Date de la dernière copie exportée, ou null. */
export const lastProjectCopy = () => readNumber(LAST_COPY_KEY);

/** Premier lancement de la version web sur cet appareil (retenu à la première lecture). */
export function webSince(now = Date.now()): number {
  const known = readNumber(FIRST_SEEN_KEY);
  if (known) return known;
  try {
    localStorage.setItem(FIRST_SEEN_KEY, String(now));
  } catch {
    /* sans effet : le rappel attendra */
  }
  return now;
}

/** Une copie du projet (.zip) vient d'être enregistrée. */
export function noteProjectCopy(now = Date.now()) {
  try {
    localStorage.setItem(LAST_COPY_KEY, String(now));
  } catch {
    /* sans effet */
  }
}
