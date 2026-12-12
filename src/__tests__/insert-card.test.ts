// @vitest-environment happy-dom
// « Insérer dans une scène… » (#240) : le texte d'une carte Idée (note, ou fragment déjà écrit qui attend sa place)
// rejoint une scène existante, au début, à la fin ou au curseur du Manuscrit, sans rien perdre.

import { afterEach, describe, expect, it } from "vitest";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { EMPTY_PLAN } from "../plan";
import { canInsertIntoScene, insertNovelText, insertScreenplayText, linkedFirst } from "../insertCard";
import { parse } from "../screenplay/parse";
import { serialize } from "../screenplay/serialize";
import { headingOf, sceneBody } from "../screenplay/sceneText";

const state = () => useCosmos.getState();
const card = (id: string) => state().nodes.find((n) => n.id === id)?.data;

async function project(kind: "roman" | "scenario") {
  localStorage.clear();
  useSettings.setState({ lang: "fr" });
  useCosmos.setState({ loaded: false, screen: "home", projects: [], nodes: [], frames: [], edges: [], screenplay: null, savedScreenplay: null, plan: EMPTY_PLAN, manuscript: {}, lastFiles: {}, past: [], future: [], trash: [], cardCopy: null });
  await state().start();
  await state().createProject({ title: "Phare", kind });
}
afterEach(() => useSettings.setState({ lang: "en" }));

/** Une idée écrite, posée sur le canevas. */
function fragment(html: string, title = "") {
  const id = state().addCard({ x: 0, y: 600 });
  state().updateCard(id, { html });
  if (title) state().updateCard(id, { title });
  return id;
}

describe("insérer : fonctions pures", () => {
  it("roman : avant ou après le texte de la scène ; scène vide : le texte seul", () => {
    expect(insertNovelText("<p>B.</p>", "<p>A.</p>", "start")).toBe("<p>A.</p><p>B.</p>");
    expect(insertNovelText("<p>B.</p>", "<p>A.</p>", "end")).toBe("<p>B.</p><p>A.</p>");
    expect(insertNovelText("", "<p>A.</p>", "end")).toBe("<p>A.</p>");
    expect(insertNovelText("<p>B.</p>", "<p></p>", "end")).toBe("<p>B.</p>");
  });

  it("scénario : un bloc d'action par paragraphe, après le synopsis ou en fin de scène ; aucune réplique devinée", () => {
    const sp = parse("INT. PHARE - NUIT [[cosmos:s1]]\n\n= Inès arrive.\n\nLa mer gronde.\n\nEXT. FALAISE - JOUR [[cosmos:s2]]\n\nLe vent.");
    const start = insertScreenplayText(sp.elements, "s1", "<p>INÈS</p><p>Qui est là ?</p>", "start")!;
    const body = sceneBody(start, headingOf(start, "s1"));
    expect(body.map((el) => [el.type, el.text])).toEqual([
      ["action", "INÈS"],
      ["action", "Qui est là ?"],
      ["action", "La mer gronde."],
    ]);
    const end = insertScreenplayText(sp.elements, "s1", "<p>Fin.</p>", "end")!;
    const text = serialize({ ...sp, elements: end });
    expect(text.indexOf("Fin.")).toBeGreaterThan(text.indexOf("La mer gronde."));
    expect(text.indexOf("Fin.")).toBeLessThan(text.indexOf("EXT. FALAISE"));
    expect(insertScreenplayText(sp.elements, "inconnue", "<p>Fin.</p>", "end")).toBeNull();
    expect(insertScreenplayText(sp.elements, "s1", "", "end")).toBeNull();
  });

  it("ce qui est déjà relié par un fil vient en tête, dans l'ordre reçu ; jamais l'élément lui-même", () => {
    const edges = [{ source: "f", target: "s3" }, { source: "s1", target: "f" }];
    expect(linkedFirst(["s1", "s2", "s3", "f"], "f", edges)).toEqual([
      { id: "s1", linked: true },
      { id: "s3", linked: true },
      { id: "s2", linked: false },
    ]);
  });

  it("seule une Idée peut rejoindre une scène", () => {
    expect(canInsertIntoScene("idee")).toBe(true);
    expect(canInsertIntoScene("personnage")).toBe(false);
    expect(canInsertIntoScene("scene")).toBe(false);
  });
});

describe("insérer dans une scène (store)", () => {
  it("roman : le texte entre à la fin, les fils passent à la scène sans doublon, la carte part à la corbeille", async () => {
    await project("roman");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    state().setManuscriptText(scene, "<p>Avant.</p>");
    const ines = state().addCard({ x: 300, y: 0 }, "personnage");
    state().linkCards(scene, ines, "");
    const f = fragment("<p>Qui est là ?</p>", "Réplique");
    state().linkCards(f, ines, "");
    expect(state().insertIntoScene(f, scene, "end")).toBe(true);
    expect(state().manuscript[scene]).toBe("<p>Avant.</p><p>Qui est là ?</p>");
    expect(card(f)).toBeUndefined();
    expect(state().trash.some((c) => c.id === f)).toBe(true);
    const wires = state().edges.filter((e) => [e.source, e.target].includes(ines));
    expect(wires).toHaveLength(1);
    expect(state().trashNotice?.merged?.inserted).toBe(true);
  });

  it("roman : au début ; « Annuler » remet la carte et le texte d'avant", async () => {
    await project("roman");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    state().setManuscriptText(scene, "<p>Avant.</p>");
    const f = fragment("<p>Ouverture.</p>");
    expect(state().insertIntoScene(f, scene, "start")).toBe(true);
    expect(state().manuscript[scene]).toBe("<p>Ouverture.</p><p>Avant.</p>");
    await Promise.resolve();
    state().undoMerge(state().trashNotice!.merged!.undo);
    expect(state().manuscript[scene]).toBe("<p>Avant.</p>");
    expect(card(f)?.html).toBe("<p>Ouverture.</p>");
  });

  it("refuse une carte vide, un autre type, ou une cible qui n'est pas une scène", async () => {
    await project("roman");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    const empty = state().addCard({ x: 0, y: 300 });
    const ines = state().addCard({ x: 300, y: 0 }, "personnage");
    state().updateCard(ines, { html: "<p>Gardienne.</p>" });
    const f = fragment("<p>Texte.</p>");
    expect(state().insertCardIntoScene(empty, scene, "end")).toBeNull();
    expect(state().insertCardIntoScene(ines, scene, "end")).toBeNull();
    expect(state().insertCardIntoScene(f, ines, "end")).toBeNull();
    expect(card(f)).toBeDefined();
  });

  it("scénario : des blocs d'action dans la scène ; Annuler les retire", async () => {
    await project("scenario");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    state().updateCard(scene, { title: "INT. PHARE - NUIT" });
    const f = fragment("<p>La lampe tourne.</p><p>Inès lève les yeux.</p>");
    expect(state().insertIntoScene(f, scene, "end")).toBe(true);
    const sp = state().screenplay!;
    expect(sceneBody(sp.elements, headingOf(sp.elements, scene)).map((el) => el.text)).toEqual(["La lampe tourne.", "Inès lève les yeux."]);
    expect(card(f)).toBeUndefined();
    await Promise.resolve();
    state().undoMerge(state().trashNotice!.merged!.undo);
    const back = state().screenplay!;
    expect(sceneBody(back.elements, headingOf(back.elements, scene))).toEqual([]);
    expect(card(f)).toBeDefined();
  });

  it("au curseur du Manuscrit : la carte rejoint la scène (fils, corbeille) ; Annuler remet le texte d'avant", async () => {
    await project("roman");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    const ines = state().addCard({ x: 300, y: 0 }, "personnage");
    const f = fragment("<p>Qui est là ?</p>");
    state().linkCards(f, ines, "");
    // La vue a déjà mis le texte au curseur (comme une frappe) : il ne reste que la carte à ranger.
    state().setManuscriptText(scene, "<p>Elle entre.</p><p>Qui est là ?</p>");
    expect(state().absorbCard(f, scene, "<p>Elle entre.</p>")).toBe(true);
    expect(card(f)).toBeUndefined();
    expect(state().edges.some((e) => e.source === scene && e.target === ines)).toBe(true);
    await Promise.resolve();
    state().undoMerge(state().trashNotice!.merged!.undo);
    expect(state().manuscript[scene]).toBe("<p>Elle entre.</p>");
    expect(card(f)).toBeDefined();
  });

  it("le mode Relecteur refuse toute insertion", async () => {
    await project("roman");
    const scene = state().addCard({ x: 0, y: 0 }, "scene");
    const f = fragment("<p>Texte.</p>");
    useCosmos.setState({ reviewer: true });
    expect(state().canInsertInto(scene)).toBe(false);
    expect(state().insertCardIntoScene(f, scene, "end")).toBeNull();
    useCosmos.setState({ reviewer: false });
  });
});
