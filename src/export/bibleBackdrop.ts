// Fond de la couverture du PDF de la Bible, fabriqué dans le navigateur : la couverture agrandie et floutée sur
// toute la largeur, voilée, fondue vers le bas dans la couleur de la jaquette, avec l'ombre et le filet de
// l'affiche. pdf-lib ne sait ni flouter, ni dégrader, ni rendre transparent : tout est dessiné ici, une fois,
// dans un JPEG que bibleLayout.ts pose sous l'affiche (`COVER_BACKDROP`). Le flou est fait en réduisant puis en
// agrandissant l'image (`ctx.filter` n'existe pas dans tous les WebKit), comme la quatrième de coverImage.ts.
// Chargé seulement à l'export, jamais dans les tests (Node n'a pas de canvas).

import { loadImage } from "./coverImage";
import { coverFrame, PAGE_SIZES } from "./bibleLayout";
import type { Rgb } from "./bibleThemes";
import type { DocImage } from "./doc";

/** Pixels par point du fond : assez pour un flou, sans alourdir le PDF. */
const SCALE = 1.5;
/** Agrandissement de l'image floutée : ses bords, plus pâles après le flou, sortent de la page. */
const ZOOM = 1.18;

const canvasOf = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
};

const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${a})`;

/**
 * Fond de la couverture pour l'image `cover` (JPEG de loadImages), sur la jaquette `bg` (`dark` : jaquette sombre,
 * l'image est assombrie ; claire, elle est éclaircie). Null si l'image ne se lit pas.
 */
export async function bibleBackdrop(cover: DocImage, paper: "a4" | "letter", bg: Rgb, dark: boolean): Promise<DocImage | null> {
  const url = URL.createObjectURL(new Blob([cover.data as BlobPart], { type: "image/jpeg" }));
  try {
    const img = await loadImage(url);
    const [W] = PAGE_SIZES[paper];
    const { poster, backdropH } = coverFrame(paper, { w: img.naturalWidth, h: img.naturalHeight });
    const out = canvasOf(W * SCALE, backdropH * SCALE);
    const { width, height } = out.canvas;

    // Image en « remplir » sur la zone, agrandie de ZOOM, réduite très petite puis agrandie en deux temps.
    const box = width / height;
    const ratio = img.naturalWidth / img.naturalHeight;
    let sw = ratio > box ? img.naturalHeight * box : img.naturalWidth;
    let sh = ratio > box ? img.naturalHeight : img.naturalWidth / box;
    sw /= ZOOM;
    sh /= ZOOM;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;
    const tiny = canvasOf(24, 24 / box);
    tiny.ctx.drawImage(img, sx, sy, sw, sh, 0, 0, tiny.canvas.width, tiny.canvas.height);
    const mid = canvasOf(96, 96 / box);
    mid.ctx.drawImage(tiny.canvas, 0, 0, mid.canvas.width, mid.canvas.height);
    out.ctx.drawImage(mid.canvas, 0, 0, width, height);

    // Voile, pour que l'affiche se détache et que le fondu reste doux.
    out.ctx.fillStyle = dark ? "rgba(0, 0, 0, 0.45)" : "rgba(255, 255, 255, 0.4)";
    out.ctx.fillRect(0, 0, width, height);

    // Fondu vers la jaquette : rien en haut, la couleur pleine en bas (pas de coupure avec le texte).
    const fade = out.ctx.createLinearGradient(0, 0, 0, height);
    fade.addColorStop(0, rgba(bg, 0));
    fade.addColorStop(0.35, rgba(bg, 0.12));
    fade.addColorStop(1, rgba(bg, 1));
    out.ctx.fillStyle = fade;
    out.ctx.fillRect(0, 0, width, height);

    // Ombre et filet de l'affiche, sous l'endroit où elle sera posée (elle couvre le rectangle).
    const px = poster.x * SCALE;
    const py = poster.y * SCALE;
    const pw = poster.w * SCALE;
    const ph = poster.h * SCALE;
    out.ctx.save();
    out.ctx.shadowColor = dark ? "rgba(0, 0, 0, 0.55)" : "rgba(0, 0, 0, 0.25)";
    out.ctx.shadowBlur = 38 * SCALE;
    out.ctx.shadowOffsetY = 14 * SCALE;
    out.ctx.fillStyle = rgba(bg, 1);
    out.ctx.fillRect(px, py, pw, ph);
    out.ctx.restore();
    out.ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.3)" : "rgba(0, 0, 0, 0.15)";
    out.ctx.lineWidth = 1.2 * SCALE;
    out.ctx.strokeRect(px - 0.6 * SCALE, py - 0.6 * SCALE, pw + 1.2 * SCALE, ph + 1.2 * SCALE);

    const base64 = out.canvas.toDataURL("image/jpeg", 0.88).split(",")[1] ?? "";
    return { data: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), width, height };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
