// Pastille « Partagé · N » de la barre du haut (#130, #131) : le projet ouvert est partagé, et avec qui. Son menu
// nomme chaque personne et son rôle, montre les demandes à écrire et mène au réglage du partage.
import { useMemo } from "react";
import { fmt, useT } from "../i18n";
import { useCosmos } from "../store";
import { deviceId } from "../projectLock";
import { sharedPeople } from "../roles";
import { sendCommand } from "../commands";
import { MoreMenu } from "./MoreMenu";

export function SharingBadge() {
  const t = useT();
  const s = t.sharing;
  const shared = useCosmos((st) => st.shared && st.screen === "project");
  const authors = useCosmos((st) => st.authors);
  const roles = useCosmos((st) => st.roles);
  const reviewer = useCosmos((st) => st.reviewer);
  const people = useMemo(() => sharedPeople(authors, roles, deviceId()), [authors, roles]);
  if (!shared) return null;
  const others = people.filter((p) => !p.me);
  const requests = reviewer ? [] : others.filter((p) => p.request > 0);
  const label = others.length > 0 ? fmt(s.badgeCount, { n: others.length + 1 }) : s.badge;
  const { setRole, declineRequest } = useCosmos.getState();
  return (
    <MoreMenu
      className={`sharing-badge${requests.length > 0 ? " has-request" : ""}`}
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
          label: `${p.me ? `${p.name || s.someone} (${s.me})` : p.name || s.someone} · ${p.reviewer ? s.reviewer : s.coauthor}`,
          disabled: true,
          onSelect: () => {},
        })),
        ...requests.flatMap((p, i) => [
          { label: fmt(s.grantOf, { name: p.name || s.someone }), rule: i === 0, onSelect: () => setRole(p.device, false) },
          { label: fmt(s.declineOf, { name: p.name || s.someone }), onSelect: () => declineRequest(p.device) },
        ]),
        { label: `${s.open}…`, rule: true, onSelect: () => sendCommand("settings") },
      ]}
    />
  );
}
