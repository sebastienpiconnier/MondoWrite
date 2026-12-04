// Polices de l'image du canevas : seulement celles que le canevas emploie vraiment.
//
// html-to-image 1.11.11 embarque dans l'image toutes les polices déclarées par les feuilles de style de l'app
// (chaque graisse, chaque alphabet de Fontsource : plusieurs dizaines de Mo). Chromium s'en accommode ; WebKit
// (app Mac, iPad, iPhone) refusait de charger une image aussi lourde et l'export PNG et PDF échouait
// (décembre 2026). On lui passe donc nous-mêmes `fontEmbedCSS` : les @font-face des familles, graisses et styles
// relevés sur les éléments du canevas, alphabet latin seulement, fichiers convertis en `data:`.

/** Nom de famille comparable : premier nom de la liste, sans guillemets, en minuscules. */
export function familyKey(fontFamily: string): string {
  return (fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
}

/** Graisse d'un style calculé (« bold » et « normal » compris) en nombre. */
export function weightOf(value: string): number {
  if (value === "bold") return 700;
  if (value === "normal" || value === "") return 400;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : 400;
}

/** Une déclaration `font-weight` d'un @font-face (« 400 », « bold », « 100 900 ») couvre-t-elle la graisse `w` ? */
export function weightMatches(declared: string, w: number): boolean {
  const parts = declared.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return true;
  const lo = weightOf(parts[0]);
  const hi = parts.length > 1 ? weightOf(parts[1]) : lo;
  return w >= lo && w <= hi;
}

/** Style normalisé : « normal » ou « italic » (oblique compté comme italique). */
export const styleKey = (value: string): "normal" | "italic" => (/italic|oblique/.test(value) ? "italic" : "normal");

/**
 * Un `unicode-range` couvre-t-il le latin de base (la lettre A) ? Vide : toute la police. Les sous-ensembles
 * cyrillique, grec ou vietnamien de Fontsource ne servent pas au texte de l'auteur, latin-ext presque jamais.
 */
export function coversLatin(range: string): boolean {
  if (!range.trim()) return true;
  return range.split(",").some((part) => {
    const m = /U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/i.exec(part.trim());
    if (!m) return false;
    const lo = Number.parseInt(m[1].replace(/\?/g, "0"), 16);
    const hi = m[2] ? Number.parseInt(m[2], 16) : Number.parseInt(m[1].replace(/\?/g, "F"), 16);
    return lo <= 0x41 && hi >= 0x41;
  });
}

type Used = { families: Set<string>; faces: Set<string> };

/** Familles, et triplets famille, graisse, style, employés par le calque à dessiner. */
function usedFaces(root: HTMLElement): Used {
  const families = new Set<string>();
  const faces = new Set<string>();
  for (const el of [root, ...root.querySelectorAll<HTMLElement>("*")]) {
    const cs = getComputedStyle(el);
    const family = familyKey(cs.fontFamily);
    if (!family) continue;
    families.add(family);
    faces.add(`${family}|${weightOf(cs.fontWeight)}|${styleKey(cs.fontStyle)}`);
  }
  return { families, faces };
}

/** Le @font-face sert-il à un des triplets relevés ? */
function ruleIsUsed(rule: CSSFontFaceRule, used: Used): boolean {
  const family = familyKey(rule.style.getPropertyValue("font-family"));
  if (!used.families.has(family)) return false;
  if (!coversLatin(rule.style.getPropertyValue("unicode-range"))) return false;
  const declaredWeight = rule.style.getPropertyValue("font-weight");
  const declaredStyle = styleKey(rule.style.getPropertyValue("font-style"));
  for (const face of used.faces) {
    const [f, w, s] = face.split("|");
    if (f === family && s === declaredStyle && weightMatches(declaredWeight, Number(w))) return true;
  }
  return false;
}

const dataUrlCache = new Map<string, Promise<string>>();

/** Fichier de police lu et converti en `data:` (gardé pour la séance : un second export ne relit rien). */
function toDataUrl(url: string): Promise<string> {
  let cached = dataUrlCache.get(url);
  if (!cached) {
    cached = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`police ${r.status}`);
        return r.blob();
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      );
    cached.catch(() => dataUrlCache.delete(url));
    dataUrlCache.set(url, cached);
  }
  return cached;
}

/** CSS des seules polices du calque, fichiers en `data:`. Une police illisible est laissée de côté. */
export async function usedFontCss(root: HTMLElement): Promise<string> {
  const used = usedFaces(root);
  const out: Promise<string>[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // feuille d'une autre origine : illisible, et sans police de l'app
    }
    const base = sheet.href ?? document.baseURI;
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule) || !ruleIsUsed(rule, used)) continue;
      const css = rule.cssText;
      const urls = [...css.matchAll(/url\((["']?)([^"')]+)\1\)/g)].map((m) => m[2]).filter((u) => !u.startsWith("data:"));
      out.push(
        Promise.all(urls.map(async (u) => [u, await toDataUrl(new URL(u, base).href)] as const))
          .then((pairs) => pairs.reduce((text, [u, data]) => text.split(u).join(data), css))
          .catch((err) => {
            console.warn(err);
            return "";
          }),
      );
    }
  }
  return (await Promise.all(out)).filter(Boolean).join("\n");
}
