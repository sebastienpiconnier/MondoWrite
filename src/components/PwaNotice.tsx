// Version web installable (#224) : bandeau d'une nouvelle version prête (recharger quand on veut) et d'un fichier ouvert
// avec MondoWrite depuis le système (l'importer d'un clic : créer un projet peut demander un dossier, donc un geste).

import { fmt, useT } from "../i18n";
import { useCosmos } from "../store";
import { applyUpdate, dismissUpdate, takeLaunched, usePwa } from "../pwa";

async function saveOpenProject() {
  const s = useCosmos.getState();
  if (s.screen === "project" && s.status !== "enregistre") await s.save();
}

export function PwaNotice() {
  const t = useT().pwa;
  const updateReady = usePwa((s) => s.updateReady);
  const launched = usePwa((s) => s.launched[0] ?? null);
  if (launched) {
    return (
      <section className="update-notice" role="status" aria-label={t.openedAria}>
        <p className="update-text">{fmt(t.opened, { name: launched.name })}</p>
        <div className="update-buttons">
          <button
            type="button"
            className="home-create"
            onClick={() => {
              const file = takeLaunched();
              if (!file) return;
              void (async () => {
                // Projet ouvert : enregistré et refermé, comme pour revenir à l'accueil ; resté ouvert (échec), on n'importe pas.
                if (useCosmos.getState().screen === "project") await useCosmos.getState().closeProject();
                if (useCosmos.getState().screen === "project") return;
                await useCosmos.getState().importFile(file);
              })();
            }}
          >
            {t.import}
          </button>
          <button type="button" className="ghost-button" onClick={() => void takeLaunched()}>
            {t.ignore}
          </button>
        </div>
      </section>
    );
  }
  if (!updateReady) return null;
  return (
    <section className="update-notice" role="status" aria-label={t.updateAria}>
      <p className="update-text">{t.updateReady}</p>
      <div className="update-buttons">
        <button type="button" className="home-create" onClick={() => void applyUpdate(saveOpenProject)}>
          {t.reload}
        </button>
        <button type="button" className="ghost-button" onClick={dismissUpdate}>
          {t.later}
        </button>
      </div>
    </section>
  );
}
