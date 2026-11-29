import { describe, expect, it } from "vitest";
import { MAX_THUMB_CHARS, cleanThumbs, withThumb } from "../coverThumbs";

const jpeg = (n = 10) => "data:image/jpeg;base64," + "A".repeat(n);

describe("vignettes des couvertures de l'accueil", () => {
  it("relues prudemment : JPEG en data:, taille bornée, forme attendue", () => {
    const raw = {
      a: { name: "c.jpg", data: jpeg(), at: 1 },
      b: { name: "c.png", data: "data:image/png;base64,AAAA", at: 2 },
      c: { name: "c.jpg", data: "https://exemple.org/c.jpg", at: 3 },
      d: { name: "c.jpg", data: jpeg(MAX_THUMB_CHARS), at: 4 },
      e: { name: 3, data: jpeg(), at: 5 },
      f: null,
    };
    expect(Object.keys(cleanThumbs(raw))).toEqual(["a"]);
    expect(cleanThumbs(null)).toEqual({});
    expect(cleanThumbs("x")).toEqual({});
  });

  it("une vignette par projet, les plus anciennes partent au-delà du maximum", () => {
    let thumbs = {};
    for (let i = 0; i < 5; i++) thumbs = withThumb(thumbs, `p${i}`, { name: "c.jpg", data: jpeg(), at: i }, 3);
    expect(Object.keys(thumbs).sort()).toEqual(["p2", "p3", "p4"]);
    thumbs = withThumb(thumbs, "p3", { name: "autre.jpg", data: jpeg(), at: 9 }, 3);
    expect(thumbs).toMatchObject({ p3: { name: "autre.jpg" } });
    thumbs = withThumb(thumbs, "p3", null, 3);
    expect(Object.keys(thumbs).sort()).toEqual(["p2", "p4"]);
  });
});
