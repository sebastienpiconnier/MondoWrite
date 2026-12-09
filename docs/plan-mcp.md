# Assistant externe par MCP (#62, lot 11)

> **Statut : terminé** (novembre 2026). Lots 1, 3, 4 et 5 publiés en 1.29.0 (lecture et écriture, guide fr, en, es) ; lot 2 (pastille, essai sous Windows) en 1.32.0.

L'assistant IA de l'auteur (Claude Desktop, ou tout client MCP) lit un projet MondoWrite par un serveur MCP local.
Aucune clé d'API dans MondoWrite : l'auteur utilise l'abonnement qu'il a déjà, ou un modèle local. Sens unique : le
client appelle MondoWrite, jamais l'inverse (pas de « sampling »).

## Décisions

1. **Pas de second exécutable.** C'est l'exécutable de MondoWrite lui-même, lancé avec `--mcp`, qui sert le
   protocole sur l'entrée et la sortie standard (transport stdio), sans ouvrir de fenêtre (`main.rs` : avant Tauri).
   Rien à ajouter aux installeurs (un « sidecar » de Tauri demande un binaire par cible), et le chemin à donner au
   client est celui de l'app installée (`std::env::current_exe`). Protocole écrit à la main avec `serde_json`
   (JSON-RPC 2.0 : `initialize`, `ping`, `tools/list`, `tools/call`), sans SDK ni runtime asynchrone : quelques
   centaines de lignes, aucune dépendance de plus.
2. **Le serveur ne lit jamais le dossier du projet.** L'app écrit, après chaque enregistrement réussi, un
   **instantané** du projet pour l'IA, dans son dossier privé : `$APPDATA/mcp/<backupKey(id)>.json`, et la liste des
   projets ouverts à l'IA : `$APPDATA/mcp/projets.json`. Toute la logique de MondoWrite (ordre du livre, chapitres,
   épisodes, Fountain, fiches) reste en TypeScript, au même endroit que les exports ; le Rust ne fait que lire du JSON.
   L'instantané suit l'écran à l'enregistrement près (800 ms), et reste lisible app fermée. Même précédent que les
   sauvegardes hors du projet (#14) : une copie du texte dans le dossier privé de l'app.
3. **Rien sans l'accord de l'auteur, projet par projet.** Réglage de l'appareil `mcp` (`enabled`, désactivé par
   défaut ; `projects` : identifiant du projet → `"read"`). Ni le format du projet ni `cosmos.json` ne changent.
   Couper l'accès (général ou d'un projet) retire aussitôt son instantané et sa ligne de `projets.json`.
4. **Des outils ciblés**, pour ménager les limites d'usage de l'abonnement : jamais « tout le manuscrit » d'un coup
   par défaut. Les réponses sont du Markdown lisible, titres des cartes en clair, identifiants en plus pour enchaîner.
5. **Ordinateur seulement** (macOS, Windows, Linux) : rien sur iOS ni Android, ni dans le navigateur.
6. **Écriture (lot 3)** : par l'app ouverte, jamais par le serveur. Le serveur dépose une demande dans
   `$APPDATA/mcp/queue/<clé>/req-<id>.json` et attend `res-<id>.json` (20 s au plus) ; l'app, tant que le projet est
   ouvert en écriture, signale sa présence (`live/<clé>`, toutes les 3 s, tenue pour ouverte 8 s) et prend les
   demandes toutes les 700 ms (`startMcpBridge`). Projet fermé : refus immédiat, rien n'attend. Pas de port réseau, pas
   de jeton : seulement le dossier privé de l'app. **Choix de l'auteur (9 novembre 2026) : l'assistant peut tout
   écrire, texte des scènes compris, sans condition de mode Atelier**, dans un projet qu'il a mis en « Lecture et
   écriture ». En échange : tout est marqué « IA » (champs `ia` d'une carte, `<span data-ia>`, note `[[ia]]` du
   Fountain), noté dans `ia-journal.md` (action « Assistant externe », service MCP, nom du client), une étape
   d'annulation par demande (`externalEdit` du store) ; le manuscrit d'un roman n'étant pas dans l'historique, une
   version de la scène est gardée avant tout remplacement.

## Instantané (`McpSnapshot`, `src/mcpSnapshot.ts`, pur et testé)

```json
{
  "format": 1, "app": "1.28.0", "savedAt": "2026-11-09T17:40:00.000Z",
  "project": { "title": "…", "kind": "roman", "logline": "…", "resume": "…" },
  "scenes": [{ "n": 1, "id": "k3x…", "title": "…", "part": "Chapitre 2", "synopsis": "…", "status": "brouillon",
               "pov": "Inès Morvan", "words": 1234, "text": "Markdown ou Fountain" }],
  "cards": [{ "id": "…", "type": "personnage", "typeLabel": "Personnage", "title": "…", "fiche": { "Âge": "34 ans" },
              "notes": "Markdown", "links": [{ "id": "…", "title": "…", "label": "aime" }] }]
}
```

Scènes : roman dans l'ordre du livre (`bookOrder`, pages hors récit comprises), texte en Markdown
(`htmlToMarkdown`) ; scénario dans l'ordre du Fountain (`listScenes`, sans les scènes omises), corps en Fountain,
`part` = épisode (« S1 · Ép. 2 · Titre ») s'il y en a. Fiches : libellés en clair dans la langue de l'interface.
Libellés de types par `vocab` (Décor dans un scénario).

## Outils du serveur

Lecture (lot 1) :

| Outil | Rôle |
|---|---|
| `list_projects` | Projets ouverts à l'IA : titre, type, dernier enregistrement |
| `project_overview` | Titre, logline, résumé, nombre de mots ou de scènes, table des scènes (numéro, titre, partie, synopsis, statut, point de vue) |
| `read_scene` | Texte d'une ou plusieurs scènes (numéro, identifiant ou titre) |
| `list_cards` | Cartes du projet par type (personnages, lieux…) |
| `read_card` | Fiche d'une carte : champs, notes, cartes reliées, scènes où elle est citée |
| `search` | Recherche sans casse ni accents dans les scènes et les cartes, avec le contexte |

Écriture (lot 3, projet en « Lecture et écriture » et ouvert dans l'app) : `create_card`, `update_card` (champs par
libellé ou clé, notes ajoutées ou remplacées, titre), `link_cards`, `add_question`, `create_scene`,
`set_scene_synopsis`, `write_scene` (ajout ou remplacement ; Markdown pour un roman, Fountain sans en-tête pour un
scénario). Structure : `move_scene` (avant ou après une autre scène ; roman par `moveBookScene`, scénario par
`moveBlock` dans le Fountain), et pour un roman `create_chapter`, `rename_chapter`, `move_chapter`, `delete_chapter`
(jamais une scène supprimée). Une scène se désigne par son numéro dans le récit, son identifiant ou son titre ; une carte par son titre
ou son identifiant.

Chaque outil prend `project` (titre ou identifiant) ; s'il n'y a qu'un projet ouvert à l'IA, il est facultatif.

## Lots

### Lot 1 · Lecture seule (en cours)

- [x] `mcpSnapshot.ts` (pur, testé) et écriture après chaque enregistrement (`publishOpenProject`, commande `mcp_publish`)
- [x] mode `--mcp` de l'exécutable (`src-tauri/src/mcp.rs`), tests Rust du protocole et des outils ; essayé de bout en bout sous Linux (binaire de dev)
- [x] Réglages › IA : « Autoriser un assistant externe (MCP) », « Connecter à Claude Desktop » (commande
      `mcp_connect_claude` : ajoute l'entrée `mondowrite` à `claude_desktop_config.json`, garde le reste),
      « Copier la configuration » ; Réglages › Ce projet : accès Aucun / Lecture
- [x] guide de l'utilisateur (fr, en, es), chapitre 10 « Un assistant externe (MCP) »

### Lot 2 · Confort (fait, 1.32.0)

- [x] pastille « Assistant » dans la barre du haut quand l'assistant a lu le projet ouvert depuis moins de 10 min :
      le serveur note chaque appel qui vise un projet (`seen/<clé>` : `{ at, client }`, `Server::seen`), l'app la relit
      toutes les 15 s (commande `mcp_seen`, `AssistantBadge.tsx`) ; son menu dit qui et quand, ouvre les Réglages et
      coupe l'accès au projet (« Couper l'accès à ce projet », `setMcpProject(id, null)`, l'instantané part avec)
- [ ] ~~extension .mcpb pour Claude Desktop~~ : faite puis retirée (11 novembre 2026, choix de l'auteur) : « Connecter à Claude Desktop » marche sur Mac et PC, l'extension faisait doublon
- [x] Windows : essayé le 11 novembre 2026 sur le PC et le Mac de l'auteur (Claude Desktop, serveur `mondowrite` actif,
      `list_projects` répond) : l'exécutable sans console reçoit bien les tubes du client

### Lot 3 · Écriture (fait)

- [x] file de demandes dans le dossier privé, battement de l'app, réglage « Lecture et écriture » par projet
- [x] outils `create_card`, `update_card`, `link_cards`, `add_question`, `create_scene`, `set_scene_synopsis`,
      `write_scene` (`src/mcpWrite.ts`, pur et testé ; `src/mcpBridge.ts` les branche sur le store)
- [x] marque « IA », journal, une étape d'annulation, version gardée avant un remplacement
- [x] structure : `move_scene`, `create_chapter`, `rename_chapter`, `move_chapter`, `delete_chapter` (le canevas suit
      le récit, `followStory`)
- [x] lot 4 (novembre 2026, d'un seul coup à la demande de l'auteur) : `add_comment` (passage cité mot pour mot,
      marque `data-comment` ou note Fountain, texte préfixé du nom du client), `resolve_comment`, `keep_version`,
      `create_episode`, `update_episode`, `place_scene` (case ou épisode), `set_template`, `merge_scenes`,
      `split_scene` (roman), `trash_card`, `unlink_cards`, `rename_everywhere` (garde-fous de la fenêtre),
      `replace_text`, `set_cover` (marqué IA, journal « external »), `create_frame`, `organize_canvas` (la vue de
      l'auteur ne change pas), `set_scene_fields` (fiche d'une scène : statut, point de vue, but, obstacle… ; synopsis
      d'un scénario dans le Fountain ; champs à choix et références sans marque IA)
- [x] lectures faites par l'app ouverte (`src/mcpLive.ts`, accès en lecture suffisant) : `todo_list`, `read_comments`,
      `project_stats`, `review`, `scene_versions`, `read_journal` ; le pont tourne dès qu'un projet est ouvert à
      l'assistant, chaque écriture revérifie l'accès en écriture
- [x] consignes MCP prêtes (`prompts/list`, `prompts/get`) : relecture bêta, cohérence, dépouillement, interroger un
      personnage, point du projet
- [ ] écartés exprès : supprimer un projet, vider la corbeille, exporter des fichiers, toucher aux réglages
- [x] lot 5 (novembre 2026, d'un seul coup) : `update_card` change aussi le type, `create_scene` crée une page du livre
      (`page`), mentions `[[Titre]]` dans les notes et le texte (`withMentions` : vraie mention et fil tiré),
      `update_link` (étiquette et fiche du fil), `restore_card`, `replace_passage` (passage cité, version gardée),
      `add_character_question`, `update_frame` (renommer, retirer ; verrouillé refusé), `set_project` (titre, objectifs)
- [x] message dans l'app quand l'assistant vient d'écrire (`assistantNotice.ts`, `AssistantNotice`, en haut de
      l'écran) : écritures regroupées sur 10 s, « Annuler » seulement si ses étapes sont encore au sommet de l'historique
- [x] pastille du lot 2 (l'assistant a lu le projet récemment)
- [x] images demandées par l'assistant (novembre 2026) : `generate_image`, `generate_images` (écriture) et
      `image_status` (lecture). Style des images (#210) : `project_overview` dit le style du projet (`imageStyle`
      de l'instantané, `imageStyleText`), MondoWrite l'applique à chaque image sauf `style` contraire (préréglé, `auto`,
      `none` ; jamais `custom`, la consigne de l'auteur reste la sienne), la demande d'accord le montre. L'assistant décrit l'image et sa place (couverture, carte : image principale ou
      galerie, scène d'un roman : en tête ou à la fin), MondoWrite la génère avec le service d'images de l'appareil
      (la clé ne quitte jamais l'app), après l'accord de l'auteur pour toute la demande. Tâches asynchrones de la
      séance (`assistantImages.ts`, pur et testé ; `assistantImagesRun.ts`, `AssistantImages.tsx`). Réglage de
      l'appareil `mcp.images`, coupé par défaut
- [ ] à suivre : style des illustrations par cible (champ de projet), champ « Apparence » des personnages et des
      lieux, portrait signalé par `read_card` et `list_cards`

## Pièges

- `--mcp` doit passer **avant** `tauri::Builder` : sinon une fenêtre s'ouvre et le verrou du projet est pris.
- La sortie standard est réservée au protocole : aucun `println!` ni journal dessus (journal sur stderr).
- Dossier privé de l'app sans Tauri : même calcul que `app_data_dir` (`data_dir()/app.cosmos.ecriture` :
  `~/Library/Application Support` sur Mac, `%APPDATA%` sous Windows, `$XDG_DATA_HOME` ou `~/.local/share` sous Linux).
