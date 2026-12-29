// L'EPUB d'un roman (#257, #259) : le manuscrit, ses images, le premier plat du livre broché en couverture et, avec
// `styled`, le style du livre. Partagé par la fenêtre « Livre numérique » et le texte suivi d'un roman interactif.

import { storage } from "../storage";
import { useCosmos } from "../store";
import type { ExportedFile } from "../screenplay/export";
import { manuscriptOf, type DocContext } from "./projectDocs";
import { projectEpubCover } from "./projectCover";
import { exportDocument } from ".";

/** Le fichier, ou null si rien n'est écrit. Le texte suivi d'un roman interactif (`styled` faux) ne sert qu'à relire. */
export async function novelEpubFile(ctx: DocContext, styled: boolean): Promise<ExportedFile | null> {
  const state = useCosmos.getState();
  const base = manuscriptOf(state, ctx);
  if (base.chapters.length === 0) return null;
  const doc = await (await import("./images")).withImages(base, (n) => storage.mediaUrl(n));
  const cover = await projectEpubCover(doc.title, doc.author);
  const look = styled ? { style: state.bookStyle, dropCap: state.print.dropCap } : undefined;
  return exportDocument({ ...doc, ...(cover ? { cover } : {}) }, "epub", { name: doc.title, paper: state.paper, contents: ctx.t.exports.contents, ...(look ? { look } : {}) });
}
