// Fils entre deux cartes Scène d'un roman ou d'un scénario : dessinés en flèches, comme les choix du roman interactif
// (orientés de la carte d'où le fil a été tiré vers celle où il arrive). C'est un affichage : rien n'est enregistré,
// le fil reste un fil ordinaire dans cosmos.json.

import { MarkerType, type Edge } from "@xyflow/react";
import type { CardData } from "./types";
import { causeOf, setupOf } from "./setups";

/** Classe des fils dessinés en flèche (canvas.css). */
export const SCENE_ARROW_CLASS = "scene-arrow";

/** Identifiants des cartes Scène, en une chaîne stable : les cartes bougent sans cesse, la liste change rarement. */
export function sceneIdsKey(nodes: readonly { id: string; type?: string; data: unknown }[]): string {
  const ids: string[] = [];
  for (const n of nodes) if (n.type === "card" && (n.data as CardData).type === "scene") ids.push(n.id);
  return ids.sort().join(" ");
}

/** Les fils dont les deux bouts sont des scènes reçoivent une pointe de flèche et le trait des choix. Rend le même
 *  tableau quand aucun fil ne relie deux scènes (pur). */
//  Un fil qui prépare (#119) va toujours de la scène qui prépare vers celle qui paie : la pointe est au départ du fil
//  quand il a été tiré dans l'autre sens, et un fil sans étiquette prend le libellé `prepares`.
//  Un fil qui entraîne (#176) va de la cause vers la scène entraînée, de la couleur des préparations en trait plein,
//  en arc par le bas ; sans étiquette, `leadsTo`.
export function withSceneArrows<E extends Edge>(edges: E[], scenes: ReadonlySet<string>, prepares = "", letters?: ReadonlyMap<string, string>, leadsTo = ""): E[] {
  if (scenes.size < 2) return edges;
  let changed = false;
  const out = edges.map((e) => {
    if (!scenes.has(e.source) || !scenes.has(e.target)) return e;
    changed = true;
    const setup = setupOf(e as { id: string; source: string; target: string; data?: Record<string, unknown> });
    // Une préparation a sa couleur (`--setup`) et passe en arc par le haut des deux cartes (`arc`, lu par
    // FloatingEdge) : elle ne se confond pas avec le fil qui mène d'une scène à la suivante.
    const cause = causeOf(e as { id: string; source: string; target: string; data?: Record<string, unknown> });
    // Une cause a la même couleur, en trait plein, et passe en arc par le bas des deux cartes (`arc: "below"`).
    const color = setup || cause ? "var(--setup)" : "var(--accent)";
    const marker = { type: MarkerType.ArrowClosed, width: 18, height: 18, color };
    const backward = (setup !== null && setup === e.target) || (cause !== null && cause === e.target);
    return {
      ...e,
      className: [e.className, SCENE_ARROW_CLASS, setup ? "is-setup" : "", cause ? "is-cause" : ""].filter(Boolean).join(" "),
      ...(backward ? { markerStart: { ...marker, orient: "auto-start-reverse" }, markerEnd: undefined } : { markerEnd: marker }),
      // Étiquette de l'auteur précédée de la lettre de la paire (« A · le fusil ») ; sans étiquette, « prépare A ».
      ...(setup ? setupLabel(String(e.label ?? "").trim(), prepares, letters?.get(e.id)) : {}),
      ...(cause && !String(e.label ?? "").trim() && leadsTo ? { label: leadsTo } : {}),
      ...(setup ? { data: { ...e.data, arc: true } } : cause ? { data: { ...e.data, arc: "below" } } : {}),
      style: { ...e.style, stroke: color, strokeWidth: cause ? 2.2 : 1.8, ...(setup ? { strokeDasharray: "6 4" } : {}) },
    };
  });
  return changed ? out : edges;
}

/** Étiquette affichée d'une préparation : lettre de la paire (la même que sur les pastilles des deux scènes). */
function setupLabel(label: string, prepares: string, letter: string | undefined): { label?: string } {
  if (label) return letter ? { label: `${letter} · ${label}` } : {};
  const text = [prepares, letter].filter(Boolean).join(" ");
  return text ? { label: text } : {};
}
