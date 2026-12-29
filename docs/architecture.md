# Architecture, fichier par fichier

Sorti de `CLAUDE.md` en décembre 2026 (#194) pour l'alléger : `CLAUDE.md` garde les règles et les grands dossiers, ce fichier dit ce que fait chaque fichier. À tenir à jour quand on ajoute ou déplace un fichier. Pour trouver où vit une fonction : chercher son nom ici (`grep -n "nom" docs/architecture.md`).

Le format d'un projet sur disque (un contrat) reste dans `CLAUDE.md`.

```
src/
  types.ts              Modèle : CardType, CardData, Link, ProjectMeta, CARD_TYPES (libellés, couleurs)
  store.ts              État Zustand : actions sur les cartes, fils, vue, sauvegarde, historique d'annulation
  projectState.ts       Nœuds du canevas (CardNode, FrameNode) et passage projet sur disque <-> état (fromProject, openProject, toProject), fonctions pures
  demo.ts               Projet d'exemple « Le Petit Chaperon rouge » (Perrault, 1697) : cartes, fils, plan, chapitres, couverture, manuscrit ; textes dans `t.demo`
  demoMedia.ts          Gravures de Doré du projet d'exemple (`src/assets/demo/`, en `?inline`), chargées seulement à sa création
  tour.ts               Visite guidée : étapes et vue de chacune (données pures)
  platform.ts           isTauri, isTouch, isMobileOS
  keyboard.ts           Clavier virtuel : hauteur masquée (hiddenByKeyboard, pure, testée) et variable --keyboard-h sur <html> (watchKeyboard)
  touchGestures.ts      Gestes au doigt des vues d'écriture et de la Bible : écarter ou pincer (mode focus, aussi au trackpad : scaleKind, isTrackpadPinch, wheelPinchKind), glisser (volets), décisions pures (pinchKind, swipeDir, panelAfterSwipe) et branchement (attachTouchGestures)
  sidePanels.ts         Volets du Manuscrit et du Scénario quand la place manque (#273) : un seul à la fois sur un écran tactile de 1000 px au plus (shownPanels, togglePanels), requêtes ONE_PANEL_QUERY et SHORT_QUERY
  safeArea.ts           Marges de sécurité (commande safe_area, sinon env()), remises du bon côté selon la forme de l'écran, écrites dans --safe-t/r/b/l ; data-rail et useRail quand l'heure est sur un côté (#273)
  components/RailBar.tsx  Barres de l'iPhone pliant : rond Retour, pilule d'actions, pilule des vues (#273) ; railSlots.tsx : places où chaque vue dépose ses actions ; styles/rail.css
  formatBar.ts          Bulle de mise en forme selon l'appareil : sans les mises en forme au doigt (FORMAT_KEYS, bubbleActions, pur)
  canvasCenter.ts       Centre de la vue du canevas (Toile s'y inscrit), pour une fenêtre ouverte hors de lui
  placement.ts          Emplacement libre pour une nouvelle carte (jamais de chevauchement à la création)
  search.ts             Recherche dans les cartes (titre et texte, sans casse ni accents) et dans le texte des scènes, fonction pure
  templateFile.ts       « Mes gabarits » en fichier : Markdown écrit (titre, une case par intertitre, aide dessous), lecture d'un Markdown, d'une liste ou d'un JSON, nom de fichier sûr (fonctions pures)
  replace.ts            Rechercher et remplacer : texte d'un HTML d'éditeur (hors balises et mentions), éléments du scénario, projet entier (applyReplace), garde la casse (fonctions pures)
  thesaurus.ts          Synonymes (#16) : mot sous le curseur (`wordBounds`), formes de base françaises (`candidates`), recherche (`lookup`), casse du remplaçant (`matchCase`), liste du site (`readManifest`), téléchargement vérifié et copie IndexedDB (`loadThesaurus`, `readData`)
  synonymsState.ts      Fenêtre des synonymes : cible (mot, remplacement), `openSynonyms(editor)` (état d'affichage)
  upscaler.ts           Agrandisseur ×2 sur l'appareil (#78, lot 4) : liste du site (`readUpscalerManifest`), tuiles (`tileGrid`), pixels (`toPlanar`, `fromPlanar`), téléchargement vérifié et copie IndexedDB, `upscaleImage` ; upscaleWorker.ts : onnxruntime-web (WebGPU sur une vraie carte, sinon WebAssembly)
  names.ts              Annuaire de noms (#17) : pays livrés, genre, tirage avec graine sans les noms du projet (`pickNames`, `seeded`), chargement à la demande (`loadNames`) (fonctions pures)
  namesState.ts         Fenêtre « Proposer un nom » : cible et nom choisi (`openNames`, `openNamesForCard`, état d'affichage)
  typography.ts         Typographie à la frappe : guillemets, apostrophe, …, tiret, espaces insécables du français (smartType, fonction pure), selon les règles de typoRules.ts
  typoRules.ts          Règles typographiques de chaque langue (TYPO_RULES : guillemets, espaces, tiret, césure, CSV), quote, punct, csvSeparator, noms des langues (languageName, Intl) (pur)
  import/               Import d'un manuscrit depuis l'accueil : index.ts (choix selon l'extension, IMPORT_EXTENSIONS), manuscript.ts (paragraphes, chapitres et scènes à la NEO, projet roman), docx.ts (Word, fflate chargé à la demande), pdf.ts (PDF : lignes, éléments d'un scénario par leur retrait, paragraphes d'un roman ; pur, testé sur des PDF de l'app), scrivener/ (projet Scrivener zippé, `docs/plan-import-scrivener.md` : rtf.ts lecteur RTF maison, binder.ts classeur .scrivx, mapping.ts vers un projet roman, index.ts zip et fichiers utiles ; purs, testés)
  sceneNotes.ts         Carte Scène : ses anciennes notes passent dans son synopsis (fiche d'un roman, ligne « = » du Fountain d'un scénario), fonctions pures
  assistant.ts          Assistant personnage : questions par thème (l'essentiel d'abord), réponse rangée dans la fiche ou dans `reponses`, questions en attente (fonctions pures)
  trash.ts              Corbeille : carte supprimée → entrée de corbeille (place, fils, scène Fountain), et retour (fonctions pures)
  todos.ts              « À faire » : cases non cochées, passages à reprendre, questions en attente, cartes Question (fonctions pures)
  goto.ts               « Aller à » (Cmd/Ctrl+G) : pages, scènes, chapitres, passages à reprendre, notes, et ce qui répond à la saisie (fonctions pures)
  reading.ts            Lecture à voix haute : ce qui se lit (en-têtes en phrase, répliques par personnage), voix de chaque personnage, réglages de l'appareil (fonctions pures)
  markdownText.ts       Reconnaître un texte collé en Markdown, ==à reprendre== → <mark> (fonctions pures)
  focusText.ts          Mode focus : bornes de la phrase du curseur, modes de mise en valeur (fonctions pures)
  clip.ts               Coller un lien ou un texte sur le canevas : la carte proposée (fonction pure)
  research.ts           Date du jour, infos d'une page HTML (titre, auteur, image), ancien titre du cadre Recherche (fonctions pures)
  web.ts                readPage(url) : lit une page (HTTP de Tauri ou fetch), 20 s et 2 Mo au plus
  languagetool/         Vérification par LanguageTool, à la demande : api.ts (réglages `readLt`, service public, Premium ou serveur personnel, morceaux sous la limite, lecture des remarques, erreurs), textMap.ts (texte d'une partie du document et retour des positions, pur), extension.ts (soulignements en décorations, suivis et retirés quand leur passage change)
  shortcuts.ts          Liste des raccourcis clavier, pour la fenêtre d'aide (décrit, n'écoute rien)
  commandList.ts        Commandes de l'app en une seule liste (#26) : nom, raccourci, quand elles sont possibles, action ; lues par la barre des menus du Mac (appMenu.ts) et la palette (`paletteEntries`, `matchCommands`, `openPalette`, `runFromPalette`)
  projectList.ts        Page des projets (#27) : recherche, tri et filtre roman / scénario (`listProjects`, dès `LIST_TOOLS_MIN` projets), réglage de l'appareil (fonctions pures)
  resume.ts             « Reprendre là où j'en étais » (#27) : vue, scène et curseur de chaque projet, sur l'appareil (`captureSpot`, `readSpot`, `setCaretSource`)
  crashResume.ts        reprise après un plantage de WebKit (#215) : projet ouvert noté sur l'appareil, rouvert là où l'on en était quand la page se recharge (`page_reloaded` de lib.rs), une reprise automatique au plus par `RESUME_LOOP_MS`
  pitch.ts              Couverture du projet (tête de la Bible) : champs, lecture de cosmos.json, suggestions des pastilles (fonctions pures)
  relations.ts          Carte des relations (disposition des portraits, fils entre personnages) et images du tableau d'ambiance (fonctions pures)
  bibleSections.ts      Rubriques de la Bible : ordre et rubriques masquées, personnages regroupés (réglage de l'appareil)
  characterGroups.ts    Personnages de la Bible regroupés par rôle ou par groupe (#162), pur
  plotOrder.ts          Ordre des intrigues du projet (#158) : rang caché dans la fiche, tri, déplacement, pur
  bibleParts.ts         Parties de la Bible (Présentation, Personnages, Univers, Structure, Pour vous) : partie de chaque type, ordre de la Bible et de ses exports (bibleOrder), rangement dans une partie (fonctions pures)
  imageStyle.ts         Style des images générées du projet (`imageStyle` de cosmos.json, #207 à #210) : styles préréglés, « auto » selon le genre (`coverGenre`, `GENRE_STYLES`), « none », consigne personnalisée (léger, lu par le store et l'instantané MCP)
  bibleExport.ts        Réglages de l'export de la Bible (`bibleExport` de cosmos.json) : pour qui, parties, rendu, couleur, couverture, réglages nommés, nom de fichier daté (léger, lu par le store)
  inbox.ts              Cartes « À ranger » (`inbox: true`, laissées par l'ancien Carnet de l'iPhone) : `inboxCards`, `fileCards` (fonctions pures)
  wires.ts              Fiche d'un fil entre deux cartes (lot 7) : `histoire`, `enjeu`, `evolution`, bloc `wires` de cosmos.json à part des fils (fonctions pures)
  setups.ts             Préparer et payer (#119) : scène qui prépare l'autre bout d'un fil entre deux scènes (`setupOf`, `payoffOf`), bloc `setups` de cosmos.json à part des fils (`readSetups`, `setupsToMeta`), fils à l'envers dans l'ordre du récit (`setupProblems`) (fonctions pures)
  transitions.ts        Enchaînements à relire (#120) : enchaînements validés de cosmos.json (`readTransitions`, clé `transitions`), scènes nouvelles et coupées retenues sans relecture (`withNewScenes`), enchaînements nouveaux à relire (`transitionsToReread`), validation par ajout (`approveJunctions`) (fonctions pures) ; projectJunctions.ts : ordre du récit commun au store et à « Vérifier » (`junctionOrder`)
  screenplay/structure.ts  Actes et séquences écrits dans le scénario (#140) : sections notées `[[cosmos:act:<id>]]` et `[[cosmos:seq:<id>]]`, ou sections de l'auteur lues par leur profondeur (`structureOf`, `structureDepth`, `insertStructure`, `renameStructure`, `partChapters` pour « Organiser ») (fonctions pures) ; structureFold.ts : parties repliées, état de l'appareil (`useFoldedParts`)
  screenplay/series.ts  Série dans le Fountain (docs/plan-episodes.md, lot 1) : saisons et épisodes sont des sections notées (`seriesMark`, `seriesOf`, `allEpisodes`), texte d'un épisode (`episodeScript`, `withEpisodeScript`, `inEpisode`, `episodeOffset`, `episodeAt`, `episodeOfCard`), arbre (`addSeason`, `addEpisode`, `renameSeriesPart`, `setEpisodeSynopsis`, `moveSeriesPart`, `removeSeriesPart`), reprise des cartes Épisode (`adoptEpisodeCards`) (fonctions pures)
  screenplay/revisions.ts  Révisions de scénario (#18, docs/plan-revisions-scenario.md) : couleurs des passes (`REV_COLORS`), note ` [[cosmos:rev:<n>]]` (`revNote`, `readRevNote`), bloc `revisions` de cosmos.json (`readRevisions`, `revisionsToMeta`), ouvrir et fermer une passe, marquer ce qui a changé (`markChanged`), effacer (`clearMarks`), passes employées (`usedRevisions`) (fonctions pures)
  screenplay/lockedPages.ts  Pages et numéros de scène verrouillés (#18, lot 2) : libellé suivant (`nextLabel`), verrou pris sur la pagination du moment (`buildLock`), retrouvé dans le texte d'aujourd'hui (`resolveLock`), libellés des pages (`pageLabels`), numéros de scène (`assignSceneNumbers`) (fonctions pures, partagées par `typeset`, `editor/pages.ts` et le store)
  episodes.ts           Anciennes cartes Épisode (lot 6 de la Bible v2, avant novembre 2026 ; lues pour la reprise et par un roman qui en garde) : saisons (`seasonOf`, `bySeason`, numéros « 2.3 » dès deux saisons, lot 7), ordre de la saison, intrigues et personnages par les fils, grille intrigues × épisodes, épisodes où paraît chaque personnage, reprise des anciennes lignes `pitch.episodes` (fonctions pures)
  character.ts          Fiches (SHEET_FIELDS par type) et fiche d'un personnage : caractéristiques standard, questions gardées pour plus tard, reprise des anciennes cartes « à creuser »
  organize.ts           « Organiser le canevas » : cadres par type, par case du gabarit et par chapitre, scènes reliées (fonction pure)
  book.ts               Pages du livre (titre, dédicace, prologue…) et ordre de lecture du manuscrit (bookOrder)
  stats.ts              Statistiques du manuscrit (mots, pages, lecture) et objectifs d'écriture : jour, livre, échéance (`dailyTarget`), séance, scène, chapitre (`readGoals`, `reach`, `chapterWords`) (fonctions pures)
  manuscript.ts         Manuscrit d'un roman : mots, cartes citées dans le texte, textes sans carte (fonctions pures)
  ribbon.ts             Ruban du récit : longueur réelle de chaque case (mots, pages), repères BEAT_TARGETS, cases loin de leur place (drifts), courbe du récit (fortuneCurve) (fonctions pures)
  sceneMerge.ts         Fusionner deux scènes (#23) : synopsis bout à bout (`joinSynopses`), fils rattachés sans doublon (`mergeEdges`), commentaires (`mergeComments`), scénario sans traverser une section (`mergeScreenplayScenes`), scène suivante du récit (`nextInStory`) (fonctions pures)
  insertCard.ts         « Insérer dans une scène… » (#240) : types qui peuvent rejoindre une scène (`canInsertIntoScene` : Idée), texte d'un roman avant ou après celui de la scène (`insertNovelText`), blocs d'action d'un scénario au début ou à la fin du corps (`insertScreenplayText`), éléments reliés en tête (`linkedFirst`) (fonctions pures), et le pont vers le curseur du Manuscrit (`setCaretInserter`, `insertAtCaret`)
  citedCharacters.ts    Personnages à relier à une scène (#161) : texte des actions d'une scène (`actionText`), nommés sans fil et sans réplique (`citedToCheck`), scènes du récit concernées (`citedWithoutLink`, règle `citedUnlinked` de « Vérifier ») (fonctions pures)
  cardLinks.ts          « Relié à » au pied des cartes et fils masqués (fonctions pures)
  versions.ts           Versions d'une scène (1.13.0) : nom de fichier daté (`versionName`), en-tête écrit et relu (`versionFile`, `readVersionFile`), chemins sûrs (`isVersionName`, `versionPath`, `parseVersionPath`), dossier `SCENE_VERSIONS_DIR` (fonctions pures)
  reservations.ts       Réservation d'une scène dans un projet partagé (#131) : reservations/<appareil>.md lu et écrit (`readReservations`, `reservationsFile`), prendre, rendre, reprendre (`withReserved`, `withReturned`), qui tient chaque scène (`sceneHolders` : reprise la plus récente, sinon la plus ancienne), `heldByOthers`, `lostScenes`, demandes de rendre une scène (`withAsked`, `withoutAsk`, `sceneAsks`, ligne `ask:`), filtre « Scènes réservées » (`keptByHolder`, `holdersCount`) (fonctions pures) ; components/heldScenes.ts : scènes tenues en lecture seule dans les deux éditeurs (décorations colorées, frappe refusée en lisant aussi la sélection de la page, `HELD_EVENT`) ; HeldRails.tsx : filet de couleur dans la marge ; HeldBubble.tsx : bulle au clic (demander, reprendre) ; AskNotice.tsx : fenêtre en bas de l'écran quand un coauteur demande une scène que je tiens (Je la rends, Voir la scène, Plus tard pour la séance ; revient pour une nouvelle demande) ; mention « … écrit cette scène » posée après les synopsis cachés de l'en-tête (`afterHiddenSynopses`, sinon la règle qui les cache cassait et le synopsis paraissait deux fois) ; filets de la marge (HeldRails, SceneRail) à gauche des numéros de scène (`numberGutter`) ; PersonChip.tsx : pastille à l'initiale et à la couleur d'une personne (`initialOf`, `colorOf` d'authors.ts), aussi pour les commentaires ; SceneReservation.tsx : boutons de l'onglet Scène, repère des listes (`SceneShareMark`), `HolderFilterSelect`
  sceneJournal.ts       « Modifiée par… » d'un projet partagé (#131) : journal/<appareil>.md (`readJournal`, `journalFile`), scènes changées entre deux états du dossier (`editedScenes`), noté au plus toutes les 5 min (`withEdited`), dernière modification de chaque scène (`lastEdits`) (fonctions pures)
  seenScenes.ts         Changements des coauteurs (#135) : dernière visite de l'appareil (texte vu de chaque scène, IndexedDB `mondowrite-seen`, `loadSeen`, `saveSeen`), scènes à relire (`coauthorChanges`), mise à jour (`withSeen`, `acceptSeen`), auteurs (`changeAuthors`) (pures sauf la garde) ; components/CoauthorChanges.tsx : bandeau d'ouverture et fenêtre `changes` (comparaison, Accepter, Revenir à ma version)
  merge3.ts             Fusion à trois d'un projet partagé (#131) : cosmos.json clé par clé (`mergeMeta`), scenario.fountain scène par scène (`mergeFountain`), `mergeProjectFile` ; structureLock.ts : verrou « structure » (structure/<appareil>.md, `structureHolder`, `withClaim`)
  authors.ts            Qui écrit dans un projet partagé (#128, lot A de docs/plan-collaboration.md) : fichier auteurs/<appareil>.md lu et écrit (`readAuthorFile`, `authorFile`), commentaire inscrit (`withAuthorComment`), nom suivi (`withAuthorName`), auteur d'un commentaire (`commentAuthor`), noms montrés à partir de deux auteurs (`showsAuthors`), nom de plume sinon prénom (`collabName`) (fonctions pures)
  comments.ts           Commentaires ancrés (1.13.0) : fichier commentaires/<id>.md écrit et relu, identifiants sûrs (`isCommentId`), marques d'un HTML (`commentIdsIn`, `removeCommentMark`), notes Fountain `[[cosmos:comment:<id>]]` (`readCommentNotes`, `COMMENT_TYPES`), ordre du texte, ouverts pour « À faire »; suggestion d'un relecteur (#130, `suggestion`, ligne `>> texte` sous la citation), `replaceCommented`, `withoutCommentMarks`, `sameButComments` (fonctions pures)
  reviewer.ts           Mode Relecteur (#130) : réglage de l'appareil par projet (`mondowrite.reviewer`, `isReviewerOf`, `setReviewerOf`) ; roles.ts : relecteurs désignés par l'auteur (bloc `roles` de cosmos.json, `readRoles`, `withRole`, `withDeclined`, demande à écrire `pendingRequest`, `sharedPeople`), copie `reviewCopy` ; components/SharingBadge.tsx : pastille « Partagé · N » ; commentsZip.ts : commentaires et auteurs d'un .zip relu (`commentsFromZip`, `readEntries`) ; components/Reviewer.tsx : case des Réglages, « Reprendre les commentaires d'un .zip… », bandeau
  serviceCopies.ts      Copies de conflit des services de synchronisation (#132) : Dropbox, Google Drive, iCloud, OneDrive, Syncthing (`serviceCopyOf`, `findServiceCopies`, `splitServiceCopies`, `rootCopy`), fichier seulement en ligne (`isOnDemandError`) (pur) ; components/ServiceCopies.tsx : bandeau et fenêtre `copies` (comparer, garder l'une ou l'autre)
  footnotes.ts          Notes de bas de page (1.13.0) : `[^n]` et définitions en fin du fichier de la scène, écrits (`takeFootnotes`, `putFootnotes`) et relus (`readFootnotes`), note bornée (`cleanNote`) (fonctions pures)
  textDiff.ts           Différences entre deux textes (versions) : paragraphes alignés, puis mot à mot dans les paragraphes changés (`diffText`), Markdown lu sans ses marques (`markdownPlain`) (fonctions pures)
  pov.ts                Point de vue des scènes (1.13.0) : scènes racontées par un personnage dans l'ordre du livre (`narratedScenes`), nombre de scènes par narrateur (`narratorCounts`), personnages proposés et filtrés (`povChoices`, `matchChoices`), couleur stable de chaque narrateur (`narratorColors`, jetons `--pov-1` à `--pov-8`) (fonctions pures)
  threadFilter.ts       Lire le récit fil par fil (#117) : scènes d'une carte (fil, narrateur, ou citée), gardées par le filtre, écart entre deux scènes gardées (`threadPresence`, `keptByThread`, `threadGaps`, `canFollow`) ; poids de chaque intrigue et thème, et ceux reliés à aucune scène (#118, `threadWeights`, `unthreaded`, `WEIGHED_TYPES`) (fonctions pures)
  arcs.ts               Statistiques › Courbes : score cumulé de chaque personnage scène après scène (`cumulativeArc`), résumé (`arcSummary`), lecture en constats et questions (`arcNotes`), graduations (`arcTicks`) (fonctions pures)
  timeline.ts           Présence des intrigues, thèmes, personnages et lieux dans les scènes (fonction pure), lue par les pistes de la frise
  frise.ts              La frise (#173) : rangées, place des cartes, règle des pages et du minutage (`rulerMarks`, `timecode`, `pageToX`, `sceneAtX`), courbes par personnage, déplacements dans le Fountain (fonctions pures)
  plan.ts               Plan d'un roman : gabarits, cases, rangement des scènes, chapitres (fonctions pures)
  mentions.ts           Mentions « @ » d'une carte dans une autre : détection, cartes proposées, renommage, format (fonctions pures)
  media.ts              Images et documents des cartes : formats reconnus, noms de fichiers sûrs (isMediaName, isDocumentName), bornes de largeur d'une carte
  documents.ts          Cartes Document : titre crédible, année d'une date PDF, fiche (fonctions pures)
  pdfDocument.ts        pdf.js (legacy, chargé à la demande) : aperçu de la 1re page, métadonnées, rendu des pages de la liseuse
  imageSources.ts       Photos libres (Openverse sans clé, Pixabay, Unsplash) : requêtes (plugin HTTP de Tauri), réponses filtrées par source, crédit et licence, suivi Unsplash
  help.ts               Aide en ligne : guide publié sur GitHub Pages, dans la langue de l'interface, au chapitre de la vue en cours (`guideUrl`, `currentSection`, `openGuide`)
  appMenu.ts            Barre des menus du Mac, traduite (refaite au changement de langue), avec le menu Aide (guide, raccourcis, visite)
  systemFonts.ts        Polices installées (discussion #61) : commande `system_fonts` de l'app de bureau, sinon API Local Font Access, liste triée (`systemFonts`, `uniqueSorted`)
  settings.ts           Réglages de l'appareil : langue, apparence, présentation du séquencier, profil d'auteur, mises à jour (appliqués avant le premier rendu)
  secrets.ts            Clés d'IA, de photos et de LanguageTool Premium dans le trousseau du système (#30) : une entrée JSON (`readSecrets`, `writeSecrets`), migration depuis les réglages (`mergeSecrets`), écriture relue, repli sur les réglages (`initKeychain`, `setKeysInKeychain`)
  backups.ts            Sauvegardes hors du projet (#14, #15) : clé du projet (`backupKey`), noms datés (`backupName`, `backupDate`), rotation (`backupsToRemove`), rythme (`backupDue`), fiche `projet.json`, images citées (`mediaNamesOf`) (fonctions pures)
  updates.ts            Nouvelles versions (app de bureau) : comparaison des versions, dernière Release GitHub, plugin de mise à jour, état partagé (useUpdates)
  storeReview.ts        Note sur l'App Store (iPhone et iPad) : jours d'utilisation, moment de la demande (`reviewDue`, pure, testée), commandes `store_review` (lib.rs, StoreKit par dlopen), bouton d'À propos
  greeting.ts           Phrase d'accueil de la page des projets : moment de la journée, prénom, dernier projet (fonction pure)
  examples.ts           Grands exemples sur mondowrite.app : liste exemples.json, téléchargement vérifié (SHA-256), état de l'accueil
  feasibility.ts        Libellés de la couverture selon la forme (pitchLabels) et faisabilité d'un film tirée du scénario
  frameLevels.ts        Niveau d'un cadre (cadres qui le contiennent) et taille de son titre, de près et de loin (fonctions pures)
  profile.ts            Profil de l'auteur (prénom, nom, nom de plume, coordonnées ; parcours et œuvres pour la page « L'auteur » d'un dossier envoyé) : nom signé, lignes de contact, reprise de l'ancien nom d'auteur (fonctions pures)
  markdownCopies.ts     Copies Markdown du projet (markdown/ : manuscrit, bible, canevas), liens vers les fiches, versions du jour et nettoyage
  review/               Outils de relecture (fonctions pures, testées) : words.ts (#21 : mots outils fr, en, es, noms propres, mots les plus employés, répétitions proches), names.ts (noms presque identiques), checks.ts (points de l'onglet « Vérifier », scénario et roman), filter.ts (filtre par personnage), report.ts (Statistiques des personnages, CSV), silent.ts et capsExclusions.ts (personnages muets, #47), places.ts (Statistiques des lieux et décors, moment repris), crossings.ts (qui croise qui)
  vocab.ts              useVocab() : vocabulaire selon le type de projet (roman ou scénario)
  structureSources.ts   Lot IA 2, « Structure et Bible » : ce que les aides lisent du projet (cartes et texte des scènes, récit en paragraphes, scènes à dépouiller, cases du gabarit avec leurs scènes) (fonctions pures)
  mcp.ts                Assistant externe (#62) : réglage de l'appareil `mcp` (`readMcp`, `mcpAllows`), instantanés gardés ou retirés (`syncMcpAccess`), écriture après un enregistrement, au plus toutes les 5 s (`publishMcp`)
  mcpWrite.ts           Écriture par l'assistant externe (#62, lot 3) : cartes, types, champs et scènes désignés par l'IA (`findCard`, `cardTypeOf`, `resolveFields`), textes marqués « IA » (`iaHtml`, `iaFountain`), application d'une demande (`applyMcpRequest`, sur un `McpStore`) ; `mcpBridge.ts` le branche sur le store
  mcpLive.ts            Lectures de l'assistant externe faites par l'app ouverte (#62) : « À faire », commentaires, statistiques, « Vérifier », versions d'une scène, journal (`answerLive`, `LIVE_TOOLS`)
  mcpSnapshot.ts        Instantané d'un projet pour le serveur MCP : scènes dans l'ordre du récit avec leur texte (Markdown ou Fountain), cartes avec fiche en clair, fils, scènes qui les nomment (`buildMcpSnapshot`, pur)
  atelier.ts            Mode Atelier : réglage `aiMode`, marque `ia` dans le HTML (passages, mots, unmarkIa), champs `ia` d'une carte, journal ia-journal.md (ligne, ajout seul), note [[ia]] du Fountain, part de l'IA (fonctions pures)
  i18n/
    fr.ts               Textes de référence (type Messages)
    en.ts               Traduction anglaise
    langs.ts            Langues (tenues et de la communauté) : un fichier par langue chargé à la demande (#192 : LOADERS, loadLang, loadAllLangs, dictionary), noms (LANG_NAMES), part traduite (langCoverage), langues proposées (offeredLangs), détection (matchLang : pt-BR puis pt, confirmDetected)
    testSetup.ts        Tests : inscrit toutes les langues d'un coup (setupFiles de Vitest, #192)
    coverage.ts         Traduction partielle : complete (repli sur l'anglais), missingPaths, translatedShare, FREE_LISTS (pur, sans import, lu aussi par scripts/i18n.mjs)
    index.ts            useT(), getT(), fmt(), useAllLangs() (menu des langues)
  App.tsx               Accueil ou projet ouvert, sauvegarde auto (2,5 s après la dernière modif), Cmd/Ctrl+S
  components/
    Home.tsx            Accueil en pleine page : barre latérale d'actions, projets en couvertures ou en liste, nouveau projet en fenêtre ; HomeIcons.tsx : ses icônes
    TopBar.tsx          Logo et slogan, titre du projet, vues (sur téléphone : onglets en bas, avec une icône), statut, « À faire », bouton « Projets »
    InboxMenu.tsx       Bouton « À ranger · N » du canevas : cartes à ranger (montrer, rangé)
    usePhone.ts         Écran de téléphone (largeur ≤ 720 px) et vue affichée (`shownView` : l'ancienne vue `carnet` est le canevas)
    useMediaQuery.ts    Requête média suivie en direct (fenêtre, appareil déplié ou tourné)
    useReadingPlace.ts  Déplier, replier ou tourner l'appareil garde le même paragraphe en haut de l'écran (#273, tactile seulement)
    McpSettings.tsx     Assistant externe (#62) : « Autoriser un assistant externe », Connecter à Claude Desktop, Copier la configuration (onglet IA) ; accès du projet ouvert (onglet Ce projet)
    SystemFontField.tsx « Une police de l'ordinateur » (Réglages › Écriture) : nom tapé (champ affiché dans la police) ou choisi dans une liste maison où chaque nom s'écrit dans sa propre police
    Settings.tsx        Menu Réglages en colonnes (projet, appareil et photos, IA) : type de projet, langue, apparence, nom d'auteur (lu dans le profil), clés de photos, service d'IA
    SynonymsPanel.tsx   Fenêtre « Synonymes » (dialogue `synonyms`) : sens du mot, un clic remplace en gardant la casse
    NamePicker.tsx      Fenêtre « Proposer un nom » (dialogue `names`) : pays, genre, prénom et nom, « D'autres »
    ProfileDialog.tsx   Fenêtre « Toi, l'auteur » (dialogue `profile`) : prénom, nom, nom de plume, coordonnées, parcours, œuvres
    ExamplesPanel.tsx   « Grands exemples » de la page des projets : liste du site, téléchargement, ouverture
    FrameLabels.tsx     Titres des cadres vus de loin, dans une couche au-dessus des cartes
    BrandMark.tsx       Logo (constellation), pour la barre du haut et la page des projets
    Toile.tsx           ReactFlow : double-clic / bouton « + » / touche N = nouvelle carte, clic droit sur le fond = menu (PaneMenu.tsx, #146), appui long sur une carte = la soulève (sélection + ombre), étiquette de fil
    CardNode.tsx        Carte : type (bouton), titre, éditeur TipTap (créé à la demande, lazyEditor.tsx), menu « Transformer en… »
    lazyEditor.tsx      Texte riche créé à la demande : StaticBody (HTML du schéma, cardStatic.ts) puis LiveBody (TipTap) au premier clic, toucher ou focus
    useStableEditor.ts  useEditor de TipTap sans reconfiguration à chaque rendu (tous les éditeurs passent par lui)
    MentionNode.ts      Nœud TipTap d'une mention (insécable, porte l'identifiant de la carte citée)
    FrameNode.tsx       Cadre de regroupement : titre, redimensionnement, suppression
    useMediaUrl.ts      Adresse affichable d'une image de medias/ (hook)
    SuggestionMenu.tsx  Menu de suggestions partagé (cartes et complétion du scénario)
    Search.tsx          Recherche (loupe de la barre du haut, Cmd/Ctrl+F), par les mots ou par le sens, dans la vue en cours (#85)
    centerSelection.ts  Sélection d'un éditeur au milieu de la colonne qui défile (recherche, « Vérifier », questions de l'IA)
    (src/writingFind.ts : unités et passages des vues d'écriture, dernier passage choisi, occurrence suivante ou précédente)
    revealRow.ts        Ligne d'une scène du Plan ou du séquencier trouvée par la recherche : au milieu, marquée un instant (`is-found`)
    PaneMenu.tsx        Menu du clic droit sur le fond du canevas (#146)
    keepPlaceRun.ts     Garder sa place entre les vues (#144) : décision de keepPlace.ts appliquée au store
    moveBlocks.ts       Déplacer des lignes au clavier (#145) : commande pure, règles du livre et du scénario, extension MoveBlocks
    LinkedCards.tsx     Relier sans tirer de fil (#137, #138) : SceneLinks (personnages, intrigues, lieu d'une scène), CardScenes (scènes d'une carte)
    SemanticSearch.tsx  Mode « Par le sens » de la recherche : état (lecture du projet, progression, Annuler, résultats) et aller au passage (goToHit)
    FloatingEdge.tsx    Fil qui part du bord le plus proche (pas de point d'accroche fixe)
    BibleToc.tsx        Sommaire de la Bible, en cinq parties numérotées (« Pour vous » à part), et mode « Choisir et ranger » par partie
    Bible.tsx           Toutes les rubriques sur une page, groupées (le sommaire y mène), fiches modifiables, images, liens (délier), création d'une fiche ; portrait rond des personnages
    hyphenArrows.ts     Flèche bas qui restait bloquée sur un mot coupé par la césure (Chromium)
    BibleBody.tsx       Texte d'une fiche de la Bible, modifiable sur place (le corps de la carte)
    editorKit.ts        Extensions communes des éditeurs de texte : Markdown à la frappe et au collage, cases à cocher, « à reprendre »
    FormatBar.tsx       Barre de mise en forme au-dessus d'un texte sélectionné (gras, italique, listes, case, puis fiche, note, synonymes, commenter, chutier) ; rien sur téléphone, sans mise en forme sur iPad
    focusWriting.ts     Mode focus : phrase ou paragraphe en pleine encre (décorations ProseMirror) ; machine à écrire, hors du mode focus aussi (#267)
    TodoPanel.tsx       Bouton « À faire » de la barre du haut (Cmd/Ctrl+Maj+L)
    StructureTools.tsx  Lot IA 2 (1.9.0) : « Une question » d'une case vide (BeatQuestion), « Ce que le texte en dit » (RetroBible), dépouillement d'une scène (BreakdownSheet) et onglet « Dépouillement » des Statistiques (BreakdownStats), invitation après un import (RetroInvite)
    ImageGen.tsx        Images de référence générées (1.10.0) : « Générer une image » (fenêtre Photos, galerie), panneau (description sans noms propres, 1 à 4 images, Annuler, Garder), modèle d'image des Réglages, repère « IA » et crédit d'une image gardée, décompte des Statistiques
    Atelier.tsx         Mode Atelier : repère de la barre du haut, `useAtelier` (Annuler, erreurs), propositions champ par champ, variantes (barre de mise en forme, barre du scénario), synopsis, directions, brouillon de la couverture, fiche d'un secondaire
    iaMark.ts           Marque TipTap `ia` (<span data-ia>), commande `unsetIa`, `selectionHasIa`
    Updates.tsx         Bandeau « MondoWrite x.y.z est disponible », vérification au lancement (useLaunchUpdateCheck), réglage et bouton « Rechercher les mises à jour » (Réglages, À propos)
    Dialogs.tsx         Fenêtres « Raccourcis clavier » (Cmd/Ctrl+/), « À propos de MondoWrite », corbeille, liseuse, photos libres
    DialogClose.tsx     Croix commune des fenêtres (#263)
    GoToPanel.tsx       Fenêtre « Aller à » (dialogue `goto`) : champ, liste des endroits, Entrée et flèches
    InsertIntoScene.tsx Fenêtre d'insertion (dialogue `insert`, #240) : « Insérer dans une scène… » (fin ou début, scènes dans l'ordre du récit) ou « Insérer une idée ici… » (Idées écrites, au curseur du Manuscrit) ; ce qui est relié par un fil en tête
    CommandPalette.tsx  Palette de commandes (dialogue `commands`, Cmd/Ctrl + K) : les commandes possibles ici, Entrée et flèches
    ReaderBar.tsx       Lecture à voix haute : Écouter, Pause, Reprendre, Arrêter, et le choix des voix (flèche à côté d'Écouter)
    useReader.ts        Moteur de la lecture (speechSynthesis du système, une phrase à la fois), état partagé (useReaderState)
    readingMark.ts      Bloc en cours de lecture surligné (décoration, éditeur du scénario et du livre)
    DocumentViewer.tsx  Liseuse d'une carte Document : pages du PDF dessinées à mesure qu'elles arrivent à l'écran
    PhotoSearch.tsx     Recherche de photos libres : choix de la source, clé de l'appareil si besoin, grille de vignettes, photo choisie en carte Image ou dans une galerie
    Tour.tsx            Visite guidée : un panneau par étape, qui ouvre la vue dont il parle
    ProjectCover.tsx    Couverture du projet, première page de la Bible : jaquette (titre, couverture du livre ou affiche du film `CoverVisual`, tagline, pastilles), logline, résumé, comparables, volume, thèmes, note d'intention, « Écrire la série » (scénario)
    CoverAssistant.tsx  « Questionner » sur la couverture : une question par champ vide, la réponse va telle quelle dans le champ
    CharacterMotor.tsx  Moteur d'un personnage dans la Bible (Veut, A besoin de, Blessure et conflit intérieur ; antagoniste : Motivation, Force, Faille), type d'arc dessiné et arc en deux temps (Au début, À la fin)
    RelationsMap.tsx    Carte des relations (Bible, Personnages › Relations) : portraits sur les fils du canevas, liste des relations
    CardSheet.tsx       Fiche d'une carte selon son type : personnage (rôle, genre, âge…), lieu (époque, ambiance…), intrigue (question dramatique, enjeu…)
    SourceTools.tsx     Carte Lien ou Image dans la Bible : ouvrir la page, compléter auteur et date depuis la page
    Gallery.tsx         Photos d'une fiche dans la Bible : ajout, agrandissement, image principale, description par l'IA (lieu)
    CharacterAnswers.tsx  Réponses aux questions de l'assistant (`reponses`), repliées sous la fiche d'un personnage, modifiables
    SceneDraft.tsx      Texte d'une scène vu depuis sa carte : aperçu (canevas, Bible), éditeur du manuscrit dans la carte agrandie, synopsis en filigrane
    ScriptSceneEditor.tsx  Une scène du scénario écrite dans sa carte agrandie : éditeur au format standard limité au corps de la scène, synopsis Fountain
    SceneLength.tsx     Longueur d'une scène en huitièmes (#44) : « 1 2/8 p. » à l'écran, en toutes lettres pour un lecteur d'écran ; `useSceneEighths` (scénario entier, par carte) pour le séquencier, la liste des scènes et le dépouillement
    SceneStatusPicker.tsx  Statut d'une scène (pastille, menu déroulant) et sa pastille seule pour les listes
    CommentsPanel.tsx   Onglet « Commentaires » de la colonne de droite (Manuscrit et Scénario) : citation qui mène au passage, texte modifiable, Résoudre, « Résolus · N », Supprimer (annulable)
    commentMark.ts      Marque TipTap `comment` du texte des scènes, `markComment` (sélection d'une seule scène), `commentRange`, `commentStyle` (surlignage des seuls commentaires ouverts)
    footnote.ts         Nœud TipTap `footnote` (appel d'une note, atome en ligne, texte en attribut, numéro par compteur CSS), `insertFootnote`, Cmd/Ctrl + Alt + F
    LanguageToolBubble.tsx  LanguageTool dans le Manuscrit et le Scénario : `useLanguageTool` (menu ⋯ : la scène en cours, ou tout le texte), `LanguageToolLive` (pendant la frappe), état de la vérification, bulle d'une remarque (corrections, Ignorer, Précédent, Suivant, Échap)
    FootnotePopover.tsx Fenêtre d'une note sous son appel : texte, Entrée ou Échap pour revenir au texte, note vide retirée, « Supprimer la note »
    BackupsDialog.tsx   Fenêtre « Sauvegardes » (dialogue `backups`, `openBackups`) : sauvegardes datées du projet ouvert ou de tous les projets, « Sauvegarder maintenant », « Ouvrir cette sauvegarde » (nouveau projet)
    VersionsDialog.tsx  Fenêtre « Versions de la scène » (dialogue `versions`, `openVersions`) : garder (titre facultatif), liste, lecture, comparaison, revenir, copier, renommer, supprimer (annulable)
    PovPicker.tsx       Point de vue d'une scène (1.13.0) : pastille à côté du statut, menu qui cherche ou crée un personnage (`createPov`), rond du narrateur (`PovAvatar`), « Narrateur de N scènes » dans la fiche d'un personnage de la Bible (`PovScenes`)
    PaperbackPanel.tsx  Fenêtre « Livre broché (KDP) » (menu Exporter) : réglages, nombre de pages et dos, enregistrement des deux PDF
    FullCoverSection.tsx  Couverture complète dans la fenêtre « Livre broché (KDP) » (#78) : réglages, contrôles, aperçu du vrai PDF (pdf.js), enregistrement
    ReplacePanel.tsx    Fenêtre « Rechercher et remplacer » (Cmd/Ctrl+Maj+H) et « Renommer partout » (menu d'une carte)
    TrashList.tsx       Fenêtre « Corbeille » (remettre, supprimer pour de bon, vider) et message « … est dans la corbeille · Annuler »
    TrashBin.tsx        Dessin de la corbeille du message (couvercle et bac)
    ViewPill.tsx        Pastille des vues, qui s'étire vers la vue choisie (#265)
    useSaveTick.ts      Coche montrée après un enregistrement demandé
    TrashIcon.tsx       Icône des boutons « Mettre à la corbeille »
    MoreMenu.tsx        Menu « ⋯ » commun (1.11.1) : actions secondaires des barres et des lignes, la corbeille en dernier et en rouge
    FocusBar.tsx        Mode focus à la iA Writer (1.11.0) : barre qui s'efface à la frappe, compteur, plein écran (useFocusChrome)
    CharacterAssistant.tsx  Assistant personnage, dans la fiche d'un personnage : une question à la fois, questions « À creuser », synthèse par l'IA
    CharacterInterrogation.tsx  Onglet « Interroger » de l'assistant (IA branchée) : conversation d'affichage, « Garder » une réponse (`keepInterviewAnswer`)
    ScreenplayView.tsx  Vue Scénario : liste des scènes (avec leur synopsis), feuille, panneau « Dans cette scène »
    SeriesEpisodes.tsx  Série : rubrique « Épisodes » de la Bible (saisons, titres et synopsis modifiables, Écrire l'épisode)
    useExportScript.ts  Série : partie exportée (épisode ouvert, saison, épisode, tout), `exportParts`, `exportScriptOf`
    EpisodePicker.tsx   Série : sélecteur de l'épisode écrit dans la vue Scénario (flèches, menu : « Tout le scénario », chaque épisode, « Nouvel épisode »), `useEpisodeLabel`
    SynopsisField.tsx   Synopsis d'une scène, modifiable sur place (volet des scènes et séquencier)
    RevisionPanel.tsx   Fenêtre « Révisions » (dialogue `revisions`, menu ⋯ du Scénario) : passe ouverte, passes passées avec leur nombre de lignes, ouvrir une passe (couleur, date, nom), « Nouvelle version propre », pages verrouillées (Verrouiller, Déverrouiller avec confirmation)
    TitlePage.tsx       Page de titre du scénario (page de garde), modifiable sur place
    Plan.tsx            Vue Plan d'un roman, en liste, en fiches ou en frise : gabarit au choix, cases où ranger les scènes, scènes à placer
    StoryRibbon.tsx     Ruban du récit (barre du Manuscrit, sous la barre du Scénario) : cases, repères, scène en cours, intrigues et courbe à la demande ; useRibbon.ts le calcule (aussi pour « Vérifier »)
    StoryCircle.tsx     Cercle de Dan Harmon dessiné en cercle (Plan, séquencier)
    TemplatePicker.tsx  Choix du gabarit (Plan, séquencier) et éditeur de « Mes gabarits » (<dialog> natif) ; useBeatText.ts donne nom et aide d'une case, gabarit livré ou de l'auteur
    Frise.tsx           La frise (#173) : `FriseBoard` (présentation du Plan et du séquencier, ruban agrandi), `RibbonBoard` (séparateur), `SceneSheet` (fiche de la scène) ; boardState.ts : ruban ouvert, hauteur, groupes repliés (appareil)
    Sequencier.tsx      Vue Plan d'un scénario, en liste, en fiches ou en frise : gabarit, synopsis, personnages, longueur, réordonnancement
    VracDialog.tsx      Fenêtre « Du vrac aux cartes » (dialogue `vrac`) : texte collé, propositions à cocher, « Créer les cartes »
    AiReview.tsx        Relecture par l'IA : groupe du menu IA (`AiReviewActions`), lancement par paquets avec Annuler (`runReview`), questions de la session (`useAiReview`), section « Questions de l'IA » de « Vérifier » (`AiQuestions`)
    AiMenu.tsx          Bouton « IA » (si un service est branché) : Ranger les idées, Vérifier la cohérence
    ArcStats.tsx        Onglet « Courbes » des Statistiques : une courbe cumulée par personnage (SVG) et sa lecture
    StatsPanel.tsx      Fenêtre « Statistiques » : personnages, lieux, qui croise qui, int./ext. et jour/nuit (useProjectStats)
    BibleExportDialog.tsx Fenêtre « Exporter la Bible » : pour qui, parties (cocher, ranger), rendu, réglages nommés, PDF / Word / Markdown, aperçu du vrai PDF (pdf.js)
    ScriptPdfPanel.tsx  Fenêtre « Exporter le scénario en PDF » : contenu, impressions en plus, en-tête, filigrane, aperçu de la 1re page
    WebPagePanel.tsx    Fenêtre « Page web jouable » d'un roman interactif (#122, #124, #125) : forme (.html ou .zip pour itch.io), qualité des images et poids, retour au choix précédent, thème, CSS personnalisé, enregistrement
    ExportMenu.tsx      Bouton « Exporter » : scénario (PDF, Fountain, FDX, Word et Word pour relecture) ou manuscrit (PDF, Word, EPUB, Markdown), et bible (sa fenêtre)
    ExportChecks.tsx    « Avant d'exporter » (#260) : la ligne à déplier des fenêtres « Livre numérique » et « Livre broché »
    EpubPanel.tsx       Fenêtre « Livre numérique (EPUB) » (#260), téléphone compris : bilan, style du livre, lettrine, couverture ; aussi l'EPUB d'un livre-jeu, sans style
    usePagination.ts    Pagination du scénario courant (hook)
    Manuscript.tsx      Vue Manuscrit d'un roman : tout le livre dans un seul éditeur (BookEditor.tsx, scènes à la suite dans l'ordre du Plan), mise en pages comme un livre, statistiques et objectifs, panneau « Dans cette scène »
  screenplay/           Scénario Fountain, sans dépendance à React (testé par Vitest)
    model.ts            Screenplay, ScreenplayElement : liste plate d'éléments
    rules.ts            Règles de détection Fountain, partagées par le parseur et le sérialiseur
    parse.ts            Fountain → modèle
    serialize.ts        Modèle → Fountain (lignes vides et marqueurs de forçage)
    link.ts             Lien en-tête de scène ↔ carte Scène ([[cosmos:id]]), fonctions pures
    scenes.ts           Lecture par scènes : liste, personnages qui parlent, décor
    layout.ts           Gabarit de page (Letter, A4) : source unique pour le compteur et le futur PDF
    paginate.ts         Estimation des pages par comptage de lignes
    eighths.ts          Longueur d'une scène en huitièmes de page (#44) : `eighthsOf` (arrondi au huitième supérieur, au moins 1/8), `formatEighths` (« 3/8 », « 1 », « 1 2/8 »), `eighthsByCard`, lignes de paginate.ts (fonctions pures)
    breakdownSheets.ts  Feuilles de dépouillement (#244) : une par scène non omise (numéro écrit ou rang, en-tête, décor, int./ext., moment, page, huitièmes, synopsis, personnages qui parlent, six catégories de la fiche), CSV une ligne par élément (`breakdownCsv`) (fonctions pures)
    omit.ts             Scènes omises (#46) : en-tête « OMIS » qui garde la place et le numéro (`omitScene`), note `[[cosmos:omitted:<id>]]` (`OMITTED_RE` de rules.ts), retour du texte à sa place (`unomitScene`, `omittedIndex`), `isOmitted` (fonctions pures)
    sequence.ts         Blocs (scènes, sections) et déplacement d'une scène entière
    sceneText.ts        Corps d'une scène (après en-tête et synopsis, jusqu'à la scène ou la section suivante), aperçu en texte
    template.ts         Gabarits du séquencier : cases = sections Fountain marquées [[cosmos:beat:<clé>]]
    import.ts           Fichier Fountain (ou Screenplay déjà lu, importScreenplayModel) → projet scénario (cartes Scène, Personnage, Décor)
    fdxImport.ts        Fichier Final Draft (.fdx) → Screenplay (types de paragraphes, dialogue simultané, page de titre)
    titlePage.ts        Champs de la page de titre (titre, auteur, contact…) ↔ clés du fichier Fountain
    export/             Exports : typeset.ts (composition en pages), pdf.ts, fdx.ts, docx.ts (Word, styles par élément, commentaires, présentation relecture, #249), breakdownPdf.ts (feuilles de dépouillement, une page par scène et des pages « (suite) », #244), index.ts (chargés à la demande), scriptPrint.ts (réglages du PDF, `scriptPdf`)
    editor/             Éditeur TipTap : un nœud bloc par élément
      nodes.ts          Schéma (six éléments éditables + « preserved » pour le reste)
      convert.ts        Screenplay ↔ document ProseMirror (un élément = un nœud de premier niveau)
      keymap.ts         Tab, Maj+Tab, Entrée, Maj+Entrée, Retour arrière, Échap
      autodetect.ts     Détection à la frappe (int., ext., parenthèse) et majuscules
      autocomplete.ts   Suggestions : personnages, extensions, préfixes, décors, moments (fonctions pures)
      adopt.ts          Une scène ou un personnage écrits à l'instant reçoivent leur carte sur le canevas
      pages.ts          Découpage de la feuille en vraies pages (A4, Letter) par décorations ProseMirror ; (À SUIVRE) et nom (SUITE) quand une réplique est coupée entre deux de ses éléments
      continued.ts      (SUITE) affiché après le nom d'un personnage qui reprend après une action (décoration, réglage `scriptPdf.resumes`)
      index.ts          screenplayExtensions() : l'assemblage
  ai/                   IA facultative (rien n'est appelé tant que l'auteur n'a pas choisi un service)
    structure.ts        Lot IA 2, « Structure et Bible » : Ranger les fils, question d'une case vide, rétro-bible, dépouillement ; consignes et lecteurs stricts (citation retrouvée par `locate`, sinon écartée) (fonctions pures)
    atelier.ts          Mode Atelier : consignes et lecteurs (variantes, synopsis, directions, brouillon de la couverture, fiche d'un secondaire), réponses relues en texte brut
    imageGen.ts         Images de référence générées (mode Atelier, 1.10.0) : services capables (OpenAI, OpenRouter), requête, lecture prudente (base64 reconnu à sa signature, adresse d'un hôte attendu), description d'après la fiche, retrait des noms de personnes, consigne, marque `iaImages` ; #52 : couverture (`describeCover`), scène illustrée (`sceneCast`, `castDescription`), images de référence (`referenceRequest` : édition multipart d'OpenAI, chat d'OpenRouter, `readChatImages`) (fonctions pures sauf `generateImages`)
    providers.ts        Services (Claude, abonnement ChatGPT, OpenAI, OpenRouter, Ollama, LM Studio, Apple) : requêtes (plugin HTTP de Tauri, API native d'Ollama), lecture des réponses, erreurs
    apple.ts            Apple Foundation Models (1.10.0) : disponibilité (`fm_availability`, `isOffered`), réponse par le pont Swift (`appleComplete`, Annuler par `fm_cancel`), erreurs du modèle en clair (`appleError`)
    limits.ts           Limites de chaque service (`PROVIDER_LIMITS`, testées) : actions refusées (`allows`), paquets plus petits (`packBudget`, `takeWithin`), vrac (`vracLimit`), place dans la fenêtre (`fitReply`)
    image.ts            Photo préparée pour une IA qui lit les images (réduite, JPEG, base64)
    vrac.ts             « Du vrac aux cartes » : consigne, relecture (passages retrouvés dans le texte de l'auteur, `locate`), fils gardés, grille (fonctions pures)
    tasks.ts            Consignes et relecture des réponses : Ranger, interview, synthèse, description d'un lieu, cohérence (fonctions pures), recopiées dans docs/prompts-ia.md
    review.ts           Relecture par l'IA (1.9.0) : scènes dans l'ordre du récit (`novelScenes`, `screenplayScenes`), paquets (`packScenes`), marqueurs de temps fr et en sans IA (`timeMarkers`), répliques d'un roman (`proseLines`), consignes (cohérence scène par scène, chronologie, voix, lecteur bêta), lecteur strict `parseReview`, élément du scénario où aller (`elementFor`) (fonctions pures)
    interrogate.ts      « Interroger le personnage » : extraits bornés des scènes où il paraît, consigne en personnage, relecture (texte brut, noms propres inconnus du projet) (fonctions pures)
    semantic.ts         Recherche par le sens (service local seulement) : requêtes d'embeddings (Ollama /api/embed, LM Studio /v1/embeddings), vecteurs vérifiés, découpage en passages, cosinus et classement (purs, testés), index de la session (SemanticIndex)
  assets/names/         <pays>.json : prénoms (f, m, x) et noms (l) par pays, fabriqués par scripts/names/build.mjs d'après les données de Faker
  export/               Exports du manuscrit et de la bible, fabriqués dans l'app (aucun outil externe)
    doc.ts              Modèle de document commun (chapitres, blocs) ; HTML des cartes et du manuscrit → blocs
    text.ts             Markdown, Word (.docx) et EPUB 3
    epubCover.ts        Couverture de l'EPUB (#257) : le premier plat du livre broché en JPEG ; projectCover.ts : celle du projet ouvert
    zip.ts              Archive ZIP sans compression, pour le .docx et le .epub
    prose.ts            Mise en page du PDF au format manuscrit, Shunn si `ExportDoc.shunn` (pure, testée)
    pdf.ts              Dessin du PDF (pdf-lib, chargé à la demande)
    printOptions.ts     Réglages du livre broché (`print` de cosmos.json) : formats, papier, grand fond, dos (léger, lu par le store)
    paperback.ts        Livre broché KDP : césure, lignes justifiées, pages (belles pages, folios, titres courants, sommaire), gabarit de couverture (pur, testé)
    paperbackPdf.ts     Dessin du livre broché et du gabarit (Crimson Text, motifs `hyphen`, chargés à la demande)
    coverDesign.ts      Réglages de la couverture complète (`coverDesign` de cosmos.json, #78) : cadrage, place du titre, titre déjà sur l'image, fond de la quatrième, couleur du dos, présentation de l'auteur, ombre, police (léger, lu par le store)
    bookStyles.ts       Styles du livre (`bookStyle` de cosmos.json, #258) : polices, interligne, numéro de chapitre, lettrine et séparateur de Classique, Littéraire, Contemporain et Imaginaire (léger, lu par le store)
    epubFile.ts         L'EPUB d'un roman : manuscrit, images, couverture et style, pour la fenêtre et le texte suivi d'un roman interactif
    preflight.ts        Bilan avant export (#260), pur : scènes vides, passages à reprendre, commentaires, texte de l'IA, images sans description ou trop petites
    epubStyles.ts       Les mêmes styles dans l'EPUB (#259) : en-tête de chapitre, séparateur, feuilles de style
    coverFonts.ts       Polices du titre et du nom de la couverture complète (#78, lot 2) : six jeux, hauteur des capitales, jeu conseillé par genre (`GENRE_FONTS`), repli sur le classique (`coverFontFor`) (pur)
    fullCover.ts        Couverture complète KDP (#78) : cadrage de l'image, titre et nom du premier plat, texte du dos, quatrième hors du code-barres, contrôles (résolution, texte trop long, titre), encre lisible (pur, testé)
    coverImage.ts       Image du premier plat préparée dans le navigateur : cadrée, en JPEG, couleur du bord, lumière des zones du titre et du nom, fond flouté de la quatrième (chargé à la demande)
    biblePack.ts        Contenu du PDF de la Bible pour un lecteur (moi : tout ; tiers : dossier de présentation ou bible de série) : sections et blocs (pur, testé)
    bibleThemes.ts      Rendus du PDF de la Bible (Sobre, Éditorial, Nuit) : polices, couleurs du papier, tailles, couleurs d'accent
    bibleLayout.ts      Mise en pages du PDF de la Bible : couverture, une page par partie, blocs insécables, coupure des paragraphes (pur, testé)
    biblePdf.ts         Dessin du PDF de la Bible (pdf-lib, chargé à la demande)
    bibleFonts.ts       Polices du PDF et du Word de la Bible : WOFF de Fontsource (convertis par woff.ts) et Crimson Text, lues une fois par séance
    bibleDocx.ts        Bible au format Word avec la mise en page du PDF (#211) : même `BiblePack`, styles nommés du rendu, couverture, en-tête (STYLEREF) et folio, blocs en tableaux insécables, polices embarquées obfusquées (pur, testé)
    bibleBackdrop.ts    Fond de la couverture du PDF de la Bible : couverture agrandie, floutée, voilée et fondue dans la jaquette, ombre de l'affiche, en JPEG (canvas, chargé à la demande)
    woff.ts             WOFF 1.0 → police ordinaire (tables décompressées par DecompressionStream), pour fontkit
    outline.ts          Signets d'un PDF (dictionnaire /Outlines écrit à la main)
    images.ts           Images d'un document à exporter : lues dans medias/, réduites, en JPEG (chargé à la demande)
    canvas.ts           Export du canevas : texte par cadre dans l'ordre de lecture (Word, Markdown), taille de l'image (fonctions pures)
    canvasImage.ts      Image du canevas (html-to-image) et PDF A4 ou A1 qui la porte (chargé à la demande)
    projectDocs.ts      Documents du projet ouvert (manuscritOf, bibleOf, canvasOf), communs au menu Exporter et aux copies Markdown
    index.ts            exportDocument() : formats, noms de fichier, imports dynamiques
  webCopyReminder.ts    Version web sans dossier (#223) : rappel de copie (.zip) et place presque pleine à l'accueil (copyNotice, pur)
  capabilities.ts       Ce que la plateforme permet (#226) : assistant IA (canUseAssistant), lecture des pages (canReadPages), version web (inBrowser)
  pwa.ts                Version web installable (#224) : service worker, nouvelle version à recharger, fichiers ouverts depuis le système (launchQueue)
  webStats.ts           Version web publiée : une visite par ouverture comptée par GoatCounter (#242), image vers `/count`, jamais dans l'app
  storage/
    paths.ts            Format du dossier projet
    index.ts            Choix du stockage, serialize / deserialize
    recents.ts          Liste des projets connus de l'appareil (localStorage, réglage de l'appareil)
    markdown.ts         Carte ↔ fichier .md (frontmatter), nettoyage HTML
    browser.ts          Dossiers simulés dans localStorage, une clé par projet
    tauri.ts            Vrais dossiers sur disque : un par projet (choisi sur ordinateur, privé sur mobile)
    webFolder.ts        Version web (#222, `--mode web`) : vrais dossiers choisis dans Chrome, Edge, ChromeOS (poignées gardées dans IndexedDB)
    webLocal.ts         Version web sans accès aux dossiers (#223, Safari, Firefox) : projets dans IndexedDB, reprise des projets de localStorage
  motion.ts             Animations que le CSS ne sait pas faire : listes réordonnées, carte agrandie, corbeille (#265)
  styles.css            Jetons de couleur (clair, sombre), base, accueil, barre du haut ; puis styles/ : canvas.css, bible.css, screenplay.css, writing.css…, puis pieces.css (boutons, onglets communs), windows.css (fenêtres), motion.css (animations) et phone.css, importés dans cet ordre par main.tsx
  assets/fonts/         Courier Prime (PDF manuscrit et scénario) et Crimson Text (livre broché) en TTF, licences OFL jointes
  assets/demo/          Trois gravures de Gustave Doré (1862, domaine public), en JPEG réduit, pour le projet d'exemple
scripts/pwa/            Version web installable (#224) : plugin.mjs (manifeste, icônes, listes du cache, .htaccess d'OVH, seulement avec --mode web), sw.js (service worker), icons.mjs (icônes depuis icon.svg)
.github/workflows/web.yml  Version web (#225) : construite et envoyée par FTP sur OVH (mondowrite.app/app/) à la publication d'une version
src-tauri/              Coquille Rust (peu de code : plugins + permissions)
src-tauri/src/secrets.rs   Commandes `secret_get`, `secret_set`, `secret_delete` (crate keyring : une seule entrée, service `app.cosmos.ecriture`, compte `api-keys` ; Android : « non pris en charge »)
src-tauri/src/mcp.rs       Assistant externe (#62) : serveur MCP de `--mcp` (main.rs, avant Tauri ; JSON-RPC sur stdio, lecture seule des instantanés de `$APPDATA/mcp/`) et commandes `mcp_publish`, `mcp_keep`, `mcp_live`, `mcp_take`, `mcp_answer`, `mcp_client_config`, `mcp_claude_state`, `mcp_connect_claude` ; outils d'écriture transmis à l'app ouverte
src-tauri/src/fonts.rs     Commande `system_fonts` (crate fontdb, MIT : familles des polices installées, ordinateur seulement)
src-tauri/src/apple_fm.rs  Commandes `fm_availability`, `fm_complete`, `fm_cancel` (pont Swift si `cfg(mondowrite_fm)`, sinon « non pris en charge »)
src-tauri/apple/MondoWriteFM/  Paquet Swift du pont vers FoundationModels (trois fonctions C), compilé par build.rs (swift-rs) sur Mac pour macOS et iOS arm64
.github/workflows/      ci.yml (vérification), release.yml (installeurs 3 systèmes), dco.yml (Signed-off-by sur chaque commit d'une pull request d'un contributeur)
.github/ISSUE_TEMPLATE/ traduction.yml (proposer une langue, signaler une erreur de traduction) ; pull_request_template.md
docs/guide/             Guide de l'utilisateur (fr, en, es) : HTML, captures, PDF fabriqués par scripts/guide/ (voir son README)
scripts/guide/          common.mjs (texte préparé), shots.mjs (captures avec playwright-core), build.mjs (PDF A4 : sommaire paginé, signets), site.mjs (site web de l'aide en ligne)
```
