// Barre d'outils native du Mac à l'accueil (novembre 2026, src-tauri/src/mac_toolbar.rs) : présentation,
// recherche, « Nouveau projet » et Réglages dans une vraie NSToolbar (Liquid Glass sur macOS 26, sans fenêtre
// transparente). Posée tant que la page des projets est affichée, retirée en la quittant. Ailleurs (Windows,
// Linux, iPad, navigateur, macOS avant 11), rien n'est posé et l'accueil garde sa barre HTML.
// La page reçoit les gestes par l'événement `mac-toolbar` et renvoie l'état par `mac_toolbar_update`.

import { useEffect, useRef, useState } from "react";
import { isTauri } from "./platform";

export interface NativeToolbarLabels {
  viewLabel: string;
  grid: string;
  list: string;
  search: string;
  newProject: string;
  settings: string;
}

export type NativeToolbarAction = { action: "view" | "search" | "new" | "settings"; value: string };

/** Seule l'app de bureau sur Mac essaie la barre native (main.tsx pose `data-platform="mac"`). */
export const canTryNativeToolbar = () => isTauri() && typeof document !== "undefined" && document.documentElement.dataset.platform === "mac";

/** Attribut posé sur `<html>` quand la barre native est là : l'accueil cache alors sa barre HTML. */
export const NATIVE_TOOLBAR_ATTR = "data-native-toolbar";

/**
 * Pose la barre native de l'accueil et rend `true` quand elle est là. Les libellés changent avec la langue :
 * la barre est alors refaite. `view` et `query` sont renvoyés à la barre quand la page les change.
 */
export function useNativeHomeToolbar(labels: NativeToolbarLabels, view: string, query: string, onAction: (a: NativeToolbarAction) => void): boolean {
  const [native, setNative] = useState(false);
  const handler = useRef(onAction);
  handler.current = onAction;
  const state = useRef({ view, query });
  state.current = { view, query };
  const labelsKey = JSON.stringify(labels);

  useEffect(() => {
    if (!canTryNativeToolbar()) return;
    let alive = true;
    let unlisten: (() => void) | null = null;
    void (async () => {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const { listen } = await import("@tauri-apps/api/event");
        const off = await listen<NativeToolbarAction>("mac-toolbar", (e) => handler.current(e.payload));
        if (!alive) return off();
        unlisten = off;
        const ok = await invoke<boolean>("mac_toolbar_set", { spec: { ...(JSON.parse(labelsKey) as NativeToolbarLabels), ...state.current } });
        if (alive) setNative(ok);
      } catch {
        /* pas de barre native : la barre HTML reste */
      }
    })();
    return () => {
      alive = false;
      unlisten?.();
      setNative(false);
      void import("@tauri-apps/api/core").then(({ invoke }) => invoke("mac_toolbar_clear")).catch(() => undefined);
    };
  }, [labelsKey]);

  useEffect(() => {
    if (!native) return;
    void import("@tauri-apps/api/core").then(({ invoke }) => invoke("mac_toolbar_update", { view, query })).catch(() => undefined);
  }, [native, view, query]);

  useEffect(() => {
    if (!native) return;
    document.documentElement.setAttribute(NATIVE_TOOLBAR_ATTR, "");
    return () => document.documentElement.removeAttribute(NATIVE_TOOLBAR_ATTR);
  }, [native]);

  return native;
}
