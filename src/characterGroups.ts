// Personnages regroupés dans la Bible (#162) : par rôle (champ Rôle de la fiche, texte libre) ou par groupe (cartes
// Groupe reliées au personnage par un fil). Rien n'est écrit : c'est une lecture, choisie par un réglage de
// l'appareil (`groupBy` des rubriques de la Bible). Fonctions pures.

import { isPrincipal } from "./character";
import type { CardData } from "./types";

export type CharacterGrouping = "role" | "groupe";
export const CHARACTER_GROUPINGS: readonly CharacterGrouping[] = ["role", "groupe"];
export const isCharacterGrouping = (v: unknown): v is CharacterGrouping => CHARACTER_GROUPINGS.includes(v as CharacterGrouping);

export interface CharacterGroup {
  /** Clé stable du groupe (rôle replié, identifiant de la carte Groupe), "" pour « Sans rôle » ou « Sans groupe ». */
  key: string;
  /** Nom affiché (première forme rencontrée du rôle, titre de la carte Groupe) ; "" pour « Sans rôle » ou « Sans groupe ». */
  label: string;
  /** Personnages dont la fiche est montrée ici, dans l'ordre reçu (la Bible les donne déjà triés). */
  cards: CardData[];
  /** Personnages aussi membres de ce groupe, dont la fiche est montrée dans un groupe plus haut : un renvoi. */
  also: CardData[];
}

/** Rôle replié : casse, accents et espaces ignorés (« Allié », « allie » et « ALLIÉ » font un seul groupe). */
export const roleKey = (role: string, lang: string) =>
  role.normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim().toLocaleLowerCase(lang);

interface Edge {
  source: string;
  target: string;
}

/**
 * Groupes de personnages. `cards` : les personnages dans l'ordre de la rubrique ; `all` : toutes les cartes (pour
 * trouver les cartes Groupe). Les groupes qui comptent un personnage principal d'abord, puis l'ordre alphabétique ;
 * le groupe sans nom (« Sans rôle », « Sans groupe ») à la fin, et seulement s'il a quelqu'un.
 */
export function groupCharacters(cards: readonly CardData[], by: CharacterGrouping, all: readonly CardData[], edges: readonly Edge[], lang: string): CharacterGroup[] {
  const groups = new Map<string, CharacterGroup>();
  const none: CharacterGroup = { key: "", label: "", cards: [], also: [] };
  const groupOf = (key: string, label: string) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, cards: [], also: [] }));
    return g;
  };

  if (by === "role") {
    for (const card of cards) {
      const role = (card.fiche?.role ?? "").trim();
      const key = role ? roleKey(role, lang) : "";
      (key ? groupOf(key, role.replace(/\s+/g, " ")) : none).cards.push(card);
    }
  } else {
    const kinds = new Map(all.map((c) => [c.id, c]));
    const memberships = new Map<string, CardData[]>();
    for (const card of cards) {
      const found: CardData[] = [];
      for (const e of edges) {
        const other = e.source === card.id ? e.target : e.target === card.id ? e.source : null;
        const g = other ? kinds.get(other) : undefined;
        if (g && g.type === "groupe" && !found.includes(g)) found.push(g);
      }
      memberships.set(card.id, found);
      if (found.length === 0) none.cards.push(card);
      for (const g of found) groupOf(g.id, g.title.trim());
    }
    // Ordre des groupes connu d'abord : chaque personnage a sa fiche dans le premier de ses groupes, un renvoi ailleurs.
    const withPrincipal = new Set<string>();
    for (const card of cards) if (isPrincipal(card)) for (const g of memberships.get(card.id) ?? []) withPrincipal.add(g.id);
    const ordered = sortGroups([...groups.values()], withPrincipal, lang);
    const rank = new Map(ordered.map((g, i) => [g.key, i]));
    for (const card of cards) {
      const mine = (memberships.get(card.id) ?? []).map((g) => groups.get(g.id)!).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!);
      mine.forEach((g, i) => (i === 0 ? g.cards : g.also).push(card));
    }
    return none.cards.length > 0 ? [...ordered, none] : ordered;
  }

  const ordered = sortGroups([...groups.values()], new Set([...groups.values()].filter((g) => g.cards.some(isPrincipal)).map((g) => g.key)), lang);
  return none.cards.length > 0 ? [...ordered, none] : ordered;
}

/** Groupes qui comptent un principal d'abord, puis l'ordre alphabétique de leur nom (un groupe sans titre à la fin). */
function sortGroups(groups: CharacterGroup[], withPrincipal: ReadonlySet<string>, lang: string): CharacterGroup[] {
  return [...groups].sort(
    (a, b) =>
      Number(withPrincipal.has(b.key)) - Number(withPrincipal.has(a.key)) ||
      Number(!a.label) - Number(!b.label) ||
      a.label.localeCompare(b.label, lang, { sensitivity: "base" }),
  );
}
