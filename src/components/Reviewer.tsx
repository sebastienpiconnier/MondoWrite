// Mode Relecteur (#130, reviewer.ts, roles.ts) : réglage du projet ouvert sur cet appareil (Réglages › Ce projet),
// bandeau tant qu'il est allumé, « Demander à écrire » quand l'auteur l'impose, « Reprendre les commentaires d'un
// .zip » pour l'auteur, et « Partagé avec » (rôle de chaque personne, demandes à écrire).
import { PersonChip } from "./PersonChip";
import { deviceColor } from "../authors";
import { useId, useMemo, useState } from "react";
import { useCosmos } from "../store";
import { fmt, useT } from "../i18n";
import { storage } from "../storage";
import { deviceId } from "../projectLock";
import { isImposedReviewer, sharedPeople } from "../roles";
import { readAuthorFile } from "../authors";

/** Mode imposé par l'auteur (rôle de cet appareil) ou copie envoyée pour relecture. */
function useImposed(): "role" | "copy" | null {
  return useCosmos((s) => (s.reviewCopy ? "copy" : isImposedReviewer(s.roles, deviceId()) ? "role" : null));
}

/** Demande à écrire déjà envoyée et pas encore refusée. */
function useAsked(): boolean {
  return useCosmos((s) => {
    const raw = s.authors[deviceId()];
    const request = raw ? (readAuthorFile(raw).request ?? 0) : 0;
    return request > (s.roles[deviceId()]?.declined ?? 0);
  });
}

export function ReviewerSettings() {
  const t = useT().reviewer;
  const reviewer = useCosmos((s) => s.reviewer);
  const imposed = useImposed();
  const [said, setSaid] = useState("");
  const ids = { box: useId(), hint: useId(), importHint: useId() };
  const bring = async () => {
    const file = await storage.pickFile(t.importLabel, ["zip"]);
    if (!file) return;
    const out = await useCosmos.getState().importComments(file.data);
    if (!out) setSaid(t.importFailed);
    else if (out.added === 0) setSaid(t.importNone);
    else setSaid(out.detached > 0 ? fmt(t.importedDetached, { n: out.added, d: out.detached }) : fmt(t.imported, { n: out.added }));
  };
  return (
    <>
      <label className="settings-check" htmlFor={ids.box}>
        <input id={ids.box} type="checkbox" checked={reviewer} disabled={!!imposed} aria-describedby={ids.hint} onChange={(e) => useCosmos.getState().setReviewer(e.target.checked)} />
        {t.label}
      </label>
      <p className="settings-hint" id={ids.hint}>
        {imposed === "copy" ? t.copyImposed : imposed === "role" ? t.imposed : t.hint}
      </p>
      {!reviewer && (
        <>
          <button type="button" className="ghost-button" aria-describedby={ids.importHint} onClick={() => void bring()}>
            {t.importTitle}
          </button>
          <p className="settings-hint" id={ids.importHint}>
            {t.importHint}
          </p>
          {said && (
            <p className="settings-hint" role="status">
              {said}
            </p>
          )}
        </>
      )}
    </>
  );
}

export function ReviewerNotice() {
  const t = useT().reviewer;
  const on = useCosmos((s) => s.reviewer && s.screen === "project");
  const imposed = useImposed();
  const asked = useAsked();
  if (!on) return null;
  return (
    <div className="app-alert is-info" role="status">
      <span>{imposed === "copy" ? t.copyImposed : imposed === "role" ? t.imposed : t.banner}</span>
      {imposed === "role" &&
        (asked ? (
          <span className="settings-hint" title={t.askedHint}>
            {t.asked}
          </span>
        ) : (
          <button type="button" className="ghost-button" onClick={() => useCosmos.getState().requestWrite()}>
            {t.askWrite}
          </button>
        ))}
      {!imposed && (
        <button type="button" className="ghost-button" onClick={() => useCosmos.getState().setReviewer(false)}>
          {t.stop}
        </button>
      )}
    </div>
  );
}

/** Personnes du projet partagé, avec leur rôle ; l'auteur (pas un relecteur) le change et répond aux demandes. */
export function SharingList() {
  const t = useT().sharing;
  const authors = useCosmos((s) => s.authors);
  const roles = useCosmos((s) => s.roles);
  const reviewer = useCosmos((s) => s.reviewer);
  const people = useMemo(() => sharedPeople(authors, roles, deviceId()), [authors, roles]);
  const others = people.filter((p) => !p.me);
  const { setRole, declineRequest } = useCosmos.getState();
  return (
    <div className="sharing-list">
      <p className="settings-label">{t.title}</p>
      <ul>
        {people.map((p) => {
          const name = p.me ? `${p.name || t.someone} (${t.me})` : p.name || t.someone;
          return (
            <li key={p.device} className="sharing-person">
              <PersonChip name={p.name || t.someone} color={p.color || deviceColor(p.device)} label={name} />
              <span className="sharing-name" aria-hidden="true">{name}</span>
              {p.me || reviewer ? (
                <span className="sharing-role">{p.reviewer ? t.reviewer : t.coauthor}</span>
              ) : (
                <select className="sharing-role-select" aria-label={fmt(t.roleOf, { name })} value={p.reviewer ? "reviewer" : "coauthor"} onChange={(e) => setRole(p.device, e.target.value === "reviewer")}>
                  <option value="coauthor">{t.coauthor}</option>
                  <option value="reviewer">{t.reviewer}</option>
                </select>
              )}
              {!reviewer && p.request > 0 && (
                <span className="sharing-request" role="status">
                  {fmt(t.requests, { name: p.name || t.someone })}
                  <button type="button" className="ghost-button" onClick={() => setRole(p.device, false)}>
                    {t.grant}
                  </button>
                  <button type="button" className="ghost-button" onClick={() => declineRequest(p.device)}>
                    {t.decline}
                  </button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {others.length === 0 && <p className="settings-hint">{t.alone}</p>}
      <p className="settings-hint">{t.hint}</p>
    </div>
  );
}
