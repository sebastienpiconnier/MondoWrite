// Fenêtre « Insérer dans une scène… » (#240), ouverte du menu ⋯ d'une carte Fragment ou Idée, ou de la carte
// agrandie : on choisit la scène (ordre du récit, recherche par titre) et l'endroit (fin ou début de son texte).
// Le store fait le reste (`insertIntoScene`) : texte, fils, corbeille, message « Annuler ». Clavier : flèches,
// Entrée ; doigt et souris : toucher une scène.

import { useMemo, useRef, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { useVocab } from "../vocab";
import { bookOrder } from "../book";
import { countWords } from "../manuscript";
import { plainText } from "../search";
import type { InsertWhere } from "../insertCard";

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export function InsertIntoSceneDialog() {
  const all = useT();
  const t = all.insertCard;
  const { t: vocab } = useVocab();
  const cardId = useCosmos((s) => s.insertCardId);
  const card = useCosmos((s) => s.nodes.find((n) => n.id === s.insertCardId)?.data);
  const nodes = useCosmos((s) => s.nodes);
  const plan = useCosmos((s) => s.plan);
  const kind = useCosmos((s) => s.kind);
  const screenplay = useCosmos((s) => s.screenplay);
  const manuscript = useCosmos((s) => s.manuscript);
  const [query, setQuery] = useState("");
  const [where, setWhere] = useState<InsertWhere>("end");
  const [active, setActive] = useState(0);
  const [refused, setRefused] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  // Les scènes dans l'ordre du récit : celui du livre (pages hors récit et scènes « À placer » comprises) pour un
  // roman, celui des en-têtes pour un scénario (une scène hors du scénario n'a pas de texte où entrer).
  const scenes = useMemo(() => {
    const titles = new Map(nodes.map((n) => [n.id, n.data]));
    const ids =
      kind === "scenario"
        ? (screenplay?.elements ?? []).flatMap((el) => (el.type === "sceneHeading" && el.cardId && titles.get(el.cardId)?.type === "scene" ? [el.cardId] : []))
        : bookOrder(nodes, plan);
    return ids.map((id, i) => {
      // Roman : ses mots aident à reconnaître la scène (un scénario se compte en pages, pas ici).
      const words = kind === "scenario" ? null : countWords(manuscript[id]);
      return { id, rank: i + 1, title: titles.get(id)?.title.trim() ?? "", words };
    });
  }, [nodes, plan, kind, screenplay, manuscript]);

  const found = useMemo(() => {
    const q = fold(query.trim());
    return q ? scenes.filter((s) => fold(s.title).includes(q)) : scenes;
  }, [scenes, query]);
  const current = Math.min(active, Math.max(0, found.length - 1));

  if (!cardId || !card) return null;
  const blank = !plainText(card.html ?? "").trim();
  const heading = card.title.trim() ? fmt(t.title, { title: card.title.trim() }) : t.titleUntitled;

  const pick = (sceneId: string | undefined) => {
    if (!sceneId) return;
    const s = useCosmos.getState();
    if (!s.insertIntoScene(cardId, sceneId, where)) {
      setRefused(true);
      return;
    }
    s.openInsertIntoScene(null);
  };

  const move = (step: number) => {
    if (found.length === 0) return;
    const next = (current + step + found.length) % found.length;
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: "nearest" });
  };

  const wordsLabel = (n: number) => (n === 1 ? t.wordsOne : fmt(t.words, { n }));

  return (
    <div className="goto insert-scene">
      <h2 id="app-dialog-title">{heading}</h2>
      <p className="goto-hint">{t.hint}</p>
      {blank ? (
        <p className="goto-empty" role="status">
          {t.blank}
        </p>
      ) : scenes.length === 0 ? (
        <p className="goto-empty" role="status">
          {t.noScene}
        </p>
      ) : (
        <>
          <fieldset className="insert-scene-where">
            <legend>{t.where}</legend>
            {(["end", "start"] as const).map((w) => (
              <label key={w}>
                <input type="radio" name="insert-scene-where" value={w} checked={where === w} onChange={() => setWhere(w)} />
                {w === "end" ? t.end : t.start}
              </label>
            ))}
          </fieldset>
          <input
            className="goto-input"
            type="search"
            autoFocus
            value={query}
            aria-label={t.search}
            aria-controls="insert-scene-list"
            aria-activedescendant={found[current] ? `insert-scene-${found[current].id}` : undefined}
            placeholder={t.search}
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
            <ul className="goto-list" id="insert-scene-list" ref={listRef} role="listbox" aria-label={t.results}>
              {found.map((scene, i) => (
                <li key={scene.id} id={`insert-scene-${scene.id}`} role="option" aria-selected={i === current}>
                  <button type="button" className={`goto-item${i === current ? " is-active" : ""}`} tabIndex={-1} onClick={() => pick(scene.id)} onPointerEnter={() => setActive(i)}>
                    <span className="goto-label">{scene.title || vocab.screenplay.untitledScene}</span>
                    <span className="goto-kind">{fmt(all.card.sceneNumber, { n: scene.rank })}</span>
                    {scene.words !== null && <span className="goto-detail">{wordsLabel(scene.words)}</span>}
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
