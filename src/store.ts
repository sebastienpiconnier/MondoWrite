// État global de MondoWrite (Zustand).
// Les nœuds React Flow portent directement les CardData : la toile EST le modèle.

import { commentInScene, markQuoteInHtml } from "./mcpWrite";
import { isReviewerOf, setReviewerOf } from "./reviewer";
import { commentsFromZip } from "./commentsZip";
import { splitServiceCopies, type ServiceCopy } from "./serviceCopies";
import { acceptSeen, coauthorChanges, loadSeen, saveSeen, structureChanges, takeVisit, withSeen, type SceneChange, type SeenMap } from "./seenScenes";
import { editedScenes, lastEdits, withEdited } from "./sceneJournal";
import { addNicknames, CAST_FIELDS, type CastField } from "./ai/cast";
import { interactiveMeta } from "./interactive";
import { deliverTextImage, forgetTextImage } from "./textImageState";
import { manuscriptImages } from "./sceneImages";
import { cleanQuote, cleanSuggestion, isCommentId, removeCommentFromElements, removeCommentMark, markedText, replaceCommented, sameButComments, withoutCommentMarks, type Comments, type SceneComment } from "./comments";
import { joinSynopses, mergeComments, mergeEdges, mergeScreenplayScenes, nextInStory } from "./sceneMerge";
import { captureSpot, currentCaret, forgetSpot, readSpot } from "./resume";
import { takeProjectToResume } from "./crashResume";
import { backupDate, backupKey, backupDue, backupName, backupsToRemove, mediaNamesOf, sortBackups } from "./backups";
import { localIso, parseVersionPath, readVersionFile, versionFile, versionName, versionPath } from "./versions";
import { ExampleError, downloadExample, useExamples, type ExampleEntry } from "./examples";
import { isPhone } from "./components/usePhone";
import { fileCards } from "./inbox";
import { isTouch } from "./platform";
import { flushPendingEdits } from "./pendingEdits";
import { vracCardHeight, vracGrid, type VracCard, type VracLink } from "./ai/vrac";
import { setWireField, wireFicheOf, type WireField } from "./wires";
import { causeOf, setupOf } from "./setups";
import { PROMISES, readPromises, withPromise, withoutPromise } from "./promises";
import { PLOT_RANK, withRank } from "./plotOrder";
import { TRANSITIONS_KEY, approveJunctions, withNewScenes, type Junction } from "./transitions";
import { approvedJunctions, junctionOrder } from "./projectJunctions";
import { applyReplace, type ReplaceInit, type ReplaceRequest, type ReplaceSnapshot } from "./replace";
import { headingOf, sceneBody, sceneEnd, setSceneBody } from "./screenplay/sceneText";
import { isOmitted, omitScene, omittedIndex } from "./screenplay/omit";
import { serialize as serializeFountain } from "./screenplay/serialize";
import { parse as parseFountain } from "./screenplay/parse";
import type { CharacterFilter } from "./review/filter";
import type { ThreadFilter } from "./threadFilter";
import { copyBounds, copyText, linksWithin, pasteCopy, type CardCopy, type CopiedCard } from "./cardClipboard";
import { appendHtml, fountainElements, notesAreSceneText, sceneBodyHtml, sceneToNotes, textElements, textToHtml, withoutLeadingSynopsis } from "./cardText";
import { foldNovelNodes, foldNovelNotes, foldScreenplayNotes } from "./sceneNotes";
import { restoreCard, trashCard, type TrashedCard } from "./trash";
import { create } from "zustand";
import { addEdge, applyEdgeChanges, applyNodeChanges, type Connection, type Edge, type EdgeChange, type NodeChange } from "@xyflow/react";
import { type CardData, type CardLayout, type CardType, type Frame, type Project, type ProjectKind } from "./types";
import { MEDIA_DIR, META_FILE, SCREENPLAY_FILE, conflictCopyPath, isConflictCopy, isProjectFilePath, deserialize, serialize, storage, type FileMap, type ProjectEntry } from "./storage";
import { hideProject, showProject, splitHidden } from "./storage/recents";
import { diffDisk, patchFiles, type FileConflict } from "./conflicts";
import { mergeProjectFile } from "./merge3";
import { heldByOthers, withAsked, withoutAsk, withReserved, withReturned } from "./reservations";
import { nodesMoved, restorePositions, structureHolder, withClaim, withRelease } from "./structureLock";
import { NO_FILTER, filterActive, hiddenCards, type CanvasFilter } from "./canvasFilter";
import { noteProjectCopy } from "./webCopyReminder";
import { classifyOpenError, classifySaveError, type OpenErrorKind, type SaveErrorKind } from "./saveErrors";
import type { Screenplay, ScreenplayElement } from "./screenplay/model";
import { listScenes, sceneSynopsis, setSceneSynopsis } from "./screenplay/scenes";
import { screenplayWords } from "./screenplay/words";
import { defaultPaper, type Paper } from "./screenplay/layout";
import { aiConfig, useSettings } from "./settings";
import { mcpAllows, publishMcp } from "./mcp";
import { bibleOrder } from "./bibleParts";
import { importExtensions, importFromFile } from "./import";
import type { ScrivenerReport, ScrivenerSource } from "./import/scrivener/mapping";
import type { StoryReport } from "./interactive/storyImport";
import { withWebPage, type WebPageOptions } from "./interactive/webThemes";
import { withGamebookPrefs, type GamebookPrefs } from "./interactive/address";
import { CARD_SIZE, firstFreeCell, placeCard, placeFrame, type Occupied } from "./placement";
import { clampCardWidth, documentExtension, imageExtension, isDocumentName, isMediaName } from "./media";
import { documentFiche, documentTitle } from "./documents";
import { mapTexts, relabelMentions, removeMentions, renameMentions } from "./mentions";
import { countWords, isBlank, type Manuscript } from "./manuscript";
import { canInsertIntoScene, insertNovelText, insertScreenplayText, type InsertWhere } from "./insertCard";
import { dayKey, readGoals, recordProgress, type Goals, type Progress } from "./stats";
import { interviewKey, isParked, placeAnswer } from "./assistant";
import { ISSUES_FOR, addQuestion, removeQuestion, setFicheField, withIssueFor, type BreakdownField, type SheetField } from "./character";
import { addEntries, breakdownEntries } from "./ai/structure";
import { EMPTY_PLAN, beatLevel, beatText, templateBeats, withKeys, withScriptBeats, isCustomBeat, type CustomTemplate, arrange, assignChapter, chapterOf, moveChapter, placeScene, planOrder, removeChapter, renameChapter, setTemplate, startChapter, stepScene, moveSceneTo, stepSceneInBook, type Plan, type PlanTemplate, type ScriptBeats } from "./plan";
import { applyCustom, beatOf, customOf, moveToSection, placeSceneInBeat, screenplayPlan } from "./screenplay/template";
import { blocks } from "./screenplay/sequence";
import { organize, reorderSlots } from "./organize";
import { toggleTask } from "./todos";
import { readPitch, setPitchField, setPitchFieldIa, setPitchVisual, withoutPitchIa, type Pitch, type PitchField, type PitchText } from "./pitch";
import { appendJournal, iaAfterPatch, journalLine, unmarkIa, withIaField, withoutIaField, type AiMode, type AtelierAction } from "./atelier";
import type { Passage } from "./chutier";
import { DEFAULT_PRINT, type PrintOptions } from "./export/printOptions";
import { DEFAULT_BIBLE_EXPORT, type BibleExportState } from "./bibleExport";
import { BOOK_STYLE_SPECS, DEFAULT_BOOK_STYLE, type BookStyle } from "./export/bookStyles";
import { DEFAULT_COVER_DESIGN, type CoverDesign } from "./export/coverDesign";
import { DEFAULT_IMAGE_STYLE, type ImageStyleSetting } from "./imageStyle";
import { DEFAULT_SCRIPT_PRINT, type ScriptPrint } from "./screenplay/export/scriptPrint";
import { assignSceneNumbers } from "./screenplay/lockedPages";
import { EMPTY_REVISIONS, clearScreenplayMarks, closeRevision as closeRevisionPass, markChanged, openRevision as openRevisionPass, type LockedPage, type RevColor, type Revisions } from "./screenplay/revisions";
import { hostOf, today } from "./research";
import { fetchImage, readPage } from "./web";
import { canReadPages } from "./capabilities";
import type { Photo } from "./imageSources";
import { readFiche, sourceUrl } from "./character";
import { cardFromTextFile, clipFromText } from "./clip";
import { markdownSource } from "./markdownText";
import { htmlToMarkdown, markdownToHtml } from "./storage/markdown";
import { readTitleField, writeTitleField, type TitleField } from "./screenplay/titlePage";
import { appendScene, headingTitles, releaseCard, renameHeading } from "./screenplay/link";
import { addEpisode, addSeason, allEpisodes, seriesMark as seriesMarkOf, episodeScenes, placeSceneInEpisode, seriesOf as readSeries, episodeAt, episodeOfCard, episodeOffset, episodeScript, inEpisode, moveSeriesPart, removeSeriesPart, renameSeriesPart, resolveEpisode, seriesOf, setEpisodeSynopsis, withEpisodeScript, withEpisodeTemplate } from "./screenplay/series";
import { partChapters, structureMark, structureOf } from "./screenplay/structure";
import { fmt, getT, loadAllLangs } from "./i18n";
import { demoProject } from "./demo";
import { fileName } from "./screenplay/export";
import { claimLock, deviceId, otherHolder, releaseLock } from "./projectLock";
import { authorFile, collabName, isAuthorColor, readAuthorFile, withAuthorComment, withAuthorName, withAuthorPresent, type AuthorFiles, type Me } from "./authors";
import { EMPTY_ROLES, isImposedReviewer, withDeclined, withRole, type Roles } from "./roles";
import { endLoad, startLoad } from "./loadProgress";
import { interactiveOffered, isInteractiveMeta, showsInteractive } from "./interactive";
import { END_TARGET, choicesAfterUndo, choicesIn, cleanLabel, editChoice, renameTargets, sceneSlugs, withChoices, withEnding, type ChoiceLine, type EndingKind } from "./interactive/choices";
import { interactiveScenes, interactiveSlugs } from "./interactive/scenes";
import { choiceGraph, choiceTree } from "./interactive/choices";
import { projectSections } from "./interactive/projectSections";
import { renumberSections, setSectionNumber, toggleSectionLock, withSections } from "./interactive/sections";
import { seedOf, targetsOf } from "./interactive/gamebook";
import { FACTS_KEY, cleanFactLabel, isFactName, newFactName, readFactLabels, storyFacts } from "./interactive/facts";
import { IMAGE_EXT, iaImageSource, iaImagesOf, readIaImageSource, type GeneratedImage } from "./ai/imageGen";
import { CARD_WIDTH, CardNode, FRAME_PADDING, FRAME_SIZE, FrameNode, SaveStatus, View, boxes, firstScreenplay, frameBox, lockProps, needsAllLangs, newId, openProject, planScenes, headingRenames, titlesFromHeadings, toFrameNode, toNode, toProject, withHtml } from "./projectState";
export type { CardNode, FrameNode, View, SaveStatus } from "./projectState";
export { CARD_WIDTH, planScenes, unknownMeta } from "./projectState";


/** De quoi annuler la suppression d'un commentaire : lui, et le texte de sa scène avant et après. */
export interface CommentUndo {
  cardId: string;
  comment: SceneComment;
  before: string;
  after: string;
  /** Scénario : les éléments avant et après le retrait de la note du commentaire. */
  script?: { before: Screenplay; after: Screenplay };
}

/** Commentaire montré dans le volet : `edit`, son champ prend le focus ; `reveal`, la vue ouvre le volet et sélectionne le passage. */
export interface CommentFocus {
  cardId: string;
  id: string;
  edit?: boolean;
  reveal?: boolean;
}

/** Ce qu'il faut pour défaire une fusion de scènes : l'étape d'historique, et ce qui n'y est pas (manuscrit, commentaires). */
export interface MergeUndo {
  from: string;
  into: string;
  step: unknown;
  manuscript: { from: string; into: string };
  comments: { from: SceneComment[] | undefined; into: SceneComment[] | undefined };
}

export interface CosmosState {
  title: string;
  kind: ProjectKind;
  setKind: (kind: ProjectKind) => void;
  /** Plan d'un roman : gabarit choisi et scènes rangées dans ses cases (voir plan.ts). */
  plan: Plan;
  setPlanTemplate: (template: PlanTemplate) => void;
  /** Range une scène dans une case du plan (à la fin, ou à la position donnée) ; `beat` null la sort du plan. */
  placeInPlan: (id: string, beat: string | null, index?: number) => void;
  /**
   * Pose un gabarit de l'auteur (« Mes gabarits ») ou met à jour celui en place : `rows` dans l'ordre du récit,
   * avec la clé d'une case déjà là (ses scènes la suivent) ou sans clé pour une case nouvelle. Annulable.
   */
  /** Gabarit de l'auteur posé dans le projet ; série : dans l'épisode `episode` (sinon l'épisode ouvert). */
  setCustomTemplate: (name: string, rows: { key?: string; from?: string; label: string; hint?: string; level?: number }[], episode?: string) => void;
  /** Range une scène dans une case du gabarit, roman (plan) ou scénario (section du Fountain). Annulable. */
  placeInBeat: (id: string, beat: string, index?: number) => void;
  /** Série : range la scène de cette carte dans un épisode, avec son texte (à la fin sans index). */
  placeInEpisode: (id: string, episode: string, index?: number) => void;
  /** Scénario : range la scène de cette carte à la fin d'un acte ou d'une séquence (#141), avec son texte. */
  placeInPart: (id: string, part: string) => void;
  /** Monte ou descend une scène d'un cran dans le plan. Rend faux si elle ne peut pas bouger. */
  stepInPlan: (id: string, way: "up" | "down") => boolean;
  /** Scénario : le corps d'une scène (après son en-tête et son synopsis), écrit depuis sa carte agrandie. */
  setSceneText: (cardId: string, body: ScreenplayElement[]) => Screenplay | null;
  /** Scénario : le synopsis Fountain de la scène reliée à cette carte. */
  setCardSceneSynopsis: (cardId: string, text: string) => void;
  /** Volet du manuscrit : une scène avant ou après une autre (case et chapitre de la voisine). */
  moveBookScene: (id: string, target: string, side: "before" | "after") => boolean;
  /** Volet du manuscrit : un cran plus haut ou plus bas (au bord d'un chapitre, change de chapitre). */
  stepBookScene: (id: string, way: "up" | "down") => boolean;
  /** Crée une carte Scène et la range dans cette case du plan. */
  addPlanScene: (title: string, beat: string, chapterId?: string | null) => string;
  /** Nouvelle scène rangée à la fin d'une case du gabarit : Plan d'un roman, ou séquencier d'un scénario (épisode donné). */
  addBeatScene: (title: string, beat: string, episode?: string | null) => string;
  /**
   * Manuscrit, deux fois Entrée : une nouvelle scène juste après `afterId`, dans la même case du plan et le
   * même chapitre, avec le texte `html` (la suite de la scène coupée). Rend son identifiant.
   */
  splitScene: (afterId: string, html: string) => string | null;
  // ---------- Roman interactif (lot 2, src/interactive/choices.ts) ----------
  /** Pose les choix d'une scène (bloc en fin de son texte ; sans ligne, le bloc part). Une étape d'historique. */
  setSceneChoices: (id: string, lines: ChoiceLine[]) => void;
  /** Type de la fin d'une scène (lot 14) : bonne, mauvaise, ou neutre (null). Sans effet si elle ne finit pas l'histoire. */
  setSceneEnding: (id: string, kind: EndingKind | null) => void;
  /** Ajoute un choix de `from` vers une scène (ou `END`). */
  addChoiceTo: (from: string, to: string, label?: string) => void;
  /** Modifie ou retire (null) le choix de rang `index` de la scène. */
  editChoiceAt: (from: string, index: number, next: { label: string; target: string; cond?: string; effects?: string[]; hidden?: boolean } | null) => void;
  /** Roman interactif (lot 4) : nouveau fait au libellé donné ; rend son nom (variable Ink), ou null. */
  createFact: (label: string) => string | null;
  /** Libellé d'un fait (gardé dans `storyFacts` de cosmos.json, hors historique) ; null l'oublie. */
  setFactLabel: (name: string, label: string | null) => void;
  /** Thème et CSS de la page web jouable (#122), gardés dans `webPage` de cosmos.json. */
  setWebPage: (patch: Partial<WebPageOptions>) => void;
  /** Livre-jeu (#127) : réglages gardés dans cosmos.json (`gamebook`, hors historique). */
  setGamebookPrefs: (patch: Partial<GamebookPrefs>) => void;
  /** Roman interactif, lot 12 : numéros des sections gardés dans cosmos.json (hors historique). */
  /** Enchaînements à relire (#120) : retient sans les faire relire ceux des scènes nouvelles (et l'ordre du moment au premier passage). */
  syncJunctions: () => void;
  /** « C'est bon » ou « Tout valider » de « Vérifier » : enchaînements validés (ajout seulement, hors historique). */
  approveJunctions: (list: readonly Junction[]) => void;
  freezeSections: () => void;
  /** Donne un numéro précis à une section et le garde ; false si c'est refusé (départ, 1, numéro gardé ailleurs). */
  setSectionNumber: (id: string, n: number) => boolean;
  toggleSectionLock: (id: string) => void;
  /** Refait le mélange des numéros (le départ au 1, les numéros gardés restent). */
  /** Refait le mélange des numéros (lot 13) ; rend le nombre de sections reliées restées voisines. */
  renumberSections: () => number;
  /** Nouvelle scène après `from` (même case, même chapitre) et le choix qui y mène ; posée près de `at` sur le canevas. */
  addSceneAfter: (from: string, at?: { x: number; y: number }, label?: string) => string | null;
  /** Coupe le récit : un nouveau chapitre commence à cette scène. Rend son identifiant. */
  startChapterAt: (sceneId: string) => string | null;
  /** Défait une coupure de scène : le texte de `fromId` revient à la fin de `intoId`, et sa carte part. */
  /**
   * Fusionne la scène `fromId` dans `intoId` (#23) : texte (manuscrit d'un roman, corps Fountain d'un scénario),
   * synopsis, fils et commentaires ; la carte de `fromId` part à la corbeille, sans message. Une étape d'historique.
   * Rend de quoi l'annuler (`undoMerge`), ou null si la fusion n'est pas possible (scénario : `fromId` doit suivre
   * immédiatement `intoId`, sans section entre elles).
   */
  joinScenes: (fromId: string, intoId: string) => MergeUndo | null;
  /** Scène qui peut rejoindre `id` : la suivante du récit (même chapitre d'un roman, aucune section entre elles d'un scénario). */
  nextMergeable: (id: string) => string | null;
  /** « Fusionner avec la scène suivante » (#23) : `joinScenes` et le message « … réunies · Annuler ». Rend la scène fondue, ou null. */
  mergeWithNext: (id: string) => string | null;
  /** Défait une fusion : l'étape d'historique si c'est encore la dernière (sinon la carte revient de la corbeille), puis les textes et les commentaires d'avant. */
  undoMerge: (undo: MergeUndo) => void;
  /**
   * « Insérer dans une scène… » (#240) : le texte d'une carte Idée rejoint la scène `sceneId` (début ou fin ;
   * roman : son manuscrit, scénario : des blocs d'action), ses fils passent à la scène et la carte part à la corbeille,
   * sans message. Une étape d'historique. Rend de quoi l'annuler (`undoMerge`), ou null si ce n'est pas possible
   * (carte vide ou d'un autre type, scène réservée par un coauteur, mode Relecteur).
   */
  insertCardIntoScene: (cardId: string, sceneId: string, where: InsertWhere) => MergeUndo | null;
  /** `insertCardIntoScene` et le message « Inséré dans « … » · Annuler ». Rend true si le texte est entré. */
  insertIntoScene: (cardId: string, sceneId: string, where: InsertWhere) => boolean;
  /** Carte dont on choisit la scène où insérer le texte (fenêtre « Insérer dans une scène… »). État d'affichage. */
  insertCardId: string | null;
  openInsertIntoScene: (cardId: string | null) => void;
  /**
   * Manuscrit d'un roman : scène du curseur où insérer une carte (fenêtre « Insérer une carte ici… », même dialogue
   * `insert`, qui liste alors les Idées écrites). État d'affichage.
   */
  insertCaretScene: string | null;
  openInsertAtCaret: (sceneId: string) => void;
  /** Le texte de la scène peut-il recevoir une carte ici (ni mode Relecteur, ni scène réservée par un coauteur) ? */
  canInsertInto: (sceneId: string) => boolean;
  /**
   * Après une insertion au curseur du Manuscrit (le texte est déjà dans la scène, `before` est son texte d'avant) :
   * fils de la carte rattachés à la scène, carte à la corbeille, message « Inséré dans « … » · Annuler » (qui remet
   * aussi `before`). Une étape d'historique. Faux si la carte ou la scène n'existent plus.
   */
  absorbCard: (cardId: string, sceneId: string, before: string) => boolean;
  /** Range une scène dans un chapitre, ou l'en sort (null). */
  setSceneChapter: (sceneId: string, chapterId: string | null) => void;
  renamePlanChapter: (id: string, title: string) => void;
  /** Supprime un chapitre ; ses scènes rejoignent le chapitre précédent. */
  deletePlanChapter: (id: string) => void;
  /** Déplace un chapitre entier avant la scène `before` (null : à la fin du récit). */
  movePlanChapter: (id: string, before: string | null) => void;
  /** Range toutes les cartes du canevas en cadres (type, gabarit, chapitres) et relie les scènes. */
  organizeCanvas: () => void;
  /** Canevas rangé par saison, épisode ou case : une carte mesurée plus haute que prévu (posée canevas fermé, sur une
   *  hauteur estimée) qui dépasse de son cadre fait ranger de nouveau. Rien ne change sinon. */
  refitStory: () => void;
  /** Assistant personnage : ajoute la question (en gras) et la réponse au texte de la fiche. */
  /** Réponse à une question de l'assistant : le champ lié de la fiche s'il est vide, sinon les réponses rangées. */
  answerQuestion: (id: string, key: string, question: string, answer: string) => void;
  /** Modifie (ou efface, texte vide) une réponse rangée. */
  setReponse: (id: string, key: string, answer: string) => void;
  /** Assistant personnage, « Je ne sais pas encore » : crée une carte Question reliée au personnage. */
  parkQuestion: (id: string, question: string) => boolean;
  /** Retire une question gardée pour plus tard (répondue ailleurs, ou plus utile). */
  dropQuestion: (id: string, question: string) => void;
  /** Change un champ de la fiche d'un personnage (vide : retiré). */
  setFiche: (id: string, field: SheetField, value: string) => void;
  /** « Pour X, la scène finit » d'une scène pour un personnage qui ne la raconte pas (`fiche.issues`) ; vide : retirée. */
  setIssueFor: (sceneId: string, characterId: string, value: string) => void;
  /** Ordre des intrigues du projet (#158) : `ids`, toutes les intrigues dans l'ordre voulu, reçoivent leur rang (une étape). */
  setPlotOrder: (ids: string[]) => void;
  /**
   * Versions d'une scène (1.13.0, versions.ts) : texte du moment (manuscrit d'un roman ; synopsis et corps Fountain
   * d'un scénario), null si la scène n'a rien à garder.
   */
  sceneVersionText: (cardId: string) => { text: string; words: number } | null;
  /** Garde le texte actuel de la scène comme version (titre facultatif). Rend le nom du fichier, ou null (rien à garder). */
  keepVersion: (cardId: string, title?: string) => Promise<string | null>;
  /**
   * Revient à une version : le texte actuel est d'abord gardé comme version (`beforeTitle`), puis remplacé. Faux si
   * la version manque, n'est pas du même type de projet ou si la scène n'existe plus.
   */
  restoreVersion: (cardId: string, name: string, beforeTitle: string) => Promise<boolean>;
  /** Scène dont la fenêtre « Versions » est ouverte (affichage, jamais enregistré). */
  versionsFor: string | null;
  /** Ouvre la fenêtre des versions d'une scène ; `keep` : le champ « Garder cette version » prend le focus. */
  openVersions: (cardId: string, keep?: boolean) => void;
  versionsKeep: boolean;
  // ---------- Commentaires ancrés (1.13.0, comments.ts) : hors historique, comme le manuscrit ----------
  comments: Comments;
  /** Qui écrit dans le projet (#128, authors.ts) : fichiers auteurs/<appareil>.md, tels quels, hors historique. */
  authors: AuthorFiles;
  /** Verrou « structure » d'un projet partagé (#131, structureLock.ts) : structure/<appareil>.md, tels quels. */
  structure: Record<string, string>;
  /** Réorganisation refusée parce qu'un coauteur a la main (affichage, jamais enregistré). */
  structureRefused: number;
  /** Scènes réservées d'un projet partagé (#131, reservations.ts) : reservations/<appareil>.md, tels quels. */
  reservations: Record<string, string>;
  /** « Modifiée par… » d'un projet partagé (journal/<appareil>.md, #131), tel quel par appareil. */
  sceneEdits: Record<string, string>;
  /** Dernière visite de cet appareil (#135, seenScenes.ts) : état de la séance, gardé dans IndexedDB. */
  seen: SeenMap | null;
  /** Visite précédente de ce projet sur cet appareil (ms, 0 : première), pour lister les réorganisations. */
  lastVisit: number;
  /** Bandeau « Camille a modifié 3 scènes depuis ta dernière visite », posé à l'ouverture. */
  changesNotice: boolean;
  setChangesNotice: (on: boolean) => void;
  /** Scènes changées par un coauteur depuis la dernière visite. */
  coauthorChanges: () => SceneChange[];
  /** Accepter : le texte d'aujourd'hui devient le texte vu. */
  acceptChanges: (ids: string[]) => void;
  /** Copies de conflit d'un service de synchronisation (#132), à part du projet : jamais lues ni enregistrées. */
  serviceCopies: ServiceCopy[];
  /** Contenu de chacune, au moment où elle a été vue. */
  serviceCopyTexts: FileMap;
  /** Garder la version du projet : la copie du service est effacée. */
  keepOriginal: (copy: string) => Promise<void>;
  /** Garder la copie du service : elle remplace le fichier du projet (texte d'une scène gardé d'abord en version). */
  keepServiceCopy: (copy: string) => Promise<void>;
  /** Revenir à ma version : le texte du coauteur est gardé en version, puis le texte vu revient. */
  revertChange: (cardId: string) => Promise<boolean>;
  /** Remplace le texte d'une scène (Markdown d'un roman, Fountain du corps d'un scénario). */
  putSceneText: (cardId: string, text: string) => boolean;
  /** « Je prends cette scène » ; `take` : la reprendre à un coauteur (après confirmation). Projet partagé seulement. */
  reserveScene: (id: string, take?: boolean) => void;
  /** « Je la rends ». */
  returnScene: (id: string) => void;
  /** Demander au coauteur qui tient la scène de la rendre ; `cancel` : retirer la demande. */
  askScene: (id: string, cancel?: boolean) => void;
  /** Commentaire montré dans le volet (affichage) ; `edit` : son champ prend le focus. */
  commentFocus: CommentFocus | null;
  setCommentFocus: (focus: CommentFocus | null) => void;
  /** Nouveau commentaire, vide, sur un passage déjà marqué dans le texte (la marque porte `id`). */
  addComment: (cardId: string, id: string, quote: string) => void;
  editComment: (cardId: string, id: string, text: string) => void;
  resolveComment: (cardId: string, id: string, resolved: boolean) => void;
  /** Mode Relecteur sur cet appareil pour le projet ouvert (#130) : le texte des scènes ne se modifie pas. */
  reviewer: boolean;
  /** Mode Relecteur choisi sur cet appareil ; refusé quand l'auteur l'impose (rôle, copie de relecture). */
  setReviewer: (on: boolean) => void;
  /** Relecteurs désignés par l'auteur (#130), dans cosmos.json. */
  roles: Roles;
  /** Copie envoyée pour relecture : mode Relecteur sans en sortir. */
  reviewCopy: boolean;
  /** L'auteur règle une personne sur Relecteur (true) ou Coauteur (false). Refusé à un relecteur. */
  setRole: (device: string, reviewer: boolean) => void;
  /** L'auteur refuse la demande à écrire d'un relecteur. */
  declineRequest: (device: string) => void;
  /** Le relecteur imposé demande à écrire (ligne `request` de son fichier auteurs/). */
  requestWrite: () => void;
  /** Texte proposé à la place du passage commenté (null : plus de suggestion, "" : supprimer le passage). */
  setSuggestion: (cardId: string, id: string, text: string | null) => void;
  /** L'auteur accepte : version de la scène gardée, passage remplacé, commentaire résolu. Faux si le passage a disparu. */
  acceptSuggestion: (cardId: string, id: string) => Promise<boolean>;
  /** L'auteur refuse : le commentaire est résolu, la suggestion reste lisible. */
  refuseSuggestion: (cardId: string, id: string) => void;
  /** Revenir sur une suggestion acceptée : le texte remplacé revient, le commentaire est rouvert. */
  undoSuggestion: (cardId: string, id: string) => boolean;
  /** Texte actuel du passage marqué par un commentaire (roman : le passage ; scénario : l'élément), sinon null. */
  commentedText: (cardId: string, id: string) => string | null;
  /** « Reprendre les commentaires de ce .zip » : ceux qui manquent, rattachés à leur passage quand il se retrouve. */
  importComments: (data: Uint8Array) => Promise<{ added: number; detached: number } | null>;
  /** Supprime un commentaire et sa marque ; rend de quoi l'annuler (`undoDeleteComment`). */
  deleteComment: (cardId: string, id: string) => CommentUndo | null;
  undoDeleteComment: (undo: CommentUndo) => void;
  /** Point de vue d'une scène confié à un nouveau personnage (carte créée sur le canevas), en une étape. */
  createPov: (sceneId: string, name: string) => string | null;
  /** Ouvre la fiche d'une carte dans la Bible ; `assistant` : avec l'assistant ouvert. */
  openInBible: (id: string, assistant?: boolean) => void;
  /** Revient à l'écriture (Manuscrit ou Scénario), au curseur d'où l'on était parti pour la Bible. */
  backFromBible: () => void;
  /**
   * Range une source (lien, extrait, image collés ou déposés) dans la zone Recherche du canevas, créée au
   * besoin et agrandie si elle est pleine. Une seule étape d'historique. Rend l'identifiant de la carte.
   */
  /** Carte Lien, Image ou Extrait (type `source`), posée à `at` (point du canevas) ou au centre de la vue. */
  addResearchCard: (card: { title: string; html: string; fiche?: Record<string, string>; image?: string; fichier?: string; type?: CardType }, at?: { x: number; y: number }) => string;
  /** Un PDF déposé, collé ou choisi : une carte Document (le PDF et l'aperçu de sa première page dans medias/). */
  addDocument: (file: { name: string; data: Uint8Array }, at?: { x: number; y: number }) => Promise<string | null>;
  /** Le PDF d'une carte existante (Document encore vide, ou carte vide qui le devient). Rend faux en cas d'échec. */
  setCardDocument: (id: string, file: { name: string; data: Uint8Array }) => Promise<boolean>;
  /** L'auteur choisit un PDF : pour la carte `id`, sinon une nouvelle carte posée en `at`. */
  pickDocument: (id?: string, at?: { x: number; y: number }) => Promise<void>;
  /** Menu « Nouvelle carte » : l'auteur choisit une image de l'appareil, elle devient une carte Image. */
  pickImageCard: (at?: { x: number; y: number }) => Promise<void>;
  /** Carte Lien encore sans adresse : une adresse tapée dans son titre devient son lien. Rend vrai si c'est fait. */
  linkFromTitle: (id: string) => boolean;
  /** Où va la photo choisie dans la recherche de photos : une nouvelle carte Image, la galerie d'une fiche, ou l'image d'une carte. */
  photoTarget: { kind: "canvas"; at?: { x: number; y: number } } | { kind: "gallery"; id: string } | { kind: "card"; id: string } | { kind: "cover" } | { kind: "text" } | null;
  openPhotos: (target: NonNullable<CosmosState["photoTarget"]>) => void;
  /** Image dans le texte d'une scène (#87) : copiée dans medias/ sous un nom neuf ; rend ce nom, ou null. */
  storeTextImage: (file: { name: string; data: Uint8Array }) => Promise<string | null>;
  /** Image de l'appareil posée dans le texte de l'éditeur qui l'attend (textImageState.ts). */
  pickTextImage: () => Promise<boolean>;
  /** Télécharge la photo choisie et la pose (carte Image créditée, ou galerie). Rend faux si le téléchargement échoue. */
  addPhoto: (photo: Photo) => Promise<boolean>;
  /** Carte Document ouverte dans la liseuse (fenêtre « document »). */
  documentCard: string | null;
  openDocument: (id: string) => void;
  /** Une image collée ou déposée devient une source illustrée de la zone Recherche. */
  addResearchImage: (file: { name: string; data: Uint8Array }, at?: { x: number; y: number }) => Promise<string | null>;
  /** Un lien ou un texte collé ou déposé devient une source de la zone Recherche (consultée aujourd'hui). */
  /** `image` : l'adresse est celle d'une image (glissée depuis une page), même sans extension. */
  addResearchClip: (text: string, at?: { x: number; y: number }, image?: boolean) => string | null;
  /** Carte Lien dont l'adresse mène à une image : téléchargée, elle en fait une carte Image (sinon la page est lue). */
  linkToImage: (id: string) => Promise<boolean>;
  /** Fichier texte déposé ou collé (.md, .txt) : une carte du type qu'il annonce (en-tête, en-tête de scène), sinon une Idée. */
  addTextFile: (fileName: string, text: string, at?: { x: number; y: number }) => string | null;
  /**
   * Coller dans une carte encore vide : une adresse web en fait la carte Lien (titre et image du site
   * arrivent ensuite), une image en fait la carte Image. Rend faux si la carte n'est pas vide ou si ce
   * qu'on colle n'est ni l'un ni l'autre (le collage suit alors son chemin normal).
   */
  turnIntoLink: (id: string, text: string) => boolean;
  /** Dernières cartes copiées (état de la session, jamais enregistré). */
  cardCopy: CardCopy | null;
  /** Copie ces cartes ; rend le texte lisible à mettre dans le presse-papiers du système. */
  copyCards: (ids: string[]) => string;
  /** Colle les dernières cartes copiées près de `at` (sinon à côté des originales) : une étape d'historique. */
  pasteCards: (at?: { x: number; y: number }) => string[];
  /** Copie puis colle aussitôt à côté (menu ⋯, Cmd/Ctrl + D). */
  duplicateCards: (ids: string[]) => string[];
  /** Texte collé sur une carte (pas dans un de ses champs) : il va dans la carte, à la fin, jamais dans une nouvelle carte. */
  pasteIntoCard: (id: string, text: string) => boolean;
  turnIntoImage: (id: string, file: { name: string; data: Uint8Array }) => Promise<boolean>;
  /**
   * Complète une source depuis sa page : titre (s'il n'est que le nom du site), auteur, publication, et
   * image du site si la carte n'en a pas. Ne remplace jamais ce que l'auteur a écrit. Hors historique.
   */
  completeSource: (id: string) => Promise<boolean>;
  /** Dernière source ajoutée par collage ou dépôt : le canevas l'annonce (« Voir »). */
  /** Montre la zone Recherche (créée au besoin). */
  /** Cadre à montrer sur le canevas (zone Recherche), puis remis à null. */
  focusFrame: string | null;
  clearFocusFrame: () => void;
  /** Fenêtre ouverte par-dessus l'app : raccourcis clavier ou « À propos ». */
  dialog: "shortcuts" | "about" | "trash" | "document" | "photos" | "card" | "replace" | "paperback" | "epub" | "stats" | "scriptPdf" | "bibleExport" | "goto" | "profile" | "vrac" | "versions" | "backups" | "commands" | "synonyms" | "names" | "revisions" | "play" | "webPage" | "synopsis" | "cast" | "changes" | "copies" | "insert" | null;
  setDialog: (dialog: "shortcuts" | "about" | "trash" | "document" | "photos" | "card" | "replace" | "paperback" | "epub" | "stats" | "scriptPdf" | "bibleExport" | "goto" | "profile" | "vrac" | "versions" | "backups" | "commands" | "synonyms" | "names" | "revisions" | "play" | "webPage" | "synopsis" | "cast" | "changes" | "copies" | "insert" | null) => void;
  /** Fenêtre « Rechercher et remplacer » : texte de départ, scène en cours, carte à renommer. */
  replaceInit: ReplaceInit | null;
  openReplace: (init?: Partial<ReplaceInit>) => void;
  /** Occurrences que trouverait ce remplacement (sans rien changer). */
  countReplace: (req: ReplaceRequest) => number;
  /** Remplace dans les textes et rend le nombre de remplacements ; « Annuler » (undoReplace) remet tout. */
  replaceText: (req: ReplaceRequest) => number;
  undoReplace: () => void;
  replaceUndo: ReplaceSnapshot | null;
  /**
   * États d'affichage du canevas, jamais enregistrés ni annulables : carte mise en avant (le reste estompé),
   * filtre, carte agrandie, menu d'une carte.
   */
  /** Scénario : filtre par personnage (« Ses scènes », « Ses répliques »). Affichage, jamais enregistré. */
  charFilter: CharacterFilter | null;
  setCharFilter: (filter: CharacterFilter | null) => void;
  /**
   * Lire le récit fil par fil (#117) : le Manuscrit ou le Scénario ne montrent que les scènes d'une carte.
   * Affichage, jamais enregistré ; exclusif du filtre par personnage.
   */
  threadFilter: ThreadFilter | null;
  setThreadFilter: (filter: ThreadFilter | null) => void;
  /** « Lire ces scènes » : pose le filtre sur la carte et ouvre la vue d'écriture (tout le scénario d'une série). */
  readThread: (id: string) => void;
  spotlightId: string | null;
  setSpotlight: (id: string | null) => void;
  filter: CanvasFilter;
  /** Types masqués (filtre par type). La sélection des cartes masquées est retirée. */
  setFilterTypes: (types: CardType[]) => void;
  /** Filtre du canevas sur un narrateur : seules ses scènes restent (null : toutes les scènes). */
  setFilterPov: (pov: string | null) => void;
  /** Préparations (#119) : seules les scènes reliées par une préparation, et ces fils. */
  setFilterSetups: (on: boolean) => void;
  /** « Filtrer sur cette carte » : elle et ses voisines directes ; null l'enlève. */
  setFilterCard: (id: string | null) => void;
  /** « Tout afficher ». */
  clearFilter: () => void;
  /** Carte ouverte en grand (titre, texte, fiche, image), dans la fenêtre « card ». */
  expandedId: string | null;
  expandCard: (id: string | null) => void;
  /** Carte dont le menu (⋯, clic droit) est ouvert. */
  cardMenu: string | null;
  setCardMenu: (id: string | null) => void;
  /** Ouvre une scène dans le manuscrit (ou le scénario) : identifiant de sa carte, ou `SCENE_AT` + rang de son en-tête. */
  openInManuscript: (id: string, needle?: string, caret?: { el?: number; offset: number }, nth?: number) => void;
  /** Scène à montrer en arrivant dans le manuscrit, puis remise à null. */
  manuscriptTarget: string | null;
  /** Passage à sélectionner dans cette scène (recherche par le sens) ; null : le haut de la scène. */
  manuscriptNeedle: string | null;
  /** Place du curseur dans cette scène (« Reprendre là où j'en étais », #27) : élément et caractère. */
  manuscriptCaret: { el?: number; offset: number } | null;
  /** Recherche des vues d'écriture (#85) : rang de l'occurrence de `manuscriptNeedle` à sélectionner dans la scène. */
  manuscriptNth: number | null;
  clearManuscriptTarget: () => void;
  /** Coche ou décoche la n-ième case d'une carte ou d'une scène du manuscrit. */
  toggleTodo: (id: string, where: "card" | "manuscript", index: number) => void;
  /** Fiche à montrer en arrivant dans la Bible, puis remise à null. */
  bibleTarget: { id: string; assistant: boolean } | null;
  /** Où reprendre l'écriture si l'on est venu à la Bible depuis le Manuscrit ou le Scénario (état d'affichage, jamais enregistré). */
  bibleReturn: { scene: string; el?: number; offset?: number } | null;
  /** Demande au canevas de cadrer tout le projet (après un rangement). */
  fitRequest: number;
  clearBibleTarget: () => void;
  /** Crée une carte Question reliée aux cartes citées (alerte de cohérence gardée pour plus tard). */
  addQuestionAbout: (title: string, cardIds: string[]) => string;
  /** Manuscrit d'un roman : texte de chaque scène (HTML), par identifiant de carte Scène. */
  manuscript: Manuscript;
  setManuscriptText: (id: string, html: string) => void;
  goals: Goals;
  setGoals: (goals: Goals) => void;
  /** Couverture du projet (tête de la Bible) : tagline, logline, pastilles… Voir pitch.ts. */
  pitch: Pitch;
  /** Passages retirés du manuscrit, gardés au chutier (voir chutier.ts). */
  chutier: Passage[];
  addPassage: (passage: Passage) => void;
  removePassage: (id: string) => void;
  /** Clés de cosmos.json écrites par une version plus récente et inconnues ici : réécrites telles quelles. */
  metaKeep: Record<string, unknown>;
  /** Place des cartes dont le fichier n'est pas encore arrivé d'iCloud (projectState, `awaitingLayout`). */
  awaitingLayout: CardLayout[];
  setPitch: (key: PitchField, value: string) => void;
  /**
   * Couverture du livre ou affiche du film (#52), hors historique comme la couverture : nom d'un fichier de
   * `medias/`, ou `null` pour la retirer (le fichier reste). `ia` marque une image générée, `credit` une photo libre.
   */
  setCoverVisual: (name: string | null, extra?: { ia?: string; credit?: string }) => void;
  /** Image de la couverture choisie sur l'appareil, ou déposée (`file`). */
  pickCoverVisual: (file?: { name: string; data: Uint8Array }) => Promise<boolean>;
  /**
   * Image de la couverture agrandie sur l'appareil (#78, lot 4) : copiée dans medias/ sous un nom neuf, elle
   * remplace l'ancienne (qui reste dans le dossier, comme toujours) et garde sa marque d'IA ou son crédit.
   */
  setUpscaledCover: (data: Uint8Array) => Promise<string | null>;
  /** Réglages du livre broché (fenêtre « Livre broché »), hors historique comme la couverture. */
  print: PrintOptions;
  setPrint: (patch: Partial<PrintOptions>) => void;
  /** Réglages de l'export PDF du scénario (`scriptPdf` de cosmos.json), hors historique comme `print`. */
  scriptPdf: ScriptPrint;
  setScriptPdf: (patch: Partial<ScriptPrint>) => void;
  /** Révisions du scénario (`revisions` de cosmos.json, #18), hors historique comme `scriptPdf`. */
  revisions: Revisions;
  /** Ouvre une passe : tout élément modifié ou ajouté ensuite porte sa marque. */
  openRevision: (opts: { date: string; label?: string; color?: RevColor }) => void;
  /** Ferme la passe ouverte : les marques posées restent, aucune nouvelle. */
  closeRevision: () => void;
  /** « Nouvelle version propre » : retire toutes les marques du texte (les passes restent), une étape d'annulation. */
  clearRevisionMarks: () => void;
  /** Verrouille les pages (#18, lot 2) : numérote les scènes (1, 2, 3…) et fige l'élément qui ouvre chaque page. */
  lockPages: (pages: LockedPage[]) => void;
  /** Déverrouille : les pages se recalculent, les numéros de scène déjà posés restent. */
  unlockPages: () => void;
  /** Réglages de l'export de la Bible (`bibleExport` de cosmos.json), hors historique comme `print`. */
  bibleExport: BibleExportState;
  setBibleExport: (next: BibleExportState) => void;
  /** Réglages de la couverture complète du livre broché (`coverDesign` de cosmos.json, #78), hors historique comme `print`. */
  coverDesign: CoverDesign;
  setCoverDesign: (patch: Partial<CoverDesign>) => void;
  /** Style du livre broché et de l'EPUB (`bookStyle` de cosmos.json, #258) ; le choisir règle aussi la lettrine (`print.dropCap`). */
  bookStyle: BookStyle;
  setBookStyle: (style: BookStyle) => void;
  /** Style des images générées du projet (`imageStyle` de cosmos.json, #208, #209), hors historique comme `print`. */
  imageStyle: ImageStyleSetting;
  setImageStyle: (patch: Partial<ImageStyleSetting>) => void;
  progress: Progress;
  /** Total de mots avant la première modification de la séance (null : rien n'a encore été écrit), objectif de séance (#20). État d'affichage. */
  sessionStart: number | null;
  /** Repart d'une séance neuve : le compte revient à zéro. */
  resetSession: () => void;
  /** Recrée la carte Scène d'un texte du manuscrit dont la carte a été supprimée. */
  restoreScene: (id: string) => void;
  /** Corbeille : cartes supprimées, restaurables (corbeille/<id>.md). */
  trash: TrashedCard[];
  /** Cartes qui viennent de partir à la corbeille (message « Annuler · Voir la corbeille »). */
  /** Message après une suppression ; `merged` : après une fusion de scènes (#23) ou une carte insérée dans une scène (#240, `inserted`), « Annuler » passe par `undoMerge`. */
  trashNotice: { count: number; title: string; at: number; merged?: { into: string; undo: MergeUndo; inserted?: boolean } } | null;
  clearTrashNotice: () => void;
  /** Chapitre dont l'auteur demande la suppression : une fenêtre demande confirmation (rien n'est changé avant). */
  confirmChapter: string | null;
  askDeleteChapter: (id: string) => void;
  clearConfirmChapter: () => void;
  /** Remet une carte de la corbeille à sa place, avec ses fils et sa scène du scénario. */
  restoreFromTrash: (id: string) => void;
  /** Séquencier : met à la corbeille la scène du scénario qui commence à l'élément `start` (avec sa carte). */
  trashScreenplayScene: (start: number) => void;
  /**
   * Pages verrouillées (#46) : la scène qui commence à l'élément `start` (rang dans tout le scénario) laisse
   * « OMIS » à sa place, avec son numéro ; son texte et sa carte partent à la corbeille. Une étape.
   */
  omitScreenplayScene: (start: number) => void;
  /** Supprime définitivement une carte de la corbeille (ou toutes, sans identifiant). */
  purgeTrash: (id?: string) => void;
  /** Renomme le projet (et la page de titre du scénario, si elle portait l'ancien titre). */
  setTitle: (title: string) => void;
  /** Format de page du scénario (estimation des pages, puis PDF). */
  paper: Paper;
  /** Faux tant que le format n'a pas été fixé (projet roman) : il n'est alors pas écrit dans cosmos.json. */
  paperChosen: boolean;
  setPaper: (paper: Paper) => void;
  /** Scénario : numéroter les scènes dans l'éditeur et les exports. */
  sceneNumbers: boolean;
  setSceneNumbers: (on: boolean) => void;
  /** Scénario : souligner les en-têtes de scène dans l'éditeur et les exports. */
  underlineHeadings: boolean;
  setUnderlineHeadings: (on: boolean) => void;
  /** Fils du canevas masqués : réglage du projet, enregistré dans cosmos.json, hors historique. */
  hideWires: boolean;
  setHideWires: (on: boolean) => void;
  /** Projet partagé entre plusieurs auteurs (#131) : réglage du projet, dans cosmos.json, hors historique. */
  shared: boolean;
  setShared: (on: boolean) => void;
  /** Préparations mises en avant (pastille d'une carte Scène) : cette scène et celles qu'elle prépare ou qui la
   *  préparent restent nettes, les autres cartes sont estompées (affichage, jamais enregistré). */
  setupFocus: string | null;
  focusSetups: (id: string | null) => void;
  /** Fils masqués : cartes dont on a rallumé les fils (affichage, jamais enregistré). */
  wiresShown: string[];
  toggleCardWires: (id: string) => void;
  /** Ne plus suivre aucun fil (Échap sur le canevas) : les cartes estompées reviennent (#81). */
  clearCardWires: () => void;
  // ---------- Mode Atelier (1.8.0) : l'IA propose du texte, marqué et journalisé (voir atelier.ts) ----------
  /** Mode de l'IA du projet : réglage enregistré dans cosmos.json (`aiMode`), hors historique. */
  aiMode: AiMode;
  setAiMode: (mode: AiMode) => void;
  /** Journal de l'IA (ia-journal.md), tel quel. On n'y fait qu'ajouter des lignes, hors historique. */
  journal: string;
  /** Ajoute une ligne au journal (texte proposé par l'IA et accepté), avec le service et le modèle de l'appareil. */
  logAtelier: (action: AtelierAction, target: string, words: number, extra?: { model?: string; detail?: string; service?: string }) => void;
  /** Assistant externe (#62) : tout ce que fait `fn` (plusieurs actions) ne fait qu'une étape d'annulation. */
  externalEdit: <T>(fn: () => T) => T;
  /** « Je l'ai repris » : retire la marque de l'IA d'un passage (ou de tous) d'une carte ou d'une scène du roman. */
  unmarkIaPassage: (id: string, where: "card" | "manuscript", markId?: string) => void;
  /** « Je l'ai repris » sur un élément du scénario (note [[ia]]) : l'élément d'index donné. */
  unmarkIaElement: (index: number) => void;
  /** Synopsis proposé et accepté pour une scène (roman : fiche ; scénario : ligne « = » avec [[ia]]). Une étape. */
  acceptIaSynopsis: (id: string, text: string) => void;
  /** Piste proposée et acceptée : une carte Idée reliée à la scène par un fil « piste ». Une étape. Rend son identifiant. */
  acceptIaDirection: (sceneId: string, text: string) => string | null;
  /** Champ de la couverture proposé et accepté (hors historique, comme la couverture). */
  /** `who` : service et modèle du journal, quand ce n'est pas l'IA réglée sur l'appareil (assistant externe). */
  acceptIaPitch: (key: PitchText, text: string, who?: { service: string; model: string }) => void;
  /** « Je l'ai repris » sur un champ de la couverture : il garde son texte, sans la marque de l'IA. */
  reworkIaPitch: (key: PitchText) => void;
  /** « Je l'ai repris » sur un champ d'une carte (titre, synopsis, clé de fiche) : la marque part, le texte reste. */
  reworkIaField: (id: string, key: string) => void;
  /** Champ de la fiche d'une carte proposé et accepté. Une étape. */
  acceptIaFiche: (id: string, key: SheetField, text: string) => void;
  // ---------- Images de référence générées (1.10.0, mode Atelier, voir ai/imageGen.ts) ----------
  /** Fenêtre Photos ouverte sur la génération d'image (lu une fois par PhotoSearch à l'ouverture). */
  photoGenerate: boolean;
  /** Ouvre la fenêtre Photos sur « Générer une image », pour la cible donnée (comme openPhotos). */
  openImageGen: (target: NonNullable<CosmosState["photoTarget"]>) => void;
  /**
   * « Garder » une image générée : copiée dans medias/ sous un nom neuf, posée comme image principale (ou dans la
   * galerie, ou en nouvelle carte Image), marquée (`iaImages`, et crédit d'une carte Image) et journalisée. Une étape.
   */
  keepGeneratedImage: (image: GeneratedImage, source: { provider: string; model: string; detail: string; title?: string }) => Promise<boolean>;
  /** Copies Markdown du projet dans markdown/ (réglage du projet, oui par défaut). */
  markdownCopies: boolean;
  setMarkdownCopies: (on: boolean) => void;
  /** Mode focus de l'éditeur de scénario : seule la feuille reste à l'écran. */
  focusMode: boolean;
  setFocusMode: (on: boolean) => void;
  nodes: CardNode[];
  edges: Edge[];
  /** Texte du scénario (scenario.fountain). null tant que le projet n'a jamais été un scénario. */
  screenplay: Screenplay | null;
  /** Le scénario tel qu'il est sur disque : tant qu'il n'a pas changé, le fichier n'est pas réécrit. */
  savedScreenplay: Screenplay | null;
  /**
   * Remplace le scénario. Les titres des cartes liées suivent leurs en-têtes.
   * `undoable` : le changement entre dans l'historique (séquencier). Sinon il vient de l'éditeur, qui a
   * son propre historique : celui du canevas est alors vidé, pour qu'annuler une carte n'efface jamais du texte.
   */
  setScreenplay: (screenplay: Screenplay, undoable?: boolean) => void;
  /**
   * Écrit un champ de la page de titre du scénario (une valeur vide le retire) et rend le scénario
   * obtenu. Le titre du projet suit quand il était le même ; le nom d'auteur est retenu sur l'appareil.
   */
  setTitlePageField: (field: TitleField, value: string) => Screenplay | null;
  /**
   * Série (docs/plan-episodes.md, screenplay/series.ts) : épisode ouvert dans la vue Scénario. null : tout le
   * scénario. État d'affichage, jamais enregistré (tout le scénario à l'ouverture).
   */
  currentEpisode: string | null;
  /** Export d'une série (lot 3), état d'affichage : null suit l'épisode ouvert, "" tout le scénario, sinon une saison ou un épisode. */
  exportPart: string | null;
  setExportPart: (part: string | null) => void;
  /** Ouvre un épisode dans la vue Scénario (null : tout le scénario). Ne change pas de vue. */
  openEpisode: (id: string | null) => void;
  /**
   * Série (docs/plan-episodes.md) : nouvel épisode à la fin d'une saison (la dernière par défaut), en une étape
   * d'historique. Le premier crée « Saison 1 » et reçoit le texte déjà écrit. Rend son identifiant.
   */
  addSeriesEpisode: (season?: string | null) => string | null;
  /** Nouvelle saison, à la fin. Rend son identifiant. */
  addSeriesSeason: () => string | null;
  renameSeriesPart: (id: string, title: string) => void;
  setEpisodeSynopsis: (id: string, text: string) => void;
  /** Un cran vers le haut (-1) ou le bas : un épisode passe dans la saison voisine à son bord. */
  moveSeriesPart: (id: string, way: -1 | 1) => void;
  /** Retire une saison ou un épisode : seule la section part, le texte rejoint ce qui précède. */
  removeSeriesPart: (id: string) => void;
  /** Remplace le texte de l'épisode ouvert (ou tout le scénario hors d'une saison), comme `setScreenplay`. */
  setScript: (script: Screenplay, undoable?: boolean, episode?: string | null) => void;
  /** Historique d'annulation : états précédents et états annulés (cartes, fils, scénario). */
  past: Snapshot[];
  future: Snapshot[];
  undo: () => void;
  redo: () => void;
  /** Montre une carte sur le canevas (résultat de recherche) : vue Canevas, carte centrée et sélectionnée. */
  revealCard: (id: string) => void;
  view: View;
  focusId: string | null;
  /** Carte qui vient d'être créée : son éditeur prend le focus dès qu'il est prêt. */
  pendingFocusId: string | null;
  clearPendingFocus: () => void;
  status: SaveStatus;
  loaded: boolean;
  /** Accueil (choix du projet) ou projet ouvert. */
  screen: "home" | "project";
  /** Projets connus de cet appareil, pour l'accueil (sans les projets masqués). */
  projects: ProjectEntry[];
  /** Projets masqués de l'accueil : toujours là, réaffichables (réglage de l'appareil). */
  hiddenProjects: ProjectEntry[];
  /** Le dossier choisi à l'accueil ne contient pas de projet. */
  homeNotice: boolean;
  /** Au lancement : liste les projets et affiche l'accueil. */
  start: () => Promise<void>;
  /** Autre appareil qui a ouvert ce projet : lecture seule, rien n'est enregistré. */
  lockedBy: string | null;
  /** Reprend la main : relit le projet sur le disque et pose le verrou (les changements faits en lecture seule sont perdus). */
  takeOver: () => Promise<void>;
  openProject: (id: string) => Promise<void>;
  /** « Reprendre là où j'en étais » (#27) : ouvre le projet, puis la vue, la scène et le curseur gardés sur l'appareil. */
  resumeProject: (id: string) => Promise<void>;
  /** `interactive` : roman interactif (`interactive: true` dans cosmos.json, gardé dans `metaKeep`), voir src/interactive. */
  createProject: (options: { title: string; kind: ProjectKind; interactive?: boolean }) => Promise<void>;
  /** Un fichier Fountain existant devient un nouveau projet scénario, avec ses cartes. */
  /** Accueil : un manuscrit (.docx, .md, .txt) ou un scénario (.fountain, .fdx) devient un nouveau projet. */
  /** Importer : l'auteur choisit le fichier, ou `given` est déjà là (fichier ouvert avec MondoWrite depuis le système, #224). */
  importFile: (given?: { name: string; data: Uint8Array }) => Promise<void>;
  /** Mobile : ouvre un projet exporté en .zip (« Exporter une copie ») depuis Fichiers, en le copiant dans l'app. */
  /** Exemple du site (examples.ts) : téléchargé, vérifié, importé comme un .zip, puis ouvert. */
  openExample: (entry: ExampleEntry) => Promise<void>;
  /** Mobile : l'auteur choisit dans Fichiers le dossier cloud (OneDrive, Dropbox…) qui contient ses projets. */
  chooseCloudFolder: () => Promise<void>;
  /** Range dans `projets` les projets restés dans un doublon créé par iCloud (« projets 2 »), puis relit la liste. */
  gatherStrayProjects: () => Promise<void>;
  /** Mobile : revient à l'espace de l'app (le dossier cloud n'est pas touché). */
  leaveCloudFolder: () => Promise<void>;
  /** Case « Synchroniser les projets avec iCloud Drive » (iPhone, iPad, Mac), puis liste des projets relue. */
  setIcloud: (on: boolean) => Promise<void>;
  /** L'import n'a pas eu lieu : dossier déjà occupé par un projet, ou fichier sans scénario. */
  importNotice: "taken" | "empty" | "scrivener" | "scrivenerOld" | null;
  /** Nouveau projet rempli avec l'exemple, pour découvrir l'app. */
  tryExample: () => Promise<void>;
  /** Exemple de roman interactif « Le Puits » (réglage expérimental) : nouveau projet, ouvert sur sa visite. */
  tryStoryExample: () => Promise<void>;
  /** Visite guidée : étape affichée (0 à n-1), ou null. État d'affichage, jamais enregistré. */
  tour: number | null;
  setTour: (step: number | null) => void;
  /** Enregistre et revient à l'accueil. `force` : y revenir même si l'enregistrement a échoué. */
  closeProject: (force?: boolean) => Promise<void>;
  /** Masque un projet de la liste de l'accueil, sans toucher à ses fichiers. */
  hideProject: (id: string) => Promise<void>;
  /** Réaffiche un projet masqué. */
  showProject: (id: string) => Promise<void>;
  /** Supprime un projet pour de bon, après confirmation à l'accueil. Rend faux si la suppression a échoué. */
  deleteProject: (id: string) => Promise<boolean>;
  /** Le dossier du projet n'a pas pu être ouvert : un message, à l'accueil, invite à le choisir à nouveau. */
  openFailed: boolean;
  /** Cause d'un échec d'« openProject » et projet visé, pour un message clair et « Réessayer » à l'accueil (1.30.1). */
  openError: { kind: OpenErrorKind; id: string } | null;
  dismissOpenFailed: () => void;
  lastFiles: FileMap;

  /** Cadres de regroupement, affichés derrière les cartes. */
  frames: FrameNode[];
  /** Nouveau cadre : autour des cartes sélectionnées s'il y en a, sinon centré sur le point donné. */
  addFrame: (center: { x: number; y: number }) => string;
  updateFrame: (id: string, patch: { title: string }) => void;
  /** Verrouille ou déverrouille un cadre (« Organiser » n'y touche plus), une étape d'historique. */
  toggleFrameLock: (id: string) => void;
  /** Supprime le cadre ; les cartes qu'il contenait restent. */
  deleteFrame: (id: string) => void;
  onNodesChange: (changes: NodeChange<CardNode | FrameNode>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (c: Connection) => void;

  /** `height` : hauteur à réserver quand on la connaît d'avance (carte qui va recevoir une image). */
  addCard: (pos: { x: number; y: number }, type?: CardType, height?: number) => string;
  /** Carte créée depuis une autre vue (Bible, scénario) : posée sur la première place libre, sans prendre le focus. */
  addTitledCard: (type: CardType, title: string) => string;
  /** Roman et scénario : une carte Scène posée à `at` (sans chevauchement), reliée par un fil depuis la scène `from`,
   *  titre prêt à écrire ; une seule étape d'annulation. */
  addLinkedScene: (from: string, at: { x: number; y: number }) => string | null;
  /** Ces cartes sont rangées : elles quittent « À ranger ». */
  fileInbox: (ids: string[]) => void;

  // ----- « Du vrac aux cartes » (1.8.0, ai/vrac.ts, VracDialog) -----
  /** Texte de départ de la fenêtre (note du Carnet) et cartes à mettre dans « À ranger » (téléphone). État d'affichage. */
  vracDraft: { text: string; inbox: boolean } | null;
  /** Ouvre la fenêtre « Du vrac aux cartes », avec un texte déjà là (Carnet) ou vide (menu IA). */
  openVrac: (text?: string, inbox?: boolean) => void;
  /**
   * Crée les cartes et les fils retenus par l'auteur, en une étape d'historique : posées ensemble en grille dans un
   * espace libre près de `at` (centre de la vue), jamais sur une carte ni sur un cadre. Fils : clés « new:<rang> »
   * des cartes de `cards`, ou identifiants de cartes du projet. Rend les identifiants des cartes créées.
   */
  createVracCards: (cards: Pick<VracCard, "key" | "type" | "title" | "text">[], links: VracLink[], options?: { at?: { x: number; y: number }; inbox?: boolean }) => string[];
  /** Tire un fil entre deux cartes s'il n'y en a pas, sinon retire celui (ou ceux) qui les relie. */
  toggleLink: (a: string, b: string) => void;
  /** Tire un fil étiqueté entre deux cartes, s'il n'y en a pas déjà un. */
  linkCards: (source: string, target: string, label: string) => void;
  /** Crée une carte de ce type et la relie à `id`, en une étape (fiche de scène reliée, #137). Rend son identifiant. */
  addLinkedCard: (id: string, type: CardType, title: string) => string;
  /** Relie à une scène plusieurs personnages d'un coup (#161), en une étape : une carte existante par son
   *  identifiant, sinon une carte Personnage créée sous ce titre. */
  linkSceneCharacters: (scene: string, items: readonly { card?: string; title?: string }[]) => void;
  /**
   * « Trouver les personnages » (#172) : un personnage accepté, en une étape. Fiche existante (`cardId`) ou créée
   * (`title`) ; faits posés seulement dans un champ vide, surnoms ajoutés sans doublon, fils tirés vers les scènes
   * qui n'en ont pas encore (jamais retiré ni remplacé). Rend l'identifiant de la fiche, ou null.
   */
  acceptCast: (input: { cardId?: string; title?: string; fiche: Partial<Record<CastField, string>>; nicknames: string[]; scenes: string[] }) => string | null;
  updateCard: (id: string, patch: Partial<Omit<CardData, "id">>) => void;
  /** Élargit ou rétrécit une carte (clavier) ; la hauteur suit le contenu. */
  resizeCard: (id: string, delta: number) => void;
  /** Copie l'image dans medias/ et la pose sur la carte. Rend faux si ce n'est pas une image ou si la copie échoue. */
  setCardImage: (id: string, file: { name: string; data: Uint8Array }) => Promise<boolean>;
  /** Image déposée sur le canevas : une nouvelle carte la porte. */
  addImageCard: (pos: { x: number; y: number }, file: { name: string; data: Uint8Array }) => Promise<string | null>;
  /** Bouton de la carte : l'auteur choisit un fichier image. */
  pickCardImage: (id: string) => Promise<void>;
  /** Galerie d'une fiche : ajoute des photos (choisies ou déposées), en une étape d'historique. */
  addGalleryImages: (id: string, files?: { name: string; data: Uint8Array }[]) => Promise<number>;
  /** Retire une photo de la galerie (le fichier reste dans medias/, l'annulation la rend). */
  removeGalleryImage: (id: string, name: string) => void;
  /** Une photo de la galerie devient l'image principale (le portrait) ; l'ancienne rejoint la galerie. */
  useAsMainImage: (id: string, name: string) => void;
  deleteCard: (id: string) => void;
  /** Plusieurs cartes à la corbeille (sélection), une seule étape d'historique. */
  deleteCards: (ids: string[]) => void;
  /** Sélectionne toutes les cartes et tous les cadres (Ctrl ou Cmd + A). */
  selectAll: () => void;
  /** Plus rien de sélectionné (Échap, bouton de la barre de sélection). */
  clearSelection: () => void;
  /** Retire un fil (« Délier »), une étape d'historique. */
  removeLink: (id: string) => void;
  renameLink: (id: string, label: string) => void;
  /** Fiche d'un fil (lot 7) : un champ, vidé pour le retirer. */
  setWireFiche: (id: string, field: WireField, value: string) => void;
  /** Préparer et payer (#119) : la scène qui prépare l'autre bout du fil, ou null pour retirer le sens. */
  setLinkSetup: (id: string, setup: string | null) => void;
  /** « Prépare… » / « Payée par… » de l'onglet Scène : le fil entre les deux scènes (tiré s'il n'existe pas, gardé
   *  avec son étiquette s'il existe) dit laquelle prépare l'autre. Une étape d'historique. */
  setSceneSetup: (setup: string, payoff: string, label?: string) => void;
  /** « Entraîne » (#176) : la scène qui entraîne l'autre bout du fil, ou null pour retirer le sens. Retire une
   *  préparation du même fil (un fil prépare OU entraîne). */
  setLinkCause: (id: string, cause: string | null) => void;
  /** « Entraîne… » / « Entraînée par… » de l'onglet Scène, comme `setSceneSetup`. */
  setSceneCause: (cause: string, effect: string, label?: string) => void;
  /** Promesses ouvertes (#176) : ajouter une promesse à une scène, la retirer, ou la payer (elle devient une
   *  préparation vers la scène choisie, nommée par son texte). Une étape d'historique chacune. */
  addPromise: (sceneId: string, text: string) => void;
  removePromise: (sceneId: string, index: number) => void;
  payPromise: (sceneId: string, index: number, payoff: string) => void;
  /** Aides et nom de structure de cases nouvelles de l'auteur (#148, `plan.scriptBeats`). */
  addScriptBeats: (entries: ScriptBeats) => void;

  setView: (view: View, focusId?: string | null) => void;
  /** Ouvre le projet sélectionné dans le stockage, ou démarre le projet d'exemple si l'emplacement est vide. */
  load: () => Promise<void>;
  openFolder: () => Promise<void>;
  save: () => Promise<void>;
  /** Enregistrement demandé par l'auteur (bouton, Cmd ou Ctrl + S) : une fois fait, le bouton trace une coche (#265). */
  saveNow: () => Promise<void>;
  /** Enregistrements demandés qui ont abouti depuis l'ouverture. */
  savesDone: number;
  /**
   * Fichiers changés hors de l'app des deux côtés : la version du disque reste en place, celle de l'app
   * est écrite à côté (« … (MondoWrite).md »), jusqu'au choix de l'auteur. Jamais enregistré dans le projet.
   */
  conflicts: FileConflict[];
  /** Pourquoi le dernier enregistrement a échoué (null s'il a réussi), pour un message et des actions adaptés. */
  saveError: SaveErrorKind | null;
  /** Dossier introuvable ou refusé : l'auteur indique où est le projet maintenant (ordinateur), puis on enregistre. */
  relocateProject: () => Promise<void>;
  /** Dernier recours : tout le projet (textes et réglages) dans un .zip, là où l'auteur le choisit. */
  exportProjectCopy: () => Promise<boolean>;
  /** Tout le projet (textes, réglages, images et PDF) dans un .zip, à ouvrir sur un autre ordinateur par « Importer un projet ». */
  projectZip: (options?: { media?: boolean; review?: boolean }) => Promise<{ name: string; extension: string; mime: string; data: Uint8Array } | null>;
  /**
   * Sauvegarde hors du projet (#14, backups.ts) : tout de suite (« Sauvegarder maintenant ») ou, après un
   * enregistrement réussi, au plus toutes les 30 minutes. Rend vrai si une sauvegarde a été écrite.
   */
  backupNow: () => Promise<boolean>;
  /**
   * Ouvre une sauvegarde comme un NOUVEAU projet (#15), jamais par-dessus celui d'où elle vient ; le projet ouvert est
   * d'abord enregistré et fermé. Rend faux si rien n'a été ouvert.
   */
  openBackup: (key: string, name: string) => Promise<boolean>;
  /** Fenêtre « Sauvegardes » : clé du projet montré (null : tous les projets de l'appareil). État d'affichage. */
  backupsFor: string | null;
  openBackups: (key: string | null) => void;
  /** L'auteur choisit : sa version (elle remplace celle du disque) ou celle du disque (reprise dans l'app). */
  resolveConflict: (path: string, keep: "mine" | "disk") => Promise<void>;
  /**
   * Relit le dossier du projet (surveillance du dossier, retour dans la fenêtre) : ce qui a changé ailleurs
   * sans modification ici est repris ; ce qui a changé des deux côtés devient un conflit.
   */
  syncFromDisk: () => Promise<void>;

  // ---------- Interroger le personnage (1.8.0) ----------
  /**
   * « Garder » une réponse de l'entretien inversé : elle va dans `reponses` du personnage sous `i:<question>`
   * (ajoutée à la suite si la même question a déjà une autre réponse gardée). Une étape d'annulation.
   */
  keepInterviewAnswer: (id: string, question: string, answer: string) => void;

  // ---------- Structure et Bible (lot IA 2, 1.9.0 ; ai/structure.ts) ----------
  /** « Ranger les fils » : tire les fils acceptés (jamais entre deux cartes déjà reliées), en une étape. Rend le nombre tiré. */
  addWires: (links: { from: string; to: string; label: string }[]) => number;
  /**
   * Dépouillement : ajoute les entrées cochées aux champs des cartes Scène (une par ligne, sans doublon), en une
   * étape. Rend le nombre d'entrées ajoutées.
   */
  addBreakdown: (items: { scene: string; field: BreakdownField; entry: string }[]) => number;
  /** Invitation à la rétro-bible après l'import d'un manuscrit. État d'affichage, jamais enregistré. */
  retroInvite: boolean;
  /** Projet Scrivener lu, en attente du choix de ses dossiers (fenêtre d'import). État d'affichage. */
  scrivenerChoice: { source: ScrivenerSource; folders: { uuid: string; title: string; count: number }[] } | null;
  /** Importe le projet Scrivener lu, sans les dossiers décochés. */
  confirmScrivenerImport: (exclude: string[]) => Promise<void>;
  cancelScrivenerImport: () => void;
  /** Ordinateur : choisit un projet .scriv sur le disque (sans le compresser) et l'importe. */
  /** Ce que l'import Scrivener a repris et laissé, affiché après l'import. État d'affichage, jamais enregistré. */
  scrivenerReport: ScrivenerReport | null;
  dismissScrivenerReport: () => void;
  /** Ce que l'import d'une histoire Twee ou Ink a converti et gardé (#96), affiché après l'import. État d'affichage. */
  storyReport: StoryReport | null;
  /** Import d'un scénario (#169) : synopsis en trop changés en notes (état d'affichage, jamais enregistré). */
  notesReport: number;
  dismissNotesReport: () => void;
  dismissStoryReport: () => void;
  setRetroInvite: (on: boolean) => void;
}

/** Ce qu'une annulation restaure. Les réglages du projet (titre, type, format) n'en font pas partie. */
export interface Snapshot {
  nodes: CardNode[];
  frames: FrameNode[];
  edges: Edge[];
  screenplay: Screenplay | null;
  plan: Plan;
  trash: TrashedCard[];
  /** Texte du manuscrit au moment de l'étape. Rendu seulement pour les cartes dont l'annulation change le statut
   * de Scène (`manuscriptAfterUndo`) : le reste du manuscrit a son propre historique, celui de l'éditeur. */
  manuscript: Record<string, string>;
}

const isScene = (nodes: CardNode[]) => new Set(nodes.filter((n) => n.data.type === "scene").map((n) => n.id));

/** Manuscrit après une annulation : une carte qui redevient Scène (ou cesse de l'être) retrouve le texte qu'elle
 * avait à cette étape. Sans cela, changer le type d'une Scène de roman puis annuler perdait son texte. */
export function manuscriptAfterUndo(
  current: Record<string, string>,
  here: CardNode[],
  target: Pick<Snapshot, "nodes" | "manuscript">,
): Record<string, string> {
  const before = isScene(here);
  const after = isScene(target.nodes);
  let next = current;
  for (const id of new Set([...before, ...after])) {
    if (before.has(id) === after.has(id)) continue;
    const text = target.manuscript[id];
    if (text === current[id]) continue;
    if (next === current) next = { ...current };
    if (text === undefined) delete next[id];
    else next[id] = text;
  }
  return next;
}

/** Hauteur réservée pour l'image d'une carte créée par dépôt (voir .card-image dans styles.css). */
const IMAGE_ROOM = 220;

/** Carte encore vide (ni titre, ni texte, ni image), Idée ou Lien/Image tout juste créé : elle peut devenir ce qu'on y colle. */
/** Espace laissé entre les cadres verrouillés et le reste du canevas rangé sous eux. */
const LOCKED_GAP = 120;
/** Entre l'arbre des scènes d'un roman interactif et les cadres des autres cartes, sous lui. */
const TREE_GAP = 160;
const insideBox = (x: number, y: number, b: { x: number; y: number; width: number; height: number }) =>
  x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;

/**
 * Cartes tenues par un cadre verrouillé (leur centre est dedans) : elles ne bougent plus, ni à la main
 * ni par « Organiser ». On peut toujours les modifier, les relier ou les supprimer.
 */
/** Endroit du scénario sans carte : « @12 » vise l'élément au rang 12 (en-tête, note, page) ; un identifiant de carte n'a jamais de @. */
export const SCENE_AT = "@";

/**
 * Texte ouvert dans la vue Scénario et le séquencier : l'épisode ouvert d'une série, sinon tout le scénario. Toujours
 * le même objet tant qu'il ne change pas (sélecteur de `useCosmos`). Les rangs d'éléments qu'il donne sont locaux :
 * `scriptOffset` les ramène à ceux du scénario entier, que comprennent les actions du store.
 */
export const currentScript = (s: { screenplay: Screenplay | null; currentEpisode: string | null }): Screenplay | null =>
  s.screenplay ? episodeScript(s.screenplay, s.currentEpisode) : null;
export const scriptOffset = (s: { screenplay: Screenplay | null; currentEpisode: string | null }): number => episodeOffset(s.screenplay, s.currentEpisode);

export function heldCardIds(nodes: CardNode[], frames: FrameNode[]): Set<string> {
  const locked = frames.filter((f) => f.data.locked).map(frameBox);
  if (locked.length === 0) return new Set();
  const sizes = boxes(nodes);
  return new Set(nodes.filter((_, i) => locked.some((f) => insideBox(sizes[i].x + sizes[i].width / 2, sizes[i].y + sizes[i].height / 2, f))).map((n) => n.id));
}

const isBlankCard = (card: CardData) =>
  !card.title.trim() && !card.image && !(card.html ?? "").replace(/<[^>]*>/g, "").trim() && ["idee", "lien", "image"].includes(card.type);

const HISTORY_LIMIT = 100;
/** Attente avant de relire un projet dont la première lecture a échoué (fichiers iCloud qui arrivent). */
const OPEN_RETRY_MS = 1500;
/** Deux gestes de même nature rapprochés (lettres d'un titre, déplacement) ne font qu'une étape. */
const HISTORY_MERGE_MS = 800;

/** Roman interactif : les choix suivent le nom de leur scène (voir l'abonnement en fin de fichier), sauf pendant une annulation. */
let followSceneNames = true;
/** Enchaînements à relire (#120) : une relecture de l'ordre est déjà prévue après l'action en cours. */
let junctionsQueued = false;

export const useCosmos = create<CosmosState>((set, get) => {
  const touch = () => set({ status: "modifie" });
  /**
   * Les cartes Scène prennent le titre de leur en-tête (`titlesFromHeadings`) ; leurs mentions suivent dans les
   * autres cartes et dans le texte du manuscrit (hors historique, comme tout le manuscrit).
   */
  const headedNodes = (nodes: CardNode[], screenplay: Screenplay): CardNode[] => {
    const renamed = headingRenames(nodes, screenplay);
    if (renamed.size === 0) return nodes;
    const manuscript = mapTexts(get().manuscript, (html) => relabelMentions(html, renamed));
    if (manuscript !== get().manuscript) set({ manuscript });
    return titlesFromHeadings(nodes, screenplay);
  };

  /** Copie une image dans medias/ sous un nom neuf (deux images du même nom ne s'écrasent pas, et annuler reste
   * possible). Rend ce nom, ou null si ce n'est pas une image ou si la copie échoue. */
  const storeImage = async (file: { name: string; data: Uint8Array }): Promise<string | null> => {
    const ext = imageExtension(file.name);
    if (!ext) return null;
    const name = `${newId()}.${ext}`;
    try {
      await storage.writeMedia(name, file.data);
      return name;
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  /**
   * Copie un PDF dans medias/ avec l'aperçu de sa première page, et lit ce qu'il dit de lui-même (titre,
   * auteur, année, pages). Un PDF que pdf.js ne sait pas lire (chiffré, abîmé) est gardé quand même, sans
   * aperçu. Rend null si ce n'est pas un PDF ou si la copie échoue.
   */
  const storeDocument = async (file: { name: string; data: Uint8Array }) => {
    if (!documentExtension(file.name)) return null;
    const base = newId();
    const fichier = `${base}.pdf`;
    try {
      await storage.writeMedia(fichier, file.data);
    } catch (err) {
      console.error(err);
      return null;
    }
    let info: { pages: number; title: string; author: string; year: string; thumbnail: Uint8Array | null } = { pages: 0, title: "", author: "", year: "", thumbnail: null };
    try {
      info = await (await import("./pdfDocument")).readPdf(file.data);
    } catch (err) {
      console.error(err);
    }
    let image: string | undefined;
    if (info.thumbnail) {
      try {
        await storage.writeMedia(`${base}.jpg`, info.thumbnail);
        image = `${base}.jpg`;
      } catch (err) {
        console.error(err);
      }
    }
    return { fichier, image, title: documentTitle(info.title, file.name), fiche: documentFiche(info) };
  };

  /**
   * Cartes `ids` à la corbeille, à partir de l'état donné : leurs fils et leur scène du scénario partent
   * avec elles, leurs mentions dans les autres cartes redeviennent du texte. Pas d'étape d'historique ici.
   */
  const toTrash = (ids: string[], from: { nodes: CardNode[]; edges: Edge[]; screenplay: Screenplay | null }) => {
    const gone = new Set(ids);
    let { screenplay } = from;
    const entries: TrashedCard[] = [];
    const date = dayKey(new Date());
    for (const id of ids) {
      const node = from.nodes.find((n) => n.id === id);
      if (!node) continue;
      const out = trashCard(node.data, { x: node.position.x, y: node.position.y, width: typeof node.style?.width === "number" ? node.style.width : undefined }, from.edges, screenplay, date);
      entries.push(out.entry);
      screenplay = out.screenplay;
    }
    let nodes = from.nodes.filter((n) => !gone.has(n.id));
    for (const id of ids) nodes = nodes.map((n) => withHtml(n, removeMentions(n.data.html, id)));
    // Même chose dans le texte des scènes du roman (manuscrit/<id>.md).
    let manuscript = get().manuscript;
    for (const id of ids) manuscript = mapTexts(manuscript, (html) => removeMentions(html, id));
    const first = entries[0];
    const { spotlightId } = get();
    return {
      nodes,
      manuscript,
      // La carte mise en avant part à la corbeille : plus rien ne reste estompé.
      spotlightId: spotlightId && gone.has(spotlightId) ? null : spotlightId,
      edges: from.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
      screenplay,
      trash: [...entries, ...get().trash.filter((c) => !gone.has(c.id))],
      trashNotice: first ? { count: entries.length, title: first.title.trim(), at: Date.now() } : get().trashNotice,
    };
  };

  // Historique (1.7.5) : une action, une étape. Chaque action du store est une transaction (voir `inTransaction`,
  // posée sur toutes les actions à la fin de ce fichier) : `record()` n'empile plus rien, il dit seulement que
  // l'action entre dans l'historique et prend l'instantané au premier appel. L'étape n'est empilée qu'à la fin de
  // la transaction la plus externe, et seulement si un champ de `Snapshot` a changé (comparaison par référence).
  // Une action asynchrone fait ses await d'abord, puis écrit dans le store par une action (sa propre transaction).
  let lastTag = "";
  let lastAt = 0;
  /** Fils tels qu'ils étaient avant le dernier retrait de fils, le temps d'une tâche (voir onEdgesChange). */
  let edgesCut: Edge[] | null = null;
  /** Vrai le temps d'une action qui prolonge l'étape d'historique déjà prise (scène lâchée dans une case). */
  let quiet = false;
  /** Profondeur des transactions en cours (actions imbriquées). */
  let depth = 0;
  /** Étape en attente de la transaction en cours : état d'avant, et `merge` si elle prolonge la précédente. */
  let pending: { before: Snapshot; past: Snapshot[]; merge: boolean } | null = null;
  const snapshotOf = (s: CosmosState): Snapshot => {
    const { nodes, frames, edges, screenplay, plan, trash, manuscript } = s;
    return { nodes, frames, edges, screenplay, plan, trash, manuscript };
  };
  const commit = () => {
    const step = pending;
    pending = null;
    if (!step || step.merge) return;
    const now = get();
    // L'historique a été remplacé pendant l'action (projet ouvert, annulation) : l'étape n'a plus de sens.
    if (now.past !== step.past) return;
    const b = step.before;
    const changed =
      b.nodes !== now.nodes || b.frames !== now.frames || b.edges !== now.edges || b.screenplay !== now.screenplay ||
      b.plan !== now.plan || b.trash !== now.trash || b.manuscript !== now.manuscript;
    if (changed) set({ past: [...now.past.slice(-(HISTORY_LIMIT - 1)), b], future: [] });
  };
  /** Exécute `fn` dans une transaction : au plus une étape d'historique, empilée par la plus externe. */
  const inTransaction = <T,>(fn: () => T): T => {
    const before = depth === 0 ? structureSnap() : null;
    depth++;
    try {
      return fn();
    } finally {
      depth--;
      if (depth === 0) {
        if (before) guardStructure(before);
        commit();
      }
    }
  };
  /**
   * L'action en cours entre dans l'historique : l'état d'avant est pris au premier appel de la transaction, les
   * suivants ne font rien. Deux gestes de même étiquette à moins de `HISTORY_MERGE_MS` ne font qu'une étape.
   */
  const record = (tag = "") => {
    if (quiet || pending) return;
    if (depth === 0) {
      // Hors de toute action (ne devrait pas arriver) : une transaction le temps de la tâche.
      depth++;
      queueMicrotask(() => {
        depth--;
        if (depth === 0) commit();
      });
    }
    const now = Date.now();
    const merge = tag !== "" && tag === lastTag && now - lastAt < HISTORY_MERGE_MS;
    lastTag = tag;
    lastAt = now;
    pending = { before: snapshotOf(get()), past: get().past, merge };
  };
  /** Transaction explicite : `fn` entre dans l'historique sous l'étiquette `tag`, en une seule étape. */
  const transaction = <T,>(tag: string, fn: () => T): T =>
    inTransaction(() => {
      record(tag);
      return fn();
    });
  const forgetHistory = () => {
    lastTag = "";
    // L'étape en attente est oubliée avec le reste ; un record() plus loin dans l'action en reprend une neuve.
    pending = null;
    if (get().past.length > 0 || get().future.length > 0) set({ past: [], future: [] });
  };
  /** Ordre du récit : celui du Plan (roman), celui du fichier Fountain (scénario), puis les scènes pas encore écrites. */
  const storyOrder = (nodes: CardNode[]): string[] => {
    const { plan, kind, screenplay } = get();
    const ids = planScenes(nodes);
    if (kind !== "scenario" || !screenplay) return planOrder(plan, ids);
    const known = new Set(ids);
    const linked = [...new Set(listScenes(screenplay.elements).map((s) => s.cardId ?? ""))].filter((id) => known.has(id));
    const written = new Set(linked);
    return [...linked, ...ids.filter((id) => !written.has(id))];
  };
  /**
   * Range tout le canevas (« Organiser »). `before` est appelé juste avant le changement (étape
   * d'historique) ; rien n'est appelé s'il n'y a rien à ranger.
   */
  const arrangeCanvas = (before: () => void) => {
    const { nodes, edges, plan, kind } = get();
    // Les cadres verrouillés restent tels quels, avec les cartes dont le centre est dedans. Tout le reste
    // se range, Liens, Images et Documents compris, sous ces cadres pour ne jamais les chevaucher.
    const locked = get().frames.filter((f) => f.data.locked).map(frameBox);
    const held = heldCardIds(nodes, get().frames);
    const arranged = nodes.filter((n) => !held.has(n.id));
    const t = getT();
    const types = kind === "scenario" ? { ...t.types, ...t.scenario.types } : t.types;
    const sizes = boxes(arranged);
    // Un scénario a son plan dans le fichier Fountain : ses sections de gabarit font les cases.
    // Actes et séquences (#140) : lus comme des chapitres le temps du rangement, un cadre chacun.
    const partsAsChapters = kind === "scenario" ? partChapters(get().screenplay?.elements ?? [], t.screenplay.preserved) : [];
    const story = kind === "scenario" ? { ...screenplayPlan(get().screenplay?.elements ?? []), ...(partsAsChapters.length > 0 ? { chapters: partsAsChapters } : {}) } : plan;
    // Série : cadres saison › épisode, d'après les sections du Fountain (screenplay/series.ts).
    const sp = get().screenplay;
    const series =
      kind === "scenario" && sp && allEpisodes(sp.elements).length > 0
        ? (() => {
            const { byEpisode, outside } = episodeScenes(sp.elements);
            return {
              seasons: readSeries(sp.elements).map((season) => ({
                id: season.id,
                title: season.title,
                episodes: season.episodes.map((ep) => {
                  // Cases du gabarit de l'épisode (lot 3) : lues dans son texte seul.
                  const own = screenplayPlan(episodeScript(sp, ep.id).elements);
                  const keys = own.template === "libre" ? [] : templateBeats(own.template, own.custom);
                  const beats = keys.map((key) => ({ key, label: beatText(key, t.plan.beats as Record<string, { label: string; hint: string }>, own.custom).label, scenes: own.beats[key] ?? [], level: own.template === "perso" ? beatLevel(own.custom, key) : 1 }));
                  return { id: ep.id, title: ep.title, number: ep.number, scenes: byEpisode.get(ep.id) ?? [], ...(beats.length > 0 ? { beats } : {}) };
                }),
              })),
              outside,
            };
          })()
        : undefined;
    // Série encore sans carte : ses cadres saison › épisode se posent quand même, en haut à gauche.
    if (arranged.length === 0 && !series) return;
    const origin =
      locked.length > 0
        ? { x: Math.min(...locked.map((f) => f.x), ...sizes.map((b) => b.x)), y: Math.max(...locked.map((f) => f.y + f.height)) + LOCKED_GAP }
        : sizes.length > 0
          ? { x: Math.min(...sizes.map((b) => b.x)), y: Math.min(...sizes.map((b) => b.y)) }
          : { x: 0, y: 0 };
    // Roman interactif : les scènes ne se lisent pas dans l'ordre du livre. Elles se rangent en arbre selon les
    // choix (le départ en haut), sans cadre ni fil « puis » ; les autres cartes, dans leurs cadres, en dessous.
    const tree = (() => {
      if (kind === "scenario" || !showsInteractive(get().metaKeep, useSettings.getState().experimental)) return null;
      const free = new Set(arranged.map((n) => n.id));
      const scenes = interactiveScenes(nodes, plan).filter((sc) => free.has(sc.id));
      const sizeOf = new Map(arranged.map((n, i) => [n.id, sizes[i]]));
      return choiceTree(
        scenes.map((sc) => sc.id),
        choiceGraph(get().manuscript, interactiveScenes(nodes, plan)),
        (id) => sizeOf.get(id) ?? { width: 280, height: 160 },
        origin,
      );
    })();
    const rest = tree ? arranged.filter((n) => !tree.positions.has(n.id)) : arranged;
    const restSizes = tree ? sizes.filter((_, i) => !tree.positions.has(arranged[i].id)) : sizes;
    const result = organize({
      series,
      cards: rest.map((n, i) => ({ id: n.id, type: n.data.type, width: restSizes[i].width, height: restSizes[i].height })),
      // Sans scène à ranger, pas de case ni de chapitre vides (un gabarit posé avant reste dans le plan).
      plan: tree ? { ...story, template: "libre", chapters: [] } : story,
      sceneIds: tree ? [] : kind === "scenario" ? storyOrder(arranged) : planScenes(arranged),
      labels: {
        groups: Object.fromEntries(Object.entries(types).map(([k, v]) => [k, v.section])) as Record<CardType, string>,
        beat: (key) => beatText(key, t.plan.beats as Record<string, { label: string; hint: string }>, story.custom).label,
        chapter: (n, title) => (kind === "scenario" && title ? title : title ? fmt(t.chapters.numberedTitle, { n, title }) : fmt(t.chapters.numbered, { n })),
        continued: (label) => fmt(t.organize.continued, { label }),
        unplaced: t.plan.unplaced,
        story: types.scene.section,
        pages: t.organize.pages,
        episode: (n, title) => (title ? fmt(t.season.episodeTitled, { n, title }) : fmt(t.season.episodeNumber, { n })),
        seasonUntitled: t.season.seasonUntitled,
        outside: t.season.outside,
      },
      origin: tree && tree.positions.size > 0 ? { x: origin.x, y: origin.y + tree.height + TREE_GAP } : origin,
      newId,
    });
    if (tree) for (const [id, at] of tree.positions) result.positions.set(id, at);
    before();
    let nextEdges = edges;
    const linked = (a: string, b: string) => nextEdges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
    // Série : le fil « puis » suit les scènes d'un même épisode, il ne court pas d'un épisode (ou d'une saison) à l'autre.
    const episodeOf = series && sp ? (id: string) => episodeOfCard(sp, id) : null;
    for (const [source, target] of result.sequence) {
      if (linked(source, target)) continue;
      if (episodeOf && episodeOf(source) !== episodeOf(target)) continue;
      nextEdges = addEdge({ id: newId(), source, target, sourceHandle: null, targetHandle: null, label: t.chapters.next, type: "floating" }, nextEdges);
    }
    const positions = result.positions;
    set({
      nodes: nodes.map((n) => {
        const at = positions.get(n.id);
        return at ? { ...n, position: at, selected: false } : n;
      }),
      // Les cadres d'avant se vidaient : ils sont remplacés par ceux du rangement, sauf les cadres verrouillés.
      frames: [...get().frames.filter((f) => f.data.locked).map((f) => ({ ...f, selected: false })), ...result.frames.map(toFrameNode)],
      edges: nextEdges,
    });
    touch();
  };
  /**
   * Le récit vient de changer d'ordre (Plan, Manuscrit, séquencier, liste des scènes) : le canevas suit, sans
   * passer par « Organiser » et dans la même étape d'historique que le déplacement. Un canevas déjà rangé
   * (des cadres du récit : cases, chapitres, « Scènes ») est rangé de nouveau ; sinon les scènes échangent
   * leurs places, et le reste du canevas ne bouge pas. Les cartes tenues par un cadre verrouillé restent.
   */
  const followStory = () => {
    const { nodes, frames } = get();
    // Roman interactif : l'ordre du livre n'est pas celui de la lecture ; le canevas (en arbre) ne le suit pas.
    if (get().kind !== "scenario" && showsInteractive(get().metaKeep, useSettings.getState().experimental)) return;
    // Série : saisons et épisodes posés dans le séquencier ont leurs cadres sur le canevas, même avant la
    // première scène, dès que le canevas est déjà rangé en série ou n'a encore aucun cadre de l'auteur.
    const sp = get().screenplay;
    if (get().kind === "scenario" && sp && allEpisodes(sp.elements).length > 0) {
      const free = frames.filter((f) => !f.data.locked);
      if (free.length === 0 || free.some((f) => f.data.season || f.data.episode)) return arrangeCanvas(() => {});
    }
    const held = heldCardIds(nodes, frames);
    const t = getT();
    const sizes = boxes(nodes);
    const sceneIds = new Set(planScenes(nodes));
    const storyFrames = frames.filter((f) => {
      if (f.data.locked) return false;
      const box = frameBox(f);
      return nodes.some((n, i) => sceneIds.has(n.id) && insideBox(sizes[i].x + sizes[i].width / 2, sizes[i].y + sizes[i].height / 2, box));
    });
    const pattern = (s: string) => new RegExp(`^${s.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{n\}/g, "\\d+").replace(/\{title\}/g, ".+")}$`);
    const chapterTitle = [pattern(t.chapters.numbered), pattern(t.chapters.numberedTitle), pattern(fmt(t.organize.continued, { label: t.chapters.numbered }))];
    const own = get().kind === "scenario" ? customOf(get().screenplay?.elements ?? [], get().plan.scriptBeats) : get().plan.custom;
    const known = new Set([
      ...Object.values(t.plan.beats).map((b) => b.label),
      ...(own?.beats ?? []).map((b) => b.label),
      t.plan.unplaced,
      t.types.scene.section,
      t.scenario.types.scene?.section ?? t.types.scene.section,
    ]);
    known.add(t.season.outside);
    // Cadres des actes et séquences (#140) : leur titre, et sa suite.
    if (get().kind === "scenario")
      for (const c of partChapters(get().screenplay?.elements ?? [], t.screenplay.preserved)) {
        known.add(c.title).add(fmt(t.organize.continued, { label: c.title }));
        if (c.act) known.add(c.act.title);
      }
    const organized =
      storyFrames.length > 0 &&
      storyFrames.every((f) => f.data.season || f.data.episode || known.has(f.data.title) || chapterTitle.some((re) => re.test(f.data.title)));
    if (organized) return arrangeCanvas(() => {});
    const free = nodes.filter((n) => sceneIds.has(n.id) && !held.has(n.id));
    const moved = reorderSlots(
      free.map((n) => ({ id: n.id, x: n.position.x, y: n.position.y })),
      storyOrder(nodes),
    );
    if (moved.size === 0) return;
    set({ nodes: nodes.map((n) => (moved.has(n.id) ? { ...n, position: moved.get(n.id)! } : n)) });
  };
  /** Case d'avant → case nouvelle, pour les cases d'un gabarit de l'auteur nées d'un gabarit en place. */
  const fromMap = (rows: { from?: string; label: string }[], beats: CustomTemplate["beats"]): Map<string, string> => {
    const named = rows.filter((r) => r.label.trim());
    return new Map(named.flatMap((r, i) => (r.from && beats[i] ? [[r.from, beats[i].key] as [string, string]] : [])));
  };
  /**
   * Scènes lâchées à la main sur le canevas : celle qui tombe dans le cadre d'une case (posé par « Organiser »)
   * y est rangée, à la place que donne sa position parmi les scènes de la case (lecture de gauche à droite,
   * puis de haut en bas). Rien ne change si elle y était déjà à cette place.
   */
  const dropIntoBeats = (ids: Set<string>) => {
    const { nodes, frames, kind, screenplay, plan } = get();
    const beatFrames = frames.filter((f) => (f.data.beat || (kind === "scenario" && f.data.episode)) && !f.data.locked);
    if (beatFrames.length === 0) return;
    const inEpisodes = screenplay ? episodeScenes(screenplay.elements).byEpisode : new Map<string, string[]>();
    const held = heldCardIds(nodes, frames);
    const story = new Set(planScenes(nodes));
    const current = kind === "scenario" ? screenplayPlan(screenplay?.elements ?? []) : plan;
    const sizes = boxes(nodes);
    const center = new Map(nodes.map((n, i) => [n.id, { x: sizes[i].x + sizes[i].width / 2, y: sizes[i].y + sizes[i].height / 2, h: sizes[i].height, top: sizes[i].y + Math.min(40, sizes[i].height / 2) }]));
    for (const id of ids) {
      const c = center.get(id);
      if (!c || !story.has(id) || held.has(id)) continue;
      // On tient une carte par son en-tête : c'est lui qui dit dans quelle case elle tombe (une case vide
      // est moins haute qu'une scène).
      // Le cadre le plus profond l'emporte : une case dans un épisode, plutôt que l'épisode.
      const frame = beatFrames.filter((f) => insideBox(c.x, c.top, frameBox(f))).pop();
      const episode = frame?.data.episode;
      const beat = frame?.data.beat;
      if (!beat && !episode) continue;
      const before = (o: { x: number; y: number }) => (Math.abs(o.y - c.y) > c.h / 2 ? o.y < c.y : o.x < c.x);
      // Case d'un épisode : ses scènes sont celles de la case dans le texte de cet épisode.
      const members = episode && beat ? (screenplay ? (screenplayPlan(episodeScript(screenplay, episode).elements).beats[beat] ?? []) : []) : episode ? (inEpisodes.get(episode) ?? []) : (current.beats[beat!] ?? []);
      const others = members.filter((s) => s !== id && story.has(s));
      const index = others.filter((s) => {
        const o = center.get(s);
        return o ? before(o) : false;
      }).length;
      if (episode && !inEpisodes.has(episode)) continue;
      if (members.filter((s) => story.has(s)).indexOf(id) === index) continue;
      // Le glisser a déjà pris son étape d'historique (« move ») : le rangement en fait partie, un seul Annuler
      // défait les deux. Le scénario passe par setScreenplay(…, true), qui garde ainsi aussi l'historique.
      quiet = true;
      try {
        if (episode && beat) {
          // D'abord dans l'épisode (s'il en change), puis dans la case, à sa place.
          if (screenplay && episodeOfCard(screenplay, id) !== episode) get().placeInEpisode(id, episode);
          get().placeInBeat(id, beat, index);
        } else if (episode) get().placeInEpisode(id, episode, index);
        else get().placeInBeat(id, beat!, index);
      } finally {
        quiet = false;
      }
    }
  };
  /** Cartes et cadres du canevas : une nouvelle carte ne se pose sur aucun d'eux. */
  const occupied = (nodes: CardNode[] = get().nodes, frames: FrameNode[] = get().frames): Occupied => ({ cards: boxes(nodes), frames: frames.map(frameBox) });
  const restore = (from: "past" | "future") => {
    const { past, future, nodes, frames, edges, screenplay, plan, trash, manuscript } = get();
    const stack = from === "past" ? past : future;
    const target = stack[stack.length - 1];
    if (!target) return;
    lastTag = "";
    const here: Snapshot = { nodes, frames, edges, screenplay, plan, trash, manuscript };
    const titles = new Map(target.nodes.map((n) => [n.id, n.data.title]));
    // Les blocs de choix reviennent tels qu'à l'étape, déjà justes pour ses titres : on ne les renomme pas.
    followSceneNames = false;
    set({
      past: from === "past" ? past.slice(0, -1) : [...past, here],
      future: from === "past" ? [...future, here] : future.slice(0, -1),
      nodes: target.nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
      frames: target.frames.map((f) => (f.selected ? { ...f, selected: false } : f)),
      edges: target.edges,
      screenplay: target.screenplay,
      plan: target.plan,
      trash: target.trash,
      // Le manuscrit n'est pas remis par l'annulation : ses mentions reprennent le titre des cartes de l'étape.
      manuscript: ((m) => (isInteractiveMeta(get().metaKeep) ? choicesAfterUndo(m, target.manuscript) : m))(
        mapTexts(manuscriptAfterUndo(manuscript, nodes, target), (html) => relabelMentions(html, titles)),
      ),
      trashNotice: null,
      pendingFocusId: null,
    });
    followSceneNames = true;
    touch();
  };
  /** Adopte un projet lu sur disque. Rend faux si ces fichiers ne forment pas un projet. */
  /** Place des cartes dont le fichier n'est pas encore arrivé d'iCloud (voir `awaitingLayout`). */
  const awaitingFrom = (layout: readonly CardLayout[], present: ReadonlySet<string>): CardLayout[] => {
    const waiting = new Set(
      (storage.pending?.() ?? []).flatMap((path) => {
        const m = /^cartes\/(.+)\.md$/.exec(path);
        return m ? [m[1]] : [];
      }),
    );
    return layout.filter((l) => waiting.has(l.id) && !present.has(l.id));
  };
  /** Cet appareil et la personne qui s'en sert, pour le fichier auteurs/ du projet (#128). */
  const me = (): Me => {
    const { profile } = useSettings.getState();
    return { device: deviceId(), name: collabName(profile), color: profile.color };
  };
  /** Texte de chaque scène du récit, comme une version le garde (#135). */
  const sceneTexts = (): Record<string, string> => {
    const out: Record<string, string> = {};
    const { kind, screenplay, nodes } = get();
    // Scénario : chaque en-tête relié à une carte (même si la carte n'est pas encore là) ; roman : les cartes Scène.
    const ids = kind === "scenario" ? (screenplay?.elements ?? []).flatMap((e) => (e.type === "sceneHeading" && e.cardId ? [e.cardId] : [])) : nodes.filter((n) => n.data.type === "scene" && !n.data.page).map((n) => n.id);
    for (const id of ids) out[id] = get().sceneVersionText(id)?.text ?? "";
    return out;
  };
  /** Dernière visite (#135) : relue à l'ouverture d'un projet partagé, tenue à jour après chaque enregistrement. */
  const refreshSeen = async (load: boolean) => {
    if (!get().shared) return;
    const id = storage.current?.();
    if (!id) return;
    const key = backupKey(id);
    const before = load ? await loadSeen(key) : get().seen;
    if (storage.current?.() !== id || !get().shared) return;
    const current = sceneTexts();
    const pending = coauthorChanges(before, current, lastEdits(get().sceneEdits), deviceId());
    const seen = withSeen(before, current, pending.map((c) => c.id));
    // Réorganisations des coauteurs depuis la dernière visite : seulement listées (#135).
    const lastVisit = load ? takeVisit(key) : get().lastVisit;
    const moved = structureChanges(get().structure, deviceId(), lastVisit).length > 0;
    set({ seen, lastVisit, ...(load ? { changesNotice: pending.length > 0 || moved } : {}) });
    if (seen !== before) await saveSeen(key, seen);
  };
  /** Mode Relecteur imposé par l'auteur : rôle de cet appareil, ou copie envoyée pour relecture (#130). */
  const imposedReview = () => get().reviewCopy || isImposedReviewer(get().roles, deviceId());
  /** Remplace le passage d'un commentaire (la marque reste sur le nouveau texte). Faux si le passage a disparu. */
  const putCommented = (cardId: string, id: string, text: string): boolean => {
    const html = get().manuscript[cardId] ?? "";
    if (html.includes(`data-comment="${id}"`)) {
      const next = replaceCommented(html, id, text, true);
      if (next === null) return false;
      get().setManuscriptText(cardId, next);
      return true;
    }
    const sp = get().screenplay;
    if (!sp?.elements.some((el) => el.comments?.includes(id))) return false;
    get().setScreenplay({ ...sp, elements: sp.elements.map((el) => (el.comments?.includes(id) ? { ...el, text } : el)) }, true);
    return true;
  };
  // Un ancien projet reprend ses textes (questions de l'assistant, titres par défaut) dans toutes les langues :
  // leurs fichiers, chargés à la demande (#192), ne sont lus que s'il en a (`needsAllLangs`), avant de le relire.
  // Une langue illisible n'empêche jamais l'ouverture.
  const langsFor = async (files: FileMap): Promise<void> => {
    if (needsAllLangs(files)) await loadAllLangs().catch((err) => console.error(err));
  };
  const openRead = async (files: FileMap): Promise<boolean> => {
    await langsFor(files);
    return openFiles(files);
  };
  const openFiles = (all: FileMap): boolean => {
    if (depth > 0) external = true;
    // Copies de conflit d'un service de synchronisation (#132) : à part, jamais lues comme le projet.
    const { files, copies, texts } = splitServiceCopies(all);
    set({ serviceCopies: copies, serviceCopyTexts: texts });
    const project = deserialize(files);
    if (!project) return false;
    const { state, dirty } = openProject(project);
    set({
      ...state,
      // Nom ou couleur changés dans le profil depuis la dernière fois : le fichier de cet appareil suit (#128).
      // Projet partagé : cet appareil s'inscrit, pour que les autres voient avec qui il est partagé.
      authors: state.shared ? withAuthorPresent(state.authors, me()) : withAuthorName(state.authors, me()),
      reviewer: isReviewerOf(storage.current?.()) || state.reviewCopy || isImposedReviewer(state.roles, deviceId()),
      awaitingLayout: awaitingFrom(project.meta.layout, new Set(state.nodes.map((n) => n.id))),
      lastFiles: files,
      conflicts: [],
      saveError: null,
      sessionStart: null,
      spotlightId: null,
      charFilter: null,
      threadFilter: null,
      wiresShown: [],
      setupFocus: null,
      filter: NO_FILTER,
      expandedId: null,
      versionsFor: null,
      commentFocus: null,
      cardMenu: null,
      retroInvite: false,
      scrivenerReport: null,
      storyReport: null,
      notesReport: 0,
      screen: "project",
      view: "toile",
      focusId: null,
      openFailed: false,
      openError: null,
      homeNotice: false,
      status: dirty ? "modifie" : "enregistre",
    });
    storage.remember({ title: state.title, kind: state.kind });
    return true;
  };
  // Dernier collage : le même collé deux fois de suite (deux événements pour un seul geste) ne fait qu'une carte.
  let lastPaste = { text: "", at: 0 };
  /** Fichiers du projet tel qu'il est à l'écran, comme ils seraient écrits (scénario inchangé : ses octets lus). */
  const currentFiles = (): FileMap => {
    const { screenplay, savedScreenplay, lastFiles: prev } = get();
    const files = serialize(toProject(get()));
    // Scénario inchangé depuis le disque : on garde le fichier tel quel, à l'octet près
    // (il peut venir d'un autre logiciel, que la sérialisation normaliserait).
    if (screenplay && screenplay === savedScreenplay && SCREENPLAY_FILE in prev) files[SCREENPLAY_FILE] = prev[SCREENPLAY_FILE];
    return files;
  };
  /**
   * Reprend dans le projet ouvert des fichiers changés hors de l'app (null : supprimé), sans toucher au reste :
   * le projet est relu à partir de ce qui est à l'écran, ces fichiers remplacés. L'historique d'annulation
   * repart de zéro (il ramènerait l'ancienne version).
   */
  // ---------- Verrou « structure » d'un projet partagé (#131) ----------
  /** Ce qui vient d'ailleurs (relecture du dossier, ouverture) n'est pas une réorganisation faite ici. */
  let external = false;
  const structureSnap = () => {
    const s = get();
    return { plan: s.plan, frames: s.frames, nodes: s.nodes };
  };
  /**
   * Fin d'une action : si elle a réorganisé (cartes déplacées, plan, cadres) un projet partagé, cet appareil prend
   * la main ; si un coauteur l'a déjà, la réorganisation est défaite et la vue le dit.
   */
  const guardStructure = (before: ReturnType<typeof structureSnap>) => {
    if (external) {
      external = false;
      return;
    }
    const s = get();
    if (!s.shared) return;
    if (s.plan === before.plan && s.frames === before.frames && !nodesMoved(before.nodes, s.nodes)) return;
    const now = Date.now();
    if (structureHolder(s.structure, deviceId(), now)) {
      set({ plan: before.plan, frames: before.frames, nodes: restorePositions(before.nodes, s.nodes), structureRefused: now });
      return;
    }
    const next = withClaim(s.structure, { device: deviceId(), name: collabName(useSettings.getState().profile) }, now);
    if (next !== s.structure) {
      set({ structure: next });
      touch();
    }
  };
  /** Fusion à trois des fichiers communs (#131), seulement dans un projet partagé. */
  const mergeFn = () => (get().shared ? mergeProjectFile : undefined);
  const adoptDisk = (patch: Record<string, string | null>) => {
    if (Object.keys(patch).length === 0) return;
    // Seulement dans une action : hors de toute action (après un await), aucune garde ne passe.
    if (depth > 0) external = true;
    const project = deserialize(patchFiles(currentFiles(), patch));
    if (!project) return;
    const { state } = openProject(project);
    const { screenplay, savedScreenplay, lastFiles, awaitingLayout, currentEpisode } = get();
    const present = new Set(state.nodes.map((n) => n.id));
    set({
      ...state,
      awaitingLayout: awaitingLayout.filter((l) => !present.has(l.id)),
      // Scénario non repris : on garde l'objet à l'écran, et ce qu'il reste à enregistrer. Série : l'épisode ouvert
      // le reste.
      ...(SCREENPLAY_FILE in patch ? { currentEpisode: resolveEpisode(state.screenplay, currentEpisode) } : { screenplay, savedScreenplay, currentEpisode }),
      lastFiles: patchFiles(lastFiles, patch),
    });
  };
  /** Pose un filtre : les cartes présentes forment sa base, celles qu'il masque ne restent pas sélectionnées. */
  const applyFilter = (next: CanvasFilter) => {
    if (!filterActive(next)) {
      set({ filter: NO_FILTER });
      return;
    }
    const filter = { ...next, base: get().nodes.map((n) => n.id) };
    const hidden = hiddenCards(get().nodes.map((n) => n.data), get().edges, filter);
    set({ filter, nodes: get().nodes.map((n) => (n.selected && hidden.has(n.id) ? { ...n, selected: false } : n)) });
  };
  /** Une relecture demandée pendant un enregistrement attend sa fin. */
  let syncing = false;
  let syncAgain = false;
  // Enregistrements en cours : un seul à la fois (voir `save`).
  let saving: Promise<void> | null = null;
  let saveAgain = false;
  /** Un enregistrement : écrit sur disque ce qui a changé depuis `lastFiles`. Toujours appelé par `save`. */
  const saveOnce = async () => {
      // Projet ouvert sur un autre appareil : on ne touche à rien sur le disque.
      if (get().lockedBy) return;
      if (storage.canPickFolder && !storage.location()) {
        if (!(await storage.pickFolder())) return;
        // Le dossier choisi contient déjà un projet : on l'ouvre, on ne l'écrase jamais
        // avec ce qui est à l'écran (le projet d'exemple, le plus souvent).
        const existing = await storage.readAll().catch(() => null);
        if (existing && (await openRead(existing))) return;
      }
      const prev = get().lastFiles;
      // Projet partagé (#131) : « Modifiée par… », les scènes dont cet appareil vient de changer le texte.
      if (get().shared) {
        const edited = editedScenes(prev, currentFiles());
        const sceneEdits = withEdited(get().sceneEdits, me(), edited, Date.now());
        if (sceneEdits !== get().sceneEdits) set({ sceneEdits });
      }
      const { screenplay } = get();
      const files = currentFiles();
      // Fichiers en conflit : la version du disque n'est pas touchée tant que l'auteur n'a pas choisi. Un fichier
      // encore dans iCloud (repère « .nom.icloud ») non plus : l'écrire ou l'effacer ferait une seconde version.
      const waiting = new Set(storage.pending?.() ?? []);
      const held = new Set([...get().conflicts.map((c) => c.path), ...waiting]);
      const changed: FileMap = {};
      for (const [path, content] of Object.entries(files)) if (prev[path] !== content && !held.has(path)) changed[path] = content;
      let removed = Object.keys(prev).filter((path) => !(path in files) && !held.has(path));
      set({ status: "enregistrement" });
      try {
        // Garde-fou : juste avant d'écrire, on relit ce qu'on va remplacer ou supprimer. Un fichier changé
        // hors de l'app depuis notre dernière lecture n'est jamais écrasé.
        let conflicts = get().conflicts;
        let mergedPatch: Record<string, string> = {};
        if (storage.readFiles) {
          const targets = [...Object.keys(changed), ...removed];
          const disk = targets.length > 0 ? await storage.readFiles(targets) : {};
          // Retiré de l'appareil par iCloud depuis la dernière lecture : on n'y touche pas non plus.
          const away = new Set(storage.pending?.() ?? []);
          for (const path of away) waiting.add(path);
          for (const path of targets) if (away.has(path)) disk[path] = prev[path] ?? "";
          for (const path of away) delete changed[path];
          removed = removed.filter((path) => !away.has(path));
          const diff = diffDisk(targets, prev, files, disk, mergeFn());
          // Fusion à trois (#131) : écrite sur le disque, puis reprise à l'écran (après l'écriture).
          mergedPatch = diff.merged;
          for (const [path, text] of Object.entries(diff.merged)) changed[path] = text;
          const skip = new Set([...Object.keys(diff.settled), ...diff.conflicts]);
          for (const path of skip) delete changed[path];
          removed = removed.filter((path) => !skip.has(path));
          const added: FileConflict[] = diff.conflicts.map((path) => ({ path, copy: path in files ? conflictCopyPath(path) : null, mine: files[path] ?? null }));
          // La version de l'app, à côté de celle du disque ; tenue à jour si l'auteur continue d'écrire.
          conflicts = [...conflicts, ...added].map((c) => {
            const mine = files[c.path] ?? null;
            if (!c.copy || mine === null || (mine === c.mine && !added.includes(c))) return c;
            changed[c.copy] = mine;
            return { ...c, mine };
          });
        }
        await storage.write(changed, removed);
        // Ce que le disque contient maintenant. Un fichier en conflit garde sa dernière version connue.
        let known = files;
        for (const c of conflicts) known = patchFiles(known, { [c.path]: prev[c.path] ?? null });
        // Un fichier qui attend iCloud n'a pas été écrit : le disque en a toujours la version connue. Il sera écrit
        // quand il sera arrivé (le projet reste « modifié ») ; sinon son arrivée passait pour un changement fait
        // ailleurs et effaçait ce que l'auteur avait écrit entre-temps.
        let unwritten = false;
        for (const path of waiting) {
          if ((files[path] ?? null) !== (prev[path] ?? null)) unwritten = true;
          known = patchFiles(known, { [path]: prev[path] ?? null });
        }
        // Si l'auteur a modifié quelque chose pendant l'écriture, on reste "modifié".
        set({
          lastFiles: known,
          // Scénario qui attend iCloud : pas écrit, donc pas « enregistré » (il le sera à son arrivée).
          savedScreenplay: waiting.has(SCREENPLAY_FILE) ? get().savedScreenplay : screenplay,
          conflicts,
          saveError: null,
          status: get().status === "enregistrement" ? (unwritten ? "modifie" : "enregistre") : get().status,
        });
        // Ce que la fusion a pris de l'autre auteur paraît à l'écran.
        adoptDisk(mergedPatch);
        storage.remember({ title: get().title, kind: get().kind });
        // Où l'on en est (#27), pour « Reprendre là où j'en étais » : relevé à chaque enregistrement réussi.
        captureSpot(storage.current?.(), get().view);
        // Sauvegarde hors du projet (#14) : au plus toutes les 30 minutes, sans jamais retarder l'enregistrement.
        if (storage.backups) void writeBackup(false);
        // Copies Markdown (markdown/) : après l'enregistrement, sans jamais le retarder ni le faire échouer.
        if (storage.copies) {
          const snapshot = get();
          // Le projet dont ce sont les copies, retenu tout de suite : l'import ci-dessous peut finir après
          // l'ouverture d'un autre projet.
          const forKey = storage.copies.key();
          const { lang, author, bibleSections } = useSettings.getState();
          void import("./markdownCopies").then((m) =>
            m.syncCopies(() => m.buildCopies(snapshot, { t: getT(), lang, author }, bibleOrder({ ...bibleSections, hidden: [] })), snapshot.markdownCopies, new Date(), forKey),
          );
        }
        // Assistant externe (#62) : instantané lu par le serveur MCP, si l'auteur a ouvert ce projet à l'assistant.
        publishOpenProject();
        // Projet partagé (#135) : ce que cet appareil a écrit ou n'a pas vu changer devient la dernière visite.
        void refreshSeen(false);
      } catch (err) {
        console.error(err);
        set({ status: "erreur", saveError: classifySaveError(err) });
      }
  };
  /** Dernière sauvegarde connue de chaque projet (clé : `backupKey`), relue dans son dossier la première fois. */
  const lastBackup = new Map<string, Date | null>();
  let backingUp = false;
  const writeBackup = async (force: boolean): Promise<boolean> => {
    const backups = storage.backups;
    const key = backups?.key();
    if (!backups || !key || get().screen !== "project" || backingUp) return false;
    backingUp = true;
    try {
      const now = new Date();
      if (!lastBackup.has(key)) {
        const names = (await backups.list()).find((b) => b.key === key)?.names ?? [];
        const latest = sortBackups(names)[0];
        lastBackup.set(key, latest ? backupDate(latest) : null);
      }
      if (!force && !backupDue(lastBackup.get(key) ?? null, now)) return false;
      // Sans les images : elles sont copiées une seule fois à côté des sauvegardes (BackupStore.write).
      const file = await get().projectZip({ media: false });
      // Un autre projet a été ouvert entre-temps : cette copie n'est pas la sienne.
      if (!file || backups.key() !== key || get().screen !== "project") return false;
      const medias = mediaNamesOf([...get().nodes.map((n) => n.data as CardData), ...get().trash, { image: get().pitch.visuel }, { images: manuscriptImages(get().manuscript) }]);
      await backups.write(key, backupName(now), file.data, { title: get().title, kind: get().kind }, medias);
      lastBackup.set(key, now);
      const names = (await backups.list()).find((b) => b.key === key)?.names ?? [];
      const old = backupsToRemove(names, now);
      if (old.length > 0) await backups.remove(key, old);
      return true;
    } catch (err) {
      // Une sauvegarde manquée ne gêne jamais l'écriture : on réessaiera au prochain enregistrement.
      console.error(err);
      return false;
    } finally {
      backingUp = false;
    }
  };

  const refreshProjects = async () => {
    const { shown, hidden } = splitHidden(await storage.list().catch(() => []));
    set({ projects: shown, hiddenProjects: hidden });
  };

  /**
   * Un projet en .zip (« Importer un projet », exemple téléchargé, examples.ts) devient un nouveau projet, puis
   * s'ouvre. Jamais par-dessus un projet existant ; seuls les fichiers d'un projet, aux noms sûrs, sont repris.
   */
  const importZipData = async (zipped: Uint8Array) => {
    const { unzipSync } = await import("fflate");
    await importEntries(Object.entries(unzipSync(zipped)));
  };
  /** Fichiers d'un projet (chemin, octets) devenus un nouveau projet : le cœur de `importZipData`, aussi pour une sauvegarde. */
  const importEntries = async (all: [string, Uint8Array][]) => {
    const { strFromU8 } = await import("fflate");
    const entries = all.filter(([path]) => !path.endsWith("/") && !path.split("/").some((part) => part.startsWith(".") || part === "__MACOSX"));
    // Un dossier zippé depuis le Finder ou l'Explorateur contient un dossier racine : on l'enlève.
    const roots = new Set(entries.map(([path]) => path.split("/")[0]));
    const prefix = roots.size === 1 && entries.every(([path]) => path.includes("/")) ? `${[...roots][0]}/` : "";
    const files: FileMap = {};
    const medias: [string, Uint8Array][] = [];
    const versions: [string, string, string][] = [];
    for (const [path, data] of entries) {
      const name = path.slice(prefix.length);
      // Versions des scènes : identifiant de carte et nom daté vérifiés (parseVersionPath).
      const version = parseVersionPath(name);
      if (version) {
        versions.push([version[0], version[1], strFromU8(data)]);
        continue;
      }
      // Un .zip vient de n'importe où : seuls les fichiers d'un projet, aux noms sûrs, sont repris (jamais de « .. »).
      if (name.startsWith(`${MEDIA_DIR}/`)) {
        const media = name.slice(MEDIA_DIR.length + 1);
        if (isMediaName(media) || isDocumentName(media)) medias.push([media, data]);
      } else if (isProjectFilePath(name)) files[name] = strFromU8(data);
    }
    const imported = deserialize(files);
    if (!imported) {
      set({ homeNotice: true });
      return;
    }
    if (!(await storage.create(imported.meta.title))) return;
    // Ordinateur : le dossier choisi contient déjà un projet, on ne l'écrase jamais.
    if (await storage.readAll().catch(() => null)) {
      storage.forget();
      set({ importNotice: "taken" });
      return;
    }
    await storage.write(files, []);
    for (const [name, data] of medias) await storage.writeMedia(name, data);
    for (const [id, name, text] of versions) await storage.writeVersion(id, name, text).catch(() => {});
    const written = await storage.readAll();
    if (!written || !(await openRead(written))) set({ homeNotice: true });
  };

  /** Fin d'un import depuis l'accueil : nouveau projet (jamais par-dessus un autre), médias, ouverture sur le Manuscrit. */
  /** Message de l'accueil après un import manqué : projet Scrivener illisible, trop ancien, ou rien de lisible. */
  const noticeFor = (err: unknown): "scrivener" | "scrivenerOld" | "empty" =>
    err instanceof Error && err.message === "scrivener-unreadable" ? "scrivener" : err instanceof Error && err.message === "scrivener-old" ? "scrivenerOld" : "empty";
  const finishImport = async (project: Project, medias: [string, Uint8Array][], report: ScrivenerReport | null, versions: [string, string, string][] = [], story: StoryReport | null = null, notes = 0) => {
    if (!(await storage.create(project.meta.title))) return;
    // Jamais d'import par-dessus un projet existant : l'auteur choisit un dossier vide.
    if (await storage.readAll().catch(() => null)) {
      storage.forget();
      set({ importNotice: "taken" });
      return;
    }
    for (const [name, data] of medias) await storage.writeMedia(name, data).catch((err) => console.error(err));
    // Instantanés de Scrivener : des versions des scènes, écrites une fois (lues seulement à la demande).
    for (const [card, name, text] of versions) await storage.writeVersion(card, name, text).catch((err) => console.error(err));
    const { state } = openProject(project);
    set({
      ...state,
      savedScreenplay: null,
      lastFiles: {},
      conflicts: [],
      saveError: null,
      sessionStart: null,
      spotlightId: null,
      charFilter: null,
      threadFilter: null,
      wiresShown: [],
      setupFocus: null,
      filter: NO_FILTER,
      expandedId: null,
      versionsFor: null,
      commentFocus: null,
      cardMenu: null,
      // Manuscrit importé : la Bible peut se remplir de ce que le texte dit déjà (rétro-bible).
      retroInvite: true,
      scrivenerReport: report,
      storyReport: story,
      notesReport: notes,
      screen: "project",
      view: "manuscrit",
      focusId: null,
      status: "modifie",
    });
    await get().save();
  };

  const api: CosmosState = {
    title: "",
    kind: "roman",
    setTitle: (title) => {
      const { title: previous, screenplay } = get();
      // La page de titre suit tant qu'elle portait le titre du projet ; un titre écrit à la main n'est pas touché.
      const follow = (page: Record<string, string>) => {
        const key = Object.keys(page).find((k) => k.trim().toLowerCase() === "title");
        return key && title.trim() && page[key].trim() === previous.trim() ? { ...page, [key]: title.trim() } : page;
      };
      let next = screenplay;
      if (screenplay) {
        const page = follow(screenplay.titlePage);
        if (page !== screenplay.titlePage) next = { ...screenplay, titlePage: page };
      }
      if (next !== screenplay) {
        forgetHistory(); // la page de titre change hors historique
        set({ title, screenplay: next });
      } else {
        set({ title });
      }
      touch();
    },
    setKind: (kind) => {
      // Le type de projet peut créer le scénario : l'historique d'avant ne vaut plus.
      forgetHistory();
      const { screenplay, title, nodes, paperChosen } = get();
      // Premier passage en scénario : un en-tête par carte Scène. Le retour en roman ne supprime rien.
      if (kind === "scenario" && !screenplay) set({ kind, screenplay: firstScreenplay(title, nodes) });
      else set({ kind });
      // Les notes des cartes Scène passent dans leur synopsis (fiche d'un roman, Fountain d'un scénario).
      if (kind !== "scenario") set({ nodes: foldNovelNodes(get().nodes) });
      else set(foldScreenplayNotes(get().nodes, get().screenplay));
      // Et un format de page : A4 si l'interface est en français, US Letter sinon.
      if (kind === "scenario" && !paperChosen) set({ paper: defaultPaper(useSettings.getState().lang), paperChosen: true });
      touch();
    },
    answerQuestion: (id, key, question, answer) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card) return;
      const patch = placeAnswer(card, key, answer);
      if (!patch) return;
      // Une question gardée pour plus tard, qui reçoit enfin sa réponse, quitte la liste.
      const questions = removeQuestion(card.questions, question);
      get().updateCard(id, questions === card.questions ? patch : { ...patch, questions });
    },
    setReponse: (id, key, answer) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || (card.reponses?.[key] ?? "") === answer) return;
      record(`card:${id}:reponse:${key}`);
      const reponses = { ...(card.reponses ?? {}) };
      if (answer.trim()) reponses[key] = answer;
      else delete reponses[key];
      const next = Object.keys(reponses).length > 0 ? reponses : undefined;
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, reponses: next } } : n)) });
      touch();
    },
    parkQuestion: (id, question) => {
      const { nodes, edges } = get();
      const character = nodes.find((n) => n.id === id)?.data;
      if (!character || !question.trim() || isParked(nodes.map((n) => n.data), edges, id, question)) return false;
      // La question reste dans la carte du personnage : rien de plus sur le canevas.
      get().updateCard(id, { questions: addQuestion(character.questions, question) });
      return true;
    },
    dropQuestion: (id, question) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card) return;
      const questions = removeQuestion(card.questions, question);
      if (questions !== card.questions) get().updateCard(id, { questions });
    },
    setFiche: (id, field, value) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || (card.fiche?.[field] ?? "") === value) return;
      // Les lettres d'un même champ tapées d'affilée ne font qu'une étape d'historique.
      record(`card:${id}:fiche:${field}`);
      const fiche = setFicheField(card.fiche, field, value);
      // Retouché par l'auteur : le champ n'est plus « proposé par l'IA » (mode Atelier).
      const ia = withoutIaField(card.ia, field);
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, fiche, ...(ia !== card.ia ? { ia } : {}) } } : n)) });
      touch();
    },
    setIssueFor: (sceneId, characterId, value) => {
      const card = get().nodes.find((n) => n.id === sceneId)?.data;
      if (!card || card.type !== "scene") return;
      const fiche = withIssueFor(card.fiche, characterId, value);
      if ((fiche?.[ISSUES_FOR] ?? "") === (card.fiche?.[ISSUES_FOR] ?? "")) return;
      record(`card:${sceneId}:issues`);
      set({ nodes: get().nodes.map((n) => (n.id === sceneId ? { ...n, data: { ...n.data, fiche } } : n)) });
      touch();
    },
    setPlotOrder: (ids) => {
      const rank = new Map(ids.map((id, i) => [id, i + 1]));
      const nodes = get().nodes;
      const changed = nodes.some((n) => n.data.type === "intrigue" && rank.has(n.id) && n.data.fiche?.[PLOT_RANK] !== String(rank.get(n.id)));
      if (!changed) return;
      record("plots:order");
      set({
        nodes: nodes.map((n) =>
          n.data.type === "intrigue" && rank.has(n.id) && n.data.fiche?.[PLOT_RANK] !== String(rank.get(n.id))
            ? { ...n, data: { ...n.data, fiche: withRank(n.data.fiche, rank.get(n.id)!) } }
            : n,
        ),
      });
      touch();
    },
    sceneVersionText: (cardId) => {
      const { kind, screenplay, manuscript } = get();
      if (kind === "scenario") {
        if (!screenplay) return null;
        const at = headingOf(screenplay.elements, cardId);
        if (at < 0) return null;
        const elements = screenplay.elements.slice(at + 1, sceneEnd(screenplay.elements, at));
        const text = serializeFountain({ titlePage: {}, elements }).trim();
        return text ? { text, words: countWords(textToHtml(text)) } : null;
      }
      const html = manuscript[cardId] ?? "";
      if (isBlank(html)) return null;
      return { text: htmlToMarkdown(html).trim(), words: countWords(html) };
    },
    keepVersion: async (cardId, title = "") => {
      const now = get().sceneVersionText(cardId);
      if (!now) return null;
      const taken = Object.keys(await storage.readVersions(cardId).catch(() => ({})));
      const date = new Date();
      const name = versionName(date, taken);
      await storage.writeVersion(cardId, name, versionFile({ title, date: localIso(date), words: now.words, kind: get().kind, text: now.text }));
      return name;
    },
    restoreVersion: async (cardId, name, beforeTitle) => {
      const raw = (await storage.readVersions(cardId))[name];
      const version = raw === undefined ? null : readVersionFile(name, raw);
      const { kind } = get();
      if (!version || version.kind !== kind || !get().nodes.some((n) => n.id === cardId)) return false;
      // Rien ne se perd : le texte actuel devient une version avant d'être remplacé.
      await get().keepVersion(cardId, beforeTitle);
      return get().putSceneText(cardId, version.text);
    },
    versionsFor: null,
    versionsKeep: false,
    comments: {},
    authors: {},
    structure: {},
    structureRefused: 0,
    reservations: {},
    sceneEdits: {},
    seen: null,
    lastVisit: 0,
    changesNotice: false,
    setChangesNotice: (changesNotice) => set({ changesNotice }),
    serviceCopies: [],
    serviceCopyTexts: {},
    keepOriginal: async (copy) => {
      await storage.write({}, [copy]);
      set({ serviceCopies: get().serviceCopies.filter((c) => c.copy !== copy) });
    },
    keepServiceCopy: async (copy) => {
      const found = get().serviceCopies.find((c) => c.copy === copy);
      const text = get().serviceCopyTexts[copy];
      if (!found || text === undefined) return;
      // Le texte d'une scène qu'on remplace reste dans ses versions : c'est le filet, pas Annuler.
      const scene = /^manuscrit\/([^/]+)\.md$/.exec(found.original)?.[1];
      if (scene && get().nodes.some((n) => n.id === scene)) await get().keepVersion(scene, getT().serviceCopies.before);
      await storage.write({ [found.original]: text }, [copy]);
      transaction("service-copy", () => adoptDisk({ [found.original]: text }));
      set({ serviceCopies: get().serviceCopies.filter((c) => c.copy !== copy) });
    },
    coauthorChanges: () => coauthorChanges(get().seen, sceneTexts(), lastEdits(get().sceneEdits), deviceId()),
    acceptChanges: (ids) => {
      let seen = get().seen;
      if (!seen) return;
      const texts = sceneTexts();
      for (const id of ids) seen = acceptSeen(seen, id, texts[id] ?? "");
      if (seen === get().seen) return;
      set({ seen });
      const id = storage.current?.();
      if (id) void saveSeen(backupKey(id), seen);
    },
    revertChange: async (cardId) => {
      const change = get().coauthorChanges().find((c) => c.id === cardId);
      if (!change) return false;
      if (heldByOthers(get().reservations, deviceId()).has(cardId)) return false;
      // Rien ne se perd : le texte du coauteur devient une version de la scène avant d'être remplacé.
      await get().keepVersion(cardId, fmt(getT().changes.theirVersion, { name: change.by.name || getT().reservations.someone }));
      if (!get().putSceneText(cardId, change.before)) return false;
      get().acceptChanges([cardId]);
      return true;
    },
    putSceneText: (cardId, text) => {
      const { kind } = get();
      if (kind === "scenario") {
        const { screenplay } = get();
        if (!screenplay) return false;
        const at = headingOf(screenplay.elements, cardId);
        if (at < 0) return false;
        const body = text.trim() ? parseFountain(text).elements : [];
        const elements = [...screenplay.elements.slice(0, at + 1), ...body, ...screenplay.elements.slice(sceneEnd(screenplay.elements, at))];
        get().setScreenplay({ ...screenplay, elements });
      } else get().setManuscriptText(cardId, text.trim() ? markdownToHtml(text) : "");
      return true;
    },
    reserveScene: (id, take = false) => {
      if (!get().shared) return;
      const next = withReserved(get().reservations, { device: deviceId(), name: collabName(useSettings.getState().profile) }, id, Date.now(), take);
      if (next === get().reservations) return;
      set({ reservations: next });
      touch();
    },
    returnScene: (id) => {
      const next = withReturned(get().reservations, deviceId(), id);
      if (next === get().reservations) return;
      set({ reservations: next });
      touch();
    },
    askScene: (id, cancel = false) => {
      if (!get().shared) return;
      const next = cancel ? withoutAsk(get().reservations, deviceId(), id) : withAsked(get().reservations, { device: deviceId(), name: collabName(useSettings.getState().profile) }, id, Date.now());
      if (next === get().reservations) return;
      set({ reservations: next });
      touch();
    },
    commentFocus: null,
    setCommentFocus: (commentFocus) => set({ commentFocus }),
    addComment: (cardId, id, quote) => {
      if (!isCommentId(id) || !get().nodes.some((n) => n.id === cardId)) return;
      const list = get().comments[cardId] ?? [];
      if (list.some((c) => c.id === id)) return;
      const comment: SceneComment = { id, date: localIso(new Date()), text: "", quote: cleanQuote(quote) };
      // Il entre dans le fichier de cet appareil (auteurs/), pour qu'un coauteur sache qui l'a écrit (#128).
      set({ comments: { ...get().comments, [cardId]: [...list, comment] }, authors: withAuthorComment(get().authors, me(), id), commentFocus: { cardId, id, edit: true } });
      touch();
    },
    editComment: (cardId, id, text) => {
      const list = get().comments[cardId];
      if (!list?.some((c) => c.id === id && c.text !== text)) return;
      set({ comments: { ...get().comments, [cardId]: list.map((c) => (c.id === id ? { ...c, text } : c)) } });
      touch();
    },
    reviewer: false,
    setReviewer: (on) => {
      if (!on && imposedReview()) return;
      const id = storage.current?.();
      if (id) setReviewerOf(id, on);
      set({ reviewer: on || imposedReview() });
    },
    roles: EMPTY_ROLES,
    reviewCopy: false,
    setRole: (device, reviewer) => {
      if (get().reviewer) return;
      const roles = withRole(get().roles, device, reviewer ? "reviewer" : null);
      if (roles === get().roles) return;
      set({ roles });
      touch();
    },
    declineRequest: (device) => {
      if (get().reviewer) return;
      const roles = withDeclined(get().roles, device, Date.now());
      if (roles === get().roles) return;
      set({ roles });
      touch();
    },
    requestWrite: () => {
      if (!isImposedReviewer(get().roles, deviceId())) return;
      const who = me();
      const raw = get().authors[who.device];
      const entry = raw ? readAuthorFile(raw) : { name: who.name, color: isAuthorColor(who.color) ? who.color : "", comments: [], extra: [] };
      set({ authors: { ...get().authors, [who.device]: authorFile({ ...entry, request: Date.now() }) } });
      touch();
    },
    setSuggestion: (cardId, id, text) => {
      const list = get().comments[cardId];
      const next = text === null ? undefined : cleanSuggestion(text);
      if (!list?.some((c) => c.id === id && c.suggestion !== next)) return;
      set({ comments: { ...get().comments, [cardId]: list.map((c) => (c.id !== id ? c : next === undefined ? (({ suggestion: _s, replaced: _r, ...rest }) => rest)(c) : { ...c, suggestion: next })) } });
      touch();
    },
    acceptSuggestion: async (cardId, id) => {
      if (get().reviewer) return false;
      const comment = get().comments[cardId]?.find((c) => c.id === id);
      if (!comment || comment.suggestion === undefined) return false;
      const before = get().commentedText(cardId, id);
      if (before === null) return false;
      // Le filet : la scène telle qu'elle était, dans ses versions.
      await get().keepVersion(cardId, getT().comments.beforeSuggestion);
      if (!putCommented(cardId, id, comment.suggestion)) return false;
      // Le commentaire garde le texte remplacé : « Revenir au texte d'avant » le remet.
      const list = get().comments[cardId] ?? [];
      set({ comments: { ...get().comments, [cardId]: list.map((c) => (c.id === id ? { ...c, replaced: before, resolved: true } : c)) } });
      touch();
      return true;
    },
    undoSuggestion: (cardId, id) => {
      if (get().reviewer) return false;
      const comment = get().comments[cardId]?.find((c) => c.id === id);
      if (!comment || comment.replaced === undefined) return false;
      // Une suppression acceptée n'a plus de marque : le passage est dans les versions de la scène.
      if (get().commentedText(cardId, id) === null) return false;
      if (!putCommented(cardId, id, comment.replaced)) return false;
      const list = get().comments[cardId] ?? [];
      set({ comments: { ...get().comments, [cardId]: list.map((c) => (c.id === id ? (({ replaced: _r, resolved: _x, ...rest }) => rest)(c) : c)) } });
      touch();
      return true;
    },
    commentedText: (cardId, id) => {
      const html = get().manuscript[cardId];
      if (html?.includes(`data-comment="${id}"`)) return markedText(html, id);
      const el = get().screenplay?.elements.find((e) => e.comments?.includes(id));
      return el ? el.text : null;
    },
    refuseSuggestion: (cardId, id) => get().resolveComment(cardId, id, true),
    importComments: async (data) => {
      const found = await commentsFromZip(data);
      if (!found) return null;
      let added = 0;
      let detached = 0;
      const comments = { ...get().comments };
      let authors = get().authors;
      for (const [file, text] of Object.entries(found.authors)) if (!(file in authors)) authors = { ...authors, [file]: text };
      for (const [cardId, list] of Object.entries(found.comments)) {
        if (!get().nodes.some((n) => n.id === cardId)) continue;
        const have = new Set((comments[cardId] ?? []).map((c) => c.id));
        const fresh = list.filter((c) => !have.has(c.id));
        if (fresh.length === 0) continue;
        comments[cardId] = [...(comments[cardId] ?? []), ...fresh];
        for (const c of fresh) {
          added++;
          // Le passage commenté reprend sa marque s'il se retrouve, mot pour mot, dans la scène d'ici.
          const html = get().manuscript[cardId];
          const marked = html ? markQuoteInHtml(html, c.quote, c.id) : null;
          if (marked) {
            get().setManuscriptText(cardId, marked);
            continue;
          }
          const sp = get().screenplay;
          const script = sp && c.quote ? commentInScene(sp, cardId, c.quote, c.id) : null;
          if (script) get().setScreenplay(script);
          else detached++;
        }
      }
      set({ comments, authors });
      touch();
      return { added, detached };
    },
    resolveComment: (cardId, id, resolved) => {
      const list = get().comments[cardId];
      if (!list?.some((c) => c.id === id && !!c.resolved !== resolved)) return;
      set({ comments: { ...get().comments, [cardId]: list.map((c) => (c.id !== id ? c : resolved ? { ...c, resolved: true } : (({ resolved: _r, ...rest }) => rest)(c))) } });
      touch();
    },
    deleteComment: (cardId, id) => {
      const list = get().comments[cardId];
      const comment = list?.find((c) => c.id === id);
      if (!list || !comment) return null;
      const comments = { ...get().comments };
      const rest = list.filter((c) => c.id !== id);
      if (rest.length > 0) comments[cardId] = rest;
      else delete comments[cardId];
      const focus = get().commentFocus;
      set({ comments, ...(focus?.id === id ? { commentFocus: null } : {}) });
      // La marque part avec lui : le texte du passage reste.
      const before = get().manuscript[cardId] ?? "";
      const after = removeCommentMark(before, id);
      if (after !== before) get().setManuscriptText(cardId, after);
      // Scénario : la note de l'élément part aussi (comme une frappe de l'éditeur, hors historique du canevas).
      let script: CommentUndo["script"];
      const sp = get().screenplay;
      if (sp) {
        const elements = removeCommentFromElements(sp.elements, id);
        if (elements !== sp.elements) {
          const next = { ...sp, elements };
          get().setScreenplay(next);
          script = { before: sp, after: get().screenplay ?? next };
        }
      }
      touch();
      return { cardId, comment, before, after: get().manuscript[cardId] ?? "", ...(script ? { script } : {}) };
    },
    undoDeleteComment: ({ cardId, comment, before, after, script }) => {
      const list = get().comments[cardId] ?? [];
      if (list.some((c) => c.id === comment.id)) return;
      set({ comments: { ...get().comments, [cardId]: [...list, comment] } });
      // Le texte n'a pas bougé depuis : la marque revient à sa place. Sinon, le commentaire garde sa citation.
      if ((get().manuscript[cardId] ?? "") === after && before !== after) get().setManuscriptText(cardId, before);
      if (script && get().screenplay === script.after) get().setScreenplay(script.before);
      touch();
    },
    openVersions: (cardId, keep = false) => {
      if (!get().nodes.some((n) => n.id === cardId && n.data.type === "scene")) return;
      set({ versionsFor: cardId, versionsKeep: keep, dialog: "versions", expandedId: null });
    },
    createPov: (sceneId, name) => {
      const title = name.replace(/\s+/g, " ").trim();
      if (!title || !get().nodes.some((n) => n.id === sceneId && n.data.type === "scene")) return null;
      record();
      const id = get().addTitledCard("personnage", title);
      get().setFiche(sceneId, "pov", id);
      return id;
    },
    openInBible: (id, assistant = false) => {
      if (!get().nodes.some((n) => n.id === id)) return;
      // Venu de l'écriture : on retient la scène et le curseur pour y revenir d'un clic (bouton de la Bible).
      const caret = get().view === "manuscrit" ? currentCaret() : null;
      const bibleReturn = caret?.scene ? { scene: caret.scene, ...(caret.el !== undefined ? { el: caret.el } : {}), ...(caret.offset !== undefined ? { offset: caret.offset } : {}) } : get().view === "bible" ? get().bibleReturn : null;
      set({ view: "bible", bibleTarget: { id, assistant }, bibleReturn });
    },
    backFromBible: () => {
      const back = get().bibleReturn;
      set({ bibleReturn: null });
      if (!back) return get().setView("manuscrit");
      get().openInManuscript(back.scene, undefined, { ...(back.el !== undefined ? { el: back.el } : {}), offset: back.offset ?? 0 });
    },
    bibleReturn: null,
    bibleTarget: null,
    clearBibleTarget: () => set({ bibleTarget: null }),
    dialog: null,
    // Ouvrir la corbeille efface le message « mis à la corbeille » : on y est.
    setDialog: (dialog) => set({ dialog, ...(dialog === "trash" ? { trashNotice: null } : {}), ...(dialog !== "card" ? { expandedId: null } : {}) }),
    charFilter: null,
    setCharFilter: (charFilter) => set({ charFilter, ...(charFilter ? { threadFilter: null } : {}) }),
    threadFilter: null,
    setThreadFilter: (threadFilter) => set({ threadFilter, ...(threadFilter ? { charFilter: null } : {}) }),
    readThread: (id) => {
      const serie = get().kind === "scenario" ? { currentEpisode: null } : {};
      set({ threadFilter: { id, cited: get().threadFilter?.cited ?? false }, charFilter: null, view: "manuscrit", cardMenu: null, ...serie });
    },
    spotlightId: null,
    setSpotlight: (spotlightId) => set({ spotlightId: spotlightId && get().nodes.some((n) => n.id === spotlightId) ? spotlightId : null }),
    filter: NO_FILTER,
    setFilterTypes: (types) => applyFilter({ ...get().filter, types }),
    setFilterCard: (card) => applyFilter({ ...get().filter, card }),
    setFilterPov: (pov) => applyFilter({ ...get().filter, pov }),
    setFilterSetups: (on) => applyFilter({ ...get().filter, setups: on || undefined }),
    clearFilter: () => set({ filter: NO_FILTER }),
    expandedId: null,
    expandCard: (id) => {
      if (id && !get().nodes.some((n) => n.id === id)) return;
      set({ expandedId: id, dialog: id ? "card" : null, cardMenu: null });
    },
    cardMenu: null,
    setCardMenu: (cardMenu) => set({ cardMenu }),
    addResearchCard: ({ title, html, fiche, image, fichier, type = "idee" }, at) => {
      record();
      // Comme dans Milanote : la carte naît là où l'on colle ou dépose, sans cadre imposé. « Organiser » la
      // rangera plus tard dans le cadre de son type (Images, Liens, Idées en vrac).
      const size = { width: CARD_SIZE.width, height: image ? CARD_SIZE.height + IMAGE_ROOM : CARD_SIZE.height };
      const taken = occupied();
      const spot = at ? placeCard({ x: at.x - 20, y: at.y - 20 }, taken, size) : firstFreeCell(taken, size);
      const card: CardData = { id: newId(), type, title, html, ...(fiche && Object.keys(fiche).length > 0 ? { fiche } : {}), ...(image ? { image } : {}), ...(fichier ? { fichier } : {}) };
      // Scénario : une Scène qui arrive avec son en-tête entre aussitôt dans le texte, comme une carte titrée.
      const { screenplay, kind } = get();
      set({
        nodes: [...get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), { ...toNode(card, spot.x, spot.y), selected: true }],
        ...(type === "scene" && title.trim() && kind === "scenario" && screenplay ? { screenplay: inEpisode(screenplay, get().currentEpisode, (sp) => appendScene(sp, { id: card.id, title })) } : {}),
      });
      touch();
      return card.id;
    },
    addResearchImage: async (file, at) => {
      const ext = imageExtension(file.name);
      if (!ext) return null;
      const name = `${newId()}.${ext}`;
      try {
        await storage.writeMedia(name, file.data);
      } catch (err) {
        console.error(err);
        return null;
      }
      return get().addResearchCard({ type: "image", title: "", html: "", image: name, fiche: { consulte: today(useSettings.getState().lang) } }, at);
    },
    addDocument: async (file, at) => {
      const stored = await storeDocument(file);
      if (!stored) return null;
      const id = get().addResearchCard({ type: "document", title: stored.title, html: "", fichier: stored.fichier, ...(stored.image ? { image: stored.image } : {}), fiche: stored.fiche }, at);
      // La place libre la plus proche peut être hors de l'écran : on montre la carte.
      set({ focusId: id });
      return id;
    },
    setCardDocument: async (id, file) => {
      if (!get().nodes.some((n) => n.id === id)) return false;
      const stored = await storeDocument(file);
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!stored || !card) return false;
      // Une seule étape d'historique, celle d'updateCard (un record() de plus en faisait deux).
      // Rien de ce que l'auteur a écrit n'est remplacé : titre, image et champs déjà remplis restent.
      get().updateCard(id, {
        type: "document",
        fichier: stored.fichier,
        ...(card.title.trim() ? {} : { title: stored.title }),
        ...(card.image || !stored.image ? {} : { image: stored.image }),
        fiche: { ...stored.fiche, ...(card.fiche ?? {}) },
      });
      return true;
    },
    pickImageCard: async (at) => {
      const file = await storage.pickImage(getT().card.imageFiles).catch((err) => {
        console.error(err);
        return null;
      });
      if (!file) return;
      const id = await get().addResearchImage(file, at);
      if (id) set({ focusId: id });
    },
    linkFromTitle: (id) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || card.type !== "lien" || card.fiche?.url) return false;
      const clip = clipFromText(card.title);
      if (!clip?.url) return false;
      get().updateCard(id, { title: clip.title, fiche: { ...(card.fiche ?? {}), url: clip.url, consulte: today(useSettings.getState().lang) } });
      void get().completeSource(id);
      return true;
    },
    pickDocument: async (id, at) => {
      const file = await storage.pickFile(getT().documents.pickLabel, ["pdf"]);
      if (!file) return;
      if (id) await get().setCardDocument(id, file);
      else await get().addDocument(file, at);
    },
    photoTarget: null,
    openPhotos: (target) => set({ photoTarget: target, dialog: "photos" }),
    storeTextImage: (file) => storeImage(file),
    pickTextImage: async () => {
      const file = await storage.pickImage(getT().card.imageFiles).catch((err) => {
        console.error(err);
        return null;
      });
      const media = file ? await storeImage(file) : null;
      if (!media) {
        forgetTextImage();
        return false;
      }
      return deliverTextImage({ media });
    },
    replaceInit: null,
    replaceUndo: null,
    openReplace: (init = {}) => set({ replaceInit: { find: "", sceneId: null, renameId: null, ...init }, dialog: "replace", replaceUndo: null }),
    countReplace: (req) => applyReplace(get(), req).count,
    replaceText: (req) => {
      const before = get();
      const done = applyReplace(before, req);
      const renamed = req.renameId ? before.nodes.find((n) => n.id === req.renameId) : undefined;
      if (done.count === 0 && !renamed) return 0;
      // Ce qui change est gardé pour « Annuler » : le manuscrit n'est pas dans l'historique du canevas.
      set({
        replaceUndo: {
          manuscript: Object.fromEntries(Object.keys(done.manuscript).filter((id) => done.manuscript[id] !== before.manuscript[id]).map((id) => [id, before.manuscript[id] ?? ""])),
          screenplay: done.screenplay !== before.screenplay ? before.screenplay : undefined,
          html: Object.fromEntries(done.nodes.filter((n, i) => n !== before.nodes[i]).map((n) => [n.id, before.nodes.find((o) => o.id === n.id)!.data.html])),
          title: renamed ? { id: renamed.id, title: renamed.data.title } : undefined,
        },
      });
      record();
      set({ manuscript: done.manuscript, nodes: done.nodes });
      if (done.screenplay !== before.screenplay && done.screenplay) set({ screenplay: done.screenplay, nodes: headedNodes(get().nodes, done.screenplay) });
      // Renommer partout : la carte prend le nouveau nom (ses mentions suivent, comme pour tout renommage).
      if (renamed) get().updateCard(renamed.id, { title: req.replacement });
      touch();
      return done.count;
    },
    undoReplace: () => {
      const snap = get().replaceUndo;
      if (!snap) return;
      const manuscript = { ...get().manuscript };
      for (const [id, html] of Object.entries(snap.manuscript)) {
        if (html) manuscript[id] = html;
        else delete manuscript[id];
      }
      record();
      let nodes = get().nodes.map((n) => (n.id in snap.html ? withHtml(n, snap.html[n.id]) : n));
      if (snap.title) nodes = nodes.map((n) => (n.id === snap.title!.id ? { ...n, data: { ...n.data, title: snap.title!.title } } : n));
      if (snap.title) nodes = nodes.map((n) => withHtml(n, renameMentions(n.data.html, snap.title!.id, snap.title!.title)));
      // Les mentions du manuscrit avaient suivi le nouveau nom : elles reprennent l'ancien.
      const restored = snap.title ? mapTexts(manuscript, (html) => renameMentions(html, snap.title!.id, snap.title!.title)) : manuscript;
      set({ manuscript: restored, nodes, replaceUndo: null });
      if (snap.screenplay !== undefined && snap.screenplay) set({ screenplay: snap.screenplay, nodes: headedNodes(get().nodes, snap.screenplay) });
      touch();
    },
    addPhoto: async (photo) => {
      const target = get().photoTarget;
      if (!target) return false;
      // La grande image d'abord ; si son hôte refuse (ou si elle est trop lourde), la suivante.
      let file: Awaited<ReturnType<typeof fetchImage>> = null;
      for (const url of photo.downloads) {
        file = await fetchImage(url).catch(() => null);
        if (file) break;
      }
      if (!file) return false;
      if (photo.source === "unsplash") void import("./imageSources").then((m) => m.trackChoice(photo, useSettings.getState().photos.keys.unsplash));
      if (target.kind === "gallery") return (await get().addGalleryImages(target.id, [file])) > 0;
      // Dans le texte d'une scène : l'image, et son crédit en légende sous elle (texte ordinaire, modifiable).
      if (target.kind === "text") {
        const media = await storeImage(file);
        if (!media) return false;
        const by = photo.author ? fmt(getT().photos.photoBy, { name: photo.author }) : "";
        return deliverTextImage({ media, alt: photo.alt, credit: [by, photo.credit].filter(Boolean).join(", ") });
      }
      if (target.kind === "cover") {
        const name = await storeImage(file);
        if (!name) return false;
        const by = photo.author ? fmt(getT().photos.photoBy, { name: photo.author }) : "";
        get().setCoverVisual(name, { credit: [by, photo.credit].filter(Boolean).join(", ") });
        return true;
      }
      if (target.kind === "card") {
        if (!(await get().setCardImage(target.id, file))) return false;
        // Une carte Image sans référence reçoit le crédit de la photo (auteur, page, source et licence).
        const card = get().nodes.find((n) => n.id === target.id)?.data;
        if (card?.type === "image" && !card.fiche?.url) {
          get().updateCard(target.id, {
            fiche: { ...card.fiche, url: photo.page, ...(photo.author ? { auteur: photo.author } : {}), publication: photo.credit, consulte: today(useSettings.getState().lang) },
            ...(card.title.trim() ? {} : { title: photo.alt || (photo.author ? fmt(getT().photos.photoBy, { name: photo.author }) : "") }),
          });
        }
        return true;
      }
      const ext = imageExtension(file.name) ?? "jpg";
      const name = `${newId()}.${ext}`;
      try {
        await storage.writeMedia(name, file.data);
      } catch (err) {
        console.error(err);
        return false;
      }
      // Le crédit va dans la fiche de la carte (comme pour un lien) : auteur, page, source et licence.
      const t = getT().photos;
      const id = get().addResearchCard(
        {
          type: "image",
          title: photo.alt || (photo.author ? fmt(t.photoBy, { name: photo.author }) : ""),
          html: "",
          image: name,
          fiche: { url: photo.page, ...(photo.author ? { auteur: photo.author } : {}), publication: photo.credit, consulte: today(useSettings.getState().lang) },
        },
        target.at,
      );
      set({ focusId: id });
      return true;
    },
    documentCard: null,
    openDocument: (id) => {
      if (!get().nodes.find((n) => n.id === id)?.data.fichier) return;
      set({ documentCard: id, dialog: "document" });
    },
    addResearchClip: (text, at, image) => {
      const clip = clipFromText(text);
      if (!clip) return null;
      // Un seul geste qui arrive deux fois (collage et dépôt, ou deux écouteurs) : une seule carte.
      const now = Date.now();
      if (lastPaste.text === text.trim() && now - lastPaste.at < 1500) return null;
      lastPaste = { text: text.trim(), at: now };
      // Le même lien collé deux fois : on montre la carte existante au lieu d'en créer une autre.
      const same = clip.url ? get().nodes.find((n) => n.data.type === "lien" && n.data.fiche?.url === clip.url) : undefined;
      if (same) {
        set({ focusId: same.id });
        return same.id;
      }
      // Un lien : une carte Lien. Un en-tête de scène : une Scène. Un texte : une Idée qui le cite.
      const id = get().addResearchCard(
        clip.url
          ? { type: "lien", title: clip.title, html: "", fiche: { url: clip.url, consulte: today(useSettings.getState().lang) } }
          : { type: clip.type ?? "idee", title: clip.title, html: markdownToHtml(markdownSource(clip.markdown)) },
        at,
      );
      // L'adresse d'une image : la carte devient une Image si elle se télécharge, sinon elle reste un Lien.
      if (clip.url && (clip.image || image)) void get().linkToImage(id);
      // Un lien : le titre, l'auteur et l'image du site arrivent d'eux-mêmes, si la page se laisse lire.
      else if (clip.url) void get().completeSource(id);
      return id;
    },
    linkToImage: async (id) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      const url = card?.fiche?.url;
      if (!card || card.type !== "lien" || !url) return false;
      const file = await fetchImage(url).catch(() => null);
      let name: string | null = null;
      if (file) {
        name = `${newId()}.${imageExtension(file.name)}`;
        try {
          await storage.writeMedia(name, file.data);
        } catch (err) {
          console.error(err);
          name = null;
        }
      }
      if (!name) {
        void get().completeSource(id);
        return false;
      }
      // Hors historique, comme completeSource : le geste de l'auteur était le collage, déjà annulable d'un coup.
      const now = get().nodes.find((n) => n.id === id)?.data;
      if (!now || now.type !== "lien" || now.image) return false;
      const image = name;
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, type: "image" as const, image } } : n)) });
      touch();
      return true;
    },
    addTextFile: (fileName, text, at) => {
      const parsed = cardFromTextFile(fileName, text);
      if (!parsed) return null;
      const fiche = readFiche(parsed.fiche, parsed.type);
      return get().addResearchCard({ type: parsed.type, title: parsed.title, html: markdownToHtml(markdownSource(parsed.markdown)), ...(fiche ? { fiche } : {}) }, at);
    },
    cardCopy: null,
    copyCards: (ids) => {
      const chosen = new Set(ids);
      const { nodes, edges, manuscript, screenplay, kind } = get();
      const cards: CopiedCard[] = nodes
        .filter((n) => chosen.has(n.id))
        .map((n) => {
          const box = boxes([n])[0];
          const copied: CopiedCard = { data: structuredClone(n.data), x: n.position.x, y: n.position.y, width: box.width, height: box.height };
          if (n.data.type === "scene") {
            const at = screenplay && kind === "scenario" ? headingOf(screenplay.elements, n.id) : -1;
            if (screenplay && at >= 0) {
              copied.synopsis = sceneSynopsis(screenplay.elements, at);
              copied.body = structuredClone(sceneBody(screenplay.elements, at));
            } else if (manuscript[n.id]) copied.text = manuscript[n.id];
          }
          return copied;
        });
      if (cards.length === 0) return "";
      const copy: CardCopy = { cards, links: linksWithin(edges.map((e) => ({ id: e.id, source: e.source, target: e.target, label: typeof e.label === "string" ? e.label : "", fiche: wireFicheOf(e) })), chosen), text: copyText(cards) || cards.map((c) => c.data.type).join(" ") };
      set({ cardCopy: copy });
      return copy.text;
    },
    pasteCards: (at) => {
      const copy = get().cardCopy;
      if (!copy || copy.cards.length === 0) return [];
      record();
      const bounds = copyBounds(copy.cards);
      // Sans endroit indiqué : juste à côté des cartes copiées. Le groupe garde sa disposition, sans chevaucher.
      const wanted = at ?? { x: bounds.x + 40, y: bounds.y + 40 };
      const origin = placeCard(wanted, occupied(), { width: bounds.width, height: bounds.height });
      const { cards, links } = pasteCopy(copy, origin, newId);
      let { screenplay, manuscript } = get();
      const { kind } = get();
      for (const c of cards) {
        if (c.data.type !== "scene") continue;
        // Roman : le texte de la scène vient avec elle (la copie n'est rangée ni dans le plan ni dans un chapitre).
        if (c.text) manuscript = { ...manuscript, [c.data.id]: c.text };
        // Scénario : une scène titrée entre à la fin du texte, avec son synopsis et son corps.
        if (screenplay && kind === "scenario" && c.data.title.trim()) {
          screenplay = inEpisode(screenplay, get().currentEpisode, (sp) => appendScene(sp, { id: c.data.id, title: c.data.title }));
          const head = headingOf(screenplay.elements, c.data.id);
          let elements = screenplay.elements;
          if (head >= 0 && c.synopsis) elements = setSceneSynopsis(elements, head, c.synopsis);
          if (head >= 0 && c.body?.length) elements = setSceneBody(elements, headingOf(elements, c.data.id), c.body);
          screenplay = { ...screenplay, elements };
        }
      }
      let edges = get().edges;
      for (const l of links) edges = addEdge({ id: newId(), source: l.source, target: l.target, sourceHandle: null, targetHandle: null, label: l.label ?? "", type: "floating", ...(l.fiche ? { data: { fiche: l.fiche } } : {}) }, edges);
      set({
        nodes: [...get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...cards.map((c) => ({ ...toNode(c.data, c.x, c.y, c.width), selected: true }))],
        edges,
        manuscript,
        screenplay,
      });
      touch();
      return cards.map((c) => c.data.id);
    },
    duplicateCards: (ids) => {
      const keep = get().cardCopy;
      if (!get().copyCards(ids)) return [];
      const made = get().pasteCards();
      // Dupliquer ne remplace pas ce qu'on avait copié.
      set({ cardCopy: keep });
      return made;
    },
    pasteIntoCard: (id, text) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || !text.trim()) return false;
      // Carte vide et adresse collée : la carte devient ce Lien (comme un collage dans son texte).
      if (get().turnIntoLink(id, text)) return true;
      const { screenplay, kind } = get();
      if (card.type === "scene") {
        const at = screenplay && kind === "scenario" ? headingOf(screenplay.elements, id) : -1;
        // Scénario : le texte s'ajoute au corps de la scène, en éléments Fountain.
        if (screenplay && at >= 0) {
          const body = [...sceneBody(screenplay.elements, at), ...fountainElements(text)];
          get().setSceneText(id, body);
          return true;
        }
        // Roman : à la fin du texte de la scène.
        if (kind !== "scenario") {
          get().setManuscriptText(id, appendHtml(get().manuscript[id], textToHtml(text)));
          return true;
        }
      }
      get().updateCard(id, { html: appendHtml(card.html, textToHtml(text)) });
      return true;
    },
    turnIntoLink: (id, text) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      const clip = clipFromText(text);
      if (!card || !clip?.url || !isBlankCard(card)) return false;
      get().updateCard(id, { type: "lien", title: clip.title, fiche: { ...(card.fiche ?? {}), url: clip.url, consulte: today(useSettings.getState().lang) } });
      void get().completeSource(id);
      return true;
    },
    turnIntoImage: async (id, file) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || !isBlankCard(card) || !imageExtension(file.name)) return false;
      const image = await storeImage(file);
      // La carte a pu disparaître pendant la copie. Image et type en une seule étape d'historique.
      if (!image || !get().nodes.some((n) => n.id === id)) return false;
      get().updateCard(id, { image, type: "image", fiche: { consulte: today(useSettings.getState().lang) } });
      return true;
    },
    completeSource: async (id) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      const url = card ? sourceUrl(card) : null;
      // Version web (#226) : le navigateur ne lit pas un autre site ; l'adresse reste, l'auteur complète à la main.
      if (!card || !url || !canReadPages()) return false;
      try {
        const info = await readPage(url);
        let image: string | undefined;
        if (info.image && !card.image) {
          const file = await fetchImage(info.image).catch(() => null);
          if (file) {
            image = `${newId()}.${imageExtension(file.name)}`;
            await storage.writeMedia(image, file.data);
          }
        }
        const host = hostOf(url);
        // La carte a pu changer pendant la lecture : on part de son état du moment.
        const now = get().nodes.find((n) => n.id === id)?.data;
        if (!now) return false;
        const fiche = { ...(now.fiche ?? {}) };
        if (!fiche.auteur && info.author) fiche.auteur = info.author;
        if (!fiche.publication && (info.site || info.published)) fiche.publication = [info.site, info.published].filter(Boolean).join(", ");
        const title = info.title && (!now.title.trim() || now.title.trim() === host) ? info.title : now.title;
        const patch: Partial<CardData> = { title, fiche, ...(image && !now.image ? { image } : {}) };
        set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n)) });
        touch();
        return true;
      } catch (err) {
        console.error(err);
        return false;
      }
    },
    focusFrame: null,
    clearFocusFrame: () => set({ focusFrame: null }),
    openInManuscript: (id, needle, caret, nth) => {
      // Série : la scène est dans un autre épisode, on ouvre d'abord celui-ci.
      const full = get().screenplay;
      const episode = id.startsWith(SCENE_AT) ? episodeAt(full, Number(id.slice(SCENE_AT.length))) : episodeOfCard(full, id);
      set({ view: "manuscrit", manuscriptTarget: id, manuscriptNeedle: needle || null, manuscriptCaret: caret ?? null, manuscriptNth: nth ?? null, ...(episode ? { currentEpisode: episode } : {}) });
    },
    manuscriptTarget: null,
    manuscriptNeedle: null,
    manuscriptCaret: null,
    manuscriptNth: null,
    clearManuscriptTarget: () => set({ manuscriptTarget: null, manuscriptNeedle: null, manuscriptCaret: null, manuscriptNth: null }),
    toggleTodo: (id, where, index) => {
      if (where === "manuscript") {
        const html = get().manuscript[id];
        if (html) get().setManuscriptText(id, toggleTask(html, index));
        return;
      }
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card) return;
      const html = toggleTask(card.html, index);
      if (html !== card.html) get().updateCard(id, { html });
    },
    fitRequest: 0,
    addQuestionAbout: (title, cardIds) => {
      const { nodes, edges } = get();
      // Une seule étape d'historique pour la carte et ses fils.
      record();
      const card: CardData = { id: newId(), type: "question", title: title.trim(), html: "" };
      const spot = firstFreeCell(occupied(nodes));
      let next = edges;
      for (const target of new Set(cardIds)) {
        if (!nodes.some((n) => n.id === target)) continue;
        next = addEdge({ id: newId(), source: card.id, target, sourceHandle: null, targetHandle: null, label: "", type: "floating" }, next);
      }
      set({ nodes: [...nodes, toNode(card, spot.x, spot.y)], edges: next });
      touch();
      return card.id;
    },
    manuscript: {},
    setManuscriptText: (id, html) => {
      // Mode Relecteur (#130) : seules les marques de commentaire entrent dans le texte.
      if (get().reviewer && withoutCommentMarks(get().manuscript[id] ?? "") !== withoutCommentMarks(isBlank(html) ? "" : html)) return;
      // Scène réservée par un coauteur (#131) : son texte ne change pas ici (l'éditeur la tient déjà en lecture seule).
      if (get().shared && heldByOthers(get().reservations, deviceId()).has(id)) return;
      const manuscript = { ...get().manuscript };
      const before = manuscript[id] ?? "";
      const next = isBlank(html) ? "" : html;
      if (before === next) return;
      if (next) manuscript[id] = next;
      else delete manuscript[id];
      // Mots écrits aujourd'hui : le total du jour suit, à partir de la différence dans cette scène.
      const day = dayKey(new Date());
      const { progress } = get();
      const totalBefore = progress[day]?.end ?? Object.values(get().manuscript).reduce((sum, html) => sum + countWords(html), 0);
      const totalAfter = Math.max(0, totalBefore + countWords(next) - countWords(before));
      set({ manuscript, progress: recordProgress(progress, day, totalBefore, totalAfter), sessionStart: get().sessionStart ?? totalBefore });
      touch();
    },
    goals: {},
    setGoals: (goals) => {
      set({ goals: readGoals(goals) });
      touch();
    },
    progress: {},
    sessionStart: null,
    resetSession: () => set({ sessionStart: null }),
    pitch: {},
    chutier: [],
    addPassage: (passage) => {
      set({ chutier: [...get().chutier, passage] });
      touch();
    },
    removePassage: (id) => {
      if (!get().chutier.some((p) => p.id === id)) return;
      set({ chutier: get().chutier.filter((p) => p.id !== id) });
      touch();
    },
    metaKeep: {},
    awaitingLayout: [],
    setPitch: (key, value) => {
      const next = setPitchField(get().pitch, key, value);
      if (next === get().pitch) return;
      set({ pitch: next });
      touch();
    },
    setCoverVisual: (name, extra) => {
      const next = setPitchVisual(get().pitch, name, extra);
      if (next === get().pitch) return;
      set({ pitch: next });
      touch();
    },
    pickCoverVisual: async (given) => {
      const file =
        given ??
        (await storage.pickImage(getT().card.imageFiles).catch((err) => {
          console.error(err);
          return null;
        }));
      if (!file || !imageExtension(file.name)) return false;
      const name = await storeImage(file);
      if (!name) return false;
      get().setCoverVisual(name);
      return true;
    },
    setUpscaledCover: async (data) => {
      const name = await storeImage({ name: "cover.jpg", data });
      if (!name) return null;
      const { visuelIa, visuelCredit } = get().pitch;
      get().setCoverVisual(name, { ia: visuelIa, credit: visuelCredit });
      return name;
    },
    print: DEFAULT_PRINT,
    setPrint: (patch) => {
      // Nettoyé à l'écriture (printToMeta) : ici, on garde la frappe telle quelle (espaces compris).
      const next = { ...get().print, ...patch };
      if (JSON.stringify(next) === JSON.stringify(get().print)) return;
      set({ print: next });
      touch();
    },
    scriptPdf: DEFAULT_SCRIPT_PRINT,
    setScriptPdf: (patch) => {
      const next = { ...get().scriptPdf, ...patch };
      if (JSON.stringify(next) === JSON.stringify(get().scriptPdf)) return;
      set({ scriptPdf: next });
      touch();
    },
    revisions: EMPTY_REVISIONS,
    openRevision: (opts) => {
      set({ revisions: openRevisionPass(get().revisions, opts) });
      touch();
    },
    closeRevision: () => {
      const next = closeRevisionPass(get().revisions);
      if (next === get().revisions) return;
      set({ revisions: next });
      touch();
    },
    clearRevisionMarks: () => {
      const sp = get().screenplay;
      if (!sp) return;
      const cleared = clearScreenplayMarks(sp);
      if (cleared === sp) return;
      // L'éditeur garde son texte et ses marques tant qu'il n'est pas rechargé : setScreenplay le fait via `synced`.
      get().setScreenplay(cleared, true);
    },
    lockPages: (pages) => {
      const sp = get().screenplay;
      if (!sp || pages.length === 0) return;
      set({ revisions: { ...get().revisions, locked: pages }, sceneNumbers: true });
      const numbered = assignSceneNumbers(sp.elements, true);
      if (numbered !== sp.elements) get().setScreenplay({ ...sp, elements: numbered }, true);
      touch();
    },
    unlockPages: () => {
      if (!get().revisions.locked) return;
      set({ revisions: { ...get().revisions, locked: null } });
      touch();
    },
    imageStyle: DEFAULT_IMAGE_STYLE,
    setImageStyle: (patch) => {
      // Pas de nettoyage pendant la frappe (il retirerait l'espace qu'on vient de taper) : à l'écriture et à l'usage.
      const next = { ...get().imageStyle, ...patch };
      if (JSON.stringify(next) === JSON.stringify(get().imageStyle)) return;
      set({ imageStyle: next });
      touch();
    },
    coverDesign: DEFAULT_COVER_DESIGN,
    setCoverDesign: (patch) => {
      const next = { ...get().coverDesign, ...patch };
      if (JSON.stringify(next) === JSON.stringify(get().coverDesign)) return;
      set({ coverDesign: next });
      touch();
    },
    bookStyle: DEFAULT_BOOK_STYLE,
    setBookStyle: (style) => {
      if (style === get().bookStyle) return;
      set({ bookStyle: style, print: { ...get().print, dropCap: BOOK_STYLE_SPECS[style].dropCap } });
      touch();
    },
    bibleExport: DEFAULT_BIBLE_EXPORT,
    setBibleExport: (next) => {
      if (JSON.stringify(next) === JSON.stringify(get().bibleExport)) return;
      set({ bibleExport: next });
      touch();
    },
    trash: [],
    trashNotice: null,
    clearTrashNotice: () => set({ trashNotice: null }),
    confirmChapter: null,
    askDeleteChapter: (id) => {
      if (get().plan.chapters?.some((c) => c.id === id)) set({ confirmChapter: id });
    },
    clearConfirmChapter: () => set({ confirmChapter: null }),
    restoreFromTrash: (id) => {
      const entry = get().trash.find((c) => c.id === id);
      if (!entry || get().nodes.some((n) => n.id === id)) return;
      record();
      const { nodes, edges, frames } = get();
      const full = get().screenplay;
      // Scène omise (#46) : son texte reprend la place de « OMIS », dans quelque épisode qu'elle soit.
      const omitted = !!full && !!entry.trashed.scene && omittedIndex(full, id) !== -1;
      // Série : sinon la scène revient à la fin de l'épisode ouvert.
      const out = restoreCard(entry, new Set(nodes.map((n) => n.id)), full ? (omitted ? full : episodeScript(full, get().currentEpisode)) : null);
      const screenplay = full && out.screenplay && !omitted ? withEpisodeScript(full, get().currentEpisode, out.screenplay) : out.screenplay;
      // Sa place d'avant si elle est libre, sinon la première place libre à côté.
      const width = entry.trashed.width ?? CARD_WIDTH;
      const spot = placeCard({ x: entry.trashed.x, y: entry.trashed.y }, occupied(nodes, frames), { width, height: CARD_SIZE.height });
      set({
        nodes: [...nodes, toNode(out.card, spot.x, spot.y, entry.trashed.width)],
        edges: [
          ...edges,
          ...out.links
            .filter((l) => !edges.some((e) => e.id === l.id))
            .map(({ fiche, ...l }) => ({ ...l, type: "floating", ...(fiche ? { data: { fiche } } : {}) })),
        ],
        screenplay,
        trash: get().trash.filter((c) => c.id !== id),
        focusId: id,
      });
      touch();
    },
    trashScreenplayScene: (start) => {
      const { screenplay, nodes } = get();
      const heading = screenplay?.elements[start];
      if (!screenplay || heading?.type !== "sceneHeading") return;
      if (heading.cardId && nodes.some((n) => n.id === heading.cardId)) return get().deleteCard(heading.cardId);
      // Scène sans carte : elle en reçoit une (comme toute scène écrite), qui part avec elle à la corbeille.
      record();
      const id = newId();
      const elements = screenplay.elements.slice();
      elements[start] = { ...heading, cardId: id };
      const spot = firstFreeCell(occupied(nodes));
      const card: CardData = { id, type: "scene", title: heading.text, html: "" };
      set(toTrash([id], { nodes: [...nodes, toNode(card, spot.x, spot.y)], edges: get().edges, screenplay: { ...screenplay, elements } }));
      touch();
    },
    omitScreenplayScene: (start) => {
      const { screenplay, nodes } = get();
      const heading = screenplay?.elements[start];
      if (!screenplay || !get().revisions.locked || heading?.type !== "sceneHeading" || isOmitted(heading)) return;
      record();
      // Scène sans carte : elle en reçoit une (comme toute scène écrite), qui part avec elle à la corbeille.
      let from = { nodes, edges: get().edges, screenplay };
      let id = heading.cardId && nodes.some((n) => n.id === heading.cardId) ? heading.cardId : "";
      if (!id) {
        id = newId();
        const elements = screenplay.elements.slice();
        elements[start] = { ...heading, cardId: id };
        const spot = firstFreeCell(occupied(nodes));
        const card: CardData = { id, type: "scene", title: heading.text, html: "" };
        from = { nodes: [...nodes, toNode(card, spot.x, spot.y)], edges: from.edges, screenplay: { ...screenplay, elements } };
      }
      // La carte part à la corbeille avec sa scène (en Fountain, comme `trashScreenplayScene`) ; à sa place,
      // l'en-tête omis garde son numéro. `toTrash` rend le scénario sans la scène : on prend celui de `omitScene`.
      const { screenplay: _without, ...rest } = toTrash([id], from);
      const omitted = omitScene(from.screenplay, start, id, getT().screenplay.omitted);
      set(rest);
      get().setScreenplay(omitted, true);
      touch();
    },
    purgeTrash: (id) => {
      const trash = id ? get().trash.filter((c) => c.id !== id) : [];
      if (trash.length === get().trash.length) return;
      record();
      set({ trash });
      touch();
    },
    restoreScene: (id) => {
      // Texte sans carte dont la carte est à la corbeille : elle revient telle qu'elle était.
      if (get().trash.some((c) => c.id === id)) return get().restoreFromTrash(id);
      if (get().nodes.some((n) => n.id === id) || !(id in get().manuscript)) return;
      record();
      const card: CardData = { id, type: "scene", title: "", html: "" };
      const spot = firstFreeCell(occupied());
      set({ nodes: [...get().nodes, toNode(card, spot.x, spot.y)] });
      touch();
    },
    plan: EMPTY_PLAN,
    setPlanTemplate: (template) => {
      const plan = setTemplate(get().plan, template);
      if (plan === get().plan) return;
      record();
      set({ plan });
      followStory();
      touch();
    },
    setCustomTemplate: (name, rows, episode) => {
      const { kind, screenplay, plan } = get();
      if (kind === "scenario") {
        if (!screenplay) return;
        // Série : gabarit de l'épisode choisi dans le séquencier (sinon de l'épisode ouvert), ses cases dans son
        // seul texte (### sous l'épisode).
        // Clés déjà prises dans tout le fichier (et par les aides gardées) : une case nouvelle n'en reprend jamais
        // une, même dans un autre épisode ; son aide et le nom du gabarit vont dans `plan.scriptBeats` (1.46.0).
        const used = [...screenplay.elements.flatMap((el) => (el.type === "section" ? [beatOf(el.text) ?? ""] : [])), ...Object.keys(get().plan.scriptBeats ?? {})];
        const beats = withKeys(rows, used);
        if (beats.length === 0) return;
        const keep = () => set({ plan: withScriptBeats(get().plan, { name: name.trim(), beats }) });
        const target = resolveEpisode(screenplay, episode ?? get().currentEpisode);
        if (target) {
          const next = withEpisodeTemplate(screenplay, target, (script) => applyCustom(script, { name, beats }, fromMap(rows, beats)));
          record();
          keep();
          if (next !== screenplay) get().setScreenplay(next, true);
          touch();
          return;
        }
        // Série : le gabarit est celui de l'épisode ouvert (ses sections), comme dans le séquencier.
        const script = episodeScript(screenplay, get().currentEpisode);
        const next = applyCustom(script, { name, beats }, fromMap(rows, beats));
        record();
        keep();
        if (next !== script) get().setScript(next, true);
        touch();
        return;
      }
      const used = [...Object.keys(plan.beats), ...(plan.custom?.beats.map((b) => b.key) ?? [])].filter(isCustomBeat);
      const custom: CustomTemplate = { name: name.trim(), beats: withKeys(rows, used) };
      if (custom.beats.length === 0) return;
      // Né du gabarit en place : chaque case nouvelle reprend les scènes de la case dont elle vient.
      const beatsOf = { ...plan.beats };
      for (const [old, key] of fromMap(rows, custom.beats)) if (plan.beats[old]?.length && !beatsOf[key]?.length) beatsOf[key] = [...plan.beats[old]];
      record();
      set({ plan: { ...plan, template: "perso", custom, beats: beatsOf } });
      followStory();
      touch();
    },
    placeInBeat: (id, beat, index) => {
      const { kind, screenplay } = get();
      if (kind !== "scenario") return get().placeInPlan(id, beat, index);
      if (!screenplay) return;
      // Série : la case est celle de l'épisode de la scène (chaque épisode a ses propres sections).
      const episode = episodeOfCard(screenplay, id) ?? get().currentEpisode;
      const script = episodeScript(screenplay, episode);
      const elements = placeSceneInBeat(script.elements, id, beat, index);
      if (elements === script.elements) return;
      get().setScript({ ...script, elements }, true, episode);
    },
    placeInPart: (id, key) => {
      const { screenplay } = get();
      if (!screenplay) return;
      const els = screenplay.elements;
      const part = structureOf(els).find((p) => p.key === key);
      const heading = els.findIndex((el) => el.type === "sceneHeading" && el.cardId === id);
      if (!part || heading < 0) return;
      const list = blocks(els);
      const from = list.findIndex((b) => b.start === heading);
      // Un acte qui a des séquences : la scène va après sa dernière séquence, sinon juste sous l'acte.
      const last = list.reduce((acc, b, i) => (b.kind === "section" && b.start >= part.at && b.start < part.end ? i : acc), -1);
      const elements = moveToSection(els, from, last);
      // Le canevas suit (setScreenplay voit que l'ordre des scènes a changé).
      if (elements !== els) get().setScreenplay({ ...screenplay, elements }, true);
    },
    placeInEpisode: (id, episode, index) => {
      const { screenplay } = get();
      if (!screenplay) return;
      const next = placeSceneInEpisode(screenplay, id, episode, index);
      // Le canevas suit (setScreenplay voit que la scène a changé d'épisode).
      if (next !== screenplay) get().setScreenplay(next, true);
    },
    placeInPlan: (id, beat, index) => {
      const plan = placeScene(get().plan, planScenes(get().nodes), id, beat, index);
      if (plan === get().plan) return;
      record();
      set({ plan });
      followStory();
      touch();
    },
    stepInPlan: (id, way) => {
      const plan = stepScene(get().plan, planScenes(get().nodes), id, way);
      if (plan === get().plan) return false;
      record();
      set({ plan });
      followStory();
      touch();
      return true;
    },
    moveBookScene: (id, target, side) => {
      const plan = moveSceneTo(get().plan, planScenes(get().nodes), id, target, side);
      if (plan === get().plan) return false;
      record();
      set({ plan });
      followStory();
      touch();
      return true;
    },
    stepBookScene: (id, way) => {
      const plan = stepSceneInBook(get().plan, planScenes(get().nodes), id, way);
      if (plan === get().plan) return false;
      record();
      set({ plan });
      followStory();
      touch();
      return true;
    },
    addBeatScene: (title, beat, episode) => {
      const { kind, screenplay } = get();
      if (kind !== "scenario" || !screenplay) return get().addPlanScene(title, beat);
      // Scénario : la carte, son en-tête à la fin de l'épisode visé, puis dans la case (une seule étape).
      record();
      const card: CardData = { id: newId(), type: "scene", title, html: "" };
      const spot = firstFreeCell(occupied());
      set({ nodes: [...get().nodes, toNode(card, spot.x, spot.y)] });
      const next = inEpisode(screenplay, episode === undefined ? get().currentEpisode : episode, (sp) => {
        const added = appendScene(sp, { id: card.id, title });
        return { ...added, elements: placeSceneInBeat(added.elements, card.id, beat) };
      });
      get().setScreenplay(next, true);
      touch();
      return card.id;
    },
    addPlanScene: (title, beat, chapterId) => {
      record();
      const card: CardData = { id: newId(), type: "scene", title, html: "" };
      const spot = firstFreeCell(occupied());
      const nodes = [...get().nodes, toNode(card, spot.x, spot.y)];
      let plan = placeScene(get().plan, planScenes(nodes), card.id, beat);
      // Sans chapitre précisé, la scène rejoint celui de la scène qui la précède dans le récit.
      let chapter = chapterId;
      if (chapter === undefined) {
        const order = planOrder(plan, planScenes(nodes));
        const before = order[order.indexOf(card.id) - 1];
        chapter = before ? (chapterOf(plan, before)?.id ?? null) : null;
      }
      if (chapter) plan = assignChapter(plan, card.id, chapter);
      set({ nodes, plan });
      touch();
      return card.id;
    },
    splitScene: (afterId, html) => {
      const { nodes, plan } = get();
      const after = nodes.find((n) => n.id === afterId);
      if (!after || after.data.type !== "scene") return null;
      record();
      const card: CardData = { id: newId(), type: "scene", title: "", html: "" };
      // Sur le canevas, juste sous la scène coupée : l'ordre par défaut (de haut en bas) reste juste.
      const [box] = boxes([after]);
      const spot = placeCard({ x: box.x, y: box.y + box.height + 24 }, occupied(nodes), { width: CARD_SIZE.width, height: CARD_SIZE.height });
      const next = [...nodes, toNode(card, spot.x, spot.y)];
      const ids = planScenes(next);
      const { beats } = arrange(plan, ids);
      const beat = beats.find((b) => b.ids.includes(afterId));
      let nextPlan = beat ? placeScene(plan, ids, card.id, beat.key, beat.ids.indexOf(afterId) + 1) : plan;
      const chapter = chapterOf(plan, afterId);
      if (chapter) nextPlan = assignChapter(nextPlan, card.id, chapter.id);
      const manuscript = { ...get().manuscript };
      if (!isBlank(html)) manuscript[card.id] = html;
      set({ nodes: next, plan: nextPlan, manuscript });
      touch();
      return card.id;
    },
    setSceneChoices: (id, lines) => {
      const html = get().manuscript[id];
      const next = withChoices(html, lines);
      if (next === (html ?? "")) return;
      record();
      const manuscript = { ...get().manuscript };
      if (next) manuscript[id] = next;
      else delete manuscript[id];
      set({ manuscript });
      touch();
    },
    addChoiceTo: (from, to, label = "") => {
      const { nodes, plan, manuscript } = get();
      const target = to === END_TARGET ? END_TARGET : interactiveSlugs(nodes, plan).get(to);
      if (!target) return;
      get().setSceneChoices(from, [...choicesIn(manuscript[from]), { kind: "choice", label: cleanLabel(label), target }]);
    },
    editChoiceAt: (from, index, next) => {
      get().setSceneChoices(from, editChoice(choicesIn(get().manuscript[from]), index, next));
    },
    setSceneEnding: (id, kind) => {
      const lines = choicesIn(get().manuscript[id]);
      const next = withEnding(lines, kind);
      if (next !== lines) get().setSceneChoices(id, next);
    },
    addSceneAfter: (from, at, label = "") => {
      const id = get().splitScene(from, "");
      if (!id) return null;
      // Sur le canevas (la carte des choix, lot 11), la suite se pose à droite de la scène d'où part le choix :
      // assez loin pour que la flèche et son texte se lisent. Une flèche lâchée dans le vide la pose là (plus bas).
      if (!at) {
        const source = get().nodes.find((n) => n.id === from);
        if (source) {
          const [box] = boxes([source]);
          at = { x: box.x + box.width + 240, y: box.y };
        }
      }
      const title = getT().interactive.map.newSceneTitle;
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, title } } : n)) });
      get().addChoiceTo(from, id, label);
      // Flèche lâchée dans le vide (canevas, lot 11) : la scène naît là, sans chevaucher une carte ni un cadre.
      if (at) {
        const others = get().nodes.filter((n) => n.id !== id);
        const spot = placeCard(at, occupied(others), { width: CARD_SIZE.width, height: CARD_SIZE.height });
        set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, position: spot } : n)) });
      }
      return id;
    },
    createFact: (label) => {
      const clean = cleanFactLabel(label);
      if (!clean) return null;
      const { nodes, plan, manuscript, metaKeep } = get();
      const scenes = interactiveScenes(nodes, plan);
      const slugs = new Set(sceneSlugs(scenes).values());
      const labels = readFactLabels(metaKeep);
      const known = storyFacts(manuscript, scenes.map((sc) => sc.id), slugs, labels);
      const same = known.find((f) => f.label.toLowerCase() === clean.toLowerCase());
      if (same) return same.name;
      const name = newFactName(clean, new Set([...slugs, ...known.map((f) => f.name)]));
      get().setFactLabel(name, clean);
      return name;
    },
    syncJunctions: () => {
      const s = get();
      if (s.screen !== "project" || isInteractiveMeta(s.metaKeep)) return;
      const approved = approvedJunctions(s.metaKeep);
      const next = withNewScenes(approved, junctionOrder(s.kind, s.nodes, s.plan, s.screenplay));
      if (next === approved) return;
      set({ metaKeep: { ...s.metaKeep, [TRANSITIONS_KEY]: next } });
    },
    approveJunctions: (list) => {
      const s = get();
      const approved = approvedJunctions(s.metaKeep);
      const next = approveJunctions(approved, list);
      if (approved !== null && next === approved) return;
      set({ metaKeep: { ...s.metaKeep, [TRANSITIONS_KEY]: next } });
      touch();
    },
    freezeSections: () => {
      const s = get();
      if (s.screen !== "project" || !isInteractiveMeta(s.metaKeep)) return;
      const next = withSections(s.metaKeep, projectSections(s));
      if (next === s.metaKeep) return;
      set({ metaKeep: next });
      touch();
    },
    setSectionNumber: (id, n) => {
      const s = get();
      const start = interactiveScenes(s.nodes, s.plan)[0]?.id;
      if (!start) return false;
      const next = setSectionNumber(projectSections(s), start, id, n);
      if (!next) return false;
      const meta = withSections(s.metaKeep, next);
      if (meta !== s.metaKeep) {
        set({ metaKeep: meta });
        touch();
      }
      return true;
    },
    toggleSectionLock: (id) => {
      const s = get();
      const meta = withSections(s.metaKeep, toggleSectionLock(projectSections(s), id));
      if (meta === s.metaKeep) return;
      set({ metaKeep: meta });
      touch();
    },
    renumberSections: () => {
      const s = get();
      const scenes = interactiveScenes(s.nodes, s.plan);
      const ids = scenes.map((x) => x.id);
      const links = targetsOf({ scenes, slugs: interactiveSlugs(s.nodes, s.plan), manuscript: s.manuscript });
      const { state, neighbours } = renumberSections(ids, projectSections(s), links, seedOf(ids));
      const meta = withSections(s.metaKeep, state);
      if (meta !== s.metaKeep) {
        set({ metaKeep: meta });
        touch();
      }
      return neighbours;
    },
    setWebPage: (patch) => {
      const metaKeep = get().metaKeep;
      const next = withWebPage(metaKeep, patch);
      if (next === metaKeep) return;
      set({ metaKeep: next });
      touch();
    },
    setGamebookPrefs: (patch) => {
      const metaKeep = get().metaKeep;
      const next = withGamebookPrefs(metaKeep, patch);
      if (next === metaKeep) return;
      set({ metaKeep: next });
      touch();
    },
    setFactLabel: (name, label) => {
      if (!isFactName(name)) return;
      const metaKeep = get().metaKeep;
      const labels = readFactLabels(metaKeep);
      const clean = label === null ? "" : cleanFactLabel(label);
      if ((labels[name] ?? "") === clean) return;
      if (clean) labels[name] = clean;
      else delete labels[name];
      const next = { ...metaKeep };
      if (Object.keys(labels).length) next[FACTS_KEY] = labels;
      else delete next[FACTS_KEY];
      set({ metaKeep: next });
      touch();
    },
    joinScenes: (fromId, intoId) => {
      const { nodes, manuscript, comments, kind, screenplay } = get();
      const from = nodes.find((n) => n.id === fromId);
      const into = nodes.find((n) => n.id === intoId);
      if (!from || !into || fromId === intoId || from.data.type !== "scene" || into.data.type !== "scene") return null;
      // Projet partagé (#131) : une scène réservée par un coauteur ne se fusionne pas.
      if (get().shared) {
        const held = heldByOthers(get().reservations, deviceId());
        if (held.has(fromId) || held.has(intoId)) return null;
      }
      // Scénario : le texte vit dans le Fountain ; la scène doit suivre l'autre (sinon la fusion la déplacerait).
      const merged = kind === "scenario" && screenplay ? mergeScreenplayScenes(screenplay.elements, fromId, intoId) : null;
      if (kind === "scenario" && screenplay && !merged) return null;
      const undo: Omit<MergeUndo, "step"> = {
        from: fromId,
        into: intoId,
        manuscript: { from: manuscript[fromId] ?? "", into: manuscript[intoId] ?? "" },
        comments: { from: comments[fromId], into: comments[intoId] },
      };
      record();
      if (merged && screenplay) set({ screenplay: { ...screenplay, elements: merged } });
      else {
        // Roman : le texte de la seconde scène suit celui de la première, son synopsis aussi.
        const moved = manuscript[fromId] ?? "";
        const next = { ...manuscript };
        delete next[fromId];
        if (!isBlank(moved)) next[intoId] = isBlank(manuscript[intoId]) ? moved : `${manuscript[intoId]}${moved}`;
        set({ manuscript: next });
        const synopsis = joinSynopses(into.data.fiche?.synopsis ?? "", from.data.fiche?.synopsis ?? "");
        if (synopsis !== (into.data.fiche?.synopsis ?? "")) get().setFiche(intoId, "synopsis", synopsis);
      }
      // Fils et commentaires rejoignent la scène qui reste ; la carte part à la corbeille (on peut la remettre).
      set({ edges: mergeEdges(get().edges, fromId, intoId), comments: mergeComments(get().comments, fromId, intoId) });
      set(toTrash([fromId], get()));
      // Une fusion n'est pas une suppression : pas de message « à la corbeille » ici (`mergeWithNext` a le sien).
      set({ trashNotice: null });
      // Une fusion ne fait rien relire (#120) : la scène qui suivait la scène fondue suit maintenant celle qui reste.
      const st = get();
      const after = junctionOrder(st.kind, st.nodes, st.plan, st.screenplay);
      const at = after.indexOf(intoId);
      if (at >= 0 && at + 1 < after.length) st.approveJunctions([{ prev: intoId, next: after[at + 1] }]);
      touch();
      return { ...undo, step: null };
    },
    nextMergeable: (id) => {
      const { kind, screenplay, nodes, plan } = get();
      if (kind === "scenario") {
        const els = screenplay?.elements ?? [];
        const i = headingOf(els, id);
        if (i < 0) return null;
        const next = els[sceneEnd(els, i)];
        const card = next?.type === "sceneHeading" && next.cardId ? nodes.find((n) => n.id === next.cardId) : undefined;
        return card && card.data.type === "scene" ? card.id : null;
      }
      const scenes = planScenes(nodes);
      const chapter = chapterOf(plan, id)?.id;
      return nextInStory(planOrder(plan, scenes), id, (next) => chapterOf(plan, next)?.id === chapter);
    },
    mergeWithNext: (id) => {
      const next = get().nextMergeable(id);
      if (!next) return null;
      const titles = { into: get().nodes.find((n) => n.id === id)?.data.title.trim() ?? "", from: get().nodes.find((n) => n.id === next)?.data.title.trim() ?? "" };
      const undo = get().joinScenes(next, id);
      if (!undo) return null;
      // L'étape d'historique n'est empilée qu'à la fin de l'action (transaction) : on la note juste après.
      queueMicrotask(() => (undo.step = get().past.at(-1) ?? null));
      set({ trashNotice: { count: 1, title: titles.from, at: Date.now(), merged: { into: titles.into, undo } } });
      return next;
    },
    undoMerge: (undo) => {
      const store = get();
      // La dernière étape est encore la fusion : on l'annule. Sinon (autre geste depuis, ou déjà annulée), seule la
      // fiche revient de la corbeille, si elle y est encore.
      if (undo.step && store.past.at(-1) === undo.step) store.undo();
      else if (store.trash.some((c) => c.id === undo.from)) store.restoreFromTrash(undo.from);
      else if (!store.nodes.some((n) => n.id === undo.from)) return;
      // Le manuscrit et les commentaires ne sont pas dans l'historique : on les remet nous-mêmes.
      if (get().kind !== "scenario") {
        get().setManuscriptText(undo.into, undo.manuscript.into);
        get().setManuscriptText(undo.from, undo.manuscript.from);
      }
      const comments = { ...get().comments };
      for (const [id, list] of [[undo.from, undo.comments.from], [undo.into, undo.comments.into]] as const) {
        if (list) comments[id] = list;
        else delete comments[id];
      }
      set({ comments, trashNotice: null });
      touch();
    },
    insertCardIntoScene: (cardId, sceneId, where) => {
      const { nodes, manuscript, comments, kind, screenplay } = get();
      const card = nodes.find((n) => n.id === cardId)?.data;
      const scene = nodes.find((n) => n.id === sceneId)?.data;
      if (!card || !scene || cardId === sceneId || !canInsertIntoScene(card.type) || scene.type !== "scene" || isBlank(card.html)) return null;
      // Mode Relecteur (#130) : le texte ne change pas. Projet partagé (#131) : une scène réservée par un coauteur non plus.
      if (!get().canInsertInto(sceneId)) return null;
      const elements = kind === "scenario" && screenplay ? insertScreenplayText(screenplay.elements, sceneId, card.html, where) : null;
      if (kind === "scenario" && !elements) return null;
      const undo: Omit<MergeUndo, "step"> = {
        from: cardId,
        into: sceneId,
        manuscript: { from: "", into: manuscript[sceneId] ?? "" },
        comments: { from: undefined, into: comments[sceneId] },
      };
      record();
      if (elements && screenplay) set({ screenplay: { ...screenplay, elements } });
      else get().setManuscriptText(sceneId, insertNovelText(manuscript[sceneId], card.html, where));
      // Les fils de la carte passent à la scène (sans doublon) ; la carte part à la corbeille (on peut la remettre).
      set({ edges: mergeEdges(get().edges, cardId, sceneId) });
      set(toTrash([cardId], get()));
      set({ trashNotice: null });
      touch();
      return { ...undo, step: null };
    },
    insertIntoScene: (cardId, sceneId, where) => {
      const into = get().nodes.find((n) => n.id === sceneId)?.data.title.trim() ?? "";
      const from = get().nodes.find((n) => n.id === cardId)?.data.title.trim() ?? "";
      const undo = get().insertCardIntoScene(cardId, sceneId, where);
      if (!undo) return false;
      queueMicrotask(() => (undo.step = get().past.at(-1) ?? null));
      set({ trashNotice: { count: 1, title: from, at: Date.now(), merged: { into, undo, inserted: true } } });
      return true;
    },
    insertCardId: null,
    openInsertIntoScene: (cardId) => set({ insertCardId: cardId, insertCaretScene: null, dialog: cardId ? "insert" : null, ...(cardId ? { expandedId: null, cardMenu: null } : {}) }),
    insertCaretScene: null,
    openInsertAtCaret: (sceneId) => set({ insertCaretScene: sceneId, insertCardId: null, dialog: "insert" }),
    canInsertInto: (sceneId) => !get().reviewer && !(get().shared && heldByOthers(get().reservations, deviceId()).has(sceneId)),
    absorbCard: (cardId, sceneId, before) => {
      const { nodes, comments } = get();
      const card = nodes.find((n) => n.id === cardId)?.data;
      const scene = nodes.find((n) => n.id === sceneId)?.data;
      if (!card || !scene || cardId === sceneId || scene.type !== "scene") return false;
      const undo: MergeUndo = { from: cardId, into: sceneId, step: null, manuscript: { from: "", into: before }, comments: { from: undefined, into: comments[sceneId] } };
      record();
      set({ edges: mergeEdges(get().edges, cardId, sceneId) });
      set(toTrash([cardId], get()));
      queueMicrotask(() => (undo.step = get().past.at(-1) ?? null));
      set({ trashNotice: { count: 1, title: card.title.trim(), at: Date.now(), merged: { into: scene.title.trim(), undo, inserted: true } } });
      touch();
      return true;
    },
    startChapterAt: (sceneId) => {
      const id = newId();
      const plan = startChapter(get().plan, planOrder(get().plan, planScenes(get().nodes)), sceneId, id);
      if (plan === get().plan) return null;
      record();
      set({ plan });
      followStory();
      touch();
      return id;
    },
    setSceneChapter: (sceneId, chapterId) => {
      const plan = assignChapter(get().plan, sceneId, chapterId);
      if (plan === get().plan) return;
      record();
      set({ plan });
      followStory();
      touch();
    },
    renamePlanChapter: (id, title) => {
      const plan = renameChapter(get().plan, id, title);
      if (plan === get().plan) return;
      record(`chapter:${id}:title`);
      set({ plan });
      touch();
    },
    movePlanChapter: (id, before) => {
      const plan = moveChapter(get().plan, planScenes(get().nodes), id, before);
      if (plan === get().plan) return;
      record();
      set({ plan });
      followStory();
      touch();
    },
    deletePlanChapter: (id) => {
      const plan = removeChapter(get().plan, planOrder(get().plan, planScenes(get().nodes)), id);
      if (plan === get().plan) return;
      record();
      set({ plan });
      followStory();
      touch();
    },
    refitStory: () => {
      const { nodes, frames } = get();
      const story = frames.filter((f) => !f.data.locked && (f.data.season || f.data.episode || f.data.beat)).map(frameBox);
      if (story.length === 0) return;
      const sizes = boxes(nodes);
      // Les scènes seulement : elles sont rangées par le récit ; une autre carte posée à cheval sur un cadre est à l'auteur.
      const spills = sizes.some((b, i) => {
        if (nodes[i].data.type !== "scene") return false;
        const cx = b.x + b.width / 2;
        // Le plus petit cadre du récit qui contient le haut de la carte (son centre peut déjà en être sorti) :
        // celui où elle est rangée.
        const cy = b.y + Math.min(24, b.height / 2);
        const home = story.filter((f) => insideBox(cx, cy, f)).sort((a, c) => a.width * a.height - c.width * c.height)[0];
        return !!home && (b.y + b.height > home.y + home.height + 1 || b.x + b.width > home.x + home.width + 1);
      });
      if (spills) arrangeCanvas(() => {});
    },
    organizeCanvas: () => {
      // « Organiser » range tout le projet : le filtre et la mise en avant s'effacent d'abord.
      set({ filter: NO_FILTER, spotlightId: null });
      // Une seule étape d'historique : Ctrl/Cmd+Z remet le canevas tel qu'il était.
      arrangeCanvas(() => record());
      set({ view: "toile", fitRequest: Date.now() });
    },
    paper: "letter",
    paperChosen: false,
    setPaper: (paper) => {
      set({ paper, paperChosen: true });
      touch();
    },
    sceneNumbers: false,
    setSceneNumbers: (sceneNumbers) => {
      set({ sceneNumbers });
      touch();
    },
    underlineHeadings: false,
    setUnderlineHeadings: (underlineHeadings) => {
      set({ underlineHeadings });
      touch();
    },
    shared: false,
    setShared: (shared) => {
      if (get().shared === shared || imposedReview()) return;
      // Partagé : plusieurs personnes l'ouvrent en écriture, la lecture seule d'un projet ouvert ailleurs tombe ;
      // cet appareil s'inscrit dans auteurs/ pour que les autres voient avec qui le projet est partagé.
      set({ shared, ...(shared ? { lockedBy: null, authors: withAuthorPresent(get().authors, me()) } : {}) });
      touch();
    },
    hideWires: false,
    setHideWires: (hideWires) => {
      // Masquer de nouveau repart de zéro : aucune carte n'a ses fils rallumés.
      set({ hideWires, wiresShown: [] });
      touch();
    },
    setupFocus: null,
    focusSetups: (id) => {
      if (get().setupFocus !== id) set({ setupFocus: id });
    },
    wiresShown: [],
    toggleCardWires: (id) => {
      const shown = get().wiresShown;
      set({ wiresShown: shown.includes(id) ? shown.filter((x) => x !== id) : [...shown, id] });
    },
    clearCardWires: () => {
      if (get().wiresShown.length > 0) set({ wiresShown: [] });
    },
    markdownCopies: true,
    setMarkdownCopies: (markdownCopies) => {
      set({ markdownCopies });
      touch();
    },
    focusMode: false,
    setFocusMode: (focusMode) => set({ focusMode }),
    nodes: [],
    edges: [],
    screenplay: null,
    savedScreenplay: null,
    currentEpisode: null,
    exportPart: null,
    setExportPart: (part) => set({ exportPart: part }),
    openEpisode: (id) => set({ currentEpisode: resolveEpisode(get().screenplay, id) }),
    setScript: (script, undoable = false, episode) => {
      const full = get().screenplay;
      // L'éditeur montrait un épisode qui n'existe plus (retiré dans le séquencier, son texte a rejoint l'épisode
      // d'avant) : rien n'est écrit, sinon ce texte-là remplacerait tout le scénario.
      if (episode && full && !resolveEpisode(full, episode)) return;
      get().setScreenplay(full ? withEpisodeScript(full, episode === undefined ? get().currentEpisode : episode, script) : script, undoable);
    },
    addSeriesEpisode: (season) => {
      const full = get().screenplay;
      if (!full || get().kind !== "scenario") return null;
      const id = newId();
      const n = seriesOf(full.elements).filter((s) => s.id !== null).length;
      const next = addEpisode(full, id, "", { season, seasonId: newId(), seasonTitle: fmt(getT().season.seasonDefault, { n: n + 1 }) });
      get().setScreenplay(next, true);
      return id;
    },
    addSeriesSeason: () => {
      const full = get().screenplay;
      if (!full || get().kind !== "scenario") return null;
      const id = newId();
      const n = seriesOf(full.elements).filter((s) => s.id !== null).length;
      get().setScreenplay(addSeason(full, id, fmt(getT().season.seasonDefault, { n: n + 1 })), true);
      return id;
    },
    renameSeriesPart: (id, title) => {
      const full = get().screenplay;
      const next = full ? renameSeriesPart(full, id, title) : full;
      if (next && next !== full) get().setScreenplay(next, true);
    },
    setEpisodeSynopsis: (id, text) => {
      const full = get().screenplay;
      const next = full ? setEpisodeSynopsis(full, id, text) : full;
      if (next && next !== full) get().setScreenplay(next, true);
    },
    moveSeriesPart: (id, way) => {
      const full = get().screenplay;
      const next = full ? moveSeriesPart(full, id, way) : full;
      if (next && next !== full) get().setScreenplay(next, true);
    },
    removeSeriesPart: (id) => {
      const full = get().screenplay;
      const next = full ? removeSeriesPart(full, id) : full;
      if (!next || next === full) return;
      get().setScreenplay(next, true);
      if (get().currentEpisode === id) set({ currentEpisode: null });
    },
    setSceneText: (cardId, body) => {
      if (get().shared && heldByOthers(get().reservations, deviceId()).has(cardId)) return null;
      const { screenplay } = get();
      if (!screenplay) return null;
      const at = headingOf(screenplay.elements, cardId);
      const elements = setSceneBody(screenplay.elements, at, body);
      if (elements === screenplay.elements) return screenplay;
      // Comme l'éditeur de la vue Scénario : son propre historique, celui du canevas repart de zéro.
      const next = { ...screenplay, elements };
      get().setScreenplay(next);
      return next;
    },
    setCardSceneSynopsis: (cardId, text) => {
      const { screenplay } = get();
      if (!screenplay) return;
      const elements = setSceneSynopsis(screenplay.elements, headingOf(screenplay.elements, cardId), text);
      if (elements !== screenplay.elements) get().setScreenplay({ ...screenplay, elements }, true);
    },
    setScreenplay: (screenplay, undoable = false) => {
      // Mode Relecteur (#130) : seuls les commentaires changent dans le texte (une suggestion n'est jamais appliquée ici).
      if (get().reviewer && !sameButComments(get().screenplay, screenplay)) return;
      if (undoable) record();
      else forgetHistory();
      const before = get().screenplay;
      // Passe de révision ouverte : une modification venue d'ailleurs que de l'éditeur (séquencier, liste des
      // scènes, carte agrandie) marque aussi ce qu'elle change. L'éditeur marque lui-même pendant la frappe.
      const pass = get().revisions.current;
      if (undoable && pass !== null && before) {
        const elements = markChanged(before.elements, screenplay.elements, pass);
        if (elements !== screenplay.elements) screenplay = { ...screenplay, elements };
      }
      // Pages verrouillées : une scène nouvelle prend le numéro de la précédente suivi d'une lettre (12A).
      if (get().revisions.locked) {
        const elements = assignSceneNumbers(screenplay.elements);
        if (elements !== screenplay.elements) screenplay = { ...screenplay, elements };
      }
      // Mots écrits aujourd'hui : comme pour le manuscrit, le total du jour suit la différence de mots du scénario.
      const day = dayKey(new Date());
      const { progress } = get();
      const totalAfter = screenplayWords(screenplay);
      const totalBefore = progress[day]?.end ?? (before ? screenplayWords(before) : totalAfter);
      set({ screenplay, nodes: headedNodes(get().nodes, screenplay), progress: recordProgress(progress, day, totalBefore, totalAfter), sessionStart: get().sessionStart ?? totalBefore });
      // Scènes déplacées (séquencier, liste des scènes) : le canevas suit l'ordre du fichier.
      // Série : une scène qui change d'épisode, un épisode déplacé ou renommé comptent aussi (titres des cadres).
      const order = (sp: Screenplay | null) =>
        sp
          ? sp.elements
              .flatMap((el) =>
                el.type === "sceneHeading" ? [el.cardId ?? ""] : seriesMarkOf(el) || structureMark(el) || (el.type === "section" && beatOf(el.text)) ? [`|${el.text}`] : [],
              )
              .join(" ")
          : "";
      if (before && order(before) !== order(screenplay)) {
        if (undoable) followStory();
        // Frappe dans l'éditeur : une scène écrite à l'instant (sa carte vient de naître, adopt.ts) ou une section
        // ajoutée rejoint son cadre, si le canevas est rangé par saison, épisode ou case. Sinon rien ne bouge :
        // le canevas de l'auteur n'est jamais réordonné pendant qu'il écrit.
        else if (get().frames.some((f) => !f.data.locked && (f.data.season || f.data.episode || f.data.beat))) arrangeCanvas(() => {});
      }
      touch();
    },
    setTitlePageField: (field, value) => {
      const { screenplay: full, title, currentEpisode } = get();
      if (!full) return null;
      // Série : la page de titre de l'épisode ouvert.
      const screenplay = episodeScript(full, currentEpisode);
      const before = readTitleField(screenplay.titlePage, field);
      let titlePage = writeTitleField(screenplay.titlePage, field, value);
      if (titlePage === screenplay.titlePage) return screenplay;
      // Premier nom d'auteur : la mention « Écrit par » se pose toute seule (on peut la changer ou l'effacer).
      if (field === "author" && !before && !readTitleField(titlePage, "credit")) {
        titlePage = writeTitleField(titlePage, "credit", getT().screenplay.titlePage.creditDefault);
      }
      // Le nom tapé ici reste dans le projet : le profil de l'appareil ne se change que dans « Toi, l'auteur »
      // (1.7.3 : recopié à chaque frappe, il laissait une lettre dans le nom de plume).
      const next = { ...screenplay, titlePage };
      const renamed = field === "title" && before.trim() === title.trim() && readTitleField(titlePage, "title") !== "";
      forgetHistory();
      const merged = withEpisodeScript(full, currentEpisode, next);
      set(renamed ? { screenplay: merged, title: readTitleField(titlePage, "title") } : { screenplay: merged });
      touch();
      return next;
    },
    past: [],
    future: [],
    undo: () => {
      flushPendingEdits();
      restore("past");
    },
    redo: () => {
      flushPendingEdits();
      restore("future");
    },
    revealCard: (id) => {
      if (!get().nodes.some((n) => n.id === id)) return;
      // Carte masquée par le filtre du canevas : le filtre est retiré, sinon la vue se centrerait sur du vide.
      const hidden = hiddenCards(get().nodes.map((n) => n.data), get().edges, get().filter).has(id);
      // La carte est mise en avant (les autres s'estompent) jusqu'au prochain clic sur le fond ou Échap.
      set({ view: "toile", focusId: id, spotlightId: id, nodes: get().nodes.map((n) => ({ ...n, selected: n.id === id })), ...(hidden ? { filter: NO_FILTER } : {}) });
    },
    view: "toile",
    focusId: null,
    pendingFocusId: null,
    clearPendingFocus: () => set({ pendingFocusId: null }),
    status: "enregistre",
    loaded: false,
    screen: "home",
    projects: [],
    hiddenProjects: [],
    homeNotice: false,

    start: async () => {
      await refreshProjects();
      set({ loaded: true, screen: "home" });
      // Page rechargée après un plantage de WebKit (#215) : le projet ouvert est rouvert là où l'on en était.
      const id = await takeProjectToResume();
      if (id && [...get().projects, ...get().hiddenProjects].some((p) => p.id === id)) await get().resumeProject(id);
    },

    openProject: async (id) => {
      storage.select(id);
      set({ openFailed: false, openError: null, homeNotice: false });
      const entry = get().projects.find((p) => p.id === id);
      startLoad(entry?.title || entry?.name || "");
      try {
        // Un accroc passager (fichier iCloud en cours d'arrivée sur l'iPhone) : une seconde lecture un peu plus tard
        // suffit souvent, comme relancer l'app (novembre 2026).
        const files = await storage.readAll().catch(async (err) => {
          console.error(err);
          await new Promise((resolve) => setTimeout(resolve, OPEN_RETRY_MS));
          return storage.readAll();
        });
        // Dossier vidé ou déplacé depuis la dernière fois : on reste à l'accueil, avec un message.
        if (!files || !(await openRead(files))) set({ homeNotice: true });
        else {
          // Déjà ouvert sur un autre appareil : lecture seule, avec un bandeau pour reprendre la main.
          // Projet partagé (#131) : plusieurs auteurs l'ouvrent en écriture, la fusion à trois fait le reste.
          const other = get().shared ? null : await otherHolder();
          if (other) set({ lockedBy: other.who ? fmt(getT().app.lockedWho, { device: other.name, who: other.who }) : other.name });
          else {
            set({ lockedBy: null });
            await claimLock();
          }
          // Projet partagé (#135) : « Camille a modifié 3 scènes depuis ta dernière visite ».
          set({ seen: null, changesNotice: false });
          await refreshSeen(true);
        }
      } catch (err) {
        console.error(err);
        storage.forget();
        set({ openFailed: true, openError: { kind: classifyOpenError(err), id } });
      } finally {
        endLoad();
      }
    },

    resumeProject: async (id) => {
      const spot = readSpot(id);
      await get().openProject(id);
      if (!spot || get().screen !== "project" || storage.current?.() !== id) return;
      const st = get();
      // La scène gardée existe-t-elle encore (supprimée, ou texte changé sur un autre appareil) ?
      const scene = spot.scene;
      const elements = st.screenplay?.elements ?? [];
      const known =
        !!scene &&
        (scene.startsWith(SCENE_AT)
          ? st.kind === "scenario" && Number(scene.slice(SCENE_AT.length)) < elements.length
          : st.nodes.some((n) => n.id === scene && n.data.type === "scene"));
      // Sur téléphone, toutes les vues existent ; l'ancienne vue Carnet est le canevas (shownView).
      if (spot.view === "manuscrit" && known) st.openInManuscript(scene!, undefined, { el: spot.el, offset: spot.offset ?? 0 });
      else if (spot.view !== "toile") st.setView(spot.view);
    },

    createProject: async ({ title, kind, interactive }) => {
      if (!(await storage.create(title))) return;
      // L'emplacement choisi contient déjà un projet : on l'ouvre, on ne l'écrase pas.
      const existing = await storage.readAll().catch(() => null);
      if (existing && (await openRead(existing))) return;
      void claimLock();
      const { state } = openProject({ meta: { version: 1, title, kind: interactive ? "roman" : kind, layout: [], links: [], ...(interactive ? interactiveMeta() : {}) }, cards: [], screenplay: null });
      set({
        ...state,
        lastFiles: {},
        conflicts: [],
        saveError: null,
        spotlightId: null,
        charFilter: null,
        threadFilter: null,
        wiresShown: [],
        setupFocus: null,
        filter: NO_FILTER,
        expandedId: null,
        versionsFor: null,
        commentFocus: null,
        cardMenu: null,
        retroInvite: false,
        scrivenerReport: null,
        storyReport: null,
        notesReport: 0,
        screen: "project",
        view: "toile",
        focusId: null,
        openFailed: false,
        openError: null,
        homeNotice: false,
        status: "modifie",
      });
      await get().save();
    },

    importNotice: null,
    chooseCloudFolder: async () => {
      set({ importNotice: null, homeNotice: false, openFailed: false, openError: null });
      if (await storage.cloud?.pick()) await refreshProjects();
    },
    gatherStrayProjects: async () => {
      await storage.gatherStray?.().catch(() => 0);
      await refreshProjects();
    },
    leaveCloudFolder: async () => {
      storage.cloud?.clear();
      await refreshProjects();
    },
    setIcloud: async (on) => {
      await storage.icloud?.set(on);
      await refreshProjects();
    },
    openExample: async (entry) => {
      set({ importNotice: null, homeNotice: false, openFailed: false, openError: null });
      useExamples.setState({ busy: { id: entry.id, share: 0 }, error: null });
      let data: Uint8Array;
      try {
        data = await downloadExample(entry, (share) => useExamples.setState({ busy: { id: entry.id, share } }));
      } catch (err) {
        useExamples.setState({ busy: null, error: { id: entry.id, reason: err instanceof ExampleError ? err.reason : "network" } });
        return;
      }
      useExamples.setState({ busy: null });
      try {
        await importZipData(data);
      } catch (err) {
        console.error(err);
        storage.forget();
        set({ openFailed: true, openError: null });
      }
    },

    importFile: async (given) => {
      set({ importNotice: null, homeNotice: false, openFailed: false, openError: null });
      const t = getT();
      let file: { name: string; data: Uint8Array } | null = given ?? null;
      if (!file) {
        try {
          // Un seul bouton : manuscrit, scénario, projet MondoWrite (.zip) ou projet Scrivener (.scriv sur le disque).
          // pickFile rend null quand l'auteur annule ; pickImport, undefined (null : format inconnu).
          const interactive = interactiveOffered(useSettings.getState().experimental);
          const extensions = importExtensions(interactive);
          const picked = storage.pickImport ? await storage.pickImport(t.home.fountainFiles, extensions) : ((await storage.pickFile(t.home.fountainFiles, extensions)) ?? undefined);
          if (picked === undefined) return;
          if (picked && "scrivener" in picked) {
            const { scrivenerFolders } = await import("./import/scrivener");
            set({ scrivenerChoice: { source: picked.scrivener, folders: scrivenerFolders(picked.scrivener.binder) } });
            return;
          }
          if (!picked) {
            set({ importNotice: "empty" });
            return;
          }
          file = picked;
        } catch (err) {
          console.error(err);
          set({ importNotice: noticeFor(err) });
          return;
        }
      }
      if (!file) return;
      let failure: unknown = null;
      const outcome = await importFromFile(file, {
        fileName: file.name,
        locale: useSettings.getState().lang,
        linkLabel: t.screenplay.linkSetIn,
        newId,
        ...(interactiveOffered(useSettings.getState().experimental) ? { interactive: { opening: t.interactive.import.opening } } : {}),
      }).catch((err) => {
        console.error(err);
        failure = err;
        return null;
      });
      // Un .zip qui n'est pas un projet Scrivener : un projet MondoWrite exporté, ouvert comme tel.
      if (outcome === "project-zip") {
        try {
          await importZipData(file.data);
        } catch (err) {
          console.error(err);
          storage.forget();
          set({ openFailed: true, openError: null });
        }
        return;
      }
      if (!outcome) {
        set({ importNotice: noticeFor(failure) });
        return;
      }
      if ("scrivener" in outcome) {
        // Projet Scrivener : l'auteur choisit d'abord les dossiers à reprendre.
        const { scrivenerFolders } = await import("./import/scrivener");
        set({ scrivenerChoice: { source: outcome.scrivener, folders: scrivenerFolders(outcome.scrivener.binder) } });
        return;
      }
      await finishImport(outcome.project, outcome.medias, null, [], outcome.story ?? null, outcome.notes ?? 0);
    },

    tryExample: async () => {
      // Créé d'office, sans dialogue : dossier cloud ou iCloud s'il y en a un, sinon Documents/MondoWrite (ordinateur).
      if (!(await storage.create(getT().demo.title, { auto: true }))) return;
      // Les gravures du conte, avant l'ouverture : les cartes les trouvent aussitôt dans medias/.
      // Un échec (quota du navigateur) laisse seulement les cartes sans image.
      try {
        const { demoMedia } = await import("./demoMedia");
        for (const [name, data] of demoMedia()) await storage.writeMedia(name, data);
      } catch (err) {
        console.error(err);
      }
      await get().load();
      if (get().screen === "project" && get().status === "modifie") await get().save();
      // Le projet d'exemple s'ouvre sur la visite guidée : c'est là qu'on découvre l'app. Pas sur téléphone :
      // elle passe par le canevas et le Plan, que le téléphone n'a pas.
      if (get().screen === "project" && !isPhone()) get().setTour(0);
    },
    tryStoryExample: async () => {
      // Les fichiers du projet (cosmos.json, cartes/, manuscrit/), chargés à la demande : hors du paquet de démarrage.
      // Anglais quand l'interface l'est, sinon français (seules ces deux langues ont l'exemple).
      const { puitsExample } = await import("./interactive/example");
      const example = await puitsExample(useSettings.getState().lang);
      if (!(await storage.create(example.title, { auto: true }))) return;
      // Créé d'office : un dossier qui contiendrait déjà un projet n'est jamais écrasé.
      if (await storage.readAll().catch(() => null)) {
        storage.forget();
        set({ importNotice: "taken" });
        return;
      }
      await storage.write(example.files, []);
      // Les gravures, avant l'ouverture : scènes et fiches les trouvent aussitôt dans medias/. Un échec (quota du
      // navigateur) laisse seulement l'exemple sans images.
      try {
        const { puitsMedia } = await import("./interactive/exampleMedia");
        for (const [name, data] of puitsMedia()) await storage.writeMedia(name, data);
      } catch (err) {
        // Le navigateur (démonstration) garde les images dans localStorage, limité à quelques Mo : les premières seulement.
        console.warn(err);
      }
      await get().load();
      if (get().screen !== "project") return;
      set({ view: "toile" });
      if (!isPhone()) get().setTour(0);
    },
    tour: null,
    setTour: (tour) => set({ tour }),

    closeProject: async (force = false) => {
      flushPendingEdits();
      // Où l'on en est (#27) : relevé avant de quitter, la vue d'écriture est encore là pour dire son curseur.
      captureSpot(storage.current?.(), get().view);
      if (!force) {
        // On retente aussi après un échec : la cause a pu disparaître (disque rebranché).
        if (get().status !== "enregistre") await get().save();
        // Toujours en échec : le projet reste à l'écran, un message propose de réessayer ou de quitter quand même.
        if (get().status === "erreur") return;
      }
      // Projet partagé : la main sur la structure est rendue, et le disque le dit aux coauteurs.
      const released = withRelease(get().structure, deviceId());
      if (released !== get().structure && !force && get().lockedBy === null) {
        set({ structure: released, status: "modifie" });
        await get().save();
      }
      await releaseLock(get().lockedBy === null);
      await refreshProjects();
      set({ screen: "home", focusMode: false, lockedBy: null });
    },

    lockedBy: null,
    takeOver: async () => {
      try {
        const files = await storage.readAll();
        if (files) await openRead(files);
      } catch (err) {
        console.error(err);
        return;
      }
      set({ lockedBy: null });
      await claimLock();
    },

    hideProject: async (id) => {
      hideProject(id);
      await refreshProjects();
    },
    showProject: async (id) => {
      showProject(id);
      await refreshProjects();
    },
    deleteProject: async (id) => {
      let ok = true;
      try {
        await storage.deleteProject?.(id);
        showProject(id);
        forgetSpot(id);
      } catch (err) {
        console.error(err);
        ok = false;
      }
      await refreshProjects();
      return ok;
    },
    openFailed: false,
    openError: null,
    dismissOpenFailed: () => set({ openFailed: false, openError: null }),
    lastFiles: {},

    frames: [],
    addFrame: (center) => {
      record();
      const chosen = get().nodes.filter((n) => n.selected);
      let frame: Frame;
      if (chosen.length > 0) {
        // Autour des cartes sélectionnées.
        const around = boxes(chosen);
        const left = Math.min(...around.map((b) => b.x)) - FRAME_PADDING.side;
        const top = Math.min(...around.map((b) => b.y)) - FRAME_PADDING.top;
        const right = Math.max(...around.map((b) => b.x + b.width)) + FRAME_PADDING.side;
        const bottom = Math.max(...around.map((b) => b.y + b.height)) + FRAME_PADDING.bottom;
        frame = { id: newId(), title: "", x: left, y: top, width: right - left, height: bottom - top };
      } else {
        // Sans sélection : un cadre vide, dans un espace libre près du centre de la vue (jamais sur des cartes ni un autre cadre).
        const spot = placeFrame({ x: Math.round(center.x - FRAME_SIZE.width / 2), y: Math.round(center.y - FRAME_SIZE.height / 2) }, occupied(), FRAME_SIZE);
        frame = { id: newId(), title: "", x: spot.x, y: spot.y, ...FRAME_SIZE };
      }
      set({ frames: [...get().frames.map((f) => ({ ...f, selected: false })), { ...toFrameNode(frame), selected: true }] });
      touch();
      return frame.id;
    },
    updateFrame: (id, patch) => {
      record(`frame:${id}:title`);
      set({ frames: get().frames.map((f) => (f.id === id ? { ...f, data: { ...f.data, ...patch } } : f)) });
      touch();
    },
    toggleFrameLock: (id) => {
      const frame = get().frames.find((f) => f.id === id);
      if (!frame) return;
      record();
      const locked = !frame.data.locked;
      const { locked: _old, ...rest } = frame.data;
      set({
        frames: get().frames.map((f) => (f.id === id ? { ...f, ...lockProps(locked), data: locked ? { ...rest, locked: true } : rest } : f)),
      });
      touch();
    },
    deleteFrame: (id) => {
      if (get().frames.find((f) => f.id === id)?.data.locked) return;
      record();
      set({ frames: get().frames.filter((f) => f.id !== id) });
      touch();
    },
    onNodesChange: (incoming) => {
      // Une carte tenue par un cadre verrouillé ne bouge pas (glisser, sélection multiple, flèches du clavier).
      const held = heldCardIds(get().nodes, get().frames);
      const changes = held.size > 0 ? incoming.filter((c) => !(c.type === "position" && held.has(c.id))) : incoming;
      if (changes.length === 0) return;
      const frameIds = new Set(get().frames.map((f) => f.id));
      const isFrame = (c: NodeChange<CardNode | FrameNode>) => "id" in c && frameIds.has(c.id);
      const frameChanges = changes.filter(isFrame) as NodeChange<FrameNode>[];
      const cardChanges = changes.filter((c) => !isFrame(c)) as NodeChange<CardNode>[];

      // Sélection et mesure ne modifient pas le projet, et n'entrent pas dans l'historique.
      const removed = cardChanges.filter((c) => c.type === "remove").map((c) => c.id);
      const widened = new Map<string, number>();
      for (const c of cardChanges) {
        if (c.type === "dimensions" && c.resizing !== undefined && c.dimensions) widened.set(c.id, c.dimensions.width);
      }
      const resized = widened.size > 0 || frameChanges.some((c) => c.type === "dimensions" && c.resizing !== undefined);
      // Une simple mesure (React Flow mesure chaque carte à l'ouverture et quand une image arrive) n'écrit rien :
      // seule la largeur choisie à la main est enregistrée. Avant, un projet tout juste ouvert passait « modifié ».
      const changed = resized || changes.some((c) => c.type === "position" || c.type === "remove");
      // Suppr au clavier : React Flow retire d'abord les fils des cartes (onEdgesChange), puis les cartes. Les fils
      // qu'il vient de retirer reviennent avec elles dans la corbeille, et le tout ne fait qu'une étape d'historique.
      const justCut = removed.length > 0 ? edgesCut : null;
      edgesCut = null;
      if (changes.some((c) => c.type === "remove")) {
        if (!justCut) record();
      } else if (resized) record("resize");
      else if (changes.some((c) => c.type === "position")) record("move");

      // Un cadre qu'on déplace emmène les cartes qu'il contient (leur centre est dedans).
      // Pas quand on le redimensionne par le haut ou la gauche : sa position change, pas son contenu.
      let nodes = get().nodes;
      const frames = get().frames;
      const carried = new Map<string, { x: number; y: number }>();
      for (const change of frameChanges) {
        if (change.type !== "position" || !change.position) continue;
        if (frameChanges.some((c) => c.type === "dimensions" && c.id === change.id)) continue;
        const frame = get().frames.find((f) => f.id === change.id);
        if (!frame) continue;
        const box = frameBox(frame);
        const dx = change.position.x - box.x;
        const dy = change.position.y - box.y;
        if (dx === 0 && dy === 0) continue;
        nodes = nodes.map((n) => {
          const [card] = boxes([n]);
          const cx = card.x + card.width / 2;
          const cy = card.y + card.height / 2;
          const inside = cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height;
          return inside ? { ...n, position: { x: n.position.x + dx, y: n.position.y + dy } } : n;
        });
        // Et les cadres qu'il contient entièrement (un chapitre dans une case du gabarit).
        for (const inner of frames) {
          if (inner.id === frame.id || frameChanges.some((c) => "id" in c && c.id === inner.id)) continue;
          const b = frameBox(inner);
          if (b.x >= box.x && b.y >= box.y && b.x + b.width <= box.x + box.width && b.y + b.height <= box.y + box.height) {
            carried.set(inner.id, { x: b.x + dx, y: b.y + dy });
          }
        }
      }

      // Carte supprimée au clavier (Suppr) : même règle que le bouton ×, elle part à la corbeille.
      let trashed = removed.length > 0 ? toTrash(removed, { nodes, edges: justCut ?? get().edges, screenplay: get().screenplay }) : null;
      if (trashed && justCut) {
        // Un fil choisi à part (sans lien avec les cartes retirées) reste retiré.
        const kept = new Set(get().edges.map((e) => e.id));
        const gone = new Set(removed);
        trashed = { ...trashed, edges: trashed.edges.filter((e) => kept.has(e.id) || gone.has(e.source) || gone.has(e.target)) };
      }
      const { screenplay } = trashed ?? get();
      let nextNodes = applyNodeChanges(
        cardChanges.filter((c) => c.type !== "remove"),
        trashed ? trashed.nodes : nodes,
      );
      // Carnet : une carte posée à la main sur le canevas a trouvé sa place, elle quitte « À ranger ».
      const placed = new Set(cardChanges.flatMap((c) => (c.type === "position" && c.dragging === false ? [c.id] : [])));
      if (placed.size > 0) nextNodes = fileCards(nextNodes, placed);
      // Carte élargie par son bord : seule la largeur est retenue, la hauteur suit toujours le contenu.
      if (widened.size > 0) {
        nextNodes = nextNodes.map((n) => {
          const width = widened.get(n.id);
          if (width === undefined) return n;
          const { width: _w, height: _h, ...rest } = n;
          return { ...rest, style: { ...n.style, width: clampCardWidth(width) } };
        });
      }
      let nextFrames = frameChanges.length > 0 ? applyNodeChanges(frameChanges, frames) : frames;
      if (carried.size > 0) nextFrames = nextFrames.map((f) => (carried.has(f.id) ? { ...f, position: carried.get(f.id)! } : f));
      set({ nodes: nextNodes, frames: nextFrames, screenplay, ...(trashed ? { edges: trashed.edges, trash: trashed.trash, trashNotice: trashed.trashNotice, manuscript: trashed.manuscript, spotlightId: trashed.spotlightId } : {}) });
      if (changed) touch();
      // Une scène déposée dans le cadre d'une case du gabarit y est rangée, à la place où on l'a lâchée.
      if (placed.size > 0) dropIntoBeats(placed);
    },
    onEdgesChange: (changes) => {
      if (changes.some((c) => c.type === "remove")) {
        record();
        // Gardés jusqu'à la fin de la tâche : si des cartes sont retirées juste après (Suppr), leurs fils les suivent.
        const before = get().edges;
        edgesCut = before;
        queueMicrotask(() => {
          if (edgesCut === before) edgesCut = null;
        });
      }
      set({ edges: applyEdgeChanges(changes, get().edges) });
      if (changes.some((c) => c.type === "remove")) touch();
    },
    onConnect: (c) => {
      // Ni fil d'une carte vers elle-même, ni second fil entre deux cartes déjà reliées (dans un sens ou l'autre).
      if (!c.source || !c.target || c.source === c.target) return;
      if (get().edges.some((e) => (e.source === c.source && e.target === c.target) || (e.source === c.target && e.target === c.source))) return;
      record();
      // Les fils sont "flottants" : on ignore les points de connexion utilisés pour les tirer.
      const edge = { source: c.source, target: c.target, sourceHandle: null, targetHandle: null };
      // Carnet : une carte reliée a trouvé sa place, elle quitte « À ranger ».
      set({ edges: addEdge({ ...edge, id: newId(), label: "", type: "floating" }, get().edges), nodes: fileCards(get().nodes, new Set([c.source, c.target])) });
      touch();
    },

    addCard: (pos, type = "idee", height = CARD_SIZE.height) => {
      record();
      const card: CardData = { id: newId(), type, title: "", html: "" };
      // À l'endroit demandé s'il est libre, sinon juste à côté : deux cartes ne se chevauchent pas.
      const spot = placeCard(pos, occupied(), { width: CARD_SIZE.width, height });
      const node = { ...toNode(card, spot.x, spot.y), selected: true };
      // Téléphone : la carte s'ouvre aussitôt en grand pour qu'on la remplisse (sur le canevas, elle serait minuscule
      // et le clavier la cacherait) ; ailleurs, son titre prend le focus sur le canevas.
      const phone = isPhone();
      set({
        nodes: [...get().nodes.map((n) => ({ ...n, selected: false })), node],
        pendingFocusId: phone ? null : card.id,
        ...(phone ? { expandedId: card.id, dialog: "card" as const, cardMenu: null } : {}),
      });
      touch();
      return card.id;
    },
    fileInbox: (ids) => {
      const nodes = fileCards(get().nodes, new Set(ids));
      if (nodes === get().nodes) return;
      record();
      set({ nodes });
      touch();
    },

    // ----- « Du vrac aux cartes » -----
    vracDraft: null,
    openVrac: (text = "", inbox = false) => set({ vracDraft: { text, inbox }, dialog: "vrac" }),
    createVracCards: (cards, links, options = {}) => {
      // Jamais de carte Image, Lien ou Document ici (elles portent un fichier ou une adresse), ni de texte vide.
      const chosen = cards.filter((c) => c.text.trim() && c.type !== "image" && c.type !== "lien" && c.type !== "document");
      if (chosen.length === 0) return [];
      record();
      const heights = chosen.map((c) => vracCardHeight(c.text, isTouch()));
      // Marge plus large qu'entre deux cartes ordinaires : la ligne « Relié à » des cartes reliées les allonge.
      const grid = vracGrid(heights, CARD_WIDTH, 40);
      // Le bloc entier dans un espace libre : hors des cartes et des cadres (placeFrame), près du centre de la vue.
      const wanted = options.at ? { x: options.at.x - grid.width / 2, y: options.at.y - grid.height / 2 } : firstFreeCell(occupied());
      const origin = placeFrame({ x: Math.round(wanted.x), y: Math.round(wanted.y) }, occupied(), { width: grid.width, height: grid.height });
      const ids = new Map<string, string>();
      const scenes: { id: string; title: string; html: string }[] = [];
      const made: CardNode[] = chosen.map((c, i) => {
        const id = newId();
        ids.set(c.key, id);
        const html = textToHtml(c.text);
        const title = c.title.trim().slice(0, 300);
        // Une Scène range son texte comme toute carte qui devient Scène (manuscrit, ou Fountain d'un scénario) : updateCard plus bas.
        if (c.type === "scene") scenes.push({ id, title, html });
        const data: CardData = { id, type: c.type, title: c.type === "scene" ? "" : title, html: c.type === "scene" ? "" : html, ...(options.inbox ? { inbox: true } : {}) };
        return { ...toNode(data, origin.x + grid.cells[i].x, origin.y + grid.cells[i].y), selected: !options.inbox };
      });
      const known = new Set(get().nodes.map((n) => n.id));
      const resolve = (ref: string) => ids.get(ref) ?? (known.has(ref) ? ref : null);
      let edges = get().edges;
      for (const l of links) {
        const source = resolve(l.from);
        const target = resolve(l.to);
        if (!source || !target || source === target) continue;
        if (edges.some((e) => (e.source === source && e.target === target) || (e.source === target && e.target === source))) continue;
        edges = addEdge({ id: newId(), source, target, sourceHandle: null, targetHandle: null, label: l.label.trim().slice(0, 60), type: "floating" }, edges);
      }
      set({ nodes: [...get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)), ...made], edges });
      for (const scene of scenes) get().updateCard(scene.id, { title: scene.title, html: scene.html });
      touch();
      return made.map((n) => n.id);
    },
    addLinkedScene: (from, at) => {
      if (!get().nodes.some((n) => n.id === from)) return null;
      record();
      const card: CardData = { id: newId(), type: "scene", title: "", html: "" };
      const spot = placeCard(at, occupied(), { width: CARD_SIZE.width, height: CARD_SIZE.height });
      const node = { ...toNode(card, spot.x, spot.y), selected: true };
      const edge = { id: newId(), source: from, target: card.id, sourceHandle: null, targetHandle: null, label: "", type: "floating" };
      // Téléphone : la carte s'ouvre en grand, comme une carte créée au double-toucher (addCard).
      const phone = isPhone();
      set({
        // La carte d'où part le fil a trouvé sa place : elle quitte « À ranger », comme pour tout fil (onConnect).
        nodes: [...fileCards(get().nodes, new Set([from])).map((n) => (n.selected ? { ...n, selected: false } : n)), node],
        edges: addEdge(edge, get().edges),
        pendingFocusId: phone ? null : card.id,
        ...(phone ? { expandedId: card.id, dialog: "card" as const, cardMenu: null } : {}),
      });
      touch();
      return card.id;
    },
    addTitledCard: (type, title) => {
      record();
      const card: CardData = { id: newId(), type, title, html: "" };
      const spot = firstFreeCell(occupied());
      set({ nodes: [...get().nodes, toNode(card, spot.x, spot.y)] });
      touch();
      return card.id;
    },
    toggleLink: (a, b) => {
      const between = (e: Edge) => (e.source === a && e.target === b) || (e.source === b && e.target === a);
      if (!get().edges.some(between)) return get().linkCards(a, b, "");
      record();
      set({ edges: get().edges.filter((e) => !between(e)) });
      touch();
    },
    addLinkedCard: (id, type, title) => {
      const created = get().addTitledCard(type, title);
      get().linkCards(id, created, "");
      return created;
    },
    linkSceneCharacters: (scene, items) => {
      const isCharacter = (id: string) => get().nodes.some((n) => n.id === id && n.data.type === "personnage");
      for (const item of items) {
        if (item.card && isCharacter(item.card)) get().linkCards(scene, item.card, "");
        else if (!item.card && item.title?.trim()) get().addLinkedCard(scene, "personnage", item.title.trim().slice(0, 300));
      }
    },
    acceptCast: ({ cardId, title, fiche, nicknames, scenes }) => {
      const isCharacter = (id: string) => get().nodes.some((n) => n.id === id && n.data.type === "personnage");
      let id = cardId && isCharacter(cardId) ? cardId : null;
      if (!id) {
        const name = title?.trim().slice(0, 300);
        if (cardId || !name) return null;
        id = get().addTitledCard("personnage", name);
      }
      const card = () => get().nodes.find((n) => n.id === id)!.data;
      for (const field of CAST_FIELDS) {
        const value = fiche[field]?.trim();
        if (value && !card().fiche?.[field]?.trim()) get().setFiche(id, field, value);
      }
      if (nicknames.length > 0) {
        const before = card().fiche?.surnoms ?? "";
        const after = addNicknames(before, nicknames, card().title);
        if (after !== before) get().setFiche(id, "surnoms", after);
      }
      for (const scene of scenes) if (get().nodes.some((n) => n.id === scene && n.data.type === "scene")) get().linkCards(scene, id, "");
      return id;
    },
    linkCards: (source, target, label) => {
      const linked = get().edges.some(
        (e) => (e.source === source && e.target === target) || (e.source === target && e.target === source),
      );
      if (linked || source === target) return;
      record();
      const edge = { source, target, sourceHandle: null, targetHandle: null };
      set({ edges: addEdge({ ...edge, id: newId(), label, type: "floating" }, get().edges), nodes: fileCards(get().nodes, new Set([source, target])) });
      touch();
    },
    updateCard: (id, patch) => {
      // Les lettres d'un titre ou d'un texte tapées d'affilée ne font qu'une étape d'historique.
      // Un changement de type ou d'image est toujours une étape à part.
      const keys = Object.keys(patch);
      const current = get().nodes.find((n) => n.id === id)?.data;
      // Rien ne change (même titre, même type…) : ni étape d'historique, ni projet modifié.
      if (!current || keys.every((k) => current[k as keyof CardData] === patch[k as keyof CardData])) return;
      const typed = keys.length === 1 && (keys[0] === "title" || keys[0] === "html");
      record(typed ? `card:${id}:${keys[0]}` : "");
      const before = get().nodes.find((n) => n.id === id)?.data;
      const leavesScene = before?.type === "scene" && patch.type !== undefined && patch.type !== "scene";
      let nodes = get().nodes.map((n) => {
        if (n.id !== id) return n;
        const data = { ...n.data, ...patch };
        // Titre ou fiche retouchés par l'auteur : ces champs ne sont plus « proposés par l'IA » (mode Atelier).
        if (!("ia" in patch) && n.data.ia) data.ia = iaAfterPatch(n.data.ia, n.data, patch);
        // Type choisi par l'auteur : on oublie le type inconnu gardé d'une version plus récente.
        if (patch.type && data.keep?.type) {
          const { type: _type, ...rest } = data.keep;
          data.keep = Object.keys(rest).length > 0 ? rest : undefined;
        }
        return { ...n, data };
      });
      // Les mentions de cette carte, dans les autres, suivent son nouveau titre.
      const { title } = patch;
      if (typeof title === "string") {
        nodes = nodes.map((n) => withHtml(n, renameMentions(n.data.html, id, title)));
        // Et dans le texte des scènes du roman (manuscrit/<id>.md).
        const manuscript = mapTexts(get().manuscript, (html) => renameMentions(html, id, title));
        if (manuscript !== get().manuscript) set({ manuscript });
      }
      let { screenplay } = get();
      // Une Scène qui change de type garde son texte : synopsis et texte de la scène passent dans ses notes.
      // Roman : le texte quitte le manuscrit (il y revient si la carte redevient Scène). Scénario : le texte
      // reste aussi dans le fichier Fountain (releaseCard), la carte en garde une copie.
      if (leavesScene && before) {
        let synopsis = before.fiche?.synopsis;
        let text: string | undefined = get().manuscript[id];
        if (screenplay && get().kind === "scenario") {
          const at = headingOf(screenplay.elements, id);
          synopsis = at < 0 ? undefined : sceneSynopsis(screenplay.elements, at);
          text = at < 0 ? undefined : sceneBodyHtml(sceneBody(screenplay.elements, at));
        } else if (text) {
          const manuscript = { ...get().manuscript };
          delete manuscript[id];
          set({ manuscript });
        }
        const html = sceneToNotes(before.html, synopsis, text);
        if (html) nodes = nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, html } } : n));
      }
      // Roman : une carte qui devient Scène (ou une Scène qui reçoit des notes) range ses notes : un long texte
      // devient le texte de la scène (manuscrit), une ligne courte son synopsis.
      if (get().kind !== "scenario") nodes = nodes.map((n) => {
        if (n.id !== id) return n;
        if (n.data.type === "scene" && notesAreSceneText(n.data.html)) {
          const text = withoutLeadingSynopsis(n.data.html!, n.data.fiche?.synopsis);
          const current = get().manuscript[id] ?? "";
          // Déjà là (aller-retour annulé : le manuscrit n'est pas dans l'historique) : rien n'est doublé.
          if (!current.includes(text)) set({ manuscript: { ...get().manuscript, [id]: appendHtml(current, text) } });
          return { ...n, data: { ...n.data, html: "" } };
        }
        const data = foldNovelNotes(n.data);
        return data === n.data ? n : { ...n, data };
      });
      const card = nodes.find((n) => n.id === id)?.data;
      if (screenplay && card) {
        const linked = headingTitles(screenplay).has(id);
        // Une carte qui n'est plus une Scène quitte le scénario (son texte, s'il y en a, y reste).
        if (card.type !== "scene") screenplay = releaseCard(screenplay, id);
        // Scénario : une carte Scène qui reçoit un titre y entre aussitôt, à la suite des autres.
        else if (!linked && get().kind === "scenario") screenplay = inEpisode(screenplay, get().currentEpisode, (sp) => appendScene(sp, { id, title: card.title }));
        // Sinon son en-tête suit son titre.
        else if (typeof patch.title === "string") screenplay = renameHeading(screenplay, id, patch.title);
        // Scénario : un long texte dans les notes d'une Scène reliée devient le corps de sa scène (s'il est vide).
        if (get().kind === "scenario" && card.type === "scene" && notesAreSceneText(card.html)) {
          const at = headingOf(screenplay.elements, id);
          if (at >= 0 && sceneBody(screenplay.elements, at).length === 0) {
            const synopsis = sceneSynopsis(screenplay.elements, at);
            const body = textElements(withoutLeadingSynopsis(card.html!, synopsis));
            screenplay = { ...screenplay, elements: setSceneBody(screenplay.elements, at, body) };
            nodes = nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, html: "" } } : n));
          }
        }
        // Scénario : une Scène reliée à son en-tête range ses notes dans le synopsis de la scène.
        if (get().kind === "scenario" && card.type === "scene") {
          const folded = foldScreenplayNotes(nodes.filter((n) => n.id === id), screenplay);
          if (folded.screenplay !== screenplay || folded.nodes[0] !== nodes.find((n) => n.id === id)) {
            screenplay = folded.screenplay!;
            nodes = nodes.map((n) => (n.id === id ? folded.nodes[0] : n));
          }
        }
      }
      set({ nodes, screenplay });
      touch();
    },
    resizeCard: (id, delta) => {
      record(`card:${id}:width`);
      set({
        nodes: get().nodes.map((n) => {
          if (n.id !== id) return n;
          const width = typeof n.style?.width === "number" ? n.style.width : CARD_WIDTH;
          return { ...n, style: { ...n.style, width: clampCardWidth(width + delta) } };
        }),
      });
      touch();
    },
    setCardImage: async (id, file) => {
      const ext = imageExtension(file.name);
      if (!ext || !get().nodes.some((n) => n.id === id)) return false;
      const name = await storeImage(file);
      if (!name || !get().nodes.some((n) => n.id === id)) return false;
      get().updateCard(id, { image: name });
      return true;
    },
    addImageCard: async (pos, file) => {
      if (!imageExtension(file.name)) return null;
      // L'image est copiée d'abord, la carte naît ensuite avec elle : une seule étape d'historique, prise au
      // moment où la carte apparaît (avant, annuler après un échec de copie défaisait la dernière étape, quelle qu'elle soit).
      const name = await storeImage(file);
      if (!name) return null;
      // La place de l'image est réservée d'avance, pour ne pas recouvrir une voisine une fois l'image affichée.
      // Carte et image dans la même transaction, ouverte après l'await : une seule étape, jamais prise avant la copie.
      return transaction("", () => {
        const id = get().addCard(pos, "idee", CARD_SIZE.height + IMAGE_ROOM);
        set({ pendingFocusId: null, nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, image: name } } : n)) });
        return id;
      });
    },
    pickCardImage: async (id) => {
      const file = await storage.pickImage(getT().card.imageFiles).catch((err) => {
        console.error(err);
        return null;
      });
      if (file) await get().setCardImage(id, file);
    },
    addGalleryImages: async (id, given) => {
      const files = (given ?? (await storage.pickImages(getT().card.imageFiles).catch(() => []))).filter((f) => imageExtension(f.name));
      const names: string[] = [];
      for (const file of files) {
        const name = `${newId()}.${imageExtension(file.name)}`;
        try {
          await storage.writeMedia(name, file.data);
          names.push(name);
        } catch (err) {
          console.error(err);
        }
      }
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || names.length === 0) return 0;
      // Pas encore d'image principale : la première photo la devient.
      const [first, ...rest] = card.image ? [undefined, ...names] : names;
      get().updateCard(id, { ...(first ? { image: first } : {}), images: [...(card.images ?? []), ...rest] });
      return names.length;
    },
    removeGalleryImage: (id, name) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card?.images?.includes(name)) return;
      const images = card.images.filter((n) => n !== name);
      get().updateCard(id, { images: images.length > 0 ? images : undefined });
    },
    useAsMainImage: (id, name) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card?.images?.includes(name)) return;
      const images = card.images.map((n) => (n === name ? card.image : n)).filter((n): n is string => !!n);
      get().updateCard(id, { image: name, images: images.length > 0 ? images : undefined });
    },
    deleteCard: (id) => get().deleteCards([id]),
    deleteCards: (ids) => {
      const known = ids.filter((id) => get().nodes.some((n) => n.id === id));
      if (known.length === 0) return;
      record();
      // À la corbeille, pas effacées : les cartes, leurs fils et leurs scènes du scénario peuvent revenir.
      set(toTrash(known, get()));
      touch();
    },
    // La sélection est un état d'affichage : ni historique, ni projet « modifié ».
    selectAll: () => {
      // Les cartes masquées par un filtre ne sont pas choisies : Suppr ne doit toucher que ce qu'on voit.
      const hidden = hiddenCards(get().nodes.map((n) => n.data), get().edges, get().filter);
      set({
        nodes: get().nodes.map((n) => (hidden.has(n.id) ? (n.selected ? { ...n, selected: false } : n) : n.selected ? n : { ...n, selected: true })),
        frames: get().frames.map((f) => (f.selected ? f : { ...f, selected: true })),
      });
    },
    clearSelection: () =>
      set({
        nodes: get().nodes.map((n) => (n.selected ? { ...n, selected: false } : n)),
        frames: get().frames.map((f) => (f.selected ? { ...f, selected: false } : f)),
      }),
    removeLink: (id) => {
      if (!get().edges.some((e) => e.id === id)) return;
      record();
      set({ edges: get().edges.filter((e) => e.id !== id) });
      touch();
    },
    renameLink: (id, label) => {
      // Étiquette inchangée (fil cliqué puis ailleurs) : ni étape d'historique ni projet modifié.
      const edge = get().edges.find((e) => e.id === id);
      if (!edge || String(edge.label ?? "") === label) return;
      record(`link:${id}`);
      set({ edges: get().edges.map((e) => (e.id === id ? { ...e, label } : e)) });
      touch();
    },
    setWireFiche: (id, field, value) => {
      const edge = get().edges.find((e) => e.id === id);
      if (!edge || (wireFicheOf(edge)?.[field] ?? "") === value) return;
      record(`link:${id}:fiche:${field}`);
      const fiche = setWireField(wireFicheOf(edge), field, value);
      set({ edges: get().edges.map((e) => (e.id === id ? { ...e, data: { ...(e.data ?? {}), fiche } } : e)) });
      touch();
    },

    setLinkSetup: (id, setup) => {
      const edge = get().edges.find((e) => e.id === id);
      if (!edge || (setup !== null && setup !== edge.source && setup !== edge.target)) return;
      if ((setupOf(edge) ?? null) === setup) return;
      record(`link:${id}:setup`);
      set({
        edges: get().edges.map((e) => {
          if (e.id !== id) return e;
          const { setup: _old, cause: _cause, ...rest } = (e.data ?? {}) as Record<string, unknown>;
          // Un fil prépare OU entraîne : poser une préparation retire « entraîne ».
          const data = setup ? { ...rest, setup } : { ...rest, ...(typeof _cause === "string" ? { cause: _cause } : {}) };
          return { ...e, data };
        }),
      });
      touch();
    },

    addScriptBeats: (entries) => {
      const plan = get().plan;
      const scriptBeats = { ...(plan.scriptBeats ?? {}), ...entries };
      for (const k of Object.keys(scriptBeats)) if (Object.keys(scriptBeats[k]).length === 0) delete scriptBeats[k];
      set({ plan: { ...plan, ...(Object.keys(scriptBeats).length > 0 ? { scriptBeats } : {}) } });
      touch();
    },

    setSceneSetup: (setup, payoff, label) => {
      if (setup === payoff) return;
      const name = (label ?? "").trim().slice(0, 60);
      const between = (e: { source: string; target: string }) => (e.source === setup && e.target === payoff) || (e.source === payoff && e.target === setup);
      // Un fil déjà tiré est gardé, avec son étiquette, sauf si l'auteur en donne une nouvelle.
      if (!get().edges.some(between)) get().linkCards(setup, payoff, name);
      const edge = get().edges.find(between);
      if (!edge) return;
      if (name) get().renameLink(edge.id, name);
      get().setLinkSetup(edge.id, setup);
    },

    setLinkCause: (id, cause) => {
      const edge = get().edges.find((e) => e.id === id);
      if (!edge || (cause !== null && cause !== edge.source && cause !== edge.target)) return;
      if ((causeOf(edge) ?? null) === cause && (cause === null || !setupOf(edge))) return;
      record(`link:${id}:cause`);
      set({
        edges: get().edges.map((e) => {
          if (e.id !== id) return e;
          const { setup: _setup, cause: _old, ...rest } = (e.data ?? {}) as Record<string, unknown>;
          const data = cause ? { ...rest, cause } : { ...rest, ...(typeof _setup === "string" ? { setup: _setup } : {}) };
          return { ...e, data };
        }),
      });
      touch();
    },

    setSceneCause: (cause, effect, label) => {
      if (cause === effect) return;
      const name = (label ?? "").trim().slice(0, 60);
      const between = (e: { source: string; target: string }) => (e.source === cause && e.target === effect) || (e.source === effect && e.target === cause);
      if (!get().edges.some(between)) get().linkCards(cause, effect, name);
      const edge = get().edges.find(between);
      if (!edge) return;
      if (name) get().renameLink(edge.id, name);
      get().setLinkCause(edge.id, cause);
    },

    addPromise: (sceneId, text) => {
      const card = get().nodes.find((n) => n.id === sceneId)?.data;
      if (!card || card.type !== "scene") return;
      const fiche = withPromise(card.fiche, text);
      if (fiche === card.fiche) return;
      record(`card:${sceneId}:promises`);
      set({ nodes: get().nodes.map((n) => (n.id === sceneId ? { ...n, data: { ...n.data, fiche } } : n)) });
      touch();
    },

    removePromise: (sceneId, index) => {
      const card = get().nodes.find((n) => n.id === sceneId)?.data;
      if (!card || card.type !== "scene") return;
      const fiche = withoutPromise(card.fiche, index);
      if (fiche === card.fiche) return;
      record(`card:${sceneId}:promises`);
      set({ nodes: get().nodes.map((n) => (n.id === sceneId ? { ...n, data: { ...n.data, fiche } } : n)) });
      touch();
    },

    payPromise: (sceneId, index, payoff) => {
      const card = get().nodes.find((n) => n.id === sceneId)?.data;
      const text = readPromises(card?.fiche?.[PROMISES])[index];
      if (!card || !text || sceneId === payoff) return;
      // Le texte de la promesse devient le nom du lien ; la promesse quitte la fiche dans la même étape.
      get().setSceneSetup(sceneId, payoff, text);
      get().removePromise(sceneId, index);
    },

    // Quitter la Bible autrement que par « Retour au manuscrit » oublie le retour proposé.
    setView: (view, focusId = null) => set({ view, focusId, ...(view === "bible" ? {} : { bibleReturn: null }) }),

    load: async () => {
      let files: FileMap | null = null;
      let failed = false;
      try {
        files = await storage.readAll();
      } catch (err) {
        // Dossier mémorisé illisible (accès refusé, disque absent) : l'app s'ouvre quand même,
        // et l'auteur choisit à nouveau son dossier. Sans cela, elle resterait sur « Ouverture… ».
        console.error(err);
        storage.forget();
        failed = true;
      }
      // Après un échec, on reste à l'accueil : l'auteur choisit à nouveau son dossier.
      if (failed) {
        set({ loaded: true, openFailed: true, openError: null, screen: "home" });
        return;
      }
      const split = files ? splitServiceCopies(files) : null;
      files = split?.files ?? null;
      if (files) await langsFor(files);
      const { state, dirty } = openProject((files && deserialize(files)) || demoProject());
      set({
        ...state,
        serviceCopies: split?.copies ?? [],
        serviceCopyTexts: split?.texts ?? {},
        lastFiles: files ?? {},
        conflicts: [],
        saveError: null,
        spotlightId: null,
        charFilter: null,
        threadFilter: null,
        wiresShown: [],
        setupFocus: null,
        filter: NO_FILTER,
        expandedId: null,
        versionsFor: null,
        commentFocus: null,
        cardMenu: null,
        retroInvite: false,
        scrivenerReport: null,
        storyReport: null,
        notesReport: 0,
        loaded: true,
        screen: "project",
        view: "toile",
        focusId: null,
        openFailed: false,
        openError: null,
        homeNotice: false,
        status: files !== null && !dirty ? "enregistre" : "modifie",
      });
      if (files) storage.remember({ title: state.title, kind: state.kind });
    },

    openFolder: async () => {
      if (!(await storage.pickFolder())) return;
      try {
        const files = await storage.readAll();
        // Un dossier sans projet ne s'ouvre pas : pour en démarrer un, c'est « Nouveau projet ».
        if (!files || !(await openRead(files))) set({ homeNotice: true, openFailed: false, openError: null });
      } catch (err) {
        console.error(err);
        storage.forget();
        set({ openFailed: true, openError: null });
      }
    },

    // Un seul enregistrement à la fois. Demandé pendant qu'un autre tourne (sauvegarde auto, Cmd/Ctrl+S,
    // « Projets »), il est refait une fois à la fin, et l'appelant attend la fin des deux. Sans cela, deux
    // enregistrements qui se chevauchaient voyaient trois versions d'un fichier et annonçaient un faux conflit.
    savesDone: 0,
    saveNow: async () => {
      await get().save();
      if (get().status === "enregistre") set({ savesDone: get().savesDone + 1 });
    },
    save: () => {
      flushPendingEdits();
      if (saving) {
        saveAgain = true;
        return saving;
      }
      saving = (async () => {
        try {
          do {
            saveAgain = false;
            await saveOnce();
          } while (saveAgain);
        } finally {
          saving = null;
        }
        // Relecture du dossier demandée pendant l'enregistrement : seulement quand plus rien ne s'écrit.
        if (syncAgain) {
          syncAgain = false;
          void get().syncFromDisk();
        }
      })();
      return saving;
    },

    saveError: null,
    relocateProject: async () => {
      const known = get().lastFiles;
      if (!(await storage.pickFolder())) return;
      // Le dossier déplacé, retrouvé : on enregistre par-dessus comme avant (les fichiers changés ailleurs restent
      // protégés). Un dossier vide reçoit tout le projet.
      const existing = await storage.readAll().catch(() => null);
      set({ lastFiles: existing ? known : {}, status: "modifie" });
      await get().save();
    },
    projectZip: async (options) => {
      const { zip } = await import("./export/zip");
      const entries: { path: string; data: string | Uint8Array }[] = Object.entries(currentFiles()).map(([path, data]) => {
        // Copie pour relecture (#130) : elle s'ouvrira en mode Relecteur, sans en sortir.
        if (options?.review && path === META_FILE) {
          try {
            return { path, data: JSON.stringify({ ...JSON.parse(data), reviewCopy: true }, null, 2) };
          } catch {
            return { path, data };
          }
        }
        return { path, data };
      });
      // Images, galeries et PDF des cartes : les fichiers de medias/ voyagent avec le projet (pas dans une sauvegarde).
      const names = new Set<string>();
      if (options?.media !== false) {
        for (const node of get().nodes) {
          const d = node.data as { image?: string; fichier?: string; images?: string[] };
          for (const name of [d.image, d.fichier, ...(d.images ?? [])]) if (name) names.add(name);
        }
      }
      for (const name of names) {
        const bytes = await storage.readMedia(name).catch(() => null);
        if (bytes) entries.push({ path: `${MEDIA_DIR}/${name}`, data: bytes });
      }
      // Versions des scènes (1.13.0), aussi celles des cartes à la corbeille.
      const owners = new Set([...get().nodes.filter((n) => n.data.type === "scene").map((n) => n.id), ...get().trash.map((t) => t.id)]);
      for (const id of owners) {
        const files = await storage.readVersions(id).catch(() => ({}) as Record<string, string>);
        for (const [name, text] of Object.entries(files)) {
          const path = versionPath(id, name);
          if (path) entries.push({ path, data: text });
        }
      }
      const base = fileName(get().title, "mondowrite");
      return { name: `${options?.review ? fmt(getT().reviewer.copyName, { name: base }) : base}.zip`, extension: "zip", mime: "application/zip", data: zip(entries) };
    },
    backupNow: () => writeBackup(true),
    backupsFor: null,
    openBackups: (key) => set({ backupsFor: key, dialog: "backups" }),
    openBackup: async (key, name) => {
      const backups = storage.backups;
      if (!backups) return false;
      const t = getT();
      let entries: [string, Uint8Array][];
      try {
        const { unzipSync, strFromU8, strToU8 } = await import("fflate");
        entries = Object.entries(unzipSync(await backups.read(key, name)));
        const files: FileMap = {};
        for (const [path, data] of entries) if (isProjectFilePath(path)) files[path] = strFromU8(data);
        const project = deserialize(files);
        if (!project) return false;
        // Le projet retrouvé porte le jour de sa sauvegarde dans son titre : il ne se confond pas avec l'actuel.
        const when = backupDate(name);
        const date = when ? new Intl.DateTimeFormat(useSettings.getState().lang, { dateStyle: "long", timeStyle: "short" }).format(when) : name;
        const meta = { ...project.meta, title: fmt(t.backups.restoredTitle, { title: project.meta.title || t.backups.untitled, date }) };
        entries = entries.map(([path, data]) => [path, path === META_FILE ? strToU8(JSON.stringify(meta, null, 2)) : data]);
        // Images gardées à côté des sauvegardes : seulement celles que ce projet cite.
        for (const media of mediaNamesOf([...project.cards, ...(project.trash ?? []), { image: readPitch(project.meta.pitch).visuel }, { images: manuscriptImages(project.manuscript ?? {}) }])) {
          const data = await backups.readMedia(key, media).catch(() => null);
          if (data) entries.push([`${MEDIA_DIR}/${media}`, data]);
        }
      } catch (err) {
        console.error(err);
        return false;
      }
      // Le projet ouvert est enregistré et fermé d'abord ; s'il ne s'enregistre pas, on ne va pas plus loin.
      if (get().screen === "project") {
        await get().closeProject();
        if (get().screen === "project") return false;
      }
      set({ dialog: null, importNotice: null, homeNotice: false, openFailed: false, openError: null });
      try {
        await importEntries(entries);
      } catch (err) {
        console.error(err);
        storage.forget();
        set({ openFailed: true, openError: null });
        return false;
      }
      return get().screen === "project";
    },

    exportProjectCopy: async () => {
      try {
        const file = await get().projectZip();
        const saved = file ? await storage.saveAs(file, "ZIP") : false;
        if (saved) noteProjectCopy();
        return saved;
      } catch (err) {
        console.error(err);
        return false;
      }
    },

    conflicts: [],
    resolveConflict: async (path, keep) => {
      const conflict = get().conflicts.find((c) => c.path === path);
      if (!conflict) return;
      try {
        if (keep === "mine") {
          const mine = currentFiles()[path] ?? null;
          await storage.write(mine === null ? {} : { [path]: mine }, [...(mine === null ? [path] : []), ...(conflict.copy ? [conflict.copy] : [])]);
          set({ lastFiles: patchFiles(get().lastFiles, { [path]: mine }) });
        } else {
          const disk = storage.readFiles ? await storage.readFiles([path]) : {};
          adoptDisk({ [path]: disk[path] ?? null });
          if (conflict.copy) await storage.write({}, [conflict.copy]);
        }
        set({ conflicts: get().conflicts.filter((c) => c.path !== path) });
      } catch (err) {
        console.error(err);
        set({ status: "erreur" });
      }
    },

    syncFromDisk: async () => {
      if (get().screen !== "project") return;
      if (syncing || saving || get().status === "enregistrement") {
        syncAgain = true;
        return;
      }
      syncing = true;
      try {
        const read = await storage.readAll();
        // Dossier disparu (disque débranché) : rien à reprendre ; l'enregistrement suivant le signalera.
        if (!read) return;
        // Copies de conflit d'un service (#132) : jamais reprises dans le projet, seulement signalées.
        const { files: disk, copies, texts } = splitServiceCopies(read);
        set({ serviceCopies: copies, serviceCopyTexts: texts });
        const known = get().lastFiles;
        // Un fichier retiré de l'appareil par iCloud (« Optimiser le stockage ») n'est qu'un repère : il existe
        // toujours. On le tient pour inchangé, sinon sa carte disparaissait de l'écran puis du projet.
        for (const path of storage.pending?.() ?? []) if (!(path in disk) && path in known) disk[path] = known[path];
        const held = new Set(get().conflicts.map((c) => c.path));
        // Les copies de conflit ne font pas partie du projet : elles attendent le choix de l'auteur.
        const paths = [...new Set([...Object.keys(known), ...Object.keys(disk)])].filter((p) => !held.has(p) && !isConflictCopy(p));
        const diff = diffDisk(paths, known, currentFiles(), disk, mergeFn());
        if (Object.keys(diff.settled).length > 0) set({ lastFiles: patchFiles(get().lastFiles, diff.settled) });
        adoptDisk({ ...diff.adopt, ...diff.merged });
        // Fusionné (#131) : le disque a toujours sa version, l'écran la fusion ; l'enregistrement qui suit l'écrit.
        const merged = Object.keys(diff.merged);
        if (merged.length > 0) {
          // Scénario fusionné : il n'est plus celui du disque (sinon il serait réécrit tel qu'il était lu).
          set({ lastFiles: patchFiles(get().lastFiles, Object.fromEntries(merged.map((p) => [p, disk[p] ?? null]))), status: "modifie", ...(SCREENPLAY_FILE in diff.merged ? { savedScreenplay: null } : {}) });
        }
        // Changé des deux côtés : l'enregistrement met la version de l'app à côté et prévient l'auteur. Et un
        // fichier arrivé d'iCloud que l'auteur avait modifié pendant l'attente s'écrit maintenant.
        if (diff.conflicts.length > 0 || get().status === "modifie") {
          set({ status: "modifie" });
          syncing = false;
          await get().save();
        }
      } catch (err) {
        console.error(err);
      } finally {
        syncing = false;
      }
    },

    // ---------- Interroger le personnage (1.8.0) ----------
    keepInterviewAnswer: (id, question, answer) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      const text = answer.trim();
      if (!card || card.type !== "personnage" || !text || !question.trim()) return;
      const key = interviewKey(question);
      const before = card.reponses?.[key]?.trim() ?? "";
      if (before.split("\n").some((line) => line.trim() === text)) return;
      // Étape à part (étiquette vide) : deux réponses gardées coup sur coup ne se fondent pas comme des lettres tapées.
      record();
      get().setReponse(id, key, before ? `${before}\n${text}` : text);
    },

    // ---------- Structure et Bible (lot IA 2, 1.9.0) ----------
    // L'IA a proposé, l'auteur a coché : chaque acceptation est une action, une étape d'historique.
    addWires: (links) => {
      const known = new Set(get().nodes.map((n) => n.id));
      let edges = get().edges;
      const touched = new Set<string>();
      for (const l of links) {
        if (!known.has(l.from) || !known.has(l.to) || l.from === l.to) continue;
        if (edges.some((e) => (e.source === l.from && e.target === l.to) || (e.source === l.to && e.target === l.from))) continue;
        edges = addEdge({ id: newId(), source: l.from, target: l.to, sourceHandle: null, targetHandle: null, label: l.label.trim().slice(0, 60), type: "floating" }, edges);
        touched.add(l.from).add(l.to);
      }
      if (edges === get().edges) return 0;
      record();
      const added = edges.length - get().edges.length;
      // Une carte du Carnet reliée est rangée, comme par linkCards.
      set({ edges, nodes: fileCards(get().nodes, touched) });
      touch();
      return added;
    },
    addBreakdown: (items) => {
      const byScene = new Map<string, Map<BreakdownField, string[]>>();
      for (const item of items) {
        const fields = byScene.get(item.scene) ?? new Map<BreakdownField, string[]>();
        fields.set(item.field, [...(fields.get(item.field) ?? []), item.entry]);
        byScene.set(item.scene, fields);
      }
      let added = 0;
      const nodes = get().nodes.map((n) => {
        const fields = byScene.get(n.id);
        if (!fields || n.data.type !== "scene") return n;
        let fiche = n.data.fiche;
        for (const [field, entries] of fields) {
          const before = fiche?.[field] ?? "";
          const next = addEntries(before, entries);
          if (next === before) continue;
          added += breakdownEntries(next).length - breakdownEntries(before).length;
          fiche = setFicheField(fiche, field, next);
        }
        return fiche === n.data.fiche ? n : { ...n, data: { ...n.data, fiche } };
      });
      if (added === 0) return 0;
      record();
      set({ nodes });
      touch();
      return added;
    },
    retroInvite: false,
    setRetroInvite: (retroInvite) => set({ retroInvite }),
    scrivenerChoice: null,
    scrivenerReport: null,
    dismissScrivenerReport: () => set({ scrivenerReport: null }),
    storyReport: null,
    dismissStoryReport: () => set({ storyReport: null }),
    notesReport: 0,
    dismissNotesReport: () => set({ notesReport: 0 }),
    cancelScrivenerImport: () => set({ scrivenerChoice: null }),
    confirmScrivenerImport: async (exclude) => {
      const choice = get().scrivenerChoice;
      if (!choice) return;
      set({ scrivenerChoice: null });
      const t = getT().scrivener;
      const { buildScrivener } = await import("./import/scrivener");
      let built: ReturnType<typeof buildScrivener> = null;
      try {
        built = buildScrivener(choice.source, { newId, labels: { ...t.frames, setIn: getT().screenplay.linkSetIn }, locale: useSettings.getState().lang, exclude: new Set(exclude) });
      } catch (err) {
        console.error(err);
      }
      if (!built) {
        set({ importNotice: "empty" });
        return;
      }
      await finishImport(built.project, built.medias, built.report, built.versions);
    },
    // ---------- Mode Atelier (1.8.0) ----------
    // L'IA propose, l'auteur accepte : chaque acceptation est une action (une étape d'historique quand elle touche
    // des cartes, le scénario ou le manuscrit), marque ce qui vient de l'IA et ajoute sa ligne au journal. Le
    // journal n'est pas dans l'historique : une ligne reste même si l'auteur annule ce qu'il avait accepté.
    aiMode: "gardienne",
    setAiMode: (aiMode) => {
      if (aiMode === get().aiMode) return;
      set({ aiMode });
      touch();
    },
    journal: "",
    // Chaque action est une transaction (`inTransaction`) : les actions appelées dans `fn` s'y fondent.
    externalEdit: (fn) => fn(),
    logAtelier: (action, target, words, extra) => {
      const t = getT().atelier.journal;
      const config = aiConfig(useSettings.getState().ai);
      const line = journalLine(
        { at: new Date(), action, target: target.trim() || getT().bible.untitled, service: extra?.service ?? (config ? config.provider : ""), model: extra?.model ?? config?.model ?? "", words, detail: extra?.detail },
        { header: t.header, actions: t.actions, words: t.words, quoted: t.quoted },
      );
      set({ journal: appendJournal(get().journal, line, t.header) });
      touch();
    },
    unmarkIaPassage: (id, where, markId) => {
      if (where === "manuscript") {
        const html = get().manuscript[id];
        const next = html ? unmarkIa(html, markId) : html;
        if (!html || next === html) return;
        // Le manuscrit n'est pas dans l'historique (l'éditeur a le sien) : il se resynchronise sur le store.
        set({ manuscript: { ...get().manuscript, [id]: next } });
        touch();
        return;
      }
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card) return;
      const html = unmarkIa(card.html, markId);
      if (html === card.html) return;
      record();
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, html } } : n)) });
      touch();
    },
    unmarkIaElement: (index) => {
      const { screenplay } = get();
      const el = screenplay?.elements[index];
      if (!screenplay || !el?.ia) return;
      record();
      const { ia: _ia, ...rest } = el;
      set({ screenplay: { ...screenplay, elements: screenplay.elements.map((e, i) => (i === index ? rest : e)) } });
      touch();
    },
    acceptIaSynopsis: (id, text) => {
      const value = text.replace(/\s+/g, " ").trim();
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!value || card?.type !== "scene") return;
      record();
      const { screenplay, kind } = get();
      const at = screenplay && kind === "scenario" ? headingOf(screenplay.elements, id) : -1;
      if (screenplay && at >= 0) {
        set({ screenplay: { ...screenplay, elements: setSceneSynopsis(screenplay.elements, at, value, true) } });
      } else {
        const fiche = setFicheField(card.fiche, "synopsis", value);
        set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, fiche, ia: withIaField(n.data.ia, "synopsis") } } : n)) });
      }
      touch();
      get().logAtelier("synopsis", card.title, countWords(value));
    },
    acceptIaDirection: (sceneId, text) => {
      const title = text.replace(/\s+/g, " ").trim().slice(0, 300);
      const scene = get().nodes.find((n) => n.id === sceneId);
      if (!title || !scene) return null;
      record();
      const card: CardData = { id: newId(), type: "idee", title, html: "", ia: ["title"] };
      const width = typeof scene.style?.width === "number" ? scene.style.width : CARD_SIZE.width;
      const spot = placeCard({ x: scene.position.x + width + 60, y: scene.position.y }, occupied());
      const edge = { source: sceneId, target: card.id, sourceHandle: null, targetHandle: null };
      set({
        nodes: [...get().nodes, toNode(card, spot.x, spot.y)],
        edges: addEdge({ ...edge, id: newId(), label: getT().atelier.directions.wire, type: "floating" }, get().edges),
      });
      touch();
      get().logAtelier("directions", scene.data.title, countWords(title));
      return card.id;
    },
    acceptIaPitch: (key, text, who) => {
      const value = text.trim();
      if (!value) return;
      const next = setPitchFieldIa(get().pitch, key, value);
      if (next === get().pitch) return;
      set({ pitch: next });
      touch();
      get().logAtelier(who ? "external" : "pitch", get().title, countWords(value), who);
    },
    reworkIaPitch: (key) => {
      const next = withoutPitchIa(get().pitch, key);
      if (next === get().pitch) return;
      set({ pitch: next });
      touch();
    },
    reworkIaField: (id, key) => {
      const card = get().nodes.find((n) => n.id === id)?.data;
      const ia = withoutIaField(card?.ia, key);
      if (!card || ia === card.ia) return;
      record();
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ia } } : n)) });
      touch();
    },
    acceptIaFiche: (id, key, text) => {
      const value = text.trim();
      const card = get().nodes.find((n) => n.id === id)?.data;
      if (!card || !value) return;
      record();
      const fiche = setFicheField(card.fiche, key, value);
      set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, fiche, ia: withIaField(n.data.ia, key) } } : n)) });
      touch();
      get().logAtelier("sheet", card.title, countWords(value));
    },
    // ---------- Images de référence générées (1.10.0) ----------
    // L'image n'entre que sur « Garder » : fichier écrit d'abord, puis une seule action (updateCard, ou la carte
    // Image dans une transaction), donc une étape d'historique. Le journal reçoit sa ligne, hors historique.
    photoGenerate: false,
    openImageGen: (target) => set({ photoTarget: target, photoGenerate: true, dialog: "photos" }),
    keepGeneratedImage: async (image, source) => {
      const target = get().photoTarget;
      const ext = IMAGE_EXT[image.mime];
      if (!target || !ext) return false;
      const name = `${newId()}.${ext}`;
      try {
        await storage.writeMedia(name, image.data);
      } catch (err) {
        console.error(err);
        return false;
      }
      const t = getT();
      const mark = iaImageSource(source.provider, source.model);
      const credit = fmt(t.imageGen.credit, { source: readIaImageSource(mark, t.ai.providers) });
      const extra = { model: source.model, detail: source.detail };
      // Couverture ou affiche du projet (#52) : marquée comme image de l'IA, et journalisée.
      if (target.kind === "cover") {
        get().setCoverVisual(name, { ia: mark });
        get().logAtelier("image", get().title || t.home.untitled, 0, extra);
        return true;
      }
      if (target.kind === "canvas") {
        const title = (source.title ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || t.imageGen.cardTitle;
        const id = transaction("", () => {
          const id = get().addResearchCard({ type: "image", title, html: "", image: name, fiche: { publication: credit } }, target.at);
          set({ nodes: get().nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, iaImages: { [name]: mark } } } : n)) });
          return id;
        });
        set({ focusId: id });
        get().logAtelier("image", title, 0, extra);
        return true;
      }
      // Pas d'image générée dans le texte d'une scène (sa marque d'IA n'aurait pas de carte où vivre).
      if (target.kind === "text") return false;
      const card = get().nodes.find((n) => n.id === target.id)?.data;
      if (!card) return false;
      const iaImages = { ...(iaImagesOf(card) ?? {}), [name]: mark };
      // Image d'une carte, ou galerie sans image principale : elle devient l'image principale. Sinon, la galerie.
      const main = target.kind === "card" || !card.image;
      // Une carte Image sans référence reçoit le crédit, au même endroit que celui d'une photo libre.
      const fiche = card.type === "image" && main && !card.fiche?.url ? { fiche: { ...card.fiche, publication: credit } } : {};
      get().updateCard(card.id, main ? { image: name, iaImages, ...fiche } : { images: [...(card.images ?? []), name], iaImages });
      get().logAtelier("image", card.title, 0, extra);
      return true;
    },
  };
  // Toute action est une transaction : quoi qu'elle appelle, elle fait au plus une étape d'historique.
  const wrapped = { ...api } as Record<string, unknown>;
  for (const [key, value] of Object.entries(api)) {
    if (typeof value !== "function") continue;
    const action = value as (...args: unknown[]) => unknown;
    wrapped[key] = (...args: unknown[]) => inTransaction(() => action(...args));
  }
  return wrapped as unknown as CosmosState;
});

/**
 * Assistant externe (#62) : écrit l'instantané du projet ouvert pour le serveur MCP, s'il est ouvert à l'assistant
 * (après chaque enregistrement, au plus toutes les quelques secondes ; `now` : tout de suite, quand l'auteur vient
 * de l'ouvrir à l'assistant).
 */
export function publishOpenProject(now = false) {
  const id = storage.current?.();
  if (!id || !mcpAllows(useSettings.getState().mcp, id)) return;
  publishMcp(
    id,
    () => {
      const s = useCosmos.getState();
      // Accès retiré entre-temps : rien ne part (l'instantané vient d'être effacé).
      if (s.screen !== "project" || storage.current?.() !== id || !mcpAllows(useSettings.getState().mcp, id)) return null;
      const interactive = s.kind !== "scenario" && showsInteractive(s.metaKeep, useSettings.getState().experimental);
      return { title: s.title, kind: s.kind, nodes: s.nodes, edges: s.edges, plan: s.plan, manuscript: s.manuscript, screenplay: s.screenplay, pitch: s.pitch, access: useSettings.getState().mcp.projects[id], interactive, metaKeep: s.metaKeep, imageStyle: s.imageStyle };
    },
    now,
  );
}

/**
 * Roman interactif (lot 2) : une scène renommée, ou dont le titre entre en collision avec une autre (ou en sort),
 * change de nom (choices.ts, `sceneSlugs`) ; les choix qui y mènent suivent, dans la même étape d'historique.
 * Les noms ne dépendent pas de l'ordre : déplacer une scène ne renomme rien.
 */
useCosmos.subscribe((s, prev) => {
  if (!followSceneNames || s.nodes === prev.nodes || s.screen !== "project" || !isInteractiveMeta(s.metaKeep)) return;
  const renamed = renameTargets(s.manuscript, interactiveSlugs(prev.nodes, prev.plan), interactiveSlugs(s.nodes, s.plan));
  if (renamed !== s.manuscript) useCosmos.setState({ manuscript: renamed });
});

/**
 * Roman interactif, lot 12 (#92) : les numéros des sections se figent. Une scène ajoutée, retirée ou devenue le
 * départ : les numéros gardés dans cosmos.json suivent (sections.ts), hors historique.
 */
useCosmos.subscribe((s, prev) => {
  if (!followSceneNames || s.screen !== "project" || !isInteractiveMeta(s.metaKeep)) return;
  if (s.nodes === prev.nodes && s.plan === prev.plan && s.screen === prev.screen) return;
  s.freezeSections();
});

/**
 * Enchaînements à relire (#120) : une scène nouvelle (ou coupée) est retenue avec sa voisine sans rien faire relire,
 * et au premier passage tout l'ordre du moment est validé. Hors historique, dans `metaKeep` (clé `transitions`).
 */
useCosmos.subscribe((s, prev) => {
  if (!followSceneNames || s.screen !== "project") return;
  if (s.nodes === prev.nodes && s.plan === prev.plan && s.screenplay === prev.screenplay && s.screen === prev.screen && s.metaKeep === prev.metaKeep) return;
  // Après l'action entière : une scène coupée reçoit sa carte puis sa place dans le plan en deux temps, et l'ordre
  // intermédiaire la retiendrait à la mauvaise place.
  if (junctionsQueued) return;
  junctionsQueued = true;
  queueMicrotask(() => {
    junctionsQueued = false;
    useCosmos.getState().syncJunctions();
  });
});

// Rôles changés (l'auteur a désigné ou libéré ce relecteur, lu sur le disque ou réglé ici) : le mode suit (#130).
useCosmos.subscribe((s, prev) => {
  if (s.roles === prev.roles && s.reviewCopy === prev.reviewCopy) return;
  const next = isReviewerOf(storage.current?.()) || s.reviewCopy || isImposedReviewer(s.roles, deviceId());
  if (next !== s.reviewer) useCosmos.setState({ reviewer: next });
});
