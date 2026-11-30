// « Modifiée par Eddy, mardi » d'un projet partagé (#131, docs/plan-collaboration.md) : qui a touché le texte de
// chaque scène en dernier. Un fichier par appareil, `journal/<appareil>.md` (un appareil n'écrit que le sien : jamais
// de copie en conflit) : le nom de la personne, puis `scene: <id> <ms>`, la dernière fois que cet appareil a changé le
// texte de la scène. Tenu à jour à l'enregistrement, au plus tous les `JOURNAL_EVERY_MS` par scène, pour que le
// fichier ne change pas à chaque frappe. Ne pas confondre avec `ia-journal.md` (mode Atelier). Fonctions pures.

import { isDeviceId } from "./authors";
import { isCardId } from "./mentions";
import { fountainBlocks } from "./merge3";
import { MANUSCRIPT_DIR, SCREENPLAY_FILE } from "./storage/paths";

export const JOURNAL_EVERY_MS = 5 * 60_000;

export interface SceneJournal {
  name: string;
  scenes: Map<string, number>;
  extra: string[];
}

const HEAD = "<!-- MondoWrite : scènes modifiées sur cet appareil. Un fichier par appareil, écrit seulement par lui. -->";

export function readJournal(text: string): SceneJournal {
  const out: SceneJournal = { name: "", scenes: new Map(), extra: [] };
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim() || line.trim() === HEAD) continue;
    const name = /^name:\s?(.*)$/.exec(line);
    if (name) {
      out.name = name[1].replace(/\s+/g, " ").trim().slice(0, 80);
      continue;
    }
    const scene = /^scene:\s*(\S+)\s+(\d+)\s*$/.exec(line);
    if (scene) {
      if (isCardId(scene[1])) out.scenes.set(scene[1], Math.max(Number(scene[2]), out.scenes.get(scene[1]) ?? 0));
    } else out.extra.push(line);
  }
  return out;
}

export const journalFile = (j: SceneJournal) =>
  [HEAD, `name: ${j.name}`.trimEnd(), ...[...j.scenes].map(([id, at]) => `scene: ${id} ${at}`), ...j.extra].join("\n") + "\n";

/** Scènes dont le texte change entre deux états du dossier : `manuscrit/<id>.md`, ou la scène de scenario.fountain. */
export function editedScenes(before: Record<string, string>, after: Record<string, string>): string[] {
  const out = new Set<string>();
  const prefix = `${MANUSCRIPT_DIR}/`;
  for (const path of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!path.startsWith(prefix) || before[path] === after[path]) continue;
    const id = path.slice(prefix.length).replace(/\.md$/, "");
    if (isCardId(id)) out.add(id);
  }
  const a = before[SCREENPLAY_FILE] ?? "", b = after[SCREENPLAY_FILE] ?? "";
  if (a !== b) {
    const bodies = (text: string) => {
      const map = new Map<string, string>();
      for (const block of fountainBlocks(text)) {
        const id = /^n:([A-Za-z0-9_-]+)(?:,|#|$)/.exec(block.id)?.[1];
        if (id && isCardId(id)) map.set(id, block.text);
      }
      return map;
    };
    const old = bodies(a);
    for (const [id, text] of bodies(b)) if (old.has(id) && old.get(id) !== text) out.add(id);
  }
  return [...out];
}

/** Cet appareil vient de changer `ids`. Même objet si rien n'est à écrire (moins de JOURNAL_EVERY_MS). */
export function withEdited(files: Record<string, string>, me: { device: string; name: string }, ids: string[], now: number): Record<string, string> {
  if (!isDeviceId(me.device) || ids.length === 0) return files;
  const j = files[me.device] ? readJournal(files[me.device]) : { name: "", scenes: new Map<string, number>(), extra: [] };
  const stale = ids.filter((id) => now - (j.scenes.get(id) ?? 0) >= JOURNAL_EVERY_MS);
  if (stale.length === 0 && j.name === me.name) return files;
  const scenes = new Map(j.scenes);
  for (const id of stale) scenes.set(id, now);
  return { ...files, [me.device]: journalFile({ ...j, name: me.name, scenes }) };
}

export interface LastEdit {
  device: string;
  name: string;
  at: number;
}

/** Dernière modification de chaque scène, tous appareils confondus. */
export function lastEdits(files: Record<string, string>): Map<string, LastEdit> {
  const out = new Map<string, LastEdit>();
  for (const [device, text] of Object.entries(files)) {
    if (!isDeviceId(device)) continue;
    const j = readJournal(text);
    for (const [id, at] of j.scenes) {
      const cur = out.get(id);
      if (!cur || at > cur.at) out.set(id, { device, name: j.name, at });
    }
  }
  return out;
}
