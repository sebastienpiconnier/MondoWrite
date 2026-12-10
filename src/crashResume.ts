// Reprise après un plantage de WebKit (#215, décembre 2026) : sur Mac, « Vérifier le document maintenant » arrivé
// après la dernière faute fait planter le processus qui affiche la page (bug de WebKit, dans
// `TextCheckingHelper::findFirstMisspelledWordOrUngrammaticalPhrase`). Tauri recharge alors la page, et l'app
// repartait de l'accueil : pour l'auteur, MondoWrite « revenait aux projets » sans raison.
//
// Le projet ouvert est noté sur l'appareil (localStorage) ; après un rechargement de la page (et seulement
// celui-là, pas un lancement de l'app), on le rouvre là où l'on en était (#27). Une seule reprise automatique
// par fenêtre de quelques secondes : si l'ouverture elle-même plantait, on resterait à l'accueil au lieu de
// recharger en boucle.

import { isTauri } from "./platform";

const OPEN_KEY = "mondowrite.openProject";
const AUTO_KEY = "mondowrite.autoResumeAt";
/** Délai entre un déplacement du curseur et le relevé de sa position (« Où l'on en est », #27). */
export const SPOT_DELAY_MS = 250;
/** Délai sous lequel une seconde reprise automatique est refusée (boucle de plantages). */
export const RESUME_LOOP_MS = 15_000;

export interface ResumeInput {
  /** La page vient d'être rechargée (pas un lancement de l'app). */
  reloaded: boolean;
  /** Projet noté ouvert avant le rechargement. */
  openId: string | null;
  /** Dernière reprise automatique (millisecondes), s'il y en a eu une. */
  lastAuto: number | null;
  now: number;
}

/** Projet à rouvrir (pur), ou null. */
export function projectToResume({ reloaded, openId, lastAuto, now }: ResumeInput): string | null {
  if (!reloaded || !openId) return null;
  if (lastAuto !== null && now >= lastAuto && now - lastAuto < RESUME_LOOP_MS) return null;
  return openId;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Stockage indisponible : pas de reprise, l'app repart de l'accueil comme avant.
  }
}

/** Projet ouvert dans la fenêtre (null en revenant à l'accueil). */
export function noteOpenProject(id: string | null | undefined) {
  write(OPEN_KEY, id || null);
}

/**
 * La page vient-elle d'être rechargée ? L'app de bureau et mobile le demande à Rust, qui sait si la page a déjà été
 * chargée depuis le lancement : le type de navigation du navigateur ne dit pas « reload » quand Tauri recharge la
 * page après un plantage de WebKit. Hors de Tauri (navigateur, tests), le type de navigation.
 */
async function pageReloaded(): Promise<boolean> {
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      return await invoke<boolean>("page_reloaded");
    } catch {
      return false;
    }
  }
  try {
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === "reload";
  } catch {
    return false;
  }
}

/**
 * Au démarrage : le projet à rouvrir après un rechargement, ou null. La note est effacée dans tous les cas (un
 * projet resté ouvert quand on a quitté l'app ne doit pas être rouvert par un rechargement plus tard).
 */
export async function takeProjectToResume(now = Date.now()): Promise<string | null> {
  const openId = read(OPEN_KEY);
  write(OPEN_KEY, null);
  const last = Number(read(AUTO_KEY));
  const id = projectToResume({ reloaded: await pageReloaded(), openId, lastAuto: Number.isFinite(last) && last > 0 ? last : null, now });
  if (id) write(AUTO_KEY, String(now));
  return id;
}
