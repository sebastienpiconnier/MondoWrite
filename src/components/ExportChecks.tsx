// « Avant d'exporter » (#260) : une ligne à déplier dans le menu Exporter (EPUB) et la fenêtre « Livre broché ».
// Elle lit ce qui existe déjà (export/preflight.ts) ; chaque point mène au passage ou au réglage. Rien ne bloque.

import { useMemo, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { bookOrder } from "../book";
import { sceneChecks, type SceneCheck, type SceneCheckKind } from "../export/preflight";

/** Point qui ne vient pas du texte (image trop petite, ISBN, nombre de pages), apporté par la fenêtre. */
export interface ExtraCheck {
  key: string;
  text: string;
  where?: string;
  go: () => void;
}

const KINDS: SceneCheckKind[] = ["empty", "revisit", "comment", "ia", "noAlt"];
/** Au-delà, un groupe se déplie à la demande. */
const SHOWN = 5;

/** Ferme la fenêtre en cours et ouvre la scène, au passage quand on le connaît. */
export function openCheckedScene(check: Pick<SceneCheck, "cardId"> & Partial<SceneCheck>) {
  const s = useCosmos.getState();
  s.setDialog(null);
  s.openInManuscript(check.cardId, check.needle, undefined, check.nth);
  if (check.kind === "comment" && check.markId) s.setCommentFocus({ cardId: check.cardId, id: check.markId, reveal: true });
}

export function ExportChecks({ alt = false, extra = [], onGo }: { alt?: boolean; extra?: ExtraCheck[]; onGo?: () => void }) {
  const t = useT();
  const k = t.exportChecks;
  const nodes = useCosmos((s) => s.nodes);
  const plan = useCosmos((s) => s.plan);
  const manuscript = useCosmos((s) => s.manuscript);
  const comments = useCosmos((s) => s.comments);
  const [all, setAll] = useState<SceneCheckKind[]>([]);
  const checks = useMemo(() => sceneChecks(nodes.map((n) => n.data), bookOrder(nodes, plan), manuscript, comments, alt), [nodes, plan, manuscript, comments, alt]);
  const titles = useMemo(() => new Map(nodes.map((n) => [n.id, n.data.title.trim()])), [nodes]);
  const total = checks.length + extra.length;
  if (total === 0) return <p className="export-checks-none">{k.none}</p>;

  const sceneTitle = (id: string) => titles.get(id) || t.bible.untitled;
  const item = (key: string, text: string, where: string | undefined, go: () => void) => (
    <li key={key}>
      <button type="button" className="todo-item" onClick={go}>
        <span className="todo-text">{text}</span>
        {where && <span className="todo-where">{where}</span>}
      </button>
    </li>
  );
  return (
    <details className="export-checks">
      <summary>{total === 1 ? k.one : fmt(k.some, { n: total })}</summary>
      {KINDS.map((kind) => {
        const items = checks.filter((c) => c.kind === kind);
        if (items.length === 0) return null;
        const shown = all.includes(kind) ? items : items.slice(0, SHOWN);
        return (
          <section key={kind} aria-label={k.kinds[kind]}>
            <h4>
              {k.kinds[kind]} <span className="toc-count">{items.length}</span>
            </h4>
            <ul>
              {shown.map((c, i) =>
                item(`${c.cardId}-${i}`, c.text || sceneTitle(c.cardId), c.text ? fmt(t.todos.inScene, { title: sceneTitle(c.cardId) }) : undefined, () => {
                  onGo?.();
                  openCheckedScene(c);
                }),
              )}
            </ul>
            {items.length > shown.length && (
              <button type="button" className="link-button" onClick={() => setAll([...all, kind])}>
                {fmt(k.more, { n: items.length - shown.length })}
              </button>
            )}
          </section>
        );
      })}
      {extra.length > 0 && (
        <section aria-label={k.print}>
          <h4>
            {k.print} <span className="toc-count">{extra.length}</span>
          </h4>
          <ul>{extra.map((x) => item(x.key, x.text, x.where, x.go))}</ul>
        </section>
      )}
      <p className="export-checks-hint">{k.hint}</p>
    </details>
  );
}
