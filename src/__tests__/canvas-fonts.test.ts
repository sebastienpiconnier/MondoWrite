// Polices de l'image du canevas : seules celles employées, alphabet latin (canvasFonts.ts).

import { describe, expect, it } from "vitest";
import { coversLatin, familyKey, styleKey, weightMatches, weightOf } from "../export/canvasFonts";

describe("polices de l'export du canevas", () => {
  it("famille : premier nom, sans guillemets ni casse", () => {
    expect(familyKey('"IBM Plex Sans", -apple-system, sans-serif')).toBe("ibm plex sans");
    expect(familyKey("Courier Prime")).toBe("courier prime");
    expect(familyKey("")).toBe("");
  });

  it("graisses : mots, nombres et plages de police variable", () => {
    expect(weightOf("bold")).toBe(700);
    expect(weightOf("normal")).toBe(400);
    expect(weightOf("600")).toBe(600);
    expect(weightMatches("400", 400)).toBe(true);
    expect(weightMatches("400", 700)).toBe(false);
    expect(weightMatches("100 900", 650)).toBe(true);
    expect(weightMatches("", 300)).toBe(true);
    expect(styleKey("oblique 10deg")).toBe("italic");
    expect(styleKey("normal")).toBe("normal");
  });

  it("alphabet : le latin de Fontsource est gardé, le cyrillique et le latin étendu laissés", () => {
    expect(coversLatin("U+0000-00FF, U+0131, U+0152-0153")).toBe(true);
    expect(coversLatin("U+0100-02AF, U+0304")).toBe(false);
    expect(coversLatin("U+0301, U+0400-045F, U+0490-0491")).toBe(false);
    expect(coversLatin("U+00??")).toBe(true);
    expect(coversLatin("")).toBe(true);
  });
});
