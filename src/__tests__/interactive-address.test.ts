// @vitest-environment happy-dom
// Livre-jeu (#127) : tutoyer le lecteur.

import { describe, expect, it } from "vitest";
import { GAMEBOOK_KEY, gamebookTexts, proseAddress, readGamebookPrefs, withGamebookPrefs } from "../interactive/address";
import { verifyStory } from "../interactive/verify";
import { gamebookDoc } from "../interactive/gamebook";
import { choicesHtml, sceneSlugs } from "../interactive/choices";
import { fr } from "../i18n/fr";
import { en } from "../i18n/en";

describe("réglage « Tutoyer le lecteur »", () => {
  it("vaut vous par défaut et ne s'écrit que s'il est coché", () => {
    expect(readGamebookPrefs({})).toEqual({ informal: false });
    const on = withGamebookPrefs({ other: 1 }, { informal: true });
    expect(on).toEqual({ other: 1, [GAMEBOOK_KEY]: { informal: true } });
    expect(readGamebookPrefs(on).informal).toBe(true);
    const off = withGamebookPrefs(on, { informal: false });
    expect(off).toEqual({ other: 1 });
    // Rien ne change : le même objet.
    expect(withGamebookPrefs(off, { informal: false })).toBe(off);
  });

  it("garde les clés inconnues du bloc", () => {
    const meta = { [GAMEBOOK_KEY]: { futur: "x" } };
    expect(withGamebookPrefs(meta, { informal: true })).toEqual({ [GAMEBOOK_KEY]: { futur: "x", informal: true } });
    expect(withGamebookPrefs({ [GAMEBOOK_KEY]: { futur: "x", informal: true } }, { informal: false })).toEqual(meta);
  });
});

describe("textes au tu", () => {
  it("chaque consigne au tu existe au vous et ne vouvoie plus", () => {
    const g = fr.interactive.gamebook;
    for (const [k, v] of Object.entries(g.informal)) {
      expect(k in g).toBe(true);
      expect(v).not.toMatch(/\bvous\b|\bvotre\b|\bvos\b|ez\b/);
    }
    expect(gamebookTexts(g, true).goTo).toBe("Rends-toi au {n}.");
    expect(gamebookTexts(g, false).goTo).toBe(g.goTo);
    // L'anglais n'a qu'une forme.
    expect(gamebookTexts(en.interactive.gamebook, true).goTo).toBe(en.interactive.gamebook.goTo);
  });

  it("le livre-jeu au tu écrit ses renvois, ses faits et ses conditions au tu, sans participe à accorder", () => {
    const scenes = [
      { id: "a", title: "Le seuil" },
      { id: "b", title: "La cave" },
    ];
    const manuscript = {
      a: `<p>Tu entres.</p>${choicesHtml("* { not la_cave } [Descendre] -> la_cave\n  ~ cle = true")}`,
      b: "<p>Il fait noir.</p>",
    };
    const { doc } = gamebookDoc({ title: "T", author: "", lang: "fr", scenes, slugs: sceneSlugs(scenes), manuscript, factLabels: { cle: "La clé" }, texts: gamebookTexts(fr.interactive.gamebook, true) });
    const all = JSON.stringify(doc);
    expect(all).toContain("Commence au 1.");
    expect(all).toContain("tu n’as pas encore lu le");
    expect(all).toContain("note «");
    expect(all).toContain("rends-toi au");
    expect(all).not.toMatch(/vous|Rendez-vous/);
  });
});

describe("le texte tutoie ou vouvoie", () => {
  const prose = (s: string, n = 4) => Array.from({ length: n }, () => `<p>${s}</p>`).join("");

  it("reconnaît le tu et le vous de la narration", () => {
    expect(proseAddress([prose("Tu ouvres la porte, ta lampe à la main. Tu t’arrêtes.")])).toBe("tu");
    expect(proseAddress([prose("Vous ouvrez la porte, votre lampe à la main. Vous vous arrêtez.")])).toBe("vous");
  });

  it("ne compte ni les répliques ni les blocs de choix, et se tait s'il n'en sait pas assez", () => {
    const dialogue = prose("« Vous êtes là ? Vous m’entendez ? Votre frère vous attend. »", 6);
    expect(proseAddress([prose("Tu marches longtemps sous ta capuche. Tu as froid, tu continues."), dialogue])).toBe("tu");
    expect(proseAddress([prose("— Vous venez ? Vous êtes sûr ? Votre heure est venue.", 6)])).toBeNull();
    expect(proseAddress(["<p>Tu entres.</p>"])).toBeNull();
    expect(proseAddress([`<p>Il pleut.</p>${choicesHtml("* [Vous partez, vous partez, vous partez, vous partez] -> END")}`])).toBeNull();
    // Les deux mêlés : rien.
    expect(proseAddress([prose("Tu cours. Vous courez. Tu tombes. Vous tombez.")])).toBeNull();
  });

  it("« Vérifier » signale un texte au tu dans un livre-jeu au vous, et rien quand ils s'accordent", () => {
    const scenes = [{ id: "a", title: "Le seuil" }];
    const manuscript = { a: prose("Tu ouvres la porte, ta lampe à la main. Tu t’arrêtes.") };
    const rules = (informal: boolean) => verifyStory(scenes, manuscript, {}, undefined, null, { informal }).map((p) => `${p.rule}:${p.name ?? ""}`);
    expect(rules(false)).toContain("addressMismatch:tu");
    expect(rules(true).filter((r) => r.startsWith("addressMismatch"))).toEqual([]);
    // Sans réglage passé : la règle ne tourne pas.
    expect(verifyStory(scenes, manuscript).some((p) => p.rule === "addressMismatch")).toBe(false);
  });
});
