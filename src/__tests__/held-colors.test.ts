// Scènes prises en couleur (décembre 2026) : demandes de rendre une scène, initiales, couleur d'un appareil,
// groupes des menus ⋯.
import { describe, expect, it } from "vitest";
import { readReservations, sceneAsks, withAsked, withoutAsk, withReserved, withReturned } from "../reservations";
import { authorFile, colorOf, deviceColor, initialOf } from "../authors";
import { menuGroups, sections } from "../components/MoreMenu";

const me = { device: "ab12cd34", name: "Camille" };
const eddy = { device: "ef56gh78", name: "Eddy" };

describe("demander à un coauteur de rendre une scène", () => {
  it("la demande ne vaut que pour la réservation en cours", () => {
    let files = withReserved({}, eddy, "aaa111", 1000);
    files = withAsked(files, me, "aaa111", 2000);
    expect(sceneAsks(files).get("aaa111")).toEqual([{ device: me.device, name: "Camille", at: 2000 }]);
    // Déjà demandée : même objet.
    expect(withAsked(files, me, "aaa111", 3000)).toBe(files);
    // Eddy la rend puis la reprend : la demande d'avant ne compte plus.
    files = withReserved(withReturned(files, eddy.device, "aaa111"), eddy, "aaa111", 5000);
    expect(sceneAsks(files).get("aaa111")).toBeUndefined();
  });

  it("rien à demander pour une scène libre ou à soi ; retirer ; la prendre efface la demande", () => {
    expect(withAsked({}, me, "aaa111", 1)).toEqual({});
    const mine = withReserved({}, me, "aaa111", 1);
    expect(withAsked(mine, me, "aaa111", 2)).toBe(mine);
    let files = withAsked(withReserved({}, eddy, "aaa111", 1000), me, "aaa111", 2000);
    expect(withoutAsk(files, me.device, "aaa111")[me.device]).not.toContain("ask:");
    expect(withoutAsk({}, me.device, "aaa111")).toEqual({});
    files = withReserved(withReturned(files, eddy.device, "aaa111"), me, "aaa111", 6000);
    expect(readReservations(files[me.device]).asks).toEqual([]);
  });

  it("une ligne `ask:` illisible est gardée telle quelle", () => {
    expect(readReservations("name: X\nask: ../x 12\n").extra).toEqual(["ask: ../x 12"]);
  });
});

describe("pastille d'une personne", () => {
  it("initiale", () => {
    expect(initialOf("eddy")).toBe("E");
    expect(initialOf("  Élodie")).toBe("É");
    expect(initialOf("« Zoé")).toBe("Z");
    expect(initialOf("")).toBe("?");
  });

  it("couleur choisie, sinon celle de l'appareil", () => {
    const files = { [me.device]: authorFile({ name: "Camille", color: "3", comments: [], extra: [] }) };
    expect(colorOf(files, me.device)).toBe("3");
    expect(colorOf(files, eddy.device)).toBe(deviceColor(eddy.device));
  });
});

describe("groupes des menus ⋯", () => {
  const item = (label: string, extra = {}) => ({ label, onSelect: () => {}, ...extra });

  it("un titre au premier élément présent, un groupe vide disparaît", () => {
    const list = sections([undefined, [item("a")]], ["Scène", [false, item("b"), item("c")]], ["Vide", [false, null]], [undefined, [item("x", { danger: true })]]);
    expect(list.map((i) => [i.label, i.section])).toEqual([["a", undefined], ["b", "Scène"], ["c", undefined], ["x", undefined]]);
    expect(menuGroups(list).map((g) => [g.section, g.items.map((i) => i.label)])).toEqual([
      [undefined, ["a"]],
      ["Scène", ["b", "c"]],
      [undefined, ["x"]],
    ]);
  });
});
