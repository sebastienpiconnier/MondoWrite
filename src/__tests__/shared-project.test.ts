// @vitest-environment happy-dom
// Projet partagé (#131) : deux auteurs écrivent des scènes différentes du même scénario, ou déplacent des cartes
// différentes ; la fusion à trois garde les deux au lieu du bandeau de conflit. Le « disque » est le stockage du
// navigateur, modifié directement comme le ferait l'autre ordinateur par Dropbox.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { EMPTY_PLAN } from "../plan";
import { META_FILE, SCREENPLAY_FILE, deserialize, storage, type FileMap } from "../storage";
import { parse } from "../screenplay/parse";

const state = () => useCosmos.getState();
const diskKey = () => Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"))!;
const disk = (): FileMap => JSON.parse(localStorage.getItem(diskKey()) ?? "{}");
const editDisk = (patch: Record<string, string>) => localStorage.setItem(diskKey(), JSON.stringify({ ...disk(), ...patch }));

const A = "INT. PHARE - NUIT [[cosmos:aaa111]]\n\nLa lanterne tourne.";
const B = "EXT. FALAISE - JOUR [[cosmos:bbb222]]\n\nLe vent.";

beforeEach(async () => {
  localStorage.clear();
  useSettings.setState({ lang: "fr" });
  useCosmos.setState({ loaded: false, screen: "home", projects: [], nodes: [], frames: [], edges: [], screenplay: null, savedScreenplay: null, plan: EMPTY_PLAN, manuscript: {}, lastFiles: {}, conflicts: [], past: [], future: [] });
  await state().start();
  await state().createProject({ title: "Phare", kind: "scenario" });
  state().setScreenplay(parse(`${A}\n\n${B}\n`), true);
  await state().save();
});
afterEach(() => useSettings.setState({ lang: "en" }));

/** Ici : la scène A change ; ailleurs : la scène B. */
const writeBoth = () => {
  editDisk({ [SCREENPLAY_FILE]: disk()[SCREENPLAY_FILE].replace("Le vent.", "Le vent hurle.") });
  state().setScreenplay(parse(`${A.replace("tourne", "s'arrête")}\n\n${B}\n`), true);
};

describe("projet partagé : scènes différentes, aucune perte", () => {
  it("enregistrer fusionne le scénario, sans conflit, et l'écran montre la scène de l'autre", async () => {
    state().setShared(true);
    await state().save();
    writeBoth();
    await state().save();
    const text = disk()[SCREENPLAY_FILE];
    expect(text).toContain("La lanterne s'arrête.");
    expect(text).toContain("Le vent hurle.");
    expect(state().conflicts).toEqual([]);
    expect(JSON.parse(disk()[META_FILE]).shared).toBe(true);
    const shown = state().screenplay!.elements.map((e) => e.text).join("\n");
    expect(shown).toContain("Le vent hurle.");
  });

  it("relire le dossier fusionne aussi, puis l'enregistrement suivant l'écrit", async () => {
    state().setShared(true);
    await state().save();
    writeBoth();
    await state().syncFromDisk();
    expect(state().conflicts).toEqual([]);
    const text = disk()[SCREENPLAY_FILE];
    expect(text).toContain("La lanterne s'arrête.");
    expect(text).toContain("Le vent hurle.");
  });

  it("la même scène des deux côtés : le conflit ordinaire, rien n'est perdu", async () => {
    state().setShared(true);
    await state().save();
    editDisk({ [SCREENPLAY_FILE]: disk()[SCREENPLAY_FILE].replace("tourne", "clignote") });
    state().setScreenplay(parse(`${A.replace("tourne", "s'arrête")}\n\n${B}\n`), true);
    await state().save();
    expect(state().conflicts.map((c) => c.path)).toEqual([SCREENPLAY_FILE]);
    expect(disk()[SCREENPLAY_FILE]).toContain("clignote");
  });

  it("projet non partagé : rien ne change, conflit comme avant", async () => {
    writeBoth();
    await state().save();
    expect(state().conflicts.map((c) => c.path)).toEqual([SCREENPLAY_FILE]);
  });

  it("une version d'avant relit le projet partagé (clé inconnue gardée)", async () => {
    state().setShared(true);
    await state().save();
    expect(deserialize(disk())!.meta.shared).toBe(true);
  });
});

import { claimFile, nodesMoved, readClaim, restorePositions, structureHolder, withClaim, withRelease, STRUCTURE_IDLE_MS } from "../structureLock";
import { deviceId } from "../projectLock";

describe("verrou « structure » (fonctions pures)", () => {
  const now = 1_000_000_000;
  const claim = (since: number, at: number, name = "Eddy") => claimFile({ name, since, at });

  it("écrit puis relu", () => {
    expect(readClaim(claim(5, 9))).toEqual({ name: "Eddy", since: 5, at: 9 });
  });

  it("un coauteur qui réorganise depuis peu a la main ; passé le délai, ou rendue, non", () => {
    expect(structureHolder({ ef56gh78: claim(now - 1000, now - 1000) }, "ab12cd34", now)).toEqual({ device: "ef56gh78", name: "Eddy" });
    expect(structureHolder({ ef56gh78: claim(now - 1000, now - STRUCTURE_IDLE_MS - 1) }, "ab12cd34", now)).toBeNull();
    expect(structureHolder({ ef56gh78: claim(now - 1000, 0) }, "ab12cd34", now)).toBeNull();
  });

  it("deux prises de main : la plus ancienne l'emporte", () => {
    const files = { ab12cd34: claim(now - 500, now - 10, "Camille"), ef56gh78: claim(now - 900, now - 10) };
    expect(structureHolder(files, "ab12cd34", now)?.name).toBe("Eddy");
    expect(structureHolder(files, "ef56gh78", now)).toBeNull();
  });

  it("prise de main tenue à jour au plus toutes les 30 s, rendue en quittant", () => {
    const me = { device: "ab12cd34", name: "Camille" };
    const a = withClaim({}, me, now);
    expect(readClaim(a.ab12cd34)).toEqual({ name: "Camille", since: now, at: now });
    expect(withClaim(a, me, now + 1000)).toBe(a);
    expect(readClaim(withClaim(a, me, now + 40_000).ab12cd34)).toEqual({ name: "Camille", since: now, at: now + 40_000 });
    expect(readClaim(withRelease(a, "ab12cd34").ab12cd34).at).toBe(0);
    expect(withRelease({}, "ab12cd34")).toEqual({});
  });

  it("cartes déplacées : une carte nouvelle ne compte pas, seules les anciennes reprennent leur place", () => {
    const before = [{ id: "a", position: { x: 0, y: 0 } }];
    const added = [...before, { id: "b", position: { x: 9, y: 9 } }];
    expect(nodesMoved(before, added)).toBe(false);
    const moved = [{ id: "a", position: { x: 5, y: 0 } }, { id: "b", position: { x: 9, y: 9 } }];
    expect(nodesMoved(before, moved)).toBe(true);
    expect(restorePositions(before, moved)).toEqual(added);
  });
});

describe("verrou « structure » dans le projet", () => {
  const moveCard = (id: string, x: number) => state().onNodesChange([{ type: "position", id, position: { x, y: 0 }, dragging: false }]);

  it("réorganiser prend la main (structure/<cet appareil>.md) ; un coauteur qui l'a déjà fait défaire le déplacement", async () => {
    state().setShared(true);
    const id = state().addCard({ x: 0, y: 0 }, "idee");
    await state().save();
    moveCard(id, 300);
    expect(state().nodes.find((n) => n.id === id)!.position.x).toBe(300);
    await state().save();
    expect(readClaim(disk()[`structure/${deviceId()}.md`]).name).toBe("");
    // Un autre appareil prend la main plus tôt : simulé en vieillissant la nôtre, rendue.
    editDisk({ [`structure/${deviceId()}.md`]: claimFile({ name: "", since: 0, at: 0 }), "structure/ef56gh78.md": claimFile({ name: "Eddy", since: Date.now() - 1000, at: Date.now() - 1000 }) });
    await state().syncFromDisk();
    moveCard(id, 600);
    expect(state().nodes.find((n) => n.id === id)!.position.x).toBe(300);
    expect(state().structureRefused).toBeGreaterThan(0);
  });

  it("projet non partagé : aucun fichier structure/", async () => {
    const id = state().addCard({ x: 0, y: 0 }, "idee");
    moveCard(id, 300);
    await state().save();
    expect(Object.keys(disk()).some((p) => p.startsWith("structure/"))).toBe(false);
  });
});

import { heldByOthers, lostScenes, readReservations, reservationsFile, sceneHolders, withReserved, withReturned } from "../reservations";

describe("réservation d'une scène (fonctions pures)", () => {
  const me = { device: "ab12cd34", name: "Camille" };
  const eddy = { device: "ef56gh78", name: "Eddy" };

  it("écrite puis relue, lignes inconnues gardées", () => {
    const text = reservationsFile({ name: "Eddy", scenes: [{ id: "aaa111", since: 5, take: false }, { id: "bbb222", since: 9, take: true }], asks: [{ id: "ccc333", at: 12 }], extra: ["futur: x"] });
    expect(readReservations(text)).toEqual({ name: "Eddy", scenes: [{ id: "aaa111", since: 5, take: false }, { id: "bbb222", since: 9, take: true }], asks: [{ id: "ccc333", at: 12 }], extra: ["futur: x"] });
  });

  it("prendre, rendre ; même objet si rien ne change", () => {
    const a = withReserved({}, me, "aaa111", 100);
    expect(withReserved(a, me, "aaa111", 200)).toBe(a);
    expect(sceneHolders(a).get("aaa111")).toMatchObject({ device: "ab12cd34", name: "Camille", since: 100 });
    expect(sceneHolders(withReturned(a, me.device, "aaa111")).size).toBe(0);
  });

  it("deux réservations : la plus ancienne l'emporte, une reprise l'emporte sur elle", () => {
    let files = withReserved({}, eddy, "aaa111", 100);
    files = withReserved(files, me, "aaa111", 200);
    expect(sceneHolders(files).get("aaa111")?.name).toBe("Eddy");
    expect(heldByOthers(files, me.device).has("aaa111")).toBe(true);
    expect(lostScenes(files, me.device)).toEqual(["aaa111"]);
    files = withReserved(files, me, "aaa111", 300, true);
    expect(sceneHolders(files).get("aaa111")?.name).toBe("Camille");
    expect(heldByOthers(files, eddy.device).has("aaa111")).toBe(true);
  });
});

describe("réservation d'une scène dans le projet", () => {
  it("la scène tenue par un coauteur ne s'écrit pas ici ; les autres, si", async () => {
    state().setShared(true);
    await state().save();
    editDisk({ "reservations/ef56gh78.md": reservationsFile({ name: "Eddy", scenes: [{ id: "aaa111", since: Date.now() - 1000, take: false }], asks: [], extra: [] }) });
    await state().syncFromDisk();
    expect(state().setSceneText("aaa111", parse("Ici.\n").elements)).toBeNull();
    expect(state().screenplay!.elements.map((e) => e.text)).toContain("La lanterne tourne.");
    state().setSceneText("bbb222", parse("Ici.\n").elements);
    expect(state().screenplay!.elements.map((e) => e.text)).toContain("Ici.");
  });

  it("je prends, puis je rends : reservations/<cet appareil>.md", async () => {
    state().setShared(true);
    state().reserveScene("aaa111");
    await state().save();
    expect(readReservations(disk()[`reservations/${deviceId()}.md`]).scenes.map((s) => s.id)).toEqual(["aaa111"]);
    state().returnScene("aaa111");
    await state().save();
    expect(readReservations(disk()[`reservations/${deviceId()}.md`] ?? "").scenes).toEqual([]);
  });

  it("projet non partagé : prendre une scène ne fait rien", () => {
    state().reserveScene("aaa111");
    expect(state().reservations).toEqual({});
  });
});

import { editedScenes, journalFile, lastEdits, readJournal, withEdited, JOURNAL_EVERY_MS } from "../sceneJournal";

describe("« Modifiée par… » (journal/<appareil>.md)", () => {
  const me = { device: "ab12cd34", name: "Camille" };

  it("scènes changées : manuscrit et scénario, scène par scène", () => {
    expect(editedScenes({ "manuscrit/aaa111.md": "a" }, { "manuscrit/aaa111.md": "b", "manuscrit/bbb222.md": "c" }).sort()).toEqual(["aaa111", "bbb222"]);
    const before = { [SCREENPLAY_FILE]: `${A}\n\n${B}\n` };
    const after = { [SCREENPLAY_FILE]: `${A}\n\n${B.replace("vent", "vent fort")}\n` };
    expect(editedScenes(before, after)).toEqual(["bbb222"]);
  });

  it("tenu à jour au plus toutes les 5 minutes ; le plus récent l'emporte", () => {
    const a = withEdited({}, me, ["aaa111"], 1000);
    expect(withEdited(a, me, ["aaa111"], 2000)).toBe(a);
    const b = withEdited(a, me, ["aaa111"], 1000 + JOURNAL_EVERY_MS);
    expect(readJournal(b.ab12cd34).scenes.get("aaa111")).toBe(1000 + JOURNAL_EVERY_MS);
    const files = { ...b, ef56gh78: journalFile({ name: "Eddy", scenes: new Map([["aaa111", 9e12]]), extra: [] }) };
    expect(lastEdits(files).get("aaa111")).toMatchObject({ name: "Eddy", device: "ef56gh78" });
  });

  it("un projet partagé note les scènes changées à l'enregistrement", async () => {
    state().setShared(true);
    await state().save();
    state().setScreenplay(parse(`${A}\n\n${B.replace("Le vent.", "Le vent tombe.")}\n`), true);
    await state().save();
    expect([...readJournal(disk()[`journal/${deviceId()}.md`]).scenes.keys()]).toEqual(["bbb222"]);
  });
});

import { coauthorChanges as changesOf, withSeen } from "../seenScenes";

describe("changements des coauteurs (fonctions pures)", () => {
  const edits = new Map([["a", { device: "ef56gh78", name: "Eddy", at: 5 }], ["b", { device: "ab12cd34", name: "Moi", at: 5 }]]);

  it("première visite : rien à relire, tout devient la dernière visite", () => {
    expect(changesOf(null, { a: "x" }, edits, "ab12cd34")).toEqual([]);
    expect(withSeen(null, { a: "x" }, [])).toEqual({ a: "x" });
  });

  it("une scène changée par un coauteur est à relire ; la mienne non ; la dernière visite garde l'ancien texte", () => {
    const seen = { a: "avant", b: "avant" };
    const current = { a: "après", b: "après" };
    const changes = changesOf(seen, current, edits, "ab12cd34");
    expect(changes.map((c) => [c.id, c.before, c.after])).toEqual([["a", "avant", "après"]]);
    expect(withSeen(seen, current, ["a"])).toEqual({ a: "avant", b: "après" });
    expect(withSeen({ a: "avant", b: "après" }, current, ["a"])).toEqual({ a: "avant", b: "après" });
  });
});

describe("changements des coauteurs dans le projet", () => {
  const eddyChanges = async () => {
    state().setShared(true);
    await state().save();
    await new Promise((r) => setTimeout(r, 0));
    const card = state().nodes.find((n) => n.data.type === "scene" && /FALAISE/.test(n.data.title));
    const id = card?.id ?? "bbb222";
    editDisk({
      [SCREENPLAY_FILE]: disk()[SCREENPLAY_FILE].replace("Le vent.", "Le vent hurle."),
      "journal/ef56gh78.md": journalFile({ name: "Eddy", scenes: new Map([[id, Date.now()]]), extra: [] }),
    });
    await state().syncFromDisk();
    return id;
  };

  it("la scène changée par Eddy est à relire, de « Le vent. » à « Le vent hurle. »", async () => {
    const id = await eddyChanges();
    const [change] = state().coauthorChanges();
    expect(change?.id).toBe(id);
    expect(change.before).toContain("Le vent.");
    expect(change.after).toContain("Le vent hurle.");
    expect(change.by.name).toBe("Eddy");
  });

  it("Accepter : plus rien à relire", async () => {
    const id = await eddyChanges();
    state().acceptChanges([id]);
    expect(state().coauthorChanges()).toEqual([]);
  });

  it("Revenir à ma version : le texte d'avant revient, celui d'Eddy est gardé en version", async () => {
    const id = await eddyChanges();
    expect(await state().revertChange(id)).toBe(true);
    const text = state().screenplay!.elements.map((e) => e.text);
    expect(text).toContain("Le vent.");
    expect(text).not.toContain("Le vent hurle.");
    expect(state().coauthorChanges()).toEqual([]);
    const versions = Object.values(await storage.readVersions(id));
    expect(versions.some((v) => v.includes("Le vent hurle.") && v.includes("Eddy"))).toBe(true);
  });
});

describe("réorganisations des coauteurs (#135)", () => {
  it("liste seulement les prises de main sur la structure depuis la dernière visite", async () => {
    const { structureChanges } = await import("../seenScenes");
    const { claimFile } = await import("../structureLock");
    const files = {
      "aaaaaaaaaaaaaaaa": claimFile({ name: "Moi", since: 5000, at: 5000 }),
      "bbbbbbbbbbbbbbbb": claimFile({ name: "Eddy", since: 3000, at: 4000 }),
      "cccccccccccccccc": claimFile({ name: "Camille", since: 1000, at: 1500 }),
    };
    expect(structureChanges(files, "aaaaaaaaaaaaaaaa", 0)).toEqual([]);
    const moves = structureChanges(files, "aaaaaaaaaaaaaaaa", 2000);
    expect(moves.map((m) => m.name)).toEqual(["Eddy"]);
  });
});

describe("copies d'un service de synchronisation dans le store (#132)", () => {
  it("ne lit pas une copie Dropbox comme une carte, puis garde l'une ou l'autre", async () => {
    const { useCosmos } = await import("../store");
    const { storage } = await import("../storage");
    const s = useCosmos.getState();
    await s.createProject({ title: "Copies", kind: "roman" });
    const id = useCosmos.getState().addCard({ x: 0, y: 0 }, "personnage");
    useCosmos.getState().updateCard(id, { title: "Inès" });
    await useCosmos.getState().save();
    const files = (await storage.readAll())!;
    const path = `cartes/${id}.md`;
    const copy = `cartes/${id} (copie en conflit de Eddy 2026-11-30).md`;
    await storage.write({ [copy]: files[path].replace("Inès", "Inès Morvan") }, []);
    await useCosmos.getState().syncFromDisk();
    expect(useCosmos.getState().serviceCopies.map((c) => c.copy)).toEqual([copy]);
    expect(useCosmos.getState().nodes.filter((n) => n.data.title.startsWith("Inès"))).toHaveLength(1);
    await useCosmos.getState().keepServiceCopy(copy);
    expect(useCosmos.getState().nodes.find((n) => n.id === id)?.data.title).toBe("Inès Morvan");
    expect(Object.keys((await storage.readAll())!)).not.toContain(copy);
    expect(useCosmos.getState().serviceCopies).toEqual([]);
  });
});
