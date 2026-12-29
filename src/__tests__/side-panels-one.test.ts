import { describe, expect, it } from "vitest";
import { shownPanels, togglePanels } from "../sidePanels";

const both = { scenes: true, side: true, meta: true };

describe("un seul volet quand la place manque (iPhone pliant ouvert)", () => {
  it("grand écran : les deux volets, chacun indépendant", () => {
    expect(shownPanels(both, false)).toBe(both);
    expect(togglePanels(both, "side", false)).toEqual({ scenes: true, side: false, meta: true });
    expect(togglePanels({ ...both, side: false }, "side", false)).toEqual(both);
  });

  it("place d'un seul : les deux choisis, celui de gauche se montre", () => {
    expect(shownPanels(both, true)).toEqual({ scenes: true, side: false, meta: true });
  });

  it("ouvrir l'un ferme l'autre, fermer n'ouvre rien, la barre de la scène reste à part", () => {
    expect(togglePanels(both, "side", true)).toEqual({ scenes: false, side: true, meta: true });
    expect(togglePanels({ scenes: false, side: true, meta: true }, "scenes", true)).toEqual({ scenes: true, side: false, meta: true });
    expect(togglePanels(both, "scenes", true)).toEqual({ scenes: false, side: false, meta: true });
    expect(togglePanels(both, "meta", true)).toEqual({ scenes: true, side: false, meta: false });
  });
});
