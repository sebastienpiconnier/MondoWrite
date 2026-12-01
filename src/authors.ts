// Qui a écrit quoi dans un projet partagé (#128, lot A de docs/plan-collaboration.md), sans compte.
//
// Un fichier par appareil, `auteurs/<appareil>.md` : le nom de la personne, sa couleur et les commentaires écrits sur
// cet appareil. Un appareil n'écrit que le sien (comme les verrous) : deux ordinateurs sur un même dossier Dropbox ne
// font jamais de copie en conflit. Le fichier d'un autre appareil est gardé tel quel, jamais réécrit.
//
// Le titre des commentaires (« ## <id> · <date> ») ne change pas : la 1.52.0 et avant sautent un commentaire dont le
// titre a un champ de plus, puis l'effacent en réenregistrant. L'auteur se lit donc ici, jamais dans commentaires/.
// Une version d'avant ignore auteurs/ et n'y touche pas.
//
// Rien ne s'affiche tant que le projet n'a pas au moins deux auteurs (`showsAuthors`) : qui écrit seul, même sur
// plusieurs appareils, ne voit aucun nom.

import type { AuthorProfile } from "./profile";

export const AUTHORS_DIR = "auteurs";
export const authorPath = (device: string) => `${AUTHORS_DIR}/${device}.md`;

/** Identifiant d'appareil sûr pour un nom de fichier (celui de projectLock.ts : base 36). */
export const isDeviceId = (id: string) => /^[a-z0-9]{4,24}$/.test(id);

/** Couleurs d'un auteur : les huit de la palette des points de vue (`--pov-1` à `--pov-8`). */
export const AUTHOR_COLORS = ["1", "2", "3", "4", "5", "6", "7", "8"] as const;
export const isAuthorColor = (c: unknown): c is string => typeof c === "string" && (AUTHOR_COLORS as readonly string[]).includes(c);

/** Fichiers d'auteurs du projet, texte tel quel, par identifiant d'appareil. */
export type AuthorFiles = Record<string, string>;

export interface AuthorEntry {
  name: string;
  /** « 1 » à « 8 », ou vide : couleur tirée de l'appareil. */
  color: string;
  /** Commentaires écrits sur cet appareil, dans l'ordre. */
  comments: string[];
  /** Demande à écrire d'un relecteur (#130, ms), sinon absent. */
  request?: number;
  /** Lignes inconnues (version future), réécrites telles quelles. */
  extra: string[];
}

export interface Author {
  device: string;
  name: string;
  /** « 1 » à « 8 », toujours rempli. */
  color: string;
}

const HEAD = "<!-- MondoWrite : qui écrit dans ce projet. Un fichier par appareil, écrit seulement par lui. -->";
const NAME_MAX = 80;
const COMMENT_ID = /^[A-Za-z0-9_-]{6,24}$/;

/** Nom montré aux coauteurs : le nom de plume, sinon le prénom, sinon le nom. */
export const collabName = (p: AuthorProfile) => p.penName || p.firstName || p.lastName;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);

export function readAuthorFile(text: string): AuthorEntry {
  const entry: AuthorEntry = { name: "", color: "", comments: [], extra: [] };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim() || line.trim() === HEAD) continue;
    const r = /^request:\s?(\d{10,16})$/.exec(line.trim());
    if (r) {
      entry.request = Number(r[1]);
      continue;
    }
    const m = /^(name|color|comments):\s?(.*)$/.exec(line);
    if (!m) {
      entry.extra.push(line);
      continue;
    }
    const value = m[2].trim();
    if (m[1] === "name") entry.name = oneLine(value);
    else if (m[1] === "color") entry.color = isAuthorColor(value) ? value : "";
    else entry.comments = [...new Set(value.split(/\s+/).filter((id) => COMMENT_ID.test(id)))];
  }
  return entry;
}

export function authorFile(entry: AuthorEntry): string {
  const lines = [HEAD, `name: ${oneLine(entry.name)}`.trimEnd()];
  if (isAuthorColor(entry.color)) lines.push(`color: ${entry.color}`);
  if (entry.comments.length > 0) lines.push(`comments: ${entry.comments.join(" ")}`);
  if (entry.request) lines.push(`request: ${Math.round(entry.request)}`);
  return `${[...lines, ...entry.extra].join("\n")}\n`;
}

/** Ce qu'on sait de soi : nom et couleur du profil de l'appareil. */
export interface Me {
  device: string;
  name: string;
  color: string;
}

/**
 * Le commentaire `id` vient d'être écrit sur cet appareil : il entre dans son fichier, avec le nom et la couleur du
 * moment. Rend le même objet si rien ne change.
 */
export function withAuthorComment(files: AuthorFiles, me: Me, id: string): AuthorFiles {
  if (!isDeviceId(me.device) || !COMMENT_ID.test(id)) return files;
  const raw = files[me.device];
  const entry = raw ? readAuthorFile(raw) : { name: "", color: "", comments: [], extra: [] };
  const next = authorFile({ ...entry, name: me.name, color: isAuthorColor(me.color) ? me.color : "", comments: entry.comments.includes(id) ? entry.comments : [...entry.comments, id] });
  return next === raw ? files : { ...files, [me.device]: next };
}

/** Nom ou couleur changés dans le profil : le fichier de cet appareil suit, s'il existe. Jamais créé ici. */
export function withAuthorName(files: AuthorFiles, me: Me): AuthorFiles {
  const raw = files[me.device];
  if (!raw) return files;
  const next = authorFile({ ...readAuthorFile(raw), name: me.name, color: isAuthorColor(me.color) ? me.color : "" });
  return next === raw ? files : { ...files, [me.device]: next };
}

/** Couleur stable d'un appareil sans couleur choisie (FNV-1a de son identifiant). */
export function deviceColor(device: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < device.length; i++) {
    h ^= device.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return AUTHOR_COLORS[h % AUTHOR_COLORS.length];
}

const fold = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

interface Read {
  authors: Author[];
  byComment: Map<string, Author>;
  shown: boolean;
}

const cache = new WeakMap<AuthorFiles, Read>();

function read(files: AuthorFiles): Read {
  const kept = cache.get(files);
  if (kept) return kept;
  const authors: Author[] = [];
  const byComment = new Map<string, Author>();
  for (const device of Object.keys(files).sort()) {
    if (!isDeviceId(device)) continue;
    const entry = readAuthorFile(files[device]);
    const author: Author = { device, name: entry.name, color: entry.color || deviceColor(device) };
    authors.push(author);
    for (const id of entry.comments) if (!byComment.has(id)) byComment.set(id, author);
  }
  const names = new Set(authors.map((a) => fold(a.name)).filter(Boolean));
  const result = { authors, byComment, shown: names.size >= 2 };
  cache.set(files, result);
  return result;
}

/** Le projet a au moins deux auteurs (deux noms différents) : les noms s'affichent. */
export const showsAuthors = (files: AuthorFiles) => read(files).shown;

/** Auteur d'un commentaire, s'il est connu. */
export const commentAuthor = (files: AuthorFiles, id: string): Author | undefined => read(files).byComment.get(id);

/** Auteurs du projet, un par appareil, dans un ordre stable. */
export const projectAuthors = (files: AuthorFiles): Author[] => read(files).authors;

/** Le fichier de cet appareil, créé s'il manque (projet partagé : on voit avec qui), nom et couleur à jour. */
export function withAuthorPresent(files: AuthorFiles, me: Me): AuthorFiles {
  if (files[me.device]) return withAuthorName(files, me);
  return { ...files, [me.device]: authorFile({ name: me.name, color: isAuthorColor(me.color) ? me.color : "", comments: [], extra: [] }) };
}

/**
 * Initiale montrée dans la pastille d'une personne (décembre 2026) : la première lettre de son nom, en capitale ;
 * « ? » sans nom. Une lettre accentuée ou d'un autre alphabet reste telle quelle (Élodie : « É »).
 */
export function initialOf(name: string): string {
  const letter = /\p{L}|\p{N}/u.exec(name.normalize("NFC"));
  return letter ? letter[0].toLocaleUpperCase() : "?";
}

/** Couleur d'un appareil : celle de son fichier d'auteur, sinon celle tirée de son identifiant. */
export function colorOf(files: AuthorFiles, device: string): string {
  const raw = files[device];
  const chosen = raw ? readAuthorFile(raw).color : "";
  return chosen || deviceColor(device);
}
