// Couverture de l'EPUB pour le projet ouvert (#257), partagée par le menu Exporter et le livre-jeu. Module léger : le
// dessin (epubCover.ts, pdf-lib, pdf.js) n'est chargé que si le projet a une image de couverture.

import { storage } from "../storage";
import { useCosmos } from "../store";
import type { DocImage } from "./doc";

export async function projectEpubCover(title: string, author: string): Promise<DocImage | null> {
  const { pitch, coverDesign, print } = useCosmos.getState();
  if (!pitch.visuel) return null;
  const { epubCover } = await import("./epubCover");
  return epubCover({ pitch, design: coverDesign, print, title, author }, (n) => storage.mediaUrl(n));
}
