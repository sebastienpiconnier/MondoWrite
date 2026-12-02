# Plan : collaboration (lot 16)

> **Statut : lots A (#128), C (#131), F (#135), D (#132) et B (#130) codés le 30 novembre 2026, à essayer par l'auteur. Lot E (#129) codé le 2 décembre 2026 (relecture régulière, bandeau hors d'iCloud), à essayer sur appareil (protocole ci-dessous). Guide : chapitre « Écrire à plusieurs » rédigé le 1er décembre 2026 (fr, en, es).**

Écrire à plusieurs et faire relire, **sans compte ni serveur** : le projet reste un dossier de fichiers Markdown et
Fountain, partagé par le service que les auteurs utilisent déjà (Dropbox, OneDrive, Google Drive, iCloud Drive).
Décidé le 23 novembre 2026. Les issues du lot (jalon « Lot 16 · Collaboration ») renvoient à ce plan.

## Principes

- **Pas de compte, pas de cloud MondoWrite, pas d'API des services.** On ne se branche ni sur l'API de Dropbox, ni sur
  Microsoft Graph, ni sur l'API de Google Drive (OAuth, application déclarée, audit de sécurité payant chez Google pour
  l'accès complet au Drive). Le partage se fait par l'application de synchronisation du service, sur l'ordinateur.
- **Pas de temps réel.** Pas de CRDT ni de serveur relais : contraire à « l'œuvre appartient à l'auteur », et trop lourd.
  La collaboration est asynchrone : chacun à son tour sur une scène, l'app prévient et ne perd jamais un texte.
- **Invisible pour qui écrit seul.** Rien ne change tant que le projet n'est pas partagé (aucun bouton, aucun nom affiché).
- **Le format reste un contrat.** Tout ajout est facultatif et lisible par les versions d'avant (clés inconnues gardées).

## Ce qui existe déjà (à prolonger, pas à refaire)

- Verrou par appareil (`src/lock.ts`, dossier `verrous/`, un fichier par appareil pour éviter les copies en conflit,
  battement 45 s, périmé à 150 s) : un projet ouvert ailleurs s'ouvre en lecture seule, avec « reprendre la main ».
- Modifications faites hors de l'app (`conflicts.ts`, `diffDisk` à trois versions) : changé ailleurs, on reprend ;
  changé des deux côtés, copie « … (MondoWrite).md » et bandeau de choix.
- Écriture sûre (`writeSafely`), surveillance du dossier (`storage.watch`), sauvegardes hors du projet.
- Commentaires ancrés (`commentaires/<id>.md`), versions d'une scène (`versions/`), profil de l'auteur (`settings.profile`).

## Lot A · Identité (#128)

- Profil : nom affiché dans le projet (nom de plume, sinon prénom, déjà dans `settings.profile`) et une couleur choisie
  (`collabColor`, « 1 » à « 8 », palette `--pov-*`, sinon tirée de l'identifiant de l'appareil). Réglage de l'appareil.
- **Fichier par appareil `auteurs/<appareil>.md`** (dans `TEXT_DIRS`, comme les verrous : un appareil n'écrit que le
  sien, donc jamais de copie en conflit) : nom, couleur, identifiants des commentaires écrits sur cet appareil. Le
  fichier d'un autre appareil est gardé tel quel, jamais réécrit.
- **Le titre des commentaires ne change pas** (« ## <id> · <date> ») : la 1.52.0 et avant sautent un commentaire dont le
  titre a un champ de plus (`HEAD_RE` de comments.ts), puis l'effacent en réenregistrant. L'auteur est donc lu dans
  `auteurs/`, jamais dans `commentaires/`. Une version d'avant ignore `auteurs/` et n'y touche pas.
- Le verrou de l'appareil porte aussi le nom de la personne (`Lock.who`, facultatif) : « ouvert par Camille (Mac) ».
- Les noms ne s'affichent que si le projet a au moins deux auteurs (deux noms différents dans `auteurs/`) : rien ne
  change pour qui écrit seul, même sur plusieurs appareils.

## Lot B · Mode Relecteur (#130)

- Par appareil et par projet : « J'ouvre ce projet en relecteur ». Le texte n'est pas modifiable ; on peut commenter et
  **suggérer** (remplacer, insérer, supprimer un passage).
- Une suggestion est un commentaire d'un genre à part : citation exacte du passage et texte proposé, dans
  `commentaires/<id>.md` (même fichier, même ancrage). Jamais appliquée seule.
- L'auteur l'accepte (le passage est remplacé, une version de la scène gardée avant, une étape d'annulation) ou la refuse.
- Fonctionne avec un dossier partagé ou un .zip échangé (export, puis « Reprendre les commentaires de ce .zip »,
  qui ne reprend que `commentaires/`).
- [x] Codé le 30 novembre 2026 (`reviewer.ts`, `commentsZip.ts`, `components/Reviewer.tsx`) : réglage « Relire ce projet
  (mode Relecteur) » dans Réglages › Ce projet, gardé sur l'appareil (`mondowrite.reviewer`), bandeau tant qu'il est
  allumé. Texte tenu dans les éditeurs (frappe, collage, mise en forme, Tab) et par le store (`setManuscriptText`,
  `setScreenplay` n'acceptent que les marques de commentaire). Suggestion = commentaire avec une ligne `>> texte` sous la
  citation (`>>` seul : supprimer ; une version d'avant la lit comme première ligne du commentaire et la réécrit à la
  même place). L'auteur l'accepte (version de la scène gardée, passage remplacé, commentaire résolu) ou la refuse
  (résolu, suggestion lisible). « Reprendre les commentaires d'un .zip » rattache chaque commentaire à son passage
  quand la citation se retrouve mot pour mot. Écart : une insertion se propose en remplaçant un passage voisin.
- [x] Retours du 1er décembre 2026 : rôles par personne (`roles.ts`, bloc `roles` de cosmos.json, « Partagé avec »
  dans Réglages › Ce projet et pastille « Partagé · N » de la barre du haut) ; un relecteur désigné ne sort pas seul
  du mode, il « Demande à écrire » (ligne `request` de son fichier auteurs/), l'auteur accepte ou refuse ; « Projet
  pour relecture (.zip) » (Exporter) donne une copie `reviewCopy` qui reste en relecture. Un relecteur ne résout pas
  et ne touche qu'à ses commentaires. Une suggestion acceptée garde la marque et le texte remplacé (ligne `>>- …`) :
  « Revenir au texte d'avant » (une suppression acceptée renvoie aux versions de la scène). Un projet partagé
  inscrit chaque appareil dans auteurs/ dès l'ouverture. Suivi des modifications à la Word : pas dans ce lot.

## Lot C · Projet partagé (#131)

- **Réservation d'une scène** (retour d'Eddy, 24 novembre 2026 : « bloquer telle scène tant qu'elle n'est pas écrite ou
  réécrite ») : un choix de l'auteur, « Je prends cette scène » puis « Je la rends », et non un verrou posé tant que la
  scène est ouverte. Elle dure le temps qu'il faut (plusieurs jours si besoin) et ne dépend donc pas des quelques
  secondes de synchronisation. Fichier `reservations/<appareil>.json` (un par appareil, comme les verrous, pour éviter
  les copies en conflit ; à ajouter à `PROJECT_DIRS`, jamais relu comme texte) : identifiants des scènes, nom, date.
  Deux réservations de la même scène : la plus ancienne l'emporte, l'autre auteur est prévenu.
- Une scène réservée par quelqu'un d'autre s'affiche en lecture seule avec « Réservée par Camille depuis mardi ».
  On peut quand même la lui « reprendre » après confirmation (coauteur absent) ; le filet reste la détection de conflit.
- Le verrou par appareil existant (projet ouvert ailleurs) est assoupli quand le projet est partagé : plusieurs
  personnes l'ouvrent en écriture, seules les scènes réservées sont tenues.
- Journal des contributions : chaque enregistrement d'une scène note qui l'a changée (ligne ajoutée au journal de l'appareil,
  un fichier par appareil, `journal/<appareil>.md`, seulement ajouté : un `journal.md` commun écrit par deux ordinateurs
  donnerait des copies en conflit). Affichage « Modifiée par… » dans la liste des scènes.
- « Ce projet est partagé » : réglage du projet (`shared: true` dans `cosmos.json`), qui allume tout cela.
- [x] **Fusion à trois** (30 novembre 2026, `merge3.ts`) : le scénario tient dans un seul fichier, et écrire une scène
  crée sa carte (donc change `cosmos.json`) : sans fusion, deux coauteurs auraient un conflit à chaque enregistrement.
  `scenario.fountain` se fusionne scène par scène (une scène, ou une section, par bloc, reconnue à sa note
  `[[cosmos:…]]`), `cosmos.json` clé par clé (listes à identifiant élément par élément, une position jamais champ par
  champ). Même chose changée des deux côtés, ou ordre changé des deux côtés : le conflit ordinaire, rien n'est perdu.
  Seulement dans un projet partagé (`diffDisk(…, merge)`, enregistrement et relecture du dossier).
- [x] **Verrou « structure »** (choix A de l'auteur, `structureLock.ts`) : `structure/<appareil>.md` ; déplacer une
  carte existante, changer le plan ou les cadres prend la main ; un coauteur qui l'a déjà fait défaire la
  réorganisation (garde en fin d'action, `guardStructure` du store) et le bandeau le dit ; main rendue après 5 min
  sans réorganisation et en quittant le projet. Écrire ses scènes reste toujours possible.
- [x] **Réservations** (`reservations.ts`, `components/heldScenes.ts`, `SceneReservation.tsx`) : `reservations/<appareil>.md`
  (texte, comme `auteurs/`, plutôt que le .json prévu : lu par `TEXT_DIRS`, gardé tel quel par appareil). « Je prends
  cette scène », « Je la rends », « La reprendre… » (confirmation, ligne `take` qui l'emporte) dans l'onglet Scène du
  Manuscrit et du Scénario ; « X a pris cette scène avant toi » quand deux réservations se croisent. Dans les éditeurs,
  la scène tenue est grisée, « Réservée par Eddy depuis mardi » en tête, frappe, collage, dépôt et effacement refusés
  (`beforeinput` arrêté avant que le navigateur ne touche au texte) ; le store refuse aussi (`setManuscriptText`,
  `setSceneText`, `joinScenes`). Cadenas dans la liste des scènes (`SceneShareMark`). Pas encore : la carte Scène
  agrandie n'a que la garde du store (la frappe s'y perd sans message).
- [x] **Scènes prises en couleur** (1er décembre 2026, demande de l'auteur) : la couleur de chaque personne (profil,
  sinon tirée de l'appareil, `colorOf`) et son initiale (`initialOf`) dans une pastille (`PersonChip.tsx`), à la place
  du cadenas, dans le volet des scènes, le Plan, le séquencier, la frise et sur la carte Scène du canevas (avec un
  liseré pointillé) ; mes propres réservations aussi (pastille cerclée). Dans le texte : filet de la couleur dans la
  marge (`HeldRails.tsx`, coupé aux sauts de page), étiquette « Eddy écrit cette scène depuis lundi » colorée. Un clic
  ou une frappe refusée ouvre une bulle (`HeldBubble.tsx`) : « Lui demander de la rendre » (ligne `ask: <id> <quand>`
  du fichier de réservations, valable seulement pour la réservation en cours, `withAsked`, `sceneAsks`) et « La
  reprendre… ». Celui qui tient la scène voit la demande dans l'onglet Scène et dans la pastille « Partagé », qui dit
  aussi qui tient combien de scènes. Filtre « Scènes réservées » des volets (`keptByHolder`). Initiales aussi sur les
  commentaires. Corrigé au passage : une frappe refusée, faite juste après un clic, partait dans une autre scène
  (curseur relu dans la page, `caretTouches`, et touche arrêtée dès l'appui).
- [x] **« Modifiée par… »** (`sceneJournal.ts`) : `journal/<appareil>.md`, dernière date de chaque scène dont cet
  appareil a changé le texte, notée à l'enregistrement (`editedScenes` : `manuscrit/<id>.md`, ou la scène du Fountain),
  au plus toutes les 5 min par scène. Onglet Scène : « Modifiée par Eddy, mardi » ; liste : un crayon quand c'est un
  coauteur. Le verrou du projet ouvert ailleurs est levé dans un projet partagé (`otherHolder` sauté).

## Lot F · Voir les changements des coauteurs (#135)

Le besoin le plus important pour Eddy (24 novembre 2026) : « voir ce que l'autre a changé, et pouvoir l'accepter ou le
refuser ». Relecture **après coup**, scène par scène, et non un mode suggestion pendant la frappe : plus simple à
construire et plus facile à comprendre. Repose sur les versions des scènes (`versions/<id>/`) et `textDiff.ts`.

- Avant d'enregistrer pour la première fois, dans une séance, une scène qu'un autre auteur a écrite en dernier,
  MondoWrite garde la version d'avant (en-tête de la version : `author`, nom de l'auteur du texte remplacé).
- « Dernière visite » retenue sur l'appareil, jamais dans le projet : pour chaque scène, l'empreinte du texte vu.
- À l'ouverture du projet : « Camille a modifié 3 scènes depuis ta dernière visite », puis une liste (Manuscrit et
  Scénario). Chaque scène montre les changements en barré et souligné (comme la comparaison des versions).
- « Accepter » (la scène est marquée vue) ou « Revenir à ma version » (`restoreVersion`, qui garde d'abord le texte
  actuel comme version : rien n'est perdu) ; « Tout accepter ».
- Les changements de structure (cartes, plan, canevas) ne se refusent pas : ils sont seulement listés, d'après le
  journal des contributions.
- [x] **Fait le 30 novembre 2026** (`seenScenes.ts`, `components/CoauthorChanges.tsx`), autrement que prévu sur deux
  points : la dernière visite garde le **texte** vu de chaque scène (pas une empreinte : il faut l'ancien texte pour
  comparer et pour revenir), dans IndexedDB (`mondowrite-seen`, une entrée par projet, `backupKey`), jamais dans le
  projet ; et aucune version n'est écrite d'office avant d'enregistrer : « Revenir à ma version » garde d'abord le
  texte du coauteur en version de la scène (« Version de Eddy »), puis remet le texte vu. Une scène est à relire
  quand son texte diffère du texte vu ET qu'un coauteur l'a modifiée en dernier (journal/). Première ouverture sur
  un appareil : rien à relire, tout devient la dernière visite ; après chaque enregistrement, ce qui n'attend pas
  d'être relu y entre. Bandeau à l'ouverture (« Eddy a modifié une scène depuis ta dernière visite », Voir les
  changements, Plus tard), fenêtre `changes` (aussi par la palette, « Changements des coauteurs… »), « Revenir à ma
  version » refusé tant que la scène est réservée par un autre. Pas encore : la liste des changements de structure.

## Lot D · Services de synchronisation (#132)

- **Fichiers à la demande** (OneDrive « Fichiers à la demande », Google Drive en mode « streaming », Dropbox « en ligne
  uniquement ») : repérer un fichier pas encore présent (lecture en échec ou trop lente, attributs du système sous
  Windows et macOS), le dire en clair et conseiller « Toujours conserver sur cet appareil » pour le dossier du projet.
- **Copies de conflit des services** : chacun crée ses doublons à sa façon (Dropbox : « (copie en conflit de …) » ou
  « (conflicted copy …) » ; OneDrive : nom de l'ordinateur ajouté ; Google Drive : doublon ou « (1) »). Les reconnaître
  (liste de motifs testée, toutes langues des services), ne jamais les lire comme des cartes, et proposer de comparer
  les deux versions de la scène (`textDiff.ts`), puis de garder l'une, l'autre, ou de les fusionner à la main.
- Écrire scène par scène, jamais tout le projet d'un coup (déjà le cas : seuls les fichiers modifiés sont réécrits).
- Guide : comment partager un dossier dans chaque service, en français, anglais, espagnol.
- [x] Codé le 30 novembre 2026 (`serviceCopies.ts`, `components/ServiceCopies.tsx`) : copies de Dropbox (mots de la
  copie en conflit, plusieurs langues, même sans original), Google Drive « (1) », iCloud « 2 », OneDrive « -NOMDUPC »
  (suffixe à capitale, jamais la forme d'une carte en double de MondoWrite) et Syncthing, ces trois derniers seulement
  si l'original existe ; copies de cosmos.json et scenario.fountain cherchées à la racine. Jamais lues ni enregistrées
  (`splitServiceCopies` à l'ouverture et à chaque relecture) : bandeau, fenêtre « Deux versions du même fichier »
  (comparaison, Garder la version du projet, Garder l'autre ; le texte d'une scène remplacée va d'abord dans ses
  versions). Ouverture refusée par un fichier seulement en ligne : message `cloud` avec « Toujours conserver sur cet
  appareil » (`isOnDemandError`, codes 362 à 400 de Windows). Guide : à rédiger sur demande. Le service nommé est
  celui du chemin du dossier (`syncServiceOfPath`, `storage.syncService`), jamais deviné des seuls mots de la copie.

## Lot E · iPhone et iPad (#129)

- Coécriture entre appareils Apple par un **dossier iCloud Drive partagé** (iOS 13.4 et après ; aussi avec iCloud pour
  Windows) : à vérifier sur appareil avec le conteneur actuel et un dossier choisi.
- Dropbox, OneDrive et Google Drive sur iOS : leur fournisseur de fichiers gère mal l'écriture dans un dossier de
  nombreux fichiers (OneDrive perso grisé dans le sélecteur, octobre 2026). D'abord **mode Relecteur** seulement, voire
  lecture seule, jusqu'à preuve du contraire sur appareil.
- [x] **Codé le 2 décembre 2026** (`collabMobile.ts`, `ForeignCloudNotice.tsx`), choix (a) de l'auteur : rien n'est
  imposé. Le choix d'un dossier hors de l'app existait déjà sur iOS (sélecteur et signet, `cloud_pick_folder`), et
  toutes les fonctions des lots A à F y marchent. Ajouté : (1) l'app ne surveille pas le dossier sur iPhone et iPad,
  donc dans un projet partagé elle le relit toutes les `SHARED_SYNC_MS` (30 s) au premier plan (`pollsSharedFolder`,
  App.tsx) ; (2) un projet partagé dans un dossier choisi hors d'iCloud (`storage.foreignCloud` : sur iOS, Dropbox,
  OneDrive et Google Drive ne se reconnaissent pas à leur chemin, donc tout ce qui n'est pas « Mobile Documents »)
  affiche un bandeau qui conseille le mode Relecteur (« Passer en relecture », « Continuer à écrire », écarté par
  projet sur l'appareil, `mondowrite.foreignCloud.ok`).

### Protocole d'essai sur appareil

Avec un Mac, un iPad et un iPhone ; un même projet marqué « partagé » (Réglages › Ce projet › Écrire à plusieurs).

- [ ] **iCloud, Mac et iPad** : sur le Mac, ranger le projet dans un dossier d'iCloud Drive ; sur l'iPad, choisir ce
  dossier (accueil, dossier cloud). L'iPad prend une scène, l'écrit ; le Mac la voit réservée, puis voit le texte
  arriver. Le Mac écrit une autre scène pendant que l'iPad reste ouvert : le texte arrive sur l'iPad en moins d'une
  minute, sans quitter l'app. Aucune copie de conflit, aucun texte perdu.
- [ ] **iCloud, dossier partagé avec un autre compte Apple** : même essai avec un dossier partagé depuis iCloud Drive
  (« Partager le dossier »), et avec iCloud pour Windows si possible.
- [ ] **Dropbox sur iPhone** : choisir le dossier Dropbox du projet dans l'app Fichiers ; le bandeau paraît ;
  « Passer en relecture » ; commenter deux passages ; sur l'ordinateur, les commentaires arrivent avec le bon auteur.
- [ ] **Dropbox, écriture** : « Continuer à écrire », écrire une scène ; vérifier sur l'ordinateur que tous les fichiers
  sont arrivés (sinon : garder la relecture seule pour ces services, et le dire dans le guide).
- [ ] **OneDrive et Google Drive** : le dossier est-il seulement proposé par le sélecteur ? (OneDrive perso grisé en
  octobre 2026.)

## Ordre

Revu le 30 novembre 2026, d'après le besoin d'Eddy (voir #135) : #128, puis #131 et #135 ensemble, avec la partie
« copies de conflit » de #132 (coécriture, de quoi ne plus échanger les fichiers par mail), puis le reste de #132,
puis #130 (relecture), puis #129.

## Hors du lot (écarté)

- Édition simultanée en temps réel, curseurs des autres, serveur MondoWrite (étudiés le 24 novembre 2026 : il faudrait
  refaire le cœur de l'app, store, annulation et scénario, autour d'un document partagé, et traverser les box à distance.
  Eddy confirme que deux personnes dans la même scène au même moment est très rare : écarté).
- Connexion aux API des services, comptes MondoWrite.
- Droits fins par personne (le partage du dossier, chez le service, fait foi).
