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
export async function renderCanvas(
  viewport: HTMLElement,
  bounds: Box,
  quality: ImageQuality,
  boxes: Map<string, Box>,
  onProgress: (part: number) => void = () => {},
): Promise<HTMLCanvasElement> {
  const mobile = isMobileOS();
  if (!mobile) return drawCanvas(viewport, bounds, quality, boxes, null, false, onProgress);
  try {
    return await drawCanvas(viewport, bounds, quality, boxes, MOBILE_LIMITS, true, onProgress);
  } catch (err) {
    console.error(err);
    const smaller = { maxSide: MOBILE_LIMITS.maxSide, maxArea: MOBILE_LIMITS.maxArea / 2 };
    return drawCanvas(viewport, bounds, quality, boxes, smaller, true, onProgress);
  }
}

/** Attente au plus pour charger une image SVG. */
const LOAD_TIMEOUT_MS = 20_000;

/** Côté d'un morceau de l'image au premier essai, en pixels (voir `drawTiles`). */
const TILE = 1536;

/** Part de l'avancement donnée à la copie du calque, pour l'indicateur de l'export. */
const COPY_SHARE = 0.3;

/** Plus petit morceau : en deçà, on renonce. */
const MIN_TILE = 192;

/**
 * Plus courte adresse `data:` refusée pendant cette séance (WebKit) : une plus longue est découpée sans essai,
 * ce qui évite de perdre chaque fois le temps d'un refus.
 */
let refusedLength = Infinity;

/** Morceaux d'une image de `width` × `height` pixels, de `tile` pixels au plus de côté. */
export function tiles(width: number, height: number, tile = TILE): { x: number; y: number; w: number; h: number }[] {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < height; y += tile) for (let x = 0; x < width; x += tile) out.push({ x, y, w: Math.min(tile, width - x), h: Math.min(tile, height - y) });
  return out;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * html-to-image fait du calque une image SVG où chaque élément porte tous ses styles calculés : plus de 10 Mo
 * pour un canevas moyen, que WebKit (app Mac, iPad) refuse de charger en adresse `data:` (« Not allowed to load
 * local resource: data:image/svg+xml… », décembre 2026). Le calque est copié une seule fois ; si le navigateur
 * refuse l'image entière, cette même copie est découpée en morceaux (`drawTiles`), chacun ne gardant que les
 * cartes et cadres qui le touchent. Recopier le calque pour chaque morceau prenait plus de dix secondes.
 */
async function drawCanvas(
  viewport: HTMLElement,
  bounds: Box,
  quality: ImageQuality,
  boxes: Map<string, Box>,
  cap: { maxSide: number; maxArea: number } | null,
  mobile: boolean,
  onProgress: (part: number) => void,
): Promise<HTMLCanvasElement> {
  onProgress(0);
  const { width, height, scale } = imageSize(bounds, quality, PADDING, cap ?? undefined);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  // Un canvas que WebKit n'a pas pu allouer n'a pas de contexte.
  if (!ctx || canvas.width === 0 || canvas.height === 0) throw new Error("canvas vide");
  const restore = await inlineBlobImages(viewport, mobile ? INLINE_MAX_SIDE_MOBILE : INLINE_MAX_SIDE);
  const reveal = hidePlaceholders(viewport);
  let svgUrl: string;
  const bg = background(viewport);
  try {
    // Seules les polices que le canevas emploie (canvasFonts.ts) : toutes, l'image était trop lourde pour WebKit.
    const fontEmbedCSS = await usedFontCss(viewport).catch((err) => {
      console.warn(err);
      return "";
    });
    svgUrl = await toSvg(viewport, {
      fontEmbedCSS,
      width,
      height,
      pixelRatio: 1,
      style: {
        width: `${width}px`,
        height: `${height}px`,
        transform: `translate(${(PADDING - bounds.x) * scale}px, ${(PADDING - bounds.y) * scale}px) scale(${scale})`,
        transformOrigin: "0 0",
      },
      // Ni points d'accroche, ni poignées : seulement ce qu'on lit.
      filter: (node) => !(node instanceof HTMLElement && (node.classList.contains("react-flow__handle") || node.classList.contains("react-flow__resize-control"))),
    });
  } catch (err) {
    releaseCanvas(canvas);
    throw err;
  } finally {
    reveal();
    restore();
  }
  try {
    // La copie du calque est faite : environ un tiers du travail.
    onProgress(COPY_SHARE);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    const text = svgText(svgUrl);
    const whole = await svgDataUrl(text);
    if (whole.length < refusedLength) {
      try {
        await drawSvg(ctx, whole, 0, 0, width, height);
        onProgress(1);
        return canvas;
      } catch (err) {
        console.warn(err);
        refusedLength = whole.length;
        ctx.fillRect(0, 0, width, height);
      }
    }
    let drawn = 0;
    await drawTiles(ctx, text, { width, height, scale, originX: bounds.x - PADDING, originY: bounds.y - PADDING }, boxes, (pixels) => {
      drawn += pixels;
      onProgress(COPY_SHARE + (1 - COPY_SHARE) * Math.min(1, drawn / (width * height)));
    });
    return canvas;
  } catch (err) {
    releaseCanvas(canvas);
    throw err;
  }
}

type Frame = { width: number; height: number; scale: number; originX: number; originY: number };

/**
 * Découpe la copie SVG du calque en morceaux de `TILE` pixels au plus et les pose un à un ; un morceau refusé est coupé en quatre. Pour chaque morceau : taille et
 * cadrage de l'image changés, cartes et cadres qui ne le touchent pas retirés le temps de l'écrire.
 */
async function drawTiles(ctx: CanvasRenderingContext2D, text: string, frame: Frame, boxes: Map<string, Box>, onDrawn: (pixels: number) => void): Promise<void> {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("image du canevas illisible");
  const svg = doc.documentElement;
  const layer = svg.querySelector<HTMLElement>("foreignObject > *");
  if (!layer?.style) throw new Error("image du canevas illisible");
  const nodes = Array.from(svg.querySelectorAll<HTMLElement>(".react-flow__node")).map((el) => ({
    el,
    parent: el.parentNode as Node,
    box: boxes.get(el.getAttribute("data-id") ?? ""),
  }));
  const serializer = new XMLSerializer();
  const all = () => {
    for (const n of nodes) n.el.remove();
    for (const n of nodes) n.parent.appendChild(n.el);
  };
  // Un morceau : posé s'il passe, sinon coupé en quatre (WebKit n'annonce pas sa limite).
  const draw = async (t: { x: number; y: number; w: number; h: number }): Promise<void> => {
    const area: Box = { x: frame.originX + t.x / frame.scale, y: frame.originY + t.y / frame.scale, width: t.w / frame.scale, height: t.h / frame.scale };
    svg.setAttribute("width", String(t.w));
    svg.setAttribute("height", String(t.h));
    svg.setAttribute("viewBox", `0 0 ${t.w} ${t.h}`);
    layer.style.width = `${t.w}px`;
    layer.style.height = `${t.h}px`;
    layer.style.transform = `translate(${-area.x * frame.scale}px, ${-area.y * frame.scale}px) scale(${frame.scale})`;
    for (const n of nodes) if (n.box && !overlaps(n.box, area)) n.el.remove();
    const xml = serializer.serializeToString(svg);
    all();
    const url = await svgDataUrl(xml);
    if (url.length < refusedLength) {
      try {
        await drawSvg(ctx, url, t.x, t.y, t.w, t.h);
        onDrawn(t.w * t.h);
        return;
      } catch (err) {
        if (Math.max(t.w, t.h) <= MIN_TILE) throw err;
        refusedLength = Math.min(refusedLength, url.length);
      }
    } else if (Math.max(t.w, t.h) <= MIN_TILE) throw new Error("image du canevas trop lourde");
    const hw = Math.ceil(t.w / 2);
    const hh = Math.ceil(t.h / 2);
    for (const part of [
      { x: t.x, y: t.y, w: hw, h: hh },
      { x: t.x + hw, y: t.y, w: t.w - hw, h: hh },
      { x: t.x, y: t.y + hh, w: hw, h: t.h - hh },
      { x: t.x + hw, y: t.y + hh, w: t.w - hw, h: t.h - hh },
    ])
      if (part.w > 0 && part.h > 0) await draw(part);
  };
  for (const t of tiles(frame.width, frame.height)) await draw(t);
}

/** Texte du SVG d'une adresse `data:` de html-to-image (encodée pour l'URL, ou en base64). */
function svgText(url: string): string {
  const comma = url.indexOf(",");
  return url.slice(0, comma).includes(";base64") ? new TextDecoder().decode(Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))) : decodeURIComponent(url.slice(comma + 1));
}

/**
 * Adresse `data:` d'un SVG, en base64 : plus courte que l'encodage d'URL de html-to-image. Encodée par le
 * navigateur (`FileReader`) : en JavaScript, plusieurs mégaoctets prenaient près de deux secondes.
 */
const svgDataUrl = (text: string) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;,]*;base64,/, "data:image/svg+xml;base64,"));
    reader.onerror = () => reject(reader.error ?? new Error("image du canevas illisible"));
    reader.readAsDataURL(new Blob([text], { type: "image/svg+xml" }));
  });

/** Pose une image SVG (adresse `data:`) dans le canvas, à sa place. */
async function drawSvg(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, w: number, h: number): Promise<void> {
  const img = new Image();
  img.width = w;
  img.height = h;
  await new Promise<void>((resolve, reject) => {
    // Une image que le navigateur ne charge ni ne refuse ne doit pas bloquer l'export.
    const timer = setTimeout(() => reject(new Error("image du canevas trop longue à charger")), LOAD_TIMEOUT_MS);
    img.onload = () => {
      clearTimeout(timer);
      resolve();
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error("image du canevas illisible"));
    };
    img.src = url;
  });
  await img.decode().catch(() => undefined);
  // WebKit décode les images contenues dans le SVG après coup : un premier dessin les laisserait vides.
  await new Promise((r) => setTimeout(r, 30));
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
