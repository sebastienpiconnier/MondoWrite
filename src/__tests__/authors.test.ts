// @vitest-environment happy-dom
// Identité de l'auteur (#128, docs/plan-collaboration.md, lot A) : fichier auteurs/<appareil>.md, un par appareil,
// noms montrés seulement à partir de deux auteurs, titre des commentaires inchangé (lisible par la 1.52.0), verrou.

import { beforeEach, describe, expect, it } from "vitest";
import { authorFile, collabName, commentAuthor, deviceColor, isDeviceId, projectAuthors, readAuthorFile, showsAuthors, withAuthorComment, withAuthorName, type AuthorFiles } from "../authors";
import { commentsFile, type SceneComment } from "../comments";
import { parseLock, serializeLock } from "../lock";
import { EMPTY_PROFILE } from "../profile";
import { deserialize, serialize } from "../storage";
import { isProjectFilePath } from "../storage/paths";
import { deviceId } from "../projectLock";
import { useCosmos } from "../store";
import { useSettings } from "../settings";

const me = (over: Partial<{ device: string; name: string; color: string }> = {}) => ({ device: "ab12cd34", name: "Camille", color: "", ...over });

describe("fichier auteurs/<appareil>.md", () => {
  it("écrit puis relu, lignes inconnues gardées, identifiants douteux écartés", () => {
    const raw = authorFile({ name: "Camille", color: "3", comments: ["abc123def456", "zzz999yyy888"], extra: ["future: oui"] });
    expect(raw).toContain("name: Camille\ncolor: 3\ncomments: abc123def456 zzz999yyy888\nfuture: oui\n");
    expect(readAuthorFile(raw)).toEqual({ name: "Camille", color: "3", comments: ["abc123def456", "zzz999yyy888"], extra: ["future: oui"] });
    expect(authorFile(readAuthorFile(raw))).toBe(raw);
    expect(readAuthorFile("name: X\ncolor: 12\ncomments: ../x abc123def456 abc123def456").comments).toEqual(["abc123def456"]);
    expect(readAuthorFile("color: 12").color).toBe("");
  });

  it("un commentaire entre dans le fichier de l'appareil ; rien ne change, même objet", () => {
    const empty: AuthorFiles = {};
    const one = withAuthorComment(empty, me(), "abc123def456");
    expect(readAuthorFile(one.ab12cd34)).toMatchObject({ name: "Camille", comments: ["abc123def456"] });
    expect(withAuthorComment(one, me(), "abc123def456")).toBe(one);
    const two = withAuthorComment(one, me({ color: "5" }), "zzz999yyy888");
    expect(readAuthorFile(two.ab12cd34)).toMatchObject({ color: "5", comments: ["abc123def456", "zzz999yyy888"] });
    // Appareil ou commentaire douteux : rien.
    expect(withAuthorComment(empty, me({ device: "../x" }), "abc123def456")).toBe(empty);
    expect(withAuthorComment(empty, me(), "../x")).toBe(empty);
  });

  it("le nom suit le profil, mais le fichier n'est jamais créé à l'ouverture", () => {
    expect(withAuthorName({}, me())).toEqual({});
    const files = withAuthorComment({}, me(), "abc123def456");
    expect(withAuthorName(files, me())).toBe(files);
    expect(readAuthorFile(withAuthorName(files, me({ name: "Cam" })).ab12cd34).name).toBe("Cam");
  });

  it("noms montrés seulement à partir de deux auteurs (deux appareils, même nom : seul)", () => {
    const mac = withAuthorComment({}, me(), "abc123def456");
    const ipad = withAuthorComment(mac, me({ device: "ef56gh78" }), "zzz999yyy888");
    expect(showsAuthors(mac)).toBe(false);
    expect(showsAuthors(ipad)).toBe(false);
    const eddy = withAuthorComment(ipad, me({ device: "ij90kl12", name: "Eddy", color: "2" }), "eddy00000001");
    expect(showsAuthors(eddy)).toBe(true);
    expect(commentAuthor(eddy, "eddy00000001")).toEqual({ device: "ij90kl12", name: "Eddy", color: "2" });
    expect(commentAuthor(eddy, "zzz999yyy888")?.name).toBe("Camille");
    expect(commentAuthor(eddy, "inconnu00001")).toBeUndefined();
    expect(projectAuthors(eddy).map((a) => a.device)).toEqual(["ab12cd34", "ef56gh78", "ij90kl12"]);
  });

  it("couleur tirée de l'appareil, stable, de 1 à 8", () => {
    expect(deviceColor("ab12cd34")).toBe(deviceColor("ab12cd34"));
    expect(["1", "2", "3", "4", "5", "6", "7", "8"]).toContain(deviceColor("zz"));
    expect(commentAuthor(withAuthorComment({}, me(), "abc123def456"), "abc123def456")?.color).toBe(deviceColor("ab12cd34"));
  });

  it("nom montré : nom de plume, sinon prénom", () => {
    expect(collabName({ ...EMPTY_PROFILE, firstName: "Eddy", lastName: "F", penName: "E. F." })).toBe("E. F.");
    expect(collabName({ ...EMPTY_PROFILE, firstName: "Eddy", lastName: "F" })).toBe("Eddy");
    expect(collabName(EMPTY_PROFILE)).toBe("");
  });

  it("chemins sûrs : auteurs/<appareil>.md accepté (.zip), le reste refusé", () => {
    expect(isProjectFilePath("auteurs/ab12cd34.md")).toBe(true);
    expect(isProjectFilePath("auteurs/../cosmos.md")).toBe(false);
    expect(isDeviceId("ab12cd34")).toBe(true);
    expect(isDeviceId("../x")).toBe(false);
  });
});

describe("compatibilité avec la 1.52.0", () => {
  // Titre lu par la 1.52.0 (comments.ts) : un titre avec un champ de plus fait sauter, puis effacer, le commentaire.
  const HEAD_152 = /^## ([A-Za-z0-9_-]{6,24}) · (\d{4}-\d{2}-\d{2}T[^\s]+)( · resolved)?$/;

  it("le titre des commentaires ne change pas : l'auteur n'y est jamais écrit", () => {
    const c: SceneComment = { id: "abc123def456", date: "2026-11-30T10:00:00+01:00", text: "Trop tôt.", quote: "six heures" };
    const heads = commentsFile([c, { ...c, id: "zzz999yyy888", resolved: true }])!.split("\n").filter((l) => l.startsWith("## "));
    expect(heads).toHaveLength(2);
    for (const h of heads) expect(HEAD_152.test(h)).toBe(true);
  });

  it("auteurs/ relu et réécrit tel quel, à part des commentaires", () => {
    const other = "name: Eddy\r\ncomments: eddy00000001\r\n";
    const files = { "cosmos.json": JSON.stringify({ title: "K", version: 1, layout: {}, links: [] }), "auteurs/ij90kl12.md": other, "auteurs/../x.md": "name: piège", "auteurs/zz.md": "name: court" };
    const project = deserialize(files)!;
    expect(project.authors).toEqual({ ij90kl12: other });
    expect(serialize(project)["auteurs/ij90kl12.md"]).toBe(other);
  });
});

describe("verrou : le nom de la personne", () => {
  it("écrit et relu ; absent d'un verrou d'avant", () => {
    const lock = { device: "ab12cd34", name: "Mac (ab12)", beat: 1, who: "Camille" };
    expect(parseLock(serializeLock(lock))).toEqual(lock);
    expect(parseLock(JSON.stringify({ device: "ab12cd34", name: "Mac (ab12)", beat: 1 }))).toEqual({ device: "ab12cd34", name: "Mac (ab12)", beat: 1 });
    expect(parseLock(JSON.stringify({ device: "a", beat: 1, who: 3 }))).not.toHaveProperty("who");
  });
});

const state = () => useCosmos.getState();

describe("store : un commentaire porte son auteur", () => {
  beforeEach(async () => {
    localStorage.clear();
    useSettings.setState({ lang: "fr", profile: { ...EMPTY_PROFILE, firstName: "Camille", color: "4" } });
    useCosmos.setState({ loaded: false, screen: "home", projects: [], nodes: [], edges: [], screenplay: null, savedScreenplay: null, paperChosen: false, lastFiles: {} });
    await state().start();
    await state().createProject({ title: "Kerlaouen", kind: "roman" });
  });

  it("écrit dans auteurs/<cet appareil>.md à l'enregistrement, sans toucher au fichier d'un autre", async () => {
    const id = state().addCard({ x: 0, y: 0 }, "scene");
    state().setManuscriptText(id, '<p><span data-comment="abc123def456">six</span> heures</p>');
    const eddy = "name: Eddy\ncomments: eddy00000001\n";
    useCosmos.setState({ authors: { ...state().authors, ij90kl12: eddy } });
    state().addComment(id, "abc123def456", "six");
    state().editComment(id, "abc123def456", "Trop tôt.");
    await state().save();
    const files = state().lastFiles;
    const mine = files[`auteurs/${deviceId()}.md`];
    expect(readAuthorFile(mine)).toMatchObject({ name: "Camille", color: "4", comments: ["abc123def456"] });
    expect(files["auteurs/ij90kl12.md"]).toBe(eddy);
    const back = deserialize(files)!;
    expect(commentAuthor(back.authors!, "abc123def456")?.name).toBe("Camille");
    expect(showsAuthors(back.authors!)).toBe(true);
  });

  it("un projet sans commentaire n'a pas de dossier auteurs/", async () => {
    state().addCard({ x: 0, y: 0 }, "scene");
    await state().save();
    expect(Object.keys(state().lastFiles).some((p) => p.startsWith("auteurs/"))).toBe(false);
  });
});
