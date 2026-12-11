// Version web installable (#224) : inscription du service worker (scripts/pwa/sw.js), nouvelle version prête à
// recharger, et fichiers ouverts avec MondoWrite depuis le système (app Fichiers de ChromeOS, `file_handlers` du
// manifeste). Seulement dans la version web publiée (`npm run build:web`), jamais dans l'app ni en développement.

import { create } from "zustand";

interface PwaState {
  /** Une nouvelle version est installée et attend : l'auteur choisit quand recharger. */
  updateReady: boolean;
  /** Fichiers ouverts avec MondoWrite depuis le système, en attente du geste de l'auteur (import). */
  launched: { name: string; data: Uint8Array }[];
}

export const usePwa = create<PwaState>(() => ({ updateReady: false, launched: [] }));

let waiting: ServiceWorker | null = null;

/** Recharge sur la nouvelle version, après avoir enregistré (`save`, fourni par l'appelant). */
export async function applyUpdate(save: () => Promise<void>) {
  await save().catch((err) => console.error(err));
  if (!waiting) {
    location.reload();
    return;
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  waiting.postMessage("skip-waiting");
}

export const dismissUpdate = () => usePwa.setState({ updateReady: false });

/** Premier fichier ouvert depuis le système, retiré de la file. */
export function takeLaunched(): { name: string; data: Uint8Array } | null {
  const [first, ...rest] = usePwa.getState().launched;
  usePwa.setState({ launched: rest });
  return first ?? null;
}

interface LaunchParams {
  files?: { getFile(): Promise<File> }[];
}
type LaunchWindow = Window & { launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void } };

function watchLaunches() {
  const queue = (window as LaunchWindow).launchQueue;
  queue?.setConsumer(async (params) => {
    const files: { name: string; data: Uint8Array }[] = [];
    for (const handle of params.files ?? []) {
      try {
        const file = await handle.getFile();
        files.push({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
      } catch (err) {
        console.error(err);
      }
    }
    // L'import crée un projet, ce qui peut demander un dossier : il attend un clic de l'auteur (bandeau).
    if (files.length > 0) usePwa.setState((s) => ({ launched: [...s.launched, ...files] }));
  });
}

export async function startPwa() {
  watchLaunches();
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    const offer = (worker: ServiceWorker | null) => {
      // Une version attend seulement s'il y en a déjà une qui sert la page (sinon c'est la première installation).
      if (!worker || !navigator.serviceWorker.controller) return;
      waiting = worker;
      usePwa.setState({ updateReady: true });
    };
    offer(registration.waiting);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      worker?.addEventListener("statechange", () => {
        if (worker.state === "installed") offer(worker);
      });
    });
    // Le reste du code entre dans le cache, quand la page est au calme (à la première visite, une fois le service
    // worker installé : `ready`).
    void navigator.serviceWorker.ready.then((ready) => {
      const warm = () => ready.active?.postMessage("warm");
      if ("requestIdleCallback" in window) requestIdleCallback(warm, { timeout: 10000 });
      else setTimeout(warm, 5000);
    });
    // Onglet gardé ouvert longtemps : on regarde de temps en temps s'il y a une nouvelle version.
    setInterval(() => void registration.update().catch(() => {}), 60 * 60 * 1000);
  } catch (err) {
    console.error(err);
  }
}
