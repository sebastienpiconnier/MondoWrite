# MondoWrite

Application d'écriture pour romanciers et scénaristes « architectes » : un canevas libre où l'on pose ses idées en vrac, qui s'organise progressivement en bible (personnages, lieux, scènes…) puis en plan et en manuscrit. Fil rouge : **du chaos au monde ordonné**.

## Nom de l'app : MondoWrite (anciennement Cosmos)

L'app s'appelait Cosmos jusqu'à la 0.1.7 et a déjà des utilisateurs. Seul le nom **affiché** a changé (octobre 2026) : `productName` et titre de fenêtre (tauri.conf.json), textes de l'interface (i18n), barre du haut, accueil, « À propos », titre HTML, auteur des PDF, en-tête `x-title` d'OpenRouter, nom d'export par défaut, README, notes de Release.

Ce qui garde « cosmos » **exprès**, à ne jamais renommer :
- `identifier` = `app.cosmos.ecriture` (tauri.conf.json) : c'est l'identité de l'app pour le système. Le changer en ferait une autre app : réglages, clés d'IA et données du WebView (rangés sous cet identifiant) seraient perdus, et la mise à jour ne trouverait plus l'installation.
- Le format de fichier : `cosmos.json`, liens `cosmos:<id>`, notes Fountain `[[cosmos:…]]`. C'est un contrat (voir « Format »).
- Les clés de stockage local (`cosmos:reglages`, `cosmos:projets`, `cosmos:dernier-dossier`, `cosmos:projet:…`) : les renommer viderait réglages et projets récents.
- `utm_source=cosmos` (Unsplash) : lié à l'app déclarée chez Unsplash.
- Noms internes du code (`useCosmos`, `CosmosState`, paquet `cosmos`, crate `cosmos_lib`) : invisibles pour l'auteur.

Dépôt GitHub renommé `sebastienpiconnier/MondoWrite` (octobre 2026) : `REPO` (updates.ts) et `plugins.updater.endpoints` pointent sur le nouveau nom. Les versions 0.1.7 et avant interrogent encore `sebastienpiconnier/cosmos`, que GitHub redirige : ne jamais recréer un dépôt nommé `cosmos` sur ce compte, la redirection cesserait et ces installations ne verraient plus les mises à jour.

Fichiers de mise à jour Mac : leur nom suit `productName` (`MondoWrite_aarch64.app.tar.gz`) ; `scripts/updater-json.mjs` les reconnaît par leur fin de nom, quel que soit le préfixe.

## Principes produit (à respecter dans toute évolution)

- **Un seul contenu, plusieurs vues.** Canevas, Plan, Bible et Manuscrit sont des lectures du même projet. Rien n'est jamais recopié d'une vue à l'autre. Ce qu'on crée dans une vue existe aussitôt dans les autres : une scène ou un personnage écrits dans le scénario, une fiche créée dans la Bible, ont leur carte sur le canevas.
- **La structure émerge, on ne la configure pas.** Aucun champ obligatoire, aucun formulaire. Une carte naît « Idée » et devient Personnage, Lieu, Scène… via `/`.
- **Trois gestes** : taper (double-clic, bouton « + », touche N, ou clic droit puis « Nouvelle carte ici »), tirer un fil, déposer. Un cadre (bouton ou touche C) regroupe des cartes sans rien leur imposer. Toute nouvelle fonction doit tenir dans ces gestes ou rester discrète.
- **L'IA questionne, elle n'écrit pas à la place de l'auteur.** Assistant et bouton « Ranger » proposent, l'auteur décide. La synthèse d'un personnage remet seulement en ordre ce que l'auteur a écrit, et n'entre dans la fiche que sur son clic. L'IA reste optionnelle. Les consignes complètes sont dans `docs/prompts-ia.md`.
- **Mode Atelier, l'exception choisie par projet** (1.8.0) : le principe ci-dessus reste le défaut (« gardienne »). Pour le seul projet où l'auteur l'active (Réglages › Ce projet, IA branchée), l'IA peut proposer du texte (trois variantes, synopsis d'une scène, trois directions, brouillon de la couverture, fiche d'un personnage secondaire). Rien n'entre sans un clic ; ce qui est accepté est **toujours marqué** (pointillé, jusqu'à « Je l'ai repris ») et **journalisé** (`ia-journal.md`). Aucune autre action IA ne change de règle.
- **L'auteur possède ses textes** : fichiers Markdown lisibles hors de l'app.
- **Multiplateforme dès le départ** : voir la section dédiée, c'est une règle, pas une option.
- **Multilingue et mode sombre dès le départ** : aucun texte ni aucune couleur en dur dans les composants (voir les sections dédiées).

## Multiplateforme (règle du projet)

Cibles : **macOS, Windows, Linux** (Tauri, construits par la CI), **iOS et Android** (Tauri mobile, à initialiser), et le navigateur pour le développement.

Toute fonction doit respecter ces règles :

1. **Rien ne dépend du survol.** Une action visible au survol de la souris doit l'être aussi sur écran tactile (`@media (pointer: coarse)`). Toute règle `:hover` est dans `@media (any-hover: hover)` (sinon l'effet reste « collé » après un toucher sur iPad) ; un sélecteur qui mélange survol et état (`.card:hover .x, .card.is-selected .x`) est coupé en deux règles, le survol seul dans le média.
2. **Chaque action a trois chemins** : souris, doigt, clavier. Exemple : créer une carte = double-clic, bouton « Nouvelle carte » ; changer de type = `/` au clavier ou toucher l'étiquette du type.
3. **Cibles tactiles ≥ 44 px** pour les actions principales.
4. **Pas de chemin de fichier écrit à la main** : toujours `join()` de `@tauri-apps/api/path`, et toujours passer par `src/storage/`.
5. **Raccourcis** : `metaKey || ctrlKey` (Cmd sur Mac, Ctrl ailleurs), jamais l'un sans l'autre.
6. **On détecte des capacités, pas des systèmes** : `isTouch()`, `storage.canPickFolder` (voir `src/platform.ts`). `isMobileOS()` seulement quand c'est inévitable (stockage).
7. **Mobile** : pas de sélecteur de dossier, chaque projet a son dossier dans l'espace privé de l'app (`$APPDATA/projets/<id>/`). Pas de dialogue natif de dossier à appeler.
8. Toute nouvelle permission Tauri va dans `src-tauri/capabilities/default.json` et doit fonctionner sur toutes les cibles.
9. **Glisser-déposer** : ne fonctionne pas au doigt et pas partout. Toute action par dépôt (image, ordre des scènes) a aussi un bouton.
10. **iPad et iPhone** (octobre 2026, vérifié par captures Playwright à 507, 744, 810, 834, 1080, 1133, 1194 et 1366 px en tactile émulé, pas encore sur appareil) : hauteurs en `100dvh` (avec `100vh` en repli juste avant), jamais `100vh` seul ; tout panneau fixe ou défilant tient compte des zones de sécurité (`--safe-t`, `--safe-r`, `--safe-b`, `--safe-l`, en `max()` avec la marge normale ; jamais `env(safe-area-inset-*)`, que WebKit ne met pas à jour à la rotation, voir `src/safeArea.ts`) ; le clavier virtuel donne `--keyboard-h` sur `<html>` (`src/keyboard.ts`), ajouté à la marge du bas du Manuscrit, de la Bible et du séquencier (l'éditeur de scénario a aussi `--sp-keyboard`) ; sur téléphone (≤ 720 px), la barre d'éléments du scénario est un volet replié en haut de la feuille, bandeau mince collé sous la barre du haut (`sp-bar-toggle`, `toolsOpen` : fermé, seul le type en cours, et toujours fermé en entrant en mode focus ; ouvert, la disposition de l'iPad ; refermé au choix d'un élément), plus posée sur le clavier où elle couvrait le texte, et le bouton Statistiques est masqué (`stats-button`, phone.css) ; barre du haut sur une ligne tant qu'elle tient, compacte d'abord (voir « Barre du haut ») ; la Bible garde le sommaire et la fiche côte à côte dès 721 px (`.bible-main` a une base de 400 px). Vérifié sur un vrai iPad en décembre 2026 (#32). **iPhone en portrait seulement** (`src-tauri/Info.ios.plist`, fusionné par Tauri : `UISupportedInterfaceOrientations~iphone`) ; l'iPad tourne librement, et l'écran intérieur de l'iPhone Duo (pliable, octobre 2026) ignore cette liste, comme le veut Apple : on ne détecte jamais le Duo, la mise en page suit la place disponible.

Tester les deux modes : dans Chrome, outils de développement, mode appareil (tactile) en plus de la souris.

## Romans et scénarios (règle du projet)

Un projet est un **roman** ou un **scénario** (`kind` dans `cosmos.json`, absent = roman). Même canevas, même modèle de cartes, mêmes fichiers : seuls le vocabulaire, certains styles et, plus tard, les éditeurs changent. L'auteur peut basculer à tout moment (Réglages, « Ce projet »).

| | Roman | Scénario |
|---|---|---|
| Vue Plan | Plan | Séquencier (« Outline » en anglais) |
| Vue Manuscrit | Manuscrit (prose) | Scénario (format standard) |
| Carte `lieu` | Lieu | Décor (location) |
| Carte `scene` | titre libre | en-tête de scène `INT. PHARE - NUIT`, police Courier Prime |
| Gabarits du Plan | libre, trois actes, Save the Cat, voyage du héros, et les structures d'octobre 2026 (cercle de Harmon, Freytag, Hauge, sept points, kishōtenketsu, romance, polar), « Mes gabarits » | aucun, trois actes, Save the Cat, huit séquences, épisode de série, voyage du héros, les mêmes structures, « Mes gabarits » |
| Mesure | mots | pages et durée (1 page ≈ 1 minute) |

1. **Ne jamais dupliquer un composant par type de projet** : on lit le vocabulaire avec `useVocab()` (`src/vocab.ts`), qui fusionne `t.scenario` par-dessus le vocabulaire roman.
2. Les **clés internes ne changent pas** (`lieu` reste `lieu` même affiché « Décor ») : basculer de type ne touche à aucun fichier de carte.
3. **Éditeur de scénario (fait, plan et notes dans `docs/plan-editeur-scenario.md`)** : texte stocké dans **un seul fichier `scenario.fountain`**, série comprise (saisons et épisodes sont des sections, voir « Série » dans les pièges) (Fountain, format texte ouvert lisible par Highland, Fade In, WriterSolo, Slugline, Trelby…). Chaque en-tête de scène est relié à sa carte par une note Fountain `[[cosmos:<id>]]`, ignorée par les autres logiciels. Éléments : en-tête de scène, action, personnage, didascalie (parenthétique), dialogue, transition. **Tab** change le type d'élément, **Entrée** passe à l'élément suivant logique (personnage → dialogue → action). Complétion des noms de personnages et de décors depuis la Bible.
4. **Export scénario** : PDF au format standard (Courier 12, marges normalisées, une page ≈ une minute), Fountain, FDX (Final Draft), Word (#249, pour relire ou annoter ; le PDF reste la référence du minutage).
5. La **Bible d'un scénario** montre sous chaque personnage et chaque décor ses scènes (utile au dépouillement) ; le détail (pages, int./ext., jour/nuit, qui croise qui) est dans la fenêtre Statistiques. Le dépouillement (1.9.0) : six catégories dans la fiche de chaque scène, liste par catégorie dans Statistiques › Dépouillement, feuilles en PDF et liste en CSV (#244).

## Roman interactif (`docs/plan-roman-interactif.md`)

Un roman interactif est un **roman** dont `cosmos.json` porte `interactive: true` (clé hors de `KNOWN_META`, gardée par `metaKeep`) : jamais de troisième `kind`. Tout passe par `src/interactive/` ; il n'est plus expérimental depuis décembre 2026 : « Un roman interactif » est toujours proposé à la création (`interactiveOffered` ne dépend plus que de la version), l'ancien réglage `experimental.interactive` est encore relu sans rien décider, et une version construite avec `VITE_NO_INTERACTIVE=1` n'en a rien. Un roman ou un scénario ordinaire ne doit jamais voir changer quoi que ce soit : toute nouvelle fonction interactive se branche sur `showsInteractive(metaKeep, experimental)`. Jamais « livre dont vous êtes le héros » (marque de Gallimard) ni système de jeu livré (caractéristiques, combats, dés). Exemple intégré « Le Puits » (1.40.0) : fichiers fabriqués par `scripts/examples/build-puits.mjs` (français, depuis le projet décompressé) et `build-puits-en.mjs` (traduction de `scripts/examples/puits-en/`), images posées par `puits-images.mjs`, couverture dans `puits-pitch.*.json` ; chargés à la demande (`interactive/example.ts`, `exampleMedia.ts`). Changer l'exemple : modifier ces sources et relancer les deux scripts, jamais `src/assets/examples/puits.*.json` à la main. Visite propre au roman interactif : `STORY_TOUR_STEPS` (tour.ts), textes `t.interactive.tour`.

## Multilingue (règle du projet)

Langues : **français** (référence) et **anglais**, tenues complètes par le projet, et les **langues de la communauté** (espagnol et catalan depuis novembre 2026 ; partielles, complétées par l'anglais, guide des traducteurs : `TRANSLATING.md`). Système maison, sans dépendance (`src/i18n/`).

1. **Aucun texte d'interface en dur** dans les composants, y compris `aria-label`, `placeholder`, `title` et messages d'erreur affichés.
2. Une nouvelle chaîne s'ajoute d'abord dans `src/i18n/fr.ts`. TypeScript refuse alors de compiler tant que `en.ts` ne la traduit pas.
3. Lire les textes avec `useT()` dans un composant, `getT()` ailleurs ; variables avec `fmt(t.card.changeType, { type })`.
4. **Ajouter une langue** : `npm run i18n -- new de` (scripts/i18n.mjs) crée `src/i18n/de.ts` (type `Translation`, tous les textes anglais à traduire) et l'inscrit aux lignes repères de `langs.ts` (son chargeur dans `LOADERS`, son nom dans `LANG_NAMES`) et de `testSetup.ts` (ne pas retirer les commentaires `i18n:`). Ce qui manque, est vide ou encore identique à l'anglais s'affiche en anglais, sauf les chemins de `meta.same`, voulus identiques et comptés comme traduits (`complete`, `coverage.ts`, pur et sans import pour être lu par Node). Une liste garde la longueur de l'anglais (colonnes, questions de l'assistant rangées par rang), sauf les listes libres (`FREE_LISTS` : suggestions, salutations). Une langue n'est proposée (menu, langue du système) qu'à partir de `MIN_COVERAGE` (50 %), toujours en `npm run dev` ; le menu montre « · 72 % traduit » tant qu'elle n'est pas complète (`langCoverage`, calculé à la demande). `npm run i18n` donne la part traduite de chaque langue, `npm run i18n -- missing de` ce qui reste. Une nouvelle chaîne de fr.ts n'oblige qu'en.ts : les langues de la communauté la montrent en anglais jusqu'à leur prochaine mise à jour.
5. **Typographie propre à chaque langue** : une seule table, `TYPO_RULES` (`src/typoRules.ts`, pure) : guillemets et second niveau, espace dans les guillemets, espace avant `; : ! ?`, tiret, apostrophe en début de mot, motifs de césure livrés, virgule décimale. Elle sert à la frappe (`smartType`), au test des dictionnaires (`src/i18n/__tests__/translations.test.ts` : apostrophe et guillemets droits, `...`, guillemets d'une autre langue, espaces avant la ponctuation haute ; un texte encore en anglais dans une traduction n'est pas vérifié) et au code qui compose un texte : `quote(texte, lang)`, `punct(":", lang)`, `csvSeparator(lang)`. Jamais de `lang.startsWith("fr") ? … : …` pour la typographie. Français : apostrophe ’, guillemets « » avec insécables, fine insécable (U+202F) avant `; ! ?` (l'insécable ordinaire U+00A0 tolérée), insécable avant `:` ; anglais : apostrophe ’ et guillemets “ ”. Nouvelle langue : sa ligne, ses tests dans `src/__tests__/typo-rules.test.ts`, et sa source citée.
6. La langue est un **réglage de l'appareil** (`src/settings.ts`), jamais une donnée du projet. Le contenu de l'auteur n'est pas traduit, et le **format de fichier ne se traduit jamais** (`cartes/`, `cosmos.json`, valeurs de `type:` restent identiques dans toutes les langues).
7. Tri et dates : passer la langue courante (`localeCompare(b, lang)`, `Intl`).
8. Les textes doivent supporter l'allongement (l'allemand fait +30 %) : pas de largeur fixe sur un libellé.

9. **Une langue = un fichier chargé à la demande** (#192, `langs.ts`) : au lancement, seul le fichier de la langue de l'interface est lu (et l'anglais, qui complète une langue de la communauté) ; `main.tsx` l'attend avant de dessiner (`start`). Jamais d'import statique de `fr.ts`, `en.ts` ou d'une langue de la communauté hors des tests (seulement `import type`) : il remettrait toutes les langues dans le paquet de démarrage. `setLang` lit le fichier avant de changer de langue ; le menu des langues lit les autres à l'ouverture des Réglages (`useAllLangs`, noms par `LANG_NAMES`, vérifiés par un test) ; `langCoverage` vaut null tant que la langue, l'anglais et le français ne sont pas lus. Les reprises d'anciens projets qui comparent un texte à toutes les langues (`loadedDictionaries` : questions de l'assistant, cartes « à creuser », ancien titre du cadre Recherche) ne font lire toutes les langues que si les fichiers du projet en ont besoin (`needsAllLangs`, projectState.ts, avant `openFiles` : `openRead` du store). Tests : `src/i18n/testSetup.ts` (`setupFiles` de Vitest) inscrit toutes les langues d'un coup, `getT()` y reste immédiat.

Première ouverture : langue du système si elle est disponible, sinon anglais (une langue de la communauté sous `MIN_COVERAGE` est écartée une fois son fichier lu, `confirmDetected`).

## Mode sombre (règle du projet)

Apparence : **Comme le système** (par défaut), **Claire** ou **Sombre**, dans le menu Réglages.

1. **Aucune couleur en dur** hors des deux blocs de jetons en tête de `src/styles.css` (`:root` et `:root[data-theme="dark"]`). Tout nouveau jeton se définit dans les deux.
2. Les couleurs de type de carte sont des variables `--type-<type>` (`typeColor(type)` en TS).
3. Contraste AA (4,5:1) vérifié dans les deux thèmes pour tout texte, y compris les textes indicatifs.
4. React Flow reçoit `colorMode` et ses variables `--xy-*` sont branchées sur nos jetons. Pour les fils et étiquettes, passer `var(--…)` dans `style`, jamais une couleur.
5. Dans l'app Tauri, la barre de titre native suit le choix (`setTheme`).

## Stack

| Rôle | Choix |
|---|---|
| Coquille | Tauri 2 (`src-tauri/`) : macOS, Windows, Linux, iOS, Android ; plugins `fs` et `dialog` |
| Front | React 19 + TypeScript (strict) + Vite |
| Canevas | React Flow (`@xyflow/react` v12) |
| Éditeur | TipTap v3 (ProseMirror) |
| État | Zustand (`src/store.ts`) |
| Markdown | `marked` (md → html) et `turndown` (html → md) |
| Polices | Fontsource, embarquées (l'app marche hors ligne) |
| PDF | `pdf-lib` et `@pdf-lib/fontkit`, chargés seulement à l'export |
| Langues | `src/i18n/` maison (fr, en), typé |
| Thème | Variables CSS clair/sombre, `data-theme` sur `<html>` |
| Mises à jour | `tauri-plugin-updater` et `tauri-plugin-process` (ordinateur seulement), Releases GitHub |
| IA sur l'appareil | Apple Foundation Models (iOS 26, macOS 26) par un pont Swift (`src-tauri/apple/MondoWriteFM`, swift-rs) |

## Commandes

```bash
npm install
npm run dev          # navigateur seul, stockage localStorage (démo)
npm run dev:web      # version web (dossier du projet dans Chrome, IndexedDB ailleurs), docs/plan-version-web.md
npm run build:web    # version web publiée sous mondowrite.app/app/ (service worker, manifeste) ; preview:web pour l'essayer
npm run tauri dev    # app desktop, vrais fichiers sur disque
npm run build        # tsc --noEmit + vite build (à lancer avant chaque commit)
npm test             # tests Vitest
npm run coverage     # tests + couverture (seuil 90 % sur src/screenplay/)
npm run i18n         # part traduite de chaque langue ; `npm run i18n -- new de` crée une langue, `-- missing de` liste ce qui reste
npm run e2e          # tests de bout en bout dans Chromium (scripts/e2e/run.mjs) ; `npm run e2e -- bible` pour un seul
npm run tauri build  # installeur pour le système courant
npm run tauri ios init && npm run ios:prepare && npm run tauri ios dev   # iOS (sur Mac, avec Xcode) ; voir docs/ios.md
npm run tauri android init && npm run tauri android dev  # Android (Android Studio + NDK)
```

Versions publiées : `git tag v0.x.y && git push --tags` (ou « Run workflow ») déclenche `.github/workflows/release.yml`, qui fabrique les installeurs Mac (Apple Silicon et Intel), Windows et Linux dans un brouillon de Release GitHub. Les apps Mac sont signées et notarisées quand les secrets `APPLE_*` du dépôt sont posés, et déclarent iCloud quand `APPLE_PROVISION_PROFILE` l'est aussi (`docs/icloud-mac.md`) (liste en tête de l'étape « Signature Apple » de `release.yml`), sinon elles sortent non signées. Les mises à jour dans l'app demandent les secrets `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` et `TAURI_UPDATER_PUBKEY` (étape « Signature des mises à jour »). Les installeurs Windows ne sont pas signés (la candidature à la SignPath Foundation n'a pas été retenue, octobre 2026 : étapes, configuration et politique de signature retirées) ; SmartScreen avertit au premier lancement. Le brouillon sort en version normale, pas en préversion : une fois publié, c'est lui que l'app trouve. Publier le brouillon crée l'étiquette, qui relance ce workflow : la tâche `release` voit la Release déjà publiée et ne refabrique rien (`skip`). En 1.20.0, cette seconde fabrication avait remplacé installeurs et `.sig` mais une tâche annulée avait sauté `latest-json` : la mise à jour dans l'app refusait la signature (réparé en relançant les tâches échouées). `ci.yml` vérifie le build à chaque push.

**Numéros de version** (versionnage sémantique, recommandé par GitHub) : la 0.1.13 a été la dernière de la série 0.x, la **1.0.0** (octobre 2026) ouvre la série stable. Ensuite : dernier chiffre pour des corrections seules, deuxième pour un lot de fonctions, premier seulement si un projet enregistré par la nouvelle version ne s'ouvre plus dans l'ancienne. Pas de préversion (`-beta`) : l'installeur Windows (.msi) n'accepte que des nombres. Le numéro se change à six endroits : package.json (`npm version x --no-git-tag-version`), `src-tauri/tauri.conf.json`, ligne 3 de `src-tauri/Cargo.toml`, l'entrée `cosmos` de `Cargo.lock`, et « (version x) » dans les deux README. `scripts/check-version.mjs` vérifie les six (un test le lance) et, en tête de la Release, que l'étiquette est bien ce numéro (1.7.2) : une étiquette poussée avant de changer les fichiers donnait un latest.json qui annonçait une version que l'installeur n'apportait pas.

## Architecture

Le détail fichier par fichier est dans **`docs/architecture.md`** (à tenir à jour). Les grands dossiers :

| Dossier | Rôle |
|---|---|
| `src/*.ts` | Modèle (`types.ts`), état Zustand (`store.ts`, `projectState.ts`), et une fonction pure par sujet (plan, recherche, statistiques, corbeille…), testée par Vitest |
| `src/components/` | Composants React : `Toile.tsx` (canevas), `Bible.tsx`, `Plan.tsx`, `Sequencier.tsx`, `Manuscript.tsx`, `ScreenplayView.tsx`, `TopBar.tsx`, `Settings.tsx`, `Home.tsx`, fenêtres (`Dialogs.tsx`) |
| `src/screenplay/` | Scénario Fountain sans React : modèle, `parse.ts`, `serialize.ts`, pagination, exports (`export/`), éditeur TipTap (`editor/`) |
| `src/interactive/` | Roman interactif : choix, faits, Ink, vérificateur, page web, livre-jeu |
| `src/export/` | Exports du manuscrit et de la Bible (Markdown, Word, EPUB, PDF, livre broché), fabriqués dans l'app |
| `src/import/` | Import d'un manuscrit (Word, PDF, Markdown, Scrivener) |
| `src/ai/` | IA facultative : services, consignes, lecteurs stricts des réponses |
| `src/review/` | Outils de relecture (« Vérifier », statistiques), fonctions pures |
| `src/storage/` | Format du dossier projet, stockage navigateur (`browser.ts`) et disque (`tauri.ts`), carte ↔ Markdown |
| `src/i18n/` | Textes (`fr.ts` référence, `en.ts`, langues de la communauté), `useT()`, `getT()` |
| `src/styles.css`, `src/styles/` | Jetons de couleur (clair, sombre) puis une feuille par vue, importées dans l'ordre par `main.tsx` |
| `src-tauri/` | Coquille Rust : plugins, permissions (`capabilities/`), trousseau, serveur MCP, pont Swift |
| `scripts/` | Tests de bout en bout (`e2e/`), guide (`guide/`), outil des traducteurs (`i18n.mjs`), exemples |
| `docs/` | Plans des chantiers (`plan-*.md`), guide de l'utilisateur (`guide/`), et la mémoire détaillée ci-dessous |

## Mémoire détaillée (hors de ce fichier)

Ce fichier ne garde que les règles. Le reste est dans `docs/`, **à chercher avant de toucher une zone** (`grep -n -i "mot-clé" docs/pieges.md docs/notes-fonctions.md docs/architecture.md`) :

- **`docs/pieges.md`** : pièges déjà résolus, à ne pas réintroduire (une entrée par sujet : raison d'un choix, ce qui a déjà cassé). Quand un autre passage de ce fichier dit « voir … dans les pièges », c'est là.
- **`docs/notes-fonctions.md`** : comportement attendu de chaque fonction et partie de l'interface, où vit son code.
- **`docs/architecture.md`** : ce que fait chaque fichier.

Un piège nouveau, une fonction nouvelle ou changée, un fichier ajouté : la note va dans ces fichiers, pas ici. Ici ne s'ajoute qu'une règle qui vaut pour tout le projet.

### Format d'un projet sur disque

```
MonRoman/
  cosmos.json          titre, type (roman | scenario), format de page, numéros de scène et en-têtes soulignés (paper, sceneNumbers, underlineHeadings, facultatifs), positions des cartes, fils (avec étiquettes), cadres (frames, facultatif), plan du roman (plan, avec ses chapitres, facultatif), objectifs et mots écrits par jour (goals, progress, facultatifs), couverture du projet (pitch, facultatif), réglages du livre broché (print, facultatif), réglages du PDF du scénario (scriptPdf, facultatif), révisions du scénario (revisions : passes, passe ouverte, pages verrouillées, facultatif), réglages de l'export de la Bible (bibleExport : current et presets, facultatif), réglages de la couverture complète du livre broché (coverDesign, facultatif), style des images générées (imageStyle : style et consigne personnalisée, facultatif)
  cartes/<id>.md       une carte par fichier
  manuscrit/<id>.md    texte d'une scène du roman (Markdown sans en-tête), au nom de sa carte Scène ; ses notes de bas de page en `[^n]`, définitions `[^n]: texte` en fin de fichier (1.13.0)
  medias/<nom>.jpg     images des cartes (copiées dans le projet), et PDF des cartes Document (medias/<nom>.pdf)
  corbeille/<id>.md    cartes supprimées, même format plus une ligne `corbeille:` (jour, place, fils, scène du scénario)
  scenario.fountain    texte du scénario (créé au premier passage en scénario, jamais pour un roman), série comprise : `# Saison [[cosmos:season:<id>]]`, `## Épisode [[cosmos:episode:<id>]]` et son synopsis `= …`
  ia-journal.md        mode Atelier : une ligne par texte de l'IA accepté (date, action, carte, service et modèle, mots), seulement ajouté
  commentaires/<id>.md commentaires ancrés d'une scène (1.13.0) : un par titre « ## <id> · <date> » (« · resolved » s'il est résolu), citation en « > », puis le texte ; la marque est dans le texte (`<span data-comment>` du manuscrit, note `[[cosmos:comment:<id>]]` d'une action ou réplique du Fountain)
  reservations/<appareil>.md, journal/<appareil>.md, structure/<appareil>.md  projet partagé (#131) : scènes réservées (`scene: <id> <depuis> [take]`) et demandes de les rendre (`ask: <id> <quand>`), scènes modifiées en dernier, prise de main sur la structure ; un fichier par appareil, écrit seulement par lui
  auteurs/<appareil>.md  qui écrit dans le projet (#128) : `name`, `color`, `comments` (identifiants des commentaires écrits sur cet appareil) ; un fichier par appareil, écrit seulement par lui
  (cosmos.json, projet partagé : `roles` { <appareil>: { role: "reviewer", declined? } } et `reviewCopy`, #130 ; commentaire : `>> proposition` et `>>- texte remplacé` sous la citation)
  versions/<id>/<AAAA-MM-JJ-HHMMSS>.md  versions d'une scène (1.13.0) : en-tête (title, date, words, kind: scenario) puis le texte (Markdown d'un roman, synopsis et corps Fountain d'un scénario, sans l'en-tête de scène) ; lues à la demande, jamais à l'ouverture
  markdown/            copies lisibles hors de l'app (manuscrit.md pour un roman, bible.md, canevas.md), jamais relues ; versions/AAAA-MM-JJ/ une par jour
```

```markdown
---
id: k3x9a7bq2m
type: personnage
title: "Inès Morvan"
image: k3x9a7bq2m.jpg
fiche: {"genre":"Femme","age":"34 ans","metier":"Gardienne de phare"}
questions: ["Que cache-t-elle aux autres ?"]
---
Gardienne remplaçante. Ne supporte pas le **silence**.
Elle remplace [@Yann Le Goff](cosmos:p4t8w2zq1c).
```

`images` (photos supplémentaires de la fiche, simples noms de fichiers de `medias/`, vérifiés par `isMediaName`), `page` (carte Scène : page hors récit, `titre`, `copyright`, `dedicace`, `epigraphe`, `prologue`, `epilogue`, `remerciements`, `auteur`), `fiche` (personnage : caractéristiques standard, clés fixes de `CHARACTER_FIELDS`) `questions` (questions gardées pour plus tard), `reponses` (personnage : réponses aux questions de l'assistant qui ne remplissent pas un champ, par clé de question) et `corbeille` (seulement dans `corbeille/`) sont facultatifs, en JSON sur une ligne. Une carte Scène d'un roman garde son synopsis dans `fiche.synopsis` (celle d'un scénario, dans le fichier Fountain).

Une mention d'une autre carte est un lien Markdown ordinaire vers `cosmos:<id>` : lisible dans tout éditeur, et une version précédente de l'app l'affiche comme du texte simple.

Types possibles : `idee`, `personnage`, `lieu`, `scene`, `intrigue`, `episode`, `groupe`, `objet`, `evenement`, `regle`, `terme`, `secret`, `theme`, `question`, `image`, `lien`, `document`. Une carte `terme` (#175, vocabulaire du monde : mot inventé, gentilé, juron…) a pour fiche `definition`, `origine`, `variantes` (une forme par ligne), toujours ouverte ; rubrique « Glossaire » de l'Univers, alphabétique, cachée dans la Bible tant qu'aucun terme n'existe (`shownTypes` de Bible.tsx) ; dans le PDF de la Bible, une section « Glossaire » à part en fin d'Univers, une ligne par terme (`glossaryBlocks` de biblePack.ts). Une version d'avant l'affiche en Idée et garde son type (`keep.type`). **Dans le texte** (`glossary.ts` pur, `components/glossaryMarks.ts`, `GlossaryBubble.tsx`) : Manuscrit et Scénario soulignent en pointillé (`--type-terme`) le titre d'un terme et ses variantes (une par ligne, virgule ou point-virgule acceptés), sans casse, accents gardés, mot entier (`glossaryPattern`, formes les plus longues d'abord). Des décorations seulement : rien dans le fichier ni les exports. Les termes arrivent par une méta (`glossaryMeta`) quand les cartes Terme ou le réglage changent (`glossaryKey` d'empreinte) ; à la frappe, seuls les blocs touchés sont relus (`changedRanges`), jamais un bloc de code (choix d'un roman interactif). Bulle : curseur strictement dans un terme (clic, toucher, flèches), survol de la souris (`OPEN_DELAY_MS`), Échap la ferme avant le mode focus ; titre, définition, « Voir la fiche » (`openInBible`). Réglage de l'appareil `writing.glossary` (oui par défaut, Réglages › Écriture), jamais en mode focus. Pas encore : la carte Scène agrandie. Les cartes du monde (lot 7 de la Bible v2) : `groupe` (fiche `nature`, `but`, `fonctionnement`, `ressources`), `objet` (`origine`, `usage`, `symbole`, `emplacement`), `evenement` (`quand`, `consequences`, `recit`), `regle` (`portee`, `exceptions`, `cout`, `transgression`), toutes dans l'Univers, et `secret` (`verite`, `enjeu`, `indices`, `revelation`) dans la Structure ; qui garde un secret, qui appartient à un groupe : les fils. Champs à choix (`CHOICE_FIELDS`, valeurs écrites jamais traduites, libellés `t.fiche.values`, valeur inconnue ignorée à la lecture) : `certitude` (`etabli`, `provisoire`, `explorer`) ajoutée par `sheetFields` à toute fiche sauf celle d'une scène, jamais imprimée pour un tiers ; `etat` d'une Question (`ouverte`, `decidee`, `abandonnee`, avec `decision` ; tranchée, elle passe en fin de rubrique, `isSettledQuestion`) ; `repere` d'un Épisode (`milieu`, `final`). Lot 7 encore : Épisode `saison` ; Scène `but`, `obstacle`, `tournant`, `changement` (et depuis la 1.9.0 le dépouillement `accessoires`, `costumes`, `figurants`, `vehicules`, `cascades` (#244), `effets`, `BREAKDOWN_FIELDS`, texte libre, une entrée par ligne, montré par `BreakdownSheet` et hors de `CardSheet`) ; Lien, Image, Document `retenir`, `fiabilite` ; Personnage `paradoxe`, `dilemme` (aussi pour un tiers dans le PDF), `croyance`, `valeur`, `angleMort`, `strategie`. Une clé partagée peut avoir un libellé propre à un type (`t.fiche.typeLabels`, comme `typePlaceholders`). Un Épisode (ancien type, lot 6 de la Bible v2, plus proposé depuis novembre 2026 : `typesFor` ne le montre que s'il en reste) garde dans `fiche` les clés `numero`, `synopsis` et `pivot` ; dans un scénario, ses cartes deviennent des sections à l'ouverture (voir « Série » dans les pièges). Une Scène garde depuis la 1.13.0 son point de vue dans `fiche.pov` (identifiant d'une carte Personnage, `docs/plan-point-de-vue.md`). `pivot` et `pov` sont des **champs-références** (`CARD_REF_FIELDS`, character.ts) : la fiche garde l'identifiant, jamais le nom ; `cardRef` rend la carte si elle existe encore et a le bon type (sinon rien n'est affiché, mais la clé reste dans le fichier : un personnage remis de la corbeille retrouve ses scènes) ; exports, Bible et IA écrivent le titre (`ficheValue`), et ces champs ne partent jamais à l'IA comme du texte (`CODE_FIELDS` de semantic.ts, `wireCardOf`). Un nouveau champ qui désigne une carte s'ajoute à `CARD_REF_FIELDS`, jamais par un `key === "…"` de plus ; ses intrigues et ses personnages sont les fils du canevas (`episodes.ts`). Les anciennes lignes `pitch.episodes` deviennent à l'ouverture, une fois, des sections d'épisode dans un scénario (des cartes Épisode dans un roman, `adoptPitchEpisodes`), et la clé quitte la couverture. Une carte Document garde son PDF dans `fichier:` (simple nom de `medias/`, vérifié par `isDocumentName`), l'aperçu de sa première page dans `image:`, et dans `fiche` les clés `auteur`, `publication`, `pages`. Un Lien (et une Image) garde dans `fiche` les clés `url`, `auteur`, `publication`, `consulte`. Une ancienne carte `source` (avant octobre 2026) est relue en `lien` si elle a une adresse, en `image` si elle a une image, sinon en `idee` (ses champs gardés dans `keep`), et réécrite sous ce type. Une Intrigue est une ligne d'histoire (principale, secondaire) avec sa fiche ; elle a sa ligne dans la chronologie du Plan, avant les Thèmes. Pour ajouter un type : `CardType`, `CARD_TYPES` et `BIBLE_ORDER` (types.ts), son libellé dans `t.types` (fr et en), son jeton `--type-<type>` dans les deux thèmes, la classe de la mini-carte (canvas.css), sa fiche dans `SHEET_FIELDS` s'il en a une, et son cadre dans `organize.ts`.

Le format est un contrat : toute évolution doit rester lisible par les versions précédentes ou passer par `version` dans `cosmos.json` avec une migration. Depuis octobre 2026, ce qu'une version ne connaît pas est gardé et réécrit tel quel (voir « Versions futures » dans les pièges) ; les versions d'avant, elles, perdent à l'enregistrement les champs qu'elles ignorent.

## Conventions

- **Vocabulaire** : la première vue s'appelle **Canevas** en français (Canvas en anglais), plus « Toile ». Les noms techniques n'ont pas changé : composant `Toile.tsx`, vue `toile`, clés i18n `views.toile` et `t.toile`, classes CSS `.toile`.
- Interface **multilingue** (voir plus haut), français de référence au tutoiement, anglais direct et chaleureux.
- **Pas de tiret cadratin (—)** dans les textes d'interface ni la documentation : virgules, deux-points ou parenthèses.
- Code et noms techniques en anglais, commentaires en français.
- Accessibilité : vrais `<button>`, `aria-label` sur les boutons icône, cibles tactiles ≥ 44 px pour les actions principales, contraste AA. Viser la conformité RGAA.
- Couleurs et polices : uniquement via les variables de `src/styles.css` (repris de la maquette MondoWrite), valables en clair et en sombre.
- Pas de dépendance lourde sans raison : vérifier d'abord si React Flow ou TipTap le font déjà.
- **Licences** : MondoWrite est sous **AGPL v3.0 ou ultérieure** depuis octobre 2026 (GPL v3 avant ; `LICENSE`, `package.json`, `Cargo.toml`, README, CONTRIBUTING, À propos, guide). Toute dépendance, police ou image ajoutée doit avoir une licence compatible avec l'AGPL v3 (MIT, BSD, ISC, Apache-2.0, MPL-2.0, OFL, domaine public) et entre dans `THIRD-PARTY-NOTICES.md` avec son copyright ; tout code repris ou adapté d'un autre projet aussi (dire d'où en commentaire, comme pour NEO). Jamais de dépendance GPL ou AGPL d'un tiers : elle empêcherait la diffusion dans les boutiques d'applications (voir `CONTRIBUTING.md`).

## Feuille de route

Historique des grandes étapes. **Ce qui reste à faire, ce sont les issues GitHub** (titres et contenu bilingues, français puis anglais, étiquettes `sécurité · safety`, `écriture · writing`, `ergonomie · usability`, `import`, `mobile`, `plan prêt · ready plan`, `idée · idea`) ; `docs/feuille-de-route.md` ne garde que leur ordre. Une demande validée par l'auteur devient une issue ; le commit qui la termine dit `Closes #n`. Un plan `docs/plan-*.md` garde le détail d'un chantier, avec `> **Statut : …**` en tête. On n'y cite pas le logiciel qui a inspiré une idée ; un nom de logiciel n'apparaît que pour la compatibilité (import, formats de fichier) ou pour du code repris (licence).

1. (fait) Canevas, cartes TipTap, menu `/`, fils étiquetés, sauvegarde Markdown, Bible simple, gestes tactiles, CI multiplateforme, français/anglais, mode sombre, type de projet roman/scénario (vocabulaire, en-têtes de scène), éditeur de scénario complet (voir 5 bis), accueil et projets multiples
2. (fait) Canevas : annuler/rétablir, recherche, placement sans chevauchement, clic droit et touche N, cadres de regroupement (touche C), images (dépôt ou bouton, copiées dans `medias/`), largeur des cartes (bord droit, Alt + flèches)
3. (fait) Mentions `@` dans les cartes : menu des cartes du projet, création à la volée, fil tiré automatiquement, suivi des renommages
4. (fait) **Plan** : gabarits (libre, trois actes, Save the Cat, voyage du héros), cases où ranger les scènes, scènes créées depuis une case, chronologie par intrigue. Reste : la chronologie dans le séquencier d'un scénario
5. (fait) **Manuscrit** : tout le livre à la suite dans l'ordre du Plan, chaque scène dans son fichier, mots par scène et au total, panneau « Dans cette scène » (personnages et lieux cités, notes de la carte)
5 bis. (fait) **Scénario** : éditeur au format standard en Fountain, complétion, pages et minutes, séquencier minimal, exports PDF, Fountain et FDX, import, numéros de scène, mode focus. Notes et vérifications restantes : `docs/plan-editeur-scenario.md`
6. (fait) **Assistant personnage** : dans la Bible, 24 questions sur trois niveaux (Essentiel, Approfondi, Intime), plus un onglet « Par thème » (dix thèmes : passé, corps, voix, quotidien, émotions, colère, relations, espoirs, façon de penser, zones sombres), réponses ajoutées à la fiche, « Je ne sais pas encore » crée une carte Question reliée
7. (fait) IA optionnelle : « Ranger les idées », questions sur mesure dans l'assistant personnage, alertes de cohérence. Services : Claude, OpenAI, OpenRouter, Ollama, LM Studio. 1.8.0 : Interroger le personnage, Du vrac aux cartes, mode Atelier ; 1.9.0 : relecture par l'IA (cohérence scène par scène, chronologie, voix, lecteur bêta), Ranger les fils, question pour une case vide, rétro-bible, dépouillement, recherche par le sens locale. 1.10.0 : images de référence (Atelier) et Apple Foundation Models (modèle d'Apple Intelligence sur l'appareil, à essayer sur Mac et iPhone). Novembre 2026 : clés dans le trousseau du système (#30)
8. (fait) Export : manuscrit en PDF (format Shunn), Word, EPUB et Markdown, livre broché KDP (intérieur et gabarit de couverture), bible en PDF, Word et Markdown, sans outil externe. Le nom d'auteur et les coordonnées viennent du profil (page des projets). Pas d'EPUB de la bible (#31, écarté : elle se consulte et tient à sa mise en page)
9. Mobile : `tauri ios init` / `android init`, icônes, test sur appareil, mise en page téléphone de la Bible et du Manuscrit, menus et cartes lisibles quand le canevas est très dézoomé (menu hors du zoom de React Flow)
9 bis. (fait) Lecture à voix haute avec les voix de l'appareil. Voix locale Kokoro écartée par l'auteur (novembre 2026 : une seule voix française, environ 300 Mo, phonémisation du français à brancher). Pas Piper : son moteur est sous GPL
9 ter. (fait) Épisodes d'une série (`docs/plan-episodes.md`, lots 1 à 3). La suite (synonymes, noms, révisions de scénario, univers partagé, sauvegardes hors projet…) est dans les issues GitHub, dans l'ordre de `docs/feuille-de-route.md`
10. Synchronisation entre appareils puis collaboration (Yjs). En attendant : dossier projet dans iCloud Drive / Dropbox / OneDrive sur ordinateur

## Changer de machine (PC Windows ↔ Mac)

Le projet se développe sur plusieurs machines. **Git est le seul lien** entre elles : ne jamais synchroniser le dossier du code par OneDrive ou iCloud (`node_modules` et `src-tauri/target` sont propres à chaque système).

**Début de session** (à rappeler à l'auteur s'il ne l'a pas fait) :

1. `git pull`
2. `npm install` si `package-lock.json` a changé depuis la dernière session sur cette machine
3. Relire ce fichier, `docs/feuille-de-route.md` (ordre des issues) et le plan en cours (`docs/plan-*.md`), puis résumer en trois lignes : phase en cours, ce qui est fait, prochaine étape

**Fin de session** :

1. `npm run build` et `npm test` au vert, et `npm run e2e` si l'interface a changé (Chromium : `npx playwright-core install chromium` une fois par machine)
2. Mettre à jour le plan en cours : cocher ce qui est fait (`- [x]`), noter en une ligne ce qui reste ou ce qui bloque ; fermer l'issue par `Closes #n` dans le commit et retirer sa ligne de `docs/feuille-de-route.md`
3. Commit, puis `git push`. Le dire explicitement à l'auteur : du travail non poussé reste bloqué sur la machine

**Pièges multiplateformes** :

- Fins de ligne : `.gitattributes` impose LF partout. Ne pas le retirer ; tout code qui lit un fichier normalise quand même `\r\n` en `\n` (fichiers venus d'autres logiciels).
- Chemins : toujours `join()` côté Tauri, jamais de `/` ou `\` écrits à la main.
- Scripts npm : uniquement des commandes qui marchent dans PowerShell et dans zsh (pas de `rm -rf`, `export VAR=`, `&&` enchaîné à des commandes Unix). Pour un besoin plus complexe, un petit script Node dans `scripts/`.
- L'historique de conversation de Claude Code reste sur la machine où il a eu lieu : la mémoire du projet, c'est ce fichier, le plan et l'historique Git.

## Méthode de travail attendue

- Avant de coder une étape de la feuille de route, proposer un court plan (fichiers touchés, impact sur le format de projet).
- Après chaque changement : `npm run build` doit passer sans erreur ni avertissement TypeScript.
- Tester à la main dans `npm run dev` : créer une carte, la transformer, relier deux cartes, recharger la page, vérifier la Bible. Refaire le parcours en mode tactile, en anglais et en mode sombre.
- Avant de toucher une zone : chercher ses mots-clés dans `docs/pieges.md` et `docs/notes-fonctions.md` (voir « Mémoire détaillée »), et y noter ce qu'on apprend.
