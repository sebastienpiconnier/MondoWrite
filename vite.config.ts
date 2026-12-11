import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
// Version web installable (#224) : manifeste, icônes et service worker, seulement avec `--mode web`.
import pwa from "./scripts/pwa/plugin.mjs";

// Défini par `tauri ios dev` / `tauri android dev` pour un appareil réel.
const host = process.env.TAURI_DEV_HOST;

// Configuration compatible avec Tauri : port fixe, pas d'écran effacé.
// Version web publiée sous https://mondowrite.app/app/ (#225) : même site que les exemples et le modèle d'agrandissement,
// donc sans en-tête CORS à poser. `npm run dev:web` reste servi à la racine.
export const WEB_BASE = "/app/";

export default defineConfig(({ command, mode, isPreview }) => ({
  // `vite preview --mode web` sert la version construite : même adresse qu'une fois publiée.
  base: mode === "web" && (command === "build" || isPreview) ? WEB_BASE : "/",
  plugins: [react(), pwa()],
  resolve: {
    alias: {
      // Agrandisseur (#78, lot 4) : onnxruntime-web sans son moteur WebAssembly (29 Mo), téléchargé à la demande
      // depuis mondowrite.app (src/upscaler.ts) au lieu d'entrer dans l'installeur.
      "ort-webgpu-extern": fileURLToPath(new URL("./node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? { protocol: "ws", host, port: 1421 }
      : undefined,
    // Ne pas surveiller la partie Rust : ses fichiers de compilation sont verrouillés
    // pendant le build (erreurs EBUSY sous Windows) et Tauri gère lui-même ce dossier.
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  test: {
    // Toutes les langues inscrites avant chaque fichier de tests (dans l'app, chargées à la demande).
    setupFiles: ["./src/i18n/testSetup.ts"],
    // `npm run coverage` : le parseur Fountain doit rester couvert à 90 % au moins.
    coverage: {
      include: ["src/screenplay/**/*.ts"],
      exclude: ["**/__tests__/**"],
      reporter: ["text"],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
}));
