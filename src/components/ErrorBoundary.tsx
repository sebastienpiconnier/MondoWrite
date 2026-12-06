// Barrière d'erreurs (#190) : une exception pendant le rendu d'une vue ne laisse plus une fenêtre blanche.
// Le projet ouvert vit dans le store, pas dans la vue : il n'est pas touché, et l'enregistrement continue.
// React n'offre cette barrière qu'aux composants de classe ; le panneau, lui, est un composant ordinaire.

import { Component, type ErrorInfo, type ReactNode } from "react";
import { flushProject } from "../closing";
import { useT } from "../i18n";
import { openBugReport } from "../reportBug";

/** Enregistre le projet ouvert (au plus quelques secondes d'attente), puis recharge l'app. */
async function reloadApp() {
  try {
    await Promise.race([flushProject(), new Promise((resolve) => setTimeout(resolve, 8000))]);
  } finally {
    window.location.reload();
  }
}

/** Ce que l'auteur voit à la place de la vue en panne. `whole` : toute l'app, plus de vue où aller. */
function CrashPanel({ whole, onRetry }: { whole: boolean; onRetry: () => void }) {
  const t = useT();
  const c = t.app.crash;
  return (
    <div className={`crash-panel${whole ? " is-whole" : ""}`} role="alert">
      <h2>{whole ? c.titleApp : c.title}</h2>
      <p>{whole ? c.bodyApp : c.body}</p>
      <div className="crash-actions">
        <button type="button" className="home-create" onClick={onRetry}>
          {c.retry}
        </button>
        <button type="button" className="ghost-button" onClick={() => void reloadApp()}>
          {c.reload}
        </button>
        <button type="button" className="ghost-button" onClick={() => void openBugReport()}>
          {t.appMenu.reportBug}
        </button>
      </div>
    </div>
  );
}

interface Props {
  children: ReactNode;
  /** Barrière de toute l'app (main.tsx), sinon d'une vue. */
  whole?: boolean;
  /** Change avec la vue affichée : passer à une autre vue retire le panneau. */
  resetKey?: string;
}

interface State {
  failed: boolean;
  key?: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey === state.key ? null : { failed: false, key: props.resetKey };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // Relevée par watchErrors (bugReport.ts) : elle entre dans « Signaler un bug ».
    console.error(error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <CrashPanel whole={!!this.props.whole} onRetry={() => this.setState({ failed: false })} />;
  }
}
