// Chargement à la demande des langues (#192) : registre de langs.ts.
import { describe, expect, it } from "vitest";
import { confirmDetected, dictionary, isLangReady, langCoverage, LANGS, loadAllLangs, loadedDictionaries, loadLang, offeredLangs } from "../langs";
import { useSettings } from "../../settings";
import { getT } from "..";

describe("langues chargées à la demande", () => {
  it("une langue lue est prête, son dictionnaire est le même objet d'un appel à l'autre", async () => {
    await loadLang("ca");
    expect(isLangReady("ca")).toBe(true);
    expect(dictionary("ca")).toBe(dictionary("ca"));
    expect(dictionary("ca").meta.name).toBe("Català");
  });

  it("toutes les langues lues : chacune a son dictionnaire et sa part traduite", async () => {
    await loadAllLangs();
    expect(loadedDictionaries()).toHaveLength(LANGS.length);
    for (const code of LANGS) expect(langCoverage(code)).not.toBeNull();
    expect(offeredLangs()).toContain("fr");
    expect(offeredLangs()).toContain("en");
  });

  it("changer de langue est immédiat quand son fichier est déjà lu", () => {
    const before = useSettings.getState().lang;
    useSettings.getState().setLang("en");
    expect(useSettings.getState().lang).toBe("en");
    expect(getT().meta.name).toBe("English");
    useSettings.getState().setLang(before);
  });

  it("premier lancement : une langue tenue par le projet est gardée telle quelle", async () => {
    expect(await confirmDetected("fr")).toBe("fr");
    expect(await confirmDetected("en")).toBe("en");
  });
});
