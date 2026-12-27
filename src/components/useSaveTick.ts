// Coche tracée après un enregistrement demandé (bouton, Cmd ou Ctrl + S), jamais après l'enregistrement automatique (#265).

import { useEffect, useState } from "react";
import { useCosmos } from "../store";

const SHOWN_MS = 1600;

/** Numéro de l'enregistrement demandé qui vient d'aboutir, 0 quand il n'y a rien à montrer. */
export function useSaveTick(): number {
  const done = useCosmos((s) => s.savesDone);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!done) return setShown(0);
    setShown(done);
    const timer = window.setTimeout(() => setShown(0), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [done]);
  return shown;
}
