// @vitest-environment happy-dom
// Mode Relecteur et suggestions (#130) : format des suggestions, texte tenu, acceptation, reprise d'un .zip.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { EMPTY_PLAN } from "../plan";
import { commentsFile, readCommentsFile, replaceCommented, sameButComments, withoutCommentMarks } from "../comments";
import { readEntries } from "../commentsZip";
import { bubbleActions } from "../formatBar";

const state = () => useCosmos.getState();
const ID = "cmt0000001";

describe("suggestions dans le fichier des commentaires", () => {
  it("écrites sous la citation, relues ; une suppression s'écrit « >> » seul", () => {
    const file = commentsFile([
      { id: ID, date: "2026-11-30T10:00:00", text: "Plus simple ?", quote: "il pleuvait des cordes", suggestion: "il pleuvait" },
      { id: "cmt0000002", date: "2026-11-30T10:01:00", text: "", quote: "vraiment", suggestion: "" },
    ])!;
    expect(file).toContain("> il pleuvait des cordes\n>> il pleuvait\nPlus simple ?");
    expect(file).toContain("> vraiment\n>>");
    const back = readCommentsFile(file);
    expect(back[0]).toMatchObject({ suggestion: "il pleuvait", text: "Plus simple ?" });
    expect(back[1].suggestion).toBe("");
  });

  it("un commentaire ordinaire n'a pas de suggestion ; « >> » plus bas reste du texte", () => {
    const back = readCommentsFile(commentsFile([{ id: ID, date: "2026-11-30T10:00:00", text: "Ligne\n>> pas une suggestion", quote: "q" }])!);
    expect(back[0].suggestion).toBeUndefined();
    expect(back[0].text).toBe("Ligne\n>> pas une suggestion");
  });

  it("remplace le passage marqué, ou rien si la marque a disparu", () => {
    const html = `<p>Il <span data-comment="${ID}">pleuvait des cordes</span> ce soir.</p>`;
    expect(replaceCommented(html, ID, "pleuvait")).toBe("<p>Il pleuvait ce soir.</p>");
    expect(replaceCommented(html, ID, "")).toBe("<p>Il  ce soir.</p>");
    expect(replaceCommented("<p>Il pleut.</p>", ID, "x")).toBeNull();
    expect(withoutCommentMarks(html)).toBe(withoutCommentMarks("<p>Il pleuvait des cordes ce soir.</p>"));
  });

  it("scénarios égaux à leurs notes de commentaire près", () => {
    type S = { elements: { type: string; text: string; comments?: string[] }[] };
    const a: S = { elements: [{ type: "action", text: "Il pleut." }] };
    expect(sameButComments(a, { elements: [{ type: "action", text: "Il pleut.", comments: [ID] }] })).toBe(true);
    expect(sameButComments(a, { elements: [{ type: "action", text: "Il neige." }] })).toBe(false);
  });

  it("la bulle du relecteur ne garde que « Commenter »", () => {
    const actions = [{ key: "bold" }, { key: "comment" }, { key: "chutier" }];
    expect(bubbleActions(actions, false, true)).toEqual([{ key: "comment" }]);
  });

  it("lit commentaires/ et auteurs/ d'un .zip, même sous un dossier, rien d'autre", () => {
    const out = readEntries({
      "Roman/commentaires/sc00000001.md": commentsFile([{ id: ID, date: "2026-11-30T10:00:00", text: "Bien", quote: "q" }])!,
      "Roman/auteurs/abcdefabcdefabcd.md": "name: Eddy\n",
      "Roman/cartes/sc00000001.md": "---\nid: sc00000001\n---\n",
      "../commentaires/sc00000002.md": "## x",
    });
    expect(Object.keys(out.comments)).toEqual(["sc00000001"]);
    expect(Object.keys(out.authors)).toEqual(["abcdefabcdefabcd"]);
  });
});

describe("mode Relecteur dans le store", () => {
  let scene = "";
  beforeEach(async () => {
    localStorage.clear();
    useSettings.setState({ lang: "fr" });
    useCosmos.setState({ loaded: false, screen: "home", projects: [], nodes: [], frames: [], edges: [], screenplay: null, savedScreenplay: null, plan: EMPTY_PLAN, manuscript: {}, comments: {}, lastFiles: {}, conflicts: [], past: [], future: [], reviewer: false });
    await state().start();
    await state().createProject({ title: "Pluie", kind: "roman" });
    scene = state().addCard({ x: 0, y: 0 }, "scene");
    state().updateCard(scene, { title: "Le soir" });
    state().setManuscriptText(scene, "<p>Il pleuvait des cordes ce soir.</p>");
  });
  afterEach(() => useSettings.setState({ lang: "en" }));

  it("le relecteur commente et suggère, mais ne change pas le texte", () => {
    state().setReviewer(true);
    state().setManuscriptText(scene, "<p>Il neigeait ce soir.</p>");
    expect(state().manuscript[scene]).toBe("<p>Il pleuvait des cordes ce soir.</p>");
    const marked = `<p>Il <span data-comment="${ID}">pleuvait des cordes</span> ce soir.</p>`;
    state().setManuscriptText(scene, marked);
    expect(state().manuscript[scene]).toBe(marked);
    state().addComment(scene, ID, "pleuvait des cordes");
    state().setSuggestion(scene, ID, "pleuvait");
    expect(state().comments[scene][0].suggestion).toBe("pleuvait");
    // Il ne peut pas accepter lui-même.
    return state().acceptSuggestion(scene, ID).then((ok) => expect(ok).toBe(false));
  });

  it("le réglage vaut pour ce projet sur cet appareil", async () => {
    const { storage } = await import("../storage");
    const { isReviewerOf } = await import("../reviewer");
    state().setReviewer(true);
    expect(isReviewerOf(storage.current?.())).toBe(true);
    expect(isReviewerOf("autre-projet")).toBe(false);
    state().setReviewer(false);
    expect(state().reviewer).toBe(false);
  });

  it("l'auteur accepte : passage remplacé, version gardée, commentaire résolu", async () => {
    state().setManuscriptText(scene, `<p>Il <span data-comment="${ID}">pleuvait des cordes</span> ce soir.</p>`);
    state().addComment(scene, ID, "pleuvait des cordes");
    state().setSuggestion(scene, ID, "pleuvait");
    expect(await state().acceptSuggestion(scene, ID)).toBe(true);
    expect(state().manuscript[scene]).toBe("<p>Il pleuvait ce soir.</p>");
    expect(state().comments[scene][0].resolved).toBe(true);
    const { storage } = await import("../storage");
    expect(Object.values(await storage.readVersions(scene)).some((v) => v.includes("pleuvait des cordes"))).toBe(true);
  });

  it("refuser résout le commentaire et garde la suggestion lisible", () => {
    state().addComment(scene, ID, "pleuvait des cordes");
    state().setSuggestion(scene, ID, "pleuvait");
    state().refuseSuggestion(scene, ID);
    expect(state().comments[scene][0]).toMatchObject({ resolved: true, suggestion: "pleuvait" });
  });

  it("reprend les commentaires d'un .zip et retrouve leur passage", async () => {
    const { zipSync, strToU8 } = await import("fflate");
    const zip = zipSync({
      [`Pluie/commentaires/${scene}.md`]: strToU8(commentsFile([{ id: ID, date: "2026-11-30T10:00:00", text: "Trop long", quote: "des cordes", suggestion: "" }])!),
      [`Pluie/manuscrit/${scene}.md`]: strToU8("Il neigeait."),
    });
    const out = await state().importComments(zip);
    expect(out).toEqual({ added: 1, detached: 0 });
    expect(state().manuscript[scene]).toContain(`data-comment="${ID}"`);
    expect(state().manuscript[scene]).toContain("pleuvait");
    expect(await state().importComments(zip)).toEqual({ added: 0, detached: 0 });
  });
});
