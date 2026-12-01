// Rôles dans un projet partagé (#130, docs/plan-collaboration.md, lot B) : l'auteur règle chaque personne sur
// Coauteur (par défaut) ou Relecteur. Un relecteur ne sort pas seul du mode : il demande à écrire (ligne `request`
// de son fichier auteurs/<appareil>.md), l'auteur accepte ou refuse. Bloc `roles` de cosmos.json, clé par appareil.
// Fonctions pures.

import { isDeviceId, readAuthorFile, type AuthorFiles } from "./authors";

export type Role = "reviewer";

export interface RoleEntry {
  role: Role;
  /** Date (ms) de la dernière demande à écrire refusée : une demande plus ancienne n'est plus montrée. */
  declined?: number;
}

export type Roles = Record<string, RoleEntry>;

export const EMPTY_ROLES: Roles = Object.freeze({}) as Roles;

/** Bloc `roles` de cosmos.json : seulement des appareils valides et des rôles connus. */
export function readRoles(raw: unknown): Roles {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return EMPTY_ROLES;
  const out: Roles = {};
  for (const [device, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isDeviceId(device) || !value || typeof value !== "object") continue;
    const v = value as { role?: unknown; declined?: unknown };
    if (v.role !== "reviewer") continue;
    out[device] = { role: "reviewer", ...(typeof v.declined === "number" && v.declined > 0 ? { declined: v.declined } : {}) };
  }
  return Object.keys(out).length > 0 ? out : EMPTY_ROLES;
}

export const rolesToMeta = (roles: Roles): Roles | undefined => (Object.keys(roles).length > 0 ? roles : undefined);

export const isImposedReviewer = (roles: Roles, device: string) => roles[device]?.role === "reviewer";

/** Rôle d'une personne changé (null : coauteur). Même objet si rien ne change. */
export function withRole(roles: Roles, device: string, role: Role | null): Roles {
  if (!isDeviceId(device) || (role === null ? !roles[device] : roles[device]?.role === role)) return roles;
  const next = { ...roles };
  if (role === null) delete next[device];
  else next[device] = { role };
  return Object.keys(next).length > 0 ? next : EMPTY_ROLES;
}

/** Demande à écrire refusée : on ne la montre plus, la suivante oui. */
export function withDeclined(roles: Roles, device: string, at: number): Roles {
  const entry = roles[device];
  return entry ? { ...roles, [device]: { ...entry, declined: at } } : roles;
}

/** Demande à écrire en attente d'un relecteur imposé (date), sinon 0. */
export function pendingRequest(roles: Roles, device: string, request: number): number {
  const entry = roles[device];
  return entry && request > (entry.declined ?? 0) ? request : 0;
}

export interface SharedPerson {
  device: string;
  name: string;
  color: string;
  reviewer: boolean;
  /** Demande à écrire en attente (ms), sinon 0. */
  request: number;
  me: boolean;
}

/** Qui partage le projet : les fichiers auteurs/, plus un relecteur désigné qui n'en aurait pas encore. Moi d'abord. */
export function sharedPeople(authors: AuthorFiles, roles: Roles, me: string): SharedPerson[] {
  const out = new Map<string, SharedPerson>();
  for (const [device, text] of Object.entries(authors)) {
    if (!isDeviceId(device)) continue;
    const entry = readAuthorFile(text);
    out.set(device, { device, name: entry.name, color: entry.color, reviewer: isImposedReviewer(roles, device), request: pendingRequest(roles, device, entry.request ?? 0), me: device === me });
  }
  for (const device of Object.keys(roles)) {
    if (!out.has(device)) out.set(device, { device, name: "", color: "", reviewer: true, request: 0, me: device === me });
  }
  return [...out.values()].sort((a, b) => Number(b.me) - Number(a.me) || a.name.localeCompare(b.name));
}
