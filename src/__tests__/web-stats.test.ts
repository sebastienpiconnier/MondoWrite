import { describe, expect, it } from "vitest";
import { countUrl, GOATCOUNTER } from "../webStats";

const base = { hostname: "mondowrite.app", referrer: "", screenWidth: 1440, online: true };

describe("countUrl (#242)", () => {
  it("compte l'app sous /app/ avec son titre et la largeur de l'écran", () => {
    const url = new URL(countUrl(base, "abc")!);
    expect(`${url.origin}${url.pathname}`).toBe(GOATCOUNTER);
    expect(url.searchParams.get("p")).toBe("/app/");
    expect(url.searchParams.get("t")).toBe("MondoWrite (web)");
    expect(url.searchParams.get("s")).toBe("1440");
    expect(url.searchParams.get("rnd")).toBe("abc");
    expect(url.searchParams.has("r")).toBe(false);
  });

  it("garde la provenance d'un autre site, pas celle de mondowrite.app", () => {
    expect(new URL(countUrl({ ...base, referrer: "https://www.google.com/" }, "x")!).searchParams.get("r"))
      .toBe("https://www.google.com/");
    expect(new URL(countUrl({ ...base, referrer: "https://mondowrite.app/fr/" }, "x")!).searchParams.has("r")).toBe(false);
    expect(new URL(countUrl({ ...base, referrer: "pas une adresse" }, "x")!).searchParams.has("r")).toBe(false);
  });

  it("ne compte rien hors ligne ni depuis la machine locale", () => {
    expect(countUrl({ ...base, online: false }, "x")).toBeNull();
    for (const hostname of ["localhost", "127.0.0.1", "[::1]", "app.localhost"]) {
      expect(countUrl({ ...base, hostname }, "x")).toBeNull();
    }
  });

  it("omet une largeur d'écran inconnue", () => {
    expect(new URL(countUrl({ ...base, screenWidth: 0 }, "x")!).searchParams.has("s")).toBe(false);
  });
});
