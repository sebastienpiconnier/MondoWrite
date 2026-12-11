// @vitest-environment happy-dom
// Ce que la plateforme permet (#226) : l'app pour ordinateur, l'app mobile, la version web.

import { afterEach, describe, expect, it } from "vitest";
import { canReadPages, canUseAssistant, inBrowser } from "../capabilities";
import { mcpAvailable } from "../mcp";

const tauri = (on: boolean) => {
  const w = window as unknown as Record<string, unknown>;
  if (on) w.__TAURI_INTERNALS__ = {};
  else delete w.__TAURI_INTERNALS__;
};

afterEach(() => tauri(false));

describe("capacités", () => {
  it("version web : ni assistant IA ni lecture des pages, mais on le sait", () => {
    expect(inBrowser()).toBe(true);
    expect(canUseAssistant()).toBe(false);
    expect(canReadPages()).toBe(false);
    expect(mcpAvailable()).toBe(false);
  });

  it("app pour ordinateur : tout", () => {
    tauri(true);
    expect(inBrowser()).toBe(false);
    expect(canUseAssistant()).toBe(true);
    expect(canReadPages()).toBe(true);
    expect(mcpAvailable()).toBe(true);
  });
});
