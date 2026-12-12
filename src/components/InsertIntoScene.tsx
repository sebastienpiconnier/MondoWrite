// Fenêtre d'insertion (#240), dialogue `insert`, dans deux sens :
// - « Insérer dans une scène… » (menu ⋯ d'une carte Fragment ou Idée, carte agrandie) : on choisit la scène (ordre
//   du récit) et l'endroit (fin ou début de son texte) ; le store fait le reste (`insertIntoScene`).
// - « Insérer une carte ici… » (Manuscrit d'un roman) : on choisit le Fragment ou l'Idée, dont le texte entre au
//   curseur (`insertAtCaret`, inscrit par la vue Manuscrit).
// Dans les deux cas, ce qui est déjà relié par un fil (la scène du fragment, les fragments de la scène) vient en
// tête. Clavier : flèches, Entrée ; doigt et souris : toucher une ligne.

import { useMemo, useRef, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useVocab } from "../vocab";
import { bookOrder } from "../book";
import { countWords } from "../manuscript";
import { plainText } from "../search";
import { canInsertIntoScene, insertAtCaret, linkedFirst, type InsertWhere } from "../insertCard";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

interface Row {
  id: string;
  label: string;
  kind: string;
  detail: string | null;
  linked: boolean;
  search: string;
}

export function InsertIntoSceneDialog() {
  const all = useT();
  const t = all.insertCard;
  const { t: vocab, types } = useVocab();
  const cardId = useCosmos((s) => s.insertCardId);
  const caretScene = useCosmos((s) => s.insertCaretScene);
  const card = useCosmos((s) => s.nodes.find((n) => n.id === s.insertCardId)?.data);
  const scene = useCosmos((s) => s.nodes.find((n) => n.id === s.insertCaretScene)?.data);
  const nodes = useCosmos((s) => s.nodes);
  const edges = useCosmos((s) => s.edges);
  const plan = useCosmos((s) => s.plan);
  const kind = useCosmos((s) => s.kind);
  const screenplay = useCosmos((s) => s.screenplay);
  const manuscript = useCosmos((s) => s.manuscript);
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<InsertWhere>("end");
  const [active, setActive] = useState(0);
  const [refused, setRefused] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const toCaret = !cardId && !!caretScene;
  const anchor = toCaret ? caretScene : cardId;

  const rows = useMemo((): Row[] => {
    if (!anchor) return [];
    const wordsLabel = (n: number) => (n === 1 ? t.wordsOne : fmt(t.words, { n }));
    const byId = new Map(nodes.map((n) => [n.id, n.data]));
    if (toCaret) {
      // Les Fragments, puis les Idées écrites, dans l'ordre du canevas.
      const ids = [...nodes]
        .filter((n) => canInsertIntoScene(n.data.type) && plainText(n.data.html ?? "").trim())
        .sort((a, b) => (a.data.type === b.data.type ? a.position.y - b.position.y || a.position.x - b.position.x : a.data.type === "fragment" ? -1 : 1))
        .map((n) => n.id);
      return linkedFirst(ids, anchor, edges).map(({ id, linked }) => {
        const c = byId.get(id)!;
        const text = plainText(c.html ?? "").trim();
        const label = c.title.trim() || text.split(/\s+/).slice(0, 8).join(" ");
        return { id, label, kind: types[c.type].label, detail: wordsLabel(countWords(c.html)), linked, search: fold(`${c.title} ${text}`) };
      });
    }
    // Les scènes dans l'ordre du récit : celui du livre (pages hors récit et scènes « À placer » comprises) pour un
    // roman, celui des en-têtes pour un scénario (une scène hors du scénario n'a pas de texte où entrer).
    const ids =
      kind === "scenario"
        ? (screenplay?.elements ?? []).flatMap((el) => (el.type === "sceneHeading" && el.cardId && byId.get(el.cardId)?.type === "scene" ? [el.cardId] : []))
        : bookOrder(nodes, plan);
    const rank = new Map(ids.map((id, i) => [id, i + 1]));
    return linkedFirst(ids, anchor, edges).map(({ id, linked }) => {
      const title = byId.get(id)?.title.trim() ?? "";
      // Roman : ses mots aident à reconnaître la scène (un scénario se compte en pages, pas ici).
      return { id, label: title || vocab.screenplay.untitledScene, kind: fmt(all.card.sceneNumber, { n: rank.get(id) ?? 0 }), detail: kind === "scenario" ? null : wordsLabel(countWords(manuscript[id])), linked, search: fold(title) };
    });
  }, [anchor, toCaret, nodes, edges, plan, kind, screenplay, manuscript, types, vocab, all, t]);

  const found = useMemo(() => {
    const q = fold(query.trim());
    return q ? rows.filter((r) => r.search.includes(q)) : rows;
  }, [rows, query]);
  const current = Math.min(active, Math.max(0, found.length - 1));

  if (toCaret ? !scene : !card) return null;
  const blank = !toCaret && !plainText(card?.html ?? "").trim();
  const heading = toCaret
    ? scene?.title.trim()
      ? fmt(t.caretTitle, { title: scene.title.trim() })
      : t.here
    : card?.title.trim()
      ? fmt(t.title, { title: card.title.trim() })
      : t.titleUntitled;

  const pick = (id: string | undefined) => {
    if (!id) return;
    if (toCaret) {
      // La fenêtre se ferme d'abord : le texte entre au curseur de l'éditeur, qui reprend le focus.
      useCosmos.getState().setDialog(null);
      insertAtCaret(id);
      return;
    }
    if (!useCosmos.getState().insertIntoScene(cardId!, id, where)) {
      setRefused(true);
      return;
    }
    useCosmos.getState().openInsertIntoScene(null);
  };

  const move = (step: number) => {
    if (found.length === 0) return;
    const next = (current + step + found.length) % found.length;
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="goto insert-scene">
      <h2 id="app-dialog-title">{heading}</h2>
      <p className="goto-hint">{toCaret ? t.caretHint : t.hint}</p>
      {blank ? (
        <p className="goto-empty" role="status">
          {t.blank}
        </p>
      ) : rows.length === 0 ? (
        <p className="goto-empty" role="status">
          {toCaret ? t.noCard : t.noScene}
        </p>
      ) : (
        <>
          {!toCaret && (
            <fieldset className="insert-scene-where">
              <legend>{t.where}</legend>
              {(["end", "start"] as const).map((w) => (
                <label key={w}>
                  <input type="radio" name="insert-scene-where" value={w} checked={where === w} onChange={() => setWhere(w)} />
                  {w === "end" ? t.end : t.start}
                </label>
              ))}
            </fieldset>
          )}
          <input
            className="goto-input"
            type="search"
            autoFocus
            value={query}
            aria-label={toCaret ? t.searchCard : t.search}
            aria-controls="insert-scene-list"
            aria-activedescendant={found[current] ? `insert-scene-${found[current].id}` : undefined}
            placeholder={toCaret ? t.searchCard : t.search}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") (e.preventDefault(), move(1));
              else if (e.key === "ArrowUp") (e.preventDefault(), move(-1));
              else if (e.key === "Enter") (e.preventDefault(), pick(found[current]?.id));
            }}
          />
          {refused && (
            <p className="goto-empty" role="alert">
              {t.refused}
            </p>
          )}
          {found.length === 0 ? (
            <p className="goto-empty" role="status">
              {t.empty}
            </p>
          ) : (
            <ul className="goto-list" id="insert-scene-list" ref={listRef} role="listbox" aria-label={toCaret ? t.cards : t.results}>
              {found.map((row, i) => (
                <li key={row.id} id={`insert-scene-${row.id}`} role="option" aria-selected={i === current}>
                  <button type="button" className={`goto-item${i === current ? " is-active" : ""}`} tabIndex={-1} onClick={() => pick(row.id)} onPointerEnter={() => setActive(i)}>
                    <span className="goto-label">{row.label}</span>
                    <span className="goto-kind">{row.linked ? `${t.linked} · ${row.kind}` : row.kind}</span>
                    {row.detail && <span className="goto-detail">{row.detail}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
