// Pastille « Partagé · N » de la barre du haut (#130, #131) : le projet ouvert est partagé, et avec qui. Son menu
// nomme chaque personne et son rôle, montre les demandes à écrire et mène au réglage du partage.
import { useMemo } from "react";
import { fmt, useT } from "../i18n";
import { useCosmos } from "../store";
import { deviceId } from "../projectLock";
import { sharedPeople } from "../roles";
import { sceneAsks, sceneHolders } from "../reservations";
import { openSettingsAt } from "../settingsSpot";
import { MoreMenu } from "./MoreMenu";

export function SharingBadge() {
  const t = useT();
  const s = t.sharing;
  const shared = useCosmos((st) => st.shared && st.screen === "project");
  const authors = useCosmos((st) => st.authors);
  const roles = useCosmos((st) => st.roles);
  const reviewer = useCosmos((st) => st.reviewer);
  const reservations = useCosmos((st) => st.reservations);
  const nodes = useCosmos((st) => st.nodes);
  const people = useMemo(() => sharedPeople(authors, roles, deviceId()), [authors, roles]);
  // Qui tient combien de scènes, et les demandes de rendre une scène que je tiens (décembre 2026).
  const holdings = useMemo(() => {
    const me = deviceId();
    const counts = new Map<string, number>();
    for (const h of sceneHolders(reservations).values()) counts.set(h.device, (counts.get(h.device) ?? 0) + 1);
    const asks = [...sceneAsks(reservations)].filter(([id]) => sceneHolders(reservations).get(id)?.device === me);
    return { counts, asks };
  }, [reservations]);
  if (!shared) return null;
  const others = people.filter((p) => !p.me);
  const requests = reviewer ? [] : others.filter((p) => p.request > 0);
  const r = t.reservations;
  const sceneTitle = (id: string) => nodes.find((n) => n.id === id)?.data.title.trim() || t.manuscript.untitled;
  const held = (device: string) => {
    const n = holdings.counts.get(device) ?? 0;
    return n > 0 ? ` · ${fmt(n === 1 ? r.countOne : r.countMany, { n })}` : "";
  };
  const label = others.length > 0 ? fmt(s.badgeCount, { n: others.length + 1 }) : s.badge;
  const { setRole, declineRequest } = useCosmos.getState();
  return (
    <MoreMenu
      className={`sharing-badge${requests.length > 0 || holdings.asks.length > 0 ? " has-request" : ""}`}
      label={fmt(s.badgeAria, { label })}
      icon={
        <>
          <span className="sharing-badge-dot" aria-hidden="true" />
          <span aria-hidden="true">{label}</span>
        </>
      }
      items={[
        ...(others.length === 0 ? [{ label: s.alone, disabled: true, onSelect: () => {} }] : []),
        ...people.map((p) => ({
          label: `${p.me ? `${p.name || s.someone} (${s.me})` : p.name || s.someone} · ${p.reviewer ? s.reviewer : s.coauthor}${held(p.device)}`,
          disabled: true,
          onSelect: () => {},
        })),
        ...requests.flatMap((p, i) => [
          { label: fmt(s.grantOf, { name: p.name || s.someone }), rule: i === 0, onSelect: () => setRole(p.device, false) },
          { label: fmt(s.declineOf, { name: p.name || s.someone }), onSelect: () => declineRequest(p.device) },
        ]),
        // Un coauteur demande une scène que je tiens : y aller (l'onglet Scène a « Je la rends »).
        ...holdings.asks.flatMap(([id, asks], i) =>
          asks.map((a, k) => ({ label: fmt(r.askNotice, { name: a.name || s.someone, title: sceneTitle(id) }), rule: i === 0 && k === 0, onSelect: () => useCosmos.getState().openInManuscript(id) })),
        ),
        { label: `${s.open}…`, rule: true, onSelect: () => openSettingsAt({ tab: "project", section: "together" }) },
      ]}
    />
  );
}
