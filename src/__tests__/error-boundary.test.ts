// @vitest-environment happy-dom
// Barrière d'erreurs (#190) : une vue qui lève une exception au rendu laisse un message et des boutons,
// jamais une fenêtre vide ; « Réessayer » et le changement de vue la font repartir.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { getT } from "../i18n";

let broken = true;
function View({ name }: { name: string }) {
  if (broken && name === "plan") throw new Error("panne de la vue");
  return createElement("p", null, `vue ${name}`);
}

let host: HTMLElement;
let root: ReturnType<typeof createRoot>;
const show = (name: string, whole = false) =>
  act(async () => root.render(createElement(ErrorBoundary, { resetKey: name, whole, children: createElement(View, { name }) })));

beforeEach(() => {
  broken = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

it("montre le panneau à la place de la vue en panne, puis repart avec « Réessayer »", async () => {
  const c = getT().app.crash;
  await show("plan");
  expect(host.querySelector("[role=alert]")?.textContent).toContain(c.title);
  expect(host.textContent).not.toContain("vue plan");
  broken = false;
  const retry = [...host.querySelectorAll("button")].find((b) => b.textContent === c.retry)!;
  await act(async () => retry.click());
  expect(host.textContent).toBe("vue plan");
});

it("changer de vue retire le panneau", async () => {
  await show("plan");
  expect(host.querySelector("[role=alert]")).not.toBeNull();
  await show("bible");
  expect(host.textContent).toBe("vue bible");
});

it("la barrière de toute l'app a son propre texte", async () => {
  await show("plan", true);
  expect(host.textContent).toContain(getT().app.crash.titleApp);
});
