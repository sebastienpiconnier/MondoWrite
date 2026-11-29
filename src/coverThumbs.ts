// Vraie couverture des projets sur l'accueil (novembre 2026) : l'image `pitch.visuel` de chaque projet, sans
// ouvrir chaque projet. À l'ouverture d'un projet, et quand sa couverture change, une vignette (JPEG réduit) est
// gardée sur l'appareil sous l'identifiant du projet ; l'accueil la montre, sinon la couverture dessinée.
// Réglage de l'appareil (localStorage), jamais dans le projet. Un projet jamais ouvert sur cet appareil garde
// la couverture dessinée jusqu'à sa première ouverture.

import { useEffect } from "react";
import { storage } from "./storage";
import { useCosmos } from "./store";

const KEY = "mondowrite.covers";
/** Projets gardés au plus (comme la liste des projets récents). */
export const MAX_THUMBS = 30;
/** Largeur de la vignette : de quoi remplir une couverture de la grille sur un écran Retina. */
export const THUMB_WIDTH = 300;
/** Taille d'une vignette au plus (caractères de son adresse `data:`), pour ne jamais remplir le stockage. */
export const MAX_THUMB_CHARS = 90_000;
const PREFIX = "data:image/jpeg;base64,";

export interface CoverThumb {
  /** Nom de l'image dans medias/ : la vignette est refaite quand il change. */
  name: string;
  data: string;
  at: number;
}

export type CoverThumbs = Record<string, CoverThumb>;

/** Lecture prudente : seulement des vignettes JPEG en `data:`, de taille raisonnable. */
export function cleanThumbs(raw: unknown): CoverThumbs {
  const out: CoverThumbs = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const v = value as Partial<CoverThumb> | null;
    if (!v || typeof v.name !== "string" || typeof v.data !== "string" || typeof v.at !== "number") continue;
    if (!v.data.startsWith(PREFIX) || v.data.length > MAX_THUMB_CHARS) continue;
    out[id] = { name: v.name, data: v.data, at: v.at };
  }
  return out;
}

/** Ajoute ou remplace la vignette d'un projet ; au-delà de `MAX_THUMBS`, les plus anciennes partent. */
export function withThumb(thumbs: CoverThumbs, id: string, thumb: CoverThumb | null, max = MAX_THUMBS): CoverThumbs {
  const next = { ...thumbs };
  if (thumb) next[id] = thumb;
  else delete next[id];
  const ids = Object.keys(next).sort((a, b) => next[b].at - next[a].at);
  for (const old of ids.slice(max)) delete next[old];
  return next;
}

export function readCoverThumbs(): CoverThumbs {
  try {
    return cleanThumbs(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return {};
  }
}

function writeCoverThumbs(thumbs: CoverThumbs) {
  try {
    if (Object.keys(thumbs).length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(thumbs));
  } catch {
    /* stockage plein ou refusé : l'accueil garde la couverture dessinée */
  }
}

/** Réduit une image (adresse affichable) en vignette JPEG ; `null` si elle ne se lit pas. */
async function makeThumb(url: string): Promise<string | null> {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  if (!img.naturalWidth || !img.naturalHeight) return null;
  const width = Math.min(THUMB_WIDTH, img.naturalWidth);
  const height = Math.round((img.naturalHeight * width) / img.naturalWidth);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, width, height);
  for (const quality of [0.82, 0.68, 0.55]) {
    const data = canvas.toDataURL("image/jpeg", quality);
    if (data.startsWith(PREFIX) && data.length <= MAX_THUMB_CHARS) return data;
  }
  return null;
}

/**
 * Tient la vignette du projet ouvert à jour : à l'ouverture et à chaque changement de `pitch.visuel`.
 * Couverture retirée : la vignette part aussi. Rien n'est refait si l'image n'a pas changé.
 */
export function useCoverThumbCapture() {
  const screen = useCosmos((s) => s.screen);
  const loaded = useCosmos((s) => s.loaded);
  const visual = useCosmos((s) => s.pitch.visuel);
  useEffect(() => {
    if (screen !== "project" || !loaded) return;
    const id = storage.current?.();
    if (!id) return;
    const known = readCoverThumbs()[id];
    if (!visual) {
      if (known) writeCoverThumbs(withThumb(readCoverThumbs(), id, null));
      return;
    }
    if (known?.name === visual) return;
    let alive = true;
    void (async () => {
      const url = await storage.mediaUrl(visual).catch(() => null);
      if (!url || !alive) return;
      const data = await makeThumb(url);
      if (!data || !alive || storage.current?.() !== id) return;
      writeCoverThumbs(withThumb(readCoverThumbs(), id, { name: visual, data, at: Date.now() }));
    })();
    return () => {
      alive = false;
    };
  }, [screen, loaded, visual]);
}
