// Pastille d'une personne d'un projet partagé (décembre 2026) : son initiale sur sa couleur (Réglages › Toi,
// l'auteur › Écrire à plusieurs, sinon tirée de l'appareil). Partout où l'on montre qui tient une scène ou qui a
// écrit un commentaire. Jamais la couleur seule : l'initiale est écrite, le nom entier est dans l'infobulle et pour
// un lecteur d'écran. Couleurs `--pov-*` (alias des couleurs de type, 4,5:1 avec la surface, testé).

import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { deviceId } from "../projectLock";
import { colorOf, initialOf } from "../authors";
import { sceneHolders, type Holder } from "../reservations";
import { sinceLabel } from "./heldScenes";

export function PersonChip({ name, color, label, className = "" }: { name: string; color: string; label?: string; className?: string }) {
  const text = label ?? name;
  return (
    <span className={`person-chip ${className}`} style={{ ["--author" as string]: `var(--pov-${color})` }} title={text}>
      <span aria-hidden="true">{initialOf(name)}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}

export interface HolderLook {
  device: string;
  name: string;
  color: string;
  since: number;
  mine: boolean;
}

/** Qui tient la scène `id` (moi compris), avec sa couleur ; null : personne, ou projet non partagé. */
export function useSceneHolder(id: string): HolderLook | null {
  // Une chaîne (sélecteur stable).
  const key = useCosmos((s) => {
    if (!s.shared) return "";
    const h = sceneHolders(s.reservations).get(id);
    return h ? JSON.stringify({ device: h.device, name: h.name, color: colorOf(s.authors, h.device), since: h.since, mine: h.device === deviceId() }) : "";
  });
  return key ? (JSON.parse(key) as HolderLook) : null;
}

/** « Réservée par Eddy depuis lundi », ou « par toi ». */
export function useHolderText(): (h: HolderLook) => string {
  const t = useT().reservations;
  return (h) => (h.mine ? fmt(t.heldByMe, { since: sinceLabel(h.since) }) : fmt(t.heldBy, { name: h.name || t.someone, since: sinceLabel(h.since) }));
}

/** Pastille de la personne qui tient une scène (listes, canevas). Rien si personne. */
export function SceneHolderChip({ id, className }: { id: string; className?: string }) {
  const holder = useSceneHolder(id);
  const text = useHolderText();
  const t = useT().reservations;
  if (!holder) return null;
  return <PersonChip name={holder.name || t.someone} color={holder.color} label={text(holder)} className={`${holder.mine ? "is-mine " : ""}${className ?? ""}`} />;
}

/** Mention de la carte agrandie d'une scène tenue : la couleur et l'initiale du coauteur, puis la phrase. */
export function HeldNote({ holder }: { holder: Holder }) {
  const t = useT().reservations;
  const authors = useCosmos((s) => s.authors);
  const name = holder.name || t.someone;
  const color = colorOf(authors, holder.device);
  return (
    <p className="held-scene-note" style={{ ["--author" as string]: `var(--pov-${color})` }}>
      <span className="person-chip" aria-hidden="true">
        {initialOf(name)}
      </span>
      <span>
        {fmt(t.writing, { name, since: sinceLabel(holder.since) })} {t.readOnly}
      </span>
    </p>
  );
}
