// Service worker de la version web (#224), complété à la construction par scripts/pwa/plugin.mjs (`npm run build:web`).
// Hors ligne : l'application (jamais les projets, qui sont dans un dossier ou dans IndexedDB) est gardée dans un cache
// propre à chaque version. Une nouvelle version s'installe en arrière-plan et attend : la page propose de recharger,
// jamais d'elle-même (l'auteur peut être en train d'écrire).

const VERSION = __VERSION__;
/** Ce qu'il faut pour ouvrir l'app hors ligne : la page, son code de démarrage, sa feuille de style, ses polices. */
const SHELL = __SHELL__;
/** Le reste du code (exports, import, langues…), mis en cache quand la page le demande, au calme. */
const LATER = __LATER__;
const CACHE = `mondowrite-${VERSION}`;
const PREFIX = "mondowrite-";

const url = (path) => new URL(path, self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL.map(url));
      // Première installation : rien n'attend, la page est prise en charge tout de suite.
      if (!self.registration.active) await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") void self.skipWaiting();
  if (event.data === "warm") event.waitUntil?.(warm());
});

/** Met en cache le reste du code, un fichier après l'autre, sans gêner la page. */
async function warm() {
  const cache = await caches.open(CACHE);
  for (const path of LATER) {
    const href = url(path);
    if (await cache.match(href)) continue;
    try {
      const response = await fetch(href);
      if (response.ok) await cache.put(href, response);
    } catch {
      return; // Hors ligne : on reprendra au prochain lancement.
    }
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const target = new URL(request.url);
  // Seulement l'application elle-même : jamais les services en ligne (IA, LanguageTool, photos…).
  if (target.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // La page de cette version, pour qu'elle corresponde toujours au code en cache.
    event.respondWith((async () => (await caches.match(url("index.html"), { cacheName: CACHE })) ?? fetch(request))());
    return;
  }
  event.respondWith(
    (async () => {
      const cached = await caches.match(request, { cacheName: CACHE });
      if (cached) return cached;
      const response = await fetch(request);
      // Fichiers de assets/ : leur nom change avec leur contenu, on peut les garder tels quels.
      if (response.ok && target.pathname.includes("/assets/")) {
        const copy = response.clone();
        void caches.open(CACHE).then((cache) => cache.put(request, copy));
      }
      return response;
    })(),
  );
});
