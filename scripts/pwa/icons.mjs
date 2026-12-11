// Icônes de la version web (#224), dessinées depuis src-tauri/icons/icon.svg par Chromium (playwright-core) :
//   node scripts/pwa/icons.mjs        (CHROMIUM=<chemin> si le Chromium de playwright-core n'est pas installé)
// À relancer quand l'icône change. Les PNG de src-tauri/icons ne servent pas : icon.png y est coupé en bas.
// icon-maskable-512.png : carré plein, le système (Android, ChromeOS) découpe lui-même sa forme ; le dessin tient
// dans la zone sûre (cercle de 40 % du côté autour du centre).

import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const svg = readFileSync(here("../../src-tauri/icons/icon.svg"), "utf8");
const maskable = svg.replace(/<rect width="1024" height="1024" rx="230"/, '<rect width="1024" height="1024"');
if (maskable === svg) throw new Error("icon.svg a changé : le fond arrondi n'a pas été trouvé");

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const page = await browser.newPage();
for (const [name, source, size] of [["icon-192", svg, 192], ["icon-512", svg, 512], ["icon-maskable-512", maskable, 512]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${source.replace("<svg ", `<svg style="display:block;width:${size}px;height:${size}px" `)}</body></html>`);
  await page.screenshot({ path: here(`${name}.png`), omitBackground: true });
}
await browser.close();
