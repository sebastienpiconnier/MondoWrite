// Chemins du format de projet, partagés par tous les stockages.
export type FileMap = Record<string, string>;

export const META_FILE = "cosmos.json";
export const CARDS_DIR = "cartes";
export const cardPath = (id: string) => `${CARDS_DIR}/${id}.md`;
/** Manuscrit d'un roman : le texte de chaque scène, dans un fichier au nom de sa carte. */
export const MANUSCRIPT_DIR = "manuscrit";
export const manuscriptPath = (id: string) => `${MANUSCRIPT_DIR}/${id}.md`;
/** Corbeille : les cartes supprimées, au même format (plus une ligne `corbeille:`), restaurables. */
export const TRASH_DIR = "corbeille";
export const trashPath = (id: string) => `${TRASH_DIR}/${id}.md`;
/** Commentaires ancrés des scènes (1.13.0) : un fichier par scène commentée, au nom de sa carte. */
export const COMMENTS_DIR = "commentaires";
export const commentsFilePath = (id: string) => `${COMMENTS_DIR}/${id}.md`;
/**
 * Qui écrit dans un projet partagé (#128, authors.ts) : un fichier par appareil, écrit seulement par lui. Même nom
 * que AUTHORS_DIR d'authors.ts (pas d'import : paths.ts reste sans dépendance).
 */
export const AUTHORS_DIR = "auteurs";
export const authorFilePath = (device: string) => `${AUTHORS_DIR}/${device}.md`;
/** Verrou « structure » d'un projet partagé (#131, structureLock.ts) : un fichier par appareil. */
export const STRUCTURE_DIR = "structure";
/** Dossiers d'un fichier par appareil (`<dossier>/<appareil>.md`), écrits seulement par leur appareil. */
/** Scènes réservées d'un projet partagé (#131, reservations.ts) : un fichier par appareil. */
export const RESERVATIONS_DIR = "reservations";
/** Qui a modifié chaque scène en dernier dans un projet partagé (#131, sceneJournal.ts) : un fichier par appareil. */
export const SCENE_JOURNAL_DIR = "journal";
export const DEVICE_DIRS = [AUTHORS_DIR, STRUCTURE_DIR, RESERVATIONS_DIR, SCENE_JOURNAL_DIR] as const;
/** Dossiers de fichiers Markdown lus à l'ouverture d'un projet. */
export const TEXT_DIRS = [CARDS_DIR, MANUSCRIPT_DIR, TRASH_DIR, COMMENTS_DIR, ...DEVICE_DIRS];
/** Journal de l'IA (mode Atelier) : une ligne par texte proposé et accepté, lisible hors de l'app. */
export const JOURNAL_FILE = "ia-journal.md";
/** Images des cartes, copiées dans le projet. */
export const MEDIA_DIR = "medias";
/** Texte du scénario (Fountain). Absent des projets roman. */
export const SCREENPLAY_FILE = "scenario.fountain";
/**
 * Copies Markdown lisibles hors de l'app (manuscrit, bible, canevas), réécrites à chaque enregistrement et
 * jamais relues. Une version par jour dans versions/AAAA-MM-JJ/. Hors de TEXT_DIRS, exprès.
 */
export const COPIES_DIR = "markdown";

/**
 * Conflit avec une modification faite hors de l'app : la version de MondoWrite est écrite à côté du
 * fichier, sous ce nom (« cartes/k3x9 (MondoWrite).md »), et jamais relue comme une carte.
 */
export const CONFLICT_MARK = " (MondoWrite)";
export const conflictCopyPath = (path: string) => path.replace(/(\.[^./]+)?$/, (ext) => `${CONFLICT_MARK}${ext}`);
export const isConflictCopy = (path: string) => /\(MondoWrite\)(\.[^./]+)?$/.test(path);
export const VERSIONS_DIR = "versions";

/**
 * Écriture sûre (stockage Tauri) : un fichier est d'abord écrit sous ce nom, à côté de lui (« cartes/a.md.mondowrite-tmp »),
 * puis renommé sur son nom final. Le suffixe s'ajoute à la fin, jamais un point en tête : le plugin fs refuse tout élément de
 * chemin qui commence par un point. Un tel fichier n'est jamais relu ; laissé par une coupure, il est effacé à la lecture suivante.
 */
export const TEMP_SUFFIX = ".mondowrite-tmp";
export const tempPath = (path: string) => `${path}${TEMP_SUFFIX}`;
export const isTempFile = (path: string) => path.endsWith(TEMP_SUFFIX);

/**
 * Chemin qu'un projet peut contenir, relatif à son dossier : cosmos.json, scenario.fountain ou un .md de cartes/,
 * manuscrit/, corbeille/. Tout le reste (« .. », sous-dossiers, autres fichiers) est refusé : un .zip importé
 * ne doit rien écrire hors du projet.
 */
export const isProjectFilePath = (path: string) =>
  path === META_FILE || path === SCREENPLAY_FILE || path === JOURNAL_FILE || (!isTempFile(path) && TEXT_DIRS.some((dir) => new RegExp(`^${dir}/[^/\\\\.][^/\\\\]*\\.md$`).test(path) && !path.includes("..")));
