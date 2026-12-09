// Polices du PDF et du Word de la Bible (Bible v2, #211) : IBM Plex et Space Grotesk depuis les fichiers WOFF de
// Fontsource (adresse locale de l'app, lue par fetch, décompressés par woff.ts ; pas WOFF2, que fontkit ne sait
// pas réduire en sous-ensemble), Crimson Text depuis le fichier déjà embarqué pour le livre broché. Chaque police
// n'est chargée qu'une fois par session. Chargé seulement à l'export (import dynamique).

import crimsonData from "../assets/fonts/CrimsonText-Regular.ttf?inline";
import crimsonItalicData from "../assets/fonts/CrimsonText-Italic.ttf?inline";
import crimsonBoldData from "../assets/fonts/CrimsonText-Bold.ttf?inline";
import plexSerifUrl from "@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-400-normal.woff?url";
import plexSerifItalicUrl from "@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-400-italic.woff?url";
import plexSerifBoldUrl from "@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-600-normal.woff?url";
import plexSansUrl from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url";
import plexSansBoldUrl from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url";
import groteskUrl from "@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff?url";
import { woffToSfnt } from "./woff";
import type { FontFile } from "./bibleThemes";

const fromDataUri = (uri: string) => Uint8Array.from(atob(uri.slice(uri.indexOf(",") + 1)), (c) => c.charCodeAt(0));

const SOURCES: Record<FontFile, { inline: string } | { url: string }> = {
  crimson: { inline: crimsonData },
  crimsonItalic: { inline: crimsonItalicData },
  crimsonBold: { inline: crimsonBoldData },
  plexSerif: { url: plexSerifUrl },
  plexSerifItalic: { url: plexSerifItalicUrl },
  plexSerifBold: { url: plexSerifBoldUrl },
  plexSans: { url: plexSansUrl },
  plexSansBold: { url: plexSansBoldUrl },
  grotesk: { url: groteskUrl },
};

const cache = new Map<FontFile, Promise<Uint8Array>>();
/** Fichier TrueType d'une police (sfnt), lu une fois par session. */
export function fontBytes(file: FontFile): Promise<Uint8Array> {
  let p = cache.get(file);
  if (!p) {
    const src = SOURCES[file];
    p =
      "inline" in src
        ? Promise.resolve(fromDataUri(src.inline))
        : fetch(src.url).then((r) => {
            if (!r.ok) throw new Error(`police ${file}`);
            return r.arrayBuffer().then((b) => woffToSfnt(new Uint8Array(b)));
          });
    p.catch(() => cache.delete(file));
    cache.set(file, p);
  }
  return p;
}

