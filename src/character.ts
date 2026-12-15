// Fiche d'un personnage : des caractéristiques standard, facultatives, et les questions gardées pour
// plus tard. Fonctions pures.
//
// Dans cartes/<id>.md, deux lignes facultatives du frontmatter :
//   fiche: {"age":"34","metier":"Gardienne de phare"}
//   questions: ["Que cache-t-elle aux autres ?"]
// Les clés de la fiche sont écrites dans le fichier : ne jamais les renommer ni les traduire.

import { PROMISES, readPromises } from "./promises";
import { PLOT_RANK, readRank } from "./plotOrder";
import type { CardData, CardType, Link } from "./types";
import { isCardId } from "./mentions";

/** Caractéristiques standard, dans l'ordre de la fiche. Libellés : `t.character.fields`. */
export const CHARACTER_FIELDS = [
  "role",
  "genre",
  "age",
  "metier",
  "surnoms",
  "origine",
  "apparence",
  "personnalite",
  "voix",
  "objectif",
  "besoin",
  "blessure",
  "motivation",
  "force",
  "faille",
  "peur",
  "secret",
  "relations",
  "arcType",
  "arc",
  // Bible v2 : accroche d'une ligne, arc en deux temps, personnage principal (valeur « oui » ou absente).
  "accroche",
  "debut",
  "fin",
  "principal",
  // Bible v2, lot 4 (bible de série) : enjeux à trois étages et consigne d'écriture, facultatifs.
  "enjeuExt",
  "enjeuRel",
  "enjeuInt",
  "ecriture",
  // Bible v2, lot 7 : profondeur (Final Draft, et l'échange sur les cartes d'une bible), sous « Ajouter si utile ».
  "paradoxe",
  "dilemme",
  "croyance",
  "valeur",
  "angleMort",
  "strategie",
] as const;
export type CharacterField = (typeof CHARACTER_FIELDS)[number];

/**
 * Moteur d'un personnage, en tête de sa fiche dans la Bible : trois cases lues d'un coup d'œil.
 * Un antagoniste (rôle qui le dit) montre ce qui le pousse, sa force et sa faille.
 */
export const MOTOR_FIELDS = ["objectif", "besoin", "blessure"] as const satisfies readonly CharacterField[];
export const ANTAGONIST_FIELDS = ["motivation", "force", "faille"] as const satisfies readonly CharacterField[];

/** Le rôle saisi désigne un antagoniste (en français ou en anglais, casse et accents ignorés). */
export const isAntagonist = (card: Pick<CardData, "fiche">) => /antagon|villain|m[ée]chant|nemesis|n[ée]m[ée]sis/i.test(card.fiche?.role ?? "");

/** Cases du moteur pour ce personnage. */
export const motorFields = (card: Pick<CardData, "fiche">): readonly CharacterField[] => (isAntagonist(card) ? ANTAGONIST_FIELDS : MOTOR_FIELDS);

/** Types d'arc : valeurs écrites dans le fichier (`arcType`), jamais traduites. Libellés : `t.character.arcTypes`. */
export const ARC_TYPES = ["positif", "negatif", "plat"] as const;
export type ArcType = (typeof ARC_TYPES)[number];
export const isArcType = (v: unknown): v is ArcType => typeof v === "string" && (ARC_TYPES as readonly string[]).includes(v);

/** Champs d'un personnage montrés hors de la liste de la fiche : en-tête (accroche, principal) et arc. */
export const CHARACTER_HEAD_FIELDS = ["arcType", "arc", "accroche", "debut", "fin", "principal"] as const satisfies readonly CharacterField[];

/** Valeur écrite pour un personnage principal (jamais traduite). */
export const PRINCIPAL = "oui";
export const isPrincipal = (card: Pick<CardData, "type" | "fiche">) => card.type === "personnage" && card.fiche?.principal === PRINCIPAL;

/** Champs montrés ailleurs que dans la liste de la fiche (bande du moteur, choix de l'arc). */
export function bandFields(card: Pick<CardData, "type" | "fiche">): ReadonlySet<string> {
  // Le statut d'une scène a son propre sélecteur (SceneStatusPicker) : pas une ligne de la fiche.
  // Le dépouillement a sa propre section (BreakdownSheet).
  // Le point de vue a sa pastille (PovPicker), à côté du statut.
  // L'intrigue principale (#143) se choisit par l'étoile de sa pastille (onglet Scène).
  if (card.type === "scene") return new Set<string>(["statut", "pov", "intrigue", ...BREAKDOWN_FIELDS]);
  // Couleur d'une intrigue : sa rangée de pastilles à elle (PlotColorPicker), jamais un champ de texte.
  if (card.type === "intrigue") return new Set<string>(["couleur"]);
  return card.type === "personnage" ? new Set<string>([...motorFields(card), ...CHARACTER_HEAD_FIELDS, "couleur"]) : new Set<string>();
}

/** Valeur d'un champ telle qu'on la lit (le type d'arc est une clé, montrée par son libellé). */
export const ficheText = (key: string, value: string, arcLabels?: Record<string, string>) =>
  key === "arcType" || key === "statut" || isChoiceField(key) ? (arcLabels?.[value] ?? value) : value;

/** Fiche d'un lieu (idée reprise de la Bible du fork de NEO). */
export const PLACE_FIELDS = ["epoque", "ambiance", "evenements", "importance"] as const;
/** Fiche d'une intrigue : sa question dramatique et son parcours, du déclencheur à la résolution. */
/** Fiche d'un lien ou d'une image collés : d'où vient l'information. */
export const SOURCE_FIELDS = ["url", "auteur", "publication", "consulte", "retenir", "fiabilite"] as const;
/** Fiche d'un document importé (PDF) : d'où il vient et sa longueur. */
export const DOCUMENT_FIELDS = ["auteur", "publication", "pages", "retenir", "fiabilite"] as const;
/**
 * Fiche d'un épisode de série : numéro (ordre de la saison), synopsis de trois ou quatre phrases, personnage
 * pivot (identifiant d'une carte Personnage). Les fils présents sont les fils du canevas vers les Intrigues.
 */
export const EPISODE_FIELDS = ["numero", "saison", "repere", "synopsis", "pivot"] as const;

// Lot 7 : les cartes du monde. Qui garde un secret, qui appartient à un groupe, qui porte un objet : les fils.
export const EVENT_FIELDS = ["quand", "consequences", "recit"] as const;
export const OBJECT_FIELDS = ["origine", "usage", "symbole", "emplacement"] as const;
export const RULE_FIELDS = ["portee", "exceptions", "cout", "transgression"] as const;
/** Terme du glossaire (#175) : sa définition, d'où vient le mot, ses autres formes (pluriel, féminin, dérivés). */
export const TERM_FIELDS = ["definition", "origine", "variantes"] as const;
export const GROUP_FIELDS = ["nature", "but", "fonctionnement", "ressources"] as const;
export const SECRET_FIELDS = ["verite", "enjeu", "indices", "revelation"] as const;
/** Carte Question : où elle en est (`etat`) et ce qui a été décidé. */
export const QUESTION_FIELDS = ["etat", "decision"] as const;
export const PLOT_FIELDS = ["nature", "question", "enjeu", "declencheur", "obstacles", "tournant", "resolution", "couleur"] as const;
/** Couleur choisie d'une intrigue (#143) : rang dans la palette des points de vue, « 1 » à « 8 ». */
export const PLOT_COLORS = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;

/** Champs de la fiche de chaque type de carte qui en a une. Clés écrites dans le fichier : ne jamais les renommer. */
/** Scène d'un roman : ce qui s'y passe, en une phrase (le scénario garde le sien dans le fichier Fountain). */
/**
 * Dépouillement d'une scène de scénario (1.9.0) : texte libre, une entrée par ligne. Clés écrites dans le fichier,
 * jamais traduites ; une version d'avant les garde sans les montrer (`keep.fiche`). Montrées par BreakdownSheet.
 */
export const BREAKDOWN_FIELDS = ["accessoires", "costumes", "figurants", "vehicules", "cascades", "effets"] as const;
export type BreakdownField = (typeof BREAKDOWN_FIELDS)[number];
export const isBreakdownField = (key: string): key is BreakdownField => (BREAKDOWN_FIELDS as readonly string[]).includes(key);
/** `pov` (1.13.0) : personnage narrateur de la scène (identifiant d'une carte Personnage, voir `CARD_REF_FIELDS`). */
export const SCENE_FIELDS = ["synopsis", "statut", "but", "obstacle", "tournant", "changement", "issue", ...BREAKDOWN_FIELDS, "pov", "intrigue"] as const;

/**
 * Champs qui désignent une autre carte : la fiche garde son identifiant, jamais son nom (un renommage ne touche
 * à rien). Type attendu de la carte désignée. Exports et IA écrivent son titre (`cardRefTitle`).
 */
export const CARD_REF_FIELDS = { pivot: "personnage", pov: "personnage", intrigue: "intrigue" } as const satisfies Partial<Record<string, CardType>>;
export type CardRefField = keyof typeof CARD_REF_FIELDS;
export const isCardRefField = (key: string): key is CardRefField => Object.prototype.hasOwnProperty.call(CARD_REF_FIELDS, key);

/** Carte désignée par un champ-référence, si elle existe encore et a le type attendu (sinon null). */
export function cardRef<T extends Pick<CardData, "id" | "type">>(card: Pick<CardData, "fiche">, key: CardRefField, cards: readonly T[]): T | null {
  const id = card.fiche?.[key];
  if (!id) return null;
  return cards.find((c) => c.id === id && c.type === CARD_REF_FIELDS[key]) ?? null;
}

/** Valeur d'un champ pour un export ou l'IA : le titre de la carte désignée pour un champ-référence (vide si elle n'existe plus). */
export function ficheValue(card: Pick<CardData, "fiche">, key: string, cards: readonly Pick<CardData, "id" | "type" | "title">[]): string {
  if (isCardRefField(key)) return cardRef(card, key, cards)?.title.trim() ?? "";
  return card.fiche?.[key]?.trim() ?? "";
}

/** Point de vue d'une scène : la carte Personnage narratrice, si elle existe encore. */
export const povOf = <T extends Pick<CardData, "id" | "type">>(scene: Pick<CardData, "type" | "fiche">, cards: readonly T[]): T | null =>
  scene.type === "scene" ? cardRef(scene, "pov", cards) : null;

/** Statut d'une scène : valeurs écrites dans le fichier (`fiche.statut`), jamais traduites. Libellés : `t.status.values`. */
// Dans l'ordre où une scène avance. « aecrire » et « revisee » depuis la 1.14.0 (alignés sur Scrivener : To Do,
// Revised Draft) ; une version d'avant garde une valeur qu'elle ne connaît pas (keep.fiche) sans l'afficher.
export const SCENE_STATUSES = ["aecrire", "brouillon", "revoir", "revisee", "fini"] as const;
export type SceneStatus = (typeof SCENE_STATUSES)[number];
export const isSceneStatus = (v: unknown): v is SceneStatus => typeof v === "string" && (SCENE_STATUSES as readonly string[]).includes(v);
export const sceneStatus = (card: Pick<CardData, "type" | "fiche">): SceneStatus | null => (card.type === "scene" && isSceneStatus(card.fiche?.statut) ? card.fiche!.statut as SceneStatus : null);

export const SHEET_FIELDS: Partial<Record<CardType, readonly string[]>> = {
  scene: SCENE_FIELDS,
  // Couleur d'un personnage (#173) : ses traits dans le ruban agrandi, comme une intrigue.
  personnage: [...CHARACTER_FIELDS, "couleur"],
  lieu: PLACE_FIELDS,
  intrigue: PLOT_FIELDS,
  episode: EPISODE_FIELDS,
  lien: SOURCE_FIELDS,
  image: SOURCE_FIELDS,
  document: DOCUMENT_FIELDS,
  evenement: EVENT_FIELDS,
  objet: OBJECT_FIELDS,
  regle: RULE_FIELDS,
  terme: TERM_FIELDS,
  groupe: GROUP_FIELDS,
  secret: SECRET_FIELDS,
  question: QUESTION_FIELDS,
};
export type SheetField =
  | CharacterField
  | (typeof PLACE_FIELDS)[number]
  | (typeof PLOT_FIELDS)[number]
  | (typeof SOURCE_FIELDS)[number]
  | (typeof DOCUMENT_FIELDS)[number]
  | (typeof SCENE_FIELDS)[number]
  | (typeof EPISODE_FIELDS)[number]
  | (typeof EVENT_FIELDS)[number]
  | (typeof OBJECT_FIELDS)[number]
  | (typeof RULE_FIELDS)[number]
  | (typeof TERM_FIELDS)[number]
  | (typeof GROUP_FIELDS)[number]
  | (typeof SECRET_FIELDS)[number]
  | (typeof QUESTION_FIELDS)[number]
  | "certitude";

/**
 * Champs à choix : valeurs écrites dans le fichier, jamais traduites (libellés : `t.fiche.values`). Une valeur
 * inconnue est ignorée à la lecture. `certitude` (lot 7) vaut pour toute fiche sauf celle d'une scène, qui a
 * déjà son statut.
 */
export const CHOICE_FIELDS = {
  certitude: ["etabli", "provisoire", "explorer"],
  etat: ["ouverte", "decidee", "abandonnee"],
  repere: ["milieu", "final"],
  // Scène : finit-elle mieux ou moins bien pour le héros ? Dessine la courbe du récit (ruban) et celles des
  // personnages (Statistiques). Dans l'ordre du menu, du plus haut au plus bas (« beaucoup » depuis novembre 2026 ;
  // une version d'avant garde ces deux valeurs telles quelles, comme un champ inconnu).
  issue: ["beaucoupMieux", "mieux", "pareil", "pire", "beaucoupPire"],
} as const satisfies Partial<Record<SheetField, readonly string[]>>;
export type ChoiceField = keyof typeof CHOICE_FIELDS;
export const isChoiceField = (key: string): key is ChoiceField => key in CHOICE_FIELDS;
export type IssueValue = (typeof CHOICE_FIELDS.issue)[number];
export const isIssueValue = (v: unknown): v is IssueValue => typeof v === "string" && (CHOICE_FIELDS.issue as readonly string[]).includes(v);

/** Ce qu'une réponse « la scène finit » ajoute à une courbe : de +2 (beaucoup mieux) à −2 (beaucoup moins bien). */
const ISSUE_STEP: Readonly<Record<IssueValue, number>> = { beaucoupMieux: 2, mieux: 1, pareil: 0, pire: -1, beaucoupPire: -2 };
export const issueStep = (value: string | undefined): number | null => (isIssueValue(value) ? ISSUE_STEP[value] : null);

/**
 * Réponses d'une scène pour d'autres personnages que son narrateur (« Pour Marc, la scène finit… ») : clé `issues` de la
 * fiche d'une scène, écrite « <id>=<valeur>;<id>=<valeur> » (une version d'avant la garde comme un champ inconnu). Hors
 * de `SHEET_FIELDS` : ni exportée, ni montrée par `CardSheet`, ni envoyée à l'IA ; seulement lue par les courbes.
 */
export const ISSUES_FOR = "issues";

/** Réponses par personnage, lues dans `fiche.issues` : identifiants valides et valeurs connues seulement. */
export function issuesFor(text: string | undefined): Map<string, IssueValue> {
  const out = new Map<string, IssueValue>();
  for (const part of (text ?? "").split(";")) {
    const [id, value] = part.split("=").map((x) => x.trim());
    if (isCardId(id) && id.length <= 64 && isIssueValue(value)) out.set(id, value);
  }
  return out;
}

const writeIssuesFor = (map: ReadonlyMap<string, string>) => [...map].map(([id, v]) => `${id}=${v}`).join(";");

/** Fiche après avoir posé (ou retiré, valeur vide) la réponse d'un personnage. undefined quand plus rien n'est rempli. */
export function withIssueFor(fiche: Record<string, string> | undefined, characterId: string, value: string): Record<string, string> | undefined {
  const map = issuesFor(fiche?.[ISSUES_FOR]);
  if (isIssueValue(value)) map.set(characterId, value);
  else map.delete(characterId);
  const next = { ...(fiche ?? {}) };
  if (map.size > 0) next[ISSUES_FOR] = writeIssuesFor(map);
  else delete next[ISSUES_FOR];
  return Object.keys(next).length > 0 ? next : undefined;
}

export const sheetFields = (type: CardType): readonly SheetField[] => {
  const own = (SHEET_FIELDS[type] ?? []) as readonly SheetField[];
  return own.length > 0 && type !== "scene" ? [...own, "certitude"] : own;
};

/** Question tranchée (décidée ou abandonnée) : elle passe en fin de rubrique, en gris. */
export const isSettledQuestion = (card: Pick<CardData, "type" | "fiche">) => card.type === "question" && (card.fiche?.etat === "decidee" || card.fiche?.etat === "abandonnee");

/** Champs courts (une ligne) ; les autres sont des zones de texte qui grandissent. */
/** Textes longs : toute la largeur de la fiche (CardSheet). */
export const WIDE_FIELDS: ReadonlySet<SheetField> = new Set(["synopsis", "definition"]);
export const SHORT_FIELDS: ReadonlySet<SheetField> = new Set(["numero", "saison", "quand", "fiabilite", "role", "genre", "age", "metier", "surnoms", "origine", "epoque", "nature", "url", "auteur", "publication", "consulte", "pages"]);

/** Adresse web d'une source, si elle en a une valide (http ou https). */
export function sourceUrl(card: Pick<CardData, "type" | "fiche">): string | null {
  const url = card.type === "lien" || card.type === "image" ? card.fiche?.url?.trim() : "";
  return url && /^https?:\/\/\S+$/i.test(url) ? url : null;
}

/** Ce que l'affiche d'un personnage montre sous son nom, dans cet ordre (idée reprise de la Bible du fork de NEO). */
export const POSTER_FIELDS: readonly CharacterField[] = ["genre", "age", "metier", "role"];

/** Surnoms d'un personnage, séparés par des virgules dans la fiche. */
export const nicknames = (card: Pick<CardData, "fiche">) =>
  (card.fiche?.surnoms ?? "").split(/[,;]/).map((n) => n.trim()).filter(Boolean);

const MAX_VALUE = 2000;
const MAX_QUESTIONS = 200;

/** Fiche lue sur disque : seules les clés connues et les textes sont gardés. */
export function readFiche(raw: unknown, type: CardType = "personnage"): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const key of sheetFields(type)) {
    const value = (raw as Record<string, unknown>)[key];
    if (typeof value !== "string" || !value.trim()) continue;
    if (key === "arcType" && !isArcType(value)) continue;
    if (key === "statut" && !isSceneStatus(value)) continue;
    if (key === "principal" && value !== PRINCIPAL) continue;
    if (key === "couleur" && !(PLOT_COLORS as readonly string[]).includes(value)) continue;
    if (isChoiceField(key) && !(CHOICE_FIELDS[key] as readonly string[]).includes(value)) continue;
    out[key] = value.slice(0, MAX_VALUE);
  }
  if (type === "scene") {
    const others = issuesFor(String((raw as Record<string, unknown>)[ISSUES_FOR] ?? ""));
    if (others.size > 0) out[ISSUES_FOR] = writeIssuesFor(others);
    // Promesses ouvertes (#176) : une par ligne, relues par promises.ts.
    const promises = readPromises(String((raw as Record<string, unknown>)[PROMISES] ?? ""));
    if (promises.length > 0) out[PROMISES] = promises.join("\n");
  }
  // Rang de l'intrigue dans l'ordre du projet (#158, plotOrder.ts) : clé cachée, comme `issues`.
  if (type === "intrigue") {
    const rank = readRank((raw as Record<string, unknown>)[PLOT_RANK]);
    if (rank !== null) out[PLOT_RANK] = String(rank);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Questions lues sur disque : des textes non vides, sans doublon. */
export function readQuestions(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const list = [...new Set(raw.filter((q): q is string => typeof q === "string").map((q) => q.trim()).filter(Boolean))].slice(0, MAX_QUESTIONS);
  return list.length > 0 ? list : undefined;
}

/** Fiche après modification d'un champ (vidé : retiré). undefined quand plus rien n'est rempli. */
export function setFicheField(fiche: Record<string, string> | undefined, key: SheetField, value: string): Record<string, string> | undefined {
  const next = { ...(fiche ?? {}) };
  if (value.trim()) next[key] = value;
  else delete next[key];
  return Object.keys(next).length > 0 ? next : undefined;
}

export const ficheCount = (card: Pick<CardData, "fiche">) => Object.values(card.fiche ?? {}).filter((v) => v.trim()).length;

/**
 * Deux textes de question identiques aux espaces près : les questions livrées ont une espace fine insécable
 * avant « ? » (1.7.4), celles gardées par les projets d'avant une espace ordinaire.
 */
export const sameQuestion = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** Questions de la carte, plus une. Même tableau si elle y est déjà. */
export function addQuestion(list: string[] | undefined, question: string): string[] | undefined {
  const q = question.trim();
  if (!q || list?.some((x) => sameQuestion(x, q))) return list;
  return [...(list ?? []), q];
}

/** Questions de la carte, moins une. undefined quand il n'en reste aucune. */
export function removeQuestion(list: string[] | undefined, question: string): string[] | undefined {
  if (!list?.some((x) => sameQuestion(x, question))) return list;
  const next = list.filter((q) => !sameQuestion(q, question));
  return next.length > 0 ? next : undefined;
}

/**
 * Anciennes cartes Question créées par « Je ne sais pas encore » (versions précédentes) : sans texte,
 * reliées par un seul fil, étiqueté « à creuser », à un personnage dont elles portent le nom en tête.
 * Rend, pour chacune, le personnage et la question à ranger dans sa carte.
 */
export function legacyParkedCards(cards: CardData[], links: Pick<Link, "source" | "target" | "label">[], labels: string[]): { cardId: string; characterId: string; question: string }[] {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const found: { cardId: string; characterId: string; question: string }[] = [];
  for (const card of cards) {
    if (card.type !== "question" || (card.html && card.html !== "<p></p>") || card.image) continue;
    const own = links.filter((l) => l.source === card.id || l.target === card.id);
    if (own.length !== 1 || !labels.includes(own[0].label)) continue;
    const other = byId.get(own[0].source === card.id ? own[0].target : own[0].source);
    if (!other || other.type !== "personnage") continue;
    const name = other.title.trim();
    const title = card.title.trim();
    const question = name && title.startsWith(`${name} : `) ? title.slice(name.length + 3).trim() : name ? "" : title;
    if (question) found.push({ cardId: card.id, characterId: other.id, question });
  }
  return found;
}
