// La petite corbeille du message « … est dans la corbeille · Annuler » (#265) : un bac et son couvercle. Quand la carte
// supprimée était visible sur le canevas, elle se resserre et devient ce bac, puis le couvercle se ferme.

import type { Ref } from "react";

export function TrashBin({ binRef, filling }: { binRef: Ref<HTMLSpanElement>; filling: boolean }) {
  return (
    <span className={`trash-bin${filling ? " is-filling" : ""}`} aria-hidden="true">
      <span className="trash-bin-lid" />
      <span className="trash-bin-body" ref={binRef} />
    </span>
  );
}
