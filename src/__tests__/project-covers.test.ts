import { describe, expect, it } from "vitest";
import { pruneCovers, readCovers } from "../projectCovers";

const jpeg = "data:image/jpeg;base64,AAAA";

describe("couvertures des projets de l'accueil", () => {
  it("ne relit que des vignettes bien formées", () => {
    expect(readCovers(null)).toEqual({});
    expect(readCovers([1, 2])).toEqual({});
    expect(readCovers({ a: { media: "x.jpg", url: jpeg }, b: { media: "y.jpg", url: "javascript:alert(1)" }, c: { url: jpeg }, d: "oui" })).toEqual({ a: { media: "x.jpg", url: jpeg } });
  });

  it("garde les vignettes des projets demandés, dans l'ordre, au plus quarante", () => {
    const all = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, { media: "m.jpg", url: jpeg }]));
    const kept = pruneCovers(all, ["p49", "zz", ...Array.from({ length: 49 }, (_, i) => `p${i}`)]);
    expect(Object.keys(kept)).toHaveLength(40);
    expect(Object.keys(kept)[0]).toBe("p49");
    expect(kept.zz).toBeUndefined();
  });
});
