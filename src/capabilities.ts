// Ce que la plateforme permet (#226), en un seul endroit : l'app installée (Tauri) ou la version web. Règle du projet :
// on adapte selon les capacités, jamais selon le nom du système, et une fonction impossible ici n'a pas de bouton qui ne
// mène à rien : elle est masquée, avec une phrase qui dit où la trouver.

import { isMobileOS, isTauri } from "./platform";

/** Assistant IA par MCP (Claude Desktop) : il lance l'exécutable de l'app, donc seulement l'app pour ordinateur. */
export const canUseAssistant = () => isTauri() && !isMobileOS();

/**
 * Lire une page web (titre, auteur, image du site d'une carte Lien) : le navigateur refuse de lire un autre site
 * (CORS) ; seule l'app passe par son propre client réseau.
 */
export const canReadPages = () => isTauri();

/** Version web (navigateur), où certaines fonctions renvoient à l'app installée. */
export const inBrowser = () => !isTauri();

/** Page de téléchargement de l'app pour Mac, Windows et Linux. */
export const DOWNLOAD_URL = "https://mondowrite.app";
