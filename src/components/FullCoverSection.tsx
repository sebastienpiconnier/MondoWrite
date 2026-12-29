// Couverture complète du livre broché (#78), dans la fenêtre « Livre broché (KDP) » : réglages (cadrage, place du
// titre, fond de la quatrième, couleur du dos, présentation de l'auteur), contrôles, aperçu du vrai PDF (pdf.js)
// et enregistrement. La mise en page attend le nombre de pages de l'intérieur (largeur du dos). Réglages gardés
// dans le projet (`coverDesign`). Textes : titre du projet, nom signé du profil (nom de plume d'abord), accroche
// et quatrième de couverture de la Bible, parcours du profil. Pas d'ISBN à part : le code-barres de KDP le porte déjà.

import { useEffect, useId, useRef, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useSettings } from "../settings";
import { storage } from "../storage";
import { isMediaName } from "../media";
import { loadPaperback } from "../export";
import { fileName } from "../screenplay/export";
import { BLOCKING, type CoverCheck } from "../export/fullCover";
import { coverGenre } from "../ai/imageGen";
import { COVER_FONTS, resolveCoverFont, type CoverFontChoice } from "../export/coverFonts";
import { FontList } from "./SystemFontField";
import { COVER_BACKS, COVER_CROPS, COVER_TITLE_PLACES, type CoverBack } from "../export/coverDesign";

const PREVIEW_WIDTH = 560;
const DELAY = 400;

type Upscale =
  | { status: "idle" }
  | { status: "download" }
  | { status: "running"; done: number; total: number; slow: boolean }
  | { status: "done"; width: number; height: number }
  | { status: "failed"; reason: "network" | "size" | "checksum" | "runtime" | "tooBig" | "cancelled" };

type Preview = { status: "working" } | { status: "failed" } | { status: "ready"; checks: CoverCheck[]; edge: string | null };

function CoverPosition<T extends "top" | "bottom" | "center">({ label, choices, labels, value, onChange, disabled, crop }: {
  label: string; choices: readonly T[]; labels: Record<T, string>; value: T;
  onChange: (value: T) => void; disabled?: boolean; crop?: boolean;
}) {
  const name = useId();
  return <fieldset className="cover-position" disabled={disabled}>
    <legend>{label}</legend>
    <div>{choices.map((choice) => (
      <label key={choice}>
        <input type="radio" name={name} value={choice} checked={choice === value} onChange={() => onChange(choice)} />
        <svg width="18" height="24" viewBox="0 0 18 24" fill="none" aria-hidden="true">
          <rect x="1" y="1" width="16" height="22" rx="2" stroke="currentColor" />
          <rect x="4" y={choice === "top" ? 4 : choice === "bottom" ? 16 : 10} width="10" height="4" rx="1" fill="currentColor" />
          {!crop && <path d={choice === "top" ? "M6 19h6" : "M6 5h6"} stroke="currentColor" />}
        </svg>
        {labels[choice]}
      </label>
    ))}</div>
  </fieldset>;
}

export function FullCoverSection({ pages, onChecks }: { pages: number | null; onChecks?: (checks: CoverCheck[]) => void }) {
  const t = useT();
  const k = t.paperback.full;
  const fontId = useId();
  const print = useCosmos((s) => s.print);
  const design = useCosmos((s) => s.coverDesign);
  const setDesign = useCosmos((s) => s.setCoverDesign);
  const title = useCosmos((s) => s.title);
  const tagline = useCosmos((s) => s.pitch.tagline ?? "");
  const backCopy = useCosmos((s) => s.pitch.quatrieme ?? "");
  const visualName = useCosmos((s) => s.pitch.visuel ?? "");
  const visual = isMediaName(visualName) ? visualName : "";
  const pitchGenre = useCosmos((s) => s.pitch.genre);
  const pitchTone = useCosmos((s) => s.pitch.ton);
  const genre = coverGenre(pitchGenre, pitchTone);
  const author = useSettings((s) => s.author).trim();
  const bio = useSettings((s) => s.profile.bio).trim();
  const [preview, setPreview] = useState<Preview>({ status: "working" });
  // L'aperçu précédent reste affiché, estompé, pendant qu'on prépare le suivant.
  const [drawn, setDrawn] = useState(false);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const bytes = useRef<Uint8Array | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const image = useRef<{ name: string; img: HTMLImageElement | null } | null>(null);
  const [upscale, setUpscale] = useState<Upscale>({ status: "idle" });
  const upscaleStop = useRef<AbortController | null>(null);
  useEffect(() => () => upscaleStop.current?.abort(), []);
  const busyUpscaling = upscale.status === "download" || upscale.status === "running";
  // Agrandissement sur l'appareil (#78, lot 4) : la nouvelle image remplace celle de la couverture.
  const runUpscale = async () => {
    const img = image.current?.img;
    if (!img || busyUpscaling) return;
    const stop = new AbortController();
    upscaleStop.current = stop;
    setUpscale({ status: "download" });
    let slow = false;
    try {
      const { upscaleImage } = await import("../upscaler");
      const blob = await upscaleImage(
        img,
        (s) => {
          if (s.kind === "start") slow = s.backend !== "webgpu";
          if (s.kind === "start" || s.kind === "tile") setUpscale({ status: "running", done: s.kind === "tile" ? s.done : 0, total: s.kind === "tile" ? s.total : 0, slow });
        },
        stop.signal,
      );
      const name = await useCosmos.getState().setUpscaledCover(new Uint8Array(await blob.arrayBuffer()));
      if (!name) throw new Error("medias");
      setUpscale({ status: "done", width: img.naturalWidth * 2, height: img.naturalHeight * 2 });
    } catch (err) {
      const reason = (err as { reason?: string }).reason;
      if (reason !== "cancelled") console.error(err);
      setUpscale({ status: "failed", reason: (["network", "size", "checksum", "tooBig", "cancelled"].includes(reason ?? "") ? reason : "runtime") as "runtime" });
    } finally {
      upscaleStop.current = null;
    }
  };

  useEffect(() => {
    if (pages === null) return;
    let stale = false;
    setPreview({ status: "working" });
    bytes.current = null;
    const timer = window.setTimeout(async () => {
      try {
        // L'image n'est relue que si elle a changé.
        if (visual && image.current?.name !== visual) {
          const { loadImage } = await import("../export/coverImage");
          const url = await storage.mediaUrl(visual).catch(() => null);
          let img: HTMLImageElement | null = null;
          if (url) {
            try {
              img = await loadImage(url);
            } catch {
              img = null;
            }
          }
          image.current = { name: visual, img };
        }
        const img = visual ? (image.current?.img ?? null) : null;
        const { prepareFullCover } = await loadPaperback();
        const prepared = await prepareFullCover({
          trim: print.trim,
          paper: print.paper,
          pages,
          design,
          texts: { title, author, tagline, back: backCopy, bio: design.bio ? bio : "" },
          image: img ? { width: img.naturalWidth, height: img.naturalHeight } : null,
          genre,
        });
        const { prepareCoverArt } = await import("../export/coverImage");
        const art = img ? prepareCoverArt(img, prepared.layout, design.back === "image") : null;
        const data = await prepared.draw(art);
        if (stale) return;
        bytes.current = data;
        const { openPdf, renderPage } = await import("../pdfDocument");
        const doc = await openPdf(data);
        try {
          if (!stale && canvas.current) await renderPage(doc, 1, canvas.current, PREVIEW_WIDTH);
        } finally {
          void doc.loadingTask.destroy();
        }
        if (!stale) {
          onChecks?.(prepared.layout.checks);
          setPreview({ status: "ready", checks: prepared.layout.checks, edge: art?.edge ?? null });
          setDrawn(true);
        }
      } catch (err) {
        console.error(err);
        if (!stale) setPreview({ status: "failed" });
      }
    }, DELAY);
    return () => {
      stale = true;
      window.clearTimeout(timer);
    };
  }, [pages, print.trim, print.paper, design, title, author, tagline, backCopy, bio, visual, genre]);

  const blocked = preview.status !== "ready" || preview.checks.some((c) => BLOCKING.includes(c.kind));
  const save = async () => {
    if (blocked || saving || !bytes.current) return;
    setSaving(true);
    setMessage(t.screenplay.export.working);
    try {
      const name = fmt(k.name, { title: title.trim() || t.home.untitled });
      const data = bytes.current;
      const saved = await storage.saveAs({ name: `${fileName(name, "mondowrite")}.pdf`, extension: "pdf", mime: "application/pdf", data }, k.save);
      setMessage(saved ? t.screenplay.export.done : "");
    } catch (err) {
      console.error(err);
      setMessage(t.screenplay.export.failed);
    } finally {
      setSaving(false);
    }
  };

  const checkText = (c: CoverCheck) =>
    c.kind === "lowRes" ? fmt(c.severe ? k.checks.lowResSevere : k.checks.lowRes, { dpi: c.dpi }) : c.kind === "backOverflow" ? fmt(k.checks.backOverflow, { n: c.lines }) : k.checks[c.kind];
  const edge = preview.status === "ready" ? preview.edge : null;
  const toBible = () => {
    const s = useCosmos.getState();
    s.setDialog(null);
    s.setView("bible");
  };

  return (
    <section className="full-cover" aria-labelledby="full-cover-heading">
      <h3 id="full-cover-heading" tabIndex={-1}>{k.heading}</h3>
      <p className="paperback-note">{k.intro}</p>
      <div className="paperback-grid">
        <CoverPosition label={k.titlePlace} choices={COVER_TITLE_PLACES} labels={k.titlePlaces} value={design.titlePlace}
          disabled={design.titleOnImage} onChange={(titlePlace) => setDesign({ titlePlace })} />
        {!design.titleOnImage && (
          <div className="replace-field cover-font">
            <label htmlFor={fontId}>{k.font}</label>
            <FontList<CoverFontChoice> id={fontId} label={k.font} current={design.font} options={COVER_FONTS}
              optionLabel={(id) => id === "auto" ? fmt(k.fontAuto, { font: k.fonts[resolveCoverFont("auto", genre)] }) : k.fonts[id]}
              preview={(id) => id === "auto" ? undefined : { fontFamily: `var(--cover-font-${id})` }}
              onChoose={(font) => setDesign({ font })} />
          </div>
        )}
        {visual && (
          <CoverPosition label={k.crop} choices={COVER_CROPS} labels={k.crops} value={design.crop}
            onChange={(crop) => setDesign({ crop })} crop />
        )}
        {visual && (
          <label className="replace-field">
            <span>{k.back}</span>
            <select value={design.back} onChange={(e) => setDesign({ back: e.target.value as CoverBack })}>
              {COVER_BACKS.map((id) => (
                <option key={id} value={id}>
                  {k.backs[id]}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="replace-field full-cover-color">
          <label htmlFor="full-cover-spine">{k.spineColor}</label>
          <input id="full-cover-spine" type="color" value={design.spineColor || edge || "#1f2a44"} onChange={(e) => setDesign({ spineColor: e.target.value.toLowerCase() })} />
          {design.spineColor && visual && (
            <button type="button" className="link-button" onClick={() => setDesign({ spineColor: "" })}>
              {k.spineAuto}
            </button>
          )}
        </div>
      </div>
      <div className="replace-options paperback-options">
        {visual && (
          <label>
            <input type="checkbox" checked={design.titleOnImage} onChange={(e) => setDesign({ titleOnImage: e.target.checked })} /> {k.titleOnImage}
          </label>
        )}
        {!design.titleOnImage && (
          <label>
            <input type="checkbox" checked={design.shadow} onChange={(e) => setDesign({ shadow: e.target.checked })} /> {k.shadow}
          </label>
        )}
        <label>
          <input type="checkbox" checked={design.bio && !!bio} disabled={!bio} onChange={(e) => setDesign({ bio: e.target.checked })} /> {k.bio}
        </label>
      </div>
      {!bio && <p className="paperback-note">{k.bioEmpty}</p>}
      {!design.titleOnImage && design.font === "auto" && <p className="paperback-note">{genre ? fmt(k.fontGenre, { font: k.fonts[resolveCoverFont("auto", genre)] }) : k.fontNoGenre}</p>}
      {preview.status === "ready" && preview.checks.length > 0 && (
        <ul className="full-cover-checks" role="status">
          {preview.checks.map((c) => (
            <li key={c.kind} className={BLOCKING.includes(c.kind) || (c.kind === "lowRes" && c.severe) ? "is-blocking" : ""}>
              {checkText(c)}
              {c.kind === "lowRes" && visual && !busyUpscaling && upscale.status !== "done" && (
                <>
                  {" "}
                  <button type="button" className="link-button" onClick={() => void runUpscale()}>
                    {k.upscale}
                  </button>
                </>
              )}
              {c.kind === "noBack" && (
                <>
                  {" "}
                  <button type="button" className="link-button" onClick={toBible}>
                    {k.writeBack}
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {preview.status === "ready" && preview.checks.some((c) => c.kind === "lowRes") && upscale.status === "idle" && visual && <p className="paperback-note">{k.upscaleNote}</p>}
      {upscale.status !== "idle" && (
        <div className="full-cover-upscale" role="status" aria-live="polite">
          {upscale.status === "download" && <span>{k.upscaleDownload}</span>}
          {upscale.status === "running" && (
            <>
              <progress max={upscale.total || 1} value={upscale.done} />
              <span>{upscale.total ? fmt(k.upscaleRunning, { done: upscale.done, total: upscale.total }) : k.upscaleDownload}</span>
              {upscale.slow && <span className="paperback-note">{k.upscaleSlow}</span>}
            </>
          )}
          {busyUpscaling && (
            <button type="button" className="link-button" onClick={() => upscaleStop.current?.abort()}>
              {k.upscaleCancel}
            </button>
          )}
          {upscale.status === "done" && <span>{fmt(k.upscaleDone, { w: upscale.width, h: upscale.height })}</span>}
          {upscale.status === "failed" && <span>{k.upscaleErrors[upscale.reason]}</span>}
        </div>
      )}
      <figure className="full-cover-preview" aria-label={k.preview}>
        {preview.status !== "ready" && !(drawn && preview.status === "working") && (
          <p className="replace-count" aria-live="polite">
            {pages === null || preview.status === "working" ? k.previewWorking : k.previewFailed}
          </p>
        )}
        <canvas ref={canvas} className={!drawn || preview.status === "failed" ? "is-hidden" : preview.status === "working" ? "is-working" : ""} />
      </figure>
      {message && (
        <p className="replace-count" role="status">
          {message}
        </p>
      )}
      <div className="assistant-actions replace-actions full-cover-actions">
        <button type="button" className="is-primary" disabled={blocked || saving} onClick={() => void save()}>
          {k.save}
        </button>
      </div>
    </section>
  );
}
