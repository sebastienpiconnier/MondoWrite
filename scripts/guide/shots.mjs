// Captures d'écran du guide (docs/guide/images/<langue>/), prises sur le projet d'exemple et sur un court
// scénario importé (docs/guide/exemples/). Il faut l'app servie sur http://localhost:4319 :
//   npm run build && npx vite preview --port 4319
// puis : node scripts/guide/shots.mjs fr   (ou en, es)

import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const LANG = process.argv[2] || "fr";
const FR = LANG === "fr";
const ES = LANG === "es";
// Le texte de la langue des captures : français, anglais ou espagnol.
const T = (fr, en, es) => (FR ? fr : ES ? es : en);
const root = resolve(import.meta.dirname, "../..");
const OUT = join(root, "docs/guide/images", LANG);
const SAMPLE = join(root, "docs/guide/exemples", FR ? "chaperon.fountain" : ES ? "chaperon.es.fountain" : "chaperon.en.fountain");
const URL = process.env.GUIDE_URL || "http://localhost:4319/";
const only = process.argv[3] ? new Set(process.argv[3].split(",")) : null;
mkdirSync(OUT, { recursive: true });

// Chromium : celui indiqué par CHROMIUM, sinon le Google Chrome installé sur la machine.
const browser = await chromium.launch(
  process.env.CHROMIUM
    ? { executablePath: process.env.CHROMIUM, args: ["--no-sandbox", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"] }
    : { channel: "chrome" },
);
let page;
async function open(o = {}) {
  page = await browser.newPage({ viewport: o.viewport ?? { width: 1440, height: 900 }, deviceScaleFactor: o.scale ?? 1.5, locale: FR ? "fr-FR" : ES ? "es-ES" : "en-US", colorScheme: o.scheme ?? "light", hasTouch: !!o.touch, isMobile: !!o.mobile, acceptDownloads: true });
  page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
}
const wait = (ms) => page.waitForTimeout(ms);
async function shot(name, o = {}) {
  if (only && !only.has(name)) return;
  await wait(o.wait ?? 350);
  const opts = { path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 82 };
  if (o.el) await page.locator(o.el).first().screenshot(opts);
  else if (o.clip) await page.screenshot({ ...opts, clip: o.clip });
  else await page.screenshot(opts);
  console.log("shot", name);
}
async function union(sels, pad = 24) {
  const boxes = [];
  for (const s of sels) {
    const loc = typeof s === "string" ? page.locator(s).first() : s;
    const b = await loc.boundingBox({ timeout: 3000 }).catch(() => null);
    if (b) boxes.push(b);
  }
  const vp = page.viewportSize();
  const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad), y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const x1 = Math.min(vp.width, Math.max(...boxes.map((b) => b.x + b.width)) + pad), y1 = Math.min(vp.height, Math.max(...boxes.map((b) => b.y + b.height)) + pad);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
async function scrollToText(text, offset = 70) {
  return page.evaluate(([t, off]) => {
    const all = [...document.querySelectorAll("article, section, li, div")].filter((a) => a.textContent.includes(t));
    const el = all.filter((a) => !all.some((b) => b !== a && a.contains(b))).pop();
    if (!el) return false;
    const target = el.closest("article") ?? el;
    let p = target.parentElement;
    while (p && !(p.scrollHeight > p.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
    const scroller = p ?? document.scrollingElement;
    scroller.scrollTop = Math.max(0, target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - off);
    return true;
  }, [text, offset]);
}
const step = async (name, fn) => { try { await fn(); } catch (e) { console.log("ÉCHEC", name, e.message.split("\n").slice(0, 3).join(" | ")); } };
const view = async (v) => { await page.locator("nav button, [aria-label] button", { hasText: v }).first().click(); await wait(1000); };
// Toutes les fenêtres ont la même croix (.dialog-close, #263). Échap en dernier recours, pour qu'une fenêtre restée ouverte
// ne bloque pas les étapes suivantes.
async function closeDialog() {
  const b = page.locator("dialog[open] .dialog-close button").first();
  if (await b.count()) await b.click({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 3 && (await page.locator("dialog[open]").count()); i++) { await page.keyboard.press("Escape"); await wait(200); }
}
const bg = async () => { await page.mouse.click(900, 200); await wait(200); };
// Zoom au pincement (molette + Ctrl) : la molette seule déplace le canevas.
async function zoomAt(x, y, steps) {
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  for (let i = 0; i < steps; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await wait(500);
}
// Amène une carte en haut à gauche du canevas, puis zoome sur elle (son coin reste en place).
async function zoomOnCard(text, steps = 2) {
  const box = await node(text).boundingBox();
  if (!box) return;
  await page.mouse.move(700, 500);
  await page.mouse.wheel(box.x - 40, box.y - 130);
  await wait(400);
  await zoomAt(40, 130, steps);
}
const fit = async () => { await page.getByRole("button", { name: "Fit View" }).click(); await wait(400); };
const node = (text) => page.locator(".react-flow__node", { hasText: text }).first();
// Menu « ⋯ » (1.11.1) : ouvrir celui de `scope`, puis choisir l'entrée.
async function moreItem(scope, name) { await page.locator(`${scope} .more-button`).first().click(); await wait(250); await page.getByRole("menuitem", { name }).first().click(); }
// Menu de l'app (#57) : le bouton des Réglages ouvre d'abord un menu (Réglages…, Corbeille, aide, À propos).
async function appMenu(name) { await page.getByRole("button", { name: T("Réglages et aide", "Settings and help", "Ajustes y ayuda") }).click(); await wait(250); await page.getByRole("menuitem", { name }).first().click(); await wait(250); }
// Onglet des Réglages (1.11.1).
async function settingsTab(name) { await page.getByRole("tab", { name, exact: true }).click(); await wait(200); }
async function cardButton(text, label) { const n = node(text); await n.hover(); await n.getByRole("button", { name: label }).click(); }

async function startExample(profile = true) {
  await page.goto(URL);
  await wait(600);
  if (profile) {
    // Le profil se remplit dans la fenêtre « Toi, l'auteur », ouverte sous « Nouveau projet » tant qu'il est vide.
    await page.getByRole("button", { name: T("Renseigner mon profil", "Fill in my profile", "Completar mi perfil") }).click();
    await wait(300);
    await page.getByLabel(T("Prénom", "First name", "Nombre"), { exact: true }).fill("Charles");
    await page.getByLabel(T("Nom", "Last name", "Apellidos"), { exact: true }).fill("Perrault");
    await page.getByLabel(T("Courriel", "Email", "Correo electrónico")).fill(T("charles.perrault@exemple.fr", "charles.perrault@example.com", "charles.perrault@ejemplo.es"));
    await page.locator(".home-create, dialog[open] button", { hasText: T("Enregistrer", "Save", "Guardar") }).first().click();
  }
  await page.locator(".ghost-button, .home-nav-item", { hasText: T("Essayer avec un exemple", "Try with an example", "Probar con un ejemplo") }).click();
  await wait(1500);
}
async function closeTour() {
  const b = page.getByRole("button", { name: T("Fermer la visite", "Close the tour", "Cerrar la visita") });
  if (await b.count()) await b.click();
  await wait(300);
}

// Textes du projet d'exemple, dans la langue de l'interface.
const D = {
  wolf: T("Compère le Loup", "Old Father Wolf", "El compadre Lobo"),
  idea: T("Et si on racontait", "What if we told", "¿Y si contáramos"),
  meeting: T("La rencontre dans le bois", "The meeting in the woods", "El encuentro en el bosque"),
  mother: T("Elle a cuit des galettes", "She has baked cakes", "Ha hecho tortas"),
  grandma: T("Elle est malade et garde le lit", "She is ill and keeps to her bed", "Está enferma y guarda cama"),
  newTitle: T("Le bûcheron", "The woodcutter", "El leñador"),
  newBody: T("Il coupe du bois avec son frère. Il a vu passer ", "He chops wood with his brother. He saw ", "Corta leña con su hermano. Ha visto pasar a "),
  mention: T("@Lou", "@The Wo", "@El Lo"),
  after: T(" ce matin.", " this morning.", " esta mañana."),
  search: T("galette", "cake", "torta"),
  find: T("Mère-grand", "Grandmother", "Abuela"),
  repl: T("grand-mère", "Granny", "Abuelita"),
  lastLine: T("C'est pour te manger.", "All the better to eat you with.", "Son para comerte."),
};

// ---------------------------------------------------------------------------------------------------
// Accueil, visite, canevas
await open();
await page.goto(URL);
await wait(800);
await shot("accueil-vide");
// La fenêtre du profil, à moitié remplie.
await page.getByRole("button", { name: T("Renseigner mon profil", "Fill in my profile", "Completar mi perfil") }).click();
await wait(300);
await page.getByLabel(T("Prénom", "First name", "Nombre"), { exact: true }).fill("Charles");
await page.getByLabel(T("Nom", "Last name", "Apellidos"), { exact: true }).fill("Perrault");
await shot("profil", { el: "dialog[open]" });
await page.keyboard.press("Escape");
await wait(300);
await startExample();
await shot("visite");
await closeTour();
await shot("canevas");

await step("cartes", async () => {
  await page.mouse.move(1300, 720);
  await page.mouse.wheel(0, -500);
  await wait(500);
  await page.mouse.dblclick(1080, 230);
  await wait(700);
  await page.keyboard.type(D.newTitle);
  await page.evaluate(() => document.activeElement.closest(".react-flow__node").setAttribute("data-shot", "new"));
  await wait(400);
  await page.keyboard.press("Enter");
  await wait(400);
  await page.keyboard.type("/");
  await wait(400);
  const n = page.locator("[data-shot=new]");
  await shot("carte-type", { clip: await union([n, "[role=menu], [role=listbox]"]) });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(D.newBody);
  await page.keyboard.type(D.mention);
  await wait(400);
  await shot("carte-mention", { clip: await union([n, "[role=listbox], .suggestion-menu"]) });
  await page.keyboard.press("Enter");
  await page.keyboard.type(D.after);
  await page.mouse.click(1000, 120);
  await wait(400);
  await shot("carte-mention-faite", { clip: await union([n], 60) });
  await fit();
});
await step("nouvelle carte", async () => {
  await page.locator(".add-card-main").click();
  await wait(300);
  await shot("nouvelle-carte-menu", { clip: await union([".add-card-main", "[role=menu]"]) });
  await page.keyboard.press("Escape");
});
await step("fils", async () => {
  await zoomOnCard(T("La plus jolie petite fille", "The prettiest little girl", "La niña más bonita"));
  await shot("canevas-fils", { clip: { x: 0, y: 70, width: 1200, height: 700 } });
  await fit();
});
await step("fils masqués", async () => {
  await page.getByRole("button", { name: T("Masquer les fils", "Hide threads", "Ocultar los hilos") }).click();
  await wait(300);
  // La carte du personnage (son nom figure aussi dans d'autres cartes) : celle dont le titre est exactement ce nom.
  const name = T("Le Petit Chaperon rouge", "Little Red Riding Hood", "Caperucita Roja");
  const id = await page.evaluate((n) => [...document.querySelectorAll(".react-flow__node")].find((el) => [...el.querySelectorAll("textarea, input")].some((f) => f.value.trim() === n))?.getAttribute("data-id"), name);
  await page.locator(`.react-flow__node[data-id="${id}"] .card-links-toggle`).click();
  await zoomOnCard(T("La plus jolie petite fille", "The prettiest little girl", "La niña más bonita"));
  await shot("fils-masques", { clip: { x: 0, y: 70, width: 1200, height: 700 } });
  await page.getByRole("button", { name: T("Masquer les fils", "Hide threads", "Ocultar los hilos") }).click();
  await fit();
});
await step("menu carte", async () => {
  const n = node(D.wolf);
  await n.hover();
  await n.getByRole("button", { name: T("Plus d’actions", "More actions", "Más acciones") }).click();
  await wait(300);
  await shot("carte-menu", { clip: await union([n, page.locator("[role=menu]").first()]) });
  await page.keyboard.press("Escape");
  await bg();
});
await step("filtre", async () => {
  const b = page.getByRole("button", { name: T("Filtrer les cartes", "Filter cards", "Filtrar las tarjetas") });
  await b.click();
  await wait(300);
  await shot("filtre", { clip: await union([page.locator(".filter-panel, [role=dialog], [role=group]").last(), b], 30) });
  await page.keyboard.press("Escape");
});
await step("sélection et cadre", async () => {
  await page.keyboard.down("Shift");
  await page.mouse.move(120, 150);
  await page.mouse.down();
  await page.mouse.move(640, 430, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  await wait(400);
  await shot("selection");
  await page.keyboard.press("c");
  await wait(600);
  await page.locator(`[aria-label='${T("Nom du cadre", "Frame name", "Nombre del marco")}']`).first().fill(T("La famille", "The family", "La familia"), { force: true });
  await bg();
  await shot("cadre", { clip: await union([page.locator(".react-flow__node-frame").first()], 30) });
});
await step("organiser", async () => {
  await page.getByRole("button", { name: T("Organiser le canevas", "Organize the canvas", "Organizar el lienzo") }).click();
  await wait(900);
  await fit();
  await shot("organiser");
  await page.keyboard.press("Control+z");
  await wait(600);
  await fit();
});
await step("recherche", async () => {
  await page.keyboard.press("Control+f");
  await wait(300);
  await page.keyboard.type(D.search);
  await wait(500);
  await shot("recherche");
  // Le premier résultat choisi : la carte est mise en avant sur le canevas.
  await page.locator(".search-result").first().click();
  await wait(900);
  await shot("mise-en-avant");
  await page.keyboard.press("Escape");
  await wait(300);
  // La recherche a recentré la vue sur la carte : on revoit tout le canevas.
  await fit();
});
await step("cartes agrandies", async () => {
  // La carte Scène elle-même : celle du lieu cite aussi le titre de la scène, et venait en premier.
  const scene = page.locator(".react-flow__node:has(.type-scene)", { hasText: D.meeting }).first();
  await scene.hover();
  await scene.getByRole("button", { name: T("Agrandir la carte", "Expand card", "Ampliar la tarjeta") }).click();
  await wait(800);
  await shot("carte-agrandie-scene");
  await closeDialog();
  await wait(300);
  await cardButton(D.mother, T("Agrandir la carte", "Expand card", "Ampliar la tarjeta"));
  await wait(800);
  await shot("carte-agrandie-personnage", { el: "dialog[open]" });
  await closeDialog();
  await wait(300);
});
await step("à faire", async () => {
  await page.getByRole("button", { name: T(/À faire/, /To do/, /Pendientes/) }).click();
  await wait(400);
  await shot("a-faire", { clip: { x: 640, y: 0, width: 800, height: 600 } });
  await page.keyboard.press("Escape");
});
await step("corbeille", async () => {
  await cardButton(D.idea, T("Plus d’actions", "More actions", "Más acciones"));
  await page.getByRole("menuitem", { name: T("Mettre à la corbeille", "Move to trash", "Mover a la papelera") }).click();
  await wait(400);
  await shot("corbeille-message", { clip: { x: 0, y: 600, width: 1440, height: 300 } });
  await appMenu(T(/Corbeille \(/, /Trash \(/, /Papelera \(/));
  await wait(500);
  await shot("corbeille", { el: "dialog[open]" });
  await closeDialog();
});
await step("photos", async () => {
  await page.locator(".add-card-main").click();
  await page.getByRole("menuitem", { name: /Image/ }).first().click();
  await wait(800);
  await shot("photos", { el: "dialog[open]" });
  await closeDialog();
});
await page.getByRole("button", { name: T("Projets", "Projects", "Proyectos") }).click();
await wait(800);
await shot("accueil");
await page.close();

// ---------------------------------------------------------------------------------------------------
// Bible, Plan, Manuscrit, exports, réglages
await open();
await startExample();
await closeTour();
await view(T("Bible", "Bible", "Biblia"));
await shot("bible-couverture");
await step("personnage", async () => {
  await page.getByRole("button", { name: T(/^Personnages/, /^Characters/, /^Personajes/) }).click();
  await wait(900);
  await scrollToText(D.grandma, 20);
  await wait(400);
  await shot("bible-personnage");
});
await step("assistant", async () => {
  await page.getByRole("button", { name: T(/^Personnages/, /^Characters/, /^Personajes/) }).click();
  await wait(600);
  await page.getByRole("button", { name: T(/Questionner/, /Ask about/, /Preguntar sobre/) }).first().click();
  await wait(600);
  await page.locator(".assistant, .character-assistant").first().scrollIntoViewIfNeeded();
  await wait(300);
  await shot("bible-assistant");
});
await step("relations", async () => {
  await page.getByRole("button", { name: T(/^Personnages/, /^Characters/, /^Personajes/) }).click();
  await wait(500);
  await page.getByRole("button", { name: T("Relations", "Relationships", "Relaciones"), exact: true }).first().click();
  await wait(800);
  await shot("bible-relations");
  await page.getByRole("button", { name: T("Fiches", "Sheets", "Fichas"), exact: true }).first().click();
});
await step("lieux", async () => {
  await page.getByRole("button", { name: T(/Univers|^Lieux/, /World|^Places/, /Universo|^Lugares/) }).click();
  await wait(800);
  await shot("bible-lieux");
});
// Lot 7 : une carte Secret, sa fiche remplie (rubrique Secrets de la Structure).
await step("secret", async () => {
  await page.getByRole("button", { name: T(/^Secrets/, /^Secrets/, /^Secretos/) }).first().click();
  await wait(600);
  await page.getByRole("button", { name: T("Nouvelle fiche : Secret", "New entry: Secret", "Ficha nueva: Secreto") }).first().click();
  await wait(600);
  await page.keyboard.type(T("Le Loup connaît la Mère-grand", "The Wolf knows Grandmother", "El Lobo conoce a la Abuela"));
  await page.keyboard.press("Enter");
  // Fiche vide : repliée, on l'ouvre.
  // Le titre d'une fiche est une zone de texte (il passe à la ligne) : on la reconnaît à sa valeur.
  const title = T("Le Loup connaît la Mère-grand", "The Wolf knows Grandmother", "El Lobo conoce a la Abuela");
  const id = await page.locator("textarea.bible-title").evaluateAll((els, t) => els.find((el) => el.value === t)?.getAttribute("data-card"), title);
  const entry = page.locator(`.bible-entry[data-entry="${id}"]`);
  await entry.locator(".sheet-toggle").first().click();
  await wait(300);
  const fill = async (label, text) => {
    await entry.getByLabel(label, { exact: true }).first().fill(text);
    await wait(150);
  };
  await fill(T("La vérité", "The truth", "La verdad"), T("Ils se sont croisés jadis, quand elle chassait au bois.", "They met long ago, when she hunted in the woods.", "Se cruzaron hace tiempo, cuando ella cazaba en el bosque."));
  await fill(T("Enjeu", "Stakes", "Lo que está en juego"), T("L’enfant croirait-elle encore sa Mère-grand ?", "Would the child still trust her grandmother?", "¿Seguiría la niña creyendo a su abuela?"));
  await fill(T("Quand et comment il éclate", "When and how it comes out", "Cuándo y cómo estalla"), T("Dans le lit, par une phrase de trop du Loup.", "In the bed, when the Wolf says one word too many.", "En la cama, cuando el Lobo dice una frase de más."));
  await entry.getByLabel(T("Certitude", "Certainty", "Certeza"), { exact: true }).first().selectOption("provisoire");
  await wait(400);
  await entry.scrollIntoViewIfNeeded();
  await shot("bible-secret");
});
await step("rubriques", async () => {
  await page.getByRole("button", { name: T("Choisir et ranger les rubriques", "Choose and order sections", "Elegir y ordenar las secciones") }).click();
  await wait(400);
  await shot("bible-rubriques", { clip: { x: 0, y: 64, width: 520, height: 836 } });
  await page.getByRole("button", { name: T("Terminé", "Done", "Listo") }).click();
});
await view(T("Plan", "Outline", "Esquema"));
await shot("plan-liste");
await step("plan", async () => {
  const sel = page.locator("select").first();
  await sel.selectOption({ label: "Save the Cat" });
  await wait(800);
  await shot("plan-gabarit");
  await sel.selectOption("cercleHarmon");
  await wait(800);
  await shot("plan-cercle", { clip: await union([".story-circle"], 24) });
  // L'éditeur de « Mes gabarits », prérempli avec les cases en place.
  await sel.selectOption({ label: T("Trois actes", "Three acts", "Tres actos") });
  await wait(500);
  await sel.selectOption("__new");
  await wait(600);
  await shot("gabarit-editeur", { clip: await union(["dialog[open]"], 16) });
  await page.keyboard.press("Escape");
  await wait(300);
  await sel.selectOption({ label: T("Trois actes", "Three acts", "Tres actos") });
  await wait(600);
  await page.getByRole("button", { name: T("Fiches", "Index cards", "Fichas"), exact: true }).click();
  await wait(800);
  await shot("plan-fiches");
  // La frise (#173) : troisième présentation, une scène choisie pour montrer son volet.
  await page.locator(".sq-modes").getByRole("button", { name: T("Frise", "Timeline", "Línea de tiempo"), exact: true }).click();
  await wait(600);
  await page.locator(".frise-card").nth(2).click();
  await wait(800);
  await shot("frise");
  await page.locator(".sq-modes").getByRole("button", { name: T("Liste", "List", "Lista"), exact: true }).click();
});
await view(T("Manuscrit", "Manuscript", "Manuscrito"));
await shot("manuscrit");
await step("ruban", async () => {
  await page.getByRole("button", { name: T("Voir les intrigues", "Show plotlines", "Ver las tramas") }).click();
  await wait(500);
  await shot("ruban", { clip: await union([".ms-meta"], 12) });
  await page.getByRole("button", { name: T("Masquer les intrigues", "Hide plotlines", "Ocultar las tramas") }).click();
});
// Le ruban agrandi (#173) : la frise au-dessus du texte, la fiche de la scène à gauche.
await step("ruban-agrandi", async () => {
  await page.getByRole("button", { name: T("Agrandir le ruban", "Expand the ribbon", "Ampliar la cinta") }).click();
  await wait(900);
  await shot("ruban-agrandi");
  await page.getByRole("button", { name: T("Réduire le ruban", "Shrink the ribbon", "Reducir la cinta") }).click();
  await wait(400);
});
await shot("manuscrit-colonne", { clip: { x: 0, y: 64, width: 360, height: 836 } });
await shot("manuscrit-stats", { clip: { x: 1080, y: 64, width: 360, height: 836 } });
// Statistiques repliées en bas de la colonne (1.11.2) : on les ouvre pour la capture, puis on les referme.
await step("manuscrit-chiffres", async () => {
  const stats = page.locator(".sp-side .ms-stats > summary");
  await stats.click();
  await page.locator(".sp-side .ms-stats").scrollIntoViewIfNeeded();
  await wait(300);
  await shot("manuscrit-chiffres", { clip: await union([".sp-side .ms-stats"], 12) });
  await stats.click();
});
await step("remplacer", async () => {
  await moreItem(".ms-meta", T("Remplacer", "Replace", "Reemplazar"));
  await wait(400);
  await page.keyboard.type(D.find);
  await page.keyboard.press("Tab");
  await page.keyboard.type(D.repl);
  await wait(400);
  await shot("remplacer", { el: "dialog[open]" });
  await closeDialog();
});
// Fins de scène (#171, #173) : le héros, puis le Loup « pour un autre personnage », pour l'onglet Courbes.
await step("fins de scène", async () => {
  const prev = page.locator(".ms-meta button.icon-button").nth(0);
  for (let i = 0; i < 8 && (await prev.isEnabled()); i++) { await prev.click(); await wait(300); }
  const hero = ["mieux", "pire", "pire", "pire", "pareil", "beaucoupPire"];
  const wolf = [null, "mieux", "mieux", "beaucoupMieux", "mieux", "beaucoupMieux"];
  for (let i = 0; i < hero.length; i++) {
    await page.locator(".sp-side .scene-issue:not(.is-other) select").first().selectOption(hero[i]);
    await wait(200);
    if (wolf[i]) {
      await page.locator(".sp-side select.scene-issue-add").first().selectOption({ label: T("Le Loup", "The Wolf", "El Lobo") });
      await wait(300);
      await page.locator(".sp-side .scene-issue.is-other select").first().selectOption(wolf[i]);
      await wait(200);
    }
    if (i < hero.length - 1) { await page.locator(".ms-meta button.icon-button").nth(1).click(); await wait(400); }
  }
});
await step("statistiques du roman", async () => {
  await moreItem(".ms-meta", T("Statistiques", "Statistics", "Estadísticas"));
  await wait(600);
  await shot("stats-personnages", { el: "dialog[open]" });
  await page.locator(".stats-tabs").getByRole("button", { name: T("Courbes", "Arcs", "Curvas"), exact: true }).click();
  await wait(600);
  await shot("stats-courbes", { el: "dialog[open]" });
  await closeDialog();
  await wait(300);
});
await step("focus", async () => {
  await page.getByRole("button", { name: T("Mode focus", "Focus mode", "Modo concentración") }).click();
  await wait(800);
  await page.locator(".ProseMirror").first().click();
  await wait(500);
  // Haut du chapitre visible sous la barre (le défilement gardé de la vue normale le cachait).
  await page.evaluate(() => document.querySelector(".ms-main")?.scrollTo(0, 0));
  await page.mouse.move(400, 300);
  await page.mouse.move(420, 320);
  await wait(400);
  await shot("mode-focus");
  await page.keyboard.press("Escape");
  await wait(400);
});
await step("exporter", async () => {
  await page.getByRole("button", { name: T("Exporter", "Export", "Exportar") }).click();
  await wait(400);
  await shot("exporter", { clip: await union([".export-panel"], 20) });
  await page.getByRole("button", { name: T("Livre numérique (EPUB)…", "Ebook (EPUB)…", "Libro electrónico (EPUB)…") }).click();
  await page.waitForSelector("img.epub-cover", { timeout: 20000 });
  await shot("livre-numerique", { el: "dialog[open]" });
  await closeDialog();
  await page.getByRole("button", { name: T("Exporter", "Export", "Exportar") }).click();
  await wait(400);
  await page.getByRole("button", { name: T("Livre broché (KDP)…", "Paperback (KDP)…", "Libro en rústica (KDP)…") }).click();
  await page.waitForSelector(T("text=pages, dos de", "text=pages, spine", "text=páginas, lomo de"), { timeout: 20000 });
  await page.waitForSelector(".paperback-opening:not(.is-hidden):not(.is-working)", { timeout: 20000 });
  await shot("livre-broche", { el: "dialog[open]" });
  // Les quatre styles du livre : la page d'aperçu de chacun, puis retour à Classique.
  for (const id of ["literary", "contemporary", "imaginary", "classic"]) {
    await page.getByLabel(T("Style du livre", "Book style", "Estilo del libro")).selectOption(id);
    await wait(700);
    await page.waitForSelector(".paperback-opening:not(.is-hidden):not(.is-working)", { timeout: 20000 });
    await shot(`style-${id}`, { el: ".paperback-opening", wait: 600 });
  }
  await closeDialog();
});
await step("export-bible", async () => {
  await page.getByRole("button", { name: T("Exporter", "Export", "Exportar") }).click();
  await wait(400);
  await page.getByRole("button", { name: T("Bible…", "Bible…", "Biblia…") }).click();
  // L'aperçu est le vrai PDF : on attend le nombre de pages.
  await page.waitForSelector(".bexp-pages:not(.is-working) canvas", { timeout: 30000 });
  await wait(800);
  await shot("bible-export", { el: "dialog[open]" });
  await closeDialog();
});
await step("réglages", async () => {
  await appMenu(T("Réglages…", "Settings…", "Ajustes…"));
  await wait(400);
  await shot("reglages", { clip: await union([".settings-panel"], 20) });
  await page.keyboard.press("Escape");
  await wait(300);
  await appMenu(T("Raccourcis clavier", "Keyboard shortcuts", "Atajos de teclado"));
  await wait(400);
  await shot("raccourcis", { el: "dialog[open]" });
  await closeDialog();
  // Palette de commandes (#26) : Ctrl + K, puis un mot (une fois la fenêtre précédente bien fermée).
  await wait(500);
  await page.keyboard.press("Control+k");
  await page.locator("dialog[open] .palette").waitFor();
  await wait(300);
  await page.keyboard.type("export");
  await wait(300);
  await shot("palette", { el: "dialog[open]" });
  await closeDialog();
  await appMenu(T("À propos de MondoWrite", "About MondoWrite", "Acerca de MondoWrite"));
  await wait(400);
  await shot("a-propos", { el: "dialog[open]" });
  await closeDialog();
});
// IA : un faux LM Studio (adresse par défaut, localhost:1234) répond ce que l'étape attend (`aiReply`).
// Les captures montrent donc l'app telle quelle, sans service réel ni réseau.
const MODEL = "gemma-3-12b";
let aiReply = "";
async function mockAi() {
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
  await page.route("http://localhost:1234/**", async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const json = url.includes("/api/v0/models")
      ? { data: [{ id: MODEL, state: "loaded", loaded_context_length: 32768 }] }
      : url.endsWith("/v1/models")
        ? { data: [{ id: MODEL }, { id: "qwen3-8b" }] }
        : { choices: [{ message: { content: aiReply }, finish_reason: "stop" }] };
    await wait(250);
    return route.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(json) });
  });
}
await step("ia", async () => {
  await mockAi();
  await appMenu(T("Réglages…", "Settings…", "Ajustes…"));
  await settingsTab(T("IA", "AI", "IA"));
  await page.locator('.settings-panel select:has(option[value="lmstudio"])').selectOption("lmstudio");
  await wait(1200);
  await shot("reglages-ia", { clip: await union([".settings-panel"], 20) });
  await page.keyboard.press("Escape");
  await page.mouse.click(700, 500);
  await view(T("Canevas", "Canvas", "Lienzo"));
  const b = page.getByRole("button", { name: T("IA", "AI", "IA"), exact: true });
  await b.click();
  await wait(300);
  await shot("ia-menu", { clip: await union([b, page.locator("[role=menu], .ai-panel, .settings-panel").last()], 24) });
  await page.keyboard.press("Escape");
});
await step("ia relecture", async () => {
  aiReply = JSON.stringify({
    questions: [
      {
        question: T(
          "Le Loup prend le chemin le plus court : comment sait-il déjà où se trouve la maison de la Mère-grand, que la petite fille vient seulement de lui décrire ?",
          "The Wolf takes the shortest path: how does he already know where the Grandmother’s house is, when the little girl has only just described it?",
          "El Lobo toma el camino más corto: ¿cómo sabe ya dónde está la casa de la Abuela, si la niña acaba de describírsela?",
        ),
        scenes: ["s3"],
        quote: T("par le chemin qui était le plus court", "along the shortest path", "por el camino más corto"),
      },
      {
        question: T("La Mère-grand est malade et garde le lit : qui lui a appris que sa petite-fille venait ce jour-là ?", "The Grandmother is ill and keeps to her bed: who told her that her granddaughter was coming that day?", "La Abuela está enferma y guarda cama: ¿quién le dijo que su nieta iría a verla ese día?"),
        scenes: ["s4"],
        quote: T("Tire la chevillette, la bobinette cherra.", "Pull the peg, and the latch will fall.", "Tira de la clavija y caerá el pestillo."),
      },
    ],
  });
  await page.getByRole("button", { name: T("IA", "AI", "IA"), exact: true }).click();
  await page.getByRole("button", { name: T("Cohérence scène par scène", "Scene-by-scene continuity", "Coherencia escena a escena") }).click();
  await wait(2500);
  await page.locator(".ai-review").first().scrollIntoViewIfNeeded();
  await shot("ia-relecture", { clip: await union([".ai-review"], 16) });
});
await step("ia interroger", async () => {
  aiReply = T(
    "Ma mère m’avait dit de porter une galette et un petit pot de beurre à ma Mère-grand. Je ne savais pas qu’il était dangereux de s’arrêter à écouter un loup.",
    "My mother had told me to take a cake and a little pot of butter to my grandmother. I did not know it was dangerous to stop and listen to a wolf.",
    "Mi madre me había dicho que le llevara una torta y un tarrito de mantequilla a mi abuela. No sabía que es peligroso pararse a escuchar a un lobo.",
  );
  await view(T("Bible", "Bible", "Biblia"));
  await page.getByRole("button", { name: T(/^Personnages/, /^Characters/, /^Personajes/) }).click();
  await wait(600);
  await page.getByRole("button", { name: T(/Questionner .*Chaperon/, /Ask about Little Red/, /Preguntar sobre Caperucita/) }).first().click();
  await wait(400);
  await page.getByRole("tab", { name: T("Interroger", "Ask them", "Preguntar"), exact: true }).first().click().catch(() => page.getByRole("button", { name: T("Interroger", "Ask them", "Preguntar"), exact: true }).first().click());
  await wait(300);
  const box = page.getByLabel(T(/Ta question pour/, /Your question for/, /Tu pregunta para/)).first();
  await box.fill(T("Pourquoi t’es-tu arrêtée pour parler au Loup ?", "Why did you stop to talk to the Wolf?", "¿Por qué te paraste a hablar con el Lobo?"));
  // En espagnol, l’onglet et le bouton s’appellent tous deux « Preguntar » : le bouton vient en dernier.
  await page.getByRole("button", { name: T("Demander", "Ask", "Preguntar"), exact: true }).last().click();
  await wait(1500);
  // L'assistant ouvert est celui qui a la question posée (la fiche de la Mère vient avant dans la Bible).
  const asked = page.getByText(T("Pourquoi t’es-tu arrêtée", "Why did you stop", "¿Por qué te paraste"), { exact: false }).first();
  const panel = asked.locator("xpath=ancestor::*[contains(@class,'assistant')][last()]");
  await panel.scrollIntoViewIfNeeded();
  await shot("ia-interroger", { clip: await union([panel], 16) });
});
await step("atelier", async () => {
  aiReply = JSON.stringify([
    T("Le Petit Chaperon rouge cueille trop de fleurs et perd de vue le chemin.", "Little Red Riding Hood picks too many flowers and loses sight of the path.", "Caperucita Roja recoge demasiadas flores y pierde de vista el camino."),
    T("Un bûcheron entend le Loup frapper chez la Mère-grand.", "A woodcutter hears the Wolf knocking at the Grandmother’s door.", "Un leñador oye al Lobo llamar a la puerta de la Abuela."),
    T("La Mère-grand, méfiante, ne répond pas à la voix trop douce.", "The Grandmother, wary, does not answer the too-gentle voice.", "La Abuela, desconfiada, no contesta a esa voz tan dulce."),
  ]);
  await appMenu(T("Réglages…", "Settings…", "Ajustes…"));
  await settingsTab(T("Ce projet", "This project", "Este proyecto"));
  await page.locator("summary", { hasText: T("IA pour ce projet", "AI for this project", "IA para este proyecto") }).click();
  await page.getByLabel(T("Activer le mode Atelier pour ce projet", "Turn on Workshop mode for this project", "Activar el modo Taller para este proyecto")).check();
  await page.keyboard.press("Escape");
  await page.mouse.click(700, 500);
  await view(T("Manuscrit", "Manuscript", "Manuscrito"));
  await page.getByRole("button", { name: T("Trois directions", "Three directions", "Tres direcciones") }).first().click();
  await wait(1500);
  await shot("atelier-directions", { clip: await union([".atelier-directions .atelier-panel"], 0) });
});
await page.close();

// ---------------------------------------------------------------------------------------------------
// Scénario importé
await open();
await page.goto(URL);
await wait(600);
await step("import", async () => {
  const chooser = page.waitForEvent("filechooser");
  await page.locator(".ghost-button, .home-nav-item", { hasText: T("Importer…", "Import…", "Importar…") }).click();
  await (await chooser).setFiles(SAMPLE);
  await wait(2000);
  await closeTour();
});
await view(T("Scénario", "Screenplay", "Guion"));
await shot("scenario");
await step("vérifier et filtre", async () => {
  // Une faute de frappe le temps de la capture (« LE LOUPP »), pour que l'onglet ait quelque chose à montrer.
  const cue = page.locator(".sp-editor [data-type=character], .sp-editor .sp-character, .sp-editor p", { hasText: new RegExp(`^${T("LE LOUP", "THE WOLF", "EL LOBO")}$`) }).nth(1);
  await cue.click();
  await page.keyboard.press("End");
  await page.keyboard.type("P");
  await page.keyboard.press("Enter");
  await page.keyboard.type(T("Ici.", "Here.", "Aquí."));
  await wait(800);
  await moreItem(".sp-bar", T(/^Vérifier/, /^Check/, /^Revisar/));
  await wait(600);
  await shot("scenario-verifier");
  // On retire la faute : annuler dans l'éditeur.
  await page.locator(".sp-editor").first().click();
  for (let i = 0; i < 4; i++) await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  await wait(600);
  await page.selectOption("#sp-filter-name", T("c:LE LOUP", "c:THE WOLF", "c:EL LOBO"));
  await page.getByRole("button", { name: T("Ses répliques", "Their lines", "Sus réplicas"), exact: true }).click();
  await wait(800);
  await shot("scenario-filtre");
  // On rend tout le scénario et l'onglet « Dans cette scène » pour la suite.
  await page.selectOption("#sp-filter-name", "");
  await page.locator(".side-tabs button").first().click();
  await wait(300);
});
// Personnages à relier (#161) : dans « EXT. BOIS », le Loup et le Petit Chaperon rouge parlent sans être reliés, et
// une action ajoutée le temps de la capture nomme la Mère-grand, qui n'y parle pas.
await step("personnages à relier", async () => {
  const line = page.locator(".sp-editor p, .sp-editor [data-el=action]", { hasText: T("Le Loup file par le chemin le plus court.", "The Wolf runs off by the shortest path.", "El Lobo echa a correr por el camino más corto.") }).first();
  await line.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(T("Il pense déjà à la Mère-grand.", "He is already thinking of the Grandmother.", "Ya piensa en la Abuela."));
  await wait(900);
  const links = page.locator(".sp-side .scene-links").first();
  await links.scrollIntoViewIfNeeded();
  await page.locator(".sp-side .link-cited").first().waitFor({ timeout: 5000 });
  await shot("scene-relier-personnages", { clip: await union([links], 12) });
  // On retire la ligne ajoutée.
  for (let i = 0; i < 3; i++) await page.keyboard.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  await wait(600);
});
await step("statistiques", async () => {
  // Fenêtre Statistiques, ouverte depuis la barre du Scénario.
  await moreItem(".sp-bar", T(/^Statistiques$/, /^Statistics$/, /^Estadísticas$/));
  await wait(600);
  const dlg = "dialog[open]";
  await page.locator(dlg).getByRole("button", { name: T("Décors", "Locations", "Localizaciones"), exact: true }).click();
  await wait(500);
  await shot("stats-decors", { el: dlg });
  await page.locator(dlg).getByRole("button", { name: T("Qui croise qui", "Who meets whom", "Quién se cruza con quién"), exact: true }).click();
  await wait(500);
  await page.locator(`${dlg} .cross-cell:not(.is-self)`).first().click();
  await wait(400);
  await shot("stats-croisements", { el: dlg });
  await page.locator(dlg).getByRole("button", { name: T("Int./Ext. et Jour/Nuit", "Int./Ext. and Day/Night", "Int./Ext. y Día/Noche"), exact: true }).click();
  await wait(400);
  await shot("stats-int-ext", { el: dlg });
  await closeDialog();
  await wait(300);
});
await step("complétion", async () => {
  const target = page.getByText(D.lastLine).last();
  await target.scrollIntoViewIfNeeded();
  await wait(300);
  const bb = await target.boundingBox();
  await page.mouse.click(bb.x + 40, bb.y + bb.height + 60);
  await wait(200);
  await page.keyboard.press("Enter");
  await page.keyboard.type(T("ext. b", "ext. w", "ext. b"));
  await wait(600);
  await shot("scenario-completion");
  await page.keyboard.press("Escape");
  for (let i = 0; i < 7; i++) await page.keyboard.press("Backspace");
  await wait(300);
});
await step("page de titre", async () => {
  await page.locator(`[aria-label='${T("Page de titre du scénario", "Screenplay title page", "Portada del guion")}']`).first().scrollIntoViewIfNeeded();
  await wait(400);
  await shot("scenario-page-titre");
});
await step("séquencier", async () => {
  await view(T("Séquencier", "Outline", "Escaleta"));
  await shot("sequencier");
  await page.locator("select").first().selectOption({ index: 1 });
  await wait(800);
  await page.getByRole("button", { name: T("Fiches", "Index cards", "Fichas"), exact: true }).click();
  await wait(600);
  await shot("sequencier-fiches");
  await page.getByRole("button", { name: T("Liste", "List", "Lista"), exact: true }).click();
});
await step("export scénario", async () => {
  await page.getByRole("button", { name: T("Exporter", "Export", "Exportar") }).click();
  await wait(300);
  await shot("exporter-scenario", { clip: await union([".export-panel"], 20) });
  // Fenêtre du PDF : texte d'un comédien, en-tête et filigrane (réglages remis à zéro après).
  await page.locator(".export-panel button", { hasText: "PDF…" }).click();
  await wait(600);
  const dlg = page.locator("dialog[open]");
  await dlg.getByLabel(T("Le texte d’un personnage", "One character’s part", "El texto de un personaje")).check();
  await dlg.getByLabel(T("Personnage", "Character", "Personaje"), { exact: true }).selectOption(T("LE LOUP", "THE WOLF", "EL LOBO"));
  await dlg.getByLabel(T("Synopsis des scènes", "Scene synopses", "Sinopsis de las escenas")).check();
  await dlg.getByLabel(T("En-tête", "Header", "Encabezado")).fill(T("Version 3 · {date}", "Draft 3 · {date}", "Versión 3 · {date}"));
  await dlg.getByLabel(T("Filigrane", "Watermark", "Marca de agua")).fill(T("Confidentiel", "Confidential", "Confidencial"));
  await wait(500);
  await shot("scenario-export-pdf", { el: "dialog[open]" });
  if (process.env.GUIDE_PDF) {
    const download = page.waitForEvent("download");
    await dlg.getByRole("button", { name: T("Enregistrer le PDF…", "Save the PDF…", "Guardar el PDF…") }).click();
    await (await download).saveAs(process.env.GUIDE_PDF);
  }
  await dlg.getByLabel(T("Tout le scénario", "The whole screenplay", "Todo el guion")).check();
  await dlg.getByLabel(T("Synopsis des scènes", "Scene synopses", "Sinopsis de las escenas")).uncheck();
  await dlg.getByLabel(T("En-tête", "Header", "Encabezado")).fill("");
  await dlg.getByLabel(T("Filigrane", "Watermark", "Marca de agua")).fill("");
  await closeDialog();
});
await step("canevas scénario", async () => {
  await view(T("Canevas", "Canvas", "Lienzo"));
  await fit();
  await shot("scenario-canevas");
  const sc = page.locator(".react-flow__node:has(.type-scene)").nth(1);
  await sc.hover();
  await sc.getByRole("button", { name: T("Agrandir la carte", "Expand card", "Ampliar la tarjeta") }).click();
  await wait(800);
  await shot("carte-agrandie-scenario", { el: "dialog[open]" });
  await closeDialog();
});
await page.close();

// ---------------------------------------------------------------------------------------------------
// Roman interactif (fonction expérimentale) : l'exemple « Le Puits » (en anglais dans l'interface espagnole).
await open();
await page.addInitScript(() => {
  const key = "cosmos:reglages";
  const saved = JSON.parse(localStorage.getItem(key) ?? "{}");
  if (!saved.experimental?.interactive) localStorage.setItem(key, JSON.stringify({ ...saved, experimental: { interactive: true } }));
});
await page.goto(URL);
await wait(800);
await step("roman interactif", async () => {
  await page.getByRole("button", { name: T("Essayer «\u00a0Le Puits\u00a0», un roman interactif", "Try “The Well”, an interactive novel", "Try “The Well”, an interactive novel") }).click();
  await wait(2500);
  await closeTour();
  await fit();
  // Le haut de l'arbre, assez près pour lire les pilules des choix.
  await zoomAt(560, 140, 4);
  await shot("puits-carte");
  await view(T("Manuscrit", "Manuscript", "Manuscrito"));
  await wait(800);
  const block = page.locator(".ms-page .scene-choices").first();
  await block.scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 120);
  await wait(500);
  await shot("puits-choix", { clip: await union([block], 120) });
  await view(T("Plan", "Outline", "Esquema"));
  await wait(800);
  await shot("puits-sections");
  await page.getByRole("button", { name: T("Lire l’histoire", "Read the story", "Read the story") }).first().click();
  await wait(1500);
  await page.locator(".play-choices button").first().click();
  await wait(600);
  await page.locator(".play-note-add").last().click();
  await page.keyboard.type(T("La lanterne arrive trop vite ?", "Does the lantern come too soon?", "Does the lantern come too soon?"));
  await page.keyboard.press("Enter");
  await wait(400);
  await shot("puits-lecture");
});
await page.close();

// ---------------------------------------------------------------------------------------------------
// Sombre, téléphone
await open({ scheme: "dark" });
await startExample();
await closeTour();
await shot("sombre-canevas");
await view(T("Manuscrit", "Manuscript", "Manuscrito"));
await shot("sombre-manuscrit");
await page.close();

// iPhone : le canevas en onglet, et une carte toute neuve ouverte en grand pour la remplir.
await open({ viewport: { width: 390, height: 844 }, scale: 2, mobile: true, touch: true });
await startExample();
await closeTour();
await step("iphone", async () => {
  await wait(800);
  await shot("iphone-canevas");
  await page.locator(".add-card-main").tap();
  await wait(300);
  await page.getByRole("menuitem", { name: T("Personnage", "Character", "Personaje") }).tap();
  await wait(500);
  await page.keyboard.type(T("Le bûcheron", "The woodcutter", "El leñador"));
  await page.keyboard.press("Enter");
  await page.keyboard.type(T("Il coupe du bois avec son frère. Il a vu passer le Loup ce matin.", "He chops wood with his brother. He saw the Wolf go by this morning.", "Corta leña con su hermano. Ha visto pasar al Lobo esta mañana."));
  await wait(400);
  await shot("iphone-carte");
});
await page.close();

await browser.close();
