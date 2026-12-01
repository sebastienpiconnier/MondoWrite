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
    expect(state().manuscript[scene]).toBe(`<p>Il <span data-comment="${ID}">pleuvait</span> ce soir.</p>`);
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

describe("rôles et suggestions acceptées (#130, retours du 1er décembre)", () => {
  it("rôles relus prudemment, demande montrée tant qu'elle n'est pas refusée", async () => {
    const { readRoles, withRole, withDeclined, pendingRequest, sharedPeople } = await import("../roles");
    const { authorFile } = await import("../authors");
    const dev = "abcdefabcdefabcd";
    expect(readRoles({ [dev]: { role: "reviewer" }, x: { role: "reviewer" }, ["bbbbbbbbbbbbbbbb"]: { role: "boss" } })).toEqual({ [dev]: { role: "reviewer" } });
    let roles = withRole({}, dev, "reviewer");
    expect(pendingRequest(roles, dev, 1000)).toBe(1000);
    roles = withDeclined(roles, dev, 2000);
    expect(pendingRequest(roles, dev, 1000)).toBe(0);
    expect(pendingRequest(roles, dev, 3000)).toBe(3000);
    expect(withRole(roles, dev, null)).toEqual({});
    const people = sharedPeople({ [dev]: authorFile({ name: "Eddy", color: "", comments: [], extra: [], request: 1764576000000 }) }, roles, "cccccccccccccccc");
    expect(people[0]).toMatchObject({ name: "Eddy", reviewer: true, request: 1764576000000, me: false });
  });

  it("une suggestion acceptée garde le texte remplacé, et y revient", () => {
    const file = commentsFile([{ id: ID, date: "2026-12-01T09:00:00", text: "", quote: "des cordes", suggestion: "à verse", replaced: "des cordes", resolved: true }])!;
    expect(file).toContain(">> à verse\n>>- des cordes");
    expect(readCommentsFile(file)[0]).toMatchObject({ suggestion: "à verse", replaced: "des cordes", resolved: true });
  });
});

describe("relecteur imposé et retour sur une acceptation", () => {
  let scene = "";
  beforeEach(async () => {
    localStorage.clear();
    useSettings.setState({ lang: "fr" });
    useCosmos.setState({ loaded: false, screen: "home", projects: [], nodes: [], frames: [], edges: [], screenplay: null, savedScreenplay: null, plan: EMPTY_PLAN, manuscript: {}, comments: {}, lastFiles: {}, conflicts: [], past: [], future: [], reviewer: false, roles: {}, reviewCopy: false });
    await state().start();
    await state().createProject({ title: "Pluie", kind: "roman" });
    scene = state().addCard({ x: 0, y: 0 }, "scene");
    state().setManuscriptText(scene, `<p>Il <span data-comment="${ID}">pleuvait des cordes</span> ce soir.</p>`);
  });
  afterEach(() => useSettings.setState({ lang: "en" }));

  it("l'auteur désigne ce relecteur : il ne sort pas seul du mode, il demande à écrire", async () => {
    const { deviceId } = await import("../projectLock");
    const { readAuthorFile } = await import("../authors");
    useCosmos.setState({ roles: { [deviceId()]: { role: "reviewer" } } });
    expect(state().reviewer).toBe(true);
    state().setReviewer(false);
    expect(state().reviewer).toBe(true);
    state().setRole(deviceId(), false);
    expect(state().roles[deviceId()]).toBeDefined();
    state().requestWrite();
    expect(readAuthorFile(state().authors[deviceId()]).request).toBeGreaterThan(0);
    // L'auteur l'a libéré (rôle retiré, lu sur le disque) : le mode tombe.
    useCosmos.setState({ roles: {} });
    expect(state().reviewer).toBe(false);
  });

  it("une copie pour relecture s'ouvre en mode Relecteur", async () => {
    const { unzipSync, strFromU8 } = await import("fflate");
    const zip = await state().projectZip({ review: true });
    const meta = JSON.parse(strFromU8(unzipSync(zip!.data)["cosmos.json"]));
    expect(meta.reviewCopy).toBe(true);
    expect(zip!.name).toContain("(relecture)");
  });

  it("revenir sur une acceptation rend le texte d'avant et rouvre la proposition", async () => {
    state().addComment(scene, ID, "pleuvait des cordes");
    state().setSuggestion(scene, ID, state().commentedText(scene, ID));
    expect(state().comments[scene][0].suggestion).toBe("pleuvait des cordes");
    state().setSuggestion(scene, ID, "pleuvait à verse");
    expect(await state().acceptSuggestion(scene, ID)).toBe(true);
    expect(state().manuscript[scene]).toContain("pleuvait à verse");
    expect(state().comments[scene][0]).toMatchObject({ resolved: true, replaced: "pleuvait des cordes" });
    expect(state().undoSuggestion(scene, ID)).toBe(true);
    expect(state().manuscript[scene]).toContain(`<span data-comment="${ID}">pleuvait des cordes</span>`);
    expect(state().comments[scene][0].resolved).toBeUndefined();
    expect(state().comments[scene][0].replaced).toBeUndefined();
  });
});
