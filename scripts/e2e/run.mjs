// Tests de bout en bout de MondoWrite dans le navigateur (Chromium piloté par playwright-core).
// Ils attrapent ce que Vitest ne voit pas : rendu React réel, raccourcis, éditeurs TipTap, React Flow,
// erreurs levées par la page (sélecteur Zustand instable, boucle de rendu…).
//
//   npm run e2e                     tous les scénarios
//   npm run e2e -- canevas bible    seulement ceux dont le nom contient un de ces mots
//
// Le serveur de développement (Vite) est lancé sur un port libre, puis arrêté à la fin. Stockage :
// localStorage du navigateur, un contexte neuf (donc un stockage vide) par scénario.
// Navigateur : CHROMIUM=<chemin> s'il est donné, sinon celui de playwright-core
// (`npx playwright-core install chromium`), sinon le plus récent trouvé dans PLAYWRIGHT_BROWSERS_PATH.
// E2E_HEADED=1 montre la fenêtre. Un scénario échoué laisse sa capture dans scripts/e2e/captures/
// (dossier ignoré par Git).

import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { homedir } from "node:os";

const root = resolve(import.meta.dirname, "../..");
const SHOTS = join(root, "scripts/e2e/captures");

// Scénarios qui échouent à cause d'un bogue connu de l'app, pas encore corrigé : rapportés, sans faire
// échouer la commande. Retirer le nom dès que le bogue est corrigé (un scénario connu qui passe est signalé).
const KNOWN = new Set([]);

/** Délai par lettre à ne pas dépasser dans un long manuscrit (scénario « réactivité »). */
const LETTER_LIMIT_MS = 200;

// ---------------------------------------------------------------------------------------------
// Serveur et navigateur

function freePort() {
  return new Promise((ok, ko) => {
    const srv = createServer();
    srv.unref();
    srv.on("error", ko);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => ok(port));
    });
  });
}

async function startVite() {
  const port = await freePort();
  // Vite lancé par node directement : pas de shell, la même commande sous Windows, macOS et Linux.
  const bin = join(root, "node_modules/vite/bin/vite.js");
  const child = spawn(process.execPath, [bin, "--port", String(port), "--strictPort", "--host", "127.0.0.1"], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, BROWSER: "none" },
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const url = `http://127.0.0.1:${port}/`;
  const until = Date.now() + 60_000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`Vite s'est arrêté :\n${log}`);
    try {
      const r = await fetch(url);
      if (r.ok) return { url, child, log: () => log };
    } catch {
      /* pas encore prêt */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  child.kill();
  throw new Error(`Vite ne répond pas sur ${url} :\n${log}`);
}

function findChromium() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  try {
    const own = chromium.executablePath();
    if (own && existsSync(own)) return undefined; // celui de playwright-core, trouvé seul
  } catch {
    /* pas de navigateur pour cette version */
  }
  // Un autre Playwright a peut-être installé une révision voisine de Chromium.
  const dirs = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), ".cache/ms-playwright"), join(homedir(), "Library/Caches/ms-playwright"), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "ms-playwright")].filter(Boolean);
  const exes = ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-win64/chrome.exe", "chrome-win/chrome.exe", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium", "chrome-mac/Chromium.app/Contents/MacOS/Chromium"];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const revs = readdirSync(dir)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const rev of revs) for (const exe of exes) if (existsSync(join(dir, rev, exe))) return join(dir, rev, exe);
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Outils des scénarios

class Failure extends Error {}

/** Nouveau projet : le formulaire est sur la page tant qu'il n'y a aucun projet, sinon dans une fenêtre. */
async function openNewForm(page) {
  if (await page.locator(".home-form input[type=text]").first().isVisible().catch(() => false)) return;
  await page.locator(".home-new").click();
  await page.locator(".home-form input[type=text]").first().waitFor();
}

/** Réglages (#57) : le bouton ouvre le menu de l'app, puis « Réglages… » ouvre la fenêtre des réglages. */
async function openSettings(page) {
  await page.getByRole("button", { name: "Réglages et aide", exact: true }).first().click();
  await page.getByRole("menuitem", { name: /^Réglages…/ }).click();
}

/** Attend qu'une condition soit vraie (fonction asynchrone), sinon échoue avec le message donné. */
async function until(check, message, timeout = 8000) {
  const end = Date.now() + timeout;
  let last;
  for (;;) {
    try {
      last = await check();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    if (Date.now() > end) throw new Failure(`${message}${last instanceof Error ? ` (${last.message.split("\n")[0]})` : ""}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

function assert(ok, message) {
  if (!ok) throw new Failure(message);
}

// Erreurs de React à repérer même quand elles arrivent en simple avertissement.
const REACT_ERRORS = [/Maximum update depth/i, /getSnapshot should be cached/i, /Cannot update a component/i, /Encountered two children with the same key/i, /Each child in a list should have a unique "key"/i, /is not a function/i, /Cannot read properties of/i];

/** Erreurs de console sans rapport avec l'app : ressources réseau refusées (sites extérieurs coupés, polices). */
const NOISE = [/Failed to load resource/i, /net::ERR_/i, /Download the React DevTools/i];

function helpers(page, base) {
  const h = {
    page,
    wait: (ms) => page.waitForTimeout(ms),
    /** Page des projets d'un stockage vide. */
    async home() {
      await page.goto(base);
      await page.locator(".home").waitFor({ timeout: 20_000 });
    },
    /** Crée un projet depuis l'accueil et attend le canevas. */
    async create(title, kind = "roman") {
      await h.home();
      await openNewForm(page);
      await page.locator(".home-form input[type=text]").fill(title);
      await page.locator(`.home-kinds input[value="${kind === "scenario" ? "scenario" : "roman"}"]`).check();
      await page.locator(".home-create").click();
      await h.canvas();
    },
    /** Ouvre le projet d'exemple (bouton à côté de « Créer le projet »). */
    async example() {
      await h.home();
      // Sans projet, le bouton est à côté de « Créer le projet » ; sinon dans la barre latérale.
      const inline = page.locator(".home-form .home-buttons .ghost-button").first();
      if (await inline.isVisible().catch(() => false)) await inline.click();
      else await page.locator(".home-nav-item", { hasText: "Essayer avec un exemple" }).click();
      await h.canvas();
      // La visite guidée s'ouvre avec l'exemple : on la ferme si elle est là.
      await h.closeTour();
    },
    async closeTour() {
      await h.wait(400);
      for (let i = 0; i < 3 && (await page.locator(".tour").count()); i++) {
        await page.keyboard.press("Escape");
        await h.wait(200);
      }
    },
    async canvas() {
      await page.locator(".react-flow").waitFor({ timeout: 20_000 });
      await page.locator(".topbar, .rail-bar").first().waitFor();
    },
    cards: () => page.locator(".react-flow__node-card"),
    cardsOf: (type) => page.locator(`.react-flow__node-card .card.type-${type}`),
    edges: () => page.locator(".react-flow__edge"),
    /** Titres des cartes du canevas, avec leur type. */
    cardList: () =>
      page.evaluate(() =>
        [...document.querySelectorAll(".react-flow__node-card .card")].map((c) => ({
          type: [...c.classList].find((k) => k.startsWith("type-"))?.slice(5),
          title: c.querySelector(".card-title")?.value ?? "",
        })),
      ),
    /** Clic sur le fond du canevas, loin des cartes : retire le focus d'un champ et la sélection. */
    async pane() {
      const box = await page.locator(".react-flow__pane").boundingBox();
      await page.mouse.click(box.x + box.width - 260, box.y + box.height - 140);
      await h.wait(150);
    },
    /** Nouvelle carte (touche N) avec un titre ; rend son identifiant. */
    async newCard(title) {
      await h.pane();
      const before = await page.locator(".react-flow__node-card").evaluateAll((els) => els.map((e) => e.dataset.id));
      await page.keyboard.press("n");
      const id = await until(
        async () => (await page.locator(".react-flow__node-card").evaluateAll((els) => els.map((e) => e.dataset.id))).find((x) => !before.includes(x)),
        "la touche N n'a pas créé de carte",
      );
      await until(() => page.locator(`.react-flow__node[data-id="${id}"] .card-title`).evaluate((el) => el === document.activeElement), "le titre de la nouvelle carte n'a pas le focus");
      await page.keyboard.type(title);
      await h.wait(100);
      return id;
    },
    node: (id) => page.locator(`.react-flow__node[data-id="${id}"]`),
    /** Projet enregistré dans le localStorage (fichiers par chemin). */
    async files() {
      return page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        return key ? JSON.parse(localStorage.getItem(key)) : {};
      });
    },
    /** Attend l'enregistrement automatique (800 ms après la dernière modification). */
    async saved(check, message) {
      return until(async () => check(await h.files()), message, 6000);
    },
    /** Recharge la page puis rouvre le premier projet de la liste (l'app revient toujours à l'accueil). */
    async reloadAndOpen() {
      await page.reload();
      await page.locator(".home").waitFor({ timeout: 20_000 });
      await page.locator(".home-project").first().click();
      await h.canvas();
    },
    async view(n) {
      await page.keyboard.press(`Control+${n}`);
      await h.wait(400);
    },
  };
  return h;
}

// ---------------------------------------------------------------------------------------------
// Scénarios (textes de l'interface tirés de src/i18n/fr.ts, ou en.ts pour le scénario en anglais)

const scenarios = [
  {
    name: "canevas : carte créée par N, devenue Personnage, retrouvée après rechargement",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare");
      const id = await h.newCard("Inès Morvan");
      await h.node(id).locator(".card-type").click();
      const selected = page.getByRole("option", { selected: true });
      await until(() => selected.evaluate((el) => el === document.activeElement), "le type courant n’a pas le focus");
      await page.keyboard.press("ArrowDown");
      const candidate = page.getByRole("option", { name: "Personnage", exact: true });
      assert(await candidate.evaluate((el) => el === document.activeElement), "la flèche ne donne pas le focus au type suivant");
      assert(await selected.count() === 1 && await candidate.getAttribute("aria-selected") === "false", "déplacer le focus a changé le type");
      await page.keyboard.press("Enter");
      await until(() => h.node(id).locator(".card.type-personnage").count(), "la carte n'est pas devenue Personnage");
      await h.saved((f) => /type: personnage/.test(f[`cartes/${id}.md`] ?? ""), "la carte Personnage n'a pas été enregistrée");
      await h.reloadAndOpen();
      const cards = await h.cardList();
      assert(cards.length === 1, `1 carte attendue après rechargement, ${cards.length} trouvée(s)`);
      assert(cards[0].type === "personnage" && cards[0].title === "Inès Morvan", `carte relue : ${JSON.stringify(cards[0])}`);
    },
  },
  {
    name: "clic droit sur le canevas (#146) : un menu, pas de carte ; « Créer ici : Personnage » crée la carte, Échap ferme",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare");
      const pane = page.locator(".react-flow__pane");
      await pane.click({ button: "right", position: { x: 300, y: 220 } });
      const menu = page.getByRole("menu", { name: "Menu du canevas" });
      await until(() => menu.count(), "le clic droit n'a pas ouvert de menu");
      assert((await h.cardList()).length === 0, "le clic droit a créé une carte");
      await page.keyboard.press("Escape");
      await until(async () => (await menu.count()) === 0, "Échap n'a pas fermé le menu");
      await pane.click({ button: "right", position: { x: 300, y: 220 } });
      await menu.getByRole("menuitem", { name: "Créer ici : Personnage" }).click();
      await until(() => page.locator(".card.type-personnage").count(), "le menu n'a pas créé de carte Personnage");
      assert((await h.cardList()).length === 1, "une seule carte attendue");
    },
  },
  {
    name: "menus ⋯ (1.11.1) : une carte part à la corbeille par son menu, la corbeille en dernier et en rouge ; Annuler la remet",
    async run(h) {
      const { page } = h;
      await h.create("Menus");
      const id = await h.newCard("Inès");
      await h.pane();
      await h.node(id).hover();
      await h.node(id).getByRole("button", { name: "Plus d’actions" }).click();
      const items = page.getByRole("menuitem");
      const last = items.last();
      assert((await last.textContent())?.trim() === "Mettre à la corbeille", `dernière entrée : ${await last.textContent()}`);
      assert(await last.evaluate((el) => el.classList.contains("is-danger")), "la corbeille n'est pas marquée en rouge");
      await last.click();
      await until(async () => (await h.cards().count()) === 0, "la carte n'est pas partie à la corbeille");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => (await h.cards().count()) === 1, "Ctrl+Z n'a pas remis la carte");
      // Barre du haut : plus de bouton Enregistrer, le statut enregistre ; « Projets » ramène à l'accueil.
      assert((await page.getByRole("button", { name: "Enregistrer", exact: true }).count()) === 0, "le bouton Enregistrer est encore là");
      await page.locator(".topbar .tb-back").click();
      await until(() => page.locator(".home-new").first().isVisible(), "« Projets » ne ramène pas à l'accueil");
    },
  },
  {
    name: "accueil : nouveau projet en fenêtre, couvertures ou liste gardée sur l'appareil, recherche",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare");
      await page.locator(".topbar .tb-back").click();
      await page.locator(".home-new").click();
      await until(() => page.locator("dialog.home-dialog .home-form").isVisible(), "« Nouveau projet » n'ouvre pas sa fenêtre");
      await page.locator("dialog.home-dialog .home-form input[type=text]").fill("Nuit blanche");
      await page.locator('dialog.home-dialog .home-kinds input[value="scenario"]').check();
      await page.locator("dialog.home-dialog .home-create").click();
      await h.canvas();
      await page.locator(".topbar .tb-back").click();
      await until(async () => (await page.locator(".home-list.is-grid .home-card").count()) === 2, "les deux projets ne sont pas en couvertures");
      await page.getByRole("button", { name: "Liste", exact: true }).click();
      await until(() => page.locator(".home-list.is-list").isVisible(), "la vue Liste ne s'affiche pas");
      await page.getByRole("searchbox").fill("phare");
      await until(async () => (await page.locator(".home-list .home-row").count()) === 1, "la recherche ne filtre pas les projets");
      await page.reload();
      await page.locator(".home").waitFor();
      await until(() => page.locator(".home-list.is-list").isVisible(), "la vue Liste n'est pas gardée après un rechargement");
      await page.getByRole("button", { name: "Scénarios", exact: true }).click();
      await until(async () => (await page.locator(".home-list .home-row").count()) === 1, "le filtre Scénarios ne garde pas le seul scénario");
    },
  },
  {
    name: "fils : relier deux cartes en glissant, annuler, rétablir",
    async run(h) {
      const { page } = h;
      await h.create("Fils");
      const a = await h.newCard("Inès");
      const b = await h.newCard("Yann");
      await h.pane();
      // Écartées l'une de l'autre pour que le fil soit net.
      const ba = await h.node(a).boundingBox();
      const bb = await h.node(b).boundingBox();
      assert(ba && bb, "cartes introuvables à l'écran");
      const from = await h.node(a).locator(".react-flow__handle-bottom.source, .react-flow__handle-bottom").first().boundingBox();
      assert(from, "point d'accroche du bas introuvable");
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      const tx = bb.x + bb.width / 2, ty = bb.y + bb.height / 2;
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((tx - from.x) * i) / 12, from.y + ((ty - from.y) * i) / 12);
      await page.mouse.up();
      await until(async () => (await h.edges().count()) === 1, "le fil n'a pas été tiré");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => (await h.edges().count()) === 0, "Ctrl+Z n'a pas retiré le fil");
      assert((await h.cards().count()) === 2, "Ctrl+Z a retiré une carte en plus du fil");
      await page.keyboard.press("Control+Shift+z");
      await until(async () => (await h.edges().count()) === 1, "Ctrl+Maj+Z n'a pas remis le fil");
      await h.saved((f) => (JSON.parse(f["cosmos.json"] ?? "{}").links ?? []).length === 1, "le fil rétabli n'a pas été enregistré");
    },
  },
  {
    name: "préparer et payer : le sens d'un fil entre deux scènes, et l'ordre signalé dans « Vérifier » (#119)",
    async run(h) {
      const { page } = h;
      await h.create("Préparer");
      await h.view(2);
      for (const title of ["Le dîner", "Le fusil"]) {
        await page.getByPlaceholder("Nouvelle scène…").fill(title);
        await page.getByPlaceholder("Nouvelle scène…").press("Enter");
        await h.wait(200);
      }
      await h.view(1);
      const scenes = page.locator(".react-flow__node-card:has(.card.type-scene)");
      await until(async () => (await scenes.count()) === 2, "les deux scènes ne sont pas sur le canevas");
      const [a, b] = await scenes.evaluateAll((els) => els.map((e) => e.dataset.id));
      const from = await h.node(a).locator(".react-flow__handle-bottom").first().boundingBox();
      const bb = await h.node(b).boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      const tx = bb.x + bb.width / 2, ty = bb.y + bb.height / 2;
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((tx - from.x) * i) / 12, from.y + ((ty - from.y) * i) / 12);
      await page.mouse.up();
      await until(async () => (await h.edges().count()) === 1, "le fil n'a pas été tiré");
      await h.pane();
      // Le fil choisi : son éditeur propose l'ordre des deux scènes.
      const mid = await page.locator(".react-flow__edge.scene-arrow .react-flow__edge-path").first().evaluate((path) => {
        const pt = path.getPointAtLength(path.getTotalLength() / 2);
        const m = path.getScreenCTM();
        return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
      });
      await page.mouse.click(mid.x, mid.y);
      const order = page.getByRole("combobox", { name: "Ordre des deux scènes" });
      await until(() => order.isVisible(), "l'éditeur du fil ne propose pas l'ordre des deux scènes");
      // Un seul sens par relation : la scène qui vient d'abord prépare l'autre, ou l'entraîne (#176).
      const sheet = await order.evaluate((el) => [...el.options].map((o) => o.textContent));
      assert(sheet.length === 3 && sheet[1]?.startsWith("Le dîner prépare") && sheet[2]?.startsWith("Le dîner entraîne"), `options inattendues : ${JSON.stringify(sheet)}`);
      await order.selectOption({ index: 1 });
      await page.keyboard.press("Escape");
      await until(() => page.locator(".react-flow__edge.is-setup").isVisible(), "le fil ne se dessine pas en « prépare »");
      await until(() => page.locator(".react-flow").getByText("prépare A", { exact: true }).first().isVisible(), "le fil sans étiquette ne dit pas « prépare A »");
      await h.saved((f) => Object.values(JSON.parse(f["cosmos.json"] ?? "{}").setups ?? {}).includes(a), "le sens du fil n'est pas enregistré dans setups");
      // Rouvert, l'éditeur du fil montre l'étiquette enregistrée (vide), jamais « prépare A ».
      const arc = await page.locator(".react-flow__edge.is-setup .react-flow__edge-path").first().evaluate((path) => {
        const pt = path.getPointAtLength(path.getTotalLength() / 4);
        const m = path.getScreenCTM();
        return { x: pt.x * m.a + pt.y * m.c + m.e, y: pt.x * m.b + pt.y * m.d + m.f };
      });
      await page.mouse.click(arc.x, arc.y);
      await until(() => order.isVisible(), "l'éditeur du fil ne se rouvre pas");
      assert((await page.locator(".label-editor input").inputValue()) === "", "l'éditeur du fil reprend l'étiquette affichée");
      await page.keyboard.press("Escape");
      // La carte qui prépare porte sa pastille ; un clic met ses préparations en avant.
      const badge = h.node(a).locator(".card-setups");
      await until(() => badge.isVisible(), "la carte qui prépare n'a pas de pastille");
      assert((await badge.textContent())?.includes("Prépare A"), `pastille inattendue : ${await badge.textContent()}`);
      await badge.click();
      await until(() => page.getByText("Liens de « Le dîner »").isVisible(), "la pastille ne met pas les préparations en avant");
      await page.getByRole("button", { name: "Tout revoir" }).click();
      // Filtre « Préparations et causes seulement ».
      await page.getByRole("button", { name: "Filtrer les cartes" }).click();
      await page.getByLabel("Préparations et causes seulement").check();
      await page.keyboard.press("Escape");
      await until(() => page.getByText("Filtre actif : préparations et causes seulement").isVisible(), "le filtre des préparations n'est pas annoncé");
      await page.locator(".filter-banner").getByRole("button", { name: "Tout afficher" }).click();
      // L'onglet « Scène » du Manuscrit dit ce que la scène prépare.
      await h.view(4);
      await until(() => page.locator(".scene-setups").isVisible(), "l'onglet Scène ne montre pas les préparations");
      // Le fusil passe avant le dîner : la scène qui paie vient avant celle qui prépare, « Vérifier » le signale.
      await h.view(2);
      await page.getByRole("button", { name: /^Réordonner Le fusil/ }).press("ArrowUp");
      await h.wait(200);
      await h.view(4);
      await page.locator(".side-tabs").getByRole("button", { name: /^Vérifier/ }).click();
      const item = page.locator(".review-group", { hasText: "Une scène qui paie avant d’être préparée" }).locator(".review-item");
      await until(async () => (await item.count()) === 1, "« Vérifier » ne signale pas la scène qui paie avant d'être préparée");
    },
  },
  {
    name: "Plan : la poignée fait défiler un long plan jusqu’à une scène hors écran, dans une autre case",
    async run(h) {
      const { page } = h;
      await h.create("Le passage");
      await h.view(2);
      await page.locator('select:has(option[value="troisActes"])').selectOption("troisActes");
      const beats = page.locator(".plan-beat.is-beat");
      for (let b = 0; b < 2; b++) {
        const field = beats.nth(b).locator(".plan-add input");
        for (let i = 1; i <= 8; i++) {
          await field.fill(`Acte ${b + 1}, scène ${i}`);
          await field.press("Enter");
        }
      }
      const ids = (list) => list.locator(".plan-scene").evaluateAll((rows) => rows.map((r) => r.dataset.scene));
      const first = await ids(beats.first()), second = await ids(beats.nth(1));
      const row = (id) => page.locator(`.plan-scene[data-scene="${id}"]`);
      const source = row(first[4]).locator(".reorder-handle");
      await source.evaluate((e) => e.scrollIntoView({ block: "center" }));
      const handle = await source.boundingBox();
      const list = await page.locator(".sequencer").boundingBox();
      const x = list.x + list.width / 2, y = list.y + list.height - 5;
      assert((await row(second[1]).boundingBox()).y > y, "la destination devrait commencer hors écran");
      await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 8 });
      // Le pointeur reste immobile : le défilement doit aussi renouveler la cible sous lui.
      await until(async () => {
        const id = await page.locator(".plan-scene[data-drop-target]").getAttribute("data-scene", { timeout: 200 });
        return second.indexOf(id) >= 2;
      }, "le bord du Plan ne fait pas apparaître les scènes de la case suivante");
      // Revenir au centre d’une ligne désormais visible arrête le défilement avant de la déposer.
      const target = second[1];
      const dest = await row(target).boundingBox();
      await page.mouse.move(x, dest.y + dest.height / 2);
      await page.mouse.up();
      const expected = [...second];
      expected.splice(second.indexOf(target) + 1, 0, first[4]);
      assert(JSON.stringify(await ids(beats.first())) === JSON.stringify(first.filter((id) => id !== first[4])), "la case de départ a changé d’ordre");
      assert(JSON.stringify(await ids(beats.nth(1))) === JSON.stringify(expected), "la scène n’est pas déposée après la destination");
      assert(await page.getByRole("menu").count() === 0, "le glisser a aussi ouvert le menu de la poignée");
      await h.wait(400); // la scène déposée glisse encore jusqu'à sa place (#265)
      const moved = await source.boundingBox();
      await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, list.y + 6, { steps: 8 });
      await until(() => page.locator(".plan-beat [data-drop-target], .plan-beat[data-drop-target]").count(), "pas de cible avant l’annulation");
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert(await page.locator("[data-drop-target]").count() === 0, "Échap garde le repère du dépôt");
      assert(JSON.stringify(await ids(beats.nth(1))) === JSON.stringify(expected), "Échap a déplacé la scène");
      assert(await page.getByRole("menu").count() === 0, "Échap a ouvert le menu de la poignée");
    },
  },
  {
    name: "enchaînements à relire : une scène déplacée dans le Plan, signalée puis validée dans « Vérifier » (#120)",
    async run(h) {
      const { page } = h;
      await h.create("Enchaînements");
      await h.view(2);
      for (const title of ["Un", "Deux", "Trois", "Quatre"]) {
        await page.getByPlaceholder("Nouvelle scène…").fill(title);
        await page.getByPlaceholder("Nouvelle scène…").press("Enter");
        await h.wait(200);
      }
      // L'ordre de départ est validé : rien à relire.
      await h.view(4);
      await page.locator(".side-tabs").getByRole("button", { name: /^Vérifier/ }).click();
      const group = page.locator(".review-group", { hasText: "Un enchaînement à relire" });
      await h.wait(300);
      assert((await group.count()) === 0, "un enchaînement est signalé sans aucun déplacement");
      // « Quatre » monte d'un cran : Un, Deux, Quatre, Trois.
      await h.view(2);
      await page.getByRole("button", { name: /^Réordonner Quatre/ }).click();
      await page.getByRole("menuitem", { name: "Monter la scène « Quatre »" }).click();
      await h.view(4);
      await page.locator(".side-tabs").getByRole("button", { name: /^Vérifier/ }).click();
      const items = group.locator(".review-item");
      await until(async () => (await items.count()) === 2, "les deux nouveaux enchaînements ne sont pas signalés");
      await until(() => items.first().getByText("Relire le passage de « Deux » (scène 2) à « Quatre » (scène 3)").isVisible(), "le premier enchaînement n'est pas « Deux » vers « Quatre »");
      await items.first().getByRole("button", { name: "C’est bon" }).click();
      await until(async () => (await items.count()) === 1, "« C'est bon » ne retire pas l'enchaînement");
      await h.saved((f) => (JSON.parse(f["cosmos.json"] ?? "{}").transitions ?? []).length >= 5, "les enchaînements validés ne sont pas enregistrés");
      // Remonter « Quatre » d'un cran encore puis tout valider.
      await h.view(2);
      await page.getByRole("button", { name: /^Réordonner Quatre/ }).press("ArrowUp");
      await h.view(4);
      await page.locator(".side-tabs").getByRole("button", { name: /^Vérifier/ }).click();
      await until(async () => (await items.count()) >= 2, "le second déplacement n'est pas signalé");
      await group.getByRole("button", { name: "Tout valider" }).click();
      await until(async () => (await group.count()) === 0, "« Tout valider » laisse des enchaînements à relire");
    },
  },
  {
    name: "exemple : ouverture et passage par les quatre vues",
    async run(h) {
      const { page } = h;
      await h.example();
      const n = await until(async () => ((await h.cards().count()) >= 21 ? h.cards().count() : 0), "moins de 21 cartes dans le projet d'exemple");
      assert(n >= 21, `${n} cartes`);
      await h.view(2);
      await page.locator(".plan, .plan-view, main").first().waitFor();
      await until(() => page.getByText("Le loup", { exact: false }).first().isVisible(), "le Plan ne montre pas les scènes de l'exemple");
      await h.view(3);
      await until(() => page.locator(".bible, .bible-main").first().isVisible(), "la Bible ne s'affiche pas");
      await h.view(4);
      await until(() => page.locator(".ProseMirror").first().isVisible(), "le Manuscrit ne montre pas d'éditeur");
      await h.view(1);
      await until(async () => (await h.cards().count()) >= 21, "retour au canevas : cartes absentes");
      // Lot 17 ter : « Organiser » faisait boucler React (rang d'une case recréé à chaque lecture).
      await page.getByRole("button", { name: "Organiser le canevas" }).first().click();
      await until(() => page.locator(".react-flow__node-frame").count(), "« Organiser » n'a posé aucun cadre");
    },
  },
  {
    name: "couleurs franches des intrigues (#157) : réglage, noms au survol des scènes, noms des couleurs dans la fiche",
    async run(h) {
      const { page } = h;
      await h.example();
      await page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("cosmos:reglages") || "{}");
        localStorage.setItem("cosmos:reglages", JSON.stringify({ ...s, plotPalette: "bold" }));
      });
      await h.reloadAndOpen();
      assert((await page.locator("html").getAttribute("data-plot-palette")) === "bold", "la palette franche n'est pas posée");
      await h.view(2);
      const colored = page.locator(".plan-scene.has-plot").first();
      await until(() => colored.count(), "aucune scène colorée dans le Plan");
      assert(/^Intrigues?\s:\s/u.test((await colored.getAttribute("title")) ?? ""), `pas de nom d'intrigue au survol : ${await colored.getAttribute("title")}`);
      assert(/Intrigue/.test(await colored.locator(".sr-only").first().innerText()), "pas de nom d'intrigue pour un lecteur d'écran");
      await h.view(3);
      await page.locator(".bible-toc").getByRole("button", { name: /Intrigues/ }).first().click();
      await until(() => page.locator(".plot-color.is-named").count(), "la fiche d'une intrigue ne nomme pas ses couleurs");
      await until(() => page.getByRole("radio", { name: "Vermillon" }).count(), "la couleur « Vermillon » n'est pas proposée");
    },
  },
  {
    name: "ruban expliqué (#163) : « Lire le ruban » montre la légende, toucher un trait dit le nom de l'étape ; aide des préparations",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      const ribbon = page.locator("nav.ribbon").first();
      await until(() => ribbon.isVisible(), "pas de ruban dans le Manuscrit");
      await ribbon.getByRole("button", { name: "Lire le ruban" }).click();
      await until(() => ribbon.locator(".ribbon-key li").count(), "la légende du ruban ne s'ouvre pas");
      const mark = ribbon.locator(".ribbon-mark").nth(1);
      await mark.click({ force: true });
      await until(async () => /%/.test((await ribbon.locator(".ribbon-peek").innerText().catch(() => "")) ?? ""), "toucher un trait ne dit pas le nom de l'étape");
      const hint = page.locator(".scene-setups-hint");
      if (await hint.count()) assert(/prépare ce qu’une autre paie/.test(await hint.first().innerText()), "l'aide des préparations manque");
    },
  },
  {
    name: "garder sa place (#144) : la scène du Manuscrit choisie sur le canevas et montrée dans le Plan, le curseur retrouvé au retour",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      const rows = page.locator(".ms-scenes [data-scene], [data-scene].is-movable, button[data-scene]");
      await until(() => rows.count(), "le volet des scènes est vide");
      const id = await rows.nth(2).getAttribute("data-scene");
      await rows.nth(2).click();
      await h.wait(500);
      // Le curseur dans le premier paragraphe de la scène, au bout.
      await page.locator(`.ProseMirror [data-scene-id="${id}"]`).locator("xpath=following-sibling::p[1]").click();
      await page.keyboard.press("End");
      await page.keyboard.type("ZZZ");
      await h.wait(300);
      await h.view(1);
      await until(() => page.locator(`.react-flow__node.selected[data-id="${id}"]`).count(), "le canevas n'a pas choisi la carte de la scène où l'on écrivait");
      await h.view(4);
      await h.wait(300);
      await h.view(2);
      await until(() => page.evaluate((sid) => document.activeElement?.closest("[data-scene]")?.getAttribute("data-scene") === sid, id), `le Plan ne montre pas la ligne de la scène ${id} : ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`);
      await h.view(4);
      await h.wait(500);
      await page.keyboard.type("QQQ");
      await h.saved((f) => (f[`manuscrit/${id}.md`] ?? "").includes("ZZZQQQ"), "le curseur n'est pas revenu à sa place dans la scène");
    },
  },
  {
    name: "garder sa place (#153) : Scénario › Canevas › Séquencier montre la scène, la séquence repliée qui la contient se déplie",
    async run(h) {
      const { page } = h;
      await h.create("Place", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, act] of [["INT. PHARE – NUIT", "La lanterne tourne."], ["EXT. QUAI – NUIT", "La pluie."], ["INT. CUISINE – JOUR", "Le café."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type(act);
        await page.keyboard.press("Enter");
      }
      await page.locator(".sp-editor [data-el=action]", { hasText: "Le café." }).click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      await h.saved((f) => /\[\[cosmos:seq:[^\]]+\]\]\s*\n+\s*INT\. CUISINE/.test(f["scenario.fountain"] ?? ""), "la séquence n'est pas posée au-dessus de la troisième scène");
      // La séquence repliée dans le séquencier : la scène n'y a plus de ligne.
      await h.view(2);
      const row = page.locator(".sq-section.sq-part");
      await row.getByRole("button", { name: /^Replier/ }).click();
      await until(async () => (await page.locator(".sq-scene").count()) === 2, "replier la séquence ne cache pas sa scène");
      await h.view(4);
      await page.locator(".sp-editor [data-el=action]", { hasText: "Le café." }).click();
      await page.keyboard.press("End");
      await h.wait(300);
      await h.view(1);
      const picked = page.locator(".react-flow__node.selected");
      await until(() => picked.count(), "le canevas n'a pas choisi la carte de la scène");
      const id = await picked.first().getAttribute("data-id");
      await h.view(2);
      await until(
        () => page.evaluate((sid) => document.activeElement?.closest("[data-scene]")?.getAttribute("data-scene") === sid, id),
        `le séquencier ne montre pas la scène ${id} : ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160))}`,
      );
      assert((await page.locator(".sq-scene").count()) === 3, "la séquence ne s'est pas dépliée");
    },
  },
  {
    name: "déplacer des lignes (#145) : Alt Maj ↑ monte le paragraphe du Manuscrit, enregistré dans le nouvel ordre",
    async run(h) {
      const { page } = h;
      await h.create("Lignes");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le phare");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Premier.");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Second.");
      await page.keyboard.press("Alt+Shift+ArrowUp");
      await page.keyboard.type(" Monté.");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && /Second\. Monté\.\s+Premier\./.test(v)), "le paragraphe n'est pas monté avec le curseur");
    },
  },
  {
    name: "fiche de scène reliée (#137 à #139) : un personnage créé depuis l'onglet Scène est relié ; double-clic sur sa carte, ses scènes ; délier",
    async run(h) {
      const { page } = h;
      await h.create("Liens");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le phare");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      await page.locator(".ProseMirror[contenteditable=true]").first().waitFor();
      await page.getByRole("button", { name: "Ajouter : Personnages" }).click();
      await page.getByRole("combobox", { name: "Ajouter : Personnages" }).fill("Inès");
      await page.keyboard.press("Enter");
      await until(() => page.locator(".scene-links .link-pill", { hasText: "Inès" }).count(), "la pastille du personnage n'apparaît pas");
      await h.saved((f) => Object.values(f).some((v) => /type: personnage/.test(v) && /Inès/.test(v)) && /"links":\s*\[\s*\{/.test(f["cosmos.json"] ?? ""), "le personnage et son fil ne sont pas enregistrés");
      const charId = Object.entries(await h.files()).find(([k, v]) => k.startsWith("cartes/") && /type: personnage/.test(v))[0].slice(7, -3);
      await h.view(1);
      const card = h.node(charId).locator(".card");
      await card.waitFor();
      const box = await card.boundingBox();
      await page.mouse.dblclick(box.x + box.width - 4, box.y + box.height / 2);
      await until(() => page.locator(".expanded-card .card-scenes .link-pill", { hasText: "Le phare" }).count(), "la carte agrandie du personnage ne montre pas sa scène");
      await page.locator(".expanded-card .card-scenes").getByRole("button", { name: "Délier de « Le phare »" }).click();
      await until(async () => (await page.locator(".expanded-card .card-scenes .link-pill").count()) === 0, "délier n'a pas retiré la pastille");
    },
  },
  {
    name: "image dans le texte (#87) : insérée par le ⋯ du Manuscrit, enregistrée en Markdown, sa description et sa place modifiables",
    async run(h) {
      const { page } = h;
      await h.create("Images");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le phare");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("La lanterne tourne.");
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Insérer une image…" }).click();
      const device = page.getByRole("button", { name: /^Choisir une image sur l’appareil/ });
      await device.waitFor();
      const chooser = page.waitForEvent("filechooser");
      await device.click();
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
      await (await chooser).setFiles({ name: "phare.png", mimeType: "image/png", buffer: png });
      const alt = page.getByRole("textbox", { name: "Description de l’image" });
      await until(() => alt.isVisible(), "l'image n'apparaît pas dans le texte");
      await alt.fill("Le phare sous l’orage");
      await page.getByRole("combobox", { name: "Place de l’image" }).selectOption("page");
      await h.saved(
        (f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && /!\[Le phare sous l’orage\]\(\.\.\/medias\/[A-Za-z0-9_-]+\.png "page"\)/.test(v)),
        "l'image n'est pas enregistrée en Markdown avec sa description et sa place",
      );
      await h.reloadAndOpen();
      await h.view(4);
      const figure = page.locator(".ms-page figure.scene-image");
      await until(async () => (await figure.count()) === 1, "après rechargement, l'image a disparu du texte");
      assert((await figure.getAttribute("data-place")) === "page", "après rechargement, l'image n'est plus seule sur sa page");
      assert((await figure.locator("input").inputValue()) === "Le phare sous l’orage", "après rechargement, la description de l'image est perdue");
    },
  },
  {
    name: "recherche (#160) : le nombre de passages, de cartes et de scènes à côté du champ, annoncé poliment",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      await until(() => page.locator(".manuscript .ProseMirror").first().isVisible(), "le Manuscrit ne s'ouvre pas");
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("loup");
      const count = page.locator(".search-count");
      await until(async () => /^\d+ passages$/.test(await count.innerText()), "pas de nombre de passages à côté du champ");
      const n = Number((await count.innerText()).split(" ")[0]);
      assert(n === (await page.locator(".search-result").count()), `${n} passages annoncés, ${await page.locator(".search-result").count()} listés`);
      assert((await count.getAttribute("aria-live")) === "polite", "le nombre n'est pas annoncé poliment");
      await page.locator(".search-input").fill("zzzz");
      await until(async () => (await count.innerText()) === "", "un nombre reste affiché sans résultat");
      await page.keyboard.press("Escape");
      await h.view(1);
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("loup");
      await until(async () => /^\d+ cartes?$/.test(await count.innerText()), `pas de nombre de cartes : « ${await count.innerText()} »`);
      await page.keyboard.press("Escape");
      await h.view(2);
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("loup");
      await until(async () => /^\d+ scènes?$/.test(await count.innerText()), `pas de nombre de scènes : « ${await count.innerText()} »`);
    },
  },
  {
    name: "recherche dans le Manuscrit (#85) : un mot tapé sans accent ni majuscule, sélectionné au milieu de l'écran, sans changer de vue",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      await until(() => page.locator(".manuscript .ProseMirror").first().isVisible(), "le Manuscrit ne s'ouvre pas");
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("DEVORA");
      await until(() => page.locator(".search-result").first().isVisible(), "aucun passage pour « DEVORA »");
      await page.locator(".search-input").press("Enter");
      await until(async () => (await page.evaluate(() => String(window.getSelection()))) === "dévora", "le mot trouvé n'est pas sélectionné dans le Manuscrit");
      assert(await page.locator(".manuscript").isVisible(), "la recherche a quitté le Manuscrit");
      // Le mot est au milieu de la colonne qui défile, pas en bas de l'écran.
      const off = await until(() =>
        page.evaluate(() => {
          const sel = window.getSelection();
          if (!sel || !sel.rangeCount) return null;
          const top = sel.getRangeAt(0).getBoundingClientRect().top;
          let box = sel.anchorNode?.parentElement ?? null;
          while (box && !(/(auto|scroll)/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
          const r = box ? box.getBoundingClientRect() : { top: 0, height: window.innerHeight };
          return { off: Math.abs(top - (r.top + r.height / 2)), height: r.height };
        }), "pas de sélection");
      assert(off.off < off.height * 0.15, `le mot n'est pas au milieu de l'écran (écart ${Math.round(off.off)} px sur ${Math.round(off.height)})`);
    },
  },
  {
    name: "recherche dans le Manuscrit (#85) : F3 et Maj+F3 passent d'un passage à l'autre, la recherche rouverte part du suivant, un titre de chapitre est trouvé",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      await until(() => page.locator(".manuscript .ProseMirror").first().isVisible(), "le Manuscrit ne s'ouvre pas");
      // Rang (dans tout le livre) de l'occurrence sélectionnée : on compte les « galette » qui la précèdent.
      const rank = () =>
        page.evaluate(() => {
          const sel = window.getSelection();
          if (!sel || !sel.rangeCount || !/^galette$/i.test(String(sel))) return -1;
          const root = document.querySelector(".manuscript .ProseMirror");
          const before = document.createRange();
          before.setStart(root, 0);
          before.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
          return (before.toString().match(/galette/gi) ?? []).length;
        });
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("galette");
      await until(async () => (await page.locator(".search-result").count()) >= 3, "moins de trois passages pour « galette »");
      await page.locator(".search-input").press("Enter");
      await until(async () => (await rank()) === 0, "le premier passage n'est pas sélectionné");
      await page.keyboard.press("F3");
      await until(async () => (await rank()) === 1, "F3 ne mène pas au passage suivant");
      await page.keyboard.press("F3");
      await until(async () => (await rank()) === 2, "F3 ne mène pas au troisième passage");
      await page.keyboard.press("Shift+F3");
      await until(async () => (await rank()) === 1, "Maj+F3 ne revient pas au passage précédent");
      // La recherche rouverte se place sur le passage qui suit le dernier choisi : Entrée y mène.
      await page.keyboard.press("Control+f");
      await until(() => page.locator(".search-result.is-active").isVisible(), "pas de passage choisi à la réouverture");
      await page.locator(".search-input").press("Enter");
      await until(async () => (await rank()) === 2, "la recherche rouverte ne part pas du passage suivant");
      // Le titre d'un chapitre : sa ligne dans la liste, avec le mot « Chapitre ».
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("le bois");
      await until(async () => (await page.locator(".search-result").first().innerText()).includes("Chapitre"), "le titre du chapitre « Le bois » n'est pas trouvé");
      await page.locator(".search-input").press("Enter");
      assert(await page.locator(".manuscript").isVisible(), "la recherche a quitté le Manuscrit");
    },
  },
  {
    name: "recherche sur le canevas (#85) : un mot du texte d'une scène met sa carte en avant, sans quitter le canevas",
    async run(h) {
      const { page } = h;
      await h.example();
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("DEVORA");
      await until(() => page.locator(".search-result").first().isVisible(), "aucun résultat pour « DEVORA »");
      await page.locator(".search-input").press("Enter");
      await until(() => page.locator(".react-flow__node.is-spotlit").first().isVisible(), "la carte de la scène n'est pas mise en avant");
      assert((await page.locator(".manuscript").count()) === 0, "la recherche a ouvert le Manuscrit");
    },
  },
  {
    name: "recherche dans le Plan et la Bible (#85) : la scène ou la fiche trouvée, dans la même vue",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(2);
      await until(() => page.locator(".sequencer .sq-scene").first().isVisible(), "le Plan ne montre pas de scène");
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("devora");
      await until(() => page.locator(".search-result").first().isVisible(), "aucune scène pour « devora »");
      await page.locator(".search-input").press("Enter");
      await until(() => page.locator(".sequencer .sq-scene.is-found").first().isVisible(), "la scène trouvée n'est pas marquée dans le Plan");
      await h.view(3);
      await until(() => page.locator(".bible, .bible-main").first().isVisible(), "la Bible ne s'affiche pas");
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("chevillette");
      await until(() => page.locator(".search-result").first().isVisible(), "aucune fiche pour « chevillette »");
      await page.locator(".search-input").press("Enter");
      await h.wait(400);
      assert(await page.locator(".bible, .bible-main").first().isVisible(), "la recherche a quitté la Bible");
      assert((await page.locator(".react-flow").count()) === 0, "la recherche est allée sur le canevas");
    },
  },
  {
    name: "suivre les fils (#81) : fils masqués, « Relié à » estompe ce qui n'est pas relié, « Tout revoir » le fait revenir",
    async run(h) {
      const { page } = h;
      await h.example();
      await until(async () => (await h.cards().count()) >= 21, "moins de 21 cartes dans le projet d'exemple");
      await page.getByRole("button", { name: "Masquer les fils", exact: true }).click();
      assert((await page.locator(".react-flow__node.is-faded").count()) === 0, "des cartes sont estompées sans fil suivi");
      const card = page.locator(".react-flow__node-card").filter({ has: page.locator("button.card-links-toggle") }).first();
      const id = await card.getAttribute("data-id");
      await card.locator("button.card-links-toggle").click();
      await until(async () => (await page.locator(".react-flow__node.is-faded").count()) > 0, "rien n'est estompé après « Relié à »");
      const faded = await page.locator(".react-flow__node.is-faded").evaluateAll((els) => els.map((e) => e.dataset.id));
      assert(!faded.includes(id), "la carte suivie est estompée");
      await until(async () => Number(await page.locator(".react-flow__node.is-faded").first().evaluate((el) => getComputedStyle(el).opacity)) < 0.6, "carte estompée trop visible");
      await page.locator(".follow-banner").getByRole("button", { name: "Tout revoir" }).click();
      await until(async () => (await page.locator(".react-flow__node.is-faded").count()) === 0, "« Tout revoir » ne fait pas revenir les cartes estompées");
    },
  },
  {
    name: "roman en gabarit libre : la fenêtre n'est pas vide après rechargement",
    async run(h) {
      const { page } = h;
      await h.create("Libre");
      await h.view(2);
      // Passage par un autre gabarit puis retour au libre, puis une scène ajoutée dans le Plan.
      const select = page.locator("select").first();
      await select.selectOption("troisActes");
      await select.selectOption("libre");
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Arrivée au phare");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      // Le gabarit libre est celui par défaut : le plan n'est écrit qu'au premier déplacement.
      await h.saved((f) => {
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        return (meta.plan?.template ?? "libre") === "libre" && Object.keys(f).some((k) => k.startsWith("cartes/"));
      }, "la scène du roman en gabarit libre n'a pas été enregistrée");
      await h.view(1);
      await h.reloadAndOpen();
      await h.view(1);
      await until(async () => (await h.cards().count()) === 1, "le canevas ne montre pas la scène");
      assert((await page.locator(".topbar").isVisible()) && (await page.locator(".react-flow__node-card").first().isVisible()), "fenêtre vide");
    },
  },
  {
    name: "réactivité : 45 000 mots et 200 fiches, une lettre tapée s'affiche vite, onglet « Vérifier » fermé puis ouvert",
    async run(h) {
      const { page } = h;
      await h.create("Long roman");
      // Un livre fabriqué (toujours le même) : 45 scènes d'un millier de mots, par chapitres de trois, et 200 fiches.
      let seed = 7;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const syllables = "ba lo mi ter ran cou vel dis per son ma tu gal fin or che ne pli sa ver ton".split(" ");
      const vocabulary = Array.from({ length: 4000 }, () => Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => syllables[Math.floor(rnd() * syllables.length)]).join(""));
      const paragraph = (n) => Array.from({ length: n }, () => vocabulary[Math.floor(rnd() * vocabulary.length)]).join(" ") + ".";
      const files = {};
      const ids = Array.from({ length: 45 }, (_, i) => `scn${String(i).padStart(7, "0")}`);
      ids.forEach((id, i) => {
        files[`cartes/${id}.md`] = `---\nid: ${id}\ntype: scene\ntitle: "Scène ${i + 1}"\n---\n`;
        files[`manuscrit/${id}.md`] = `${Array.from({ length: 17 }, () => paragraph(60)).join("\n\n")}\n`;
      });
      for (let i = 0; i < 200; i++) {
        const id = `crd${String(i).padStart(7, "0")}`;
        files[`cartes/${id}.md`] = `---\nid: ${id}\ntype: ${["personnage", "lieu", "objet"][i % 3]}\ntitle: "${vocabulary[i * 5]} ${vocabulary[i * 7 + 900]}"\n---\n`;
      }
      // Le projet vide est enregistré, puis rempli dans le stockage et rouvert.
      await h.saved((f) => !!f["cosmos.json"], "le projet n'a pas été enregistré");
      await page.locator(".topbar .tb-back").click();
      await page.locator(".home").waitFor();
      await page.evaluate(({ files, ids }) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const all = JSON.parse(localStorage.getItem(key));
        const meta = JSON.parse(all["cosmos.json"]);
        const chapters = [];
        for (let i = 0; i < ids.length; i += 3) chapters.push({ id: `chap${i}`, title: "", scenes: ids.slice(i, i + 3) });
        meta.plan = { template: "libre", beats: { libre: ids }, chapters };
        localStorage.setItem(key, JSON.stringify({ ...all, ...files, "cosmos.json": JSON.stringify(meta) }));
      }, { files, ids });
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".ms-editor").waitFor({ timeout: 30_000 });
      await h.wait(2500);
      // Le curseur au début du livre : toutes les coupures de page sont après lui, c'est le cas le plus lourd.
      const caret = () =>
        page.evaluate(() => {
          const el = document.querySelector(".ms-editor");
          const p = el.querySelectorAll(":scope > p")[2];
          p.scrollIntoView({ block: "center" });
          el.focus();
          const range = document.createRange();
          range.selectNodeContents(p);
          range.collapse(false);
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        });
      await page.evaluate(() => {
        window.__delays = [];
        addEventListener("keydown", () => {
          const at = performance.now();
          // Après l'image suivante : la mise en pages se fait juste avant qu'elle s'affiche.
          requestAnimationFrame(() => setTimeout(() => window.__delays.push(performance.now() - at), 0));
        }, true);
      });
      /** Délai médian, en ms, entre l'appui sur une touche et l'image qui montre la lettre. */
      const typing = async () => {
        await caret();
        await h.wait(1200);
        await page.keyboard.type("aa");
        await h.wait(1200);
        await page.evaluate(() => (window.__delays = []));
        for (let i = 0; i < 20; i++) {
          await page.keyboard.press("e");
          await page.waitForFunction((n) => window.__delays.length > n, i);
        }
        const delays = (await page.evaluate(() => window.__delays)).sort((a, b) => a - b);
        return Math.round(delays[10]);
      };
      const closed = await typing();
      await page.locator(".side-tabs button", { hasText: "Vérifier" }).click();
      await h.wait(2500);
      const open = await typing();
      if (process.env.E2E_TIMES) console.log(`      par lettre : ${closed} ms onglet fermé, ${open} ms onglet ouvert`);
      // Large marge : version de développement, machine partagée. Avant décembre 2026, plusieurs fois plus.
      const limit = LETTER_LIMIT_MS * Number(process.env.E2E_THROTTLE ?? 1);
      assert(closed < limit, `une lettre met ${closed} ms à s'afficher (limite : ${limit} ms)`);
      assert(open < limit, `onglet « Vérifier » ouvert, une lettre met ${open} ms à s'afficher (limite : ${limit} ms)`);
    },
  },
  {
    name: "manuscrit : « - tu viens ? » reste une réplique, ni liste ni carte Idée",
    async run(h) {
      const { page } = h;
      await h.create("Réplique");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le départ");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("- tu viens ?");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Elle hésita.");
      await h.wait(500);
      assert((await editor.locator("ul, ol, li").count()) === 0, "le tiret de dialogue a ouvert une liste");
      assert((await editor.innerText()).includes("tu viens"), "le texte tapé n'est pas dans le manuscrit");
      await h.saved((f) => Object.keys(f).some((k) => k.startsWith("manuscrit/") && f[k].includes("tu viens")), "le texte de la scène n'a pas été enregistré");
      await h.view(1);
      const cards = await h.cardList();
      assert(!cards.some((c) => c.type === "idee"), `une carte Idée a été créée : ${JSON.stringify(cards)}`);
      assert(cards.length === 1 && cards[0].type === "scene", `une seule carte Scène attendue : ${JSON.stringify(cards)}`);
    },
  },
  {
    name: "LanguageTool : réglé dans les Réglages, la scène relue, une faute corrigée d'un clic, une remarque ignorée, un clic rouvre la bulle",
    async run(h) {
      const { page } = h;
      // Le service est simulé (le réseau extérieur est coupé) : une faute sur « aller », une remarque de style sur « très ».
      const sent = [];
      await page.route("https://api.languagetool.org/v2/check", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const text = new URLSearchParams(route.request().postData() ?? "").get("text") ?? "";
        sent.push(text);
        const matches = [];
        const a = text.indexOf("aller");
        if (a >= 0) matches.push({ message: "Le participe passé convient ici.", offset: a, length: 5, replacements: [{ value: "allé" }], rule: { id: "PP", issueType: "grammar", category: { id: "GRAMMAR" } } });
        const b = text.indexOf("très");
        if (b >= 0) matches.push({ message: "Adverbe peu utile.", offset: b, length: 4, replacements: [], rule: { id: "TRES", issueType: "style", category: { id: "STYLE" } } });
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ matches }) });
      });
      await h.create("Relecture");
      await openSettings(page);
      await page.getByRole("tab", { name: "Écriture", exact: true }).click();
      await page.getByText("Saisie et correction", { exact: true }).click();
      await page.getByText("LanguageTool", { exact: true }).click();
      await page.getByLabel("Vérification LanguageTool", { exact: true }).selectOption("public");
      await until(() => page.getByText("Le texte de la scène est envoyé au service choisi", { exact: false }).isVisible(), "l'avertissement d'envoi du texte n'apparaît pas");
      await page.keyboard.press("Escape");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le port");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Elle est aller au port. Il fait très beau.");
      await h.wait(300);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Vérifier la scène avec LanguageTool" }).click();
      await until(async () => (await editor.locator(".lt-issue").count()) === 2, "les deux remarques ne sont pas soulignées");
      assert(sent.some((t) => t.includes("Elle est aller au port")), `le texte de la scène n'a pas été envoyé : ${JSON.stringify(sent)}`);
      // La bulle s'ouvre sur la première remarque, avec le focus (chemin au clavier).
      const bubble = page.locator(".lt-bubble");
      await until(() => bubble.isVisible(), "la bulle de la première remarque ne s'ouvre pas");
      await until(() => page.getByRole("button", { name: "Remplacer par allé" }).evaluate((el) => el === document.activeElement), "la correction proposée n'a pas le focus");
      await page.keyboard.press("Enter");
      await until(async () => (await editor.innerText()).includes("Elle est allé au port"), "la correction n'est pas entrée dans le texte");
      await until(async () => (await editor.locator(".lt-issue").count()) === 1, "la remarque corrigée est encore soulignée");
      // La remarque suivante prend la place : sans correction proposée, on l'ignore.
      await until(() => bubble.getByText("Adverbe peu utile.").isVisible(), "la remarque suivante ne s'affiche pas");
      await bubble.getByRole("button", { name: "Ignorer", exact: true }).click();
      await until(async () => (await editor.locator(".lt-issue").count()) === 0, "la remarque ignorée est encore soulignée");
      await until(async () => !(await bubble.count()), "la bulle reste ouverte sans remarque");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("Elle est allé au port") && !v.includes("lt-issue")), "la correction n'est pas enregistrée (ou un soulignement est entré dans le fichier)");
      // Un clic sur un passage souligné rouvre sa bulle.
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Vérifier la scène avec LanguageTool" }).click();
      await until(async () => (await editor.locator(".lt-issue").count()) === 1, "la seconde vérification ne souligne pas « très »");
      await until(() => bubble.evaluate((el) => el.contains(document.activeElement)), "la bulle n'a pas le focus après la vérification");
      await page.keyboard.press("Escape");
      await until(async () => !(await bubble.count()), "Échap ne ferme pas la bulle");
      await editor.locator(".lt-issue").click();
      await until(() => bubble.getByText("Adverbe peu utile.").isVisible(), "un clic sur le passage souligné n'ouvre pas sa bulle");
    },
  },
  {
    name: "LanguageTool Premium : vérification pendant la frappe (paragraphe modifié seulement) et tout le livre ; l'API gratuite ne propose ni l'une ni l'autre",
    async run(h) {
      const { page } = h;
      const sent = [];
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages"))
          localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", languageTool: { server: "premium", username: "eddy@example.com", key: "cle", live: true } }));
      });
      await page.route("https://api.languagetoolplus.com/v2/check", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const body = new URLSearchParams(route.request().postData() ?? "");
        const text = body.get("text") ?? "";
        sent.push({ text, key: body.get("apiKey") });
        const matches = [];
        for (const word of ["aller", "pluit"]) {
          let i = text.indexOf(word);
          while (i >= 0) {
            matches.push({ message: "Faute.", offset: i, length: word.length, replacements: [{ value: word === "aller" ? "allé" : "pluie" }], rule: { id: word, issueType: "misspelling" } });
            i = text.indexOf(word, i + 1);
          }
        }
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ matches }) });
      });
      await h.create("En direct");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("La pluie");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Premier paragraphe sans souci.");
      await until(() => sent.length >= 1, "le premier paragraphe n'est pas relu après la pause", 12_000);
      await page.keyboard.press("Enter");
      await page.keyboard.type("Elle est aller sous la pluit.");
      // Rien n'est envoyé pendant la frappe ; après la pause, les remarques arrivent seules, sans ouvrir la bulle.
      await until(async () => (await editor.locator(".lt-issue").count()) === 2, "la vérification pendant la frappe ne souligne rien", 12_000);
      assert(!(await page.locator(".lt-bubble").count()), "la bulle s'est ouverte toute seule pendant la frappe");
      assert(sent.every((x) => x.key === "cle"), "la clé du compte Premium n'est pas envoyée");
      const last = sent.at(-1).text;
      assert(last.includes("Elle est aller sous la pluit.") && !last.includes("Premier paragraphe"), `seul le paragraphe modifié devait partir : ${JSON.stringify(last)}`);
      // Corrigé à la main : le soulignement part tout de suite.
      await editor.locator(".lt-issue").first().click();
      await until(() => page.locator(".lt-bubble").isVisible(), "un clic n'ouvre pas la bulle");
      await page.getByRole("button", { name: "Remplacer par allé" }).click();
      await until(async () => (await editor.innerText()).includes("Elle est allé sous"), "la correction n'est pas entrée");
      await until(async () => (await editor.locator(".lt-issue").count()) === 1, "la remarque corrigée reste soulignée");
      // Tout le livre : une seconde scène, vérifiée avec la première.
      await page.keyboard.press("Escape");
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Effacer les soulignements de LanguageTool" }).click();
      await until(async () => (await editor.locator(".lt-issue").count()) === 0, "« Effacer les soulignements » n'efface rien");
      const before = sent.length;
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Vérifier tout le livre avec LanguageTool" }).click();
      await until(async () => (await editor.locator(".lt-issue").count()) === 1, "« Vérifier tout le livre » ne souligne pas « pluit »");
      assert(sent.slice(before).some((x) => x.text.includes("Premier paragraphe") && x.text.includes("pluit")), "tout le livre n'a pas été envoyé");
      // API gratuite : ni pendant la frappe, ni tout le livre.
      await page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem("cosmos:reglages") ?? "{}");
        localStorage.setItem("cosmos:reglages", JSON.stringify({ ...raw, languageTool: { server: "public", live: true } }));
      });
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await until(() => page.getByRole("menuitem", { name: "Vérifier la scène avec LanguageTool" }).isVisible(), "la vérification de la scène a disparu");
      assert(!(await page.getByRole("menuitem", { name: "Vérifier tout le livre avec LanguageTool" }).count()), "« tout le livre » est proposé avec l'API gratuite");
      await page.keyboard.press("Escape");
      const count = sent.length;
      await page.locator(".ProseMirror[contenteditable=true]").first().click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Encore aller.");
      await h.wait(3500);
      assert(sent.length === count, "l'API gratuite a reçu une vérification pendant la frappe");
    },
  },
  {
    name: "LanguageTool dans le scénario : seuls l'action et le dialogue sont relus",
    async run(h) {
      const { page } = h;
      const sent = [];
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", languageTool: { server: "public" } }));
      });
      await page.route("https://api.languagetool.org/v2/check", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        sent.push(new URLSearchParams(route.request().postData() ?? "").get("text") ?? "");
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ matches: [] }) });
      });
      await h.create("Le Quai", "scenario");
      await h.view(4);
      const editor = page.locator(".sp-editor");
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("INT. QUAI - NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La pluie tombe sur le quai.");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.keyboard.type("MARC");
      await page.keyboard.press("Enter");
      await page.keyboard.type("On rentre ?");
      await h.wait(400);
      await page.locator(".sp-option").getByRole("button", { name: "Plus d’actions" }).or(page.getByRole("button", { name: "Plus d’actions" }).last()).first().click();
      await page.getByRole("menuitem", { name: "Vérifier la scène avec LanguageTool" }).click();
      await until(() => page.getByText("LanguageTool n’a rien relevé dans cette scène.").isVisible(), "la fin de la vérification n'est pas annoncée");
      const text = sent.at(-1) ?? "";
      assert(text.includes("La pluie tombe sur le quai."), `l'action n'a pas été envoyée : ${JSON.stringify(text)}`);
      assert(!text.includes("INT. QUAI") && !text.includes("MARC"), `l'en-tête ou le nom du personnage ont été envoyés : ${JSON.stringify(text)}`);
    },
  },
  {
    name: "synonymes : Ctrl+Alt+Y sur un mot du manuscrit, le dictionnaire se télécharge, un clic remplace le mot",
    async run(h) {
      const { page } = h;
      // Le site de MondoWrite est simulé (le réseau extérieur est coupé) : liste, puis dictionnaire vérifié par SHA-256.
      const body = JSON.stringify({ marcher: [["avancer", "cheminer"]] });
      const manifest = JSON.stringify({ thesaurus: [{ lang: "fr", file: "fr.json", size: Buffer.byteLength(body), sha256: createHash("sha256").update(body).digest("hex") }] });
      const cors = { "access-control-allow-origin": "*" };
      await page.route("https://mondowrite.app/thesaurus/thesaurus.json", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: manifest }));
      await page.route("https://mondowrite.app/thesaurus/fr.json", (r) => r.fulfill({ status: 200, contentType: "application/json", headers: cors, body }));
      await h.create("Synonymes");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Marche");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Elle marchait vite");
      // Le curseur se place dans « marchait » (8 lettres depuis « Elle ») ; on le vérifie avant de demander les
      // synonymes, la machine chargée pouvant ralentir les touches.
      await until(async () => {
        await page.keyboard.press("Home");
        for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowRight");
        return (await page.evaluate(() => getSelection()?.anchorOffset)) === 8;
      }, "le curseur n'est pas dans « marchait »");
      await h.wait(200); // ProseMirror lit la sélection du navigateur après coup
      await page.keyboard.press("ControlOrMeta+Alt+y");
      await until(() => page.locator(".synonyms-panel .synonyms-list button").count(), "la fenêtre des synonymes n'a rien proposé");
      const first = await page.locator(".synonyms-panel .synonyms-list button").first().innerText();
      await page.locator(".synonyms-panel .synonyms-list button").first().click();
      await until(async () => !(await page.locator(".synonyms-panel").count()), "la fenêtre est restée ouverte");
      await until(async () => (await editor.innerText()).includes(`Elle ${first} vite`), `le mot n'a pas été remplacé par « ${first} » : ${await editor.innerText()}`);
    },
  },
  {
    name: "noms : « Proposer un nom… » du menu d'une carte Personnage renomme la carte",
    async run(h) {
      const { page } = h;
      await h.create("Noms");
      const id = await h.newCard("Qui");
      await h.node(id).locator(".card-type").click();
      await page.getByRole("option", { name: "Personnage", exact: true }).click();
      await until(() => h.node(id).locator(".card.type-personnage").count(), "la carte n'est pas devenue Personnage");
      await h.node(id).locator(".card-actions button").first().click();
      await page.getByRole("menuitem", { name: "Proposer un nom…" }).click();
      await until(() => page.locator(".names-panel .names-pick").count(), "aucun nom proposé");
      const name = await page.locator(".names-panel .names-pick").first().innerText();
      await page.locator(".names-panel .names-pick").first().click();
      await until(async () => (await h.cardList()).some((c) => c.title === name), `la carte n'a pas pris le nom « ${name} »`);
    },
  },
  {
    name: "étiquettes (#170) : relier un thème créé à la volée depuis l'onglet Scène",
    async run(h) {
      const { page } = h;
      await h.create("Étiquettes");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le réveil");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      await page.getByRole("button", { name: "Ajouter : Thèmes et idées" }).click();
      await page.keyboard.type("Flashback");
      await until(() => page.getByRole("option", { name: /Flashback/ }).isVisible(), "pas d'option pour créer l'étiquette");
      await page.keyboard.press("Enter");
      await until(() => page.locator(".scene-links .link-pill", { hasText: "Flashback" }).isVisible(), "l'étiquette n'est pas reliée à la scène");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("cartes/") && v.includes("type: theme") && v.includes('title: "Flashback"')), "le thème n'a pas été créé");
    },
  },
  {
    name: "fin de scène (#171) : « Pour X, la scène finit » dans l'onglet Scène, au point de vue de la scène",
    async run(h) {
      const { page } = h;
      await h.create("Fin de scène");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le réveil");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const hero = page.getByLabel("Pour le héros, la scène finit");
      await hero.waitFor();
      await hero.selectOption("pire");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("cartes/") && v.includes("type: scene") && v.includes('"issue":"pire"')), "la fin de scène n'est pas enregistrée");
      const pill = page.getByRole("button", { name: /^Point de vue de la scène « Le réveil »/ });
      await pill.click();
      await page.keyboard.type("Sarah");
      await until(() => page.getByRole("option", { name: "Créer « Sarah »" }).isVisible(), "pas d'option pour créer le personnage");
      await page.keyboard.press("Enter");
      const sarah = page.getByLabel("Pour Sarah, la scène finit");
      await until(() => sarah.isVisible(), "la question n'est pas posée au personnage du point de vue");
      assert((await sarah.inputValue()) === "pire", "la réponse a changé avec le point de vue");
      // « Beaucoup mieux » est dans la liste ; « Pour un autre personnage… » : Marc, relié à la scène, a sa propre réponse.
      assert((await sarah.locator("option", { hasText: "Beaucoup mieux" }).count()) === 1, "pas de « Beaucoup mieux »");
      await page.getByRole("button", { name: "Ajouter : Personnages" }).click();
      await page.getByRole("combobox", { name: "Ajouter : Personnages" }).fill("Marc");
      await page.keyboard.press("Enter");
      await until(() => page.locator(".scene-links .link-pill", { hasText: "Marc" }).count(), "Marc n'est pas relié à la scène");
      const other = page.getByLabel("Pour un autre personnage…");
      await other.selectOption({ label: "Marc" });
      const marc = page.getByLabel("Pour Marc, la scène finit");
      await until(() => marc.isVisible(), "pas de ligne pour Marc");
      await until(() => page.evaluate(() => document.activeElement?.id?.length > 0 && document.activeElement?.tagName === "SELECT"), "la liste de Marc n'a pas le focus");
      await marc.selectOption("beaucoupMieux");
      await h.saved((f) => Object.values(f).some((v) => v.includes("type: scene") && /"issues":"[A-Za-z0-9_-]+=beaucoupMieux"/.test(v)), "la réponse pour Marc n'est pas enregistrée");
      assert((await other.locator("option", { hasText: "Sarah" }).count()) === 0, "le narrateur est proposé comme autre personnage");
      // Carte Scène agrandie : la même question en tête, une seule fois (pas répétée dans la fiche).
      await h.view(1);
      await page.locator(".react-flow__node-card .card.type-scene .card-handle").first().dblclick();
      const inCard = page.locator("dialog[open]").getByLabel("Pour Sarah, la scène finit");
      await until(() => inCard.isVisible(), "la fin de scène n'est pas dans la carte agrandie");
      assert((await inCard.count()) === 1, "la question est posée deux fois dans la carte agrandie");
      // Statistiques › Courbes : la courbe de Sarah, en score cumulé (une seule scène notée : trop peu pour la lire).
      // Fermée par sa croix : sous charge, Échap partait avant que la fenêtre ait le focus.
      await page.locator("dialog[open] .dialog-close button").click();
      await until(async () => (await page.locator("dialog[open]").count()) === 0, "la carte agrandie ne se ferme pas");
      await h.view(4);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions", exact: true }).click();
      await page.getByRole("menuitem", { name: /Statistiques/ }).click();
      await page.getByRole("button", { name: "Courbes", exact: true }).click();
      // La courbe du récit d'abord (la scène n'a pas de narrateur principal, aucun n'étant coché), puis celle de Sarah.
      await until(() => page.locator(".arc-card.is-story", { hasText: "Courbe du récit" }).isVisible(), "pas de courbe du récit dans Statistiques › Courbes");
      const arc = page.locator(".arc-card:not(.is-story)");
      await until(() => arc.first().isVisible(), "pas de courbe dans Statistiques › Courbes");
      assert((await arc.first().textContent())?.includes("Sarah"), "la courbe n'est pas celle du personnage du point de vue");
      assert((await arc.first().textContent())?.includes("Une seule scène notée"), "l'analyse ne dit pas qu'il y a trop peu de scènes");
      assert((await arc.first().locator(".arc-chart circle.is-down").count()) === 1, "la scène « moins bien » n'est pas sur la courbe");
      assert((await page.locator(".arc-card", { hasText: "Marc" }).count()) === 1, "Marc n'a pas sa courbe");
      assert((await page.locator(".arc-card", { hasText: "Marc" }).locator("circle.is-up").getAttribute("r")) === "5.5", "« beaucoup mieux » n'a pas son gros point");
    },
  },
  {
    name: "frise (#173) : présentation du Plan, déplacer au clavier et au volet, annuler ; ruban agrandi du Manuscrit",
    async run(h) {
      const { page } = h;
      await h.create("Frise");
      await h.view(2);
      for (const title of ["Alpha", "Bravo", "Charlie"]) {
        await page.getByPlaceholder("Nouvelle scène…").fill(title);
        await page.getByPlaceholder("Nouvelle scène…").press("Enter");
        await h.wait(150);
      }
      // Plus de vue Frise dans la barre du haut : c'est une présentation du Plan.
      assert((await page.locator(".topbar").getByRole("button", { name: "Frise", exact: true }).count()) === 0, "la frise est encore une vue");
      await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).click();
      const cards = page.locator(".frise-card");
      await until(async () => (await cards.count()) === 3, "la frise ne montre pas les trois scènes");
      const order = async () => (await cards.locator(".frise-card-title").allTextContents()).join(",");
      assert((await order()) === "Alpha,Bravo,Charlie", "la frise ne suit pas l'ordre du plan");
      assert((await page.locator(".frise-ruler .frise-tick.is-major").count()) > 0, "la règle n'a pas de repère");
      assert((await page.locator(".frise-lane.is-curve").count()) === 0, "la courbe du récit est encore dans la frise du Plan");
      // Zoom : même des scènes vides (à leur largeur minimale) s'élargissent ; la tête des pistes reste devant les cartes.
      const firstWidth = () => cards.first().evaluate((el) => el.getBoundingClientRect().width);
      const w0 = await firstWidth();
      await page.getByRole("button", { name: "Élargir la frise" }).click();
      await until(async () => (await firstWidth()) > w0, "« Élargir la frise » ne change rien");
      await page.getByRole("button", { name: "Resserrer la frise" }).click();
      await until(async () => Math.abs((await firstWidth()) - w0) < 1, "« Resserrer la frise » ne revient pas");
      const covered = await page.locator(".frise-lane.is-scenes .frise-lane-head").evaluate((head) => {
        const r = head.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!top && !head.contains(top);
      });
      assert(!covered, "une carte passe par-dessus la tête de la piste des scènes");
      // Clavier : Alt + ← déplace la carte choisie, le focus la suit.
      await cards.nth(2).focus();
      await page.keyboard.press("Alt+ArrowLeft");
      await until(async () => (await order()) === "Alpha,Charlie,Bravo", "Alt + ← n'a pas déplacé la scène");
      await until(() => page.evaluate(() => document.activeElement?.textContent?.includes("Charlie")), "le focus n'a pas suivi la scène");
      // Volet : « Plus tard » au doigt comme à la souris.
      await page.getByRole("button", { name: /^Scène 2 : Charlie/ }).click();
      await until(() => page.getByRole("complementary", { name: "La scène choisie" }).isVisible(), "le volet de la scène ne s'ouvre pas");
      await page.getByRole("button", { name: "Plus tard →" }).click();
      await until(async () => (await order()) === "Alpha,Bravo,Charlie", "« Plus tard » n'a pas déplacé la scène");
      // Annuler défait le dernier déplacement.
      await page.locator(".sq-head h1").click();
      await page.keyboard.press("Control+z");
      await until(async () => (await order()) === "Alpha,Charlie,Bravo", "Annuler n'a pas remis la scène");
      // La liste suit.
      await page.locator(".sq-modes").getByRole("button", { name: "Liste", exact: true }).click();
      const rows = await page.locator(".sequencer .sq-scene .bible-title").evaluateAll((els) => els.map((el) => el.value).join(","));
      assert(rows === "Alpha,Charlie,Bravo", `le Plan ne suit pas la frise (${rows})`);

      // Manuscrit : « Agrandir le ruban » (menu ⋯) pose la frise au-dessus du texte.
      await h.view(4);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions", exact: true }).click();
      await page.getByRole("menuitem", { name: "Agrandir le ruban" }).click();
      const board = page.locator(".frise-board.is-ribbon");
      await until(() => board.isVisible(), "le ruban agrandi n'apparaît pas");
      // Les volets se ferment pour lui laisser la place ; toucher une carte mène à la scène dans le texte. Rouverts à
      // la main, les volets d'origine passent par-dessus le texte sans le décaler.
      await until(() => page.locator(".manuscript.hide-scenes.hide-side").isVisible(), "les volets ne se ferment pas avec le ruban agrandi");
      await board.getByRole("button", { name: /^Scène 3 : Bravo/ }).click();
      await until(async () => (await page.locator(".ms-title").inputValue()) === "Bravo", "la carte du ruban ne mène pas à la scène");
      const mainBox = () => page.locator(".ms-main").evaluate((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.width)}`; });
      const placeBefore = await mainBox();
      await page.locator(".edge-handle.is-right").click();
      await until(() => page.locator(".manuscript:not(.hide-side) > .sp-side").isVisible(), "le volet de droite ne s'ouvre pas");
      assert((await mainBox()) === placeBefore, "le volet de droite décale le texte");
      await page.locator(".edge-handle.is-right").click();
      await page.locator(".edge-handle.is-left").click();
      await until(() => page.locator(".manuscript:not(.hide-scenes) .ms-scenes .ms-total").isVisible(), "le volet de gauche d'origine ne s'ouvre pas");
      assert((await mainBox()) === placeBefore, "le volet de gauche décale le texte");
      await page.locator(".edge-handle.is-left").click();
      // La tête de lecture suit le texte : en bas du livre, elle est sur la dernière scène.
      await page.locator(".ms-main").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await until(() => board.locator(".frise-card.is-selected").filter({ hasText: "Bravo" }).count().then((n) => n === 1), "le ruban ne suit pas le défilement du texte");
      // Le séparateur se règle au clavier.
      const splitter = page.getByRole("separator", { name: /Hauteur du ruban/ });
      const before = Number(await splitter.getAttribute("aria-valuenow"));
      await splitter.focus();
      await page.keyboard.press("ArrowDown");
      await until(async () => Number(await splitter.getAttribute("aria-valuenow")) > before, "le séparateur ne répond pas aux flèches");
      // « − » jusqu'au bout : la ligne ne fait que se resserrer, passe par « Toute la largeur » et finit plus étroite
      // que l'écran, sans que les cartes perdent leur hauteur.
      const lineWidth = () => board.locator(".frise-lane.is-scenes .frise-lane-track").evaluate((el) => el.getBoundingClientRect().width);
      const cardHeight = () => board.locator(".frise-card").first().evaluate((el) => el.getBoundingClientRect().height);
      const tall = await cardHeight();
      const zoomOut = board.getByRole("button", { name: /Resserrer la frise|Toute la largeur/ });
      let last = await lineWidth();
      while (await zoomOut.isEnabled()) {
        await zoomOut.click();
        await h.wait(100);
        const now = await lineWidth();
        assert(now <= last + 1, `« − » a élargi la ligne (${last} → ${now})`);
        last = now;
      }
      await until(() => board.locator(".frise-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "le zoom le plus petit ne tient pas dans la largeur");
      assert(Math.abs((await cardHeight()) - tall) < 1, "le zoom a changé la hauteur des cartes");
      await board.getByRole("button", { name: "Réduire le ruban" }).click();
      await until(async () => (await board.count()) === 0, "le ruban agrandi ne se referme pas");
      await until(() => page.locator(".manuscript:not(.hide-scenes)").isVisible(), "les volets d'avant ne reviennent pas");
    },
  },
  {
    name: "promesses ouvertes et « entraîne » (#176, parties 2 et 3) : onglet Scène, À faire, frise, préparation payée",
    async run(h) {
      const { page } = h;
      await h.create("Promesses et causes");
      await h.view(2);
      for (const title of ["Alpha", "Bravo", "Charlie", "Delta"]) {
        await page.getByPlaceholder("Nouvelle scène…").fill(title);
        await page.getByPlaceholder("Nouvelle scène…").press("Enter");
        await h.wait(150);
      }
      await h.view(4);
      await until(async () => (await page.locator(".ms-title").inputValue()) === "Alpha", "le Manuscrit ne s'ouvre pas sur la première scène");
      const box = page.locator(".sp-side .scene-setups");
      // Alpha promet « le fusil » : la promesse est dans l'onglet Scène, dans la fiche et dans « À faire ».
      await box.getByRole("button", { name: "Relier cette scène à une autre" }).click();
      await page.getByRole("menuitem", { name: "Cette scène promet…" }).click();
      await page.getByRole("textbox", { name: "Ce que la scène promet" }).fill("le fusil");
      await page.keyboard.press("Enter");
      await until(() => box.locator(".scene-promise-text", { hasText: "le fusil" }).count(), "la promesse n'est pas montrée");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("cartes/") && /promesses/.test(v) && /le fusil/.test(v)), "la promesse n'est pas dans la fiche de la scène");
      assert(/\(\d+\)/.test((await page.locator(".todo-button").getAttribute("aria-label")) ?? "") && /\(1\)/.test((await page.locator(".todo-button").getAttribute("aria-label")) ?? ""), "« À faire » ne compte pas la promesse");
      // Alpha entraîne Bravo.
      await box.getByRole("button", { name: "Relier cette scène à une autre" }).click();
      await page.getByRole("menuitem", { name: "Cette scène entraîne…" }).click();
      await page.getByRole("searchbox", { name: "Chercher par numéro, titre ou synopsis" }).fill("Bravo");
      await page.locator(".scene-setups-choices button", { hasText: "Bravo" }).click();
      await page.getByRole("button", { name: "Relier", exact: true }).click();
      await h.saved((f) => /"causes"/.test(f["cosmos.json"] ?? ""), "« entraîne » n'est pas enregistré dans causes");
      await until(() => box.locator(".chip.is-cause", { hasText: "Bravo" }).count(), "la cause n'est pas listée");
      // La frise du Plan : une ligne de promesse (sans arrivée), une ligne de cause.
      await h.view(2);
      await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).click();
      await until(async () => (await page.locator(".frise-lane.is-promise").count()) === 1, "la frise n'a pas la promesse");
      await until(async () => (await page.locator(".frise-lane.is-cause").count()) === 1, "la frise n'a pas la cause");
      assert(await page.locator(".frise-lane.is-promise").getByText("À payer").isVisible(), "la promesse ne dit pas « À payer »");
      // Bravo passe avant Alpha : la cause est à l'envers, avec son libellé.
      await page.getByRole("button", { name: /^Scène 2 : Bravo/ }).focus();
      await page.keyboard.press("Alt+ArrowLeft");
      await until(async () => (await page.locator(".frise-lane.is-cause.is-backwards").count()) === 1, "la cause à l'envers n'est pas signalée");
      assert(await page.locator(".frise-lane.is-cause").getByText("Arrive avant sa cause").isVisible(), "la cause à l'envers n'a pas son libellé");
      // Toucher la cause : ses deux scènes restent nettes, Charlie s'estompe ; Échap rend tout.
      await page.locator(".frise-lane.is-cause .frise-setup-name").click();
      await until(async () => (await page.locator(".frise-card.is-faded").allTextContents()).join().includes("Charlie"), "la cause n'est pas mise en évidence");
      await page.keyboard.press("Escape");
      await until(async () => (await page.locator(".frise-card.is-faded").count()) === 0, "Échap ne retire pas la mise en évidence de la cause");
      // La promesse est payée par Charlie : elle devient une préparation nommée « le fusil ».
      await page.getByRole("button", { name: /^Scène 2 : Alpha/ }).click();
      await page.getByRole("button", { name: /^Ouvrir dans/ }).click();
      await until(async () => (await page.locator(".ms-title").inputValue()) === "Alpha", "« Ouvrir dans » ne mène pas à Alpha");
      await until(() => box.locator(".scene-promise").count(), "la promesse n'est plus dans l'onglet Scène");
      await box.getByRole("button", { name: "Choisir la scène qui paie « le fusil »" }).click();
      await page.getByRole("searchbox", { name: "Chercher par numéro, titre ou synopsis" }).fill("Charlie");
      await page.locator(".scene-setups-choices button", { hasText: "Charlie" }).click();
      await page.getByRole("button", { name: "Relier", exact: true }).click();
      await until(async () => (await box.locator(".scene-promise").count()) === 0, "la promesse payée reste ouverte");
      await until(() => box.locator(".scene-setups-linklabel", { hasText: "le fusil" }).count(), "la promesse payée n'est pas devenue une préparation nommée");
      await h.saved((f) => /"setups"/.test(f["cosmos.json"] ?? "") && !Object.values(f).some((v) => /promesses/.test(v)), "la préparation n'est pas enregistrée, ou la promesse reste dans la fiche");
      // Le volet de Charlie dit qui la prépare (« Préparée par », pas « Payée par »).
      assert((await box.locator(".scene-setups-label").allTextContents()).includes("Prépare"), "Alpha ne dit pas ce qu'elle prépare");
      // Canevas : « Préparations et causes seulement » garde Bravo (une cause seulement), cache Delta (rien).
      await h.view(1);
      // Pastilles des causes sur les cartes : « Entraîne … » sur Alpha, « Conséquence de … » sur Bravo.
      await until(async () => (await page.locator(".card-setups.is-cause", { hasText: "Entraîne" }).count()) === 1, "la carte qui entraîne n'a pas sa pastille");
      await until(async () => (await page.locator(".card-setups.is-cause", { hasText: "Conséquence de" }).count()) === 1, "la carte entraînée n'a pas sa pastille");
      await page.locator(".card-setups.is-cause", { hasText: "Entraîne" }).click();
      await until(() => page.getByText("Liens de « Alpha »").isVisible(), "la pastille des causes ne met pas la scène en avant");
      await page.getByRole("button", { name: "Tout revoir" }).click();
      const shown = async (title) => (await page.locator(".react-flow__node:not([style*='visibility: hidden']) .card-title").evaluateAll((els) => els.map((el) => el.value))).includes(title);
      await until(() => shown("Delta"), "Delta n'est pas sur le canevas");
      await page.getByRole("button", { name: "Filtrer les cartes" }).click();
      await page.getByLabel("Préparations et causes seulement").check();
      await page.keyboard.press("Escape");
      await until(async () => !(await shown("Delta")), "le filtre garde une scène sans lien");
      assert(await shown("Bravo"), "le filtre cache une scène reliée par une cause");
    },
  },
  {
    name: "frise : les préparations (#176), une ligne par paire, à l'envers après un déplacement, mise en évidence",
    async run(h) {
      const { page } = h;
      await h.create("Frise et préparations");
      await h.view(2);
      for (const title of ["Alpha", "Bravo", "Charlie"]) {
        await page.getByPlaceholder("Nouvelle scène…").fill(title);
        await page.getByPlaceholder("Nouvelle scène…").press("Enter");
        await h.wait(150);
      }
      // Alpha prépare Charlie, depuis l'onglet Scène du Manuscrit.
      await h.view(4);
      await until(async () => (await page.locator(".ms-title").inputValue()) === "Alpha", "le Manuscrit ne s'ouvre pas sur la première scène");
      await page.locator(".sp-side .scene-setups").getByRole("button", { name: "Relier cette scène à une autre" }).click();
      await page.getByRole("menuitem", { name: "Cette scène prépare…" }).click();
      await page.getByRole("searchbox", { name: "Chercher par numéro, titre ou synopsis" }).fill("Charlie");
      await page.locator(".scene-setups-choices button", { hasText: "Charlie" }).click();
      await page.getByRole("textbox", { name: "Nom du lien (facultatif)" }).fill("le fusil");
      await page.getByRole("button", { name: "Relier", exact: true }).click();
      await h.saved((f) => /"setups"/.test(f["cosmos.json"] ?? ""), "la préparation n'est pas enregistrée");
      // La frise du Plan : un groupe « Préparations », une ligne A, dans le bon sens.
      await h.view(2);
      await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).click();
      const lane = page.locator(".frise-lane.is-setup");
      await until(async () => (await lane.count()) === 1, "la frise n'a pas de ligne de préparation");
      assert((await lane.locator(".frise-setup-letter").innerText()) === "A", "la ligne n'a pas la lettre du canevas");
      assert((await lane.locator(".frise-setup-label").innerText()) === "le fusil", "la ligne ne porte pas le nom du lien");
      assert((await page.locator(".frise-lane.is-setup.is-backwards").count()) === 0, "une préparation dans l'ordre est signalée");
      // La ligne va du milieu d'Alpha à celui de Charlie.
      const geo = await page.evaluate(() => {
        const mid = (el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2; };
        const card = (t) => [...document.querySelectorAll(".frise-card")].find((c) => c.textContent.includes(t));
        const line = document.querySelector(".frise-setup-line").getBoundingClientRect();
        return { a: mid(card("Alpha")), c: mid(card("Charlie")), l: line.left, r: line.right };
      });
      assert(Math.abs(geo.l - geo.a) < 2 && Math.abs(geo.r - geo.c) < 2, `la ligne ne relie pas les deux scènes : ${JSON.stringify(geo)}`);
      // Au clavier, Charlie passe avant Alpha : la ligne passe à l'alerte, avec son libellé, et c'est dit.
      await page.getByRole("button", { name: /^Scène 3 : Charlie/ }).focus();
      await page.keyboard.press("Alt+ArrowLeft");
      await h.wait(100);
      await page.keyboard.press("Alt+ArrowLeft");
      await until(async () => (await page.locator(".frise-lane.is-setup.is-backwards").count()) === 1, "la préparation à l'envers n'est pas signalée");
      assert(await lane.getByText("Paie avant de préparer").isVisible(), "la préparation à l'envers n'a pas son libellé");
      await until(async () => /passe maintenant après/.test(await page.locator(".frise-board > .sr-only").innerText()), "le déplacement qui casse la préparation n'est pas annoncé");
      // Toucher la ligne : la paire est mise en évidence, Bravo s'estompe ; Échap la retire.
      await lane.locator(".frise-setup-name").click();
      await until(() => page.locator(".frise-focus").isVisible(), "la mise en évidence n'a pas de bandeau");
      assert((await page.locator(".frise-card.is-faded").allTextContents()).join().includes("Bravo"), "le reste n'est pas estompé");
      assert((await page.locator(".frise-card.is-faded").count()) === 1, "une scène de la paire est estompée");
      await page.keyboard.press("Escape");
      await until(async () => (await page.locator(".frise-focus").count()) === 0, "Échap ne retire pas la mise en évidence");
      // Le groupe se replie, et c'est gardé sur l'appareil.
      await page.getByRole("button", { name: /^Préparations/ }).click();
      await until(async () => (await lane.count()) === 0, "le groupe des préparations ne se replie pas");
      assert(/r:setups/.test(await page.evaluate(() => localStorage.getItem("mondowrite.board") ?? "")), "le repli n'est pas gardé");
    },
  },
  {
    name: "point de vue (1.13.0) : narrateur créé depuis le Manuscrit, annulé, rétabli, vu dans la Bible et sur le canevas",
    async run(h) {
      const { page } = h;
      await h.create("Point de vue");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le réveil");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const pill = page.getByRole("button", { name: /^Point de vue de la scène « Le réveil »/ });
      await pill.waitFor();
      assert((await pill.getAttribute("aria-label")).endsWith("Aucun"), "la scène a déjà un point de vue");
      await pill.click();
      const field = page.getByRole("combobox", { name: "Chercher ou créer un personnage" });
      await until(() => field.evaluate((el) => el === document.activeElement), "le champ du menu n'a pas le focus");
      await page.keyboard.type("Ethan");
      await until(() => page.getByRole("option", { name: "Créer « Ethan »" }).isVisible(), "pas d'option pour créer le personnage");
      await page.keyboard.press("Enter");
      await until(async () => (await pill.getAttribute("aria-label")).endsWith("Ethan"), "le point de vue n'est pas Ethan");
      await until(() => pill.evaluate((el) => el === document.activeElement), "le focus n'est pas revenu à la pastille");
      await h.saved((f) => {
        const cards = Object.entries(f).filter(([k]) => k.startsWith("cartes/")).map(([, v]) => v);
        const ethan = cards.find((c) => c.includes("type: personnage") && c.includes('title: "Ethan"'));
        const id = ethan?.match(/^id: (\S+)/m)?.[1];
        return id && cards.some((c) => c.includes("type: scene") && c.includes(`"pov":"${id}"`));
      }, "le point de vue n'a pas été enregistré dans la fiche de la scène");
      // Une étape d'historique pour le personnage créé et choisi.
      await page.keyboard.press("Control+z");
      await until(async () => (await pill.getAttribute("aria-label")).endsWith("Aucun"), "Annuler n'a pas retiré le point de vue");
      await page.keyboard.press("Control+Shift+z");
      await until(async () => (await pill.getAttribute("aria-label")).endsWith("Ethan"), "Rétablir n'a pas remis le point de vue");
      // Bible : « Narrateur de 1 scène », qui ouvre la scène dans le Manuscrit.
      await h.view(3);
      await page.locator(".bible-toc .toc-part-button", { hasText: "Personnages" }).first().click();
      const narrator = page.getByRole("button", { name: /Narrateur de 1 scène/ });
      await narrator.first().waitFor();
      await narrator.first().click();
      await page.getByRole("button", { name: "Ouvrir la scène « Le réveil »" }).click();
      await until(() => page.getByRole("button", { name: /^Point de vue de la scène « Le réveil »/ }).isVisible(), "la scène ne s'ouvre pas dans le Manuscrit");
      // Canevas : la carte Scène montre son narrateur, aussi après rechargement.
      await h.view(1);
      await until(() => page.locator(".card.type-scene .pov-picker.is-set").first().isVisible(), "le narrateur n'est pas sur la carte Scène");
      await h.reloadAndOpen();
      await until(async () => ((await page.locator(".card.type-scene .pov-name").first().textContent()) ?? "").includes("Ethan"), "après rechargement, la carte a perdu son narrateur");
    },
  },
  {
    name: "versions d'une scène (1.13.0) : garder, réécrire, comparer, revenir, retrouver après rechargement",
    async run(h) {
      const { page } = h;
      await h.create("Versions");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      const editor = page.locator(".ms-page .ProseMirror");
      await editor.click();
      await page.keyboard.type("Le réveil sonne à six heures et Ethan rêve encore de la mer.");
      await h.wait(400);
      // Cmd/Ctrl + Alt + S : la fenêtre s'ouvre, le titre de la version a le focus.
      await page.keyboard.press("Control+Alt+s");
      const dialog = page.locator(".app-dialog.is-versions");
      const title = dialog.getByLabel("Titre de la version (facultatif)");
      await until(() => title.evaluate((el) => el === document.activeElement), "le titre de la version n'a pas le focus");
      await page.keyboard.type("Avec le rêve");
      await page.keyboard.press("Enter");
      const items = dialog.locator(".versions-item");
      await until(async () => (await items.count()) === 1, "la version n'apparaît pas dans la liste");
      await until(async () => ((await dialog.locator(".versions-text").textContent()) ?? "").includes("rêve encore de la mer"), "le texte de la version n'est pas affiché");
      await dialog.getByRole("button", { name: "Fermer" }).click();
      // Réécrire, puis comparer avec le texte actuel.
      await editor.click();
      await editor.selectText();
      await page.keyboard.type("Le réveil sonne à six heures et Ethan se lève aussitôt.");
      await h.wait(400);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: /^Versions de la scène/ }).click();
      await until(async () => (await items.count()) === 1, "la liste des versions n'est pas relue");
      await dialog.getByRole("button", { name: "Comparer", exact: true }).click();
      assert((await dialog.getByRole("combobox", { name: "Comparer avec" }).inputValue()) === "current", "la comparaison ne propose pas le texte actuel");
      await until(() => dialog.locator(".versions-text del", { hasText: "rêve" }).first().isVisible(), "les mots retirés ne sont pas barrés");
      await until(() => dialog.locator(".versions-text ins", { hasText: "lève" }).first().isVisible(), "les mots ajoutés ne sont pas soulignés");
      await until(async () => /mots ajoutés, \d+ retirés/.test((await dialog.locator(".versions-summary").textContent()) ?? ""), "pas de résumé de la comparaison");
      // Revenir : le texte d'avant devient une version, le texte gardé revient dans la page.
      await dialog.getByRole("button", { name: "Revenir à cette version" }).click();
      await until(async () => (await items.count()) === 2, "le texte d'avant n'a pas été gardé en version");
      await dialog.getByRole("button", { name: "Fermer" }).click();
      await until(async () => ((await editor.textContent()) ?? "").includes("rêve encore de la mer"), "le texte gardé n'est pas revenu dans la page");
      await h.saved((f) => (f[Object.keys(f).find((k) => k.startsWith("manuscrit/")) ?? ""] ?? "").includes("rêve encore"), "le texte remis n'a pas été enregistré");
      // Après rechargement : les deux versions sont toujours là, lues à la demande.
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: /^Versions de la scène/ }).click();
      await until(async () => (await items.count()) === 2, "après rechargement, les versions ont disparu");
      assert((await dialog.locator(".versions-item-title").allTextContents()).some((x) => x.startsWith("Avant de revenir")), "la version d'avant n'a pas son titre");
    },
  },
  {
    name: "commentaires (1.13.0) : passage commenté au clavier, écrit, dans « À faire », résolu, supprimé puis rétabli, relu après rechargement",
    async run(h) {
      const { page } = h;
      await h.create("Commentaires");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      const editor = page.locator(".ms-page .ProseMirror");
      await editor.click();
      await page.keyboard.type("Le réveil sonne à six heures et Ethan rêve encore.");
      await h.wait(300);
      // Sélectionner « six heures » à la souris, puis Ctrl + Alt + M.
      const box = await page.evaluate(() => {
        const p = document.querySelector(".ms-page .ProseMirror p");
        const node = [...p.childNodes].find((n) => n.nodeType === 3 && n.textContent.includes("six heures"));
        const at = node.textContent.indexOf("six heures");
        const r = document.createRange();
        r.setStart(node, at);
        r.setEnd(node, at + "six heures".length);
        const { left, right, top, bottom } = r.getBoundingClientRect();
        return { left, right, y: (top + bottom) / 2 };
      });
      await page.mouse.move(box.left + 1, box.y);
      await page.mouse.down();
      await page.mouse.move(box.right - 1, box.y, { steps: 5 });
      await page.mouse.up();
      await until(() => page.getByRole("button", { name: /^Commenter le passage/ }).isVisible(), "pas de bouton Commenter dans la barre de mise en forme");
      assert((await page.locator(".format-bar").getByRole("button", { name: /^À reprendre/ }).count()) === 0, "le bouton « à reprendre » est encore dans la barre (Commenter le remplace)");
      assert(await page.locator(".format-bar").getByRole("button", { name: /^Gras/ }).isVisible(), "à la souris, la barre a perdu ses mises en forme");
      await page.keyboard.press("ControlOrMeta+Alt+m");
      const field = page.getByRole("textbox", { name: "Commentaire sur « six heures »" });
      await until(() => field.evaluate((el) => el === document.activeElement), "le champ du commentaire n'a pas le focus");
      await page.keyboard.type("Trop tôt pour lui ?");
      await until(() => page.locator('.ms-page [data-comment]', { hasText: "six heures" }).isVisible(), "le passage n'est pas marqué dans le texte");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("commentaires/") && v.includes("Trop tôt pour lui ?") && v.includes("> six heures")), "le commentaire n'est pas enregistré dans commentaires/");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && /<span data-comment="[^"]+">six heures<\/span>/.test(v)), "la marque n'est pas enregistrée dans le manuscrit");
      // « À faire » le compte, et y mène.
      await page.keyboard.press("Control+Shift+l");
      await until(() => page.getByRole("button", { name: /Trop tôt pour lui/ }).isVisible(), "le commentaire n'est pas dans « À faire »");
      await page.getByRole("button", { name: /Trop tôt pour lui/ }).click();
      await until(async () => (await page.evaluate(() => window.getSelection()?.toString())) === "six heures", "« À faire » ne sélectionne pas le passage commenté");
      // Résoudre, rouvrir.
      const item = page.locator(".comment-item").first();
      await item.getByRole("button", { name: "Résoudre" }).click();
      await until(() => page.getByText("Résolus · 1").isVisible(), "le commentaire résolu n'est pas replié");
      await page.getByText("Résolus · 1").click();
      await page.getByRole("button", { name: "Rouvrir" }).click();
      // Supprimer (menu ⋯), puis Annuler : la marque revient.
      await page.locator(".comment-item").first().getByRole("button", { name: "Autres actions sur le commentaire" }).click();
      await page.getByRole("menuitem", { name: "Supprimer le commentaire" }).click();
      await until(async () => (await page.locator(".ms-page [data-comment]").count()) === 0, "la marque est restée après la suppression");
      await page.getByRole("button", { name: "Annuler", exact: true }).click();
      await until(async () => (await page.locator(".ms-page [data-comment]").count()) === 1, "Annuler n'a pas remis la marque");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("commentaires/") && v.includes("Trop tôt pour lui ?")), "le commentaire rétabli n'est pas enregistré");
      // Après rechargement : le commentaire est relu, un clic dans le passage l'ouvre.
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator('.ms-page [data-comment]').click();
      await until(() => page.getByRole("textbox", { name: "Commentaire sur « six heures »" }).isVisible(), "après rechargement, un clic dans le passage n'ouvre pas son commentaire");
      assert((await page.getByRole("textbox", { name: "Commentaire sur « six heures »" }).inputValue()) === "Trop tôt pour lui ?", "le texte du commentaire a changé");
    },
  },
  {
    name: "auteurs (#128) : un commentaire entre dans auteurs/<appareil>.md ; à deux auteurs, chacun porte son nom",
    async run(h) {
      const { page } = h;
      await h.create("Auteurs");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("Le réveil sonne.");
      await page.keyboard.press("Shift+Home");
      await until(() => page.getByRole("button", { name: /^Commenter le passage/ }).isVisible(), "pas de bouton Commenter dans la barre de mise en forme");
      await page.getByRole("button", { name: /^Commenter le passage/ }).click();
      await until(() => page.locator(".comment-text").first().evaluate((el) => el === document.activeElement), "le champ du commentaire n'a pas le focus");
      await page.keyboard.type("Trop tôt.");
      const mine = await h.saved((f) => Object.keys(f).some((k) => /^auteurs\/[a-z0-9]+\.md$/.test(k) && /comments: \S+/.test(f[k])), "le commentaire n'est pas inscrit dans auteurs/");
      assert(mine, "auteurs/ absent");
      // Seul : aucun nom affiché.
      assert((await page.locator(".comment-author").count()) === 0, "un nom s'affiche alors que le projet n'a qu'un auteur");
      // Un coauteur (autre appareil) et un profil : les noms s'affichent.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["auteurs/ij90kl12.md"] = "name: Eddy\ncolor: 2\ncomments: eddy00000001\n";
        localStorage.setItem(key, JSON.stringify(files));
        const settings = JSON.parse(localStorage.getItem("cosmos:reglages") ?? "{}");
        settings.profile = { ...(settings.profile ?? {}), firstName: "Camille", color: "4" };
        localStorage.setItem("cosmos:reglages", JSON.stringify(settings));
      });
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".ms-page [data-comment]").click();
      await until(() => page.locator(".comment-author", { hasText: "Camille" }).isVisible(), "le nom de l'auteur ne s'affiche pas sur son commentaire");
      assert((await page.getByText("Écrit par Camille").count()) === 1, "le nom de l'auteur n'est pas dit au lecteur d'écran");
      const files = await h.files();
      assert(files["auteurs/ij90kl12.md"] === "name: Eddy\ncolor: 2\ncomments: eddy00000001\n", "le fichier du coauteur a été réécrit");
    },
  },
  {
    name: "projet partagé (#131) : une scène réservée par un coauteur est en lecture seule, une autre s'écrit",
    async run(h) {
      const { page } = h;
      await h.create("Partagé");
      await h.view(2);
      for (const title of ["Le réveil", "La route"]) {
        await page.getByPlaceholder("Nouvelle scène…").first().fill(title);
        await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      }
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("Le réveil sonne.");
      await h.saved((f) => Object.values(f).some((v) => v.includes("Le réveil sonne.")), "le texte n'est pas enregistré");
      // Eddy (autre appareil) réserve la première scène ; le projet devient partagé.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        const meta = JSON.parse(files["cosmos.json"]);
        meta.shared = true;
        files["cosmos.json"] = JSON.stringify(meta, null, 2);
        const first = Object.keys(files).find((k) => k.startsWith("manuscrit/")).slice("manuscrit/".length, -3);
        files["reservations/ij90kl12.md"] = `name: Eddy\nscene: ${first} ${Date.now() - 60000}\n`;
        files["auteurs/ij90kl12.md"] = "name: Eddy\ncolor: 3\n";
        localStorage.setItem(key, JSON.stringify(files));
      });
      await h.reloadAndOpen();
      await h.view(4);
      await until(() => page.locator(".held-scene-note", { hasText: "Eddy écrit cette scène" }).isVisible(), "pas de mention « Eddy écrit cette scène » en tête de la scène");
      // L'éditeur se recharge un instant après l'ouverture de la vue : on attend qu'il soit posé.
      await h.wait(600);
      await page.locator(".ms-page p.is-held", { hasText: "Le réveil sonne." }).click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Encore");
      await h.wait(400);
      const text = await page.locator(".ms-page").innerText();
      // Ni dans la scène réservée, ni ailleurs (la frappe refusée renvoyait le curseur au début du livre).
      assert(text.includes("Le réveil sonne.") && !text.includes("Encore"), "la frappe refusée est entrée dans le texte :\n" + text);
      assert((await page.locator(".scene-share-mark.person-chip", { hasText: "E" }).count()) >= 1, "pas de pastille d'Eddy dans la liste des scènes");
      assert((await page.locator(".held-rail").count()) >= 1, "pas de filet de couleur dans la marge de la scène réservée");
      // Le clic dans la scène a ouvert la bulle : on demande à Eddy de la rendre.
      await until(() => page.locator(".held-bubble").isVisible(), "pas de bulle au clic dans la scène réservée");
      await page.locator(".held-bubble").getByRole("button", { name: "Lui demander de la rendre" }).click();
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("reservations/") && !k.includes("ij90kl12") && v.includes("ask: ")), "la demande n'est pas enregistrée");
      // Filtre « Scènes réservées » : celles d'Eddy seulement.
      await page.getByLabel("Scènes réservées").selectOption({ label: "Réservées par Eddy · 1 scène" });
      await until(async () => (await page.locator(".ms-fold").count()) === 1, "le filtre n'a pas replié la scène libre");
      // Sur le canevas : liseré pointillé et pastille d'Eddy sur la carte de sa scène.
      await h.view(1);
      await until(async () => (await page.locator(".card.is-taken .card-holder").count()) === 1, "pas de pastille d'Eddy sur la carte de la scène réservée");
      if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
      // Réglages › Ce projet : en volets ; « Écrire à plusieurs » dit avec qui.
      await page.keyboard.press("Control+,");
      await page.getByRole("tab", { name: "Ce projet" }).click();
      const together = page.locator("summary", { hasText: "Écrire à plusieurs" });
      await until(() => together.isVisible(), "pas de volet « Écrire à plusieurs » dans les Réglages");
      assert((await together.innerText()).includes("Partagé avec Eddy"), "le volet ne dit pas avec qui le projet est partagé");
      await together.click();
      await until(() => page.getByRole("combobox", { name: "Rôle de Eddy" }).isVisible(), "pas de choix du rôle d'Eddy");
      if (process.env.E2E_SHOT2) await page.screenshot({ path: process.env.E2E_SHOT2 });
      // « Partage du projet… » de la pastille ouvre les Réglages au bon volet, même si un autre onglet était choisi.
      await page.getByRole("tab", { name: "Général" }).click();
      await page.keyboard.press("Escape");
      await page.locator("button.sharing-badge").first().click();
      await page.getByRole("menuitem", { name: /^Partage du projet/ }).click();
      await until(async () => (await page.getByRole("tab", { name: "Ce projet" }).getAttribute("aria-selected")) === "true", "« Partage du projet… » n'ouvre pas l'onglet Ce projet");
      await until(() => page.locator("#settings-section-together[open]").isVisible(), "« Partage du projet… » n'ouvre pas le volet « Écrire à plusieurs »");
    },
  },
  {
    name: "mode Relecteur (#130) : le texte ne change pas, une suggestion se pose puis l'auteur l'accepte",
    async run(h) {
      const { page } = h;
      await h.create("Relu");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le soir");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("Il pleuvait des cordes ce soir.");
      await h.saved((f) => Object.values(f).some((v) => v.includes("pleuvait des cordes")), "le texte n'est pas enregistré");
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        localStorage.setItem("mondowrite.reviewer", JSON.stringify([key.slice("cosmos:projet:".length)]));
      });
      await h.reloadAndOpen();
      await h.view(4);
      await until(() => page.getByText("Mode Relecteur").first().isVisible(), "pas de bandeau du mode Relecteur");
      await h.wait(600);
      await page.locator(".ms-page p", { hasText: "pleuvait" }).click();
      await page.keyboard.press("End");
      await page.keyboard.type(" Encore");
      await h.wait(300);
      assert(!(await page.locator(".ms-page").innerText()).includes("Encore"), "le relecteur a modifié le texte");
      // Sélectionne « des cordes » et commente (raccourci du livre).
      await page.locator(".ms-page p", { hasText: "pleuvait" }).evaluate((p) => {
        const node = [...p.querySelectorAll("*"), p].flatMap((el) => [...el.childNodes]).find((n) => n.nodeType === 3 && n.textContent.includes("des cordes"));
        const at = node.textContent.indexOf("des cordes");
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + "des cordes".length);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      });
      await h.wait(200);
      await page.keyboard.press("ControlOrMeta+Alt+m");
      await until(() => page.getByRole("button", { name: "Proposer une autre formulation" }).isVisible(), "pas de « Proposer une autre formulation »");
      await page.getByRole("button", { name: "Proposer une autre formulation" }).click();
      const field = page.getByLabel(/Texte proposé à la place/);
      await field.fill("à verse");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("commentaires/") && v.includes(">> à verse")), "la suggestion n'est pas enregistrée");
      await page.getByRole("button", { name: "Quitter le mode Relecteur" }).click();
      await until(() => page.getByRole("button", { name: "Accepter", exact: true }).isVisible(), "l'auteur ne voit pas « Accepter »");
      await page.getByRole("button", { name: "Accepter", exact: true }).click();
      await until(async () => (await page.locator(".ms-page").innerText()).includes("Il pleuvait à verse ce soir."), "le passage n'a pas été remplacé");
      // L'acceptation se défait depuis les commentaires résolus.
      await page.locator(".comments-resolved summary").click();
      await page.getByRole("button", { name: "Revenir au texte d’avant" }).click();
      await until(async () => (await page.locator(".ms-page").innerText()).includes("Il pleuvait des cordes ce soir."), "le texte d'avant n'est pas revenu");
    },
  },
  {
    name: "changements des coauteurs (#135) : à la réouverture, ce qu'Eddy a changé, et « Revenir à ma version »",
    async run(h) {
      const { page } = h;
      await h.create("Coauteurs");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("Le réveil sonne.");
      await h.saved((f) => Object.values(f).some((v) => v.includes("Le réveil sonne.")), "le texte n'est pas enregistré");
      const share = () =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
          const files = JSON.parse(localStorage.getItem(key));
          const meta = JSON.parse(files["cosmos.json"]);
          meta.shared = true;
          files["cosmos.json"] = JSON.stringify(meta, null, 2);
          localStorage.setItem(key, JSON.stringify(files));
        });
      await share();
      // Première ouverture du projet partagé : la dernière visite est prise.
      await h.reloadAndOpen();
      await h.wait(500);
      // Eddy (autre appareil) réécrit la scène.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        const path = Object.keys(files).find((k) => k.startsWith("manuscrit/"));
        files[path] = "Le réveil hurle.\n";
        files["journal/ij90kl12.md"] = `name: Eddy\nscene: ${path.slice("manuscrit/".length, -3)} ${Date.now()}\n`;
        localStorage.setItem(key, JSON.stringify(files));
      });
      await h.reloadAndOpen();
      await until(() => page.getByText("Eddy a modifié une scène depuis ta dernière visite.").isVisible(), "pas de bandeau des changements d'Eddy");
      await page.getByRole("button", { name: "Voir les changements" }).click();
      await until(() => page.locator(".changes-scene ins", { hasText: "hurle" }).isVisible(), "le changement d'Eddy n'est pas souligné");
      assert((await page.locator(".changes-scene del", { hasText: "sonne" }).count()) === 1, "le texte retiré n'est pas barré");
      if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
      await page.getByRole("button", { name: "Revenir à ma version" }).click();
      await until(() => page.getByText("Ta version est revenue.", { exact: false }).isVisible(), "pas de message après « Revenir à ma version »");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("Le réveil sonne.")), "ma version n'est pas revenue dans le fichier");
    },
  },
  {
    name: "commentaires dans un scénario (1.13.0) : un élément commenté, noté dans le Fountain, relu après rechargement",
    async run(h) {
      const { page } = h;
      await h.create("Script commenté", "scenario");
      await h.view(4);
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.click();
      await page.keyboard.type("INT. PHARE - NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Inès monte les marches en courant.");
      await h.wait(500);
      await page.locator(".sp-action", { hasText: "en courant" }).click();
      await page.keyboard.press("ControlOrMeta+Alt+m");
      const field = page.getByRole("textbox", { name: /^Commentaire sur « Inès monte/ });
      await until(() => field.evaluate((el) => el === document.activeElement), "le champ du commentaire n'a pas le focus");
      await page.keyboard.type("Pourquoi en courant ?");
      await h.saved((f) => /Inès monte les marches en courant\. \[\[cosmos:comment:[A-Za-z0-9_-]+\]\]/.test(f["scenario.fountain"] ?? ""), "la note du commentaire n'est pas dans le Fountain");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("commentaires/") && v.includes("Pourquoi en courant ?")), "le commentaire n'est pas enregistré");
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".sp-action", { hasText: "en courant" }).click();
      await until(async () => (await page.getByRole("textbox", { name: /^Commentaire sur « Inès monte/ }).inputValue().catch(() => "")) === "Pourquoi en courant ?", "après rechargement, le commentaire ne s'ouvre pas depuis son élément");
      // Le PDF et l'écran n'impriment jamais la note.
      assert(!((await editor.textContent()) ?? "").includes("cosmos:comment"), "la note du commentaire paraît dans le texte");
    },
  },
  {
    name: "notes de bas de page (1.13.0) : posée au clavier, écrite, enregistrée en [^1], rouverte au clic, supprimée",
    async run(h) {
      const { page } = h;
      await h.create("Notes");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("Le réveil sonne à six heures");
      await page.keyboard.press("ControlOrMeta+Alt+f");
      const field = page.getByRole("textbox", { name: "Note 1" });
      await until(() => field.evaluate((el) => el === document.activeElement), "le champ de la note n'a pas le focus");
      await page.keyboard.type("Heure d’été, en juin.");
      await page.keyboard.press("Enter");
      await until(async () => !(await field.isVisible().catch(() => false)), "la fenêtre de la note ne se ferme pas avec Entrée");
      await page.keyboard.type(" et Ethan rêve encore.");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("six heures[^1] et Ethan rêve encore.") && v.includes("[^1]: Heure d’été, en juin.")), "la note n'est pas enregistrée en [^1]");
      // Rechargement : l'appel est relu, un clic rouvre sa note.
      await h.reloadAndOpen();
      await h.view(4);
      await page.locator(".ms-page .footnote-ref").click();
      await until(async () => (await page.getByRole("textbox", { name: "Note 1" }).inputValue().catch(() => "")) === "Heure d’été, en juin.", "après rechargement, la note ne se rouvre pas");
      // Supprimer la note : l'appel disparaît du texte.
      await page.getByRole("button", { name: "Supprimer la note" }).click();
      await until(async () => (await page.locator(".ms-page .footnote-ref").count()) === 0, "l'appel est resté après la suppression");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("six heures et Ethan") && !v.includes("[^")), "la suppression de la note n'est pas enregistrée");
    },
  },
  {
    name: "point de vue, lot 2 : narrateurs posés dans le Plan, ruban coloré en plan libre, filtres du Manuscrit et du canevas",
    async run(h) {
      const { page } = h;
      await h.create("Choral");
      await h.view(2);
      for (const title of ["Le réveil", "La rencontre", "Le parc"]) {
        await page.getByPlaceholder("Nouvelle scène…").first().fill(title);
        await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
        await h.wait(150);
      }
      const choose = async (scene, name) => {
        await page.getByRole("button", { name: new RegExp(`^Point de vue de la scène « ${scene} »`) }).click();
        const option = page.getByRole("option", { name, exact: true });
        if (await option.count()) await option.click();
        else {
          await page.keyboard.type(name);
          await page.getByRole("option", { name: `Créer « ${name} »` }).click();
        }
        await until(async () => (await page.getByRole("button", { name: new RegExp(`^Point de vue de la scène « ${scene} »`) }).getAttribute("aria-label")).endsWith(name), `${scene} : point de vue absent`);
      };
      await choose("Le réveil", "Ethan");
      await choose("La rencontre", "Violette");
      await choose("Le parc", "Ethan");
      // Manuscrit en plan libre : le ruban apparaît pour les points de vue, avec sa légende.
      await h.view(4);
      await until(async () => (await page.locator(".ribbon.is-pov .ribbon-scene.has-pov").count()) === 3, "le ruban ne colore pas les trois scènes");
      const legend = await page.locator(".ribbon-legend li").allInnerTexts();
      assert(legend.length === 2 && legend[0].startsWith("Ethan") && legend[0].endsWith("2"), `légende inattendue : ${JSON.stringify(legend)}`);
      // Filtre « Ses scènes en point de vue » : la scène de Violette est repliée, les flèches sautent par-dessus.
      await page.getByLabel("Ses scènes en point de vue").selectOption({ label: "Ethan (2)" });
      await until(async () => (await page.locator(".ms-fold").count()) === 1, "la scène de Violette n'est pas repliée");
      assert((await page.locator(".ms-fold").innerText()).includes("1 autre scène"), "libellé de la ligne repliée");
      await page.locator(".ms-scenes button", { hasText: "Le réveil" }).click();
      await page.getByRole("button", { name: "Scène suivante" }).click();
      await until(async () => (await page.locator("input.ms-title").inputValue()) === "Le parc", "la flèche ne saute pas à la scène suivante d'Ethan");
      // Canevas : filtre sur Violette, une seule scène reste.
      await h.view(1);
      await page.getByRole("button", { name: "Filtrer les cartes", exact: true }).click();
      await page.getByLabel("Scènes en point de vue").selectOption({ label: "Violette (1)" });
      const visibleScenes = () => page.locator(".react-flow__node-card .card.type-scene").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).length);
      await until(async () => (await visibleScenes()) === 1, "le filtre du canevas laisse d'autres scènes");
      // Le bandeau est caché tant que le panneau du filtre est ouvert : Échap le ferme.
      await page.keyboard.press("Escape");
      await until(() => page.locator(".filter-banner", { hasText: /scènes racontées par Violette/ }).isVisible(), "bandeau du filtre absent");
    },
  },
  {
    name: "corbeille : Suppr met la carte à la corbeille, Ctrl+Z la remet avec son fil",
    async run(h) {
      const { page } = h;
      await h.create("Corbeille");
      const a = await h.newCard("Inès");
      const b = await h.newCard("Yann");
      // Fil par une mention @ : plus sûr qu'un glisser, déjà testé plus haut.
      await h.node(a).locator(".card-title").click();
      await page.keyboard.press("Enter");
      await page.keyboard.type("Elle aime @Yan");
      await until(() => page.getByRole("option", { name: /Yann/ }).first().isVisible(), "le menu des mentions ne propose pas Yann");
      await page.keyboard.press("Enter");
      await until(async () => (await h.edges().count()) === 1, "la mention n'a pas tiré de fil");
      await h.pane();
      // Choisir la carte par sa poignée (pas dans un champ), puis Suppr.
      await h.node(b).click({ position: { x: 120, y: 4 } });
      await until(() => h.node(b).evaluate((el) => el.classList.contains("selected")), "la carte n'est pas sélectionnée");
      await page.keyboard.press("Delete");
      await until(async () => (await h.node(b).count()) === 0, "Suppr n'a pas retiré la carte");
      assert((await h.edges().count()) === 0, "le fil de la carte supprimée est resté");
      await until(() => page.locator(".trash-notice").isVisible(), "pas de message « dans la corbeille »");
      await h.saved((f) => Object.keys(f).some((k) => k === `corbeille/${b}.md`), "la carte n'est pas dans corbeille/");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => (await h.node(b).count()) === 1, "Ctrl+Z n'a pas remis la carte");
      await until(async () => (await h.edges().count()) === 1, "Ctrl+Z a remis la carte sans son fil");
      await h.saved((f) => !(`corbeille/${b}.md` in f) && `cartes/${b}.md` in f, "la carte remise n'est pas revenue dans cartes/");
    },
  },
  {
    name: "collage depuis Word : un paragraphe du scénario reste d'un seul tenant",
    async run(h) {
      const { page } = h;
      // Word coupe le code source HTML de ses paragraphes par de vrais retours à la ligne.
      const word = '<html><body><p class=MsoNormal>Il pleuvait sur la ville depuis\r\ntrois jours, et personne ne\r\nsortait plus.</p></body></html>';
      const paste = (selector) =>
        page.evaluate(
          ([sel, html]) => {
            const el = document.querySelector(sel);
            const data = new DataTransfer();
            data.setData("text/html", html);
            data.setData("text/plain", "Il pleuvait sur la ville depuis trois jours, et personne ne sortait plus.");
            el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
          },
          [selector, word],
        );
      await h.create("Collage", "scenario");
      await h.view(4);
      const editor = page.getByRole("textbox", { name: "Texte du scénario" });
      await editor.click();
      await paste(".sp-editor");
      const text = await until(() => page.evaluate(() => [...document.querySelectorAll(".sp-editor > [data-el]")].map((e) => e.textContent).join("|")).then((t) => (t.includes("pleuvait") ? t : null)), "le collage n'arrive pas dans le scénario");
      assert(!/[\r\n]/.test(text) && text.includes("depuis trois jours, et personne ne sortait"), `scénario coupé : ${JSON.stringify(text)}`);
    },
  },
  {
    name: "scénario : en-tête, action et réplique donnent leurs cartes Scène, Décor et Personnage",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      const editor = page.getByRole("textbox", { name: "Texte du scénario" });
      await editor.click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.keyboard.type("Inès");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Tu viens ?");
      const kinds = await page.evaluate(() => [...document.querySelectorAll(".sp-editor > [data-el]")].map((e) => e.dataset.el));
      assert(JSON.stringify(kinds) === JSON.stringify(["sceneHeading", "action", "character", "dialogue"]), `éléments : ${kinds.join(", ")}`);
      await h.wait(500);
      await h.view(1);
      const cards = await until(async () => {
        const list = await h.cardList();
        return list.length >= 3 ? list : null;
      }, "les cartes du scénario n'apparaissent pas sur le canevas");
      const has = (type, title) => cards.some((c) => c.type === type && c.title === title);
      assert(has("scene", "INT. PHARE – NUIT"), `pas de carte Scène : ${JSON.stringify(cards)}`);
      assert(has("lieu", "Phare"), `pas de carte Décor : ${JSON.stringify(cards)}`);
      assert(has("personnage", "Inès"), `pas de carte Personnage : ${JSON.stringify(cards)}`);
      assert(cards.length === 3, `3 cartes attendues : ${JSON.stringify(cards)}`);
      await h.saved((f) => /INT\. PHARE – NUIT \[\[cosmos:/.test(f["scenario.fountain"] ?? ""), "le scénario n'a pas été enregistré avec le lien de sa scène");
    },
  },
  {
    name: "personnages à relier (#161) : « Relier les 2 qui parlent » d'un coup, celui que l'action nomme « à vérifier »",
    async run(h) {
      const { page } = h;
      await h.create("Le Quai", "scenario");
      await h.view(4);
      const editor = page.getByRole("textbox", { name: "Texte du scénario" });
      await editor.click();
      const k = page.keyboard;
      // Scène 1 : Yann parle (sa carte naît). Scène 2 : l'action le nomme, Inès et Marc parlent.
      await k.type("INT. PHARE – NUIT");
      await k.press("Enter");
      await k.type("La lanterne tourne.");
      await k.press("Enter");
      await k.press("Tab");
      await k.type("Yann");
      await k.press("Enter");
      await k.type("Je veille.");
      await k.press("Enter");
      await k.type("EXT. QUAI – JOUR");
      await k.press("Enter");
      await k.type("Yann dort sur un banc.");
      await k.press("Enter");
      await k.press("Tab");
      await k.type("Inès");
      await k.press("Enter");
      await k.type("Tu viens ?");
      await k.press("Enter");
      await k.press("Tab");
      await k.type("Marc");
      await k.press("Enter");
      await k.type("Non.");
      await h.wait(800);
      const links = page.locator(".scene-links").first();
      const all = links.getByRole("button", { name: "Relier les 2 qui parlent" });
      await until(() => all.isVisible(), "« Relier les 2 qui parlent » n'apparaît pas dans l'onglet Scène");
      await until(() => links.getByText("Cités dans le texte, à vérifier").isVisible(), "la ligne « Cités dans le texte, à vérifier » n'apparaît pas");
      const cited = links.locator(".is-cited");
      assert((await cited.allTextContents()).join("|").includes("Yann"), `Yann devrait être à vérifier : ${(await cited.allTextContents()).join("|")}`);
      await all.click();
      await until(async () => (await links.locator(".is-loose:not(.is-cited)").count()) === 0, "Inès et Marc ne sont pas reliés");
      await links.getByRole("button", { name: "Relier « Yann » à la scène" }).click();
      await until(async () => (await links.locator(".is-cited").count()) === 0, "Yann n'est pas relié");
      await h.saved((f) => (JSON.parse(f["cosmos.json"] ?? "{}").links ?? []).length >= 4, "les fils ne sont pas enregistrés");
    },
  },
  {
    name: "scénario : la bande entre deux pages recouvre l'ombre des bords, les pages se lisent séparées (novembre 2026)",
    async run(h) {
      const { page } = h;
      await h.create("Pages", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      for (let i = 1; i <= 40; i++) {
        await page.keyboard.press("Enter");
        await page.keyboard.type(`Ligne ${i}.`);
      }
      const box = await until(() => page.evaluate(() => {
        const gap = document.querySelector(".sp-page .sp-pagebreak-gap");
        if (!gap) return null;
        const g = gap.getBoundingClientRect();
        const p = document.querySelector(".sp-page").getBoundingClientRect();
        return { left: p.left - g.left, right: g.right - p.right, height: g.height };
      }), "pas de saut de page après 40 lignes");
      assert(box.left >= 20 && box.right >= 20, `la bande ne déborde pas de la page : ${JSON.stringify(box)}`);
      const scroll = await page.evaluate(() => { const s = document.querySelector(".screenplay .sp-scroll"); return s.scrollWidth - s.clientWidth; });
      assert(scroll <= 0, `la bande fait défiler la feuille de côté (${scroll} px)`);
      if (process.env.E2E_SHOT) {
        await page.locator(".sp-page .sp-pagebreak-gap").first().scrollIntoViewIfNeeded();
        await page.screenshot({ path: process.env.E2E_SHOT });
      }
    },
  },
  {
    name: "actes et séquences (#140, #142) : « + Séquence » regroupe les scènes, bloc repliable du séquencier, renommée, cadre du canevas",
    async run(h) {
      const { page } = h;
      await h.create("Séquences", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, act] of [["INT. PHARE – NUIT", "La lanterne tourne."], ["EXT. QUAI – NUIT", "La pluie."], ["INT. CUISINE – JOUR", "Le café."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type(act);
        await page.keyboard.press("Enter");
      }
      // Le curseur dans la première scène : la séquence se pose au-dessus de son en-tête.
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      await until(() => page.locator('.sp-editor [data-series="seq"]').count(), "la ligne Séquence n'apparaît pas dans la feuille");
      await h.saved((f) => /^## Séquence 1 \[\[cosmos:beat:u1\]\] \[\[cosmos:seq:[A-Za-z0-9_-]+\]\]\s*\n+\s*INT\. PHARE/m.test(f["scenario.fountain"] ?? ""), "la séquence n'est pas enregistrée au-dessus de la première scène");
      await until(() => page.locator(".sp-scene-group.is-seq").count(), "la liste des scènes ne montre pas la séquence");
      await h.view(2);
      // #148 : la séquence est aussi une case de la structure, montrée comme elle (« Séquence 1 sur 1 »).
      const row = page.locator(".sq-section.sq-part.is-beat");
      await row.waitFor();
      assert(/3 scènes/.test(await row.innerText()), `la séquence ne compte pas trois scènes : ${await row.innerText()}`);
      assert(/Séquence 1 sur 1/i.test(await row.innerText()), `pas de rang de séquence : ${await row.innerText()}`);
      await row.locator("input").fill("La nuit");
      await row.locator("input").press("Enter");
      await h.saved((f) => /^## La nuit \[\[cosmos:beat:u1\]\] \[\[cosmos:seq:/m.test(f["scenario.fountain"] ?? ""), "le titre de la séquence n'est pas enregistré");
      await row.getByRole("button", { name: /^Replier/ }).click();
      await until(async () => (await page.locator(".sq-scene").count()) === 0, "replier la séquence ne cache pas ses scènes");
      await row.getByRole("button", { name: /^Déplier/ }).click();
      await h.view(1);
      await page.getByRole("button", { name: "Organiser le canevas" }).first().click();
      await until(async () => (await page.locator(".frame-title").evaluateAll((els) => els.map((e) => e.value))).includes("La nuit"), "pas de cadre pour la séquence après « Organiser »");
      await until(async () => (await page.locator(".frame-kicker").allInnerTexts()).some((x) => /Séquence 1 sur 1/i.test(x)), "le cadre de la séquence n'a pas son rang");
    },
  },
  {
    name: "structure cachée et mode focus : « Cacher la structure » retire la séquence de la feuille, le mode focus ne garde que le texte",
    async run(h) {
      const { page } = h;
      await h.create("Structure cachée", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      const section = page.locator('.sp-editor [data-series="seq"]');
      await until(() => section.count(), "la séquence n'apparaît pas");
      const more = page.locator(".sp-bar .more-button, .sp-bar button[aria-haspopup=menu]").last();
      await more.click();
      await page.getByRole("menuitem", { name: "Cacher la structure" }).click();
      await until(async () => !(await section.isVisible()), "« Cacher la structure » laisse la séquence visible");
      await more.click();
      await page.getByRole("menuitem", { name: "Afficher la structure" }).click();
      await until(() => section.isVisible(), "« Afficher la structure » ne la remontre pas");
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.keyboard.press("Control+Shift+F");
      await until(() => page.locator(".screenplay.is-focus").count(), "pas de mode focus");
      await until(async () => !(await section.isVisible()), "la séquence reste visible en mode focus");
      assert(await page.locator(".sp-editor [data-el=action]").first().isVisible(), "le texte disparaît en mode focus");
    },
  },
  {
    name: "structure cachée et mode focus du Manuscrit : titre de chapitre caché par « Cacher la structure » et en mode focus",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      const heading = page.locator(".ms-editor .ms-chapter-flow").first();
      await until(() => heading.isVisible(), "pas de titre de chapitre dans le Manuscrit");
      const more = page.locator(".ms-meta .more-button");
      await more.click();
      await page.getByRole("menuitem", { name: "Cacher la structure" }).click();
      await until(async () => !(await heading.isVisible()), "« Cacher la structure » laisse le titre de chapitre");
      await more.click();
      await page.getByRole("menuitem", { name: "Afficher la structure" }).click();
      await until(() => heading.isVisible(), "« Afficher la structure » ne remontre pas le titre");
      await page.locator(".ms-editor p").nth(2).click();
      await page.keyboard.press("Control+Shift+F");
      await until(() => page.locator(".manuscript.is-focus").count(), "pas de mode focus");
      await until(async () => !(await heading.isVisible()), "le titre de chapitre reste visible en mode focus");
    },
  },
  {
    name: "machine à écrire hors du mode focus (#267) : la ligne tient sa hauteur à la frappe, un clic ou un défilement ne bouge pas la page",
    async run(h) {
      const { page } = h;
      /** Hauteur du curseur dans la zone qui défile (0 en haut, 1 en bas), et son défilement. */
      const caret = (area) =>
        page.evaluate((sel) => {
          const box = document.querySelector(sel);
          const range = getSelection().getRangeAt(0).cloneRange();
          const at = range.getClientRects()[0] ?? (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).getBoundingClientRect();
          const r = box.getBoundingClientRect();
          return { at: (at.top - r.top) / r.height, scroll: box.scrollTop };
        }, area);
      const held = async (area, message) => {
        await h.wait(400);
        const { at } = await caret(area);
        assert(Math.abs(at - 0.4) < 0.05, `${message} (${at.toFixed(2)})`);
      };
      const type = async (lines) => {
        for (let i = 0; i < lines; i++) {
          await page.keyboard.type(`Ligne ${i} du texte.`);
          await page.keyboard.press("Enter");
        }
        await page.keyboard.type("Fin.");
      };
      const setting = async (on) => {
        await openSettings(page);
        await page.getByRole("tab", { name: "Écriture" }).click();
        const box = page.getByRole("checkbox", { name: "Machine à écrire hors du mode focus" });
        if (!(await box.isVisible())) await page.getByText("Saisie et correction", { exact: true }).click();
        await box.setChecked(on);
        await page.keyboard.press("Escape");
        await until(async () => !(await box.isVisible()), "les Réglages ne se ferment pas");
      };
      const check = async (area, editor, root) => {
        // Réglage désactivé : la ligne descend jusqu'en bas, comme avant.
        await type(45);
        await h.wait(400);
        const off = (await caret(area)).at;
        assert(off > 0.6, `réglage désactivé, la ligne devrait descendre en bas (${off.toFixed(2)})`);
        await setting(true);
        await page.locator(`${root}.is-typewriter-always`).waitFor();
        await page.locator(`${editor} p`).last().click();
        await page.keyboard.press("End");
        // La frappe, longue d'une page au moins : la ligne tient sa hauteur, saut de page compris.
        await type(1);
        await held(area, "la ligne n'est pas à sa hauteur après la frappe");
        for (let i = 0; i < 6; i++) {
          await type(8);
          await held(area, "la ligne ne tient pas sa hauteur");
        }
        for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowUp");
        await held(area, "les flèches ne recentrent pas");
        // Un clic plus bas ou plus haut, une sélection à la souris : la page ne bouge pas.
        const before = (await caret(area)).scroll;
        const box = await page.locator(area).boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.2);
        await h.wait(400);
        assert(Math.abs((await caret(area)).scroll - before) < 2, "un clic a fait sauter la page");
        await page.mouse.down();
        await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height * 0.3, { steps: 5 });
        await page.mouse.up();
        await h.wait(400);
        assert(Math.abs((await caret(area)).scroll - before) < 2, "une sélection à la souris a fait sauter la page");
        // Un défilement : la page reste où on l'a mise, jusqu'à la frappe suivante.
        await page.mouse.wheel(0, -300);
        await h.wait(400);
        const scrolled = (await caret(area)).scroll;
        assert(scrolled < before - 100, "la molette ne défile pas");
        await page.keyboard.press("ArrowRight");
        await held(area, "la ligne ne revient pas à sa hauteur au clavier");
        // Mode focus : son propre réglage, resté désactivé.
        await page.keyboard.press("Control+Shift+F");
        await page.locator(`${root}.is-focus`).waitFor();
        assert((await page.locator(`${root}.is-typewriter, ${root}.is-typewriter-always`).count()) === 0, "le réglage passe en mode focus");
        await page.keyboard.press("Control+Shift+F");
        await page.locator(`${root}.is-typewriter-always`).waitFor();
        await setting(false);
        await until(async () => (await page.locator(`${root}.is-typewriter-always`).count()) === 0, "le réglage ne se retire pas");
      };
      await h.example();
      await h.view(4);
      await page.locator(".ms-editor p").nth(2).click();
      await page.keyboard.press("End");
      await check(".ms-main", ".ms-editor", ".manuscript");
      await h.create("Film", "scenario");
      await h.view(4);
      await page.locator(".sp-editor").click();
      await check(".sp-scroll", ".sp-editor", ".screenplay");
    },
  },
  {
    name: "actes et séquences = structure (#148) : reprise d'une série, l'acte contient ses séquences sur le canevas, rang « Séquence 1 sur 2 »",
    async run(h) {
      const { page } = h;
      await h.create("Série", "scenario");
      await h.wait(1200);
      // Un fichier d'avant : actes et séquences sans note de case dans l'épisode 1, une structure livrée dans le 2.
      const fountain = [
        "# Saison 1 [[cosmos:season:s1]]",
        "## Pilote [[cosmos:episode:e1]]",
        "### Acte 1 [[cosmos:act:a1]]",
        "#### Séquence 1 [[cosmos:seq:q1]]",
        ".INT. PHARE - NUIT",
        "La lanterne.",
        "#### Séquence 2 [[cosmos:seq:q2]]",
        ".EXT. QUAI - NUIT",
        "La pluie.",
        "## Tempête [[cosmos:episode:e2]]",
        "### Ouverture [[cosmos:beat:e_teaser]]",
        ".INT. CUISINE - JOUR",
        "Le café.",
        "",
      ].join("\n\n");
      await page.evaluate((text) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["scenario.fountain"] = text;
        localStorage.setItem(key, JSON.stringify(files));
      }, fountain);
      await h.reloadAndOpen();
      await h.saved((f) => /### Acte 1 \[\[cosmos:beat:u\d+\]\] \[\[cosmos:act:a1\]\]/.test(f["scenario.fountain"] ?? "") && /#### Séquence 2 \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:q2\]\]/.test(f["scenario.fountain"] ?? ""), "les actes et séquences ne sont pas devenus des cases");
      // L'épisode 2 garde sa structure livrée (il n'a ni acte ni séquence).
      assert(/\[\[cosmos:beat:e_teaser\]\]/.test((await h.files())["scenario.fountain"] ?? ""), "la structure livrée de l'épisode 2 a changé");
      await page.getByRole("button", { name: "Organiser le canevas" }).first().click();
      await until(async () => (await page.locator(".frame-kicker").allInnerTexts()).some((x) => /Séquence 1 sur 2/i.test(x)), "le cadre de la séquence 1 n'a pas son rang");
      // Le cadre de l'acte contient ceux de ses séquences.
      const inside = await page.evaluate(() => {
        const frames = [...document.querySelectorAll(".react-flow__node-frame")].map((n) => ({ title: n.querySelector(".frame-title")?.value, r: n.getBoundingClientRect() }));
        const act = frames.find((f) => f.title === "Acte 1");
        const seq = frames.find((f) => f.title === "Séquence 2");
        return !!act && !!seq && seq.r.left >= act.r.left && seq.r.right <= act.r.right && seq.r.top >= act.r.top && seq.r.bottom <= act.r.bottom;
      });
      assert(inside, "le cadre de la séquence 2 n'est pas dans celui de l'acte 1");
      // « + Séquence » dans l'épisode 2 : sa structure livrée devient celle de l'auteur, la séquence une sous-case.
      await h.view(4);
      await page.locator(".sp-editor [data-el=action]", { hasText: "Le café." }).click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      await h.saved((f) => {
        const text = f["scenario.fountain"] ?? "";
        return !/e_teaser/.test(text) && /### Pré-générique \[\[cosmos:beat:u\d+\]\]/.test(text) && /#### Séquence 1 \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:[A-Za-z0-9_-]+\]\]\s*\n+\s*\.?INT\. CUISINE/.test(text);
      }, "la structure livrée de l'épisode 2 n'est pas devenue celle de l'auteur avec la séquence dessous");
      assert(/d’après Épisode de série/.test(JSON.stringify(JSON.parse((await h.files())["cosmos.json"]).plan?.scriptBeats ?? {})), "le nom « d'après » n'est pas gardé");
    },
  },
  {
    name: "structure livrée (#154) : choisir « Trois actes » annonce la séquence retirée ; Annuler la garde, Remplacer la retire",
    async run(h) {
      const { page } = h;
      await h.create("Remplacer", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, act] of [["INT. PHARE – NUIT", "La lanterne tourne."], ["EXT. QUAI – NUIT", "La pluie."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type(act);
        await page.keyboard.press("Enter");
      }
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      await h.saved((f) => /\[\[cosmos:seq:/.test(f["scenario.fountain"] ?? ""), "la séquence n'est pas enregistrée");
      await h.view(2);
      const select = page.locator(".plan-template select").first();
      await select.selectOption("troisActes");
      const ask = page.getByRole("alertdialog");
      await until(() => ask.isVisible(), "pas de confirmation avant de retirer la séquence");
      assert(/1 séquence/.test(await ask.innerText()), `la confirmation ne compte pas la séquence : ${await ask.innerText()}`);
      assert(await ask.getByRole("button", { name: "Annuler" }).evaluate((el) => el === document.activeElement), "« Annuler » n'a pas le focus");
      await ask.getByRole("button", { name: "Annuler" }).click();
      await h.wait(800);
      const kept = (await h.files())["scenario.fountain"] ?? "";
      assert(/\[\[cosmos:seq:/.test(kept) && !/c_setup|a_setup/.test(kept), `Annuler n'a pas tout gardé : ${kept}`);
      await select.selectOption("troisActes");
      await page.getByRole("alertdialog").getByRole("button", { name: "Remplacer" }).click();
      await h.saved((f) => !/\[\[cosmos:seq:/.test(f["scenario.fountain"] ?? "") && /\[\[cosmos:beat:a_/.test(f["scenario.fountain"] ?? ""), "la structure livrée n'a pas remplacé la séquence");
      assert(/La lanterne tourne\./.test((await h.files())["scenario.fountain"] ?? ""), "le texte des scènes a disparu");
    },
  },
  {
    name: "saut de page à la frappe : la ligne en cours reste à l'écran, au Manuscrit et au Scénario",
    async run(h) {
      const { page } = h;
      const check = async (area, message) => {
        let breaks = await page.locator(".sp-pagebreak").count();
        let crossed = 0;
        for (let i = 0; i < 400 && crossed < 2; i++) {
          await page.keyboard.type("Une phrase courante ici.");
          await page.keyboard.press("Enter");
          await h.wait(60);
          const low = await page.evaluate((sel) => {
            const { anchorNode: n } = getSelection();
            const el = n.nodeType === 1 ? n : n.parentElement;
            // Haut de la ligne : un paragraphe vide peut porter une aide plus haute que son texte.
            return el.getBoundingClientRect().top - document.querySelector(sel).getBoundingClientRect().bottom;
          }, area);
          assert(low < 0, `${message} (${Math.round(low)} px sous le bord)`);
          const now = await page.locator(".sp-pagebreak").count();
          if (now > breaks) crossed++;
          breaks = now;
        }
        assert(crossed === 2, "aucun saut de page traversé");
      };
      await h.example();
      await h.view(4);
      await page.locator(".ms-editor p").nth(2).click();
      await page.keyboard.press("End");
      await check(".ms-main", "Manuscrit : la ligne sort de l'écran au saut de page");
      await h.create("Film", "scenario");
      await h.view(4);
      await page.locator(".sp-editor").click();
      await check(".sp-scroll", "Scénario : la ligne sort de l'écran au saut de page");
    },
  },
  {
    name: "flèche bas et césure : le curseur traverse tout le Manuscrit sans rester bloqué sur un mot coupé",
    async run(h) {
      const { page } = h;
      await h.example();
      await h.view(4);
      await h.wait(800);
      const offset = () =>
        page.evaluate(() => {
          const { focusNode, focusOffset } = getSelection();
          const range = document.createRange();
          range.setStart(document.querySelector(".ms-editor"), 0);
          range.setEnd(focusNode, focusOffset);
          return { at: range.toString().length, last: !!focusNode.parentElement.closest(".ms-editor > p:last-of-type") };
        });
      for (const [width, key] of [[1440, "ArrowDown"], [1000, "ArrowDown"], [1440, "Shift+ArrowDown"]]) {
        await page.setViewportSize({ width, height: 900 });
        await h.wait(600);
        // Début du premier paragraphe : là où la colonne visée tombe sur les débuts de ligne.
        await page.evaluate(() => {
          const text = document.createTreeWalker(document.querySelector(".ms-editor > p"), NodeFilter.SHOW_TEXT).nextNode();
          document.querySelector(".ms-editor").focus();
          getSelection().collapse(text, 0);
        });
        await h.wait(200);
        let now = await offset();
        for (let i = 0; i < 300 && !now.last; i++) {
          await page.keyboard.press(key);
          await h.wait(40);
          const next = await offset();
          assert(next.at > now.at, `le curseur reste bloqué (${key}, ${width} px, position ${now.at})`);
          now = next;
        }
        assert(now.last, "le curseur n'arrive pas au dernier paragraphe");
      }
    },
  },
  {
    name: "scène en cours (#156) : un trait dans la marge le long de la scène du curseur (scénario, manuscrit), aucun en mode focus, barre dans la liste",
    async run(h) {
      const { page } = h;
      await h.create("Repère", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, act] of [["INT. PHARE – NUIT", "La lanterne tourne."], ["EXT. QUAI – NUIT", "La pluie."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type(act);
        await page.keyboard.press("Enter");
      }
      await page.locator(".sp-editor [data-el=action]", { hasText: "La pluie." }).click();
      await until(() => page.locator(".sp-page .scene-rail").count(), "pas de trait pour la scène en cours");
      const along = await page.evaluate(() => {
        const rail = document.querySelector(".scene-rail").getBoundingClientRect();
        const heads = [...document.querySelectorAll(".sp-editor [data-el=sceneHeading]")].map((e) => e.getBoundingClientRect());
        return { rail: [rail.top, rail.bottom], first: heads[0].top, second: heads[1].top };
      });
      assert(along.rail[0] <= along.second + 2 && along.rail[0] > along.first + 2, `le trait n'est pas le long de la seconde scène : ${JSON.stringify(along)}`);
      const bar = await page.locator(".sp-scene-list button.is-current").evaluate((el) => getComputedStyle(el).boxShadow);
      assert(/inset/.test(bar), `pas de barre sur la scène en cours de la liste : ${bar}`);
      await page.keyboard.press("Control+Shift+F");
      await until(() => page.locator(".screenplay.is-focus").count(), "le mode focus ne s'ouvre pas");
      await h.wait(300);
      assert((await page.locator(".scene-rail").count()) === 0, "le trait reste en mode focus");
      await page.keyboard.press("Escape");
      // Manuscrit : plus de trait dans la marge (retiré en novembre 2026 à la demande de l'auteur), la liste suffit.
      await h.example();
      await h.view(4);
      const rows = page.locator(".ms-scenes button[data-scene], .ms-scenes [data-scene] > button, .ms-scenes button.is-movable");
      await until(() => rows.count(), "le volet des scènes est vide");
      await rows.nth(1).click();
      await h.wait(400);
      assert((await page.locator(".ms-page .scene-rail").count()) === 0, "un trait est revenu dans la marge du manuscrit");
    },
  },
  {
    name: "sections importées (#155) : proposées une fois comme actes et séquences, « Les lire ainsi » les transforme",
    async run(h) {
      const { page } = h;
      await h.create("Causality", "scenario");
      await h.wait(1200);
      const fountain = ["# Premier acte", "## Le réveil", ".INT. CHAMBRE - JOUR", "Elle dort.", "## La route", ".EXT. ROUTE - JOUR", "Il roule.", ""].join("\n\n");
      await page.evaluate((text) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["scenario.fountain"] = text;
        localStorage.setItem(key, JSON.stringify(files));
      }, fountain);
      await h.reloadAndOpen();
      await h.view(4);
      const ask = page.locator(".sp-sections-ask");
      await until(() => ask.isVisible(), "la proposition de lire les sections n'apparaît pas");
      assert(/3 sections/.test(await ask.innerText()), `mauvais décompte : ${await ask.innerText()}`);
      // Rien n'est écrit avant le clic.
      assert(!/cosmos:(act|seq)/.test((await h.files())["scenario.fountain"] ?? ""), "les sections ont changé sans clic");
      await ask.getByRole("button", { name: "Les lire ainsi" }).click();
      await h.saved((f) => {
        const text = f["scenario.fountain"] ?? "";
        return /^# Premier acte \[\[cosmos:beat:u\d+\]\] \[\[cosmos:act:/m.test(text) && /^## Le réveil \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:/m.test(text) && /^## La route \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:/m.test(text);
      }, "les sections ne sont pas devenues acte et séquences");
      await until(async () => (await ask.count()) === 0, "la proposition reste affichée");
      await until(() => page.locator('.sp-editor [data-series="act"]').count(), "la feuille ne montre pas l'acte");
    },
  },
  {
    name: "sections importées (#155) : « Non » ne change rien ; « Transformer en… » au double-clic et « + Séquence » sur la section la transforment",
    async run(h) {
      const { page } = h;
      await h.create("Highland", "scenario");
      await h.wait(1200);
      const fountain = ["# Ouverture", ".INT. CHAMBRE - JOUR", "Elle dort.", "# Départ", ".EXT. ROUTE - JOUR", "Il roule.", ""].join("\n\n");
      await page.evaluate((text) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["scenario.fountain"] = text;
        localStorage.setItem(key, JSON.stringify(files));
      }, fountain);
      await h.reloadAndOpen();
      await h.view(4);
      const ask = page.locator(".sp-sections-ask");
      await until(() => ask.isVisible(), "la proposition n'apparaît pas");
      await ask.getByRole("button", { name: "Non, garder des sections" }).click();
      await until(async () => (await ask.count()) === 0, "la proposition reste affichée");
      const sections = page.locator('.sp-editor .sp-preserved[data-preserved="section"]');
      await sections.nth(1).dblclick();
      const menu = page.getByRole("group", { name: /Transformer « Départ »/ });
      await until(() => menu.isVisible(), "pas de menu « Transformer en… » au double-clic");
      await menu.getByRole("button", { name: "Acte", exact: true }).click();
      await h.saved((f) => /^# Départ \[\[cosmos:beat:u\d+\]\] \[\[cosmos:act:/m.test(f["scenario.fountain"] ?? ""), "« Départ » n'est pas devenu un acte");
      // Le curseur sur la première section : « + Séquence » la transforme, sans ligne de plus.
      await sections.nth(0).click();
      await page.locator(".sp-bar").getByRole("button", { name: "+ Séquence" }).click();
      await h.saved((f) => /^# Ouverture \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:/m.test(f["scenario.fountain"] ?? ""), "« Ouverture » n'est pas devenue une séquence");
      assert((await sections.count()) === 2, `une ligne de plus a été créée : ${await sections.count()}`);
      await h.reloadAndOpen();
      await h.view(4);
      await h.wait(800);
      assert((await page.locator(".sp-sections-ask").count()) === 0, "la proposition revient après « Non »");
    },
  },
  {
    name: "partie entière (#159) : une séquence monte avec ses scènes (liste des scènes, séquencier), Ctrl Z rend l'ordre",
    async run(h) {
      const { page } = h;
      await h.create("Movers", "scenario");
      await h.wait(1200);
      const fountain = ["# Acte un [[cosmos:act:a1]]", "## Matin [[cosmos:seq:s1]]", ".INT. CHAMBRE - JOUR", "Elle dort.", "## Soir [[cosmos:seq:s2]]", ".EXT. ROUTE - NUIT", "Il roule.", ""].join("\n\n");
      await page.evaluate((text) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["scenario.fountain"] = text;
        localStorage.setItem(key, JSON.stringify(files));
      }, fountain);
      await h.reloadAndOpen();
      await h.view(4);
      const order = (f) => (f["scenario.fountain"] ?? "").match(/^## (Matin|Soir)|^\.?(INT|EXT)\. \w+/gm)?.join("|") ?? "";
      // Dans la feuille : clic sur la ligne de la séquence, puis Alt (⌥) + ↑, deux fois de suite (la ligne reste choisie).
      await page.locator('.sp-preserved[data-series="seq"]', { hasText: "Soir" }).click();
      await page.keyboard.press("Alt+ArrowUp");
      await h.saved((f) => /Soir\|\.?EXT\. ROUTE\|## Matin\|\.?INT\. CHAMBRE/.test(order(f)), "Alt + ↑ sur la ligne de la séquence ne la monte pas");
      await page.keyboard.press("Alt+ArrowDown");
      await h.saved((f) => /Matin\|\.?INT\. CHAMBRE\|## Soir/.test(order(f)), "la ligne n'est pas restée choisie pour un second cran");
      // Depuis la liste des scènes : clic sur le titre de la partie, puis ⌥ + ↑ (le focus est passé dans la feuille).
      await page.locator(".sp-scene-group .sp-part-title", { hasText: "Soir" }).click();
      await page.keyboard.press("Alt+ArrowUp");
      await h.saved((f) => /Soir\|\.?EXT\. ROUTE\|## Matin/.test(order(f)), "clic sur le titre puis Alt + ↑ ne monte pas la séquence");
      await page.keyboard.press("Alt+ArrowDown");
      await h.saved((f) => /Matin\|\.?INT\. CHAMBRE\|## Soir/.test(order(f)), "second cran après le clic sur le titre");
      await page.getByRole("button", { name: "Actions de « Soir »" }).click();
      await page.getByRole("menuitem", { name: "Monter « Soir » avec ses scènes" }).click();
      await h.saved((f) => /Soir\|\.?EXT\. ROUTE\|## Matin\|\.?INT\. CHAMBRE/.test(order(f)), "la séquence n'a pas monté avec sa scène");
      // Le séquencier : la poignée de la partie la redescend.
      await h.view(2);
      await page.getByRole("button", { name: "Réordonner Soir. Utilise les flèches haut et bas." }).click();
      await page.getByRole("menuitem", { name: "Descendre « Soir » avec ses scènes" }).click();
      await h.saved((f) => /Matin\|\.?INT\. CHAMBRE\|## Soir\|\.?EXT\. ROUTE/.test(order(f)), "la séquence n'est pas redescendue");
      await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
      await h.saved((f) => /Soir\|\.?EXT\. ROUTE\|## Matin/.test(order(f)), "Ctrl Z ne rend pas l'ordre d'avant");
    },
  },
  {
    name: "scène entière au clavier : Alt + ↑/↓ dans la feuille ou après un clic dans la liste des scènes",
    async run(h) {
      const { page } = h;
      await h.create("Scenes", "scenario");
      await h.wait(1200);
      const fountain = [".INT. CHAMBRE - JOUR", "Elle dort.", ".EXT. ROUTE - NUIT", "Il roule.", ".INT. GARE - NUIT", "Le train part.", ""].join("\n\n");
      await page.evaluate((text) => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        files["scenario.fountain"] = text;
        localStorage.setItem(key, JSON.stringify(files));
      }, fountain);
      await h.reloadAndOpen();
      await h.view(4);
      const order = (f) => (f["scenario.fountain"] ?? "").match(/^\.?(INT|EXT)\. \w+/gm)?.join("|") ?? "";
      // Curseur dans le texte de la deuxième scène : elle monte, puis redescend deux fois (le curseur la suit).
      await page.locator(".sp-editor p, .sp-editor div", { hasText: "Il roule." }).last().click();
      await page.keyboard.press("Alt+ArrowUp");
      await h.saved((f) => /ROUTE\|.*CHAMBRE\|.*GARE/.test(order(f)), "Alt + ↑ dans la scène ne la monte pas");
      await page.keyboard.press("Alt+ArrowDown");
      await page.keyboard.press("Alt+ArrowDown");
      await h.saved((f) => /CHAMBRE\|.*GARE\|.*ROUTE/.test(order(f)), "le curseur n'a pas suivi la scène pour deux crans");
      // Depuis la liste des scènes : clic sur la scène, puis Alt + ↑ (le focus passe dans la feuille).
      await page.locator(".sp-scene-list li button", { hasText: "GARE" }).first().click();
      await page.keyboard.press("Alt+ArrowUp");
      await h.saved((f) => /GARE\|.*CHAMBRE\|.*ROUTE/.test(order(f)), "clic dans la liste puis Alt + ↑ ne monte pas la scène");
      await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
      await h.saved((f) => /CHAMBRE\|.*GARE\|.*ROUTE/.test(order(f)), "Ctrl Z ne rend pas l'ordre d'avant");
    },
  },
  {
    name: "séquence choisie dans la fiche (#141) : la liste de l'onglet Scène déplace la scène, Ctrl Z rend l'ordre",
    async run(h) {
      const { page } = h;
      await h.create("Places", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, act] of [["INT. PHARE – NUIT", "Un."], ["EXT. QUAI – NUIT", "Deux."], ["INT. CUISINE – JOUR", "Trois."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type(act);
        await page.keyboard.press("Enter");
      }
      // Les cartes des scènes naissent un instant après la frappe (l'éditeur se recharge alors).
      await h.wait(800);
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.keyboard.press("Control+Alt+Shift+S");
      await page.locator(".sp-editor [data-el=action]").nth(1).click();
      await page.keyboard.press("Control+Alt+Shift+S");
      await until(async () => (await page.locator('.sp-editor [data-series="seq"]').count()) === 2, "les deux séquences ne sont pas posées");
      // Le curseur reste dans la scène où il était.
      await page.keyboard.type("Z");
      await until(async () => (await page.locator(".sp-editor [data-el=action]").nth(1).innerText()) === "Deux.Z", "le curseur n'est pas resté dans la scène");
      // Curseur dans la deuxième scène (QUAI), qui ouvre la séquence 2 : on la range dans la séquence 1, après CUISINE.
      await h.wait(500);
      await page.locator(".sp-editor [data-el=action]").nth(1).click();
      await until(async () => /QUAI/.test(await page.locator(".sp-side").first().innerText().catch(() => "")), "l'onglet Scène ne montre pas la scène du quai");
      // « Place de la scène » est masquée d'office (lot 17 ter) : on la montre par « Personnaliser le volet ».
      await page.locator(".sp-side .side-parts-customize").click();
      await page.locator(".side-parts-list label", { hasText: "Place de la scène" }).locator("input").check();
      await page.locator(".sp-side").getByRole("button", { name: "Terminé" }).click();
      const select = page.locator(".scene-place select").first();
      await select.waitFor();
      await select.selectOption({ label: "Séquence 1" });
      await h.saved((f) => /## Séquence 1[\s\S]*PHARE[\s\S]*QUAI[\s\S]*## Séquence 2/.test(f["scenario.fountain"] ?? ""), "la scène n'a pas rejoint la séquence 1");
      await h.view(1);
      await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
      await page.keyboard.press("Control+z");
      await h.saved((f) => /## Séquence 1[\s\S]*PHARE[\s\S]*## Séquence 2[\s\S]*QUAI/.test(f["scenario.fountain"] ?? ""), "Ctrl Z n'a pas rendu l'ordre d'avant");
    },
  },
  {
    name: "synopsis (#147) : montré sous l'en-tête sans changer les pages, lu seul dans sa fenêtre",
    async run(h) {
      const { page } = h;
      await h.create("Synopsis", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(800);
      await page.getByRole("button", { name: /^Ajouter un synopsis/ }).first().click();
      await page.keyboard.type("Inès veille seule.");
      await page.locator(".sp-editor [data-el=action]").first().click();
      await until(async () => (await page.locator(".sp-editor .sp-sceneHeading").first().getAttribute("data-synopsis")) === "Inès veille seule.", "l'en-tête ne porte pas son synopsis");
      const pagesBefore = await page.locator(".sp-statusbar, .sp-foot").first().innerText().catch(() => "");
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Afficher le synopsis sous l’en-tête" }).click();
      await until(() => page.locator(".screenplay.show-synopsis").count(), "l'option n'est pas posée sur la feuille");
      const shown = await page.locator(".sp-editor .sp-shown-synopsis").first().innerText();
      assert(/Inès veille seule/.test(shown), `le synopsis n'est pas dessiné sous l'en-tête : ${shown}`);
      const pagesAfter = await page.locator(".sp-statusbar, .sp-foot").first().innerText().catch(() => "");
      assert(pagesBefore === pagesAfter, `les pages ont changé : ${pagesBefore} → ${pagesAfter}`);
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Lire le synopsis seul" }).click();
      await until(() => page.locator(".synopsis-row.is-scene", { hasText: "Inès veille seule." }).count(), "la fenêtre du synopsis ne montre pas la scène");
    },
  },
  {
    name: "projet partagé (décembre 2026) : scène réservée sans synopsis en double ; demande de rendre une scène en fenêtre",
    async run(h) {
      const { page } = h;
      await h.create("Réservations", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("EXT. QUAI – JOUR");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Le bateau accoste.");
      await h.wait(800);
      await page.getByRole("button", { name: /^Ajouter un synopsis/ }).first().click();
      await page.keyboard.type("Inès veille seule.");
      await page.locator(".sp-editor [data-el=action]").first().click();
      await h.saved((f) => (f["scenario.fountain"] ?? "").includes("Inès veille seule."), "le synopsis n'est pas enregistré");
      // Eddy tient la première scène ; je tiens la seconde, qu'Eddy me demande.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        const meta = JSON.parse(files["cosmos.json"]);
        meta.shared = true;
        meta.sceneNumbers = true;
        files["cosmos.json"] = JSON.stringify(meta, null, 2);
        // Eddy tient la scène qui a un synopsis (ligne « = » sous son en-tête), moi l'autre.
        const heads = [...files["scenario.fountain"].matchAll(/\[\[cosmos:([\w-]+)\]\]\n\n(=?)/g)];
        const first = heads.find((m) => m[2] === "=")[1];
        const second = heads.find((m) => m[2] !== "=")[1];
        const me = localStorage.getItem("mondowrite.device");
        const now = Date.now();
        files["reservations/ij90kl12.md"] = `name: Eddy\nscene: ${first} ${now - 60000}\nask: ${second} ${now - 1000}\n`;
        files[`reservations/${me}.md`] = `name: Moi\nscene: ${second} ${now - 30000}\n`;
        files["auteurs/ij90kl12.md"] = "name: Eddy\ncolor: 3\n";
        localStorage.setItem(key, JSON.stringify(files));
      });
      await h.reloadAndOpen();
      await h.view(4);
      await until(() => page.locator(".held-scene-note", { hasText: "Eddy écrit cette scène" }).isVisible(), "pas de mention « Eddy écrit cette scène » en tête de la scène");
      // Le synopsis caché reste caché : la mention ne se glisse pas entre l'en-tête et lui.
      const shownSynopses = await page.locator('.sp-editor .sp-preserved[data-preserved="synopsis"]').evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).length);
      assert(shownSynopses === 0, "le synopsis de la scène réservée paraît dans la feuille");
      // La demande d'Eddy arrive en fenêtre ; « Je la rends » libère la scène.
      const notice = page.locator(".ask-notice");
      await until(() => notice.isVisible(), "pas de fenêtre pour la demande d'Eddy");
      if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
      assert(/Eddy te demande de rendre «\sINT\. PHARE – NUIT\s»/.test(await notice.innerText()), "la fenêtre ne dit pas qui demande quelle scène : " + (await notice.innerText()));
      await notice.getByRole("button", { name: "Je la rends" }).click();
      await until(async () => (await notice.count()) === 0, "la fenêtre reste après « Je la rends »");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("reservations/") && !k.includes("ij90kl12") && !v.includes("scene: ")), "la scène n'est pas rendue");
    },
  },
  {
    name: "fiche de scène (lot 17 bis) : qui parle dans Personnages, « Prépare… » tire le fil, numéros et couleurs sur le canevas",
    async run(h) {
      const { page } = h;
      await h.create("Fiche", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [head, who, line] of [["INT. PHARE – NUIT", "INÈS", "Il pleut."], ["EXT. QUAI – NUIT", "YANN", "Le bateau."]]) {
        await page.keyboard.type(head);
        await page.keyboard.press("Enter");
        await page.keyboard.type("Le vent.");
        await page.keyboard.press("Enter");
        await page.keyboard.press("Tab");
        await page.keyboard.type(who);
        await page.keyboard.press("Enter");
        await page.keyboard.type(line);
        await page.keyboard.press("Enter");
        await page.keyboard.press("Enter");
      }
      await h.wait(800);
      await page.locator(".sp-editor [data-el=action]").first().click();
      const pill = page.locator(".sp-side .scene-links .link-pill", { hasText: "INÈS" });
      await until(() => pill.count(), "le personnage qui parle n'est pas dans la rangée Personnages");
      assert(/1 réplique/.test(await pill.innerText()), `pas de nombre de répliques : ${await pill.innerText()}`);
      await page.locator(".sp-side .scene-setups").getByRole("button", { name: "Relier cette scène à une autre" }).click();
      await page.getByRole("menuitem", { name: "Cette scène prépare…" }).click();
      await page.getByRole("searchbox", { name: "Chercher par numéro, titre ou synopsis" }).fill("2");
      await page.locator(".scene-setups-choices button", { hasText: "EXT. QUAI" }).click();
      await page.getByRole("textbox", { name: "Nom du lien (facultatif)" }).fill("le bateau");
      await page.getByRole("button", { name: "Relier", exact: true }).click();
      await h.saved((f) => /"setups"/.test(f["cosmos.json"] ?? "") && /le bateau/.test(f["cosmos.json"] ?? ""), "la préparation n'est pas enregistrée avec son nom");
      await until(() => page.locator(".sp-side .scene-setups-linklabel", { hasText: "le bateau" }).count(), "le nom du lien n'est pas montré");
      // Volet de droite (lot 17 ter) : une rubrique se replie par son en-tête, se masque par « Personnaliser le volet ».
      await page.locator(".sp-side .side-part-head", { hasText: "Synopsis" }).click();
      await until(async () => (await page.locator('.sp-side .side-part[data-part="synopsis"] .side-part-body').count()) === 0, "le synopsis ne se replie pas");
      await page.locator(".sp-side").getByRole("button", { name: "Personnaliser le volet" }).click();
      await page.locator(".side-parts-list label", { hasText: "Liens entre scènes" }).locator("input").uncheck();
      await until(async () => (await page.locator('.sp-side .side-part[data-part="setups"]').count()) === 0, "les préparations ne se masquent pas");
      assert(/"hidden":\["setups"\]/.test(await page.evaluate(() => localStorage.getItem("mondowrite.sidePanel") ?? "")), "le volet n'est pas gardé sur l'appareil");
      await page.locator(".side-parts-list label", { hasText: "Liens entre scènes" }).locator("input").check();
      await page.locator(".sp-side").getByRole("button", { name: "Terminé" }).click();
      // Renommer une séquence dans la feuille : double-clic sur sa ligne.
      await page.locator(".sp-editor [data-el=action]").first().click();
      await page.keyboard.press("Control+Alt+Shift+KeyS");
      await until(() => page.locator('.sp-editor [data-series="seq"]').count(), "la séquence n'est pas posée");
      await page.locator('.sp-editor [data-series="seq"]').first().dblclick();
      await page.locator(".sp-sheet-rename").fill("La tempête");
      await page.locator(".sp-sheet-rename").press("Enter");
      await until(async () => /La tempête/.test(await page.locator('.sp-editor [data-series="seq"]').first().innerText()), "la séquence n'est pas renommée dans la feuille");
      await h.saved((f) => /## La tempête \[\[cosmos:beat:u\d+\]\] \[\[cosmos:seq:/.test(f["scenario.fountain"] ?? ""), "le nouveau titre perd ses notes");
      // Le volet des scènes filtre aussi par décor (lot 17).
      await page.locator("#sp-filter-name").selectOption({ label: "Quai" });
      await until(() => page.locator(".thread-banner").count(), "le filtre par décor ne pose pas de bandeau");
      await h.view(1);
      await until(async () => (await page.locator(".card-scene-number").allInnerTexts()).sort().join(",") === "1,2", "les cartes Scène n'ont pas leur numéro");
    },
  },
  {
    name: "recherche dans le Scénario (#85) : le mot trouvé dans l'action d'une scène y est sélectionné",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne. Inès écoute la tempête.");
      await page.keyboard.press("Enter");
      await h.wait(500);
      await page.keyboard.press("Control+f");
      await page.locator(".search-input").fill("tempete");
      await until(() => page.locator(".search-result").first().isVisible(), "aucun résultat pour « tempete »");
      await page.locator(".search-input").press("Enter");
      await until(async () => (await page.evaluate(() => String(window.getSelection()))) === "tempête", "le mot trouvé n'est pas sélectionné dans le Scénario");
    },
  },
  {
    name: "série : saison et épisodes dans le séquencier, un seul scenario.fountain (plan des épisodes, lot 1)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      // Le pilote s'écrit d'abord comme un scénario ordinaire.
      await h.view(4);
      const editor = page.getByRole("textbox", { name: "Texte du scénario" });
      await editor.click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(500);
      // Séquencier : un premier épisode prend le texte déjà écrit, sous une saison créée.
      await h.view(2);
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      const first = page.getByRole("textbox", { name: "Titre de l’épisode 1" });
      await until(() => first.count(), "pas d'épisode 1 dans le séquencier");
      await first.fill("Le signal");
      await first.press("Enter");
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      const second = page.getByRole("textbox", { name: "Titre de l’épisode 2" });
      await until(() => second.count(), "pas d'épisode 2 dans le séquencier");
      await second.fill("Tempête");
      await second.press("Enter");
      assert(await page.getByRole("textbox", { name: "Titre de la saison" }).count(), "pas de saison dans le séquencier");
      // Aucune carte Épisode : la série est dans le scénario.
      assert((await page.locator(".card.type-episode").count()) === 0, "une carte Épisode a été créée");
      // « Écrire l'épisode » depuis le menu de l'épisode 2.
      await page.getByRole("button", { name: "Actions de « Ép. 2 · Tempête »" }).click();
      await page.getByRole("menuitem", { name: "Écrire l’épisode" }).click();
      await until(() => page.locator(".episode-picker-label").filter({ hasText: "Ép. 2 · Tempête" }).count(), "le sélecteur ne montre pas l'épisode 2");
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("EXT. PORT – JOUR");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Les bateaux rentrent.");
      await h.wait(400);
      assert(!(await page.locator(".sp-editor").innerText()).includes("La lanterne tourne."), "le texte du pilote est dans l'épisode 2");
      // Retour au premier par la flèche : son texte est là, sans celui du deuxième.
      await page.getByRole("button", { name: "Épisode précédent" }).click();
      await until(async () => (await page.locator(".sp-editor").innerText()).includes("La lanterne tourne."), "le texte du pilote n'est pas revenu");
      assert(!(await page.locator(".sp-editor").innerText()).includes("Les bateaux rentrent."), "le texte de l'épisode 2 est dans le pilote");
      const f = await h.saved((f) => {
        const text = f["scenario.fountain"] ?? "";
        return /La lanterne tourne\./.test(text) && /Les bateaux rentrent\./.test(text) && (text.match(/\[\[cosmos:episode:/g) ?? []).length === 2 ? f : null;
      }, "les deux épisodes ne sont pas dans scenario.fountain");
      assert(!Object.keys(f).some((k) => k.startsWith("episodes/")), "un fichier par épisode a été écrit");
      const text = f["scenario.fountain"];
      assert(text.indexOf("Le signal") < text.indexOf("La lanterne tourne.") && text.indexOf("Tempête") < text.indexOf("Les bateaux rentrent."), "l'ordre du fichier est faux");
      // Relu après rechargement : tout le scénario s'ouvre, l'épisode 2 se retrouve.
      await h.reloadAndOpen();
      await h.view(4);
      await until(() => page.locator(".episode-picker-label").filter({ hasText: "Tout le scénario" }).count(), "le scénario entier ne s'ouvre pas après rechargement");
      await page.getByRole("button", { name: "Épisode suivant" }).click();
      await page.getByRole("button", { name: "Épisode suivant" }).click();
      await until(async () => (await page.locator(".sp-editor").innerText()).includes("Les bateaux rentrent."), "le texte de l'épisode 2 n'est pas relu");
    },
  },
  {
    name: "série sur le canevas : Organiser dessine saison › épisodes, une scène lâchée dans un épisode y passe (plan des épisodes, lot 2)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [heading, action] of [["INT. PHARE – NUIT", "La lanterne tourne."], ["EXT. PORT – JOUR", "Les bateaux rentrent."]]) {
        await page.keyboard.type(heading);
        await page.keyboard.press("Enter");
        await page.keyboard.type(action);
        await page.keyboard.press("Enter");
      }
      await h.wait(500);
      await h.view(2);
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      await until(() => page.getByRole("textbox", { name: "Titre de l’épisode 1" }).count(), "pas d'épisode 1");
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      await until(() => page.getByRole("textbox", { name: "Titre de l’épisode 2" }).count(), "pas d'épisode 2");
      await h.view(1);
      await page.getByRole("button", { name: "Organiser le canevas" }).first().click();
      const titles = () => page.locator(".frame-title").evaluateAll((els) => els.map((e) => e.value));
      await until(async () => {
        const list = await titles();
        return ["Saison 1", "Ép. 1", "Ép. 2"].every((t) => list.includes(t)) ? list : null;
      }, "« Organiser » n'a pas dessiné saison et épisodes");
      await h.wait(1000);
      // La scène du port, lâchée dans le cadre de l'épisode 2, y passe avec son texte.
      const id = await until(
        () => page.locator(".react-flow__node-card").evaluateAll((els) => els.find((e) => (e.querySelector(".card-title")?.value ?? "").includes("PORT"))?.dataset.id),
        "carte de la scène du port introuvable",
      );
      // On tient la carte par son en-tête, juste à droite de l'étiquette du type (le reste porte des boutons).
      const type = await h.node(id).locator(".card-type").boundingBox();
      const handle = type && { x: type.x + type.width + 6, y: type.y, width: 0, height: type.height };
      const frame = await page.locator(".react-flow__node-frame").filter({ has: page.locator(".frame.is-episode") }).evaluateAll((els) =>
        els.map((e) => ({ title: e.querySelector(".frame-title")?.value, box: e.getBoundingClientRect().toJSON() })),
      );
      const target = frame.find((f) => f.title === "Ép. 2");
      assert(handle && target, "cadre de l'épisode 2 introuvable");
      const tx = target.box.x + target.box.width / 2, ty = target.box.y + target.box.height / 2;
      await page.mouse.move(handle.x, handle.y + handle.height / 2);
      await page.mouse.down();
      for (let i = 1; i <= 15; i++) await page.mouse.move(handle.x + ((tx - handle.x - handle.width * 0.6) * i) / 15, handle.y + handle.height / 2 + ((ty - handle.y - handle.height / 2) * i) / 15);
      await page.mouse.up();
      await h.saved((f) => {
        const text = f["scenario.fountain"] ?? "";
        const ep2 = text.indexOf("[[cosmos:episode:", text.indexOf("[[cosmos:episode:") + 1);
        return ep2 > 0 && text.indexOf("EXT. PORT") > ep2 && text.indexOf("Les bateaux rentrent.") > ep2;
      }, "la scène lâchée n'est pas passée dans l'épisode 2 du Fountain");
      const frames = JSON.parse((await h.files())["cosmos.json"]).frames ?? [];
      assert(frames.some((f) => f.season) && frames.filter((f) => f.episode).length === 2, `cadres enregistrés : ${JSON.stringify(frames.map((f) => [f.title, f.season, f.episode]))}`);
    },
  },
  {
    name: "série, lot 3 : gabarit d'un épisode, rubrique Épisodes de la Bible, « Aller à » un épisode",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(500);
      await h.view(2);
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      await until(() => page.getByRole("textbox", { name: "Titre de l’épisode 1" }).count(), "pas d'épisode 1");
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      const second = page.getByRole("textbox", { name: "Titre de l’épisode 2" });
      await until(() => second.count(), "pas d'épisode 2");
      await second.fill("Tempête");
      await second.press("Enter");
      // Gabarit de l'épisode 2 seul : « Épisode de série ».
      await page.getByLabel("Structure de l’épisode").nth(1).selectOption("episode");
      await h.saved((f) => {
        const text = f["scenario.fountain"] ?? "";
        const ep2 = text.indexOf("Tempête [[cosmos:episode:");
        const beat = text.indexOf("### ");
        return ep2 > 0 && beat > ep2 && text.indexOf("[[cosmos:beat:") > ep2;
      }, "le gabarit n'est pas posé dans l'épisode 2 seul");
      // La Bible liste les épisodes, titres modifiables.
      await h.view(3);
      await page.locator(".bible-toc, nav").getByText("Épisodes", { exact: true }).first().click();
      await until(() => page.locator(".series-bible").getByRole("textbox", { name: "Titre de l’épisode 2" }).count(), "la rubrique Épisodes de la Bible ne montre pas l'épisode 2");
      assert((await page.locator(".series-bible").getByRole("textbox", { name: "Titre de l’épisode 2" }).inputValue()) === "Tempête", "le titre de l'épisode 2 n'est pas dans la Bible");
      // « Aller à » mène à l'épisode 2 dans la vue Scénario.
      await page.keyboard.press("Control+g");
      await page.keyboard.type("Tempête");
      await until(() => page.locator(".goto-kind").filter({ hasText: "Épisode" }).count(), "« Aller à » ne propose pas l'épisode");
      await page.keyboard.press("Enter");
      await until(() => page.locator(".episode-picker-label").filter({ hasText: "Ép. 2 · Tempête" }).count(), "« Aller à » n'a pas ouvert l'épisode 2");
      // Épisode encore vide : le curseur attend sous la première case, et la frappe commence un en-tête de scène.
      await h.wait(300);
      await page.keyboard.type("int. manoir - jour");
      await h.wait(400);
      await page.keyboard.press("Control+s");
      await h.saved((f) => /\[\[cosmos:beat:e_teaser\]\]\n\nINT\. MANOIR - JOUR/i.test(f["scenario.fountain"] ?? ""), "la frappe sous la première case n'a pas fait un en-tête de scène");
    },
  },
  {
    name: "ruban agrandi du Scénario : la vue ne remonte jamais sous la barre du haut",
    async run(h) {
      const { page } = h;
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…" }).click();
      const scenes = ["PHARE", "PORT", "LANDE", "MANOIR", "GARE", "CRIQUE"].map((p, i) => `INT. ${p} - NUIT\n\n= Scène ${i + 1}.\n\nUne action courte.\n\nINÈS\nBonjour.\n\nYANN\nBonsoir.`);
      await (await chooser).setFiles({ name: "Ruban.fountain", mimeType: "text/plain", buffer: Buffer.from(scenes.join("\n\n")) });
      await page.locator(".views").waitFor();
      await h.closeTour();
      await h.view(4);
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Agrandir le ruban" }).click();
      const board = page.locator(".frise-board.is-ribbon");
      await until(() => board.isVisible(), "le ruban agrandi n'apparaît pas");
      const pinned = () => page.evaluate(() => {
        const out = [];
        for (let el = document.querySelector(".screenplay"); el && el !== document.body; el = el.parentElement) if (el.scrollTop || el.scrollLeft) out.push(el.className);
        const box = document.querySelector(".frise-ribbon-box");
        if (box?.scrollTop) out.push(box.className);
        return out.join(" | ");
      });
      // La dernière scène : la colonne du texte ne peut pas la monter tout en haut, le navigateur faisait défiler la vue.
      await board.getByRole("button", { name: /^Scène 6 : / }).click();
      await h.wait(300);
      assert((await pinned()) === "", `la vue a défilé sous la barre du haut (${await pinned()})`);
      // Le ruban réduit à sa plus petite hauteur, puis le focus sur la dernière piste : seule la ligne défile.
      const splitter = page.getByRole("separator", { name: /Hauteur du ruban/ });
      await splitter.focus();
      for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowUp");
      await board.locator(".frise-lane-group-title button").last().focus();
      await h.wait(200);
      assert((await pinned()) === "", `un focus dans le ruban a fait défiler la vue (${await pinned()})`);
      // Aller au séquencier et revenir au Scénario.
      await h.view(2);
      await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).click();
      await page.locator(".frise-board.is-plan").getByRole("button", { name: /^Scène 2 : / }).click();
      await h.wait(200);
      await h.view(4);
      await until(() => board.isVisible(), "le ruban agrandi ne revient pas");
      await h.wait(400);
      assert((await pinned()) === "", `la vue a défilé au retour du séquencier (${await pinned()})`);
      // WebKit (app Mac) fait défiler les ancêtres coupés au focus de l'éditeur : quoi qui les fasse défiler, ils
      // reviennent en haut.
      await page.setViewportSize({ width: 1280, height: 520 });
      await splitter.focus();
      for (let i = 0; i < 40; i++) await page.keyboard.press("ArrowDown");
      await h.wait(200);
      await page.evaluate(() => {
        for (const sel of [".screenplay", ".frise-ribbon-box"]) {
          const el = document.querySelector(sel);
          if (el) el.scrollTop = 80;
        }
      });
      await h.wait(200);
      assert((await pinned()) === "", `la vue reste défilée sous la barre du haut (${await pinned()})`);
      const ruler = await board.locator(".frise-ruler").evaluate((el) => {
        const r = el.getBoundingClientRect();
        const bar = document.querySelector(".topbar")?.getBoundingClientRect();
        return r.top >= (bar?.bottom ?? 0) - 1;
      });
      assert(ruler, "la règle du ruban est cachée sous la barre du haut");
    },
  },
  {
    name: "import Fountain (#169) : synopsis en trop changés en notes, « Cacher les notes »",
    async run(h) {
      const { page } = h;
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…" }).click();
      const source = "INT. PHARE - NUIT\n\n= Inès monte à la lanterne.\n\n= Elle trouve le cahier.\n\nLa lampe est froide.\n\n= Le cahier parle d'elle.\n\nElle lit à voix haute.";
      await (await chooser).setFiles({ name: "Le Phare.fountain", mimeType: "text/plain", buffer: Buffer.from(source) });
      await page.locator(".views").waitFor();
      await h.closeTour();
      await until(() => page.getByRole("status").filter({ hasText: "2 synopsis en trop changés en notes" }).count(), "le message de l'import ne dit pas les notes");
      await h.saved((f) => /= Inès monte à la lanterne\.\s+\[\[Elle trouve le cahier\.\]\]\s+La lampe est froide\.\s+\[\[Le cahier parle d'elle\.\]\]/.test(f["scenario.fountain"] ?? ""), "les synopsis en trop ne sont pas devenus des notes à leur place");
      await h.view(4);
      const notes = page.locator('.sp-editor .sp-preserved[data-preserved="note"]');
      await until(async () => (await notes.count()) === 2 && (await notes.first().isVisible()), "les notes ne sont pas montrées dans la feuille");
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Cacher les notes" }).click();
      await until(async () => !(await notes.first().isVisible()), "les notes restent visibles");
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Afficher les notes" }).click();
      await until(() => notes.first().isVisible(), "les notes ne reviennent pas");
    },
  },
  {
    name: "séquencier : relâcher un glisser natif sur la scène qui défile sous le pointeur",
    async run(h) {
      const { page } = h;
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…" }).click();
      const scenes = Array.from({ length: 19 }, (_, i) => `INT. ATELIER ${i + 1} - JOUR\n\nUne lettre arrive.`);
      await (await chooser).setFiles({ name: "Lettres.fountain", mimeType: "text/plain", buffer: Buffer.from(scenes.join("\n\n")) });
      await page.locator(".views").waitFor();
      await h.closeTour();
      await h.view(2);
      const pane = page.locator(".sequencer");
      const rows = pane.locator(".sq-scene");
      const source = await rows.first().locator(".sq-title").boundingBox();
      const edge = await pane.boundingBox();
      const x = edge.x + edge.width / 2, y = edge.y + edge.height - 32;
      assert((await rows.nth(18).boundingBox()).y > y, "la cible devrait être hors écran");
      await page.mouse.move(source.x + 8, source.y + 5);
      await page.mouse.down();
      await page.mouse.move(x, y, { steps: 16 });
      // À la fin de la liste, la cible reste sous la souris même sur un navigateur lent.
      await until(() => pane.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight <= 1), "la liste ne défile pas jusqu’à la dernière scène");
      assert(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-reorder-index]")?.getAttribute("data-reorder-index") === "18", { x, y }), "la dernière scène n’est pas sous le pointeur");
      await page.mouse.up();
      await until(async () => (await rows.nth(18).locator(".sq-title").innerText()).includes("ATELIER 1 - JOUR"), "le dépôt a utilisé l’ancienne ligne sous le pointeur");
    },
  },
  {
    name: "séquencier en fiches : déposer une scène sur une section conserve son bloc Fountain",
    async run(h) {
      const { page } = h;
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…" }).click();
      const source = "# Acte I\n\nINT. PHARE - NUIT\n\n= La veille.\n\nLa lanterne tourne.\n\nINÈS\nJe vois le bateau.\n\n# Acte II\n\nINT. QUAI - JOUR\n\nLa foule attend.";
      await (await chooser).setFiles({ name: "Le Phare.fountain", mimeType: "text/plain", buffer: Buffer.from(source) });
      await page.locator(".views").waitFor();
      await h.closeTour();
      await h.view(2);
      await page.getByRole("button", { name: "Fiches", exact: true }).click();

      await h.saved((files) => files["scenario.fountain"]?.includes("La foule attend."), "le scénario importé n'est pas enregistré");
      const original = (await h.files())["scenario.fountain"];
      const expected = original.replace(/(INT\. PHARE[\s\S]*?)(# Acte II[\s\S]*?)(?=INT\. QUAI)/, "$2$1");
      assert(expected !== original, "les deux sections du scénario manquent");
      const cards = page.locator(".sq-list.is-cards");
      const grip = cards.locator(".sq-scene").filter({ hasText: "INT. PHARE" }).locator(".reorder-handle");
      // Les sections importées sont des parties de la structure (1.48) : leur titre est un champ, pris par son rang.
      const section = cards.locator(".sq-section").nth(1);
      const from = await grip.boundingBox();
      const to = await section.boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      await page.mouse.up();
      await h.saved((files) => files["scenario.fountain"] === expected, "le déplacement n'a pas conservé tout le bloc de scène et ses repères");
    },
  },
  {
    name: "gabarit posé dans le séquencier : la vue Scénario attend sous la première case, et la frappe y fait un en-tête",
    async run(h) {
      const { page } = h;
      await h.create("Le Manoir", "scenario");
      await h.view(2);
      await page.locator(".plan-template select").first().selectOption("episode");
      await h.wait(300);
      await h.view(4);
      await h.wait(300);
      await page.keyboard.type("int. manoir - jour");
      await h.wait(400);
      await page.keyboard.press("Control+s");
      await h.saved((f) => /\[\[cosmos:beat:e_teaser\]\]\n\nINT\. MANOIR - JOUR/i.test(f["scenario.fountain"] ?? ""), "la frappe sous la première case n'a pas fait un en-tête de scène");
    },
  },
  {
    name: "séquencier : « Nouvelle scène… » au bout d'une case, et l'aide de la case dans son cadre du canevas",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(2);
      await page.locator(".plan-template select").first().selectOption("troisActes");
      await h.wait(300);
      const field = page.getByRole("textbox", { name: /^Nouvelle scène dans/ });
      await until(() => field.count(), "pas de champ « Nouvelle scène » dans les cases du séquencier");
      await field.nth(1).fill("INT. PHARE - NUIT");
      await field.nth(1).press("Enter");
      await until(() => page.locator(".sq-scene").filter({ hasText: "INT. PHARE - NUIT" }).count(), "la scène ajoutée n'est pas dans le séquencier");
      await page.keyboard.press("Control+s");
      await h.saved((f) => /\[\[cosmos:beat:[a-z_]+\]\][\s\S]*\[\[cosmos:beat:[a-z_]+\]\]\n\n(?:=[^\n]*\n\n)?INT\. PHARE - NUIT/.test(f["scenario.fountain"] ?? ""), "la scène n'est pas sous la deuxième case du gabarit");
      await h.view(1);
      await page.locator(".plan-organize, .canvas-dock button").filter({ hasText: "Organiser" }).first().click();
      await h.wait(600);
      await until(() => page.locator(".frame-hint").count(), "les cadres des cases n'ont pas leur description");
    },
  },
  {
    name: "séquencier : un gabarit de l'auteur garde son nom et les descriptions de ses cases (séquencier et canevas)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(2);
      const select = page.locator(".plan-template select").first();
      await select.waitFor();
      const chooser = page.waitForEvent("filechooser");
      await select.selectOption("__import");
      const md = "# Deux temps\n\n## Avant\n\nLe monde tel qu’il est\n\n## Après\n\nLe monde changé\n";
      await (await chooser).setFiles({ name: "deux.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      const dialog = page.locator("dialog[open]");
      await dialog.getByRole("button", { name: "Utiliser dans ce projet" }).click();
      await until(() => page.locator(".sq-section-hint").filter({ hasText: "Le monde tel qu’il est" }).count(), "la description de la case n'est pas dans le séquencier");
      await until(async () => (await select.locator("option:checked").textContent())?.trim() === "Deux temps", "le menu ne montre pas le nom du gabarit");
      const field = page.getByRole("textbox", { name: /^Nouvelle scène dans/ }).first();
      await field.fill("INT. PHARE - NUIT");
      await field.press("Enter");
      await page.keyboard.press("Control+s");
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").plan?.scriptBeats?.u1?.hint === "Le monde tel qu’il est", "les descriptions ne sont pas enregistrées");
      await h.view(1);
      await page.locator(".canvas-dock button").filter({ hasText: "Organiser" }).first().click();
      await until(() => page.locator(".frame-hint").filter({ hasText: "Le monde changé" }).count(), "le cadre de la case n'a pas sa description");
    },
  },
  {
    name: "longueur des scènes en huitièmes de page : liste des scènes et séquencier (#44)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("int. phare - nuit");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(600);
      await until(() => page.locator(".sp-scene-list .sp-towrite").filter({ hasText: "1/8" }).count(), "la liste des scènes ne donne pas la longueur en huitièmes");
      await h.view(2);
      await until(() => page.locator(".sq-length").filter({ hasText: "1/8 p." }).count(), "le séquencier ne donne pas la longueur en huitièmes");
      assert(await page.locator(".sq-length .sr-only").filter({ hasText: "1 huitième de page" }).count(), "la longueur n'est pas lue en toutes lettres");
    },
  },
  {
    name: "personnage muet : relevé dans « Vérifier » et dans les Statistiques (« Sans réplique »), carte créée d'un clic (#47)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("int. phare - nuit");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Le GARDIEN monte sans un mot. Un coup de feu : BANG !");
      await h.wait(600);
      await page.locator(".side-tabs").getByRole("button", { name: /^Vérifier/ }).click();
      const item = page.locator(".review-group", { hasText: "Personnage muet sans carte" }).locator(".review-item");
      await until(async () => (await item.count()) === 1, "« Vérifier » ne relève pas le personnage muet");
      assert(((await item.innerText()) ?? "").includes("GARDIEN"), "le muet relevé n'est pas GARDIEN");
      // Les Statistiques le montrent sans réplique.
      await page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Statistiques" }).click();
      const silent = page.locator(".char-stats-silent");
      await until(() => silent.isVisible(), "pas de partie « Sans réplique » dans les Statistiques");
      assert((await silent.innerText()).includes("GARDIEN"), "GARDIEN n'est pas dans « Sans réplique »");
      assert(!(await silent.innerText()).includes("BANG"), "un bruit est pris pour un personnage");
      await silent.getByRole("button", { name: "Créer la carte de GARDIEN" }).click();
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("cartes/") && /type: personnage/.test(v) && /title: "Gardien"/.test(v)), "la carte du muet n'a pas été créée");
    },
  },
  {
    name: "scène omise : pages verrouillées, « OMIS » garde sa place et son numéro, la scène revient de la corbeille (#46)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      for (const [heading, action] of [["int. phare - nuit", "La lanterne tourne."], ["ext. côte - jour", "Yann attend sur la jetée."], ["int. cuisine - nuit", "Le café brûle."]]) {
        await page.keyboard.type(heading);
        await page.keyboard.press("Enter");
        await page.keyboard.type(action);
        await page.keyboard.press("Enter");
      }
      await h.wait(600);
      const more = page.locator(".sp-bar").getByRole("button", { name: "Plus d’actions" });
      // Sans pages verrouillées, pas d'« Omettre ».
      await more.click();
      assert((await page.getByRole("menuitem", { name: "Omettre la scène" }).count()) === 0, "« Omettre la scène » est proposé sans pages verrouillées");
      await page.getByRole("menuitem", { name: "Révisions…" }).click();
      await page.getByRole("button", { name: "Verrouiller les pages" }).click();
      await page.keyboard.press("Escape");
      await h.wait(300);
      // La deuxième scène : on y va par la liste des scènes, puis on l'omet.
      await page.locator(".sp-scene-list button").filter({ hasText: "EXT. CÔTE - JOUR" }).click();
      await h.wait(300);
      await more.click();
      await page.getByRole("menuitem", { name: "Omettre la scène" }).click();
      await until(() => page.locator(".sp-scene-omitted").filter({ hasText: "2. OMIS" }).count(), "la liste des scènes ne montre pas « 2. OMIS »");
      await h.saved((f) => /\.OMIS \[\[cosmos:omitted:[A-Za-z0-9_-]+\]\] #2#/.test(f["scenario.fountain"] ?? "") && !(f["scenario.fountain"] ?? "").includes("Yann attend"), "le fichier n'a pas l'en-tête omis numéroté");
      await h.saved((f) => Object.keys(f).some((k) => k.startsWith("corbeille/") && f[k].includes("Yann attend")), "la scène n'est pas partie à la corbeille avec sa carte");
      // Le séquencier la garde à sa place, en grisé.
      await h.view(2);
      await until(() => page.locator(".sq-scene.is-omitted").filter({ hasText: "2. OMIS" }).count(), "le séquencier ne montre pas la scène omise");
      // Remise depuis la corbeille : le texte reprend la place de « OMIS », avec son numéro.
      await page.locator(".trash-notice").getByRole("button", { name: "Voir la corbeille" }).click();
      await page.getByRole("button", { name: /^Remettre/ }).first().click();
      await h.saved((f) => /EXT\. CÔTE - JOUR \[\[cosmos:[A-Za-z0-9_-]+\]\] #2#\n\nYann attend sur la jetée\.\n\nINT\. CUISINE/.test(f["scenario.fountain"] ?? "") && !(f["scenario.fountain"] ?? "").includes("OMIS"), "la scène remise n'a pas repris sa place");
    },
  },
  {
    name: "série en deux saisons : la scène de la saison 2 dans son cadre, liste groupée par saison et épisode, titres des cadres entiers",
    async run(h) {
      const { page } = h;
      await h.create("Odyssée", "scenario");
      await h.view(2);
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      const e1 = page.getByRole("textbox", { name: "Titre de l’épisode 1" });
      await until(() => e1.count(), "pas d'épisode 1");
      await e1.fill("Le départ");
      await e1.press("Enter");
      await page.locator(".sq-episode-template select").first().selectOption("episode");
      await page.getByRole("button", { name: "+ Nouvelle saison" }).click();
      await page.getByRole("button", { name: "+ Nouvel épisode" }).click();
      await h.wait(300);
      // Écrire dans l'épisode 1 : le curseur attend sous « Pré-générique ».
      await page.getByRole("button", { name: "Actions de « Ép. 1 · Le départ »" }).click();
      await page.getByRole("menuitem", { name: "Écrire l’épisode" }).click();
      await until(() => page.locator(".sp-editor .ProseMirror-gapcursor").count(), "pas de curseur sous la première case");
      assert((await page.locator('.sp-preserved[data-series="beat"]').count()) === 6, "les cases ne sont pas marquées comme cases");
      await page.keyboard.type("int. navette spatiale - nuit");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Le vaisseau dérive.");
      await h.wait(400);
      // L'épisode de la saison 2, même en-tête.
      await page.getByRole("button", { name: "Épisode suivant" }).click();
      await h.wait(400);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("int. navette spatiale - nuit");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Rien ne bouge.");
      await h.wait(400);
      // Tout le scénario : la liste des scènes reprend saisons et épisodes, le ruban des cases n'y est pas.
      await page.locator(".episode-picker-menu").click();
      await page.getByRole("menuitem", { name: "Tout le scénario" }).click();
      await until(async () => (await page.locator(".sp-scene-group.is-season").count()) === 2, "la liste des scènes n'a pas ses deux saisons");
      assert((await page.locator(".sp-scene-group.is-episode").count()) === 2, "la liste des scènes n'a pas ses deux épisodes");
      assert((await page.locator(".sp-center nav.ribbon").count()) === 0, "le ruban des cases mêle les épisodes de toute la série");
      assert((await page.locator('.sp-preserved[data-series="episode"]').count()) === 2, "les sections d'épisode ne sont pas marquées");
      // Canevas : chaque scène dans le cadre de son épisode.
      await h.view(1);
      await h.wait(800);
      const placed = await until(
        () =>
          page.evaluate(() => {
            const frames = [...document.querySelectorAll(".react-flow__node-frame")].map((n) => ({ title: n.querySelector(".frame-title")?.value ?? "", r: n.getBoundingClientRect() }));
            const scenes = [...document.querySelectorAll(".react-flow__node-card")].filter((n) => n.querySelector(".card.type-scene")).map((n) => ({ text: n.textContent ?? "", r: n.getBoundingClientRect() }));
            const holder = (sc) => frames.filter((f) => sc.r.left >= f.r.left && sc.r.right <= f.r.right + 1 && sc.r.top >= f.r.top && sc.r.bottom <= f.r.bottom + 1).map((f) => f.title);
            const a = scenes.find((x) => x.text.includes("Le vaisseau dérive."));
            const b = scenes.find((x) => x.text.includes("Rien ne bouge."));
            if (!a || !b) return null;
            const ha = holder(a);
            const hb = holder(b);
            return ha.includes("Pré-générique") && ha.includes("Saison 1") && hb.includes("Ép. 1") && hb.includes("Saison 2") ? { ha, hb } : null;
          }),
        "une scène n'est pas tout entière dans le cadre de son épisode",
      );
      assert(placed, "scènes mal rangées");
      // Titres des cadres, de près : la copie au premier plan n'est jamais coupée.
      for (let i = 0; i < 4; i++) {
        await page.locator(".react-flow__controls-zoomin").click();
        await h.wait(200);
      }
      await h.wait(400);
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll(".frame-label.is-near .frame-near-title")].filter((el) => el.scrollWidth > el.clientWidth + 0.5).map((el) => el.textContent),
      );
      assert(cut.length === 0, `titres de cadre coupés : ${cut.join(", ")}`);
    },
  },
  {
    name: "Bible : une fiche Lieu créée dans la Bible a sa carte sur le canevas",
    async run(h) {
      const { page } = h;
      await h.create("Bible");
      await h.view(3);
      // La rubrique Lieux par le sommaire, puis son bouton de création.
      await page.locator(".bible-toc, nav").getByText("Lieux", { exact: true }).first().click();
      await page.getByRole("button", { name: "Nouvelle fiche : Lieu" }).first().click();
      const title = page.locator(".bible-main textarea:focus, .bible textarea:focus");
      await until(() => title.count(), "le titre de la nouvelle fiche n'a pas le focus");
      await page.keyboard.type("Le phare d’Ar-Men");
      await page.keyboard.press("Enter");
      await h.view(1);
      const cards = await until(async () => {
        const list = await h.cardList();
        return list.length ? list : null;
      }, "pas de carte sur le canevas");
      assert(cards.length === 1 && cards[0].type === "lieu" && cards[0].title === "Le phare d’Ar-Men", `carte : ${JSON.stringify(cards)}`);
    },
  },
  {
    name: "recherche : Ctrl+F trouve une carte et la met en avant, Échap ferme",
    async run(h) {
      const { page } = h;
      await h.create("Recherche");
      await h.newCard("Inès Morvan");
      const yann = await h.newCard("Yann Le Goff");
      await h.pane();
      await page.keyboard.press("Control+f");
      const field = page.getByRole("combobox", { name: "Rechercher une carte" });
      await until(() => field.evaluate((el) => el === document.activeElement), "Ctrl+F n'ouvre pas la recherche");
      await page.keyboard.type("goff");
      const results = page.getByRole("listbox", { name: "Cartes trouvées" }).getByRole("option");
      await until(async () => (await results.count()) === 1, "la recherche ne trouve pas une seule carte");
      assert((await results.first().innerText()).includes("Yann Le Goff"), "mauvaise carte trouvée");
      await page.keyboard.press("Enter");
      await until(() => page.locator(`.react-flow__node[data-id="${yann}"].is-spotlit, .react-flow__node[data-id="${yann}"] .is-spotlit`).count(), "la carte trouvée n'est pas mise en avant");
      await page.keyboard.press("Control+f");
      await until(() => field.isVisible(), "Ctrl+F ne rouvre pas la recherche");
      await page.keyboard.press("Escape");
      await until(async () => (await field.count()) === 0 || !(await field.isVisible()), "Échap ne ferme pas la recherche");
    },
  },
  {
    name: "IA : du vrac aux cartes, propositions cochées, création en une étape, Ctrl+Z",
    async run(h) {
      const { page } = h;
      // Un service branché (Claude) et une réponse fabriquée : rien ne sort vers Internet.
      await page.addInitScript(() => localStorage.setItem("cosmos:reglages", JSON.stringify({ ai: { provider: "anthropic", keys: { anthropic: "sk-test" }, models: {}, urls: {} } })));
      let asked = null;
      await page.route("https://api.anthropic.com/**", async (route) => {
        asked = JSON.parse(route.request().postData() ?? "{}");
        const text = JSON.parse(asked.messages[0].content).text;
        const yann = JSON.parse(asked.messages[0].content).existing[0]?.id;
        const cards = [
          { key: "n1", type: "personnage", title: "Inès Morvan", text: "Inès Morvan, gardienne remplaçante, ne supporte pas le silence." },
          { key: "n2", type: "lieu", title: "Le phare de Kerbrat", text: "Le phare de Kerbrat : une tour blanche battue par le vent." },
          { key: "n3", type: "question", title: "La lanterne", text: "Qui a éteint la lanterne ?" },
          { key: "n4", type: "idee", title: "Inventée", text: "Une phrase que l'auteur n'a jamais écrite." },
        ];
        const links = [{ from: "n1", to: "n2", label: "garde" }, { from: "n3", to: "n1" }, { from: "n1", to: yann, label: "remplace" }];
        if (!text.includes("Kerbrat")) throw new Error("texte absent de la requête");
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ cards, links }) }] }) });
      });
      await h.create("Vrac");
      await h.newCard("Yann Le Goff");
      await h.pane();
      await page.getByRole("button", { name: "IA", exact: true }).click();
      await page.getByRole("button", { name: "Du vrac aux cartes…" }).click();
      const field = page.getByRole("textbox", { name: "Texte à découper en cartes" });
      await field.fill("Inès Morvan, gardienne remplaçante, ne supporte pas le silence.\nLe phare de Kerbrat : une tour blanche battue par le vent.\nQui a éteint la lanterne ?");
      await page.getByRole("button", { name: "Découper en cartes" }).click();
      await until(() => page.getByText("Cartes proposées · 3").isVisible(), "les propositions n'apparaissent pas");
      assert(asked?.max_tokens > 1500, "limite de longueur trop courte");
      await until(() => page.getByText(/Passages écartés.*1/).isVisible(), "le passage inventé n'est pas signalé comme écarté");
      // Décocher la Question retire son fil.
      await page.getByRole("checkbox", { name: "Garder la carte « La lanterne »" }).uncheck();
      await until(() => page.getByText("Fils proposés · 2").isVisible(), "le fil de la carte décochée reste proposé");
      const before = await h.cards().count();
      await page.getByRole("button", { name: "Créer les cartes · 2" }).click();
      await until(async () => (await h.cards().count()) === before + 2, "les cartes ne sont pas créées");
      const list = await h.cardList();
      assert(list.some((c) => c.type === "personnage" && c.title === "Inès Morvan") && list.some((c) => c.type === "lieu" && c.title === "Le phare de Kerbrat"), `cartes : ${JSON.stringify(list)}`);
      await until(async () => (await h.edges().count()) === 2, "les deux fils ne sont pas tirés");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => (await h.cards().count()) === before && (await h.edges().count()) === 0, "Ctrl+Z ne retire pas tout en une fois");
    },
  },
  {
    name: "IA locale : la recherche par le sens trouve le passage sans le mot cherché, et y mène",
    async run(h) {
      const { page } = h;
      // Ollama simulé : rien ne part ailleurs que vers « localhost:11434 », intercepté ici.
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "ollama", keys: {}, models: { ollama: "llama3" }, urls: {}, embedModels: { ollama: "nomic-embed-text" } } }));
      });
      const sent = [];
      // Vecteurs fabriqués : un axe pour le courrier, un pour la mer, un pour le reste.
      const vec = (s) => (/lettre|enveloppe|courrier/i.test(s) ? [1, 0.05, 0] : /mer|tempête/i.test(s) ? [0, 1, 0.05] : [0.05, 0, 1]);
      await page.route("http://localhost:11434/**", async (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        if (req.url().endsWith("/api/tags")) return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ models: [{ name: "llama3" }, { name: "nomic-embed-text" }] }) });
        if (!req.url().endsWith("/api/embed")) return route.fulfill({ status: 404, headers: cors, body: "{}" });
        const body = JSON.parse(req.postData() ?? "{}");
        sent.push(body);
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ model: body.model, embeddings: body.input.map(vec) }) });
      });
      await h.create("Par le sens");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("La nuit au phare");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      // Deux paragraphes ordinaires (plus de 160 caractères) : deux passages, chacun son endroit exact.
      await page.keyboard.type("La mer grondait sous le phare depuis le début de la nuit, et les vagues montaient si haut qu'elles venaient frapper les vitres de la lanterne, là-haut, où rien ne bougeait.");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Inès trouva une enveloppe glissée sous la porte, sans timbre ni adresse, avec seulement son prénom écrit à l'encre bleue d'une main qui tremblait un peu.");
      await h.wait(900);
      // La recherche suit la vue (#85) : depuis le Manuscrit, les passages du texte, et on y reste.
      await page.keyboard.press("Control+f");
      await page.getByRole("button", { name: "Par le sens" }).click();
      const field = page.getByRole("combobox", { name: "Rechercher dans le texte" });
      await field.fill("Où ai-je parlé du courrier ?");
      await field.press("Enter");
      const results = page.getByRole("listbox", { name: "Passages trouvés" }).getByRole("option");
      await until(async () => (await results.count()) > 0, "la recherche par le sens ne rend rien");
      assert((await results.first().innerText()).includes("enveloppe"), `premier passage : ${await results.first().innerText()}`);
      assert(sent.every((b) => b.model === "nomic-embed-text"), "le modèle d'embedding n'est pas celui des Réglages");
      assert(sent.some((b) => b.input.some((t) => t.startsWith("search_document: ") && t.includes("enveloppe"))), "le texte du manuscrit n'a pas été lu");
      assert(sent.some((b) => b.input.length === 1 && b.input[0] === "search_query: Où ai-je parlé du courrier ?"), "la question n'a pas été envoyée");
      // Une seconde recherche ne relit pas le projet : seulement la question.
      const before = sent.length;
      await field.fill("La tempête");
      await field.press("Enter");
      await until(async () => (await results.count()) > 0 && (await results.first().innerText()).includes("grondait"), "la seconde recherche ne trouve pas la mer");
      assert(sent.length === before + 1, `le projet a été relu (${sent.length - before} requêtes)`);
      await field.fill("Où ai-je parlé du courrier ?");
      await field.press("Enter");
      await until(async () => (await results.first().innerText()).includes("enveloppe"), "la troisième recherche ne trouve pas l'enveloppe");
      await field.press("Enter");
      await until(() => page.evaluate(() => getSelection()?.toString().startsWith("Inès trouva une enveloppe")), "le passage n'est pas sélectionné dans le manuscrit");
    },
  },
  {
    name: "IA : trouver les personnages du texte (#172), proposition citée, fiche créée et reliée, Ctrl+Z",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => localStorage.setItem("cosmos:reglages", JSON.stringify({ ai: { provider: "anthropic", keys: { anthropic: "sk-test" }, models: {}, urls: {} } })));
      let asked = null;
      await page.route("https://api.anthropic.com/**", async (route) => {
        asked = JSON.parse(route.request().postData() ?? "{}");
        const { excerpts } = JSON.parse(asked.messages[0].content);
        if (!excerpts.includes("Inès Morvan")) throw new Error("texte absent de la requête");
        const characters = [
          { name: "Inès Morvan", variants: ["Inès", "Ninou"], scenes: [{ ref: "s1", speaks: true }], quote: "Inès Morvan pousse la porte du phare", facts: [{ field: "age", value: "34 ans", quote: "Elle a trente-quatre ans" }] },
          // Personnage inventé : écarté par la relecture.
          { name: "Paul", quote: "Paul arrive au phare en bateau" },
        ];
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ characters }) }] }) });
      });
      await h.create("Personnages");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le phare");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Inès Morvan pousse la porte du phare. Elle a trente-quatre ans.");
      await h.wait(400);
      await page.getByRole("button", { name: "IA", exact: true }).click();
      await page.getByRole("button", { name: "Trouver les personnages du texte…" }).click();
      await page.getByRole("button", { name: "Lancer la lecture" }).click();
      const row = page.locator(".cast-item", { hasText: "Nouveau personnage" });
      await until(() => row.isVisible(), "le personnage proposé n'apparaît pas");
      assert((await page.locator(".cast-item").count()) === 1, "le personnage inventé est proposé");
      await until(() => page.getByText(/Propositions écartées.*1/).isVisible(), "le personnage inventé n'est pas signalé comme écarté");
      assert(!(await page.getByRole("checkbox", { name: "Ajouter « Ninou » aux surnoms" }).count()), "un nom absent du texte est proposé");
      assert(await page.getByRole("checkbox", { name: "Relier à la scène « Le phare »" }).isChecked(), "la scène où il parle n'est pas cochée");
      await row.getByRole("button", { name: "Créer la fiche" }).click();
      await until(() => page.getByText("Ajouté à la Bible : Inès Morvan").isVisible(), "la fiche n'est pas annoncée");
      await page.getByRole("button", { name: "Fermer" }).click();
      await h.view(1);
      await until(async () => (await h.cardList()).some((c) => c.type === "personnage" && c.title === "Inès Morvan"), "la fiche n'est pas créée");
      await until(async () => (await h.edges().count()) === 1, "la fiche n'est pas reliée à la scène");
      await h.saved((f) => Object.values(f).some((v) => v.includes('title: "Inès Morvan"') && v.includes('"age":"34 ans"') && !v.includes("surnoms")), "la fiche n'est pas enregistrée avec ses faits (sans le prénom en surnom)");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => !(await h.cardList()).some((c) => c.type === "personnage") && (await h.edges().count()) === 0, "Ctrl+Z ne retire pas tout en une fois");
    },
  },
  {
    name: "IA : ranger les fils, fil proposé avec son passage, tiré sur le canevas, Ctrl+Z",
    async run(h) {
      const { page } = h;
      // Un service branché (Claude) et une réponse fabriquée : rien ne sort vers Internet.
      await page.addInitScript(() => localStorage.setItem("cosmos:reglages", JSON.stringify({ ai: { provider: "anthropic", keys: { anthropic: "sk-test" }, models: {}, urls: {} } })));
      let asked = null;
      await page.route("https://api.anthropic.com/**", async (route) => {
        asked = JSON.parse(route.request().postData() ?? "{}");
        const { cards } = JSON.parse(asked.messages[0].content);
        const id = (title) => cards.find((c) => c.title === title)?.id;
        const items = [
          { from: id("Inès Morvan"), to: id("Le phare de Kerbrat"), label: "travaille à", quote: "Inès travaille au phare de Kerbrat" },
          // Passage inventé : écarté par la relecture.
          { from: id("Yann"), to: id("Inès Morvan"), label: "frère de", quote: "Yann est le frère aîné d'Inès" },
        ];
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ items }) }] }) });
      });
      await h.create("Fils");
      await h.newCard("Inès Morvan");
      await page.keyboard.press("Enter");
      await h.wait(200);
      await page.keyboard.type("Inès travaille au phare de Kerbrat depuis l'hiver.");
      await h.newCard("Le phare de Kerbrat");
      await h.newCard("Yann");
      await h.pane();
      await page.getByRole("button", { name: "IA", exact: true }).click();
      await page.getByRole("button", { name: "Ranger les fils" }).click();
      const quote = page.locator(".ai-quote", { hasText: "Inès travaille au phare de Kerbrat" });
      await until(() => quote.isVisible(), "le fil proposé et son passage n'apparaissent pas");
      assert(asked?.max_tokens > 0, "pas de limite de longueur");
      await until(() => page.getByText(/Une proposition écartée/).isVisible(), "le passage inventé n'est pas signalé comme écarté");
      assert((await h.edges().count()) === 0, "un fil est tiré avant le clic de l'auteur");
      await page.getByRole("button", { name: "Tirer ce fil" }).click();
      await until(async () => (await h.edges().count()) === 1, "le fil n'est pas tiré sur le canevas");
      await until(() => page.locator(".react-flow__edgelabel-renderer, .react-flow").getByText("travaille à", { exact: true }).first().isVisible(), "l'étiquette du fil n'est pas affichée");
      await page.keyboard.press("Escape");
      await h.pane();
      await page.keyboard.press("Control+z");
      await until(async () => (await h.edges().count()) === 0, "Ctrl+Z ne retire pas le fil");
    },
  },
  {
    name: "Insérer une idée dans une scène (#240) : depuis le canevas (fin, Annuler) et au curseur du Manuscrit",
    async run(h) {
      const { page } = h;
      await h.create("Insertion");
      // Une scène, puis une idée écrite.
      for (const [type, title] of [["Scène", "Arrivée"], ["Idée", "Réplique"]]) {
        await page.locator(".add-card-main").click();
        await page.getByRole("menuitem", { name: new RegExp(`^${type}`) }).click();
        await until(() => page.evaluate(() => document.activeElement?.classList.contains("card-title") && !document.activeElement.value), `le titre de la carte ${type} n'a pas le focus`);
        await page.keyboard.type(title);
        if (type === "Idée") {
          await page.keyboard.press("Enter");
          await page.keyboard.type("Qui est là ?");
        }
        await page.keyboard.press("Escape");
        await h.pane();
      }
      const fragment = page.locator(".react-flow__node-card", { has: page.locator(".card.type-idee") });
      await until(() => fragment.count().then((n) => n === 1), "pas de carte Idée sur le canevas");
      await h.saved((f) => Object.values(f).some((v) => typeof v === "string" && v.includes("type: idee") && v.includes("Qui est là")), "l'idée n'est pas enregistrée");
      // Menu ⋯ de l’idée, puis la scène.
      await fragment.getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Insérer dans une scène…" }).click();
      const option = page.getByRole("option", { name: /Arrivée/ });
      await until(() => option.isVisible(), "la fenêtre ne propose pas la scène");
      await option.locator("button").click();
      await until(() => page.getByRole("status").filter({ hasText: "Inséré dans" }).count(), "pas de message « Inséré dans »");
      await until(() => fragment.count().then((n) => n === 0), "la carte Idée est encore sur le canevas");
      await h.saved(
        (f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && String(v).includes("Qui est là")) && Object.keys(f).some((k) => k.startsWith("corbeille/")),
        "le texte n'est pas dans la scène, ou la carte n'est pas à la corbeille",
      );
      // Annuler remet la carte.
      await page.getByRole("status").getByRole("button", { name: "Annuler" }).click();
      await until(() => fragment.count().then((n) => n === 1), "Annuler ne remet pas la carte Idée");
      await h.pane();
      // Dans le Manuscrit : « Insérer une idée ici… » met le texte du fragment au curseur.
      await h.view(4);
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Elle entre. Puis elle repart.");
      for (let i = 0; i < "Puis elle repart.".length; i++) await page.keyboard.press("ArrowLeft");
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Insérer une idée ici…" }).click();
      const card = page.getByRole("option", { name: /Réplique/ });
      await until(() => card.isVisible(), "la fenêtre ne propose pas l'idée");
      await card.locator("button").click();
      await h.saved((f) => {
        const text = Object.entries(f).find(([k]) => k.startsWith("manuscrit/"))?.[1] ?? "";
        return text.indexOf("Elle entre.") >= 0 && text.indexOf("Qui est là") > text.indexOf("Elle entre.") && text.indexOf("Qui est là") < text.indexOf("Puis elle repart.");
      }, "le texte du fragment n'est pas au curseur");
      // « Annuler » retire le texte de la scène, à l'écran comme dans le fichier.
      await page.locator(".trash-notice").getByRole("button", { name: "Annuler" }).click();
      await until(() => editor.getByText("Qui est là", { exact: false }).count().then((n) => n === 0), "Annuler laisse le texte du fragment à l'écran");
      await h.saved((f) => !Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && String(v).includes("Qui est là")), "Annuler laisse le texte du fragment dans le fichier");
      await h.view(1);
      await until(() => fragment.count().then((n) => n === 1), "Annuler ne remet pas la carte Idée");
      // Et de nouveau, pour de bon.
      await h.view(4);
      await editor.getByText("Elle entre.", { exact: false }).click();
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Insérer une idée ici…" }).click();
      await until(() => card.isVisible(), "la fenêtre ne repropose pas l'idée");
      await card.locator("button").click();
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && String(v).includes("Qui est là")), "le texte du fragment n'est pas revenu");
      await h.view(1);
      await until(() => fragment.count().then((n) => n === 0), "après l'insertion au curseur, la carte Idée est encore sur le canevas");
    },
  },
  {
    name: "Ordre des intrigues du projet (#158) : flèches de la Bible, rang enregistré, annulable",
    async run(h) {
      const { page } = h;
      await h.create("Intrigues rangées");
      for (const word of ["Alpha", "Bêta"]) {
        await page.locator(".add-card-main").click();
        await page.getByRole("menuitem", { name: /^Intrigue/ }).click();
        await until(() => page.evaluate(() => document.activeElement?.classList.contains("card-title") && !document.activeElement.value), "le titre de l'intrigue n'a pas le focus");
        await page.keyboard.type(word);
        await until(() => page.evaluate((w) => document.activeElement?.value === w, word), "le titre de l'intrigue n'est pas écrit");
        await page.keyboard.press("Escape");
        await h.pane();
      }
      await h.view(3);
      await page.locator(".bible-toc").getByText("Intrigues", { exact: true }).first().click();
      const read = () => page.locator('[data-group="intrigue"] textarea.bible-title').evaluateAll((els) => els.map((e) => e.value.trim()));
      await until(async () => (await read()).join(",") === "Alpha,Bêta", "les intrigues ne sont pas par ordre alphabétique avant d'être rangées");
      // La première ne monte pas, la dernière ne descend pas.
      assert(await page.locator('[data-group="intrigue"]').getByRole("button", { name: /Monter.*Alpha/ }).isDisabled(), "la première intrigue peut encore monter");
      await page.locator('[data-group="intrigue"]').getByRole("button", { name: /Descendre.*Alpha/ }).click();
      await until(async () => (await read()).join(",") === "Bêta,Alpha", "Descendre ne range pas Alpha après Bêta");
      // Le focus suit la fiche déplacée (la flèche Descendre d'Alpha, maintenant en bas, est éteinte : Monter le prend).
      await until(() => page.evaluate(() => document.activeElement?.closest("[data-entry]")?.querySelector("textarea.bible-title")?.value === "Alpha"), "le focus ne suit pas l'intrigue déplacée");
      await h.saved(
        (f) => Object.values(f).some((v) => v.includes("Bêta") && v.includes('"rang":"1"')) && Object.values(f).some((v) => v.includes("Alpha") && v.includes('"rang":"2"')),
        "le rang des intrigues n'est pas enregistré dans leurs fiches",
      );
      await page.keyboard.press("Control+z");
      await until(async () => (await read()).join(",") === "Alpha,Bêta", "Annuler ne remet pas l'ordre d'avant");
    },
  },
  {
    name: "Personnages regroupés (#162) : par rôle, « Sans rôle » à la fin, réglage gardé",
    async run(h) {
      const { page } = h;
      await h.create("Personnages en groupes");
      for (const word of ["Inès", "Yann", "Léa"]) {
        await page.locator(".add-card-main").click();
        await page.getByRole("menuitem", { name: /^Personnage/ }).click();
        await until(() => page.evaluate(() => document.activeElement?.classList.contains("card-title") && !document.activeElement.value), "le titre du personnage n'a pas le focus");
        await page.keyboard.type(word);
        await until(() => page.evaluate((w) => document.activeElement?.value === w, word), "le nom du personnage n'est pas écrit");
        await page.keyboard.press("Escape");
        await h.pane();
      }
      await h.saved((f) => ["Inès", "Yann", "Léa"].every((n) => Object.values(f).some((v) => v.includes(`title: "${n}"`))), "les personnages ne sont pas enregistrés");
      // Les rôles, écrits dans les fichiers (comme un auteur qui les aurait remplis), puis le projet rouvert.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        const roles = { "Inès": "Allié", "Yann": "allie" };
        for (const [path, text] of Object.entries(files)) {
          const name = Object.keys(roles).find((n) => text.includes(`title: "${n}"`));
          if (path.startsWith("cartes/") && name) files[path] = text.replace(/\ntitle: /, `\nfiche: {"role":"${roles[name]}"}\ntitle: `);
        }
        localStorage.setItem(key, JSON.stringify(files));
      });
      await h.reloadAndOpen();
      await h.view(3);
      await page.locator(".bible-toc .toc-part-button", { hasText: "Personnages" }).first().click();
      const groupBy = page.locator('[data-group="personnage"] .bible-group-by select');
      await groupBy.selectOption("role");
      const groups = () =>
        page.locator('[data-group="personnage"] .bible-subgroup').evaluateAll((els) =>
          els.map((g) => `${g.querySelector(".bible-subgroup-title").firstChild.textContent.trim()}:${[...g.querySelectorAll("textarea.bible-title")].map((t) => t.value).join("+")}`),
        );
      await until(async () => (await groups()).join(" | ") === "Allié:Inès+Yann | Sans rôle:Léa", `groupes par rôle : ${(await groups()).join(" | ")}`);
      // Le réglage est celui de l'appareil : il reste après un rechargement.
      await h.reloadAndOpen();
      await h.view(3);
      await page.locator(".bible-toc .toc-part-button", { hasText: "Personnages" }).first().click();
      await until(async () => (await groups()).length === 2, "le regroupement n'est pas gardé");
      await groupBy.selectOption("");
      await until(() => page.locator('[data-group="personnage"] .bible-subgroup').count().then((n) => n === 0), "« Aucun » ne retire pas les groupes");
    },
  },
  {
    name: "Terme et Glossaire (#175) : la rubrique n'apparaît qu'avec un premier terme, par ordre alphabétique",
    async run(h) {
      const { page } = h;
      await h.create("Glossaire");
      await h.view(3);
      await until(() => page.locator(".bible, .bible-main").first().isVisible(), "la Bible ne s'affiche pas");
      assert(!(await page.locator(".bible-toc").getByText("Glossaire", { exact: false }).count()), "le Glossaire est là sans aucun terme");
      await h.view(1);
      for (const word of ["Velours", "Avoine"]) {
        await page.locator(".add-card-main").click();
        await page.getByRole("menuitem", { name: /^Terme/ }).click();
        // Le titre de la carte neuve prend le focus un peu plus tard sous charge : l'attendre avant de taper.
        await until(() => page.evaluate(() => document.activeElement?.classList.contains("card-title") && !document.activeElement.value), "le titre du terme n'a pas le focus");
        await page.keyboard.type(word);
        await until(() => page.evaluate((w) => document.activeElement?.value === w, word), "le titre du terme n'est pas écrit");
        await page.keyboard.press("Escape");
        await h.pane();
      }
      await h.view(3);
      await until(() => page.locator(".bible-toc").getByText("Glossaire", { exact: false }).first().isVisible(), "pas de Glossaire dans le sommaire");
      await page.locator(".bible-toc").getByText("Glossaire", { exact: false }).first().click();
      await page.locator('[data-group="terme"] textarea.bible-title').first().waitFor();
      const read = () => page.locator('[data-group="terme"] textarea.bible-title').evaluateAll((els) => els.map((e) => (e.value ?? e.textContent ?? "").trim()).filter(Boolean));
      await until(async () => (await read()).length === 2, "les deux termes ne sont pas dans le Glossaire");
      const titles = await read();
      assert(titles.join(",") === "Avoine,Velours", `ordre du Glossaire : ${titles.join(",")}`);
      await h.saved((f) => Object.values(f).some((v) => v.includes("type: terme") && v.includes("Avoine")), "la carte Terme n'est pas enregistrée");
    },
  },
  {
    name: "Glossaire dans le texte (#175) : terme souligné dans le Manuscrit, définition au curseur, rien dans le fichier",
    async run(h) {
      const { page } = h;
      await h.example();
      await page.locator(".add-card-main").click();
      await page.getByRole("menuitem", { name: /^Terme/ }).click();
      await page.keyboard.type("Galette");
      await page.keyboard.press("Escape");
      await h.pane();
      await h.view(3);
      await page.locator(".bible-toc").getByText("Glossaire", { exact: false }).first().click();
      const def = page.locator('[data-group="terme"]').getByLabel("Définition");
      await def.fill("Ce que la mère envoie à la grand-mère.");
      await def.blur();
      await h.view(4);
      const term = page.locator(".ms-page .glossary-term").first();
      await until(() => term.isVisible(), "aucun terme souligné dans le Manuscrit");
      await term.click();
      const bubble = page.locator(".glossary-bubble");
      await until(() => bubble.isVisible(), "la bulle du terme ne s'ouvre pas au clic");
      assert((await bubble.textContent()).includes("Ce que la mère envoie"), "la bulle ne montre pas la définition");
      await page.keyboard.press("Escape");
      await until(async () => !(await bubble.isVisible()), "Échap ne ferme pas la bulle");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("galette")) && !Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("glossary")), "le soulignement est entré dans le texte");
    },
  },
  {
    name: "iPhone (390 × 844) : quatre onglets, une carte créée s'ouvre en grand",
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.create("Téléphone");
      for (const name of ["Canevas", "Plan", "Manuscrit", "Bible"]) assert(await page.locator(".views").getByRole("button", { name, exact: true }).isVisible(), `onglet ${name} absent`);
      const before = await h.cards().count();
      await page.locator(".add-card-main").tap();
      await page.getByRole("menuitem", { name: "Personnage" }).tap();
      const title = page.locator("dialog[open] .expanded-title");
      await title.waitFor();
      await until(() => title.evaluate((el) => el === document.activeElement), "le titre de la carte agrandie n'a pas le focus");
      await page.keyboard.type("Le bûcheron");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Il coupe du bois.");
      await page.locator("dialog[open] .dialog-close button").tap();
      // Une seule carte de plus (pas de seconde carte née d'un double-clic fantôme).
      await until(async () => (await h.cards().count()) === before + 1, "pas exactement une carte de plus");
      await h.saved((f) => Object.values(f).some((v) => v.includes("Le bûcheron") && v.includes("Il coupe du bois.")), "la carte n'est pas enregistrée avec son titre et son texte");
    },
  },
  {
    name: "iPhone : gestes du Manuscrit et de la Bible (écarter = mode focus, pincer = sortir, glisser = volets)",
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.example();
      await page.locator(".views").getByRole("button", { name: "Manuscrit", exact: true }).tap();
      const ms = page.locator(".manuscript");
      await ms.waitFor();
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
      const swipe = async (from, to, y = 560) => {
        await touch("touchStart", [[from, y]]);
        const step = (to - from) / 5;
        for (let i = 1; i <= 5; i++) await touch("touchMove", [[from + step * i, y]]);
        await touch("touchEnd", []);
      };
      const pinch = async (spread) => {
        const [a, b] = spread ? [20, 120] : [120, 20];
        await touch("touchStart", [[195 - a, 500 - a], [195 + a, 500 + a]]);
        for (let i = 1; i <= 5; i++) {
          const d = a + ((b - a) * i) / 5;
          await touch("touchMove", [[195 - d, 500 - d], [195 + d, 500 + d]]);
        }
        await touch("touchEnd", []);
      };
      const has = async (loc, c) => ((await loc.getAttribute("class")) ?? "").split(" ").includes(c);
      assert(await has(ms, "hide-scenes"), "le volet des scènes est ouvert au départ sur téléphone");
      await swipe(100, 280);
      await until(async () => !(await has(ms, "hide-scenes")), "glisser vers la droite n'ouvre pas le volet des scènes");
      await swipe(300, 120);
      await until(() => has(ms, "hide-scenes"), "glisser vers la gauche ne referme pas le volet des scènes");
      await pinch(true);
      await until(() => has(ms, "is-focus"), "écarter deux doigts n'entre pas en mode focus");
      await pinch(false);
      await until(async () => !(await has(ms, "is-focus")), "pincer ne sort pas du mode focus");
      await page.locator(".views").getByRole("button", { name: "Bible", exact: true }).tap();
      const frame = page.locator(".bible-frame");
      await frame.waitFor();
      // Le glisser part d'un champ de la couverture (sans focus) : la Bible en est couverte.
      const field = page.locator(".bible textarea:visible").first();
      const box = await field.boundingBox();
      assert(box, "pas de champ visible dans la Bible");
      await swipe(60, 300, Math.round(box.y + box.height / 2));
      await until(async () => !(await has(frame, "hide-toc")), "glisser vers la droite n'ouvre pas le sommaire de la Bible");
      await swipe(320, 140);
      await until(() => has(frame, "hide-toc"), "glisser vers la gauche ne referme pas le sommaire de la Bible");
    },
  },
  {
    name: "iPhone : pas de barre de mise en forme sur la sélection (le menu d'iOS reste seul), le Markdown tapé met en forme",
    context: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.create("Sans barre");
      await page.locator(".views").getByRole("button", { name: "Plan", exact: true }).tap();
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await page.locator(".views").getByRole("button", { name: "Manuscrit", exact: true }).tap();
      const editor = page.locator(".ms-page .ProseMirror");
      await editor.tap();
      await page.keyboard.type("Ethan rêve **encore** ");
      for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowLeft");
      await h.wait(400);
      assert((await page.locator(".format-bar").count()) === 0, "une barre de mise en forme paraît sur téléphone");
      await h.saved((f) => Object.keys(f).some((k) => k.startsWith("manuscrit/") && f[k].includes("**encore**")), "le Markdown tapé n'a pas mis le mot en gras");
    },
  },
  {
    name: "iPad : la bulle sur la sélection garde Commenter sans les mises en forme ; un glisser ouvre un volet même en écrivant",
    context: { viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.create("Tablette");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      const editor = page.locator(".ms-page .ProseMirror");
      await editor.tap();
      await page.keyboard.type("Le réveil sonne et Ethan rêve encore");
      for (let i = 0; i < "encore".length; i++) await page.keyboard.press("Shift+ArrowLeft");
      const bar = page.locator(".format-bar");
      await until(() => bar.getByRole("button", { name: /^Commenter le passage/ }).isVisible(), "pas de Commenter dans la bulle de l'iPad");
      for (const name of [/^Gras/, /^Italique/, /^Citation/, /^À reprendre/]) assert((await bar.getByRole("button", { name }).count()) === 0, `bouton de mise en forme encore là sur iPad : ${name}`);
      // Curseur dans le texte (le clavier serait ouvert) : un glisser vif d'un doigt bouge quand même un volet.
      await page.keyboard.press("ArrowRight");
      assert(await editor.evaluate((el) => el.contains(document.activeElement)), "le texte n'a plus le focus avant le glisser");
      const ms = page.locator(".manuscript");
      const panels = () => ms.evaluate((el) => `${el.classList.contains("hide-scenes")}/${el.classList.contains("hide-side")}`);
      const before = await panels();
      const box = await editor.boundingBox();
      const cdp = await page.context().newCDPSession(page);
      const y = Math.round(box.y + box.height / 2);
      const x0 = Math.round(box.x + box.width / 2);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y, id: 0 }] });
      for (let i = 1; i <= 5; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + i * 40, y, id: 0 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await until(async () => (await panels()) !== before, "un glisser sur le texte en cours d'écriture ne bouge aucun volet");
    },
  },
  {
    name: "iPhone pliant (#273) : un seul volet à côté du texte, bords du système libres, outils lisibles, place gardée en dépliant",
    context: { viewport: { width: 466, height: 678 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      const cdp = await page.context().newCDPSession(page);
      // Tailles relevées dans le simulateur ; largeur du bord estimée (heure et caméra).
      const pose = async (width, height, insets) => {
        await page.setViewportSize({ width, height });
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 0, right: 0, bottom: 0, ...insets } });
        await h.wait(1200);
      };
      const box = (q) => page.locator(q).first().boundingBox();
      await pose(466, 678, { right: 62 });
      await h.example();
      // Ouvert à la verticale : les outils du canevas n'ont que leur icône, sans mot qui déborde.
      await pose(669, 951, { top: 62 });
      assert(!(await page.locator(".history-buttons .tool-label").first().isVisible()), "les noms des outils se chevauchent encore");
      await pose(466, 678, { right: 62 });
      await h.view(4);
      await page.locator(".ms-editor p").first().waitFor();
      const infos = await box(".rail-panel.is-info");
      assert(infos.x + infos.width <= 466 - 62, "le bouton des infos passe sous le bord du système");
      // Déplier, replier : le même paragraphe reste en haut de l'écran.
      const top = () =>
        page.evaluate(() => {
          const line = document.querySelector(".ms-meta").getBoundingClientRect().bottom + 8;
          const p = [...document.querySelectorAll(".ms-main .ms-editor > :not(.sp-pagebreak)")].find((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().bottom > line);
          return p?.textContent.slice(0, 60);
        });
      await page.evaluate(() => (document.querySelector(".ms-main").scrollTop = 1500));
      await h.wait(400);
      const before = await top();
      assert(before, "aucun paragraphe en vue");
      await pose(951, 669, { right: 62 });
      assert((await top()) === before, `déplier a décalé le texte : « ${await top()} »`);
      await pose(466, 678, { right: 62 });
      assert((await top()) === before, `replier a décalé le texte : « ${await top()} »`);
      // Ouvert à l'horizontale : un volet à la fois, le texte garde la plus grande part.
      await pose(951, 669, { right: 62 });
      if (!(await page.locator(".ms-scenes").isVisible())) await page.locator(".rail-panel.is-list").click();
      await page.locator(".ms-scenes").waitFor();
      assert(!(await page.locator(".manuscript > .sp-side").isVisible()), "les deux volets sont ouverts ensemble");
      await page.locator(".rail-panel.is-info").click();
      await page.locator(".manuscript > .sp-side").waitFor();
      await until(async () => !(await page.locator(".ms-scenes").isVisible()), "ouvrir les infos ne ferme pas le plan");
      assert((await box(".ms-main")).width > 600, "le texte n'a pas la plus grande part");
      const part = await box(".manuscript > .sp-side button");
      assert(part.x + part.width <= 951 - 62 + 1, "le volet de droite passe sous le bord du système");
      assert((await page.locator(".ms-meta").evaluate((e) => e.getBoundingClientRect().height)) < 80, "la barre de la scène tient sur plusieurs rangées");
      // Marge fausse après une rotation (celle de la position verticale), corrigée par l'app : rien ne reste vide en haut.
      await pose(951, 669, { top: 84 });
      assert((await box(".ms-meta")).y < 20, "la marge de la position verticale reste en haut");
      // Les vues sont en colonne sous l'heure, au même endroit fermé et ouvert à l'horizontale.
      const rail = async (width, height) => {
        const tabs = await page.locator(".views button").evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, right: r.right, bottom: r.bottom, height: r.height })));
        assert(tabs.every((r) => r.x >= width - 84 && r.right <= width && r.y >= 120 && r.bottom <= height && r.height >= 44 && Math.abs(r.x + (r.right - r.x) / 2 - (width - 48)) < 2), `les vues ne sont pas dans la colonne : ${JSON.stringify(tabs)}`);
      };
      await rail(951, 669);
      await pose(466, 678, { right: 84, bottom: 34 });
      await rail(466, 678);
      const main = await box(".app-main");
      assert(main.y + main.height >= 677, "la hauteur de la barre du bas n'est pas rendue au texte");
      // Le doigt posé sur la pilule montre les noms ; glisser puis lever choisit la vue.
      const spot = await box(".views button");
      const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: spot.x + 20, y }] });
      await touch("touchStart", spot.y + 20);
      await page.locator(".views.is-named .view-label").first().waitFor();
      await touch("touchMove", spot.y + 70);
      await touch("touchEnd");
      await until(async () => (await page.locator(".views .is-current").getAttribute("aria-label")) === "Plan", "glisser sur les vues ne choisit pas celle du doigt");
      await h.view(4);
      // Clavier ouvert : il ne reste que le rond de la vue, qui se déplie.
      await page.evaluate(() => (document.documentElement.dataset.keyboard = "open"));
      await until(async () => (await page.locator(".views button:visible").count()) === 1, "les vues ne se réduisent pas au clavier");
      await page.locator(".views .is-current").click();
      await until(async () => (await page.locator(".views button:visible").count()) === 4, "le rond de la vue ne se déplie pas");
      await page.keyboard.press("Escape");
      await page.evaluate(() => delete document.documentElement.dataset.keyboard);
      // « ⋯ » : le titre du projet, le menu de la scène et l'app.
      await page.locator(".rail-more").click();
      await page.locator(".rail-panel-more.is-open .rail-project-name").waitFor();
      await page.locator(".rail-scene-menu").click();
      await page.getByRole("menuitem", { name: "Versions de la scène" }).waitFor();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      // Ouvert à la verticale : l'heure est en haut, les vues reviennent en bas, avec leurs noms.
      await pose(669, 951, { top: 84 });
      assert((await box(".views button")).y > 800, "ouvert à la verticale, les vues ne sont plus en bas");
      // L'heure et le réseau occupent les 120 derniers points de la rangée du haut (capture du simulateur).
      const group = await box(".rail-group");
      assert(group.x + group.width <= 669 - 120, "l'heure couvre la pilule d'actions");
      await h.view(1);
      const zoom = await box(".react-flow__controls");
      const tools = await box(".history-buttons");
      assert(zoom && zoom.x > tools.x + tools.width && zoom.x + zoom.width <= 669, "les boutons de zoom manquent ou couvrent les outils");
      await page.locator(".rail-disc").first().click();
      await page.locator(".home").waitFor();
      const settings = await box(".home-topbar .settings-button");
      assert(settings.x + settings.width <= 669 - 120, "l'heure couvre les réglages de l'accueil");
      assert((await box(".home-topbar .brand-mark")).y < 60, "l'accueil laisse une bande vide en haut");
      await page.locator(".home-project").first().click();
      await h.canvas();
      await h.view(4);
      // Écran partagé, bord à gauche : la pastille de la vue suit son bouton.
      await pose(475, 669, { left: 62 });
      const pill = await box(".view-pill");
      const tab = await box(".views button.is-current");
      assert(Math.abs(pill.x - tab.x) < 2 && Math.abs(pill.y - tab.y) < 2 && tab.x < 62, "la pastille n'est plus sous l'onglet choisi");
    },
  },
  {
    name: "iPad : toucher une scène dans la liste « + » d'une intrigue la relie, même si le champ perd le focus avant le clic",
    context: { viewport: { width: 1194, height: 834 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.create("Intrigue reliée");
      await h.view(2);
      for (const title of ["Le réveil", "Le phare"]) {
        await page.getByPlaceholder("Nouvelle scène…").first().fill(title);
        await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      }
      await h.view(3);
      await page.locator(".bible-toc, nav").getByText("Intrigues", { exact: true }).first().click();
      await page.getByRole("button", { name: "Nouvelle fiche : Intrigue" }).first().click();
      const row = page.locator('[data-group="intrigue"] .card-scenes');
      await row.locator(".link-row-add").tap();
      const field = row.getByRole("combobox");
      await until(() => field.isVisible(), "la recherche de scènes ne s'ouvre pas");
      // Ordre des événements de WebKit sur iPad, que Chromium ne joue pas : le doigt se lève, le champ perd le
      // focus un peu plus tard, puis vient le clic, seulement si la ligne touchée est encore là.
      const touch = (title) =>
        row.getByRole("option", { name: title }).evaluate(async (el) => {
          const pointer = { bubbles: true, cancelable: true, pointerType: "touch", isPrimary: true };
          el.dispatchEvent(new PointerEvent("pointerdown", pointer));
          el.dispatchEvent(new PointerEvent("pointerup", pointer));
          await new Promise((r) => setTimeout(r, 60));
          document.activeElement.blur();
          await new Promise((r) => setTimeout(r, 60));
          if (el.isConnected) el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        });
      await touch("Le réveil");
      await until(async () => (await row.locator(".link-pill").count()) === 1, "la scène touchée n'est pas reliée à l'intrigue");
      // La liste reste ouverte et le champ reprend le focus : on enchaîne une deuxième scène.
      await until(() => field.evaluate((el) => el === document.activeElement), "le champ n'a pas repris le focus après le choix");
      await touch("Le phare");
      await until(async () => (await row.locator(".link-pill").count()) === 2, "la deuxième scène touchée n'est pas reliée");
      await h.saved((f) => (JSON.parse(f["cosmos.json"] ?? "{}").links ?? []).length === 2, "les fils ne sont pas enregistrés");
      // Toucher ailleurs ferme toujours la liste.
      await page.locator(".bible-toc, nav").getByText("Lieux", { exact: true }).first().tap();
      await until(async () => (await row.getByRole("combobox").count()) === 0, "toucher ailleurs ne ferme pas la liste");
    },
  },
  {
    name: "trackpad : écarter deux doigts entre en mode focus, les pincer en sort (Manuscrit) ; la molette d'une souris avec Ctrl n'y touche pas",
    async run(h) {
      const { page } = h;
      await h.create("Trackpad");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("Le réveil");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      const ms = page.locator(".manuscript");
      await ms.waitFor();
      const focus = () => ms.evaluate((el) => el.classList.contains("is-focus"));
      const pinch = (deltaY, steps = 8) =>
        page.locator(".ms-page").evaluate((el, [d, n]) => {
          for (let i = 0; i < n; i++) el.dispatchEvent(new WheelEvent("wheel", { deltaY: d, ctrlKey: true, bubbles: true, cancelable: true }));
        }, [deltaY, steps]);
      await pinch(-100, 1);
      await h.wait(300);
      assert(!(await focus()), "un cran de molette de souris avec Ctrl a ouvert le mode focus");
      await pinch(-6);
      await until(focus, "écarter deux doigts sur le trackpad n'entre pas en mode focus");
      await h.wait(400); // fin du geste
      await pinch(6);
      await until(async () => !(await focus()), "pincer sur le trackpad ne sort pas du mode focus");
    },
  },
  {
    name: "tactile (iPad 834 × 1194) : exemple ouvert, « Nouvelle carte » crée une carte",
    context: { viewport: { width: 834, height: 1194 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    async run(h) {
      const { page } = h;
      await h.example();
      const before = await until(async () => {
        const n = await h.cards().count();
        return n >= 21 ? n : 0;
      }, "le projet d'exemple ne s'ouvre pas au doigt");
      // Le bouton ouvre le menu des types ; « Idée » crée la carte (comme la touche N).
      await page.getByRole("button", { name: "Nouvelle carte", exact: true }).tap();
      await page.getByRole("menu").getByRole("menuitem").first().tap();
      await until(async () => (await h.cards().count()) === before + 1, "« Nouvelle carte » n'a pas créé de carte");
    },
  },
  {
    name: "langues chargées à la demande (#192) : seule la langue de l'interface au lancement, les autres au menu des langues",
    async run(h) {
      const { page } = h;
      // Fichiers de langue demandés par la page (serveur de développement : un module par langue).
      const asked = [];
      page.on("request", (r) => {
        const lang = new URL(r.url()).pathname.match(/\/src\/i18n\/(fr|en|es|ca)\.ts$/)?.[1];
        if (lang && !asked.includes(lang)) asked.push(lang);
      });
      await h.home();
      assert(asked.join() === "fr", `au lancement, seul le français est lu (lu : ${asked.join()})`);
      await openSettings(page);
      const menu = page.getByLabel("Langue", { exact: true });
      await until(async () => (await menu.locator("option").allTextContents()).some((o) => o.startsWith("Español")), "l'espagnol manque au menu des langues");
      assert((await menu.locator("option").allTextContents()).some((o) => o.startsWith("Català")), "le catalan manque au menu des langues");
      await menu.selectOption("es");
      await until(async () => (await page.locator("html").getAttribute("lang")) === "es", "l'interface n'est pas passée en espagnol");
      await until(() => page.getByLabel("Idioma", { exact: true }).isVisible(), "libellés espagnols absents");
      assert(["en", "es", "ca"].every((l) => asked.includes(l)), `le menu des langues lit les autres langues (lu : ${asked.join()})`);
    },
  },
  {
    name: "langues chargées à la demande (#192) : premier lancement dans la langue du système (espagnol)",
    context: { locale: "es-ES" },
    async run(h) {
      const { page } = h;
      await h.home();
      assert((await page.locator("html").getAttribute("lang")) === "es", "l'interface n'est pas en espagnol");
      await until(() => page.getByRole("button", { name: "Ajustes y ayuda", exact: true }).first().isVisible(), "libellés espagnols absents");
    },
  },
  {
    name: "anglais et thème sombre : le projet d'exemple s'ouvre sans erreur",
    context: { locale: "en-US", colorScheme: "dark" },
    async run(h) {
      const { page } = h;
      await h.example();
      assert((await page.locator("html").getAttribute("data-theme")) === "dark", "le thème sombre n'est pas appliqué");
      assert((await page.locator("html").getAttribute("lang"))?.startsWith("en"), "l'interface n'est pas en anglais");
      await until(async () => (await h.cards().count()) >= 21, "moins de 21 cartes dans l'exemple anglais");
      await until(() => page.getByRole("button", { name: "New card", exact: true }).isVisible(), "libellés anglais absents");
      for (const n of [2, 3, 4, 1]) await h.view(n);
    },
  },
  {
    name: "Apple Intelligence (1.10.0) : absent des Réglages du navigateur ; choisi quand même, les actions longues sont refusées",
    async run(h) {
      const { page } = h;
      await h.home();
      await openSettings(page);
      // Réglages en onglets (1.11.1) : le service d'IA est dans l'onglet IA.
      await page.getByRole("tab", { name: "IA", exact: true }).click();
      const service = page.getByLabel("Service", { exact: true });
      await until(() => service.isVisible(), "le choix du service n'apparaît pas");
      const options = await service.locator("option").allTextContents();
      assert(options.length >= 6 && !options.some((o) => /Apple/.test(o)), `Apple Intelligence est proposé dans le navigateur : ${options.join(", ")}`);
      await page.keyboard.press("Escape");
      // Réglage venu d'un Mac (copie du profil) : le service reste nommé, et ce qui lit tout le récit est refusé.
      await page.evaluate(() => {
        const raw = JSON.parse(localStorage.getItem("cosmos:reglages") ?? "{}");
        localStorage.setItem("cosmos:reglages", JSON.stringify({ ...raw, ai: { provider: "apple", keys: {}, models: {}, urls: {} } }));
      });
      await page.reload();
      await h.create("Petit modèle");
      await page.getByRole("button", { name: "IA", exact: true }).click();
      const coherence = page.getByRole("button", { name: "Vérifier la cohérence" });
      await until(() => coherence.isVisible(), "le menu IA ne s'ouvre pas");
      assert(await coherence.isDisabled(), "« Vérifier la cohérence » reste proposé au modèle d'Apple");
      assert(await page.getByRole("button", { name: "Lecteur bêta" }).isDisabled(), "le lecteur bêta reste proposé au modèle d'Apple");
      assert(await page.getByRole("button", { name: "Ranger les idées" }).isEnabled(), "« Ranger les idées » n'est plus proposé");
      await until(() => page.getByText("Trop long pour le modèle d’Apple sur l’appareil", { exact: false }).first().isVisible(), "la raison du refus n'est pas dite");
    },
  },
  {
    name: "atelier : réglage du projet, trois variantes, passage marqué et journalisé",
    async run(h) {
      const { page } = h;
      // Une IA « branchée » (Claude) dont la réponse est fabriquée ici : rien ne sort vers Internet.
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "anthropic", keys: { anthropic: "test" }, models: { anthropic: "claude-test" }, urls: {} } }));
      });
      await page.route("https://api.anthropic.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const text = JSON.stringify({ variants: ["La mer rugissait", "La mer tonnait", "Elle grondait"] });
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text }] }) });
      });
      await h.create("Atelier");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      await page.keyboard.press("Escape");
      await until(() => page.locator(".atelier-badge").isVisible(), "le repère « Atelier » n'apparaît pas dans la barre du haut");
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").first().fill("La tempête");
      await page.getByPlaceholder("Nouvelle scène…").first().press("Enter");
      await h.view(4);
      await page.locator(".ms-page .ProseMirror").click();
      await page.keyboard.type("La mer grondait sous le phare.");
      // Sélectionne « La mer grondait » : la barre de mise en forme propose « Trois variantes ».
      await page.evaluate(() => {
        const text = document.querySelector(".ms-page .ProseMirror p").firstChild;
        const range = document.createRange();
        range.setStart(text, 0);
        range.setEnd(text, "La mer grondait".length);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      });
      await page.locator(".format-bar").getByRole("button", { name: "Trois variantes" }).click();
      await page.getByRole("button", { name: "Prendre la variante 2" }).click();
      await until(() => page.locator(".ms-page .ia-mark").count(), "la variante prise n'est pas marquée");
      await h.saved((f) => {
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        const scene = Object.entries(f).find(([k]) => k.startsWith("manuscrit/"))?.[1] ?? "";
        return meta.aiMode === "atelier" && /<span data-ia="[\w-]+">La mer tonnait<\/span> sous le phare\./.test(scene) && /· Variante · «\s?La tempête\s?» · anthropic, claude-test · 3 mots/.test(f["ia-journal.md"] ?? "");
      }, "réglage, passage marqué ou ligne du journal non enregistrés");
    },
  },
  {
    name: "atelier : variantes dans une scène de scénario ouverte en carte agrandie (1.8.1)",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "anthropic", keys: { anthropic: "test" }, models: { anthropic: "claude-test" }, urls: {} } }));
      });
      await page.route("https://api.anthropic.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        const text = JSON.stringify({ variants: ["La lanterne pivote.", "La lanterne balaie la nuit.", "Le feu tourne."] });
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text }] }) });
      });
      await h.create("Le Phare", "scenario");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      await page.keyboard.press("Escape");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(500);
      await h.view(1);
      const card = page.locator(".react-flow__node", { hasText: "INT. PHARE – NUIT" }).first();
      await card.getByRole("button", { name: "Agrandir la carte" }).click();
      const sheet = page.locator(".script-scene .sp-editor");
      await sheet.locator("[data-el=action]").click();
      await page.locator(".script-scene .sp-bar").getByRole("button", { name: "Trois variantes" }).click();
      await page.getByRole("button", { name: "Prendre la variante 2" }).click();
      await until(() => sheet.locator("[data-el=action][data-ia]").count(), "la variante prise n'est pas marquée dans la carte agrandie");
      await page.locator(".script-scene .sp-bar").getByRole("button", { name: "Je l’ai repris" }).click();
      await until(async () => (await sheet.locator("[data-ia]").count()) === 0, "« Je l’ai repris » ne retire pas la marque");
      await page.keyboard.press("Escape");
      await h.saved((f) => /La lanterne balaie la nuit\./.test(f["scenario.fountain"] ?? "") && !/\[\[ia\]\]/.test(f["scenario.fountain"] ?? "") && /· Variante · «\s?INT\. PHARE – NUIT\s?»/.test(f["ia-journal.md"] ?? ""), "variante, marque retirée ou journal non enregistrés");
    },
  },
  {
    name: "atelier : image de référence générée (OpenAI simulé), gardée en portrait, créditée et journalisée (1.10.0)",
    async run(h) {
      const { page } = h;
      // PNG de 1 × 1 pixel, rendu par une API Images d'OpenAI fabriquée ici : rien ne sort vers Internet.
      const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "openai", keys: { openai: "test" }, models: { openai: "gpt-test" }, urls: {} } }));
      });
      let sent = null;
      await page.route("https://api.openai.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        sent = { url: route.request().url(), body: JSON.parse(route.request().postData() ?? "{}") };
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ created: 1, data: [{ b64_json: PNG }, { b64_json: PNG }] }) });
      });
      await h.create("Images");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      await page.keyboard.press("Escape");
      const id = await h.newCard("Inès Morvan");
      await h.node(id).locator(".card-type").click();
      await page.getByRole("option", { name: "Personnage", exact: true }).click();
      // Sa fiche dans la Bible, puis « Générer une image » dans la galerie.
      await h.node(id).locator(".card-bible").click();
      await page.getByRole("button", { name: "Générer une image" }).first().click();
      await page.getByLabel("Ce que l’image doit montrer").fill("Inès Morvan, une femme de 34 ans, cheveux courts, ciré jaune.");
      await page.getByRole("button", { name: "Générer", exact: true }).click();
      await page.getByRole("button", { name: "Garder l’image proposée 1" }).waitFor();
      assert(sent?.url === "https://api.openai.com/v1/images/generations", `requête : ${sent?.url}`);
      assert(!/Inès|Morvan/.test(sent.body.prompt) && /34 ans/.test(sent.body.prompt) && /fictional/.test(sent.body.prompt), `consigne envoyée : ${sent.body.prompt}`);
      await page.getByRole("button", { name: "Garder l’image proposée 1" }).click();
      await until(() => page.locator(".ia-image-badge").count(), "l'image gardée n'est pas marquée dans la galerie");
      await h.saved((f) => {
        const card = f[`cartes/${id}.md`] ?? "";
        const image = /^image: ([\w-]+\.png)$/m.exec(card)?.[1];
        return image && card.includes(`iaImages: {"${image}":"openai, gpt-image-2.6-flare"}`) && /· Image · «\s?Inès Morvan\s?» · openai, gpt-image-2\.6-flare · 1 × 1 px/.test(f["ia-journal.md"] ?? "");
      }, "image principale, marque ou ligne du journal non enregistrées");
    },
  },
  {
    name: "styles d'image (#207 à #209) : style du projet dans les Réglages, proposé dans la fenêtre, personnalisé, envoyé dans la consigne",
    async run(h) {
      const { page } = h;
      const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "openai", keys: { openai: "test" }, models: { openai: "gpt-test" }, urls: {} } }));
      });
      const prompts = [];
      await page.route("https://api.openai.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        prompts.push(JSON.parse(route.request().postData() ?? "{}").prompt ?? "");
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ created: 1, data: [{ b64_json: PNG }, { b64_json: PNG }] }) });
      });
      await h.create("Styles");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      // Style du projet : Aquarelle, gardé dans cosmos.json.
      await page.getByLabel("Style des images").selectOption("watercolor");
      await page.keyboard.press("Escape");
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").imageStyle?.style === "watercolor", "le style du projet n'est pas enregistré");
      const id = await h.newCard("La lande");
      await h.node(id).locator(".card-type").click();
      await page.getByRole("option", { name: "Lieu", exact: true }).click();
      await h.node(id).locator(".card-bible").click();
      await page.getByRole("button", { name: "Générer une image" }).first().click();
      // La fenêtre part du style du projet, pour un lieu aussi (avant #207, seule la couverture en avait un).
      const select = page.getByLabel("Style de l’image");
      assert((await select.inputValue()) === "watercolor", `style proposé : ${await select.inputValue()}`);
      await page.getByLabel("Ce que l’image doit montrer").fill("Une lande sous la pluie.");
      await page.getByRole("button", { name: "Générer", exact: true }).click();
      await page.getByRole("button", { name: "Garder l’image proposée 1" }).waitFor();
      assert(/Style: soft watercolour painting/.test(prompts.at(-1) ?? ""), `consigne : ${prompts.at(-1)}`);
      // Style personnalisé pour cette image, puis pour tout le projet.
      await select.selectOption("custom");
      await page.getByLabel("Ton style").fill("encre et lavis, tons sépia");
      await page.getByRole("button", { name: "Générer", exact: true }).click();
      await until(() => prompts.length === 2, "pas de seconde génération");
      assert(/Style: encre et lavis, tons sépia/.test(prompts[1]), `consigne : ${prompts[1]}`);
      await page.getByRole("button", { name: "Utiliser pour tout le projet" }).click();
      await until(async () => (await page.getByRole("button", { name: "Utiliser pour tout le projet" }).count()) === 0, "le bouton reste après avoir choisi le style du projet");
      await h.saved((f) => {
        const s = JSON.parse(f["cosmos.json"] ?? "{}").imageStyle;
        return s?.style === "custom" && s.custom === "encre et lavis, tons sépia";
      }, "le style personnalisé n'est pas enregistré pour le projet");
    },
  },
  {
    name: "atelier : synopsis gardé juste après une frappe dans la vue Scénario, rien n'est perdu (1.8.1)",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "anthropic", keys: { anthropic: "test" }, models: { anthropic: "claude-test" }, urls: {} } }));
      });
      await page.route("https://api.anthropic.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: "Inès veille seule pendant la tempête." }] }) });
      });
      await h.create("Le Phare", "scenario");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      await page.keyboard.press("Escape");
      await h.view(4);
      await page.getByRole("textbox", { name: "Texte du scénario" }).click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne au-dessus de la mer qui gronde fort.");
      await h.wait(500);
      await page.getByRole("button", { name: "Proposer un synopsis" }).click();
      const keep = page.getByRole("button", { name: "Garder ce synopsis" });
      await keep.waitFor();
      // Une frappe qui n'a pas encore été envoyée (250 ms), puis « Garder » aussitôt.
      await page.getByRole("textbox", { name: "Texte du scénario" }).press("End");
      await page.keyboard.type(" Puis rien.");
      await keep.click();
      await h.saved((f) => {
        const fountain = f["scenario.fountain"] ?? "";
        return /= Inès veille seule pendant la tempête\. \[\[ia\]\]/.test(fountain) && /Puis rien\./.test(fountain);
      }, "le synopsis ou la frappe d'avant ont été perdus");
    },
  },
  {
    name: "scénario : le synopsis s'écrit dans la colonne de droite, invisible dans la feuille, et reste sous son en-tête (novembre 2026)",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare", "scenario");
      await h.view(4);
      const editor = page.getByRole("textbox", { name: "Texte du scénario" });
      await editor.click();
      await page.keyboard.type("INT. PHARE – NUIT");
      await page.keyboard.press("Enter");
      await page.keyboard.type("La lanterne tourne.");
      await h.wait(500);
      await page.getByRole("button", { name: /^Ajouter un synopsis à la scène/ }).click();
      await page.keyboard.type("Inès veille seule.");
      await page.keyboard.press("Enter");
      await h.saved((f) => /PHARE – NUIT.*\n\n?= Inès veille seule\./.test(f["scenario.fountain"] ?? ""), "le synopsis n'est pas sous l'en-tête");
      assert(!(await page.locator('.sp-preserved[data-preserved="synopsis"]').first().isVisible()), "le synopsis est visible dans la feuille");
      // Entrée au bout de l'en-tête : le nouvel élément passe sous le synopsis caché, qui reste celui de la scène.
      await page.locator(".sp-sceneHeading").first().click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Le vent souffle.");
      await h.saved((f) => {
        const fountain = f["scenario.fountain"] ?? "";
        return fountain.indexOf("= Inès veille seule.") < fountain.indexOf("Le vent souffle.") && /PHARE – NUIT[^\n]*\n\n?= Inès/.test(fountain);
      }, "le synopsis a quitté son en-tête");
      assert((await page.getByLabel("Montrer les synopsis").count()) === 0, "la case « Montrer les synopsis » est encore là");
    },
  },
  {
    name: "IA : relecture scène par scène, question dans « Vérifier », gardée en carte Question reliée (1.9.0)",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", ai: { provider: "anthropic", keys: { anthropic: "test" }, models: { anthropic: "claude-test" }, urls: {} } }));
      });
      let asked = null;
      await page.route("https://api.anthropic.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        asked = JSON.parse(route.request().postData() ?? "{}");
        const sent = JSON.parse(asked.messages[0].content);
        const ines = sent.cards.find((c) => c.title === "Inès Morvan")?.id;
        const items = [
          { scenes: ["s1"], cards: [ines], question: "Inès a-t-elle les yeux verts ou bleus ?", quote: "les yeux verts" },
          { scenes: ["s7"], cards: [], question: "Scène inventée ?" },
        ];
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ items }) }] }) });
      });
      await h.create("Relecture");
      const ines = await h.newCard("Inès Morvan");
      await h.node(ines).locator(".card-type").click();
      await page.getByRole("option", { name: "Personnage", exact: true }).click();
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("L’arrivée");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.click();
      await page.keyboard.type("Inès Morvan a les yeux verts. Plus loin, ses yeux bleus brillent.");
      await h.wait(500);
      await page.getByRole("button", { name: "IA", exact: true }).click();
      await page.getByRole("button", { name: "Cohérence scène par scène" }).click();
      const question = page.locator(".ai-review .review-item", { hasText: "les yeux verts ou bleus" });
      await until(() => question.isVisible(), "la question de l'IA n'arrive pas dans « Vérifier »");
      assert(/yeux verts/.test(JSON.parse(asked.messages[0].content).scenes[0].text), "le texte de la scène n'est pas envoyé");
      assert(!/Scène inventée/.test(await page.locator(".ai-review").innerText()), "une scène inconnue a été gardée");
      await question.getByRole("button", { name: "Aller à la scène « L’arrivée »" }).click();
      await until(() => page.evaluate(() => window.getSelection()?.toString() === "les yeux verts"), "le passage cité n'est pas sélectionné");
      const before = await h.files();
      await question.getByRole("button", { name: "Garder en question" }).click();
      await until(async () => (await page.locator(".ai-review .review-item").count()) === 0, "la question gardée reste dans la liste");
      await h.saved((f) => {
        const file = Object.entries(f).find(([k, v]) => k.startsWith("cartes/") && !before[k] && /type: question/.test(v));
        if (!file) return false;
        const id = file[0].slice(7, -3);
        const links = JSON.parse(f["cosmos.json"]).links ?? [];
        return /yeux verts ou bleus/.test(file[1]) && links.filter((l) => l.source === id).length === 2;
      }, "la carte Question reliée à Inès et à la scène n'est pas enregistrée");
    },
  },
  {
    name: "couverture générée : style conseillé selon le genre, nom de l'auteur écrit seulement sur demande, place laissée au titre",
    async run(h) {
      const { page } = h;
      const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      await page.addInitScript(() => {
        if (!localStorage.getItem("cosmos:reglages")) localStorage.setItem("cosmos:reglages", JSON.stringify({ lang: "fr", profile: { penName: "Claire Dumas" }, ai: { provider: "openai", keys: { openai: "test" }, models: { openai: "gpt-test" }, urls: {} } }));
      });
      const prompts = [];
      await page.route("https://api.openai.com/**", (route) => {
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
        prompts.push(JSON.parse(route.request().postData() ?? "{}").prompt ?? "");
        return route.fulfill({ status: 200, headers: cors, contentType: "application/json", body: JSON.stringify({ created: 1, data: [{ b64_json: PNG }] }) });
      });
      await h.create("Le Phare");
      await openSettings(page);
      await page.locator("summary", { hasText: "IA pour ce projet" }).click();
      await page.getByLabel("Activer le mode Atelier pour ce projet").check();
      await page.keyboard.press("Escape");
      await h.view(3);
      await page.getByRole("button", { name: "Choisir : Genre" }).click();
      await page.getByLabel("Genre, saisie libre").fill("Thriller psychologique");
      await page.getByRole("button", { name: "Valider" }).click();
      await page.getByRole("button", { name: "Générer une image" }).first().click();
      const style = page.getByLabel("Style de l’image");
      await style.waitFor();
      const chosen = await style.evaluate((el) => el.selectedOptions[0]?.textContent ?? "");
      assert(/Selon le genre\s?:\s?Photographie/.test(chosen), `style par défaut : ${chosen}`);
      await until(() => page.getByText(/Polar et thriller/).isVisible(), "pas de conseil pour le genre");
      await page.getByRole("button", { name: "1 image" }).click();
      await page.getByRole("button", { name: "Générer", exact: true }).click();
      await until(() => prompts.length === 1, "première demande non partie");
      assert(/Style: cinematic photograph/.test(prompts[0]) && /Composition: leave calm/.test(prompts[0]) && !/Claire|Dumas/.test(prompts[0]), `consigne sans nom : ${prompts[0]}`);
      await page.getByLabel("Écrire ton nom sur l’image").check();
      await style.selectOption("noir");
      await page.getByRole("button", { name: "Générer", exact: true }).click();
      await until(() => prompts.length === 2, "seconde demande non partie");
      assert(/the author's name on the image[^\n]*"Claire Dumas"/.test(prompts[1]) && /Style: black and white/.test(prompts[1]) && /top third for the title/.test(prompts[1]), `consigne avec le nom : ${prompts[1]}`);
    },
  },
  {
    name: "livre broché (#78) : couverture complète de l'exemple, aperçu, contrôles et réglage gardé dans le projet",
    async run(h) {
      const { page } = h;
      await h.example();
      await page.getByRole("button", { name: "Exporter", exact: true }).click();
      await page.getByText("Livre broché (KDP)…", { exact: true }).click();
      const preview = page.locator(".full-cover-preview canvas:not(.is-hidden):not(.is-working)");
      await until(() => preview.isVisible(), "pas d'aperçu de la couverture complète", 30000);
      const size = await preview.evaluate((c) => ({ w: c.width, h: c.height }));
      // Quatrième, dos et premier plat côte à côte : bien plus large que haute.
      assert(size.w > size.h * 1.15, `aperçu de ${size.w} × ${size.h}`);
      // Le petit exemple fait moins de 80 pages : pas de texte sur le dos, et c'est dit.
      await until(() => page.getByText(/Moins de 80 pages/).isVisible(), "le contrôle du dos n'est pas affiché");
      await page.getByRole("radio", { name: "En bas, ton nom en haut", exact: true }).check();
      await until(() => preview.isVisible(), "l'aperçu ne revient pas après un réglage", 30000);
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").coverDesign?.titlePlace === "bottom", "coverDesign n'est pas enregistré");
    },
  },
  {
    name: "EPUB (#257) : couverture du livre broché en première page, repères et accessibilité, fichier relu",
    async run(h) {
      const { page } = h;
      const fs = await import("node:fs");
      const { strFromU8, unzipSync } = await import("fflate");
      const epub = async () => {
        await page.getByRole("button", { name: "Exporter", exact: true }).click();
        await page.locator(".export-panel").getByRole("button", { name: "Livre numérique (EPUB)…" }).click();
        await until(() => page.getByRole("img", { name: /^Couverture de/ }).isVisible(), "la fenêtre ne montre pas la couverture", 30_000);
        if (process.env.E2E_KEEP) await page.screenshot({ path: join(process.env.E2E_KEEP, "fenetre-epub.png") });
        const download = page.waitForEvent("download", { timeout: 60_000 });
        await page.getByRole("button", { name: "Enregistrer l’EPUB" }).click();
        return fs.readFileSync(await (await download).path());
      };
      await h.example();
      const book = await epub();
      if (process.env.E2E_KEEP) fs.writeFileSync(join(process.env.E2E_KEEP, "exemple.epub"), book);
      const entries = unzipSync(new Uint8Array(book));
      const text = (path) => strFromU8(entries[path]);
      assert(text("OEBPS/content.opf").includes('properties="cover-image"'), "la couverture n'est pas déclarée");
      assert(text("OEBPS/content.opf").includes("schema:accessibilitySummary"), "pas de résumé d'accessibilité");
      assert(/<img src="images\/cover.jpg" alt="[^"]+"/.test(text("OEBPS/cover.xhtml")), "la première page ne montre pas la couverture décrite");
      assert(text("OEBPS/nav.xhtml").includes('epub:type="landmarks"'), "pas de repères de navigation");
      // Dimensions lues dans le JPEG (marqueur SOF) : le premier plat seul, en hauteur, à 1600 px de large.
      const jpg = Buffer.from(entries["OEBPS/images/cover.jpg"]);
      let at = 2;
      while (jpg[at] === 0xff && !(jpg[at + 1] >= 0xc0 && jpg[at + 1] <= 0xc2)) at += 2 + jpg.readUInt16BE(at + 2);
      const [height, width] = [jpg.readUInt16BE(at + 5), jpg.readUInt16BE(at + 7)];
      assert(width === 1600 && height > 2300 && height < 2700, `couverture de ${width} × ${height}`);
    },
  },
  {
    name: "styles du livre (#258, #259) : aperçu et intérieur du livre broché, même style dans l'EPUB, choix gardé dans le projet",
    async run(h) {
      const { page } = h;
      const fs = await import("node:fs");
      const { strFromU8, unzipSync } = await import("fflate");
      const keep = (name, data) => process.env.E2E_KEEP && fs.writeFileSync(join(process.env.E2E_KEEP, name), data);
      const download = async (press) => {
        const got = page.waitForEvent("download", { timeout: 60_000 });
        await press();
        return fs.readFileSync(await (await got).path());
      };
      await h.example();
      const menu = page.locator(".export-panel");
      for (const [style, h1] of [["imaginary", "<h1><span class=\"number\">Chapitre I</span>"], ["contemporary", "<h1><span class=\"number\">1</span>"], ["literary", "<h1><span class=\"number\">I</span>"], ["classic", "<h1><span class=\"number\">Chapitre 1</span>"]]) {
        await page.getByRole("button", { name: "Exporter", exact: true }).click();
        await menu.getByRole("button", { name: "Livre broché (KDP)…" }).click();
        const panel = page.locator(".paperback-panel");
        await panel.getByLabel("Style du livre").selectOption(style);
        await page.waitForTimeout(500); // la mise en page repart après un court délai
        const interior = panel.getByRole("button", { name: "Enregistrer l’intérieur (PDF)" });
        await until(() => interior.isEnabled(), `le style ${style} ne se compose pas`, 20_000);
        await until(() => panel.locator(".paperback-opening:not(.is-hidden):not(.is-working)").isVisible(), `pas d'aperçu du style ${style}`, 20_000);
        assert((await panel.getByLabel("Lettrine au début des chapitres").isChecked()) === ["classic", "imaginary"].includes(style), `la lettrine ne suit pas le style ${style}`);
        assert(!(await panel.getByText("Une police de ce style").isVisible()), `le style ${style} n'a pas toutes les lettres de l'exemple`);
        if (process.env.E2E_KEEP) await panel.screenshot({ path: join(process.env.E2E_KEEP, `fenetre-${style}.png`) });
        keep(`${style}.pdf`, await download(() => interior.click()));
        await page.locator("dialog[open] .dialog-close button").click();
        await page.getByRole("button", { name: "Exporter", exact: true }).click();
        await menu.getByRole("button", { name: "Livre numérique (EPUB)…" }).click();
        assert((await panel.getByLabel("Style du livre").inputValue()) === style, "la fenêtre de l'EPUB ne montre pas le style choisi");
        const book = await download(() => panel.getByRole("button", { name: "Enregistrer l’EPUB" }).click());
        await page.locator("dialog[open] .dialog-close button").click();
        keep(`${style}.epub`, book);
        const entries = unzipSync(new Uint8Array(book));
        assert(Object.entries(entries).some(([path, data]) => /ch\d+\.xhtml$/.test(path) && strFromU8(data).includes(h1)), `l'EPUB n'a pas l'en-tête du style ${style}`);
        const fonts = Object.keys(entries).filter((path) => path.endsWith(".ttf")).length;
        assert(fonts === (["imaginary", "contemporary"].includes(style) ? 1 : 0), `${fonts} police(s) dans l'EPUB ${style}`);
        if (style !== "classic") await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").bookStyle === style, `bookStyle ${style} n'est pas enregistré`);
      }
      await h.saved((f) => !("bookStyle" in JSON.parse(f["cosmos.json"] ?? "{}")), "Classique ne devrait rien écrire");
    },
  },
  {
    name: "bilan avant export (#260) : dans les fenêtres de l'EPUB et du livre broché, chaque point mène à sa place, rien ne bloque",
    async run(h) {
      const { page } = h;
      const shot = async (el, name) => process.env.E2E_KEEP && (await el.screenshot({ path: join(process.env.E2E_KEEP, name) }));
      await h.create("Le Phare");
      await h.newCard("La tempête");
      await h.newCard("L’aube");
      // Enregistré et refermé avant d'être modifié dans le stockage : l'app ouverte réécrirait ses fichiers.
      await h.saved((f) => Object.values(f).some((v) => v.includes("L’aube")), "le projet n'a pas été enregistré");
      await page.locator(".topbar .tb-back").click();
      await page.locator(".home").waitFor();
      // Deux scènes : l'une écrite avec un passage à reprendre, l'autre vide.
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("cosmos:projet:"));
        const files = JSON.parse(localStorage.getItem(key));
        let written = false;
        for (const path of Object.keys(files).filter((p) => p.startsWith("cartes/"))) {
          files[path] = files[path].replace(/^type: .*$/m, "type: scene");
          if (!written && files[path].includes("La tempête")) {
            written = true;
            files[path.replace("cartes/", "manuscrit/")] = "Il court vers le phare.\n\nPuis <mark>il court</mark> encore.\n";
          }
        }
        localStorage.setItem(key, JSON.stringify(files));
      });
      await h.reloadAndOpen();
      const menu = page.locator(".export-panel");
      const openMenu = () => page.getByRole("button", { name: "Exporter", exact: true }).click();
      await openMenu();
      const panel = page.locator(".paperback-panel");
      const inPanel = panel.locator(".export-checks");
      await menu.getByRole("button", { name: "Livre numérique (EPUB)…" }).click();
      await inPanel.locator("summary", { hasText: "2 points à regarder" }).click();
      await shot(page, "bilan-epub.png");
      await inPanel.getByRole("button", { name: /il court/ }).click();
      await until(() => page.evaluate(() => getSelection().toString() === "il court" && getSelection().focusNode.parentElement.closest("mark") !== null), "le passage à reprendre n'est pas sélectionné");
      assert(!(await panel.isVisible()), "la fenêtre de l'EPUB reste ouverte");
      await openMenu();
      await menu.getByRole("button", { name: "Livre broché (KDP)…" }).click();
      // Scène vide, passage, nombre de pages, ISBN.
      await until(() => inPanel.locator("summary", { hasText: "4 points à regarder" }).isVisible(), "le bilan du livre broché est incomplet", 20_000);
      await inPanel.locator("summary").click();
      await shot(page, "bilan-livre.png");
      await inPanel.getByRole("button", { name: /Pas d’ISBN/ }).click();
      const isbn = panel.getByLabel(/^ISBN/);
      assert(await isbn.evaluate((el) => el === document.activeElement), "le champ ISBN n'a pas le focus");
      await isbn.fill("978-2-0000-0000-0");
      await until(() => inPanel.locator("summary", { hasText: "3 points à regarder" }).isVisible(), "l'ISBN écrit, le rappel reste", 20_000);
      await until(() => panel.getByRole("button", { name: "Enregistrer l’intérieur (PDF)" }).isEnabled(), "le bilan bloque l'export", 20_000);
      await inPanel.getByRole("button", { name: /L’aube/ }).click();
      await until(async () => !(await panel.isVisible()), "la fenêtre reste ouverte en allant à la scène vide");
    },
  },
  {
    name: "Bible (#52) : une couverture importée sous le titre du projet, enregistrée dans pitch.visuel, retirée par son menu",
    async run(h) {
      const { page } = h;
      await h.create("Le Phare");
      await h.view(3);
      const add = page.getByRole("button", { name: "Ajouter une couverture" });
      await until(() => add.isVisible(), "pas de bouton « Ajouter une couverture » sous le titre");
      await add.click();
      const device = page.getByRole("button", { name: "Choisir une image sur l’appareil…" });
      await device.waitFor();
      const chooser = page.waitForEvent("filechooser");
      await device.click();
      const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
      await (await chooser).setFiles({ name: "couverture.png", mimeType: "image/png", buffer: png });
      await until(() => page.getByRole("img", { name: "Couverture du livre" }).isVisible(), "la couverture ne s'affiche pas sous le titre");
      await h.saved((f) => /^[A-Za-z0-9_-]+\.png$/.test(JSON.parse(f["cosmos.json"] ?? "{}").pitch?.visuel ?? ""), "pitch.visuel n'est pas enregistré");
      await h.reloadAndOpen();
      await h.view(3);
      await until(() => page.getByRole("img", { name: "Couverture du livre" }).isVisible(), "après rechargement, la couverture a disparu");
      await page.getByRole("button", { name: "Actions sur l’image" }).click();
      await page.getByRole("menuitem", { name: "Retirer l’image" }).click();
      await until(() => add.isVisible(), "l'image retirée, le bouton ne revient pas");
      await h.saved((f) => !JSON.parse(f["cosmos.json"] ?? "{}").pitch?.visuel, "pitch.visuel est resté après le retrait");
    },
  },
  {
    name: "Plan : déplacer une case hors écran dans la fenêtre du gabarit",
    async run(h) {
      const { page } = h;
      await h.create("Les passages");
      await h.view(2);
      const titles = Array.from({ length: 36 }, (_, i) => `Étape ${i + 1}`);
      const chooser = page.waitForEvent("filechooser");
      await page.locator(".plan-template select").selectOption("__import");
      await (await chooser).setFiles({ name: "passages.md", mimeType: "text/markdown", buffer: Buffer.from(["# Les passages", ...titles.map(t => `## ${t}`)].join("\n\n")) });
      const dialog = page.locator("dialog.tpl-editor[open]");
      const rows = dialog.locator(".tpl-row");
      const order = () => rows.evaluateAll(items => items.map(row => row.querySelector("input").value));
      await rows.last().waitFor({ state: "attached" });
      const panel = await dialog.boundingBox();
      const plan = page.locator(".sequencer");
      const background = await plan.evaluate(el => el.scrollTop);
      const source = rows.first().locator(".reorder-handle");
      await source.scrollIntoViewIfNeeded();
      const start = await source.boundingBox();
      const destination = 24;
      assert((await rows.nth(destination).boundingBox()).y >= panel.y + panel.height, "la case de destination est déjà visible");
      const x = start.x + start.width / 2;
      await page.mouse.move(x, start.y + start.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, panel.y + panel.height - 6, { steps: 6 });
      await until(async () => Number(await dialog.locator("[data-drop-target]").first().getAttribute("data-reorder-index", { timeout: 200 })) >= destination + 1, "la fenêtre du gabarit ne défile pas jusqu’à la case visée");
      const target = await rows.nth(destination).boundingBox();
      await page.mouse.move(x, target.y + target.height / 2);
      await page.mouse.up();
      const expected = [...titles.slice(1, destination + 1), titles[0], ...titles.slice(destination + 1)];
      assert(JSON.stringify(await order()) === JSON.stringify(expected), "la case n’est pas déposée à la bonne place");
      const moved = await rows.nth(destination).locator(".reorder-handle").boundingBox();
      const scroll = await dialog.evaluate(el => el.scrollTop);
      await page.mouse.move(x, moved.y + moved.height / 2);
      await page.mouse.down();
      await page.mouse.move(x, panel.y + 6, { steps: 6 });
      await until(async () => await dialog.evaluate(el => el.scrollTop) < scroll - 50, "le bord supérieur de la fenêtre ne défile pas");
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert(await dialog.isVisible() && await dialog.locator("[data-drop-target]").count() === 0, "Échap doit annuler le glisser et garder la fenêtre ouverte");
      assert(JSON.stringify(await order()) === JSON.stringify(expected), "Échap a déplacé la case");
      assert(await plan.evaluate(el => el.scrollTop) === background && await page.evaluate(() => window.scrollY) === 0, "le déplacement a fait défiler le fond");
    },
  },
  {
    name: "Plan : gabarit imbriqué (#111), un ensemble et ses sous-cases, décalées dans l'éditeur",
    async run(h) {
      const { page } = h;
      await h.create("Gabarit imbriqué");
      await h.view(2);
      const select = page.locator(".plan-template select");
      await select.waitFor();
      const chooser = page.waitForEvent("filechooser");
      await select.selectOption("__import");
      const md = "# En actes\n\n## Acte I\n\n### Mise en place\n\n### L’appel\n\n## Acte II\n";
      await (await chooser).setFiles({ name: "actes.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      const dialog = page.locator("dialog[open]");
      await until(() => dialog.locator(".tpl-row.level-2").first().isVisible(), "les sous-cases ne sont pas en retrait dans l'éditeur");
      // Réordonner deux cases de même niveau au clavier conserve le focus sur la poignée déplacée.
      const rows = dialog.locator(".tpl-row");
      const handle = rows.nth(1).locator(".reorder-handle");
      const title = await rows.nth(1).locator("input").first().inputValue();
      await handle.focus();
      await page.keyboard.press("ArrowDown");
      await until(async () => await rows.nth(2).locator("input").first().inputValue() === title && await rows.nth(2).locator(".reorder-handle").evaluate(el => el === document.activeElement), "la case ou sa poignée n’a pas suivi le déplacement");
      // Un simple clic sur la poignée ouvre aussi les commandes utilisables sans glisser.
      await rows.nth(2).locator(".reorder-handle").click();
      await dialog.getByRole("menuitem", { name: /Monter l’étape/ }).click();
      await until(async () => await rows.nth(1).locator("input").first().inputValue() === title, "la case n’est pas revenue à sa place");
      // La ligne affiche ses actions quand son nom reçoit le focus clavier.
      await dialog.locator(".tpl-row").last().locator("input").first().focus();
      await dialog.getByRole("button", { name: "Décaler à droite l’étape « Acte II »" }).click();
      assert((await dialog.locator(".tpl-row.level-2").count()) === 3, "Acte II n'est pas passé au niveau 2");
      await dialog.getByRole("button", { name: "Décaler à gauche l’étape « Acte II »" }).click();
      await dialog.getByRole("button", { name: "Utiliser dans ce projet" }).click();
      await h.saved((f) => {
        const beats = JSON.parse(f["cosmos.json"] ?? "{}").plan?.custom?.beats ?? [];
        return beats.length === 4 && beats[1].level === 2 && beats[2].level === 2 && !beats[3].level;
      }, "les niveaux ne sont pas enregistrés dans le plan");
      // L'ensemble n'a ni rang ni « Nouvelle scène » ; ses sous-cases sont en retrait et numérotées sur trois.
      const group = page.locator(".plan-beat.is-group").first();
      await group.waitFor();
      assert(!(await group.locator(".beat-rank").count()), "un ensemble ne doit pas avoir de rang");
      assert(!(await group.locator(".plan-add").count()), "un ensemble ne doit pas avoir de champ « Nouvelle scène »");
      assert((await page.locator(".plan-beat.level-2").count()) === 2, "les sous-cases ne sont pas en retrait dans le Plan");
      await until(() => page.getByText("Étape 3 sur 3").isVisible(), "le rang ne compte pas que les cases du bas");
    },
  },
  {
    name: "Plan : un gabarit importé d'un fichier Markdown se pose, puis s'exporte",
    async run(h) {
      const { page } = h;
      await h.create("Gabarit importé");
      await h.view(2);
      const select = page.locator(".plan-template select");
      await select.waitFor();
      const chooser = page.waitForEvent("filechooser");
      await select.selectOption("__import");
      const md = "# Mon polar\n\n## Le crime\nUn corps, une question.\n\n## L’enquête\n\n## La vérité\nLe coupable est démasqué.\n";
      await (await chooser).setFiles({ name: "polar.md", mimeType: "text/markdown", buffer: Buffer.from(md) });
      const dialog = page.locator("dialog[open]");
      await until(() => dialog.getByText("Importé de « polar.md »", { exact: false }).isVisible(), "l'éditeur ne dit pas d'où vient le gabarit");
      const labels = await dialog.locator("input[type=text]").evaluateAll((els) => els.map((e) => e.value));
      assert(labels.includes("Mon polar") && labels.includes("Le crime") && labels.includes("La vérité"), `cases lues : ${labels.join(" | ")}`);
      await dialog.getByRole("button", { name: "Utiliser dans ce projet" }).click();
      await h.saved((f) => {
        const plan = JSON.parse(f["cosmos.json"] ?? "{}").plan;
        return plan?.template === "perso" && plan.custom?.name === "Mon polar" && plan.custom.beats.length === 3;
      }, "le gabarit importé n'est pas enregistré dans le plan");
      const download = page.waitForEvent("download");
      await select.selectOption("__export");
      const file = await download;
      assert(file.suggestedFilename() === "Mon polar.md", `nom proposé : ${file.suggestedFilename()}`);
      const text = (await import("node:fs")).readFileSync(await file.path(), "utf8");
      assert(/^# Mon polar/.test(text) && /## L’enquête/.test(text) && /Le coupable est démasqué/.test(text), `fichier exporté : ${text}`);
      // 1.13.1 : « Gérer mes gabarits… » retire un gabarit gardé (⋯, en rouge), Annuler le remet, le projet n'y perd rien.
      const mine = () => select.locator("option", { hasText: "Mon polar" }).count();
      await select.selectOption("__manage");
      const manage = page.locator("dialog.tpl-manage[open]");
      await manage.waitFor();
      const forget = async () => {
        await manage.getByRole("button", { name: "Actions pour « Mon polar »" }).click();
        const item = page.getByRole("menuitem", { name: "Retirer de mes structures" });
        await item.waitFor();
        assert(await item.evaluate((el) => !!el.closest("dialog")), "le menu ⋯ n'est pas dans la fenêtre (il passerait dessous)");
        await item.click();
      };
      await forget();
      await until(() => manage.getByText("est retirée de tes structures", { exact: false }).isVisible(), "pas de message après le retrait");
      await manage.getByRole("button", { name: "Annuler", exact: true }).click();
      await until(() => manage.getByRole("button", { name: "Actions pour « Mon polar »" }).isVisible(), "Annuler n'a pas remis le gabarit");
      await forget();
      await manage.getByRole("button", { name: "Fermer", exact: true }).click();
      await until(async () => !(await page.locator("dialog.tpl-manage[open]").count()), "la fenêtre ne se ferme pas");
      // Le gabarit en place reste celui du projet ; plus aucun gabarit gardé à part lui.
      assert((await select.inputValue()) === "perso", "le projet a perdu son gabarit");
      assert((await select.locator("option[value^='mine:']").count()) === 0 && (await mine()) === 1, "le gabarit retiré est encore proposé");
    },
  },
  {
    name: "import Scrivener : un .scriv zippé devient un roman (chapitres, scènes, synopsis, statuts) avec sa Bible, après le choix des dossiers",
    async run(h) {
      const { page } = h;
      const { zipSync, strToU8 } = await import("fflate");
      // Projet à la façon de Scrivener 3 sur Mac : nom encodé, RTF en cp1252, __MACOSX, index à ignorer.
      const rtf = (body) => `{\\rtf1\\ansi\\ansicpg1252\\cocoartf2761{\\fonttbl\\f0\\fnil Palatino;}{\\colortbl;\\red255\\green255\\blue255;}\\pard\\f0\\fs26 ${body}}`;
      const item = (uuid, type, title, meta = "", children = "") => `<BinderItem UUID="${uuid}" Type="${type}"><Title>${title}</Title><MetaData>${meta}</MetaData>${children ? `<Children>${children}</Children>` : ""}</BinderItem>`;
      const binder =
        item("D", "DraftFolder", "Manuscrit", "", item("C1", "Text", "Chapitre 1 - Le d\u00e9part", "<StatusID>4</StatusID>") + item("F2", "Folder", "Chapitre 2", "", item("S21", "Text", "Le quai") + item("S22", "Text", "Le train"))) +
        item("P", "Folder", "Personnages", "", item("E", "Text", "Ethan")) +
        item("N", "Folder", "Notes", "", item("N1", "Text", "Id\u00e9e"));
      const scrivx = `<?xml version="1.0" encoding="UTF-8"?><ScrivenerProject Version="2.0"><Binder>${binder}</Binder><StatusSettings><StatusItems><Status ID="4">Termin\u00e9</Status></StatusItems></StatusSettings></ScrivenerProject>`;
      const root = "Sacr#U00e9 Bonhomme.scriv/";
      const zip = zipSync({
        [`${root}Sacr#U00e9 Bonhomme.scrivx`]: strToU8(scrivx),
        [`${root}Files/Data/C1/content.rtf`]: strToU8(rtf("\\'97 Tu viens\\'a0? demanda Ethan.\\\nL\\'92\\'e9t\\'e9 finissait.\\\n")),
        [`${root}Files/Data/C1/synopsis.txt`]: strToU8("Ethan quitte la ville."),
        [`${root}Files/Data/S21/content.rtf`]: strToU8(rtf("Le quai \\'e9tait vide.\\\n")),
        [`${root}Files/Data/S22/content.rtf`]: strToU8(rtf("Le train partit.\\\n")),
        [`${root}Files/Data/E/content.rtf`]: strToU8(rtf("Role in Story: H\\'e9ros\\\n")),
        [`${root}Files/Data/N1/content.rtf`]: strToU8(rtf("Une id\\'e9e.\\\n")),
        [`${root}Files/search.indexes`]: strToU8("x"),
        [`__MACOSX/${root}._Sacr#U00e9 Bonhomme.scrivx`]: strToU8("x"),
      });
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…", exact: true }).click();
      await (await chooser).setFiles({ name: "Sacré Bonhomme.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });
      // Choix des dossiers : tout est coché ; on décoche « Notes ».
      const choice = page.locator("dialog.scriv-choice[open]");
      await choice.waitFor();
      await choice.getByRole("checkbox", { name: /^Notes/ }).uncheck();
      await choice.getByRole("button", { name: "Importer", exact: true }).click();
      await until(() => page.locator(".scriv-report").getByText("Importé de Scrivener", { exact: false }).isVisible(), "pas de rapport d'import");
      await page.locator(".scriv-report summary").click();
      await until(() => page.locator(".scriv-report").getByText("Dossiers décochés", { exact: false }).isVisible(), "le rapport ne dit pas le dossier décoché");
      await until(() => page.getByText("Le départ", { exact: false }).first().isVisible(), "le premier chapitre n'apparaît pas dans le Manuscrit");
      await h.saved((f) => {
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        const texts = Object.entries(f).filter(([k]) => k.startsWith("manuscrit/")).map(([, v]) => v).join("\n");
        const cards = Object.entries(f).filter(([k]) => k.startsWith("cartes/")).map(([, v]) => v);
        return (
          meta.title === "Sacré Bonhomme" &&
          meta.plan?.chapters?.length === 2 &&
          meta.plan.chapters[1].scenes.length === 2 &&
          texts.includes("— Tu viens\u00a0? demanda Ethan.") &&
          texts.includes("L’été finissait.") &&
          cards.some((c) => c.includes('title: "Le départ"') && c.includes('"synopsis":"Ethan quitte la ville."') && c.includes('"statut":"fini"')) &&
          cards.some((c) => c.includes("type: personnage") && c.includes('title: "Ethan"') && c.includes('"role":"Héros"')) &&
          !cards.some((c) => c.includes('title: "Idée"')) &&
          meta.frames?.some((fr) => fr.title === "Personnages")
        );
      }, "le projet importé de Scrivener n'est pas enregistré comme attendu");
      // Déplacer le chapitre importé d'un cran conserve ses scènes et le focus sur ses commandes.
      const chapters = page.locator(".ms-scenes .ms-chapter");
      assert(await chapters.count() === 2, "deux chapitres attendus dans le sommaire");
      // Reproduire la hauteur de deux longs chapitres sans alourdir le projet Scrivener de cet essai.
      await page.addStyleTag({ content: ".ms-scenes .ms-chapter .sp-scene-list { min-height: 200vh; }" });
      const movedId = await chapters.first().getAttribute("data-chapter-id");
      const down = chapters.first().getByRole("button", { name: /^Descendre «\s*Chapitre/ });
      await down.scrollIntoViewIfNeeded();
      const top = await down.evaluate(el => el.getBoundingClientRect().top);
      await down.click();
      await until(async () => (await chapters.last().getAttribute("data-chapter-id")) === movedId, "le clic ne déplace pas le chapitre");
      const up = chapters.last().getByRole("button", { name: /^Monter «\s*Chapitre/ });
      await until(() => up.evaluate(el => el === document.activeElement), "le focus ne suit pas le chapitre arrivé en dernier");
      assert(Math.abs(await up.evaluate(el => el.getBoundingClientRect().top) - top) < 2, "la commande du chapitre a quitté sa place dans le volet");
      await page.keyboard.press("ArrowUp");
      await until(async () => (await chapters.first().getAttribute("data-chapter-id")) === movedId, "la flèche du clavier ne remonte pas le chapitre");
    },
  },
  {
    name: "carte agrandie (1.13.1) : statut, point de vue et menu ⋯ s'ouvrent et répondent dans la fenêtre",
    async run(h) {
      const { page } = h;
      await h.create("Carte agrandie");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le réveil");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      await h.wait(300);
      await h.view(1);
      const card = page.locator(".react-flow__node", { hasText: "Le réveil" }).first();
      await card.getByRole("button", { name: "Agrandir la carte" }).click();
      const dialog = page.locator("dialog[open]");
      await dialog.waitFor();
      // Statut : le menu est dans la fenêtre et le choix est pris.
      await dialog.getByRole("button", { name: /^Statut de la scène « Le réveil »/ }).click();
      const done = page.getByRole("option", { name: "Terminée" });
      await done.waitFor();
      assert(await done.evaluate((el) => !!el.closest("dialog")), "le menu du statut n'est pas dans la fenêtre");
      await done.click();
      await until(async () => (await dialog.getByRole("button", { name: /^Statut de la scène « Le réveil »/ }).getAttribute("aria-label")).endsWith("Terminée"), "le statut n'a pas changé");
      // Point de vue : narrateur créé depuis la carte agrandie.
      await dialog.getByRole("button", { name: /^Point de vue de la scène « Le réveil »/ }).click();
      const field = page.getByRole("combobox", { name: "Chercher ou créer un personnage" });
      await field.waitFor();
      await field.fill("Ethan");
      await page.getByRole("option", { name: "Créer « Ethan »" }).click();
      await until(async () => (await dialog.getByRole("button", { name: /^Point de vue de la scène « Le réveil »/ }).getAttribute("aria-label")).endsWith("Ethan"), "le point de vue n'a pas changé");
      // Menu ⋯ : « Versions de la scène… » ouvre sa fenêtre.
      await dialog.locator(".expanded-more").click();
      const versions = page.getByRole("menuitem", { name: /^Versions de la scène/ });
      await versions.waitFor();
      await versions.click();
      await until(() => page.locator("dialog[open].is-versions").isVisible(), "le menu ⋯ de la carte agrandie ne répond pas");
      await h.saved((f) => Object.values(f).some((v) => typeof v === "string" && v.includes("type: scene") && v.includes('"statut":"fini"')), "le statut choisi dans la carte agrandie n'est pas enregistré");
    },
  },
  {
    name: "lot 1 (1.18.0) : fusionner une scène avec la suivante, annuler ; police et interligne de la page",
    async run(h) {
      const { page } = h;
      await h.create("Fusion");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Arrivée");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Début de la scène.");
      // Entrée sur une ligne vide coupe la scène : la suite part dans une nouvelle scène.
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Suite de la scène.");
      await h.saved((f) => Object.keys(f).filter((k) => k.startsWith("manuscrit/")).length === 2, "la coupure n'a pas fait deux scènes");
      // Revenir dans la première scène, puis ⋯ › « Fusionner avec la scène suivante ».
      await editor.getByText("Début de la scène.").click();
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Fusionner avec la scène suivante" }).click();
      const notice = page.locator(".trash-notice");
      await until(() => notice.isVisible(), "pas de message après la fusion");
      await h.saved((f) => {
        const texts = Object.entries(f).filter(([k]) => k.startsWith("manuscrit/")).map(([, v]) => v);
        return texts.length === 1 && texts[0].includes("Début de la scène.") && texts[0].includes("Suite de la scène.");
      }, "les deux textes ne sont pas réunis dans une seule scène");
      await notice.getByRole("button", { name: "Annuler" }).click();
      await h.saved((f) => Object.keys(f).filter((k) => k.startsWith("manuscrit/")).length === 2, "Annuler n'a pas remis les deux scènes");
      // Réglages › Écriture : police et interligne de la page, appliqués à l'écran.
      const before = await page.locator(".ms-page").evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize));
      await openSettings(page);
      await page.getByRole("tab", { name: "Écriture" }).click();
      await page.getByLabel("Police du manuscrit", { exact: true }).selectOption("literata");
      await page.getByLabel("Interligne", { exact: true }).selectOption("double");
      await page.keyboard.press("Escape");
      await until(async () => (await page.locator(".ms-page").evaluate((el) => getComputedStyle(el).fontFamily)).includes("Literata"), "la police de la page n'a pas changé");
      const after = await page.locator(".ms-page").evaluate((el) => parseFloat(getComputedStyle(el).lineHeight) / parseFloat(getComputedStyle(el).fontSize));
      assert(Math.abs(before - 1.6) < 0.01 && Math.abs(after - 2.4) < 0.01, `interligne ${before} puis ${after}`);
    },
  },
  {
    name: "taille du texte (#216) : le texte rapetisse, la page garde sa largeur et tient plus de lignes",
    async run(h) {
      const { page } = h;
      await h.create("Taille");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Longue");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ms-page .ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      // Assez de texte pour plusieurs pages, posé d'un coup (taper serait trop long).
      const para = "Le vent soufflait sur la lande et la mer grondait au pied du phare, sans relâche, toute la nuit. ".repeat(6);
      await editor.click();
      await page.evaluate((text) => document.execCommand("insertText", false, text), Array.from({ length: 40 }, () => para).join("\n"));
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && typeof v === "string" && v.length > 20000), "le texte n'est pas enregistré");
      const measure = () =>
        page.evaluate(() => {
          const sheet = document.querySelector(".ms-page");
          const ed = sheet.querySelector(".ms-editor");
          return {
            width: sheet.getBoundingClientRect().width,
            ratio: parseFloat(getComputedStyle(ed).fontSize) / parseFloat(getComputedStyle(sheet).fontSize),
            pages: sheet.querySelectorAll(".sp-pagebreak").length,
          };
        });
      await until(async () => (await measure()).pages > 2, "pas de sauts de page dans le texte");
      const before = await measure();
      await openSettings(page);
      await page.getByRole("tab", { name: "Écriture" }).click();
      await page.getByLabel("Taille du texte", { exact: true }).selectOption("0.85");
      await page.keyboard.press("Escape");
      await until(async () => Math.abs((await measure()).ratio - 0.85) < 0.01, "le texte n'a pas changé de taille");
      await until(async () => (await measure()).pages < before.pages, `pas moins de pages (${before.pages} avant)`);
      const after = await measure();
      assert(Math.abs(before.ratio - 1) < 0.01, `texte à ${before.ratio} au départ`);
      assert(Math.abs(after.width - before.width) < 1, `largeur de la page ${before.width} puis ${after.width}`);
    },
  },
  {
    name: "lot 3 (1.19.0) : palette de commandes, reprendre là où j'en étais",
    async run(h) {
      const { page } = h;
      await h.create("Palette");
      // Ctrl + K : la palette ; « nouvelle carte » puis Entrée crée une carte sur le canevas.
      await page.keyboard.press("Control+k");
      const input = page.getByRole("searchbox", { name: "Commande à lancer" });
      await input.waitFor();
      await input.fill("nouvelle carte");
      await input.press("Enter");
      await until(async () => (await page.locator(".card").count()) === 1, "la palette n'a pas créé de carte");
      // Seules les commandes possibles ici : pas de mode focus sur le canevas.
      await page.keyboard.press("Escape");
      await page.locator(".react-flow__pane").click({ position: { x: 20, y: 20 } });
      await page.keyboard.press("Control+k");
      await input.fill("mode focus");
      await until(() => page.getByText("Aucune commande ne correspond.").isVisible(), "le mode focus est proposé sur le canevas");
      await input.fill("manuscrit");
      await input.press("Enter");
      await page.getByPlaceholder("Titre de la première scène…").waitFor();
      await page.getByPlaceholder("Titre de la première scène…").fill("La tempête");
      await page.getByPlaceholder("Titre de la première scène…").press("Enter");
      const editor = page.locator(".ProseMirror[contenteditable=true]").first();
      await editor.waitFor();
      await editor.click();
      await page.keyboard.type("Première phrase. Deuxième phrase.");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("Deuxième phrase.")), "le texte n'est pas enregistré");
      // Retour aux projets, puis « Reprendre là où j'en étais » : le Manuscrit, la scène, le curseur au bout du texte.
      await page.getByRole("button", { name: "Projets" }).first().click();
      const resume = page.getByRole("button", { name: /Reprendre là où j’en étais/ });
      await resume.waitFor();
      assert((await resume.textContent()).includes("La tempête"), "la scène n'est pas nommée sur l'accueil");
      await resume.click();
      await page.locator(".ms-page").waitFor();
      await until(
        () => page.evaluate(() => {
          const sel = window.getSelection();
          return !!sel && document.activeElement?.closest(".ProseMirror") != null && (sel.anchorNode?.textContent ?? "").includes("Deuxième") && sel.anchorOffset > 20;
        }),
        "le curseur n'est pas revenu à sa place",
      );
    },
  },
  {
    name: "lot 10 (ergonomie 2) : menu de l'app, une ligne au-dessus de la page, statut dans l'onglet Scène, « Ranger » d'une scène, aides apprises",
    async run(h) {
      const { page } = h;
      await h.example();
      // #57 : le bouton des Réglages ouvre le menu de l'app (Corbeille, Commandes, aide).
      await page.getByRole("button", { name: "Réglages et aide", exact: true }).click();
      await until(() => page.getByRole("menuitem", { name: /^Corbeille \(/ }).isVisible(), "la Corbeille n'est pas dans le menu de l'app");
      await page.getByRole("menuitem", { name: /^Commandes…/ }).click();
      await page.getByRole("searchbox", { name: "Commande à lancer" }).waitFor();
      await page.keyboard.press("Escape");
      // #56 : les mêmes vues, dans le même ordre, avec Cmd/Ctrl + 1 à 5.
      const order = await page.locator(".topbar .views button").allTextContents();
      assert(order.join("|") === "Canevas|Plan|Bible|Manuscrit", `ordre des vues : ${order.join(", ")}`);
      // #54 : au-dessus de la page, ni statut ni point de vue ; ils sont dans l'onglet « Scène ».
      await h.view(4);
      await page.locator(".ms-meta").waitFor();
      assert((await page.locator(".ms-meta .status-picker, .ms-meta select").count()) === 0, "statut, point de vue ou type de page encore au-dessus de la page");
      await until(() => page.locator(".ms-scene-props .ms-kind select").isVisible(), "le type de page n'est pas dans l'onglet Scène");
      await page.locator(".ms-meta .more-button").click();
      await page.getByRole("menuitem", { name: /^Mode focus/ }).click();
      await until(() => page.locator(".manuscript.is-focus").count(), "Mode focus du menu ⋯ sans effet");
      await page.keyboard.press("Escape");
      // Novembre 2026 : le volet des scènes n'a que les titres ; le synopsis est dans la colonne de droite.
      assert((await page.locator(".ms-scenes .synopsis-show").count()) === 0, "des synopsis sont dans le volet des scènes");
      assert((await page.getByLabel("Montrer les synopsis").count()) === 0, "la case « Montrer les synopsis » est encore là");
      // #55 : chapitre et case derrière « Ranger ».
      await h.view(2);
      assert((await page.locator(".plan-meta").count()) === 0, "chapitre et case encore visibles sans « Ranger »");
      await page.getByRole("button", { name: /^Ranger : / }).first().click();
      await until(async () => (await page.locator(".plan-meta select").count()) === 2, "« Ranger » n'ouvre pas chapitre et case");
      // #59 : la consigne du canevas part une fois les trois gestes faits.
      await h.view(1);
      assert(await page.locator(".toile-hint").isVisible(), "la consigne du canevas n'est pas là au départ");
      await h.newCard("Une idée");
      await h.pane();
      // Un seul geste sur trois : la consigne reste, le progrès est noté sur l'appareil.
      await until(() => page.evaluate(() => (JSON.parse(localStorage.getItem("mondowrite.learn") ?? "{}").canvasHint ?? []).includes("card")), "la carte créée n'est pas notée");
      assert(await page.locator(".toile-hint").isVisible(), "la consigne part avant les trois gestes");
      // Apprise (réglage de l'appareil) : elle ne s'affiche plus.
      await page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("cosmos:reglages") ?? "{}");
        localStorage.setItem("cosmos:reglages", JSON.stringify({ ...saved, learned: ["canvasHint"] }));
      });
      await h.reloadAndOpen();
      assert(!(await page.locator(".toile-hint").isVisible()), "la consigne apprise est encore affichée");
    },
  },
  {
    name: "roman interactif (lots 0 à 3) : proposé à la création, carte des choix, choix écrit dans le Manuscrit, lecture, relu après rechargement",
    async run(h) {
      const { page } = h;
      await h.home();
      await openNewForm(page);
      const radio = page.locator('.home-kinds input[value="interactive"]');
      await until(() => radio.count().then((n) => n === 1), "« Un roman interactif » n'est pas proposé à la création");
      await page.locator(".home-form input[type=text]").fill("Le Puits");
      await radio.check();
      await page.locator(".home-create").click();
      await h.canvas();
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").interactive === true, "le projet n'est pas enregistré en roman interactif");

      // Sections du livre (Plan) : une première scène ; ni chronologie ni carte des choix à part (lot 11).
      await h.view(2);
      await until(() => page.getByRole("heading", { name: "Sections du livre" }).isVisible(), "le Plan d'un roman interactif ne s'appelle pas « Sections du livre »");
      assert((await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).count()) === 0, "la frise est proposée dans un roman interactif");
      assert((await page.getByRole("button", { name: "Carte des choix" }).count()) === 0, "la carte des choix est encore une présentation du Plan");
      await page.getByPlaceholder("Nouvelle scène…").fill("La cour");
      await page.getByPlaceholder("Nouvelle scène…").press("Enter");
      await until(async () => (await page.locator(".plan-section-number").count()) === 1, "la scène n'a pas son numéro de section");

      // Le canevas est la carte des choix : une scène après la première (avec son choix), puis une fin.
      await h.view(1);
      const sceneCards = page.locator(".react-flow__node-card:has(.card.type-scene)");
      await until(async () => (await sceneCards.count()) === 1, "la scène n'est pas sur le canevas");
      await until(() => sceneCards.first().locator(".choice-tag.is-start").isVisible(), "la première scène n'est pas marquée « Départ » sur le canevas");
      await until(async () => (await sceneCards.first().locator(".card-section").textContent()) === "1", "la première scène n'a pas le numéro 1 sur sa carte");
      await sceneCards.first().getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Nouvelle scène après celle-ci" }).click();
      await until(async () => (await sceneCards.count()) === 2, "« Nouvelle scène après celle-ci » n'a pas créé de seconde scène");
      const arrows = page.locator(".react-flow__edge.choice-edge");
      await until(async () => (await arrows.count()) === 1, "pas de flèche de choix entre les deux scènes");
      const first = await sceneCards.first().getAttribute("data-id");
      const second = (await sceneCards.evaluateAll((els) => els.map((e) => e.dataset.id))).find((id) => id !== first);
      const secondCard = page.locator(`.react-flow__node-card[data-id="${second}"]`);
      await secondCard.getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Ajouter un choix « Fin »" }).click();
      await until(() => secondCard.locator(".choice-tag.is-end").isVisible(), "la seconde scène n'est pas marquée « Fin »");
      // Lot 14 : la fin devient une bonne fin par le menu ⋯ de la carte, écrite `#good` dans le bloc.
      await secondCard.getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "En faire une bonne fin" }).click();
      await until(async () => (await secondCard.locator(".choice-tag.is-end.is-good").textContent()) === "Bonne fin", "la seconde scène n'est pas marquée « Bonne fin »");
      await h.saved((f) => (f[`manuscrit/${second}.md`] ?? "").includes("-> END #good"), "la bonne fin n'est pas écrite #good");
      await h.saved((f) => {
        const blocks = Object.entries(f).filter(([k]) => k.startsWith("manuscrit/")).map(([, v]) => v);
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        const wires = (meta.links ?? []).length;
        return blocks.length === 2 && blocks.every((v) => v.includes("```choix")) && (f[`manuscrit/${second}.md`] ?? "").includes("-> END") && wires === 0 && !meta.choiceMap;
      }, "les choix ne sont pas enregistrés en bloc ```choix (avec -> END pour la fin), ou une flèche est devenue un fil");
      // Une flèche choisie par son étiquette en pilule : son bandeau, dont le texte s'écrit dans le bloc de la scène.
      const pill = page.locator(".edge-pill");
      await until(async () => (await pill.count()) === 1, "l'étiquette du choix n'est pas une pilule");
      await pill.first().click();
      const edgeText = page.locator(".choice-edge-editor").getByRole("textbox", { name: "Texte du choix", exact: true });
      await until(() => edgeText.isVisible(), "choisir une flèche n'ouvre pas son bandeau");
      await edgeText.fill("Avancer");
      await edgeText.press("Enter");
      await h.saved((f) => (f[`manuscrit/${first}.md`] ?? "").includes("[Avancer]"), "le texte du choix tapé sur le canevas n'est pas enregistré");
      await until(async () => (await pill.first().textContent()) === "Avancer", "la pilule ne montre pas le texte du choix");
      await h.view(2);

      // Lecture depuis les sections du livre : le choix puis la fin.
      await page.getByRole("button", { name: "Lire l’histoire" }).click();
      const play = page.locator(".play-panel");
      await until(async () => (await play.locator(".play-choices button").count()) === 1, "la lecture ne propose pas le choix de la première scène");
      await page.keyboard.press("1");
      await until(async () => (await play.locator(".play-chose").count()) === 1, "la touche 1 n'a pas choisi");
      await play.locator(".play-choices button").first().click();
      await until(() => play.getByText("Fin de l’histoire.").isVisible(), "la lecture n'arrive pas à la fin");
      await play.getByRole("button", { name: "Revenir au choix précédent" }).click();
      await until(async () => (await play.locator(".play-choices button").count()) === 1, "« Revenir au choix précédent » ne rend pas le choix");
      await page.keyboard.press("Escape");

      // Manuscrit : le texte du choix se tape dans l'encadré, il est enregistré, puis relu.
      await h.view(4);
      const label = page.getByRole("textbox", { name: "Texte du choix 1" }).first();
      await until(() => label.isVisible(), "pas d'encadré des choix dans le Manuscrit");
      const marks = await page.locator(".scene-mark-label").allTextContents();
      assert(marks.length === 2 && marks[0].startsWith("1. ") && marks[1].startsWith("2. "), `repères des scènes dans le Manuscrit : ${marks.join(" | ")}`);
      await label.fill("Descendre au puits");
      await label.press("Tab");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("manuscrit/") && v.includes("[Descendre au puits]")), "le texte du choix n'est pas enregistré");
      await h.reloadAndOpen();
      await h.view(4);
      await until(async () => (await page.getByRole("textbox", { name: "Texte du choix 1" }).first().inputValue()) === "Descendre au puits", "après rechargement, le texte du choix a changé");
      // Mode code : le bloc tel qu'il est écrit, modifiable ; « Voir les choix » montre le changement.
      await page.getByRole("button", { name: "Voir le code" }).first().click();
      const code = page.getByRole("textbox", { name: "Code des choix de la scène" }).first();
      await until(async () => (await code.inputValue()).includes("[Descendre au puits]"), "le code du bloc ne montre pas le choix");
      await code.fill((await code.inputValue()).replace("[Descendre au puits]", "[Descendre au fond]"));
      await page.getByRole("button", { name: "Voir les choix" }).first().click();
      await until(async () => (await page.getByRole("textbox", { name: "Texte du choix 1" }).first().inputValue()) === "Descendre au fond", "le choix modifié dans le code n'est pas repris");
      await page.getByRole("button", { name: "Voir les choix" }).first().click().catch(() => {});

      // Outils du roman linéaire masqués : ni chapitre ni fusion dans le menu, ni ruban.
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      assert((await page.getByRole("menuitem", { name: /Nouveau chapitre/ }).count()) === 0, "« Nouveau chapitre » est proposé dans un roman interactif");
      assert((await page.getByRole("menuitem", { name: /Fusionner/ }).count()) === 0, "« Fusionner » est proposé dans un roman interactif");
      await page.keyboard.press("Escape");
      assert((await page.locator("nav.ribbon").count()) === 0, "le ruban du récit est affiché dans un roman interactif");

      // Couper une scène (Entrée deux fois) : la scène coupée mène à la nouvelle par « Continuer ».
      const scenesBefore = Object.keys(await h.files()).filter((k) => k.startsWith("cartes/")).length;
      await page.locator(".ms-page .ProseMirror p").first().click();
      await page.keyboard.type("Avant la coupure.");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Après la coupure.");
      await h.saved((f) => {
        const cards = Object.keys(f).filter((k) => k.startsWith("cartes/"));
        const before = Object.values(f).find((v) => v.includes("Avant la coupure.") && v.includes("```choix"));
        return cards.length === scenesBefore + 1 && !!before && /\* \[\] -> \S+/.test(before);
      }, "la scène coupée n'a pas de « Continuer » vers la nouvelle");
      await page.getByRole("button", { name: "Annuler", exact: true }).first().click();
      await h.saved((f) => {
        const cards = Object.keys(f).filter((k) => k.startsWith("cartes/"));
        const text = Object.values(f).find((v) => v.includes("Avant la coupure."));
        return cards.length === scenesBefore && !!text && text.includes("Après la coupure.") && !/\* \[\] -> /.test(text);
      }, "annuler la coupure laisse un « Continuer » ou une scène de trop");

      // Un roman ordinaire ne voit rien de tout cela.
      await page.locator(".topbar .tb-back").click();
      await openNewForm(page);
      await page.locator(".home-form input[type=text]").fill("Roman ordinaire");
      await page.locator('.home-kinds input[value="roman"]').check();
      await page.locator(".home-create").click();
      await h.canvas();
      await h.view(2);
      await h.wait(300);
      assert((await page.locator(".sq-modes").getByRole("button", { name: "Frise", exact: true }).count()) === 1, "un roman ordinaire n'a pas la frise");
      assert((await page.getByRole("button", { name: "Carte des choix" }).count()) === 0, "un roman ordinaire montre la carte des choix");
      await h.view(4);
      await page.getByPlaceholder("Titre de la première scène…").fill("Le phare");
      await page.getByRole("button", { name: "Créer la scène" }).click();
      await until(() => page.locator(".ms-page .ProseMirror").isVisible(), "pas d'éditeur dans le Manuscrit");
      assert((await page.locator(".scene-mark-label").count()) === 0, "un roman ordinaire montre le repère des scènes");
    },
  },
  {
    name: "roman interactif : la pilule d'une flèche qui passe derrière une autre scène reste cliquable",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        const key = "cosmos:reglages";
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        if (!saved.experimental?.interactive) localStorage.setItem(key, JSON.stringify({ ...saved, lang: "fr", experimental: { interactive: true } }));
      });
      await h.home();
      await openNewForm(page);
      await page.locator(".home-form input[type=text]").fill("Trois scènes");
      await page.locator('.home-kinds input[value="interactive"]').check();
      await page.locator(".home-create").click();
      await h.canvas();
      await h.view(2);
      await page.getByPlaceholder("Nouvelle scène…").fill("A");
      await page.getByPlaceholder("Nouvelle scène…").press("Enter");
      await h.view(1);
      const cards = page.locator(".react-flow__node-card:has(.card.type-scene)");
      await until(async () => (await cards.count()) === 1, "la scène A n'est pas sur le canevas");
      const idA = await cards.first().getAttribute("data-id");
      const cardA = page.locator(`.react-flow__node-card[data-id="${idA}"]`);
      // A, puis B à sa droite, puis C à droite de B : la flèche A → C passe derrière B.
      await cardA.getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Nouvelle scène après celle-ci" }).click();
      await until(async () => (await cards.count()) === 2, "pas de scène B");
      const idB = (await cards.evaluateAll((els) => els.map((e) => e.dataset.id))).find((id) => id !== idA);
      await page.locator(`.react-flow__node-card[data-id="${idB}"]`).getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Nouvelle scène après celle-ci" }).click();
      await until(async () => (await cards.count()) === 3, "pas de scène C");
      await cardA.getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: "Ajouter un choix vers…" }).click();
      await page.locator(".choice-picker button", { hasText: /^3\./ }).click();
      const pills = page.locator(".edge-pill");
      await until(async () => (await pills.count()) === 3, "les trois choix n'ont pas leur pilule");
      await page.waitForTimeout(300);
      // Tout le canevas à l'écran.
      await page.locator(".react-flow__controls-fitview").click();
      await page.waitForTimeout(500);
      // Chaque pilule est sous le pointeur à sa place (aucune carte ne la couvre) et ouvre le bandeau de son choix.
      for (let i = 0; i < 3; i++) {
        const pill = pills.nth(i);
        const r = await pill.boundingBox();
        assert(r, `la pilule ${i + 1} n'est pas dessinée`);
        const on = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".edge-pill"), [r.x + r.width / 2, r.y + r.height / 2]);
        assert(on, `la pilule ${i + 1} (${await pill.getAttribute("aria-label")}) est couverte par une carte`);
        await pill.click();
        await until(() => page.locator(".choice-edge-editor").isVisible(), `la pilule ${i + 1} n'ouvre pas son bandeau`);
        await page.keyboard.press("Escape");
      }
    },
  },
  {
    name: "roman interactif : l'exemple « Le Puits » s'ouvre sur sa visite et sa carte des choix",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        const key = "cosmos:reglages";
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        if (!saved.experimental?.interactive) localStorage.setItem(key, JSON.stringify({ ...saved, lang: "fr", experimental: { interactive: true } }));
      });
      await h.home();
      await page.getByRole("button", { name: "Essayer « Le Puits », un roman interactif" }).click();
      await page.getByRole("heading", { name: "Le canevas est la carte de l’histoire" }).waitFor({ timeout: 20_000 });
      await until(async () => (await page.locator(".react-flow__node").count()) > 20, "les scènes du Puits ne sont pas sur le canevas");
      await page.getByRole("button", { name: "Suivant", exact: true }).click();
      await page.getByRole("heading", { name: "Les choix se lisent en fin de scène" }).waitFor();
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").interactive === true && !Object.values(f).some((v) => v.includes("data-ia")));
      // Les gravures sont dans medias/ : la première scène s'ouvre sur la sienne, et la Bible a sa couverture.
      await page.getByRole("button", { name: "Fermer la visite" }).click();
      await h.view(4);
      await until(async () => (await page.locator(".ms-page img").count()) > 0 && (await page.locator(".ms-page img").first().evaluate((img) => img.naturalWidth > 0)), "les images du Puits ne s'affichent pas");
      await page.screenshot({ path: "scripts/e2e/captures/puits-manuscrit.png" });
      await h.view(3);
      await page.waitForTimeout(800);
      await page.screenshot({ path: "scripts/e2e/captures/puits-bible.png" });
    },
  },
  {
    name: "roman interactif (#103, #104) : choix fermés montrés en lecture, et lecture reprise après une correction",
    async run(h) {
      const { page } = h;
      await page.addInitScript(() => {
        const key = "cosmos:reglages";
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        if (!saved.experimental?.interactive) localStorage.setItem(key, JSON.stringify({ ...saved, lang: "fr", experimental: { interactive: true } }));
      });
      // Deux choix rejoignent « Le puits » ; seul le premier donne la clé, que demande le coffre.
      const twee = [
        ":: StoryTitle\nLe coffre\n",
        ':: StoryData\n{"start": "La cour", "format": "SugarCube"}\n',
        ":: La cour\nIl fait nuit.\n<<link [[Prendre la clé->Le puits]]>><<set $cle to true>><</link>>\n[[Aller au puits->Le puits]]\n",
        ":: Le puits\nL’eau est noire.\n<<if $cle>>[[Ouvrir le coffre->La lettre]]<</if>>\n[[Remonter->La cour]]\n",
        ":: La lettre\nUne lettre.\n",
      ].join("\n");
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…", exact: true }).click();
      await (await chooser).setFiles({ name: "coffre.twee", mimeType: "text/plain", buffer: Buffer.from(twee) });
      await page.locator(".topbar, .rail-bar").first().waitFor({ timeout: 20_000 });
      await h.saved((f) => Object.values(f).some((v) => /\{ cle \} \[Ouvrir le coffre\]/.test(v)), "le coffre n'est pas un choix à condition");
      await h.view(2);
      await page.getByRole("button", { name: "Lire l’histoire" }).click();
      const play = page.locator(".play-panel");
      const open = play.locator(".play-choices:not(.is-closed) button");
      await until(async () => (await open.count()) === 2, "la cour ne propose pas deux choix");
      await open.filter({ hasText: "Aller au puits" }).click();
      // Arrivé sans la clé : le coffre est fermé, et la raison est dite.
      const closed = play.locator(".play-closed");
      await until(async () => (await closed.count()) === 1, "le choix fermé n'est pas montré");
      const shown = (await closed.first().textContent()) ?? "";
      assert(/Ouvrir le coffre/.test(shown) && /avec «\s?cle\s?»/.test(shown), `choix fermé : ${shown}`);
      // La case le cache, pour lire comme un lecteur.
      await play.getByRole("checkbox", { name: "Montrer les choix fermés" }).uncheck();
      await until(async () => (await closed.count()) === 0, "décochée, la case ne cache pas les choix fermés");
      await play.getByRole("checkbox", { name: "Montrer les choix fermés" }).check();
      await page.keyboard.press("Escape");
      // Rouverte, la lecture propose de reprendre : un clic rejoue « Aller au puits ».
      await page.getByRole("button", { name: "Lire l’histoire" }).click();
      const resume = play.getByRole("button", { name: "Reprendre là où j’en étais (1 choix)" });
      await until(() => resume.isVisible(), "la lecture rouverte ne propose pas de reprendre");
      await resume.click();
      await until(async () => (await play.locator(".play-chose").allTextContents()).join("|") === "› Aller au puits", "la reprise n'a pas rejoué le choix");
      await until(async () => (await closed.count()) === 1, "après la reprise, le choix fermé n'est plus montré");
      assert(!(await resume.isVisible()), "le bouton de reprise reste après la reprise");
      // « Revenir au choix précédent » marche après une reprise.
      await play.getByRole("button", { name: "Revenir au choix précédent" }).click();
      await until(async () => (await open.count()) === 2, "après une reprise, le retour ne rend pas les choix de la cour");
    },
  },
  {
    name: "roman interactif (lots 5, 7, 8 et 9) : import Twee, lecture, « Vérifier », page web jouable, livre-jeu EPUB et livre broché, Ink",
    async run(h) {
      const { page } = h;
      const fs = await import("node:fs");
      await page.addInitScript(() => {
        const key = "cosmos:reglages";
        const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
        if (!saved.experimental?.interactive) localStorage.setItem(key, JSON.stringify({ ...saved, lang: "fr", experimental: { interactive: true } }));
      });
      const twee = [
        ":: StoryTitle\nLe Puits\n",
        ':: StoryData\n{"start": "La cour"}\n',
        ":: La cour\nIl fait nuit dans la cour.\n[[Descendre au puits->Le puits]]\n[[Rentrer->La maison]]\n",
        ":: Le puits\nL’eau est noire.\n[[Remonter->La cour]]\n",
        ":: La maison\nTu t’endors.\n",
        ":: Oubliée\nPersonne ne vient ici.\n",
      ].join("\n");
      await h.home();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Importer…", exact: true }).click();
      await (await chooser).setFiles({ name: "puits.twee", mimeType: "text/plain", buffer: Buffer.from(twee) });
      // Un import ouvre le Manuscrit.
      await page.locator(".topbar, .rail-bar").first().waitFor({ timeout: 20_000 });
      await h.saved((f) => {
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        const texts = Object.entries(f).filter(([k]) => k.startsWith("manuscrit/")).map(([, v]) => v).join("\n");
        return meta.interactive === true && meta.title === "Le Puits" && /\[Descendre au puits\] -> /.test(texts) && /Personne ne vient ici/.test(texts);
      }, "le fichier Twee n'est pas devenu un roman interactif avec ses choix");

      // Lecture : choix au clavier et à la souris, jusqu'à la fin.
      await h.view(2);
      await until(async () => (await page.locator(".plan-section-number").count()) === 4, "les sections du livre ne sont pas quatre");
      const numbers = await page.locator(".plan-section-number").allTextContents();
      assert(numbers.join(",") === "1,2,3,4", `sections pas dans l'ordre de leurs numéros : ${numbers.join(",")}`);
      // Lot 12 : les numéros sont figés dans cosmos.json ; on en change un (il est gardé), puis on renumérote.
      await h.saved((f) => Object.keys(JSON.parse(f["cosmos.json"] ?? "{}").sections ?? {}).length === 4, "les numéros des sections ne sont pas gardés dans cosmos.json");
      // Le titre d'une scène est un champ : on retrouve sa ligne par sa valeur.
      const puitsId = await page.locator(".plan-scene").evaluateAll((els) => els.find((e) => [...e.querySelectorAll("input, textarea")].some((f) => f.value === "Le puits"))?.dataset.scene);
      const puitsRow = page.locator(`.plan-scene[data-scene="${puitsId}"]`);
      const numberButton = puitsRow.locator("button.plan-section-number");
      const numberName = (await numberButton.getAttribute("aria-label")) ?? "";
      assert(/^Numéro de «\s?Le puits/.test(numberName), `nom du bouton du numéro : ${JSON.stringify(numberName)}`);
      await numberButton.click();
      const numberField = puitsRow.locator("input.plan-section-number");
      await numberField.fill("2");
      await numberField.press("Enter");
      await h.saved((f) => {
        const meta = JSON.parse(f["cosmos.json"] ?? "{}");
        return new Set(Object.values(meta.sections ?? {})).size === 4 && (meta.sectionLocks ?? []).length === 1;
      }, "le numéro tapé n'est pas gardé");
      await until(async () => (await puitsRow.locator(".plan-section-number").textContent())?.trim() === "2", "Le puits n'a pas pris le numéro 2");
      await page.getByRole("button", { name: "Renuméroter", exact: true }).click();
      await page.getByRole("group", { name: "Refaire le mélange des numéros ?" }).getByRole("button", { name: "Renuméroter" }).click();
      await until(async () => (await puitsRow.locator(".plan-section-number").textContent())?.trim() === "2", "renuméroter a changé un numéro gardé");
      await until(() => page.locator(".plan-renumber-result").isVisible(), "renuméroter ne dit pas ce que le mélange a donné");
      await page.getByRole("button", { name: "Lire l’histoire" }).click();
      const play = page.locator(".play-panel");
      await until(() => play.getByText("Il fait nuit dans la cour.").isVisible(), "la lecture ne commence pas par la scène de départ");
      await page.keyboard.press("1");
      await until(() => play.getByText("L’eau est noire.").isVisible(), "la touche 1 ne mène pas au puits");
      await play.getByRole("button", { name: /Remonter/ }).click();
      await play.getByRole("button", { name: /Rentrer/ }).last().click();
      await until(() => play.getByText("Fin de l’histoire.").isVisible(), "la lecture n'arrive pas à la fin");
      // Lot 15 : parcours annoté. Le chemin en numéros, une note gardée en commentaire de sa scène.
      await until(async () => /^Parcours\u00a0: 1 → \d+/.test((await play.locator(".play-path-line").textContent()) ?? ""), "le parcours de lecture n'est pas écrit en numéros");
      await play.locator(".play-note-add").nth(1).click();
      const noteField = play.locator(".play-note-field");
      await noteField.fill("trop facile");
      await noteField.press("Enter");
      await play.getByRole("button", { name: "Garder les notes (1)" }).click();
      await until(() => play.getByText("1 note(s) gardée(s) en commentaires.").isVisible(), "la note du parcours n'est pas gardée");
      await h.saved((f) => Object.entries(f).some(([k, v]) => k.startsWith("commentaires/") && v.includes("Parcours de lecture\u00a0: trop facile")), "la note du parcours n'est pas enregistrée en commentaire");
      await page.keyboard.press("Escape");

      // « Vérifier » signale la scène que rien n'atteint.
      await h.view(4);
      await page.locator(".ms-meta").getByRole("button", { name: "Plus d’actions" }).click();
      await page.getByRole("menuitem", { name: /^Vérifier/ }).click();
      await until(() => page.getByText("Une scène qu’aucun choix n’atteint").first().isVisible(), "« Vérifier » ne signale pas la scène inaccessible");

      // « Organiser » range les scènes en arbre selon les choix : départ en haut, sans cadre « Scènes » ni chapitre.
      await h.view(1);
      await page.getByRole("button", { name: "Organiser le canevas" }).first().click();
      await h.wait(800);
      const tops = await page.locator(".react-flow__node-card").evaluateAll((els) =>
        Object.fromEntries(els.map((e) => [e.querySelector(".card-title")?.value ?? "", e.getBoundingClientRect().top])),
      );
      assert(tops["La cour"] < tops["Le puits"] && tops["Le puits"] === tops["La maison"] && tops["La maison"] < tops["Oubliée"], `scènes pas en arbre : ${JSON.stringify(tops)}`);
      const frameTitles = await page.locator(".frame-title").evaluateAll((els) => els.map((e) => e.value));
      assert(!frameTitles.includes("Scènes"), `cadre « Scènes » dans un roman interactif : ${frameTitles.join(", ")}`);

      // Exports.
      const exportFile = async (label) => {
        await page.getByRole("button", { name: "Exporter", exact: true }).click();
        const download = page.waitForEvent("download", { timeout: 30_000 });
        await page.locator(".export-panel").getByRole("button", { name: label }).click();
        const file = await download;
        return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
      };
      // #122 : la page web passe par sa fenêtre, où le thème se choisit et reste dans le projet.
      await page.getByRole("button", { name: "Exporter", exact: true }).click();
      await page.locator(".export-panel").getByRole("button", { name: "Page web jouable…" }).click();
      await page.locator(".wpage").getByText("Noir", { exact: true }).click();
      await h.saved((f) => JSON.parse(f["cosmos.json"] ?? "{}").webPage?.theme === "noir", "le thème de la page web n'est pas gardé dans le projet");
      // #125 : le poids est donné avant d'enregistrer.
      await until(() => page.getByText(/^Poids estimé\u00a0: /).isVisible(), "la fenêtre de la page web ne donne pas le poids", 20_000);
      const savePage = async () => {
        const download = page.waitForEvent("download", { timeout: 30_000 });
        await page.getByRole("button", { name: "Enregistrer la page" }).click();
        const file = await download;
        return { name: file.suggestedFilename(), data: fs.readFileSync(await file.path()) };
      };
      const web = await savePage();
      // #125 : l'archive pour itch.io, la page et ses images à part.
      await page.locator(".wpage").getByRole("radio", { name: /^Archive pour itch\.io \(\.zip\)/ }).check();
      const archive = await savePage();
      assert(archive.name.endsWith(".zip") && archive.data.subarray(0, 2).toString() === "PK" && archive.data.includes("index.html"), `archive de la page web : ${archive.name}`);
      assert(!archive.data.includes("data:image/"), "l'archive garde des images en data:");
      await page.locator(".wpage").getByRole("radio", { name: /^Une seule page \(\.html\)/ }).check();
      await page.keyboard.press("Escape");
      assert(web.name.endsWith(".html"), `nom de la page web : ${web.name}`);
      assert(web.data.includes("--paper: #f0f0ee;"), "la page web n'a pas le thème Noir");
      const reader = await page.context().newPage();
      await reader.route("http://127.0.0.1:9/puits.html", (r) => r.fulfill({ body: web.data, contentType: "text/html; charset=utf-8" }));
      await reader.goto("http://127.0.0.1:9/puits.html");
      // #121 : l'accueil d'abord, puis l'histoire.
      await until(() => reader.getByRole("heading", { name: "Le Puits" }).isVisible(), "la page web ne s'ouvre pas sur son accueil");
      await reader.getByRole("button", { name: "Commencer" }).click();
      await until(() => reader.getByText("Il fait nuit dans la cour.").isVisible(), "la page web ne montre pas la première scène");
      // #126 : tout au clavier ; le choix est annoncé avec son rang.
      await until(async () => /^Choix 1 sur \d+\u00a0: /.test((await reader.locator("#story .choices .sr").first().textContent()) ?? ""), "les choix n'ont pas leur rang pour les lecteurs d'écran");
      await reader.getByRole("button", { name: /Descendre au puits/ }).click();
      await until(() => reader.getByText("L’eau est noire.").isVisible(), "dans la page web, le choix ne mène pas au puits");
      await reader.reload();
      await reader.getByRole("button", { name: "Continuer" }).click();
      await until(() => reader.getByText("L’eau est noire.").isVisible(), "après rechargement, la page web n'a pas gardé la lecture");
      await reader.close();
      // L'EPUB passe par sa fenêtre (#260), sans style : un livre-jeu garde sa mise en page.
      await page.getByRole("button", { name: "Exporter", exact: true }).click();
      await page.locator(".export-panel").getByRole("button", { name: "Livre-jeu (EPUB)…" }).click();
      assert((await page.getByLabel("Style du livre").count()) === 0, "le livre-jeu EPUB propose un style");
      const gotEpub = page.waitForEvent("download", { timeout: 30_000 });
      await page.getByRole("button", { name: "Enregistrer l’EPUB" }).click();
      const epubFile = await gotEpub;
      const epub = { name: epubFile.suggestedFilename(), data: fs.readFileSync(await epubFile.path()) };
      await page.locator("dialog[open] .dialog-close button").click();
      assert(epub.name.endsWith(".epub") && epub.data.subarray(0, 2).toString() === "PK" && epub.data.includes("mimetype"), `EPUB du livre-jeu : ${epub.name}, ${epub.data.length} octets`);
      assert(epub.data.includes("rendez-vous au"), "le livre-jeu EPUB n'écrit pas « rendez-vous au »");
      // Livre-jeu imprimé : le livre broché (KDP) d'un roman interactif compose les sections à la suite.
      await page.getByRole("button", { name: "Exporter", exact: true }).click();
      // « Livre-jeu (PDF) » est l'export pour l'écran (#123, renvois cliquables) ; l'ancien PDF Courier n'existe plus.
      assert((await page.locator(".export-panel").getByRole("button", { name: "Livre-jeu (PDF)", exact: true }).count()) === 1, "« Livre-jeu (PDF) », l'export pour l'écran, n'est pas proposé");
      await page.locator(".export-panel").getByRole("button", { name: "Livre broché (KDP)…" }).click();
      const interior = page.getByRole("button", { name: "Enregistrer l’intérieur (PDF)" });
      await until(() => interior.isEnabled(), "le livre broché du livre-jeu ne se compose pas", 20_000);
      await until(() => page.getByText(/^Livre-jeu\u00a0: (aucun choix|\d+ choix montrent)/).isVisible(), "le livre broché ne dit pas si une suite est visible sur la même double page");
      const bookDownload = page.waitForEvent("download", { timeout: 30_000 });
      await interior.click();
      const bookFile = fs.readFileSync(await (await bookDownload).path());
      assert(bookFile.subarray(0, 4).toString() === "%PDF" && bookFile.length > 5000, `intérieur du livre-jeu : ${bookFile.length} octets`);
      await page.keyboard.press("Escape");
      const ink = await exportFile("Ink (.ink)");
      const inkText = ink.data.toString("utf8");
      assert(ink.name.endsWith(".ink") && /^=== la_cour ===$/m.test(inkText) && inkText.includes("Descendre au puits"), `fichier Ink : ${ink.name}\n${inkText.slice(0, 300)}`);
    },
  },
  {
    name: "fenêtres : la même croix, Échap et le clic à côté (#263)",
    async run(h) {
      const { page } = h;
      await h.example();
      const store = (id) =>
        page.evaluate(async (id) => {
          const { useCosmos } = await import("/src/store.ts");
          useCosmos.getState().setDialog(id);
        }, id);
      const open = page.locator("dialog.app-dialog[open]");
      // Le voile, dans le coin : hors de toute fenêtre.
      const outside = () => page.mouse.click(4, 4);
      for (const id of ["stats", "shortcuts", "replace", "profile", "epub", "paperback", "bibleExport", "trash"]) {
        await store(id);
        await open.waitFor();
        await until(async () => (await open.locator(".dialog-close button").count()) === 1, `la fenêtre « ${id} » n'a pas une croix, et une seule`);
        const width = await open.evaluate((d) => d.offsetWidth);
        assert([480, 760, 1040].includes(Math.round(width)), `la fenêtre « ${id} » n'a pas une des trois largeurs : ${width}`);
        await open.locator(".dialog-close button").click();
        await until(async () => (await open.count()) === 0, `la croix ne ferme pas « ${id} »`);
        await store(id);
        await open.waitFor();
        await page.keyboard.press("Escape");
        await until(async () => (await open.count()) === 0, `Échap ne ferme pas « ${id} »`);
      }
      // À lire seulement : le clic à côté ferme. Une saisie en cours ne se perd pas.
      await store("stats");
      await open.waitFor();
      await outside();
      await until(async () => (await open.count()) === 0, "le clic à côté ne ferme pas les statistiques");
      await store("replace");
      await open.locator("input").first().fill("loup");
      await outside();
      await h.wait(300);
      assert((await open.locator("input").first().inputValue()) === "loup", "le clic à côté a perdu la saisie");
      await page.keyboard.press("Escape");
    },
  },
  {
    name: "animations : elles jouent, puis se taisent si on les réduit (#265)",
    async run(h) {
      const { page } = h;
      await h.example();
      const id = await page.evaluate(() => [...document.querySelectorAll(".react-flow__node-card")].find((n) => n.getBoundingClientRect().top > 80).dataset.id);
      const act = (id, what) =>
        page.evaluate(
          async ([id, what]) => {
            const { useCosmos } = await import("/src/store.ts");
            const s = useCosmos.getState();
            if (what === "supprimer") s.deleteCard(id);
            else if (what === "ranger") {
              const rows = [...document.querySelectorAll(".ms-scenes [data-flip]")].map((e) => e.dataset.flip);
              s.stepBookScene(rows[1], "up");
            }
            await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
            return { ghost: document.querySelectorAll(".trash-ghost").length, rows: document.getAnimations().filter((a) => a.effect?.target?.dataset?.flip).length };
          },
          [id, what],
        );
      const undo = page.locator(".trash-notice").getByRole("button", { name: "Annuler" });
      assert((await act(id, "supprimer")).ghost === 1, "la carte supprimée ne devient pas une corbeille");
      await until(async () => (await page.locator(".trash-ghost").count()) === 0, "la copie de la carte reste à l'écran");
      await undo.click();
      await until(async () => (await h.node(id).count()) === 1, "« Annuler » ne rend pas la carte");
      await until(async () => (await page.locator(".trash-ghost").count()) === 0, "la copie de la carte reste après « Annuler »");
      await h.view(4);
      await page.locator(".ms-scenes [data-flip]").nth(1).waitFor();
      assert((await act(id, "ranger")).rows >= 2, "les scènes du manuscrit ne glissent pas à leur nouvelle place");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await h.wait(500);
      assert((await act(id, "ranger")).rows === 0, "une scène glisse malgré « Réduire les animations »");
      await h.view(1);
      await h.node(id).waitFor();
      assert((await act(id, "supprimer")).ghost === 0, "la corbeille s'anime malgré « Réduire les animations »");
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Exécution

const filters = process.argv.slice(2).map((s) => s.toLowerCase());
const chosen = filters.length ? scenarios.filter((s) => filters.some((f) => s.name.toLowerCase().includes(f))) : scenarios;
if (!chosen.length) {
  console.error("Aucun scénario ne correspond à :", filters.join(" "));
  process.exit(2);
}

let server;
let browser;
const results = [];
try {
  server = await startVite();
  const executablePath = findChromium();
  browser = await chromium.launch({ headless: !process.env.E2E_HEADED, executablePath, args: ["--no-sandbox"] });
  console.log(`MondoWrite servi sur ${server.url}, ${chosen.length} scénario(s)\n`);

  for (const sc of chosen) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "fr-FR", colorScheme: "light", ...sc.context });
    // Rien ne sort vers Internet (exemples en ligne, photos, IA) : les tests ne dépendent pas du réseau.
    await context.route(/^(?!https?:\/\/(127\.0\.0\.1|localhost)[:/])/, (r) => r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    // E2E_THROTTLE=6 : processeur ralenti, comme pendant la suite complète sur une machine chargée (les boucles
    // de rendus ne s'y montrent souvent qu'à ce moment-là).
    if (process.env.E2E_THROTTLE) {
      const cdp = await context.newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.E2E_THROTTLE) });
    }
    const errors = [];
    // E2E_TRACE=1 : la pile JavaScript des deux premiers « Maximum update depth », pour trouver le setState en cause.
    if (process.env.E2E_TRACE) {
      await page.addInitScript(() => {
        const error = console.error;
        let shown = 0;
        console.error = (...args) => {
          if (shown < 2 && /Maximum update/.test(String(args[0]))) {
            shown++;
            error.call(console, `STACK ${new Error().stack}`);
          }
          error.apply(console, args);
        };
      });
    }
    page.on("pageerror", (e) => errors.push(`erreur de la page : ${e.message}`));
    page.on("console", (m) => {
      const text = m.text();
      if (process.env.E2E_TRACE && text.startsWith("STACK")) console.log(text.slice(0, 5000));
      if (NOISE.some((r) => r.test(text))) return;
      if (m.type() === "error" || (m.type() === "warning" && REACT_ERRORS.some((r) => r.test(text)))) errors.push(`console.${m.type()} : ${text.split("\n")[0].slice(0, 300)}`);
    });
    const started = Date.now();
    let failure = null;
    try {
      await sc.run(helpers(page, server.url));
      await page.waitForTimeout(300); // une erreur levée juste après la dernière action
    } catch (e) {
      failure = e instanceof Failure ? e.message : `${e.message.split("\n").slice(0, 4).join(" | ")}`;
    }
    if (!failure && errors.length) failure = errors[0];
    if (failure) {
      mkdirSync(SHOTS, { recursive: true });
      const file = join(SHOTS, `${results.length + 1}.png`);
      await page.screenshot({ path: file }).catch(() => {});
      failure += `\n      capture : ${file}`;
      if (errors.length > 1) failure += `\n      ${errors.length} erreurs de la page, dont : ${errors.slice(0, 3).join(" ; ")}`;
    }
    const known = KNOWN.has(sc.name);
    results.push({ name: sc.name, failure, known });
    const secs = ((Date.now() - started) / 1000).toFixed(1);
    if (!failure) console.log(`  ✓ ${sc.name} (${secs} s)${known ? "  [connu comme cassé, mais passe : retirer de KNOWN]" : ""}`);
    else console.log(`  ${known ? "~" : "✗"} ${sc.name} (${secs} s)${known ? "  [bogue connu]" : ""}\n      ${failure}`);
    await context.close();
  }
} catch (e) {
  console.error(`\nLes tests n'ont pas pu tourner : ${e.message}`);
  if (/Executable doesn't exist|browserType.launch/.test(e.message)) console.error("Installe Chromium : npx playwright-core install chromium (ou indique CHROMIUM=<chemin>).");
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  server?.child.kill();
}

if (results.length) {
  const failed = results.filter((r) => r.failure && !r.known);
  const known = results.filter((r) => r.failure && r.known);
  const passed = results.filter((r) => !r.failure);
  console.log(`\n${passed.length} réussi(s), ${failed.length} échoué(s)${known.length ? `, ${known.length} bogue(s) connu(s)` : ""} sur ${results.length}.`);
  if (failed.length) process.exitCode = 1;
}
