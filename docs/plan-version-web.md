# Version web (lot « Version web », #222 à #228)

> **Statut : #222 à #226 et #228 faits (décembre 2026) ; #227 : Google Drive sur un Chromebook reste à essayer.**

Utiliser MondoWrite dans un navigateur, notamment sur Chromebook, **en complément** des versions installées (jamais en remplacement). Le détail de chaque étape est dans son issue.

| Issue | Sujet | État |
|---|---|---|
| #222 | Vrai dossier de projet dans Chrome, Edge, ChromeOS (`storage/webFolder.ts`) | fait |
| #223 | Stockage interne (IndexedDB) pour Safari et Firefox (`storage/webLocal.ts`) | fait |
| #224 | Application installable (PWA), hors ligne, mises à jour (`scripts/pwa/`, `src/pwa.ts`) | fait |
| #225 | Hébergement sur OVH (mondowrite.app/app/), publication avec chaque version (`web.yml`) | fait |
| #226 | Fonctions selon la plateforme (`capabilities.ts`) | fait |
| #227 | Services en ligne (CORS) et dossier Google Drive sur ChromeOS (`docs/web.md`) | code prêt, résultats à relever |
| #228 | Site et guide | fait |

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

## #223 : stockage interne

- [x] `makeWebLocalStorage` : projets dans IndexedDB (fichiers texte, images en binaire, versions des scènes), même format qu'ailleurs
- [x] Reprise unique des projets de localStorage (fichiers, images `data:`, versions), sans effacer l'ancien stockage
- [x] `canImportZip` : import et grands exemples proposés ; « Projet complet pour un autre ordinateur » pour sortir un projet
- [x] Accueil : projets gardés dans ce navigateur seulement, rappel après une semaine sans copie exportée, place presque pleine (`copyNotice`) ; `navigator.storage.persist()` demandé
- [x] Tests (`storage-web-local.test.ts`) ; essai dans Chromium privé de l'accès aux dossiers : reprise d'un ancien projet, création, carte, rechargement, réouverture
- [ ] À essayer à la main : Safari (macOS, iPad) et Firefox ; la mention « Dans ce navigateur » dans la liste a été remplacée par le bandeau de l'accueil (tous les projets sont au même endroit)
- [ ] Grands exemples à télécharger : l'appel au site depuis le navigateur est à vérifier (#227)

## #224 : application installable

- [x] Manifeste (nom, icônes 192 et 512 tirées de `src-tauri/icons`, `standalone`, `file_handlers` des formats de l'import), couleur du thème clair et sombre, fabriqués par `scripts/pwa/plugin.mjs` seulement avec `--mode web`
- [x] Service worker : démarrage hors ligne (page, code de lancement, CSS, polices WOFF2), reste du code mis en cache au calme, exemples intégrés seulement à l'ouverture, jamais les services en ligne ni les projets
- [x] Nouvelle version : installée en arrière-plan, bandeau « Recharger » (projet enregistré avant), jamais de rechargement seul ; vérification toutes les heures
- [x] Fichiers ouverts depuis le système (app Fichiers de ChromeOS) : bandeau « Importer » (un clic, nécessaire pour créer le projet), `importFile(given)`
- [x] Raccourcis : notés dans les pièges (Ctrl+1…4 gardés par Chrome dans un onglet, libres dans la fenêtre installée) ; à dire dans le guide (#228)
- [x] Essai dans Chromium sur `build:web` servi par `vite preview` : 226 fichiers en cache, rechargement hors ligne, nouvelle version détectée puis appliquée, ancien cache effacé
- [ ] À essayer à la main : installation depuis Chrome et sur un Chromebook, ouverture d'un .zip depuis l'app Fichiers

## #225 : hébergement

- [x] Adresse : https://mondowrite.app/app/ (OVH), même site que `exemples/` : les grands exemples s'y chargent sans en-tête CORS
- [x] `base` `/app/` pour `build:web` et `preview:web` ; `.htaccess` (page, service worker et manifeste revérifiés, `assets/` gardés un an, en-têtes de sécurité)
- [x] `web.yml` : construite à la publication d'une version (ou à la main), envoyée par FTP en deux temps ; sans secrets, construite et vérifiée seulement
- [ ] À faire par l'auteur : secrets `OVH_FTP_HOST`, `OVH_FTP_USER`, `OVH_FTP_PASSWORD` (et `OVH_WEB_DIR` si le dossier n'est pas `www/app`), puis « Run workflow »
- [x] Politique de sécurité : `connect-src` laissé ouvert (serveurs locaux, `docs/web.md`) ; section « MondoWrite dans le navigateur » de la politique de confidentialité du site (fr, en)

## #226 : fonctions selon la plateforme

- [x] `capabilities.ts` : `canUseAssistant` (MCP), `canReadPages` (lecture d'une page), `inBrowser`, `DOWNLOAD_URL`
- [x] Assistant IA : Réglages de la version web disent qu'il demande l'app, avec « Télécharger l'app »
- [x] Carte Lien : pas de lecture de la page dans le navigateur (aucune requête), phrase à la place de « Compléter depuis la page »
- [x] Import : aide sans le dossier .scriv quand il ne peut pas être choisi
- [x] Déjà en place : mises à jour (service worker, #224), dossier cloud et iCloud absents, menus natifs remplacés par la palette, commandes de l'app pour ordinateur marquées `desktop` dans `commandList.ts`
- [x] Tests (`capabilities.test.ts`) ; essai dans Chromium sur `dev:web`

## #227 : services et Google Drive

- [x] Inventaire des services et de leur chemin dans le navigateur : `docs/web.md`
- [x] Réglages de la version web : Ollama (`OLLAMA_ORIGINS`), LM Studio (« Enable CORS »), serveur LanguageTool personnel (`--allow-origin`), avec l'adresse de la page
- [x] Envoi sur OVH : SFTP d'abord, connexion essayée seule, arrêt immédiat si refusée (`web.yml`)
- [ ] Résultats à relever par l'auteur sur mondowrite.app/app/ (code à coller dans la console, `docs/web.md`) dans Chrome, Safari et Firefox, puis Google Drive sur un Chromebook ; corriger ce qui est bloqué
## #228 : site et guide

- [x] Guide (fr, en, es), chapitre 2 « Dans le navigateur » : adresse, dossier ou navigateur selon le navigateur, installation, nouvelle version, fonctions réservées à l'app, raccourcis gardés par Chrome ; PDF refaits
- [x] README (fr, en) : ligne Navigateur des plateformes
- [x] Site mondowrite.app (sources hors du dépôt, `~/www` sur le Mac de l'auteur) : carte « Dans le navigateur » des téléchargements (fr, en), bouton principal vers `/app/` sur Chromebook et Android
