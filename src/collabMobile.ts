// Écrire à plusieurs sur iPhone et iPad (#129, lot E de docs/plan-collaboration.md), décisions pures.
// - L'app ne surveille pas le dossier sur iPhone et iPad (seul l'ordinateur le fait) : dans un projet partagé, elle le
//   relit à intervalle régulier tant qu'elle est au premier plan, pour voir arriver les changements des coauteurs.
// - Un dossier choisi hors d'iCloud (Dropbox, OneDrive, Google Drive vus dans l'app Fichiers) : leur fournisseur de
//   fichiers gère mal l'écriture de nombreux fichiers. Rien n'est imposé ; un bandeau conseille le mode Relecteur.

/** Relecture du dossier d'un projet partagé sur iPhone et iPad. */
export const SHARED_SYNC_MS = 30_000;

/** Relire le dossier à intervalle régulier : seulement un projet partagé, sur iPhone ou iPad, app au premier plan. */
export function pollsSharedFolder(o: { mobile: boolean; shared: boolean; visible: boolean }): boolean {
  return o.mobile && o.shared && o.visible;
}

/** Bandeau « dossier hors d'iCloud » : projet partagé, dossier d'un autre service, pas déjà en relecture ni écarté. */
export function showsForeignCloudNotice(o: { foreign: boolean; shared: boolean; reviewer: boolean; dismissed: boolean }): boolean {
  return o.foreign && o.shared && !o.reviewer && !o.dismissed;
}

const KEY = "mondowrite.foreignCloud.ok";
const MAX = 50;

/** Projets pour lesquels l'auteur a choisi de continuer à écrire malgré l'avertissement (appareil, jamais le projet). */
export function foreignCloudDismissed(projectId: string | null | undefined): boolean {
  if (!projectId) return false;
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) && list.includes(projectId);
  } catch {
    return false;
  }
}

export function dismissForeignCloud(projectId: string | null | undefined): void {
  if (!projectId) return;
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    const kept = (Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && x !== projectId) : []).slice(0, MAX - 1);
    localStorage.setItem(KEY, JSON.stringify([projectId, ...kept]));
  } catch {
    /* stockage refusé : le bandeau reviendra, rien de grave */
  }
}
