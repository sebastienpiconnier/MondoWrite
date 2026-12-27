// Fenêtre « Livre numérique (EPUB) » du menu Exporter (#260) : bilan avant export, style du livre, lettrine et
// couverture, puis l'enregistrement. Style et lettrine sont ceux du livre broché ; un livre-jeu n'en a pas. Elle tient
// aussi sur un téléphone, où celle du livre broché n'est pas proposée.

import { useEffect, useState } from "react";
import { useCosmos } from "../store";
import { fmt } from "../i18n";
import { useVocab } from "../vocab";
import { useSettings } from "../settings";
import { storage } from "../storage";
import { isBlank } from "../manuscript";
import { BOOK_STYLES, type BookStyle } from "../export/bookStyles";
import { novelEpubFile } from "../export/epubFile";
import { projectEpubCover } from "../export/projectCover";
import { useInteractive } from "../interactive/useInteractive";
import { ExportChecks } from "./ExportChecks";
import { usePhone } from "./usePhone";

type Cover = { status: "working" } | { status: "none" } | { status: "ready"; url: string };

export function EpubPanel() {
  const { t } = useVocab();
  const k = t.epubExport;
  const p = t.paperback;
  const lang = useSettings((s) => s.lang);
  const author = useSettings((s) => s.author);
  const title = useCosmos((s) => s.title).trim() || t.home.untitled;
  const visual = useCosmos((s) => s.pitch.visuel);
  const bookStyle = useCosmos((s) => s.bookStyle);
  const dropCap = useCosmos((s) => s.print.dropCap);
  const empty = useCosmos((s) => !Object.values(s.manuscript).some((html) => !isBlank(html)));
  const interactive = useInteractive();
  const phone = usePhone();
  const [cover, setCover] = useState<Cover>({ status: "working" });
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  // La couverture telle qu'elle sera dans le fichier, dessinée à l'ouverture.
  useEffect(() => {
    let stale = false;
    let url = "";
    void projectEpubCover(title, author.trim())
      .catch(() => null)
      .then((image) => {
        if (stale) return;
        if (!image) return setCover({ status: "none" });
        url = URL.createObjectURL(new Blob([image.data as BlobPart], { type: "image/jpeg" }));
        setCover({ status: "ready", url });
      });
    return () => {
      stale = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [title, author, visual]);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setMessage(t.screenplay.export.working);
    try {
      const file = interactive ? await (await import("../interactive/gamebookExport")).gamebookFile("epub", title, author.trim()) : await novelEpubFile({ t, lang, author }, true);
      if (!file) return setMessage(t.exports.emptyManuscript);
      setMessage((await storage.saveAs(file, k.save)) ? t.screenplay.export.done : "");
    } catch (err) {
      console.error(err);
      setMessage(t.screenplay.export.failed);
    } finally {
      setSaving(false);
    }
  };
  const toBible = () => {
    const s = useCosmos.getState();
    s.setDialog(null);
    s.setView("bible");
  };

  return (
    <form className="paperback-panel replace-panel" onSubmit={(e) => e.preventDefault()}>
      <h2 id="app-dialog-title">{k.title}</h2>
      <p className="paperback-intro">{interactive ? k.introGamebook : k.intro}</p>
      {!empty && <ExportChecks alt />}
      <div className="paperback-style">
        <div className="paperback-style-choice">
          {!interactive && (
            <>
              <label className="replace-field">
                <span>{p.style}</span>
                <select value={bookStyle} aria-describedby="epub-style-hint" onChange={(e) => useCosmos.getState().setBookStyle(e.target.value as BookStyle)}>
                  {BOOK_STYLES.map((id) => (
                    <option key={id} value={id}>
                      {p.styles[id]}
                    </option>
                  ))}
                </select>
              </label>
              <p id="epub-style-hint" className="paperback-note">{p.styleHints[bookStyle]}</p>
              <div className="replace-options paperback-options">
                <label>
                  <input type="checkbox" checked={dropCap} onChange={(e) => useCosmos.getState().setPrint({ dropCap: e.target.checked })} /> {p.dropCap}
                </label>
              </div>
              <p className="paperback-note">{k.shared}</p>
            </>
          )}
          <p className="paperback-note">{cover.status === "none" ? k.noCover : k.coverHint}</p>
          {cover.status === "none" ? (
            <button type="button" className="link-button epub-cover-link" onClick={toBible}>
              {k.addCover}
            </button>
          ) : (
            !phone && (
              <button type="button" className="link-button epub-cover-link" onClick={() => useCosmos.getState().setDialog("paperback")}>
                {k.editCover}
              </button>
            )
          )}
        </div>
        {cover.status === "ready" && <img className="epub-cover" src={cover.url} alt={fmt(k.coverAlt, { title })} />}
        {cover.status === "working" && visual && <div className="epub-cover is-working" aria-hidden="true" />}
      </div>
      <p className="replace-count" role="status">
        {empty ? t.exports.emptyManuscript : message}
      </p>
      <div className="assistant-actions replace-actions paperback-actions">
        <div className="paperback-row">
          <button type="button" onClick={() => useCosmos.getState().setDialog(null)}>
            {t.gallery.close}
          </button>
          <button type="button" className="is-primary" disabled={empty || saving} onClick={() => void save()}>
            {k.save}
          </button>
        </div>
      </div>
    </form>
  );
}
