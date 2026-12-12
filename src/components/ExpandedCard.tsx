// Une carte ouverte en grand (bouton « Agrandir », Cmd/Ctrl + Entrée) : son type, son titre, son image, son
// texte et sa fiche, avec la place d'écrire. C'est la même carte que sur le canevas (même état du store,
// rien n'est recopié) : ce qu'on écrit ici y est aussitôt. Échap ou un clic à côté ferme.

import { SceneSetupsBox } from "./SceneSetups";
import { useEffect, useRef } from "react";
import { fmt, useT } from "../i18n";
import { useVocab } from "../vocab";
import { useCosmos } from "../store";
import { typeColor, type CardData } from "../types";
import { BibleBody } from "./BibleBody";
import { CardSheet } from "./CardSheet";
import { BreakdownSheet } from "./StructureTools";
import { useMediaUrl } from "./useMediaUrl";
import { DraftEditor } from "./SceneDraft";
import { SynopsisSuggest, novelSceneText } from "./Atelier";
import { ScriptSceneEditor } from "./ScriptSceneEditor";
import { SceneStatusPicker } from "./SceneStatusPicker";
import { PovPicker } from "./PovPicker";
import { MoreMenu, useKeyHint } from "./MoreMenu";
import { CardScenes, SceneLinks } from "./LinkedCards";
import { ScenePlace } from "./ScenePlace";
import { canInsertIntoScene } from "../insertCard";
import { countWords, isBlank } from "../manuscript";
import { SceneIssue } from "./SceneIssue";
import { useInteractive } from "../interactive/useInteractive";

/** Champ déjà montré en tête de la carte agrandie (constante : même tableau à chaque rendu). */
const ISSUE_ONLY = ["issue"] as const;

export function ExpandedCard({ card }: { card: CardData }) {
  const t = useT();
  const { types, kind } = useVocab();
  const novelScene = kind !== "scenario" && card.type === "scene";
  const scriptScene = kind === "scenario" && card.type === "scene";
  const updateCard = useCosmos((s) => s.updateCard);
  // Redessine quand le texte de la scène grandit (par paliers) : « Proposer un synopsis » paraît dès qu'il a assez de mots.
  useCosmos((s) => (novelScene ? Math.min(20, Math.floor((s.manuscript[card.id]?.length ?? 0) / 40)) : 0));
  const imageUrl = useMediaUrl(card.image);
  // « Pour X, la scène finit » (#171) en tête, comme dans l'onglet Scène ; roman interactif : seulement s'il est déjà rempli.
  const interactive = useInteractive();
  const showIssue = card.type === "scene" && !card.page && (!interactive || !!card.fiche?.issue);
  const key = useKeyHint();
  // Carte toute neuve (téléphone : elle s'ouvre en grand dès sa création) : on écrit tout de suite son titre. Après
  // l'ouverture de la fenêtre native, qui donne sinon le focus à son premier bouton (la croix).
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (card.title || card.html) return;
    const frame = requestAnimationFrame(() => titleRef.current?.focus());
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.id]);

  return (
    <div className="expanded-card" style={{ ["--type" as string]: typeColor(card.type) }}>
      {/* Bouton de fermeture visible : au doigt, Échap n'existe pas et le fond peut être hors d'atteinte. */}
      <button type="button" className="expanded-close" aria-label={t.card.closeExpanded} title={t.card.closeExpanded} onClick={() => useCosmos.getState().setDialog(null)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
      <p className="expanded-type">
        <span className="card-dot" aria-hidden="true" />
        {types[card.type].label}
      </p>
      {card.type === "scene" && !card.page && (
        <div className="scene-pills expanded-status">
          <SceneStatusPicker card={card} />
          {/* Point de vue : roman comme scénario, c'est dans la carte agrandie qu'il se choisit pour un scénario. */}
          <PovPicker card={card} />
          {/* Versions de la scène : la fenêtre remplace la carte agrandie (une fenêtre à la fois). */}
          <MoreMenu
            className="expanded-more"
            items={[
              { label: t.versions.keepMenu, hint: key("Mod", "Alt", "S"), onSelect: () => useCosmos.getState().openVersions(card.id, true) },
              { label: t.versions.listMenu, onSelect: () => useCosmos.getState().openVersions(card.id) },
            ]}
          />
        </div>
      )}
      {showIssue && <SceneIssue card={card} inline />}
      <h2 id="app-dialog-title" className="sr-only">
        {t.card.expandedTitle}
      </h2>
      <textarea
        className={`expanded-title${scriptScene ? " is-slugline" : ""}`}
        rows={1}
        value={card.title}
        placeholder={types[card.type].titlePlaceholder}
        aria-label={t.card.titleAria}
        ref={titleRef}
        onChange={(e) => updateCard(card.id, { title: e.target.value.replace(/\n/g, " ") })}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          // Entrée passe au texte de la carte (touche « retour » du clavier du téléphone), comme sur le canevas.
          if (e.nativeEvent.isComposing) return;
          const body = e.currentTarget
            .closest(".expanded-card")
            ?.querySelector<HTMLElement>(".expanded-body .ProseMirror, .expanded-body [tabindex='0'], .expanded-draft .ProseMirror");
          body?.focus();
        }}
      />
      {/* Scène : personnages, intrigues, décor et place dans le récit en tête, avant le texte (lot 17). */}
      {(scriptScene || novelScene) && !card.page && (
        <div className="expanded-scene-head">
          <SceneLinks id={card.id} compact />
          <ScenePlace id={card.id} compact />
          <SceneSetupsBox id={card.id} />
        </div>
      )}
      {imageUrl && <img className="expanded-image" src={imageUrl} alt="" />}
      {scriptScene ? (
        <>
          {/* Scène d'un scénario : le titre est son en-tête ; synopsis et texte au format standard. */}
          <section className="expanded-draft" aria-label={t.draft.heading}>
            <ScriptSceneEditor card={card} />
          </section>
          {!card.page && <BreakdownSheet card={card} />}
          <button
            type="button"
            className="link-button expanded-open"
            onClick={() => {
              useCosmos.getState().setDialog(null);
              useCosmos.getState().setView("manuscrit");
            }}
          >
            {t.draft.openScreenplay}
          </button>
        </>
      ) : novelScene ? (
        <>
          {/* Scène d'un roman : son synopsis (sa note de plan), puis son texte, qu'on écrit ici. */}
          <CardSheet card={card} omit={showIssue ? ISSUE_ONLY : undefined} />
          {/* Mode Atelier : synopsis vide et texte écrit, « Proposer un synopsis » (comme dans le Manuscrit). */}
          {!card.page && <SynopsisSuggest sceneId={card.id} title={card.title} text={novelSceneText(card.id)} synopsis={card.fiche?.synopsis ?? ""} />}
          <section className="expanded-draft" aria-label={t.draft.heading}>
            <h3 className="expanded-draft-title">{t.draft.heading}</h3>
            <DraftEditor card={card} autofocus />
          </section>
          <button type="button" className="link-button expanded-open" onClick={() => {
              useCosmos.getState().setDialog(null);
              useCosmos.getState().openInManuscript(card.id);
            }}>
            {t.draft.openManuscript}
          </button>
        </>
      ) : (
        <>
          <div className="expanded-body">
            <BibleBody card={card} />
          </div>
          {/* Fragment ou Idée écrits (#239, #240) : ses mots, et son texte peut rejoindre une scène. */}
          {canInsertIntoScene(card.type) && !isBlank(card.html) && (
            <div className="expanded-insert">
              {card.type === "fragment" && <span className="expanded-words">{((n) => (n === 1 ? t.insertCard.wordsOne : fmt(t.insertCard.words, { n })))(countWords(card.html))}</span>}
              <button type="button" className="ghost-button" onClick={() => useCosmos.getState().openInsertIntoScene(card.id)}>
                {t.insertCard.menu}
              </button>
            </div>
          )}
          <CardSheet card={card} />
          <CardScenes id={card.id} type={card.type} />
        </>
      )}
    </div>
  );
}
