import { describe, expect, it } from "vitest";
import { findServiceCopies, isOnDemandError, rootCopy, serviceCopyOf, splitServiceCopies } from "../serviceCopies";

const has = (...paths: string[]) => new Set(paths);

describe("copies de conflit des services (#132)", () => {
  it("reconnaît Dropbox dans plusieurs langues, même sans l'original", () => {
    expect(serviceCopyOf("cartes/k3x9 (copie en conflit de Camille 2026-11-30).md", has())?.original).toBe("cartes/k3x9.md");
    expect(serviceCopyOf("cartes/k3x9 (Eddy's conflicted copy 2026-11-30).md", has())?.service).toBe("dropbox");
    expect(serviceCopyOf("manuscrit/a1b2 (copia en conflicto de Ana 2026-11-30).md", has())?.original).toBe("manuscrit/a1b2.md");
    expect(serviceCopyOf("scenario (conflicted copy 2026-11-30 103512).fountain", has())?.original).toBe("scenario.fountain");
  });

  it("reconnaît Google Drive, iCloud et OneDrive seulement quand l'original existe", () => {
    expect(serviceCopyOf("cartes/k3x9 (1).md", has("cartes/k3x9.md"))?.service).toBe("google");
    expect(serviceCopyOf("cartes/k3x9 (1).md", has())).toBeNull();
    expect(serviceCopyOf("cartes/k3x9 2.md", has("cartes/k3x9.md"))?.service).toBe("icloud");
    expect(serviceCopyOf("cartes/k3x9-DESKTOP-4F2A.md", has("cartes/k3x9.md"))?.service).toBe("onedrive");
    expect(serviceCopyOf("cosmos-LAPTOP-EDDY-2.json", has("cosmos.json"))?.original).toBe("cosmos.json");
  });

  it("reconnaît Syncthing", () => {
    expect(serviceCopyOf("cartes/k3x9.sync-conflict-20261130-103512-ABCDEFG.md", has())?.original).toBe("cartes/k3x9.md");
  });

  it("ne prend jamais une carte en double de MondoWrite pour une copie OneDrive", () => {
    expect(serviceCopyOf("cartes/k3x9-1x4fq2a.md", has("cartes/k3x9.md"))).toBeNull();
    expect(serviceCopyOf("cartes/k3x9.md", has("cartes/k3x9.md"))).toBeNull();
  });

  it("sépare les copies du projet", () => {
    const { files, copies, texts } = splitServiceCopies({ "cosmos.json": "{}", "cartes/a.md": "A", "cartes/a (1).md": "B" });
    expect(Object.keys(files)).toEqual(["cosmos.json", "cartes/a.md"]);
    expect(copies).toEqual([{ copy: "cartes/a (1).md", original: "cartes/a.md", service: "google" }]);
    expect(texts["cartes/a (1).md"]).toBe("B");
    expect(findServiceCopies(["cartes/b.md"])).toEqual([]);
  });

  it("ne regarde à la racine que les copies de cosmos.json et de scenario.fountain", () => {
    expect(rootCopy("cosmos (1).json", ["cosmos.json", "scenario.fountain"])?.original).toBe("cosmos.json");
    expect(rootCopy("notes (conflicted copy).md", ["cosmos.json", "scenario.fountain"])).toBeNull();
  });

  it("reconnaît un fichier gardé en ligne au message du système", () => {
    expect(isOnDemandError(new Error("The cloud file provider is not running. (os error 362)"))).toBe(true);
    expect(isOnDemandError(new Error("No such file or directory (os error 2)"))).toBe(false);
  });
});

describe("service nommé d'après le dossier (#132)", () => {
  it("lit OneDrive, Dropbox, Google Drive et iCloud dans le chemin", async () => {
    const { syncServiceOfPath, copiesService } = await import("../serviceCopies");
    expect(syncServiceOfPath("C:\\Users\\seb\\OneDrive - Mairie\\Romans\\Pluie")).toBe("onedrive");
    expect(syncServiceOfPath("/Users/seb/Dropbox/Romans/Pluie")).toBe("dropbox");
    expect(syncServiceOfPath("/Users/seb/Library/CloudStorage/GoogleDrive-seb@x.fr/Mon Drive/Pluie")).toBe("google");
    expect(syncServiceOfPath("/Users/seb/Documents/Pluie")).toBeNull();
    const dropboxWords = [{ copy: "cartes/a (copie en conflit de Eddy).md", original: "cartes/a.md", service: "dropbox" as const }];
    // Les mots de Dropbox seuls ne disent pas le service : le dossier, s'il est reconnu, l'emporte.
    expect(copiesService(dropboxWords, "onedrive")).toBe("onedrive");
    expect(copiesService(dropboxWords, null)).toBeNull();
  });
});
