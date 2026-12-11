# Version web (lot « Version web », #222 à #228)

> **Statut : #222 fait (décembre 2026) ; #223 à #228 à faire.**

Utiliser MondoWrite dans un navigateur, notamment sur Chromebook, **en complément** des versions installées (jamais en remplacement). Le détail de chaque étape est dans son issue.

| Issue | Sujet | État |
|---|---|---|
| #222 | Vrai dossier de projet dans Chrome, Edge, ChromeOS (`storage/webFolder.ts`) | fait |
| #223 | Stockage interne (IndexedDB) pour Safari et Firefox | à faire |
| #224 | Application installable (PWA), hors ligne, mises à jour | à faire |
| #225 | Hébergement statique et publication avec chaque version | à faire |
| #226 | Fonctions selon la plateforme (`capabilities.ts`) | à faire |
| #227 | Services en ligne (CORS) et dossier Google Drive sur ChromeOS | à faire |
| #228 | Site et guide | à faire |

## Décisions

- Construction à part : `npm run dev:web`, `npm run build:web` (`vite --mode web`, `.env.web` pose `VITE_WEB=1`). `npm run dev` reste la démo localStorage, pour les tests de bout en bout.
- Même format de projet que l'app installée : le même dossier s'ouvre des deux côtés.
- Pas de relais en ligne : la lecture automatique des liens est désactivée sur le web (#226).
- Synchronisation Google Drive directe : hors de ce lot.

## #222 : dossier du projet

- [x] `makeWebFolderStorage` : choix du dossier (`showDirectoryPicker`, même dossier = même projet par `isSameEntry`), poignées dans IndexedDB, lecture et écriture du format, médias, versions des scènes, copies Markdown, verrous, suppression de ce que MondoWrite a écrit seulement
- [x] Accès redemandé au lancement suivant : sur le clic du projet, sinon erreur `access` et « Réessayer » à l'accueil (textes fr, en)
- [x] Changements faits ailleurs : dates des fichiers relues (onglet visible, retour sur l'onglet, 15 s), écritures de l'app ignorées
- [x] Export par « Enregistrer sous » du navigateur (`showSaveFilePicker`), téléchargement sinon
- [x] Tests (`storage-web-folder.test.ts`, dossier simulé) ; essai dans Chromium avec un dossier du stockage privé : création, carte, rechargement, réouverture
- [ ] À essayer à la main : vrai sélecteur sur Chrome (Windows, macOS) et sur un Chromebook, demande d'accès après redémarrage du navigateur
