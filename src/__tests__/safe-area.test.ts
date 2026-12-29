import { describe, expect, it } from "vitest";
import { railSide, readInsets, settleInsets, type Insets } from "../safeArea";

const fs = (await import(/* @vite-ignore */ "node:" + "fs")) as { readFileSync: (path: string, encoding: "utf8") => string; readdirSync: (path: string) => string[] };

describe("marges de sécurité lues dans la fenêtre d'iOS (#273)", () => {
  it("lit haut, droite, bas, gauche", () => {
    expect(readInsets([0, 84, 21, 0])).toEqual([0, 84, 21, 0]);
    expect(readInsets([59.333333, 0, 34, 0])).toEqual([59.33, 0, 34, 0]);
  });

  it("refuse une réponse inutilisable", () => {
    for (const bad of [null, undefined, [1, 2, 3], [0, -4, 0, 0], [0, Number.NaN, 0, 0], ["0", 0, 0, 0]]) expect(readInsets(bad)).toBeNull();
  });

  it("remet du bon côté une marge restée de l'autre position", () => {
    expect(settleInsets([84, 0, 34, 0], 951, 669)).toEqual([0, 84, 34, 0]);
    expect(settleInsets([82, 0, 34, 0], 466, 678)).toEqual([0, 82, 34, 0]);
    expect(settleInsets([0, 84, 34, 0], 669, 951)).toEqual([84, 0, 34, 0]);
  });

  it("laisse les marges justes, et les autres appareils", () => {
    const same = (insets: Insets, w: number, h: number) => expect(settleInsets(insets, w, h)).toEqual(insets);
    same([0, 84, 34, 0], 951, 669);
    same([0, 84, 34, 0], 466, 678);
    same([82, 0, 34, 0], 669, 951);
    same([0, 0, 34, 84], 475, 669);
    same([62, 0, 34, 0], 402, 874); // iPhone
    same([62, 0, 34, 0], 440, 956); // grand iPhone
    same([0, 62, 21, 62], 874, 402); // iPhone couché
    same([32, 0, 20, 0], 1194, 834); // iPad
    same([32, 0, 20, 0], 834, 1194);
  });

  it("range les vues sur le bord de l'heure, seulement s'il est seul", () => {
    expect(railSide([0, 84, 34, 0], 466, 678)).toBe("right");
    expect(railSide([0, 0, 34, 84], 475, 669)).toBe("left");
    expect(railSide([0, 62, 21, 62], 874, 402)).toBeNull();
    expect(railSide([0, 0, 0, 0], 1194, 834)).toBeNull();
  });

  it("ouvert à la verticale, les barres se couchent à côté de l'heure ; un iPhone ordinaire garde les siennes", () => {
    expect(railSide([82, 0, 34, 0], 669, 951)).toBe("top");
    expect(railSide([62, 0, 34, 0], 440, 956)).toBeNull();
    expect(railSide([32, 0, 20, 0], 834, 1194)).toBeNull();
  });

  it("aucune feuille de style ne lit env() hors des quatre variables de départ", () => {
    const files = ["src/styles.css", ...fs.readdirSync("src/styles").filter((f) => f.endsWith(".css")).map((f) => `src/styles/${f}`)];
    const lines = files.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => l.includes("env(safe-area-inset")));
    expect(lines.map((l) => l.trim().split(":")[0])).toEqual(["--env-t", "--env-r", "--env-b", "--env-l"]);
  });
});
