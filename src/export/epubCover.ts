// Couverture d'un EPUB (#257) : le premier plat du livre broché, tel que l'auteur l'a réglé (image, cadrage, titre,
// nom, police, ombre), sans le fond perdu. La couverture complète est composée puis dessinée par le même code que son
// aperçu (paperbackPdf.ts, puis pdf.js), et on n'en garde que le premier plat : jamais deux dessins à tenir pareils.
// Chargé seulement à l'export (import dynamique), jamais dans les tests (Node n'a pas de canvas).

import { coverGenre } from "../ai/imageGen";
import { isMediaName } from "../media";
import type { Pitch } from "../pitch";
import type { CoverDesign } from "./coverDesign";
import type { DocImage } from "./doc";
import type { PrintOptions } from "./printOptions";

/** Largeur du premier plat, en pixels : ce que conseillent les boutiques de livres numériques. */
export const EPUB_COVER_WIDTH = 1600;
/** Nombre de pages du calcul : il ne change que le dos, qu'on ne garde pas. */
const PAGES = 60;

export interface EpubCoverSource {
  pitch: Pitch;
  design: CoverDesign;
  print: Pick<PrintOptions, "trim" | "paper">;
  title: string;
  author: string;
}

/** Le premier plat en JPEG, ou null sans image de couverture (ou si elle est illisible) : l'EPUB garde sa page de texte. */
export async function epubCover(src: EpubCoverSource, mediaUrl: (name: string) => Promise<string | null>): Promise<DocImage | null> {
  const visual = src.pitch.visuel ?? "";
  if (!isMediaName(visual)) return null;
  const url = await mediaUrl(visual).catch(() => null);
  if (!url) return null;
  // Canvas rendus tout de suite après usage : iOS compte leur mémoire pour toute la page.
  const canvases: HTMLCanvasElement[] = [];
  const canvasOf = () => {
    const canvas = document.createElement("canvas");
    canvases.push(canvas);
    return canvas;
  };
  try {
    const [{ loadImage, prepareCoverArt }, { prepareFullCover }, { openPdf, renderPage }] = await Promise.all([import("./coverImage"), import("./paperbackPdf"), import("../pdfDocument")]);
    const img = await loadImage(url);
    const prepared = await prepareFullCover({
      trim: src.print.trim,
      paper: src.print.paper,
      pages: PAGES,
      design: src.design,
      texts: { title: src.title, author: src.author, tagline: "", back: "", bio: "" },
      image: { width: img.naturalWidth, height: img.naturalHeight },
      genre: coverGenre(src.pitch.genre, src.pitch.ton),
    });
    const { cover } = prepared.layout;
    const pdf = await openPdf(await prepared.draw(prepareCoverArt(img, prepared.layout, false)));
    const full = canvasOf();
    try {
      // `renderPage` multiplie la largeur par la densité de l'écran : on la retire, le fichier n'en dépend pas.
      await renderPage(pdf, 1, full, (EPUB_COVER_WIDTH * cover.width) / cover.front.width / Math.min(2, window.devicePixelRatio || 1));
    } finally {
      void pdf.loadingTask.destroy();
    }
    const scale = full.width / cover.width;
    const front = canvasOf();
    front.width = EPUB_COVER_WIDTH;
    front.height = Math.round((EPUB_COVER_WIDTH * cover.front.height) / cover.front.width);
    const ctx = front.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(full, cover.front.x * scale, cover.front.y * scale, cover.front.width * scale, cover.front.height * scale, 0, 0, front.width, front.height);
    const blob = await new Promise<Blob | null>((resolve) => front.toBlob(resolve, "image/jpeg", 0.88));
    return blob ? { data: new Uint8Array(await blob.arrayBuffer()), width: front.width, height: front.height } : null;
  } catch (err) {
    // Une couverture qui ne se dessine pas ne doit jamais empêcher d'exporter le livre.
    console.error(err);
    return null;
  } finally {
    for (const canvas of canvases) canvas.width = canvas.height = 0;
    if (url.startsWith("blob:")) URL.revokeObjectURL(url);
  }
}
