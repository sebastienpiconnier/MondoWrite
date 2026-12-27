// La croix des fenêtres (#263) : la même partout, en haut à droite, visible pendant le défilement. Elle ferme sans rien
// faire d'autre ; l'action de la fenêtre a son bouton sombre, en bas à droite.

import type { Ref } from "react";
import { useT } from "../i18n";

export function DialogClose({ onClose, label, buttonRef }: { onClose: () => void; label?: string; buttonRef?: Ref<HTMLButtonElement> }) {
  const t = useT();
  const name = label ?? t.gallery.close;
  return (
    <div className="dialog-close">
      <button ref={buttonRef} type="button" aria-label={name} title={name} onClick={onClose}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
