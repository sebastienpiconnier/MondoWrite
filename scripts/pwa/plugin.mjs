// Version web installable (#224) : à la construction en mode web (`npm run build:web`), ajoute le manifeste, les icônes
// et le service worker (scripts/pwa/sw.js), avec la liste des fichiers de cette version. Rien pour l'app Tauri.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => readFileSync(root + path);

const ICONS = ["icon-192.png", "icon-512.png", "icon-maskable-512.png"];

/** Gros fichiers des exemples intégrés (images en base64) : mis en cache seulement si l'auteur ouvre l'exemple. */
const ON_DEMAND = /(exampleMedia|demoMedia)-/;

/** Extensions de fichier qu'un Chromebook peut ouvrir avec MondoWrite (app Fichiers) : celles de l'import. */
export const FILE_HANDLERS = [
  { action: "./", accept: { "application/zip": [".zip"] } },
  { action: "./", accept: { "text/markdown": [".md", ".markdown"], "text/plain": [".txt", ".fountain", ".spmd"] } },
  { action: "./", accept: { "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"], "application/pdf": [".pdf"], "application/xml": [".fdx"] } },
];

export function manifest(version) {
  return {
    name: "MondoWrite",
    short_name: "MondoWrite",
    description: "Application d’écriture pour romanciers et scénaristes · Writing app for novelists and screenwriters",
    lang: "fr",
    id: "./",
    start_url: "./",
    scope: "./",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone"],
    background_color: "#ffffff",
    theme_color: "#ffffff",
    version,
    icons: [
      { src: "icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    file_handlers: FILE_HANDLERS,
    launch_handler: { client_mode: "focus-existing" },
  };
}

/**
 * Listes du service worker : `shell` (page, code chargé au démarrage, feuille de style, polices WOFF2) et `later` (le
 * reste du code). Les polices WOFF (repli des vieux navigateurs) et les exemples intégrés n'y sont pas.
 */
export function cacheLists(bundle) {
  const chunks = Object.values(bundle).filter((f) => f.type === "chunk");
  const shell = new Set(["index.html", "manifest.webmanifest", "favicon.svg", ...ICONS.map((name) => `icons/${name}`)]);
  const visit = (name) => {
    const chunk = bundle[name];
    if (!chunk || shell.has(name)) return;
    shell.add(name);
    for (const css of chunk.viteMetadata?.importedCss ?? []) shell.add(css);
    for (const dep of chunk.imports ?? []) visit(dep);
  };
  for (const chunk of chunks) if (chunk.isEntry) visit(chunk.fileName);
  for (const file of Object.keys(bundle)) if (/\.(css|woff2)$/.test(file)) shell.add(file);
  const later = Object.keys(bundle)
    .filter((file) => /\.(m?js|css|woff2|wasm)$/.test(file) && !shell.has(file) && !ON_DEMAND.test(file))
    .sort();
  return { shell: [...shell], later };
}

/**
 * Apache (hébergement OVH, #225) : la page, le service worker et le manifeste sont toujours revérifiés (sinon une
 * nouvelle version n'est pas vue) ; en-têtes de sécurité. La politique de sécurité ne limite pas encore les connexions
 * (`connect-src`) : les services appelés depuis le navigateur sont recensés dans #227.
 */
export const HTACCESS = `# Version web de MondoWrite, fabriquée par scripts/pwa/plugin.mjs (npm run build:web). Apache.
<IfModule mod_headers.c>
  <FilesMatch "^(index\\.html|sw\\.js|manifest\\.webmanifest)$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
  Header set X-Content-Type-Options "nosniff"
  Header set Referrer-Policy "strict-origin-when-cross-origin"
  Header set Content-Security-Policy "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
</IfModule>
<IfModule mod_mime.c>
  AddType application/manifest+json .webmanifest
  AddType text/javascript .mjs
</IfModule>
DirectoryIndex index.html
`;

/** assets/ : le nom de chaque fichier porte l'empreinte de son contenu, il peut être gardé un an. */
export const ASSETS_HTACCESS = `<IfModule mod_headers.c>
  Header set Cache-Control "public, max-age=31536000, immutable"
</IfModule>
`;

export default function pwa() {
  let web = false;
  let base = "/";
  return {
    name: "mondowrite-pwa",
    enforce: "post",
    configResolved(config) {
      web = config.mode === "web" && config.command === "build";
      base = config.base;
    },
    transformIndexHtml() {
      if (!web) return;
      return [
        { tag: "link", attrs: { rel: "manifest", href: `${base}manifest.webmanifest` }, injectTo: "head" },
        { tag: "meta", attrs: { name: "theme-color", content: "#ffffff", media: "(prefers-color-scheme: light)" }, injectTo: "head" },
        { tag: "meta", attrs: { name: "theme-color", content: "#1d2030", media: "(prefers-color-scheme: dark)" }, injectTo: "head" },
        { tag: "link", attrs: { rel: "apple-touch-icon", href: `${base}icons/icon-192.png` }, injectTo: "head" },
      ];
    },
    generateBundle(_options, bundle) {
      if (!web) return;
      const version = JSON.parse(read("package.json")).version;
      // Dessinées depuis icon.svg par scripts/pwa/icons.mjs (icon.png de src-tauri est coupé en bas).
      for (const name of ICONS) this.emitFile({ type: "asset", fileName: `icons/${name}`, source: read(`scripts/pwa/${name}`) });
      this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: JSON.stringify(manifest(version), null, 2) });
      this.emitFile({ type: "asset", fileName: ".htaccess", source: HTACCESS });
      this.emitFile({ type: "asset", fileName: "assets/.htaccess", source: ASSETS_HTACCESS });
      const { shell, later } = cacheLists(bundle);
      // Le cache change dès qu'un fichier change (leurs noms portent l'empreinte de leur contenu), même à numéro égal.
      const index = bundle["index.html"];
      const stamp = createHash("sha256")
        .update([...shell, ...later].join("\n"))
        .update(index && index.type === "asset" ? String(index.source) : "")
        .digest("hex")
        .slice(0, 10);
      const sw = String(read("scripts/pwa/sw.js"))
        .replace("__VERSION__", JSON.stringify(`${version}-${stamp}`))
        .replace("__SHELL__", JSON.stringify(shell))
        .replace("__LATER__", JSON.stringify(later));
      this.emitFile({ type: "asset", fileName: "sw.js", source: sw });
    },
  };
}
