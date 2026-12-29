// Couvertures des projets pour la page d'accueil (vue « Couvertures ») : une petite vignette de l'image de la
// couverture du projet (`pitch.visuel`), gardée sur l'appareil à côté de la liste des projets récents. L'accueil ne
// lit jamais le dossier d'un projet fermé : la vignette est faite quand le projet est ouvert, puis relue d'ici.
// Réglage de l'appareil, jamais une donnée du projet ; perdue, elle revient à la prochaine ouverture du projet.

import { useSyncExternalStore } from "react";
import { fitWithin } from "./ai/image";

const KEY = "mondowrite.covers";
/** Projets dont on garde la vignette (les plus récents d'abord) ; au-delà, les plus anciennes partent. */
const MAX = 40;
/** Plus grand côté de la vignette, en pixels : nette sur un écran Retina à la taille d'une carte de l'accueil. */
export const THUMB_SIDE = 360;
/** Une vignette plus lourde (image très détaillée) n'est pas gardée : le stockage local est limité. */
const MAX_URL = 90_000;

export interface CoverThumb {
  /** Nom du fichier de medias/ d'où vient la vignette : refaite seulement si la couverture change. */
  media: string;
  /** Image en data:image/jpeg. */
  url: string;
}

type Covers = Record<string, CoverThumb>;

/** Lecture prudente : seules des entrées bien formées, en data:image/jpeg ou png. */
export function readCovers(raw: unknown): Covers {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Covers = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as Partial<CoverThumb> | null;
    if (!e || typeof e.media !== "string" || typeof e.url !== "string") continue;
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(e.url)) continue;
    out[id] = { media: e.media, url: e.url };
  }
  return out;
}

let covers: Covers | null = null;
const listeners = new Set<() => void>();

function load(): Covers {
  if (covers) return covers;
  try {
    covers = readCovers(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    covers = {};
  }
  return covers;
}

function save(next: Covers) {
  covers = next;
  try {
    const ids = Object.keys(next);
    if (ids.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* stockage plein : la vignette n'est pas gardée, l'accueil montre la couverture dessinée */
  }
  listeners.forEach((l) => l());
}

/** Garde au plus MAX vignettes : celles des projets connus d'abord, dans l'ordre donné (le plus récent en tête). */
export function pruneCovers(all: Covers, keep: string[]): Covers {
  const out: Covers = {};
  for (const id of keep) {
    if (all[id]) out[id] = all[id];
    if (Object.keys(out).length >= MAX) break;
  }
  return out;
}

/** Pose la vignette d'un projet, à la place de l'ancienne s'il en avait une. */
export function withCover(all: Covers, id: string, thumb: CoverThumb): Covers {
  return pruneCovers({ ...all, [id]: thumb }, [id, ...Object.keys(all).filter((k) => k !== id)]);
}

/** Vignette d'un projet, suivie (la page se redessine quand elle arrive). */
export function useProjectCover(id: string): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => load()[id]?.url ?? null,
    () => null,
  );
}

/** Retire les vignettes des projets qui ne sont plus dans la liste de l'accueil. */
export function forgetOtherCovers(ids: string[]) {
  const all = load();
  const next = pruneCovers(all, ids);
  if (Object.keys(next).length !== Object.keys(all).length) save(next);
}

/** Réduit une image (octets) en vignette JPEG. Rend null si elle ne se lit pas. */
async function thumbOf(bytes: Uint8Array): Promise<string | null> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("image"));
      img.src = url;
    });
    const { width, height } = fitWithin(img.naturalWidth, img.naturalHeight, THUMB_SIDE);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);
    for (const q of [0.82, 0.7, 0.55]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length <= MAX_URL) return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Met à jour la vignette du projet ouvert : `media` est sa couverture (nom de medias/), absente s'il n'en a pas.
 * `read` lit les octets de l'image dans le projet ouvert. Rien n'est refait si la couverture n'a pas changé.
 */
export async function rememberCover(id: string, media: string | undefined, read: (name: string) => Promise<Uint8Array | null>) {
  const all = load();
  if (!media) {
    if (all[id]) {
      const { [id]: _gone, ...rest } = all;
      save(rest);
    }
    return;
  }
  if (all[id]?.media === media) return;
  const bytes = await read(media).catch(() => null);
  if (!bytes) return;
  const url = await thumbOf(bytes);
  if (!url) return;
  // Le projet en tête : c'est le plus récent, il passe avant les autres quand on élague.
  save(withCover(load(), id, { media, url }));
}
