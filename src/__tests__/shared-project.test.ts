// @vitest-environment happy-dom
// Projet partagé (#131) : deux auteurs écrivent des scènes différentes du même scénario, ou déplacent des cartes
// différentes ; la fusion à trois garde les deux au lieu du bandeau de conflit. Le « disque » est le stockage du
// navigateur, modifié directement comme le ferait l'autre ordinateur par Dropbox.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { EMPTY_PLAN } from "../plan";
import { META_FILE, SCREENPLAY_FILE, deserialize, type FileMap } from "../storage";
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
