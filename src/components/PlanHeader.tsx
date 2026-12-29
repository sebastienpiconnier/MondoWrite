// En-tête commun du Plan (roman) et du séquencier (scénario), #55 : une seule mise en page, lue avec le vocabulaire
// du projet. Première ligne : titre de la vue, présentation (Liste, Fiches, Frise : #173), actions, total à droite ;
// seconde ligne : le gabarit et ce qu'il raconte. Les deux vues ne diffèrent que par ce qu'elles y mettent.

import { useRef, type ReactNode } from "react";
import { useT } from "../i18n";
import { useRail } from "../safeArea";
import { InRail, RailAdd } from "./railSlots";
import { useSettings, type SequencerMode } from "../settings";

const MODES: SequencerMode[] = ["outline", "cards", "timeline"];

interface Props {
  title: string;
  /** Libellé du groupe des présentations. */
  modeAria: string;
  /** Boutons d'action après les présentations (Organiser le canevas, Nouvel épisode…). */
  actions?: ReactNode;
  /** Total, aligné à droite (scènes, ou durée et pages). */
  total?: ReactNode;
  /** Choix du gabarit (absent dans une série : chaque épisode a le sien). */
  template?: ReactNode;
  /** Ce que raconte le gabarit choisi. */
  about?: string;
  /** La frise est proposée (pas dans un roman interactif, #173). */
  timeline?: boolean;
}

/** Bouton « Ranger » d'une scène (#55) : chapitre et case s'ouvrent sous la scène, le reste du temps ils attendent. */
export function ArrangeToggle({ open, title, onToggle }: { open: boolean; title: string; onToggle: () => void }) {
  const p = useT().plan;
  return (
    <button type="button" className="ghost-button plan-arrange" aria-expanded={open} title={p.arrangeHint} aria-label={`${p.arrange} : ${title}`} onClick={onToggle}>
      <span>{p.arrange}</span>
      <span className={`disclosure${open ? " is-open" : ""}`} aria-hidden="true" />
    </button>
  );
}

export function PlanHeader({ title, modeAria, actions, total, template, about, timeline = true }: Props) {
  const t = useT();
  const sq = t.screenplay.sequencer;
  const mode = useSettings((s) => s.sequencerMode);
  const setMode = useSettings((s) => s.setSequencerMode);
  const plotColors = useSettings((s) => s.plotColors);
  const setPlotColors = useSettings((s) => s.setPlotColors);
  const rail = useRail();
  const headRef = useRef<HTMLElement>(null);
  // iPhone pliant : « + » mène au premier champ « Nouvelle scène… » visible (chaque case a le sien).
  const newScene = () => {
    const fields = [...(headRef.current?.closest(".sequencer")?.querySelectorAll<HTMLInputElement>("input") ?? [])].filter((i) => i.placeholder === t.plan.newScene);
    const field = fields.find((i) => i.getBoundingClientRect().top > 60) ?? fields[0];
    field?.scrollIntoView({ block: "center" });
    field?.focus();
  };
  // Couleur des scènes par leur intrigue principale (#143), réglage de l'appareil, coupé par défaut.
  const tools = (
    <>
      {actions}
      <button type="button" className="ghost-button plan-plot-colors" aria-pressed={plotColors} onClick={() => setPlotColors(!plotColors)}>
        {t.plan.plotColors}
      </button>
    </>
  );
  return (
    <header className="sq-head" ref={headRef}>
      <InRail slot="actions">
        <RailAdd label={t.plan.newScene.replace(/[.…]+$/, "")} onClick={newScene} />
      </InRail>
      <h1>{title}</h1>
      <div className="sq-modes" role="group" aria-label={modeAria}>
        {MODES.filter((m) => timeline || m !== "timeline").map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
          >
            {sq[m]}
          </button>
        ))}
      </div>
      {rail ? <InRail slot="more">{tools}</InRail> : tools}
      {total}
      {(template || about) && (
        <div className="sq-template-row">
          {template}
          {about && <p className="plan-about">{about}</p>}
        </div>
      )}
    </header>
  );
}
