// Langues chargées à la demande (#192) : toutes les langues ne sont lues à l'ouverture que pour un ancien
// projet qui a de quoi reprendre un texte d'une autre langue. Fichiers fabriqués par `serialize`, comme sur disque.
import { describe, expect, it } from "vitest";
import { needsAllLangs } from "../projectState";
import { serialize } from "../storage";
import type { CardData } from "../types";
import { fr } from "../i18n/fr";

const project = (cards: CardData[], frames: unknown[] = []) =>
  serialize({ meta: { version: 1, title: "K", layout: [], links: [], ...(frames.length ? { frames } : {}) } as never, cards, screenplay: null });
const card = (id: string, type: CardData["type"], html: string, title = "Inès"): CardData => ({ id, type, title, html });

describe("needsAllLangs", () => {
  it("un projet ordinaire ne demande rien de plus", () => {
    const files = project([
      card("p1", "personnage", "<p>Gardienne remplaçante. Ne supporte pas le <strong>silence</strong>.</p>"),
      card("q1", "question", "<p>Pourquoi est-elle partie ?</p>", "Le départ"),
      card("i1", "idee", "<p><strong>Tout en gras</strong></p>"),
    ]);
    expect(needsAllLangs(files)).toBe(false);
    expect(needsAllLangs({})).toBe(false);
  });

  it("une ancienne réponse de l'assistant dans le texte d'un personnage (question en gras, seule sur sa ligne)", () => {
    const files = project([card("p1", "personnage", `<p><strong>${fr.assistant.questions.want}</strong></p><p>Garder le phare.</p>`)]);
    expect(needsAllLangs(files)).toBe(true);
  });

  it("une carte Question sans texte (ancienne question « à creuser »)", () => {
    expect(needsAllLangs(project([card("q1", "question", "", "Inès : Que cache-t-elle ?")]))).toBe(true);
    expect(needsAllLangs(project([card("q1", "question", "<p></p>", "Inès : Que cache-t-elle ?")]))).toBe(true);
  });

  it("un ancien cadre Recherche", () => {
    const files = project([], [{ id: "r", title: "Sources", x: 0, y: 0, width: 300, height: 200, kind: "research" }]);
    expect(needsAllLangs(files)).toBe(true);
  });

  it("des fins de ligne Windows ne changent rien", () => {
    const files = project([card("p1", "personnage", `<p><strong>${fr.assistant.questions.want}</strong></p><p>Garder le phare.</p>`)]);
    const crlf = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, text.replace(/\n/g, "\r\n")]));
    expect(needsAllLangs(crlf)).toBe(true);
  });
});
