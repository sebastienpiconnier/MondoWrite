import { describe, expect, it } from "vitest";
import { RESUME_LOOP_MS, projectToResume } from "../crashResume";

describe("reprise après un plantage de WebKit (#215)", () => {
  const now = 1_800_000_000_000;

  it("rouvre le projet après un rechargement de la page", () => {
    expect(projectToResume({ reloaded: true, openId: "p1", lastAuto: null, now })).toBe("p1");
  });

  it("ne rouvre rien au lancement de l'app ni sans projet ouvert", () => {
    expect(projectToResume({ reloaded: false, openId: "p1", lastAuto: null, now })).toBeNull();
    expect(projectToResume({ reloaded: true, openId: null, lastAuto: null, now })).toBeNull();
  });

  it("refuse une seconde reprise rapprochée (boucle de plantages)", () => {
    expect(projectToResume({ reloaded: true, openId: "p1", lastAuto: now - 1000, now })).toBeNull();
    expect(projectToResume({ reloaded: true, openId: "p1", lastAuto: now - RESUME_LOOP_MS, now })).toBe("p1");
  });

  it("ignore une date de reprise venue du futur (horloge changée)", () => {
    expect(projectToResume({ reloaded: true, openId: "p1", lastAuto: now + 60_000, now })).toBe("p1");
  });
});
