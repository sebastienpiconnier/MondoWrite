import { afterEach, describe, expect, it } from "vitest";
import { keyFollows, typewriterOutsideFocus } from "../components/focusWriting";
import { readWritingForTest, useSettings } from "../settings";
import { useCosmos } from "../store";

const set = (typewriter: boolean, typewriterAlways: boolean) =>
  useSettings.setState((s) => ({ writing: { ...s.writing, typewriter, typewriterAlways } }));

describe("machine à écrire hors du mode focus (#267)", () => {
  afterEach(() => {
    set(false, false);
    useCosmos.setState({ focusMode: false });
  });

  it("est désactivée par défaut, et ne se déduit pas du réglage du mode focus", () => {
    expect(readWritingForTest({}).typewriterAlways).toBe(false);
    expect(readWritingForTest({ typewriter: true })).toMatchObject({ typewriter: true, typewriterAlways: false });
    expect(readWritingForTest({ typewriterAlways: "oui" }).typewriterAlways).toBe(false);
    expect(readWritingForTest({ typewriterAlways: true }).typewriterAlways).toBe(true);
  });

  it("ne vaut que hors du mode focus", () => {
    set(true, false);
    expect(typewriterOutsideFocus()).toBe(false);
    set(false, true);
    expect(typewriterOutsideFocus()).toBe(true);
    useCosmos.setState({ focusMode: true });
    expect(typewriterOutsideFocus()).toBe(false);
  });

  it("suit la frappe et les flèches, pas les touches qui font défiler ; une touche de modification ne change rien", () => {
    for (const key of ["a", "Enter", "Backspace", "ArrowUp", "ArrowDown", "Unidentified"]) expect(keyFollows(key)).toBe(true);
    for (const key of ["PageUp", "PageDown", "Home", "End"]) expect(keyFollows(key)).toBe(false);
    for (const key of ["Shift", "Meta", "Control"]) expect(keyFollows(key)).toBeNull();
  });
});
