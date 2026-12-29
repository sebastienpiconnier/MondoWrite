import { describe, expect, it } from "vitest";
import { insetValues } from "../safeArea";

const fs = (await import(/* @vite-ignore */ "node:" + "fs")) as { readFileSync: (path: string, encoding: "utf8") => string; readdirSync: (path: string) => string[] };

describe("marges de sécurité lues dans la fenêtre d'iOS (#273)", () => {
  it("écrit haut, droite, bas, gauche en pixels", () => {
    expect(insetValues([0, 84, 21, 0])).toEqual(["0px", "84px", "21px", "0px"]);
    expect(insetValues([59.333333, 0, 34, 0])).toEqual(["59.33px", "0px", "34px", "0px"]);
  });

  it("refuse une réponse inutilisable : env() reste en place", () => {
    for (const bad of [null, undefined, [1, 2, 3], [0, -4, 0, 0], [0, Number.NaN, 0, 0], ["0", 0, 0, 0]]) expect(insetValues(bad)).toBeNull();
  });

  it("aucune feuille de style ne lit env() hors des quatre variables", () => {
    const files = ["src/styles.css", ...fs.readdirSync("src/styles").filter((f) => f.endsWith(".css")).map((f) => `src/styles/${f}`)];
    const lines = files.flatMap((f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => l.includes("env(safe-area-inset")));
    expect(lines.map((l) => l.trim().split(":")[0])).toEqual(["--safe-t", "--safe-r", "--safe-b", "--safe-l"]);
  });
});
