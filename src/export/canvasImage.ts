// Image du canevas (PNG) et PDF qui la porte, standard (A4) ou grand format (A1). Chargé à la demande :
// html-to-image et pdf-lib n'entrent pas dans le paquet de démarrage.
//
// On dessine le calque des cartes et des fils de React Flow (`.react-flow__viewport`) à l'échelle voulue,
// sans la mini-carte ni les boutons. Les images des cartes sont des adresses `blob:` que html-to-image
// ne peut pas relire dans l'app de bureau (la CSP refuse `blob:` dans connect-src) : elles passent en
// `data:` le temps de la capture, puis reprennent leur adresse.

import { toSvg } from "html-to-image";
import { imageSize, MOBILE_LIMITS, type Box, type ImageQuality } from "./canvas";
import { isMobileOS } from "../platform";
import { usedFontCss } from "./canvasFonts";

const PADDING = 40;
/** Côté le plus long d'une image de carte copiée pour la capture : plus serait perdu à l'échelle de l'export. */
const INLINE_MAX_SIDE = 1600;
const INLINE_MAX_SIDE_MOBILE = 1024;

/** Rend la mémoire d'un canvas tout de suite (WebKit d'iOS la compte jusqu'au ramasse-miettes). */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Remplace les images `blob:` du calque par des `data:` ; rend de quoi tout remettre. Chaque image est réduite
 * (`maxSide`) : copiée en pleine taille, une galerie d'images générées dépassait la mémoire des canvas d'iOS.
 */
async function inlineBlobImages(root: HTMLElement, maxSide: number): Promise<() => void> {
  const cache = new Map<string, string>();
  const swapped: [HTMLImageElement, string][] = [];
  for (const img of root.querySelectorAll("img")) {
    const src = img.getAttribute("src") ?? "";
    if (!src.startsWith("blob:")) continue;
    if (!cache.has(src)) {
      await img.decode().catch(() => undefined);
      const w = img.naturalWidth || 1;
      const h = img.naturalHeight || 1;
      const fit = Math.min(1, maxSide / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * fit));
      canvas.height = Math.max(1, Math.round(h * fit));
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      cache.set(src, canvas.toDataURL("image/jpeg", 0.9));
      releaseCanvas(canvas);
    }
    const data = cache.get(src);
    if (!data) continue;
    swapped.push([img, src]);
    img.setAttribute("src", data);
  }
  await Promise.all(swapped.map(([img]) => img.decode().catch(() => undefined)));
  return () => swapped.forEach(([img, src]) => img.setAttribute("src", src));
}

/**
 * Le temps de la capture, les textes indicatifs disparaissent (« Écris… », « Titre (facultatif) ») : l'image
 * montre ce que l'auteur a écrit, pas l'interface. Les cartes gardent leur taille (les fils en dépendent).
 */
function hidePlaceholders(root: HTMLElement): () => void {
  root.classList.add("is-capturing");
  const titles = [...root.querySelectorAll<HTMLTextAreaElement>("textarea[placeholder]")].filter((el) => !el.value);
  const saved = titles.map((el) => el.getAttribute("placeholder") ?? "");
  titles.forEach((el) => el.removeAttribute("placeholder"));
  return () => {
    root.classList.remove("is-capturing");
    titles.forEach((el, i) => el.setAttribute("placeholder", saved[i]));
  };
}

/** Fond du canevas, tel qu'il est affiché (clair ou sombre). */
function background(viewport: HTMLElement): string {
  for (let el: HTMLElement | null = viewport; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && color !== "transparent" && !/rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return getComputedStyle(document.body).backgroundColor || "#ffffff";
}

/**
 * Le canevas entier dessiné dans un canvas : `bounds` en unités du canevas (cartes et cadres), `boxes` la place
 * de chaque carte et de chaque cadre par identifiant. Seules les polices employées sont embarquées
 * (`usedFontCss`). iPhone et iPad : taille plafonnée (`MOBILE_LIMITS`), images plus réduites, et un second essai
 * deux fois plus petit si le premier échoue.
 */
export async function renderCanvas(viewport: HTMLElement, bounds: Box, quality: ImageQuality, boxes: Map<string, Box>): Promise<HTMLCanvasElement> {
  const mobile = isMobileOS();
  const cap = mobile ? MOBILE_LIMITS : null;
  // D'un seul tenant d'abord (rapide) ; si le navigateur refuse l'image (WebKit), par morceaux.
  try {
    return await drawCanvas(viewport, bounds, quality, boxes, cap, mobile, Infinity);
  } catch (err) {
    console.warn(err);
  }
  try {
    return await drawCanvas(viewport, bounds, quality, boxes, cap, mobile, TILE);
  } catch (err) {
    if (!mobile) throw err;
    console.error(err);
    const smaller = { maxSide: MOBILE_LIMITS.maxSide, maxArea: MOBILE_LIMITS.maxArea / 2 };
    return drawCanvas(viewport, bounds, quality, boxes, smaller, true, TILE);
  }
}

/** Attente au plus pour charger un morceau. */
const LOAD_TIMEOUT_MS = 20_000;

/** Côté d'un morceau de l'image, en pixels (voir `drawCanvas`). */
const TILE = 768;

/** Morceaux d'une image de `width` × `height` pixels, de `tile` pixels au plus de côté. */
export function tiles(width: number, height: number, tile = TILE): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < height; y += tile) for (let x = 0; x < width; x += tile) out.push({ x, y, w: Math.min(tile, width - x), h: Math.min(tile, height - y) });
  return out;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Dessin par morceaux. html-to-image fait du calque une image SVG où chaque élément porte tous ses styles
 * calculés : plus de 10 Mo pour un canevas moyen, chargés en adresse `data:` que WebKit (app Mac, iPad)
 * refusait : « Not allowed to load local resource: data:image/svg+xml… » (décembre 2026). Chaque morceau ne
 * garde que les cartes et cadres qui le touchent (`filter`), puis est posé à sa place dans le canvas final.
 * `tileSize` infini : un seul morceau, comme avant (Chromium l'accepte, et c'est plusieurs fois plus rapide).
 */
async function drawCanvas(
  viewport: HTMLElement,
  bounds: Box,
  quality: ImageQuality,
  boxes: Map<string, Box>,
  cap: { maxSide: number; maxArea: number } | null,
  mobile: boolean,
  tileSize: number,
): Promise<HTMLCanvasElement> {
  const { width, height, scale } = imageSize(bounds, quality, PADDING, cap ?? undefined);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  // Un canvas que WebKit n'a pas pu allouer n'a pas de contexte.
  if (!ctx || canvas.width === 0 || canvas.height === 0) throw new Error("canvas vide");
  const restore = await inlineBlobImages(viewport, mobile ? INLINE_MAX_SIDE_MOBILE : INLINE_MAX_SIDE);
  const reveal = hidePlaceholders(viewport);
  try {
    // Seules les polices que le canevas emploie (canvasFonts.ts) : toutes, l'image était trop lourde pour WebKit.
    const fontEmbedCSS = await usedFontCss(viewport).catch((err) => {
      console.warn(err);
      return "";
    });
    const bg = background(viewport);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    // Pixels de l'image → unités du canevas.
    const toCanvasUnits = (px: number) => px / scale;
    const originX = bounds.x - PADDING;
    const originY = bounds.y - PADDING;
    for (const t of tiles(width, height, tileSize)) {
      const area: Box = { x: originX + toCanvasUnits(t.x), y: originY + toCanvasUnits(t.y), width: toCanvasUnits(t.w), height: toCanvasUnits(t.h) };
      const svg = await toSvg(viewport, {
        fontEmbedCSS,
        width: t.w,
        height: t.h,
        pixelRatio: 1,
        style: {
          width: `${t.w}px`,
          height: `${t.h}px`,
          transform: `translate(${-area.x * scale}px, ${-area.y * scale}px) scale(${scale})`,
          transformOrigin: "0 0",
        },
        filter: (node) => {
          if (!(node instanceof HTMLElement)) return true;
          // Ni points d'accroche, ni poignées : seulement ce qu'on lit.
          if (node.classList.contains("react-flow__handle") || node.classList.contains("react-flow__resize-control")) return false;
          // Une carte ou un cadre qui ne touche pas ce morceau n'y entre pas.
          if (node.classList.contains("react-flow__node")) {
            const box = boxes.get(node.dataset.id ?? "");
            return !box || overlaps(box, area);
          }
          return true;
        },
      });
      await drawSvg(ctx, svg, t.x, t.y, t.w, t.h);
    }
    return canvas;
  } catch (err) {
    releaseCanvas(canvas);
    throw err;
  } finally {
    reveal();
    restore();
  }
}

/** Texte en base64, par morceaux (btoa refuse les caractères hors Latin-1 et les très longues chaînes). */
function base64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/**
 * Adresse `data:` du SVG en base64, plus courte que l'encodage d'URL de html-to-image. Les propriétés
 * personnalisées ne sont pas retirées : essayé, certaines couleurs (intrigues) changeaient dans l'image.
 */
export function lighterSvgUrl(svgDataUrl: string): string {
  const comma = svgDataUrl.indexOf(",");
  const text = svgDataUrl.slice(0, comma).includes(";base64") ? atob(svgDataUrl.slice(comma + 1)) : decodeURIComponent(svgDataUrl.slice(comma + 1));
  return `data:image/svg+xml;base64,${base64(text)}`;
}

/** Pose un morceau SVG de html-to-image (adresse `data:`) dans le canvas, à sa place. */
async function drawSvg(ctx: CanvasRenderingContext2D, svgDataUrl: string, x: number, y: number, w: number, h: number): Promise<void> {
  const img = new Image();
  img.width = w;
  img.height = h;
  await new Promise<void>((resolve, reject) => {
    // Une image que le navigateur ne charge ni ne refuse ne doit pas bloquer l'export.
    const timer = setTimeout(() => reject(new Error("morceau du canevas trop long à charger")), LOAD_TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("morceau du canevas illisible"));
    };
    img.src = lighterSvgUrl(svgDataUrl);
  });
  await img.decode().catch(() => undefined);
  // WebKit décode les images contenues dans le SVG après coup : un premier dessin les laisserait vides.
  await new Promise((r) => setTimeout(r, 60));
  ctx.drawImage(img, x, y, w, h);
}

const toBytes = async (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Uint8Array(await (await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("canvas vide"))), type, quality))).arrayBuffer());

export const canvasPng = (canvas: HTMLCanvasElement) => toBytes(canvas, "image/png");

/** Pages en points : A4 pour le PDF standard, A1 pour le grand format ; orientation selon l'image. */
const PAGES: Record<ImageQuality, { long: number; short: number; margin: number }> = {
  standard: { long: 841.89, short: 595.28, margin: 24 },
  large: { long: 2383.94, short: 1683.78, margin: 48 },
};

/** PDF d'une page qui porte l'image du canevas, centrée et entière. */
export async function canvasPdf(canvas: HTMLCanvasElement, quality: ImageQuality, title: string): Promise<Uint8Array> {
  const { PDFDocument } = await import("pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator("MondoWrite");
  // JPEG : bien plus léger qu'un PNG pour un grand tableau, et sans perte visible au format standard.
  const image = await pdf.embedJpg(await toBytes(canvas, "image/jpeg", quality === "large" ? 0.92 : 0.85));
  const { long, short, margin } = PAGES[quality];
  const landscape = canvas.width >= canvas.height;
  const [pw, ph] = landscape ? [long, short] : [short, long];
  const fit = Math.min((pw - margin * 2) / image.width, (ph - margin * 2) / image.height);
  const w = image.width * fit;
  const h = image.height * fit;
  pdf.addPage([pw, ph]).drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
  return pdf.save();
}
