// Extensions TipTap de l'éditeur de scénario, assemblées.

import { CharacterFilterExtension } from "./characterFilter";
import { ThreadFoldExtension } from "./threadFold";
import { FocusWriting } from "../../components/focusWriting";
import type { FocusHighlight } from "../../focusText";
import type { Extensions } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Autodetect } from "./autodetect";
import { ScreenplayKeymap } from "./keymap";
import { MoveBlocks, SCREENPLAY_MOVE } from "../../components/moveBlocks";
import { Pages, type PagesOptions } from "./pages";
import { Continued, type ContinuedOptions } from "./continued";
import { Revisions } from "./revisions";
import { HiddenSynopsis, NOTHING_HIDDEN, type HiddenKinds } from "./hiddenSynopsis";
import { ReadingMark } from "../../components/readingMark";
import { PastedHtml, Synonyms } from "../../components/editorKit";
import {
  Action,
  Character,
  Dialogue,
  Doc,
  Parenthetical,
  Preserved,
  SceneHeading,
  Transition,
  isEditableType,
  type EditableType,
} from "./nodes";

export { toDoc, fromDoc, toNode } from "./convert";
export { currentElement, setElementType } from "./keymap";
export { isEditableType, type EditableType, type PreservedKind } from "./nodes";

export interface ScreenplayEditorOptions {
  locale: () => string;
  /** Texte indicatif d'un élément vide (i18n, relu à chaque rendu). */
  placeholder: (type: EditableType) => string;
  onEscape: () => void;
  /** Aspect « pages » : géométrie de la page courante, et écran assez large ou non. */
  pages?: PagesOptions;
  /** Mode focus : mise en valeur de la phrase ou du paragraphe, machine à écrire (mêmes réglages que le manuscrit). */
  focus?: { mode: () => FocusHighlight; typewriter: () => boolean };
  /** (SUITE) quand un personnage reprend après une action (réglage du projet, relu à chaque mise à jour). */
  continued?: ContinuedOptions;
  /** Passe de révision ouverte (#18) : numéro, ou null. Relu à chaque transaction. */
  revision?: () => number | null;
  /** Notes cachées (#169, réglage « Afficher les notes » décoché) : le curseur les saute. Relu à chaque geste. */
  /** Ce qui est caché dans la feuille (notes, structure, mode focus) : le curseur le saute. */
  hidden?: () => HiddenKinds;
}

export function screenplayExtensions(options: ScreenplayEditorOptions): Extensions {
  return [
    Doc,
    Action,
    SceneHeading,
    Character,
    Parenthetical,
    Dialogue,
    Transition,
    Preserved,
    HiddenSynopsis.configure({ hidden: options.hidden ?? (() => NOTHING_HIDDEN) }),
    // De StarterKit on ne garde que le texte, l'historique et le curseur entre deux blocs non éditables.
    StarterKit.configure({
      document: false,
      paragraph: false,
      heading: false,
      blockquote: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      codeBlock: false,
      horizontalRule: false,
      hardBreak: false,
      bold: false,
      italic: false,
      strike: false,
      underline: false,
      code: false,
      link: false,
      dropcursor: false,
      trailingNode: false,
    }),
    Placeholder.configure({
      showOnlyCurrent: true,
      placeholder: ({ node }) => (isEditableType(node.type.name) ? options.placeholder(node.type.name) : ""),
    }),
    ScreenplayKeymap.configure({ onEscape: options.onEscape }),
    // Alt Maj ↑ ↓ : la ligne ou la réplique entière monte ou descend (#145).
    MoveBlocks.configure({ rules: SCREENPLAY_MOVE }),
    // Synonymes (#16) : dans les actions et les répliques, pas dans les noms ni les en-têtes.
    Synonyms.configure({ allow: (type) => type === "action" || type === "dialogue" }),
    Autodetect.configure({ locale: options.locale }),
    ...(options.pages ? [Pages.configure(options.pages)] : []),
    ...(options.focus ? [FocusWriting.configure(options.focus)] : []),
    ...(options.continued ? [Continued.configure(options.continued)] : []),
    ...(options.revision ? [Revisions.configure({ current: options.revision })] : []),
    CharacterFilterExtension,
    // Lire le récit fil par fil (#117) : une scène commence à son en-tête (sans carte ou omise : jamais gardée).
    ThreadFoldExtension.configure({
      start: (node) => (node.type.name === "sceneHeading" ? (node.attrs.cardId && node.attrs.omitted == null ? String(node.attrs.cardId) : null) : undefined),
    }),
    ReadingMark,
    // Texte collé depuis Word : les retours du code source HTML ne coupent plus un paragraphe.
    PastedHtml,
  ];
}
