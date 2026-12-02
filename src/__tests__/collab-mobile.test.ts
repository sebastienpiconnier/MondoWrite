// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { dismissForeignCloud, foreignCloudDismissed, pollsSharedFolder, showsForeignCloudNotice } from "../collabMobile";

beforeEach(() => localStorage.clear());

describe("écrire à plusieurs sur iPhone et iPad (#129)", () => {
  it("relit le dossier seulement pour un projet partagé, sur mobile, app au premier plan", () => {
    expect(pollsSharedFolder({ mobile: true, shared: true, visible: true })).toBe(true);
    expect(pollsSharedFolder({ mobile: false, shared: true, visible: true })).toBe(false);
    expect(pollsSharedFolder({ mobile: true, shared: false, visible: true })).toBe(false);
    expect(pollsSharedFolder({ mobile: true, shared: true, visible: false })).toBe(false);
  });

  it("le bandeau d'un dossier hors d'iCloud : projet partagé, pas en relecture, pas écarté", () => {
    const base = { foreign: true, shared: true, reviewer: false, dismissed: false };
    expect(showsForeignCloudNotice(base)).toBe(true);
    expect(showsForeignCloudNotice({ ...base, foreign: false })).toBe(false);
    expect(showsForeignCloudNotice({ ...base, shared: false })).toBe(false);
    expect(showsForeignCloudNotice({ ...base, reviewer: true })).toBe(false);
    expect(showsForeignCloudNotice({ ...base, dismissed: true })).toBe(false);
  });

  it("« Continuer à écrire » vaut pour ce projet, sur cet appareil", () => {
    expect(foreignCloudDismissed("a")).toBe(false);
    dismissForeignCloud("a");
    expect(foreignCloudDismissed("a")).toBe(true);
    expect(foreignCloudDismissed("b")).toBe(false);
    dismissForeignCloud("a");
    expect(JSON.parse(localStorage.getItem("mondowrite.foreignCloud.ok")!)).toEqual(["a"]);
    expect(foreignCloudDismissed(null)).toBe(false);
  });
});
