// « Reprendre les commentaires de ce .zip » (#130) : un relecteur a reçu le projet en .zip, l'a relu et renvoyé.
// On ne lit que commentaires/ (et auteurs/, pour savoir qui a écrit quoi) : rien d'autre du .zip n'entre dans le projet.

import { isCommentId, readCommentsFile, type Comments } from "./comments";
import { isCardId } from "./mentions";
import { isDeviceId } from "./authors";

/** Commentaires par carte et fichiers d'auteurs trouvés dans un .zip ; null si ce n'est pas un .zip lisible. */
export async function commentsFromZip(data: Uint8Array): Promise<{ comments: Comments; authors: Record<string, string> } | null> {
  const { unzipSync, strFromU8 } = await import("fflate");
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data, { filter: (f) => /(?:^|\/)(commentaires|auteurs)\/[^/]+\.md$/.test(f.name) });
  } catch {
    return null;
  }
  return readEntries(Object.fromEntries(Object.entries(entries).map(([name, bytes]) => [name, strFromU8(bytes)])));
}

/** Lecture des fichiers déjà décompressés (pur, testé). Un dossier en tête (« MonRoman/commentaires/… ») est accepté. */
export function readEntries(files: Record<string, string>): { comments: Comments; authors: Record<string, string> } {
  const comments: Comments = {};
  const authors: Record<string, string> = {};
  for (const [name, text] of Object.entries(files)) {
    const m = /(?:^|\/)(commentaires|auteurs)\/([^/]+)\.md$/.exec(name);
    if (!m || name.includes("..")) continue;
    if (m[1] === "auteurs") {
      if (isDeviceId(m[2])) authors[m[2]] = text;
      continue;
    }
    if (!isCardId(m[2])) continue;
    const list = readCommentsFile(text).filter((c) => isCommentId(c.id));
    if (list.length > 0) comments[m[2]] = list;
  }
  return { comments, authors };
}
