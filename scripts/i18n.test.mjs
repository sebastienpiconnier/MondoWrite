// Outil des traducteurs (scripts/i18n.mjs) : étiquettes, inscription dans langs.ts, fichier produit.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonical, identifier, register, registerForTests, toSource } from "./i18n.mjs";

describe("npm run i18n", () => {
  it("étiquettes et noms d'export", () => {
    expect(canonical("pt_br")).toBe("pt-BR");
    expect(canonical("DE")).toBe("de");
    expect(identifier("pt-BR")).toBe("ptBR");
    expect(identifier("de")).toBe("de");
  });

  it("inscrit une langue aux lignes repères de langs.ts (chargeur et nom), une seule fois, dans l'ordre", () => {
    const langs = readFileSync(new URL("../src/i18n/langs.ts", import.meta.url), "utf8");
    const once = register(register(langs, "de", "Deutsch"), "pt-BR", "português (Brasil)");
    const de = '  de: () => import("./de").then((m) => m.de),';
    const pt = '  "pt-BR": () => import("./pt-BR").then((m) => m.ptBR),';
    expect(once).toContain(de);
    expect(once).toContain(pt);
    expect(once.indexOf(de)).toBeLessThan(once.indexOf(pt));
    expect(once.indexOf(pt)).toBeLessThan(once.indexOf("} satisfies Record<string, () => Promise"));
    expect(once).toContain('  de: "Deutsch",');
    expect(once.indexOf('  de: "Deutsch",')).toBeLessThan(once.indexOf('  "pt-BR": "português (Brasil)",'));
    expect(register(once, "de", "Deutsch")).toBe(once);
  });

  it("inscrit aussi la langue pour les tests (testSetup.ts)", () => {
    const setup = readFileSync(new URL("../src/i18n/testSetup.ts", import.meta.url), "utf8");
    const once = registerForTests(registerForTests(setup, "de"), "pt-BR");
    expect(once).toContain('import { de } from "./de";');
    expect(once.indexOf('import { ptBR } from "./pt-BR";')).toBeLessThan(once.indexOf("// i18n:tests"));
    expect(once.indexOf("  de,")).toBeLessThan(once.indexOf('  "pt-BR": ptBR,'));
    expect(registerForTests(once, "de")).toBe(once);
  });

  it("écrit un objet de textes relisible", () => {
    const value = { meta: { name: "Deutsch" }, "a-b": ["x", "y"], text: "« guillemets »  et \"droits\"" };
    expect(new Function(`return ${toSource(value)}`)()).toEqual(value);
  });
});
