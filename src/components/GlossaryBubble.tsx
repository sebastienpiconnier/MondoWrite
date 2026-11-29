// Glossaire dans le texte (#175) : les termes de la Bible soulignés en pointillé dans le Manuscrit et le Scénario,
// et leur définition dans une bulle. Trois chemins : la souris (survol), le doigt et le clavier (le curseur posé
// dans le terme, par un toucher, un clic ou les flèches). Échap ferme la bulle. Réglage de l'appareil
// `writing.glossary` (oui par défaut) ; jamais en mode focus.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorState, type Editor } from "@tiptap/react";
import { useT } from "../i18n";
import { useCosmos } from "../store";
import { useSettings } from "../settings";
import { glossaryKey as termsKey, glossaryTerms, type GlossaryTerm } from "../glossary";
import { glossaryMeta, glossaryState, termAt } from "./glossaryMarks";

const NO_TERMS: GlossaryTerm[] = [];
/** Délais du survol : ouvrir sans clignoter quand la souris ne fait que passer, fermer en laissant le temps d'entrer dans la bulle. */
const OPEN_DELAY_MS = 350;
const CLOSE_DELAY_MS = 250;

/** Les termes du projet, recalculés seulement quand une carte Terme change (empreinte stable). */
function useTerms(): GlossaryTerm[] {
  const nodes = useCosmos((s) => s.nodes);
  const all = useMemo(() => glossaryTerms(nodes.map((n) => n.data)), [nodes]);
  const key = termsKey(all);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (all.length === 0 ? NO_TERMS : all), [key]);
}

export function GlossaryBubble({ editor }: { editor: Editor }) {
  const t = useT();
  const on = useSettings((s) => s.writing.glossary);
  const focusMode = useCosmos((s) => s.focusMode);
  const terms = useTerms();
  const shown = on && !focusMode ? terms : NO_TERMS;

  // Les termes passent à l'extension quand ils changent (ou quand le réglage les coupe).
  useEffect(() => {
    if (editor.isDestroyed) return;
    if (glossaryState(editor.state).terms === shown) return;
    editor.view.dispatch(glossaryMeta(editor.state.tr, { terms: shown }));
  }, [editor, shown]);

  const active = useEditorState({ editor, selector: ({ editor: e }) => glossaryState(e.state).active, equalityFn: (a, b) => a === b });
  const term = active ? terms.find((x) => x.id === active.id) ?? null : null;

  // Survol à la souris : un terme sous le pointeur ouvre sa bulle après un instant.
  const box = useRef<HTMLDivElement>(null);
  const timers = useRef<{ open?: number; close?: number }>({});
  const closeLater = useRef<() => void>(() => {});
  useEffect(() => {
    const dom = editor.view.dom;
    const clear = (k: "open" | "close") => {
      window.clearTimeout(timers.current[k]);
      timers.current[k] = undefined;
    };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const el = (e.target as Element | null)?.closest?.(".glossary-term");
      if (!el) return;
      clear("close");
      clear("open");
      timers.current.open = window.setTimeout(() => {
        if (editor.isDestroyed || !el.isConnected) return;
        let pos: number;
        try {
          pos = editor.view.posAtDOM(el, 0);
        } catch {
          return;
        }
        const hit = termAt(editor.state, pos);
        if (hit) editor.view.dispatch(glossaryMeta(editor.state.tr, { active: { ...hit, hover: true } }));
      }, OPEN_DELAY_MS);
    };
    const out = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (!(e.target as Element | null)?.closest?.(".glossary-term")) return;
      clear("open");
      scheduleClose();
    };
    const scheduleClose = () => {
      clear("close");
      timers.current.close = window.setTimeout(() => {
        if (editor.isDestroyed) return;
        const a = glossaryState(editor.state).active;
        if (a?.hover) editor.view.dispatch(glossaryMeta(editor.state.tr, { active: null }));
      }, CLOSE_DELAY_MS);
    };
    closeLater.current = scheduleClose;
    dom.addEventListener("pointerover", over);
    dom.addEventListener("pointerout", out);
    return () => {
      dom.removeEventListener("pointerover", over);
      dom.removeEventListener("pointerout", out);
      clear("open");
      clear("close");
    };
  }, [editor]);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!active || !term) {
      setPlace(null);
      return;
    }
    const measure = () => {
      if (editor.isDestroyed) return;
      try {
        const a = editor.view.coordsAtPos(active.from);
        const width = Math.min(340, window.innerWidth - 16);
        const height = box.current?.offsetHeight ?? 120;
        const below = a.bottom + 6;
        const top = below + height > window.innerHeight - 8 ? Math.max(8, a.top - height - 6) : below;
        setPlace({ left: Math.max(8, Math.min(a.left - 12, window.innerWidth - width - 8)), top });
      } catch {
        setPlace(null);
      }
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [active?.id, active?.from, !!term, editor]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!active || !term || !place) return null;

  const close = () => {
    editor.view.dispatch(glossaryMeta(editor.state.tr, { active: null }));
    editor.view.focus();
  };
  const titleId = `glossary-${term.id}`;
  return createPortal(
    <div
      ref={box}
      className="glossary-bubble nodrag nopan"
      role="dialog"
      aria-labelledby={titleId}
      style={{ left: place.left, top: place.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerEnter={() => window.clearTimeout(timers.current.close)}
      onPointerLeave={(e) => e.pointerType === "mouse" && closeLater.current()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
    >
      <div className="glossary-bubble-head">
        <span className="glossary-bubble-kind">{t.types.terme.label}</span>
        <button type="button" className="icon-button" aria-label={t.glossary.close} title={t.glossary.close} onClick={close}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <p className="glossary-bubble-title" id={titleId}>
        {term.title}
      </p>
      <p className={`glossary-bubble-definition${term.definition ? "" : " is-empty"}`}>{term.definition || t.glossary.noDefinition}</p>
      <button
        type="button"
        className="ghost-button"
        onClick={() => {
          editor.view.dispatch(glossaryMeta(editor.state.tr, { active: null }));
          useCosmos.getState().openInBible(term.id);
        }}
      >
        {t.glossary.openSheet}
      </button>
    </div>,
    document.body,
  );
}
