// Fenêtre « Livre broché (KDP) » du menu Exporter : format, papier, ISBN, pages ajoutées. Le livre est mis
// en page dès l'ouverture et à chaque réglage changé (nombre de pages, largeur du dos), puis on enregistre
// l'intérieur et le gabarit de couverture. Les réglages sont gardés dans le projet (`print`).

import { useEffect, useRef, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { storage } from "../storage";
import { bookImageNames, type BookDoc } from "../export/paperback";
import type { DocImage } from "../export/doc";
import { BOOK_STYLES, type BookStyle } from "../export/bookStyles";
import { bookOf } from "../export/projectDocs";
import { loadPaperback } from "../export";
import { KDP_MAX_PAGES, KDP_MIN_PAGES, KDP_TRIMS, PAPER_IDS, TRIM_IDS, type PaperId, type TrimId } from "../export/printOptions";
import { fileName, type ExportedFile } from "../screenplay/export";
import type { PreparedPaperback } from "../export/paperbackPdf";
import type { CoverCheck } from "../export/fullCover";
import { smallImages, type SmallImage } from "../export/preflight";
import { bookOrder } from "../book";
import { ExportChecks, openCheckedScene, type ExtraCheck } from "./ExportChecks";
import { FullCoverSection } from "./FullCoverSection";
import { useInteractive } from "../interactive/useInteractive";
import { numbersKey, sameSpread, usePaperbackSpreads } from "../interactive/spreads";
import { projectSections } from "../interactive/projectSections";
import { interactiveScenes, interactiveSlugs } from "../interactive/scenes";
import { targetsOf } from "../interactive/gamebook";

type State = { kind: "busy" } | { kind: "empty" } | { kind: "failed" } | { kind: "ready"; prepared: PreparedPaperback };

const pdfFile = (name: string, data: Uint8Array): ExportedFile => ({ name: `${fileName(name, "mondowrite")}.pdf`, extension: "pdf", mime: "application/pdf", data });

export function PaperbackPanel() {
  const t = useT();
  const k = t.paperback;
  const lang = useSettings((s) => s.lang);
  const print = useCosmos((s) => s.print);
  const setPrint = useCosmos((s) => s.setPrint);
  const bookStyle = useCosmos((s) => s.bookStyle);
  const setBookStyle = useCosmos((s) => s.setBookStyle);
  // Pages avant un changement de style : le dos et la couverture en dépendent, on dit ce qui a changé.
  const [before, setBefore] = useState<number | null>(null);
  const ownCopyright = useCosmos((s) => s.nodes.some((n) => n.data.page === "copyright" && !!s.manuscript[n.id]?.replace(/<[^>]+>/g, "").trim()));
  const [state, setState] = useState<State>({ kind: "busy" });
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const run = useRef(0);
  // Bilan (#260) : images trop petites du texte, contrôles de la couverture ; gardés pendant une nouvelle mise en page.
  const [small, setSmall] = useState<SmallImage[]>([]);
  const [coverChecks, setCoverChecks] = useState<CoverCheck[]>([]);

  const title = () => useCosmos.getState().title.trim() || t.home.untitled;
  // Roman interactif : l'intérieur est le livre-jeu (sections numérotées à la suite), pas le texte dans l'ordre du livre.
  const interactive = useInteractive();
  // Images du livre, gardées d'une mise en page à l'autre (on ne relit que celles qui manquent).
  const images = useRef<Record<string, DocImage>>({});
  const book = async (): Promise<BookDoc> => {
    const base = bookOf(useCosmos.getState(), { t, lang, author: useSettings.getState().author }, new Date().getFullYear());
    const doc = interactive ? (await import("../interactive/gamebookExport")).gamebookPaperback(base) : base;
    const names = bookImageNames(doc);
    const missing = names.filter((n) => !(n in images.current));
    if (missing.length > 0) {
      const { loadImages, PRINT_SIDE } = await import("../export/images");
      Object.assign(images.current, await loadImages(missing, (n) => storage.mediaUrl(n), PRINT_SIDE));
    }
    return names.length > 0 ? { ...doc, images: Object.fromEntries(names.flatMap((n) => (images.current[n] ? [[n, images.current[n]]] : []))) } : doc;
  };

  // Mise en page à l'ouverture et à chaque réglage (un court délai pendant la frappe).
  useEffect(() => {
    const id = ++run.current;
    setState({ kind: "busy" });
    const timer = setTimeout(async () => {
      const doc = await book();
      if (!doc.sections.some((s) => s.kind === "chapter" || s.page === "prologue" || s.page === "epilogue")) {
        if (id === run.current) setState({ kind: "empty" });
        return;
      }
      try {
        const prepared = await (await loadPaperback()).preparePaperback(doc, print, k.book, bookStyle);
        if (id !== run.current) return;
        setState({ kind: "ready", prepared });
        const s = useCosmos.getState();
        const { PRINT_SIDE } = await import("../export/images");
        if (id === run.current) setSmall(smallImages(prepared.layout.pages, images.current, PRINT_SIDE, bookOrder(s.nodes, s.plan), s.manuscript));
        // Livre-jeu (lot 13) : les pages de chaque section, lues par « Vérifier » tant que les numéros ne changent pas.
        if (interactive) usePaperbackSpreads.setState({ key: numbersKey(projectSections(useCosmos.getState()).numbers), spans: prepared.layout.sections ?? null });
      } catch (err) {
        console.error(err);
        if (id === run.current) setState({ kind: "failed" });
      }
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [print, lang, interactive, bookStyle]);

  const save = async (which: "interior" | "cover") => {
    if (state.kind !== "ready" || saving) return;
    setSaving(true);
    setMessage(t.screenplay.export.working);
    try {
      const { prepared } = state;
      const name = fmt(which === "interior" ? k.interiorName : k.coverName, { title: title() });
      const data =
        which === "interior"
          ? await prepared.save()
          : await (await loadPaperback()).buildCoverTemplate(print.trim, print.paper, prepared.pages, { title: title(), author: useSettings.getState().author.trim() }, k.cover);
      const saved = await storage.saveAs(pdfFile(name, data), which === "interior" ? k.saveInterior : k.saveCover);
      setMessage(saved ? t.screenplay.export.done : "");
    } catch (err) {
      console.error(err);
      setMessage(t.screenplay.export.failed);
    } finally {
      setSaving(false);
    }
  };

  const num = (n: number, digits = 0) => new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
  const status =
    state.kind === "busy"
      ? k.computing
      : state.kind === "empty"
        ? t.exports.emptyManuscript
        : state.kind === "failed"
          ? t.screenplay.export.failed
          : fmt(k.summary, { pages: num(state.prepared.pages), spine: num(state.prepared.spine, 3), mm: num(state.prepared.spine * 25.4, 1) });

  // Les réglages de cette fenêtre : le point y amène, sans la quitter.
  const focusOn = (id: string) => () => {
    const el = document.getElementById(id);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  };
  const lowCover = coverChecks.find((c) => c.kind === "lowRes");
  const pagesText = state.kind !== "ready" ? "" : state.prepared.tooFew ? fmt(k.tooFew, { n: KDP_MIN_PAGES }) : state.prepared.tooMany ? fmt(k.tooMany, { n: KDP_MAX_PAGES[print.paper] }) : "";
  const extra: ExtraCheck[] = [
    ...small.map((img) => ({
      key: `image-${img.name}`,
      text: fmt(t.exportChecks.smallImage, { dpi: img.dpi }),
      where: img.cardId ? fmt(t.todos.inScene, { title: useCosmos.getState().nodes.find((n) => n.id === img.cardId)?.data.title.trim() || t.bible.untitled }) : undefined,
      go: () => img.cardId && openCheckedScene({ cardId: img.cardId }),
    })),
    ...(lowCover?.kind === "lowRes" ? [{ key: "cover", text: fmt(lowCover.severe ? k.full.checks.lowResSevere : k.full.checks.lowRes, { dpi: lowCover.dpi }), go: focusOn("full-cover-heading") }] : []),
    ...(pagesText ? [{ key: "pages", text: pagesText, go: focusOn("paperback-trim") }] : []),
    ...(print.isbn.trim() ? [] : [{ key: "isbn", text: t.exportChecks.noIsbn, go: focusOn("paperback-isbn") }]),
  ];

  return (
    <form className="paperback-panel replace-panel" onSubmit={(e) => e.preventDefault()}>
      <h2 id="app-dialog-title">{k.title}</h2>
      <p className="paperback-intro">{k.intro}</p>
      {state.kind !== "empty" && <ExportChecks extra={extra} />}
      <div className="paperback-grid">
        <label className="replace-field">
          <span>{k.trim}</span>
          <select id="paperback-trim" value={print.trim} onChange={(e) => setPrint({ trim: e.target.value as TrimId })}>
            {TRIM_IDS.map((id) => (
              <option key={id} value={id}>
                {`${KDP_TRIMS[id].width} × ${KDP_TRIMS[id].height} in (${KDP_TRIMS[id].mm})`}
              </option>
            ))}
          </select>
        </label>
        <label className="replace-field">
          <span>{k.paper}</span>
          <select value={print.paper} onChange={(e) => setPrint({ paper: e.target.value as PaperId })}>
            {PAPER_IDS.map((id) => (
              <option key={id} value={id}>
                {k.papers[id]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {/* Styles du livre (#258) : un seul choix, valable aussi pour l'EPUB. Un livre-jeu garde la mise en page classique. */}
      {!interactive && (
        <div className="paperback-style">
          <div className="paperback-style-choice">
            <label className="replace-field">
              <span>{k.style}</span>
              <select
                value={bookStyle}
                aria-describedby="paperback-style-hint"
                onChange={(e) => {
                  setBefore(state.kind === "ready" ? state.prepared.pages : before);
                  setBookStyle(e.target.value as BookStyle);
                }}
              >
                {BOOK_STYLES.map((id) => (
                  <option key={id} value={id}>
                    {k.styles[id]}
                  </option>
                ))}
              </select>
            </label>
            <p id="paperback-style-hint" className="paperback-note">{k.styleHints[bookStyle]}</p>
          </div>
          <OpeningPreview prepared={state.kind === "ready" ? state.prepared : null} label={k.stylePreview} />
        </div>
      )}
      <label className="replace-field">
        <span>{k.isbn}</span>
        <input id="paperback-isbn" type="text" inputMode="numeric" autoComplete="off" value={print.isbn} placeholder={k.isbnHint} onChange={(e) => setPrint({ isbn: e.target.value })} />
      </label>
      <div className="replace-options paperback-options paperback-page-options">
        <fieldset>
          <legend>{k.bookPages}</legend>
          <label>
            <input type="checkbox" checked={print.toc} onChange={(e) => setPrint({ toc: e.target.checked })} /> {k.toc}
          </label>
          {!ownCopyright && (
            <label>
              <input type="checkbox" checked={print.fiction} onChange={(e) => setPrint({ fiction: e.target.checked })} /> {k.fiction}
            </label>
          )}
          <label>
            <input type="checkbox" checked={print.thanks} onChange={(e) => setPrint({ thanks: e.target.checked })} /> {k.thanks}
          </label>
        </fieldset>
        <fieldset>
          <legend>{k.typeOptions}</legend>
          <label>
            <input type="checkbox" checked={print.dropCap} onChange={(e) => setPrint({ dropCap: e.target.checked })} /> {k.dropCap}
          </label>
        </fieldset>
      </div>
      {ownCopyright && <p className="paperback-note">{k.ownCopyright}</p>}
      <div className="paperback-grid">
        <label className="replace-field">
          <span>{k.website}</span>
          <input type="url" autoComplete="url" value={print.website} onChange={(e) => setPrint({ website: e.target.value })} />
        </label>
        <label className="replace-field">
          <span>{k.newsletter}</span>
          <input type="url" autoComplete="off" value={print.newsletter} onChange={(e) => setPrint({ newsletter: e.target.value })} />
        </label>
      </div>
      <label className="replace-field">
        <span>{k.alsoBy}</span>
        <textarea rows={3} value={print.alsoBy} onChange={(e) => setPrint({ alsoBy: e.target.value })} />
      </label>
      <p className="replace-count" role="status">
        {status}
        {state.kind === "ready" && state.prepared.tooFew && <span className="paperback-warning"> {fmt(k.tooFew, { n: KDP_MIN_PAGES })}</span>}
        {state.kind === "ready" && state.prepared.tooMany && <span className="paperback-warning"> {fmt(k.tooMany, { n: KDP_MAX_PAGES[print.paper] })}</span>}
      </p>
      {state.kind === "ready" && before !== null && before !== state.prepared.pages && (
        <p className="paperback-note" role="status">
          {fmt(k.stylePages, { before: num(before), after: num(state.prepared.pages) })}
        </p>
      )}
      {state.kind === "ready" && state.prepared.fontFallback && (
        <p className="paperback-note" role="status">
          {k.styleFallback}
        </p>
      )}
      {state.kind === "ready" && interactive && <SpreadNote />}
      {message && (
        <p className="replace-count" role="status">
          {message}
        </p>
      )}
      {/* Couverture complète (#78) : elle attend le nombre de pages de l'intérieur pour la largeur du dos. */}
      {(state.kind === "ready" || state.kind === "busy") && <FullCoverSection onChecks={setCoverChecks} pages={state.kind === "ready" ? state.prepared.pages : null} />}
      {/* Le gabarit de couverture au-dessus ; Fermer et l'export de l'intérieur sur la même ligne. */}
      <div className="assistant-actions replace-actions paperback-actions">
        <button type="button" disabled={state.kind !== "ready" || saving} onClick={() => void save("cover")}>
          {k.saveCover}
        </button>
        <div className="paperback-row">
          <button type="button" onClick={() => useCosmos.getState().setDialog(null)}>
            {t.gallery.close}
          </button>
          <button type="button" className="is-primary" disabled={state.kind !== "ready" || saving} onClick={() => void save("interior")}>
            {k.saveInterior}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Ouverture du premier chapitre, telle qu'elle s'imprimera : la vraie page du PDF. L'ancienne reste pendant le calcul. */
function OpeningPreview({ prepared, label }: { prepared: PreparedPaperback | null; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!prepared) return;
    let stale = false;
    void (async () => {
      try {
        const data = await prepared.opening();
        if (stale) return;
        if (!data) return setDrawn(false);
        const { openPdf, renderPage } = await import("../pdfDocument");
        const doc = await openPdf(data);
        try {
          if (!stale && canvas.current) await renderPage(doc, 1, canvas.current, 220);
          if (!stale) setDrawn(true);
        } finally {
          void doc.loadingTask.destroy();
        }
      } catch (err) {
        // Un aperçu manqué n'empêche pas d'enregistrer le livre.
        console.error(err);
        if (!stale) setDrawn(false);
      }
    })();
    return () => {
      stale = true;
    };
  }, [prepared]);
  return <canvas ref={canvas} role="img" aria-label={label} className={`paperback-opening${drawn ? "" : " is-hidden"}${prepared ? "" : " is-working"}`} />;
}

/** Livre-jeu (lot 13) : les choix dont la suite est sur la même double page, dans le livre qu'on vient de composer. */
function SpreadNote() {
  const k = useT().paperback;
  const spans = usePaperbackSpreads((s) => s.spans);
  const nodes = useCosmos((s) => s.nodes);
  const plan = useCosmos((s) => s.plan);
  const manuscript = useCosmos((s) => s.manuscript);
  if (!spans) return null;
  const numbers = projectSections(useCosmos.getState()).numbers;
  const scenes = interactiveScenes(nodes, plan);
  const targets = targetsOf({ scenes, slugs: interactiveSlugs(nodes, plan), manuscript });
  const links = scenes.flatMap((sc) => (targets.get(sc.id) ?? []).flatMap((to) => (numbers[sc.id] && numbers[to] ? [{ from: numbers[sc.id], to: numbers[to] }] : [])));
  const found = sameSpread(spans, links);
  return (
    <p className={`replace-count${found.length ? " paperback-warning" : ""}`} role="status">
      {found.length === 0 ? k.spreadsOk : fmt(k.spreadsSome, { n: found.length, list: found.slice(0, 6).map((f) => `${f.from} \u2192 ${f.to}`).join(", ") + (found.length > 6 ? ", …" : "") })}
    </p>
  );
}
