// La bible se construit toute seule à partir des cartes typées du canevas.
// Aucune donnée propre : c'est une autre lecture du même projet. On peut aussi y créer une fiche
// et la nommer : c'est une carte comme les autres, qui apparaît aussitôt sur le canevas.
// Tout s'y modifie sur place : titre, texte (le corps de la carte) et, pour un personnage, sa fiche
// d'identité. Le portrait d'un personnage tient dans un cercle, à côté de son nom.

import { BufferedTextarea } from "./BufferedField";
import { useTouchGestures } from "./useTouchGestures";
import { panelAfterSwipe } from "../touchGestures";
import { formOf } from "../pitch";
import { autosize } from "./autosize";
import { BibleLinks } from "./BibleLinks";
import { CardScenes, SceneLinks } from "./LinkedCards";
import { SceneStatusPicker } from "./SceneStatusPicker";
import { PovPicker, PovScenes } from "./PovPicker";
import { headingOf } from "../screenplay/sceneText";
import { DraftPreview } from "./SceneDraft";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadFolded, saveFolded, setFolded } from "../bibleFold";
import { useCosmos } from "../store";
import { typeColor, typesFor, type CardData, type CardType } from "../types";
import { episodeOrder } from "../episodes";
import { fmt, useT } from "../i18n";
import { POSTER_FIELDS, PRINCIPAL, isPrincipal, isSettledQuestion } from "../character";
import { presenceIn } from "../manuscript";
import { bookOrder, isPageKind } from "../book";
import { toggleSection } from "../bibleSections";
import { byPlotRank, movedPlot, plotRank } from "../plotOrder";
import { groupCharacters, isCharacterGrouping } from "../characterGroups";
import { PART_OF, bibleOrder, partNumber } from "../bibleParts";
import { TypeIcon } from "./TypeIcon";
import { BibleToc } from "./BibleToc";
import { useVocab } from "../vocab";
import { useSettings } from "../settings";
import { useMediaUrl } from "./useMediaUrl";
import { CharacterAssistant } from "./CharacterAssistant";
import { CardSheet } from "./CardSheet";
import { BreakdownSheet, RetroBible } from "./StructureTools";
import { BREAKDOWN_FIELDS } from "../character";
import { Gallery } from "./Gallery";
import { SourceTools } from "./SourceTools";
import { BibleBody } from "./BibleBody";
import { CharacterMotor } from "./CharacterMotor";
import { SheetDraft } from "./Atelier";
import { CharacterAnswers } from "./CharacterAnswers";
import { ProjectCover } from "./ProjectCover";
import { RelationsMap } from "./RelationsMap";
import { SeriesEpisodes } from "./SeriesEpisodes";
import { allEpisodes } from "../screenplay/series";
import type { PlaceRow } from "../review/places";
import type { CharacterRow } from "../review/report";
import { useProjectStats } from "./useProjectStats";
import { EdgeHandle } from "./EdgeHandle";
import { InRail, PanelButton, PlusGlyph } from "./railSlots";
import { useRail } from "../safeArea";
import { MoreMenu } from "./MoreMenu";

/**
 * Image d'une fiche, en tête (la même que sur sa carte). Proportions gardées, bandes comblées par un fond flou.
 * Plusieurs images (l'image principale puis la galerie) : des flèches de part et d'autre les font défiler
 * (décembre 2026), aussi au clavier (← →, focus sur l'image ou une flèche).
 */
function EntryImage({ photos, alt }: { photos: readonly string[]; alt: string }) {
  const t = useT().gallery;
  const [index, setIndex] = useState(0);
  const count = photos.length;
  const at = count > 0 ? Math.min(index, count - 1) : 0;
  const url = useMediaUrl(photos[at]);
  if (!url) return null;
  const go = (step: number) => setIndex((at + step + count) % count);
  const many = count > 1;
  return (
    <div
      className={`bible-image${many ? " is-many" : ""}`}
      role={many ? "group" : undefined}
      aria-label={many ? alt : undefined}
      onKeyDown={
        many
          ? (e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              go(e.key === "ArrowLeft" ? -1 : 1);
            }
          : undefined
      }
    >
      <img className="bible-image-backdrop" src={url} alt="" aria-hidden="true" />
      <img className="bible-image-main" src={url} alt={many ? `${alt} (${fmt(t.position, { n: at + 1, total: count })})` : alt} />
      {many && (
        <>
          <button type="button" className="bible-image-nav is-prev" aria-label={t.previous} title={t.previous} onClick={() => go(-1)}>
            <span aria-hidden="true">‹</span>
          </button>
          <button type="button" className="bible-image-nav is-next" aria-label={t.next} title={t.next} onClick={() => go(1)}>
            <span aria-hidden="true">›</span>
          </button>
          <span className="bible-image-count" aria-hidden="true">
            {at + 1} / {count}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * Sous le nom : genre, âge, métier, rôle (personnage), puis la présence dans le manuscrit
 * (« cité 12 fois, dès la scène 3 »). Idées reprises de la Bible du fork de NEO.
 */
function Poster({ card, scenes }: { card: CardData; /** Roman : « 5 scènes », pour dire en une ligne combien de fois et où (1.11.2). */ scenes?: string }) {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  const nodes = useCosmos((s) => s.nodes);
  const plan = useCosmos((s) => s.plan);
  const manuscript = useCosmos((s) => s.manuscript);
  const order = useMemo(() => bookOrder(nodes, plan), [nodes, plan]);
  // Le rang de la scène ne compte que les scènes du récit, pas les pages du livre (titre, dédicace…).
  const pages = useMemo(() => new Set(nodes.filter((n) => isPageKind(n.data.page)).map((n) => n.id)), [nodes]);
  const seen = useMemo(() => presenceIn(card, manuscript, order, pages), [card, manuscript, order, pages]);
  const traits = card.type === "personnage" ? POSTER_FIELDS.map((key) => card.fiche?.[key]?.trim()).filter(Boolean) : [];
  const firstTitle = seen.first ? nodes.find((n) => n.id === seen.first)?.data.title.trim() || t.manuscript.untitled : "";
  const num = new Intl.NumberFormat(lang).format(seen.count);
  if (traits.length === 0 && seen.count === 0 && !Object.keys(manuscript).length) return null;
  return (
    <p className="bible-poster">
      {traits.length > 0 && <span className="bible-traits">{traits.join(" · ")}</span>}
      {Object.keys(manuscript).length > 0 && (
        <span className="bible-mentions">
          {seen.count === 0
            ? t.character.notInText
            : fmt(scenes ? t.character.mentionsIn : seen.count === 1 ? t.character.mentionsOne : t.character.mentionsMany, {
                n: num,
                scenes: scenes ?? "",
                scene: seen.scene || order.indexOf(seen.first!) + 1,
                title: firstTitle,
              })}
        </span>
      )}
    </p>
  );
}

/** Portrait d'un personnage, dans un cercle. */
function Portrait({ name, alt }: { name: string | undefined; alt: string }) {
  const url = useMediaUrl(name);
  return url ? <img className="bible-portrait" src={url} alt={alt} /> : null;
}

const TOC_KEY = "mondowrite.bible.toc";


/** Un titre reste sur une ligne dans le fichier : un retour collé devient une espace. */
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ");

export function Bible() {
  const rail = useRail();
  const { t, types, kind } = useVocab();
  const screenplay = useCosmos((s) => s.screenplay);
  const lang = useSettings((s) => s.lang);
  const nodes = useCosmos((s) => s.nodes);
  const edges = useCosmos((s) => s.edges);
  const revealCard = useCosmos((s) => s.revealCard);
  const updateCard = useCosmos((s) => s.updateCard);
  const addTitledCard = useCosmos((s) => s.addTitledCard);
  const target = useCosmos((s) => s.bibleTarget);
  const bibleReturn = useCosmos((s) => s.bibleReturn);
  const clearTarget = useCosmos((s) => s.clearBibleTarget);
  // Chiffres relus dans le texte : une ligne sous chaque personnage et chaque lieu (le détail est dans la
  // fenêtre Statistiques, ouverte depuis le Manuscrit ou le Scénario).
  const { characters: charRows, places: placeRows } = useProjectStats();
  const rowOf = useMemo(() => new Map(charRows.filter((r) => r.id).map((r) => [r.id!, r])), [charRows]);
  const placeOf = useMemo(() => new Map(placeRows.filter((r) => r.id).map((r) => [r.id!, r])), [placeRows]);
  const scenesLabel = (n: number | undefined) =>
    !n ? undefined : n === 1 ? t.charStats.scenesOne : fmt(t.charStats.scenesMany, { n: new Intl.NumberFormat(lang).format(n) });
  const seeLines = (name: string) => {
    useCosmos.getState().setCharFilter({ name: name.toLocaleUpperCase(lang), mode: "lines" });
    useCosmos.getState().setView("manuscrit");
  };
  // Sommaire repliable par sa poignée ; fermé d'office sur téléphone, où il prenait la moitié de l'écran.
  const [tocOpen, setTocOpen] = useState(() => {
    try {
      const saved = localStorage.getItem(TOC_KEY);
      if (saved !== null) return saved !== "0";
    } catch {
      /* ignoré */
    }
    return typeof window === "undefined" || !window.matchMedia("(max-width: 900px)").matches;
  });
  const toggleToc = () =>
    setTocOpen((open) => {
      try {
        localStorage.setItem(TOC_KEY, open ? "0" : "1");
      } catch {
        /* le choix vaut pour la session */
      }
      return !open;
    });
  // Fiche ouverte depuis le canevas (« 3 questions à compléter ») : assistant ouvert sur elle.
  // `at` : chaque arrivée compte, même sur la même fiche (l'assistant ne revient à « À creuser » qu'à ce moment-là).
  const [assisted, setAssisted] = useState<{ id: string; at: number } | null>(null);
  // Fiches repliées (seulement l'en-tête) : réglage d'affichage de l'appareil, gardé d'une ouverture à l'autre.
  const [folded, setFoldedList] = useState(loadFolded);
  const foldedIds = useMemo(() => new Set(folded), [folded]);
  const fold = useCallback((ids: readonly string[], value: boolean) => {
    setFoldedList((prev) => {
      const next = setFolded(prev, ids, value);
      if (next !== prev) saveFolded(next);
      return next;
    });
  }, []);

  // Fiche qui vient d'être créée ici : elle reste en tête et son titre prend le focus,
  // sans sauter dans l'ordre alphabétique à chaque lettre tapée.
  const [fresh, setFresh] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  // Largeur changée (iPhone tourné, colonne élargie) : les titres qui passent à la ligne se remesurent
  // (WebKit n'a pas `field-sizing`, voir autosize.ts).
  useEffect(() => {
    const remeasure = () => mainRef.current?.querySelectorAll<HTMLTextAreaElement>(".bible-title, .bible-hook").forEach(autosize);
    window.addEventListener("resize", remeasure);
    return () => window.removeEventListener("resize", remeasure);
  }, []);

  useEffect(() => {
    if (fresh) mainRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-card="${fresh}"]`)?.focus();
  }, [fresh]);

  // Rubriques : toutes affichées (même vides, pour y créer une fiche), rangées dans les cinq parties de la
  // Bible (bibleParts.ts), dans l'ordre choisi à l'intérieur de chacune, sauf celles que l'auteur a décochées.
  // Réglage de l'appareil (bibleSections.ts).
  const prefs = useSettings((s) => s.bibleSections);
  const setPrefs = useSettings((s) => s.setBibleSections);
  const [arranging, setArranging] = useState(false);
  // Rubriques du projet : pas d'Épisodes dans un roman (sauf s'il en a déjà).
  // Ni Épisodes pour un film (pastille Format).
  const film = useCosmos((s) => formOf(kind, s.pitch) === "film");
  const shownTypes = useMemo(() => {
    // Série : la rubrique Épisodes lit les sections du scénario (SeriesEpisodes), dans tout scénario qui n'est pas un film.
    const allowed = kind === "scenario" && !film ? [...typesFor(kind, true, film)] : typesFor(kind, nodes.some((n) => n.data.type === "episode"), film);
    // Le Glossaire (#175) n'apparaît qu'avec un premier terme : rien ne change pour qui n'en a pas besoin.
    const hasTerms = nodes.some((n) => n.data.type === "terme");
    return bibleOrder(prefs).filter((type) => allowed.includes(type) && (type !== "terme" || hasTerms));
  }, [prefs, kind, nodes, film]);
  const sections = useMemo(
    () =>
      shownTypes.map((type) => {
        const cards = nodes.filter((n) => n.data.type === type).map((n) => n.data);
        return {
          type,
          // Les épisodes dans l'ordre de la saison ; ailleurs les personnages principaux d'abord (Bible v2), puis l'ordre alphabétique.
          cards:
            type === "episode"
              ? episodeOrder(cards)
              : type === "intrigue"
                ? // Les intrigues dans l'ordre du projet (#158), celles que l'auteur n'a pas rangées ensuite, par titre.
                  byPlotRank(cards.sort((a, b) => a.title.localeCompare(b.title, lang)), plotRank)
                : // Une question tranchée (lot 7) passe en fin de rubrique.
                  cards.sort((a, b) => (a.id === fresh ? -1 : b.id === fresh ? 1 : Number(isSettledQuestion(a)) - Number(isSettledQuestion(b)) || Number(isPrincipal(b)) - Number(isPrincipal(a)) || a.title.localeCompare(b.title, lang))),
        };
      }),
    [nodes, lang, fresh, shownTypes],
  );
  // Ordre des intrigues (#158) : monter ou descendre une intrigue range toutes les autres (une étape d'historique).
  const plotIds = useMemo(() => sections.find((g) => g.type === "intrigue")?.cards.map((c) => c.id) ?? [], [sections]);
  const movePlot = (id: string, way: "up" | "down") => {
    const next = movedPlot(plotIds, id, way);
    if (!next) return;
    useCosmos.getState().setPlotOrder(next);
    // Le bouton suit la fiche à sa nouvelle place (la fiche reste sous les yeux, le focus ne se perd pas).
    requestAnimationFrame(() => {
      const button = mainRef.current?.querySelector<HTMLButtonElement>(`[data-entry="${id}"] .bible-plot-${way}`);
      const fallback = mainRef.current?.querySelector<HTMLButtonElement>(`[data-entry="${id}"] .bible-plot-${way === "up" ? "down" : "up"}`);
      const target = button && !button.disabled ? button : fallback;
      target?.focus();
      target?.closest("article")?.scrollIntoView({ block: "nearest" });
    });
  };
  // Personnages regroupés (#162) : réglage de l'appareil, gardé avec les rubriques de la Bible.
  const groupBy = prefs.groupBy;
  const seriesCount = useCosmos((s) => (kind === "scenario" && s.screenplay ? allEpisodes(s.screenplay.elements).length : null));
  const counts = useMemo(() => {
    const out = new Map<CardType, number>();
    for (const n of nodes) out.set(n.data.type, (out.get(n.data.type) ?? 0) + 1);
    if (seriesCount !== null) out.set("episode", seriesCount);
    return out;
  }, [nodes, seriesCount]);
  // « projet » : la couverture du projet, première page de la Bible (et page d'arrivée), sans données propres.
  const [current, setCurrent] = useState<CardType | "projet">("projet");
  const onCover = current === "projet";
  const onPage = onCover;
  // Personnages : fiches ou carte des relations (état d'affichage, non enregistré).
  const [charView, setCharView] = useState<"cards" | "map">("cards");
  const relations = charView !== "cards";
  const shown = sections.find((s) => s.type === current) ?? sections.find((s) => s.cards.length > 0) ?? sections[0];

  // Arrivée depuis le canevas : la bonne partie, la fiche à l'écran, l'assistant ouvert si demandé.
  useEffect(() => {
    if (!target) return;
    const card = nodes.find((n) => n.id === target.id)?.data;
    clearTarget();
    if (!card) return;
    // Fiche d'une rubrique masquée : la rubrique revient, sinon on n'arriverait nulle part.
    const { bibleSections, setBibleSections } = useSettings.getState();
    if (bibleSections.hidden.includes(card.type)) setBibleSections(toggleSection(bibleSections, card.type));
    setCurrent(card.type);
    fold([card.id], false);
    if (target.assistant) setAssisted({ id: card.id, at: Date.now() });
    requestAnimationFrame(() => mainRef.current?.querySelector(`[data-entry="${card.id}"]`)?.scrollIntoView({ block: "start" }));
  }, [target, nodes, clearTarget, fold]);

  // Une rubrique du sommaire : on défile jusqu'à elle (toutes sont sur la même page).
  const rootRef = useRef<HTMLDivElement>(null);
  // Au doigt : glisser vers la droite tire le sommaire, vers la gauche le repousse.
  useTouchGestures(rootRef, {
    onSwipe: (dir) => {
      if (panelAfterSwipe(dir, { left: tocOpen })) toggleToc();
    },
  });
  // Téléphone : le sommaire est un tiroir, il se referme dès qu'on a choisi une rubrique.
  const closeTocOnPhone = () => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches) setTocOpen(false);
  };
  const goTo = (type: CardType) => {
    closeTocOnPhone();
    setCurrent(type);
    requestAnimationFrame(() => mainRef.current?.querySelector(`[data-group="${type}"]`)?.scrollIntoView({ block: "start" }));
  };
  // En défilant, le sommaire suit la rubrique à l'écran.
  const onScroll = () => {
    if (onPage || !rootRef.current || !mainRef.current) return;
    const top = rootRef.current.getBoundingClientRect().top + 80;
    let here: CardType | null = null;
    for (const el of Array.from(mainRef.current.querySelectorAll<HTMLElement>("[data-group]"))) {
      if (el.getBoundingClientRect().top <= top) here = el.dataset.group as CardType;
    }
    const next = here ?? sections[0]?.type;
    if (next && next !== current) setCurrent(next);
  };

  const create = (type: CardType) => {
    setCurrent(type);
    setFresh(addTitledCard(type, ""));
  };

  const titleOf = (id: string) => {
    const d = nodes.find((n) => n.id === id)?.data;
    if (!d) return "?";
    if (d.title) return d.title;
    // Carte sans titre : on montre le début de son texte.
    const text = new DOMParser().parseFromString(d.html, "text/html").body.textContent?.trim() ?? "";
    return text ? (text.length > 32 ? `${text.slice(0, 32)}…` : text) : t.bible.untitled;
  };

  /** Une fiche de chaque type peut naître ici. */
  // iPhone pliant : « + » dans la barre latérale, la rubrique affichée en premier.
  const railAdd = (now?: CardType) => (
    <InRail slot="actions">
      <MoreMenu
        label={t.bible.add}
        icon={<PlusGlyph />}
        items={[...shownTypes].sort((a, b) => Number(b === now) - Number(a === now)).map((type) => ({ label: types[type].label, onSelect: () => create(type) }))}
      />
    </InRail>
  );
  const adders = (
    <div className="bible-add">
      <div className="eyebrow">{t.bible.add}</div>
      {shownTypes.map((type) => (
        <button
          key={type}
          type="button"
          className="ghost-button"
          aria-label={fmt(t.bible.addType, { type: types[type].label })}
          onClick={() => create(type)}
        >
          <TypeIcon type={type} />
          {types[type].label}
        </button>
      ))}
    </div>
  );

  const openCard = (id: string) => {
    const card = nodes.find((n) => n.id === id)?.data;
    if (!card) return;
    setCurrent(card.type);
    setCharView("cards");
    fold([id], false);
    requestAnimationFrame(() => mainRef.current?.querySelector(`[data-entry="${id}"]`)?.scrollIntoView({ block: "start" }));
  };

  /** Une fiche de la Bible : la carte elle-même, modifiable sur place. */
  const entry = (card: CardData, type: CardType) => {
          const links = edges.filter((e) => e.source === card.id || e.target === card.id);
          // Une fiche qu'on vient de créer n'est jamais repliée (son titre attend la frappe).
          const isFolded = foldedIds.has(card.id) && card.id !== fresh;
          const name = card.title.trim() || t.bible.untitled;
          const bodyId = `bible-entry-body-${card.id}`;
          return (
            <article key={card.id} data-entry={card.id} className={`bible-entry${type === "personnage" ? " is-character" : ""}${isFolded ? " is-folded" : ""}${isSettledQuestion(card) ? " is-settled" : ""}`} style={{ ["--type" as string]: typeColor(type) }}>
              {type !== "personnage" && (
                <EntryImage photos={card.image ? [card.image, ...(card.images ?? [])] : []} alt={card.title ? fmt(t.card.imageAlt, { title: card.title }) : t.card.imageAltUntitled} />
              )}
              <header>
                {type === "personnage" &&
                  (card.image ? (
                    <button type="button" className="bible-portrait-button" aria-label={t.card.changeImage} title={t.card.changeImage} onClick={() => useCosmos.getState().openPhotos({ kind: "card", id: card.id })}>
                      <Portrait name={card.image} alt={card.title ? fmt(t.card.imageAlt, { title: card.title }) : t.card.imageAltUntitled} />
                    </button>
                  ) : (
                    <button type="button" className="bible-portrait-button is-empty" aria-label={t.character.addPortrait} title={t.character.addPortrait} onClick={() => useCosmos.getState().openPhotos({ kind: "card", id: card.id })}>
                      <span aria-hidden="true">{(card.title.trim()[0] ?? "?").toUpperCase()}</span>
                    </button>
                  ))}
                <div className="bible-heading">
                <h3>
                  {/* Le titre se change ici comme sur le canevas : c'est la même carte. Un champ qui passe à la
                      ligne (jamais tronqué, même sur iPhone), mais sans retour à la ligne : Entrée quitte le champ. */}
                  <BufferedTextarea
                    rows={1}
                    ref={autosize}
                    data-card={card.id}
                    className={`bible-title${kind === "scenario" && type === "scene" ? " is-slugline" : ""}`}
                    value={card.title}
                    placeholder={types[type].titlePlaceholder}
                    aria-label={t.bible.titleAria}
                    autoComplete="off"
                    clean={oneLine}
                    onCommit={(title) => updateCard(card.id, { title })}
                    onChange={(e) => autosize(e.currentTarget)}
                    onBlur={() => card.id === fresh && setFresh(null)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                  />
                </h3>
                {/* L'accroche : le personnage en une phrase, sous son nom, comme dans un dossier. */}
                {type === "personnage" && (
                  <BufferedTextarea
                    rows={1}
                    ref={autosize}
                    className="bible-hook"
                    value={card.fiche?.accroche ?? ""}
                    placeholder={t.character.placeholders.accroche}
                    aria-label={t.character.hookAria}
                    autoComplete="off"
                    clean={oneLine}
                    onCommit={(v) => useCosmos.getState().setFiche(card.id, "accroche", v)}
                    onChange={(e) => autosize(e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                    }}
                  />
                )}
                {/* Roman : une seule ligne de présence (« cité 14 fois dans 5 scènes »), plus deux qui se répétaient. */}
                {type === "personnage" && kind === "scenario" && rowOf.get(card.id) && <StatsLine row={rowOf.get(card.id)!} script />}
                {type === "lieu" && kind === "scenario" && placeOf.get(card.id) && <PlaceLine row={placeOf.get(card.id)!} script />}
                {(type === "personnage" || type === "lieu") && (
                  <Poster card={card} scenes={kind === "scenario" ? undefined : scenesLabel(type === "personnage" ? rowOf.get(card.id)?.scenes : placeOf.get(card.id)?.scenes)} />
                )}
                </div>
                {type === "personnage" && (
                  <button
                    type="button"
                    className={`icon-button bible-principal${isPrincipal(card) ? " is-on" : ""}`}
                    aria-pressed={isPrincipal(card)}
                    aria-label={fmt(t.character.principalAria, { title: name })}
                    title={`${isPrincipal(card) ? t.character.principalOn : t.character.principalOff}. ${t.character.principalHint}`}
                    onClick={() => useCosmos.getState().setFiche(card.id, "principal", isPrincipal(card) ? "" : PRINCIPAL)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill={isPrincipal(card) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1-4.5-4.2 6.1-.8z" />
                    </svg>
                    {/* Le mot à côté de l'étoile (1.11.2) : une étoile seule ne disait pas ce qu'elle fait. */}
                    <span className="bible-principal-label" aria-hidden="true">{t.character.principalShort}</span>
                  </button>
                )}
                {type === "intrigue" && plotIds.length > 1 && (
                  <span className="bible-plot-order" role="group" aria-label={fmt(t.bible.plotOrderAria, { title: name })}>
                    <button
                      type="button"
                      className="icon-button bible-plot-up"
                      disabled={plotIds[0] === card.id}
                      aria-label={fmt(t.bible.plotUp, { title: name })}
                      title={fmt(t.bible.plotUp, { title: name })}
                      onClick={() => movePlot(card.id, "up")}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 19V5M5 12l7-7 7 7" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="icon-button bible-plot-down"
                      disabled={plotIds[plotIds.length - 1] === card.id}
                      aria-label={fmt(t.bible.plotDown, { title: name })}
                      title={fmt(t.bible.plotDown, { title: name })}
                      onClick={() => movePlot(card.id, "down")}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 5v14M19 12l-7 7-7-7" />
                      </svg>
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  className="icon-button bible-fold"
                  aria-expanded={!isFolded}
                  aria-controls={bodyId}
                  aria-label={fmt(isFolded ? t.bible.unfold : t.bible.fold, { title: name })}
                  title={fmt(isFolded ? t.bible.unfold : t.bible.fold, { title: name })}
                  onClick={() => fold([card.id], !isFolded)}
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
              </header>
              {/* Repliée : seulement l'en-tête ; le contenu n'est pas monté (Bible légère avec beaucoup de fiches). */}
              <div id={bodyId} className="bible-entry-body" hidden={isFolded}>
              {!isFolded && (
              <>
              {/* Personnage : l'essentiel d'abord (moteur, texte), le reste se déplie à la demande. */}
              {type !== "personnage" && <Gallery card={card} />}
              {type === "personnage" && <CharacterMotor card={card} />}
              {/* Le synopsis d'une scène de scénario vit dans le fichier Fountain (séquencier) : pas de fiche ici. */}
              {type !== "personnage" && !(type === "scene" && kind === "scenario") && <CardSheet card={card} />}
              {/* Lieu : « Ce que le texte en dit » (rétro-bible, IA branchée) propose de remplir ses champs vides. */}
              {type === "lieu" && <RetroBible card={card} />}
              {(type === "lien" || type === "image") && <SourceTools card={card} />}
              {type === "document" && (
                <div className="source-tools">
                  {card.fichier ? (
                    <button type="button" className="ghost-button" onClick={() => useCosmos.getState().openDocument(card.id)}>
                      {t.documents.read}
                    </button>
                  ) : (
                    <button type="button" className="ghost-button" onClick={() => void useCosmos.getState().pickDocument(card.id)}>
                      {t.documents.choose}
                    </button>
                  )}
                </div>
              )}
              {/* Le texte se modifie ici comme sur le canevas : c'est le corps de la même carte. Pour une scène
                  de roman, c'est son manuscrit : un aperçu, qu'on écrit dans la carte agrandie. */}
              {type === "scene" && (kind !== "scenario" || headingOf(screenplay?.elements ?? [], card.id) >= 0) ? <DraftPreview card={card} className="is-bible" /> : <BibleBody card={card} />}
              {type === "scene" && !card.page && (
                <div className="scene-pills">
                  <SceneStatusPicker card={card} />
                  {/* Scénario : le point de vue se choisit dans la carte agrandie ; ici seulement s'il est choisi. */}
                  {(kind !== "scenario" || card.fiche?.pov) && <PovPicker card={card} />}
                </div>
              )}
              {/* Scène d'un scénario (ou d'un roman qui en garde un) : son dépouillement, sous son texte. */}
              {type === "scene" && !card.page && (kind === "scenario" || BREAKDOWN_FIELDS.some((f) => card.fiche?.[f]?.trim())) && <BreakdownSheet card={card} />}
              {type === "personnage" && (
                <>
                  {/* Point de vue : les scènes qu'il raconte (rien s'il n'en raconte aucune). */}
                  <PovScenes card={card} />
                  {/* Mode Atelier : propositions pour la fiche d'un personnage presque vide. */}
                  <SheetDraft card={card} />
                  <CardSheet card={card} startOpen={false} />
                  <RetroBible card={card} />
                  <CharacterAnswers card={card} />
                  <Gallery card={card} />
                </>
              )}
              {type === "personnage" && <CharacterAssistant card={card} startOpen={assisted?.id === card.id} openKey={assisted?.id === card.id ? assisted.at : 0} />}
              {/* Relier sans tirer de fil (#137, #138) : une scène choisit ses personnages, intrigues et lieu ; une
                  intrigue, un personnage, un lieu… choisissent leurs scènes. */}
              {type === "scene" ? !card.page && <SceneLinks id={card.id} /> : <CardScenes id={card.id} type={type} />}
              <BibleLinks cardId={card.id} links={links} titleOf={titleOf} />
              {/* En bas de la fiche : dans l'en-tête, il prenait la place du titre sur téléphone. */}
              <button type="button" className="link-button bible-see-canvas" onClick={() => revealCard(card.id)}>
                {t.bible.seeOnCanvas}
              </button>
              {/* Scénario : ses répliques, le reste estompé (filtre par personnage de la vue Scénario). */}
              {card.type === "personnage" && kind === "scenario" && card.title.trim() && (
                <button
                  type="button"
                  className="link-button bible-see-canvas"
                  onClick={() => seeLines(card.title.trim())}
                >
                  {t.bible.seeLines}
                </button>
              )}
              </>
              )}
              </div>
            </article>
          );
  };

  if (!shown && !onPage) {
    return (
      <div className="empty-view">
        {railAdd()}
        <h1>{t.bible.emptyTitle}</h1>
        <p>{t.bible.emptyBody}</p>
        {adders}
      </div>
    );
  }

  return (
    <div className={`bible-frame${tocOpen ? "" : " hide-toc"}`}>
    {bibleReturn && (
      <button type="button" className="bible-back" onClick={() => useCosmos.getState().backFromBible()}>
        <span aria-hidden="true">←</span> {kind === "scenario" ? t.bible.backToScreenplay : t.bible.backToManuscript}
      </button>
    )}
    <EdgeHandle side="left" open={tocOpen} label={t.bible.tocTitle} onClick={toggleToc} />
    {railAdd(shown?.type)}
    {rail && (
      <div className="rail-head">
        <PanelButton kind="list" open={tocOpen} label={t.bible.tocTitle} onClick={toggleToc} />
        <span className="rail-head-title" aria-hidden="true">{onCover || !shown ? t.pitch.toc : types[shown.type].section}</span>
      </div>
    )}
    <div className="bible" ref={rootRef} onScroll={onScroll}>
      <BibleToc
        sections={sections.map((g) => ({ type: g.type, count: g.type === "episode" && seriesCount !== null ? seriesCount : g.cards.length }))}
        counts={counts}
        prefs={prefs}
        setPrefs={setPrefs}
        arranging={arranging}
        setArranging={setArranging}
        onCover={onPage}
        current={shown?.type ?? null}
        openCover={() => {
          closeTocOnPhone();
          setCurrent("projet");
        }}
        goTo={goTo}
      />

      {onCover || !shown ? (
        <section className="bible-main is-cover" aria-label={t.pitch.toc} ref={mainRef}>
          <h1 className="sr-only">{t.pitch.toc}</h1>
          <ProjectCover onOpenTheme={openCard} onAddTheme={() => create("theme")} />
        </section>
      ) : (
        // Toutes les rubriques affichées, l'une sous l'autre : la Bible se lit comme le document exporté
        // (mêmes rubriques, même ordre, mêmes images). Le sommaire mène à chacune.
        <section className="bible-main" aria-label={t.bible.tocTitle} ref={mainRef}>
          <h1 className="sr-only">{t.bible.tocTitle}</h1>
          {sections.map((group, i) => (
            <div key={group.type} className="bible-group" data-group={group.type}>
              {/* Première rubrique d'une partie : son nom, comme dans un dossier (« 3 · Univers »). */}
              {PART_OF[group.type] !== PART_OF[sections[i - 1]?.type ?? group.type] || i === 0 ? (
                <p className={`bible-part-title${PART_OF[group.type] === "pourVous" ? " is-private" : ""}`}>
                  {fmt(t.bible.partTitle, { n: partNumber(PART_OF[group.type]), part: t.bible.parts[PART_OF[group.type]] })}
                </p>
              ) : null}
              <div className="bible-main-head">
                <h2 className="bible-group-title">
                  <TypeIcon type={group.type} size={24} />
                  {types[group.type].section}
                  <span className="toc-count">{group.type === "episode" && seriesCount !== null ? seriesCount : group.cards.length}</span>
                </h2>
                <div className="bible-section-tools">
                  {group.cards.length > 0 && !(group.type === "personnage" && relations) && (
                    <>
                      <button
                        type="button"
                        className="link-button"
                        disabled={group.cards.every((c) => foldedIds.has(c.id))}
                        aria-label={fmt(t.bible.foldAllAria, { section: types[group.type].section })}
                        onClick={() => fold(group.cards.map((c) => c.id), true)}
                      >
                        {t.bible.foldAll}
                      </button>
                      <button
                        type="button"
                        className="link-button"
                        disabled={!group.cards.some((c) => foldedIds.has(c.id))}
                        aria-label={fmt(t.bible.unfoldAllAria, { section: types[group.type].section })}
                        onClick={() => fold(group.cards.map((c) => c.id), false)}
                      >
                        {t.bible.unfoldAll}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="icon-button bible-section-add"
                    aria-label={fmt(t.bible.addType, { type: types[group.type].label })}
                    title={fmt(t.bible.addType, { type: types[group.type].label })}
                    onClick={() => {
                      if (group.type !== "episode" || kind !== "scenario") return create(group.type);
                      const s = useCosmos.getState();
                      const id = s.addSeriesEpisode();
                      if (id) s.openEpisode(id);
                    }}
                  >
                    <span aria-hidden="true">+</span>
                  </button>
                </div>
                {group.type === "personnage" && group.cards.length > 0 && (
                  <div className="sq-modes" role="group" aria-label={t.relations.tabsAria}>
                    <button type="button" aria-pressed={charView === "cards"} onClick={() => setCharView("cards")}>
                      {t.relations.tabCards}
                    </button>
                    <button type="button" aria-pressed={charView === "map"} onClick={() => setCharView("map")}>
                      {t.relations.tabMap}
                    </button>
                  </div>
                )}
                {group.type === "personnage" && group.cards.length > 1 && !relations && (
                  <label className="bible-group-by">
                    <span>{t.bible.groupBy}</span>
                    <select
                      value={groupBy ?? ""}
                      onChange={(e) => {
                        const v = e.currentTarget.value;
                        const { groupBy: _old, ...rest } = prefs;
                        void _old;
                        setPrefs(isCharacterGrouping(v) ? { ...rest, groupBy: v } : rest);
                      }}
                    >
                      <option value="">{t.bible.groupNone}</option>
                      <option value="role">{t.bible.groupRole}</option>
                      <option value="groupe">{t.bible.groupGroup}</option>
                    </select>
                  </label>
                )}
              </div>
              {group.type === "episode" && kind === "scenario" ? (
                <SeriesEpisodes />
              ) : group.type === "personnage" && relations && group.cards.length > 0 ? (
                <div className="bible-entry">
                  <RelationsMap onOpen={openCard} />
                </div>
              ) : group.cards.length === 0 ? (
                <div className="bible-empty-section">
                  <p className="muted">{t.bible.sectionEmpty}</p>
                  <button type="button" className="ghost-button" onClick={() => create(group.type)}>
                    <TypeIcon type={group.type} />
                    {fmt(t.bible.addType, { type: types[group.type].label })}
                  </button>
                </div>
              ) : group.type === "personnage" && groupBy ? (
                groupCharacters(group.cards, groupBy, nodes.map((n) => n.data), edges, lang).map((g) => (
                  <section key={g.key || "-"} className="bible-subgroup" aria-labelledby={`bible-subgroup-${g.key || "none"}`}>
                    <h3 id={`bible-subgroup-${g.key || "none"}`} className="bible-subgroup-title">
                      {g.key ? g.label || t.bible.untitled : groupBy === "role" ? t.bible.noRole : t.bible.noGroup}
                      <span className="toc-count">{g.cards.length + g.also.length}</span>
                    </h3>
                    {g.cards.map((card) => entry(card, group.type))}
                    {g.also.length > 0 && (
                      <p className="bible-subgroup-also">
                        {t.bible.alsoInGroup}{" "}
                        {g.also.map((card, i) => (
                          <span key={card.id}>
                            {i > 0 && ", "}
                            <button type="button" className="link-button" onClick={() => openCard(card.id)}>
                              {card.title.trim() || t.bible.untitled}
                            </button>
                          </span>
                        ))}
                      </p>
                    )}
                  </section>
                ))
              ) : (
                group.cards.map((card) => entry(card, group.type))
              )}
            </div>
          ))}
        </section>
      )}
    </div>
    </div>
  );
}

/** Ligne discrète sous le nom d'un personnage : scènes, répliques, temps de parole (roman : scènes où il est cité). */
function StatsLine({ row, script }: { row: CharacterRow; script: boolean }) {
  const t = useT().charStats;
  const lang = useSettings((s) => s.lang);
  if (row.scenes === 0 && row.lines === 0) return null;
  const n = (v: number) => new Intl.NumberFormat(lang).format(v);
  const scenes = row.scenes === 1 ? t.scenesOne : fmt(t.scenesMany, { n: n(row.scenes) });
  const text = script
    ? fmt(t.ficheScript, {
        scenes,
        lines: row.lines === 1 ? t.linesOne : fmt(t.linesMany, { n: n(row.lines) }),
        share: new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }).format(row.share),
      })
    : fmt(t.ficheText, { scenes });
  return <p className="bible-stats-line">{text}</p>;
}

/** Ligne discrète sous le nom d'un lieu : scènes, et pour un décor pages, intérieur ou extérieur, jour ou nuit. */
function PlaceLine({ row, script }: { row: PlaceRow; script: boolean }) {
  const t = useT();
  const lang = useSettings((s) => s.lang);
  if (row.scenes === 0) return null;
  const n = (v: number) => new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(v);
  const parts = [fmt(t.placeStats.ficheIn, { scenes: row.scenes === 1 ? t.charStats.scenesOne : fmt(t.charStats.scenesMany, { n: n(row.scenes) }) })];
  if (script) {
    if (row.pages) parts.push(fmt(t.placeStats.fichePages, { n: n(row.pages) }));
    parts.push(fmt(t.placeStats.settingCell, { int: n(row.int), ext: n(row.ext) }), fmt(t.placeStats.momentCell, { day: n(row.day), night: n(row.night) }));
  }
  return <p className="bible-stats-line">{parts.join(" · ")}</p>;
}
