// Séquencier (vue Plan d'un projet scénario) : les scènes dans l'ordre du fichier, avec leur
// synopsis, leurs personnages et leur longueur. Deux présentations au choix : en liste ou en fiches.
// Changer l'ordre ici déplace la scène entière dans scenario.fountain.
// La poignée déplace au doigt et au clavier ; la scène entière reste déplaçable à la souris.

import { useReorderMotion } from "../motion";
import { usePlotColor } from "./usePlotColor";
import { SceneStatusPicker } from "./SceneStatusPicker";
import { SceneShareMark } from "./SceneReservation";
import { PovPicker } from "./PovPicker";
import { leafBeats, type PlanBeat } from "../plan";

/** Gabarits proposés à un épisode : « Épisode de série » d'abord. */
const EPISODE_TEMPLATES = ["episode", ...SCREENPLAY_TEMPLATES.filter((k) => k !== "episode")] as const;
import { ReorderHandle } from "./ReorderHandle";
import { MoreMenu } from "./MoreMenu";
import { Fragment, cloneElement, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { SCENE_AT, useCosmos } from "../store";
import { useEpisodeLabel } from "./EpisodePicker";
import { episodeAt, episodeScript, isSeries, seriesMark, withEpisodeTemplate, seriesOf, type Episode, type Season } from "../screenplay/series";
import { isSeries as isSeriesPitch } from "../review/checks";
import { formOf } from "../pitch";
import { useSettings } from "../settings";
import { fmt } from "../i18n";
import { useVocab } from "../vocab";
import { blocks, moveBlock } from "../screenplay/sequence";
import { pagesBetween } from "../screenplay/paginate";
import { eighthsOf } from "../screenplay/eighths";
import { SceneLength } from "./SceneLength";
import { sceneCharacters, sceneSynopsis, setSceneSynopsis, synopsisIsIa } from "../screenplay/scenes";
import { screenplaySceneText } from "./Atelier";
import { matchesCharacter } from "../screenplay/editor/autocomplete";
import { plainText } from "../search";
import { minutesFor, usePagination } from "./usePagination";
import type { Screenplay } from "../screenplay/model";
import type { Pagination } from "../screenplay/paginate";
import { SynopsisField } from "./SynopsisField";
import { describeCount, holdersOf, moveStructurePart, moveStructurePartTo, partLabel, renameStructure, replacedParts, structureOf, type StructurePart } from "../screenplay/structure";
import { REVEAL_SCENE } from "./revealRow";
import { kindRanks, rankLabel, type KindRank } from "../screenplay/structureCases";
import { foldedPartsNow, toggleFoldedPart, useFoldedParts } from "../structureFold";
import { SCREENPLAY_TEMPLATES, applyTemplate, beatOf, currentTemplate, customOf, isScreenplayTemplate, moveToSection, screenplayPlan, sectionLabel } from "../screenplay/template";
import { TemplatePicker } from "./TemplatePicker";
import { ArrangeToggle, PlanHeader } from "./PlanHeader";
import { FriseBoard } from "./Frise";
import { useBeatText } from "./useBeatText";
import { BeatQuestion } from "./StructureTools";
import { StoryCircle } from "./StoryCircle";


/** Téléphone : le plan se lit en liste seulement (les fiches n\u2019y tiennent pas). */
const phoneSq = () => typeof window !== "undefined" && window.matchMedia("(max-width: 720px)").matches;

/**
 * Séquencier. Le texte et sa pagination sont lus ici et la vue n'est montée qu'avec eux (#191) : avant, elle
 * appelait des hooks après un `return null`.
 */
export function Sequencier() {
  // Toute la série : saisons, épisodes et scènes (screenplay/series.ts).
  const screenplay = useCosmos((s) => s.screenplay);
  const pagination = usePagination(true);
  return screenplay && pagination ? <SequencierBody screenplay={screenplay} pagination={pagination} /> : null;
}

function SequencierBody({ screenplay, pagination }: { screenplay: Screenplay; pagination: Pagination }) {
  const { t } = useVocab();
  const sp = t.screenplay;
  const sq = sp.sequencer;
  const lang = useSettings((s) => s.lang);
  const mode = useSettings((s) => s.sequencerMode);
  const pitch = useCosmos((s) => s.pitch);
  const nodes = useCosmos((s) => s.nodes);
  const anyPov = useMemo(() => nodes.some((n) => n.data.type === "scene" && n.data.fiche?.pov), [nodes]);
  const setScreenplay = useCosmos((s) => s.setScreenplay);
  const revealCard = useCosmos((s) => s.revealCard);
  // Aides et nom des gabarits de l'auteur (cosmos.json) : le Fountain n'a que le nom des cases.
  const scriptBeats = useCosmos((s) => s.plan.scriptBeats);
  const episodeLabel = useEpisodeLabel();
  // Saisons et épisodes repliés : un affichage, jamais enregistré.
  const [folded, setFolded] = useState<Set<string>>(() => new Set());

  const list = useMemo(() => (screenplay ? blocks(screenplay.elements) : []), [screenplay]);
  const locked = useCosmos((s) => !!s.revisions.locked);
  const characterCards = useMemo(() => nodes.filter((n) => n.data.type === "personnage"), [nodes]);
  // Scène en cours de glissement : la ref sert au dépôt (lu tout de suite), l'état à l'affichage.
  const draggedRef = useRef<number | null>(null);
  const [dragged, setDraggedState] = useState<number | null>(null);
  const setDragged = (index: number | null) => {
    draggedRef.current = index;
    setDraggedState(index);
  };
  const [over, setOver] = useState<number | null>(null);
  const [announce, setAnnounce] = useState("");
  // La scène dont « Ranger » est ouvert (rang de son en-tête) : un affichage, une seule à la fois (#55).
  const [arranging, setArranging] = useState<number | null>(null);
  // Titres tapés dans « Nouvelle scène… » de chaque case (comme le Plan d'un roman), par rang de la section.
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  // Après un déplacement au clavier, le focus suit la scène.
  const listRef = useRef<HTMLOListElement>(null);
  useReorderMotion(listRef, list.map((b) => b.cardId ?? "").join(" "));
  const refocus = useRef<number | null>(null);
  useEffect(() => {
    if (refocus.current === null) return;
    listRef.current?.querySelector<HTMLButtonElement>(`[data-reorder-index="${refocus.current}"] .reorder-handle`)?.focus();
    refocus.current = null;
  }, [list]);

  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const plural = (n: number, one: string, many: string) =>
    fmt(new Intl.PluralRules(lang).select(n) === "one" ? one : many, { n });

  const move = (from: number, to: number, focusGrip = false) => {
    const elements = moveBlock(screenplay.elements, from, to);
    if (elements === screenplay.elements) return;
    if (focusGrip) refocus.current = to;
    const moved = blocks(elements)[to];
    setAnnounce(fmt(sq.moved, { title: moved.text || sp.untitledScene, n: moved.number ?? 0 }));
    setScreenplay({ ...screenplay, elements }, true);
  };

  // Acte, séquence ou sous-séquence entière (#159) : d'un cran (menu, flèches) ou jusqu'à une ligne (glisser).
  const movePart = (part: StructurePart, title: string, elements: typeof screenplay.elements) => {
    if (elements === screenplay.elements) return;
    setAnnounce(fmt(sq.partMoved, { title }));
    setScreenplay({ ...screenplay, elements }, true);
    // La ligne de la partie a changé de rang : la poignée qui garde le focus est la sienne.
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLButtonElement>(`[data-part="${part.key}"] .reorder-handle`)?.focus());
  };

  // Gabarit : ses cases sont des sections du scénario. Une section écrite par l'auteur garde son texte.
  const template = currentTemplate(screenplay.elements);
  const beatInfo = useBeatText();
  // Cases du gabarit en place, dans l'ordre : le rang d'une case (« Case 3 sur 15 ») au-dessus de son titre.
  const beatKeys = useMemo(() => {
    const plan = screenplayPlan(screenplay.elements);
    // Seules les cases sans sous-case ont un rang (#111).
    return plan.template === "libre" ? [] : leafBeats(plan.template, plan.custom);
  }, [screenplay.elements]);
  // Scènes rangées dans chaque case : une case vide reçoit « Une question » (IA branchée).
  const beatScenes = useMemo(() => screenplayPlan(screenplay.elements).beats, [screenplay.elements]);
  // Série : saisons et épisodes, par identifiant.
  const series = seriesOf(screenplay.elements);
  const seasonById = new Map(series.flatMap((x) => (x.id ? [[x.id, x] as [string, Season]] : [])));
  const episodeById = new Map(series.flatMap((x) => x.episodes.map((e) => [e.id, e] as [string, Episode])));
  const inSeries = isSeries(screenplay);
  // Une série se commence ici dès que le scénario n'est pas un film (format pas encore choisi compris).
  const offerSeries = inSeries || isSeriesPitch(pitch) || formOf("scenario", pitch) !== "film";
  // Actes et séquences écrits dans le texte (#140), repliables (#142, état de l'appareil).
  const parts = useMemo(() => structureOf(screenplay.elements), [screenplay.elements]);
  const partAt = useMemo(() => new Map(parts.map((p) => [p.at, p])), [parts]);
  const foldedParts = useFoldedParts();
  // Une scène à montrer dans un bloc replié (#153 : retour du canevas, recherche) : ce qui la contient se déplie.
  const elementsRef = useRef(screenplay.elements);
  elementsRef.current = screenplay.elements;
  useEffect(() => {
    const onReveal = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id !== "string") return;
      const holders = holdersOf(elementsRef.current, id);
      for (const key of holders.parts) if (foldedPartsNow().has(key)) toggleFoldedPart(key);
      if (holders.series.length > 0)
        setFolded((before) => (holders.series.some((x) => before.has(x)) ? new Set([...before].filter((x) => !holders.series.includes(x))) : before));
    };
    window.addEventListener(REVEAL_SCENE, onReveal);
    return () => window.removeEventListener(REVEAL_SCENE, onReveal);
  }, []);
  const plotColor = usePlotColor();
  const partName = (p: StructurePart) => partLabel(p, sp.preserved);
  // Scène rangée dans une séquence : son bloc a un fond (#142).
  const inSeq = (start: number) => parts.some((p) => p.kind === "seq" && start > p.at && start < p.end);
  const labelOf = (text: string, at?: number) => {
    const part = at !== undefined ? partAt.get(at) : undefined;
    if (part) return partName(part);
    const mark = seriesMark({ type: "section", text });
    if (mark?.kind === "episode" && episodeById.has(mark.id)) return episodeLabel(episodeById.get(mark.id)!);
    if (mark?.kind === "season") return seasonById.get(mark.id)?.title || t.season.seasonUntitled;
    const key = beatOf(text);
    return key && key in t.plan.beats ? t.plan.beats[key as PlanBeat].label : sectionLabel(text);
  };
  // Série : une case porte le nom de son épisode dans « Ranger dans » (chaque épisode a les mêmes cases).
  const sectionLabelAt = (b: (typeof list)[number]) => {
    const label = labelOf(b.text, b.start);
    if (!inSeries || !beatOf(b.text)) return label;
    const ep = episodeAt(screenplay, b.start);
    return ep && episodeById.has(ep) ? `${episodeLabel(episodeById.get(ep)!)} · ${label}` : label;
  };
  const sections = list.flatMap((b, i) => (b.kind === "section" ? [{ index: i, label: sectionLabelAt(b) }] : []));
  // Section de chaque bloc (la dernière placée avant lui), et longueur de chaque section.
  const owner: number[] = [];
  const sectionPages = new Map<number, number>();
  list.forEach((b, i) => {
    owner[i] = b.kind === "section" ? i : (owner[i - 1] ?? -1);
    if (b.kind === "scene" && owner[i] >= 0) sectionPages.set(owner[i], (sectionPages.get(owner[i]) ?? 0) + pagesBetween(pagination, b.start, b.end));
  });
  // Série : gabarit de chaque épisode, lu dans son texte ; « Épisode de série » en tête de la liste.
  const episodeTemplate = (id: string) => currentTemplate(episodeScript(screenplay, id).elements);
  const setEpisodeTemplate = (id: string, value: string) => {
    if (value === "perso") return;
    const next = withEpisodeTemplate(screenplay, id, (script) =>
      applyTemplate(script, isScreenplayTemplate(value) ? value : null, (key) => t.plan.beats[key as PlanBeat].label),
    );
    if (next !== screenplay) setScreenplay(next, true);
  };
  // Gabarit imbriqué (#111) : niveau d'une case (profondeur de sa section, sous l'épisode dans une série) et
  // ensemble (la case de gabarit suivante est plus profonde) ; les sous-cases sont en retrait.
  const nestClass = (start: number): string => {
    const el = screenplay.elements[start];
    if (el?.type !== "section" || !beatOf(el.text)) return "";
    const depthOf = (e: (typeof screenplay.elements)[number]) => (e.type === "section" ? (e.depth ?? 1) : 1);
    const base = inSeries ? 3 : 1;
    const level = Math.max(1, depthOf(el) - base + 1);
    const next = screenplay.elements.slice(start + 1).find((e) => e.type === "section" && !!beatOf(e.text));
    const group = !!next && depthOf(next) > depthOf(el);
    return `${level > 1 ? ` level-${Math.min(3, level)}` : ""}${group ? " is-group" : ""}`;
  };
  // « Nouvelle scène… » au bout de chaque case de gabarit qui reçoit des scènes (pas un ensemble, #111) : après le
  // dernier bloc qui la suit, avant la case, la saison ou l'épisode suivants (une section de l'auteur est enjambée).
  const addAfter = new Map<number, number>();
  list.forEach((b, i) => {
    if (b.kind !== "section" || !beatOf(b.text) || nestClass(b.start).includes("is-group")) return;
    let k = i + 1;
    while (k < list.length && !(list[k].kind === "section" && (beatOf(list[k].text) || seriesMark(screenplay.elements[list[k].start])))) k++;
    addAfter.set(k - 1, i);
  });
  const addScene = (section: number) => {
    const title = (drafts[section] ?? "").trim();
    const key = beatOf(list[section]?.text ?? "");
    if (!title || !key) return;
    useCosmos.getState().addBeatScene(title, key, inSeries ? episodeAt(screenplay, list[section].start) : undefined);
    setDrafts({ ...drafts, [section]: "" });
    setAnnounce(fmt(sq.added, { title, beat: labelOf(list[section].text) }));
  };
  const withAdd = (i: number, row: ReactElement | null) => {
    if (!row) return null;
    const section = addAfter.get(i);
    const tagged = cloneElement(row as ReactElement<{ "data-reorder-index"?: number }>, { "data-reorder-index": i });
    if (section === undefined || hidden.has(section)) return tagged;
    const label = labelOf(list[section].text);
    return (
      <Fragment key={row.key ?? i}>
        {tagged}
        <li className={`sq-add${nestClass(list[section].start)}`}>
          <form
            className="plan-add"
            onSubmit={(e) => {
              e.preventDefault();
              addScene(section);
            }}
          >
            <input
              value={drafts[section] ?? ""}
              placeholder={t.plan.newScene}
              aria-label={fmt(t.plan.newSceneIn, { beat: label })}
              onChange={(e) => setDrafts({ ...drafts, [section]: e.target.value })}
            />
            <button type="submit" disabled={!(drafts[section] ?? "").trim()}>
              {t.plan.add}
            </button>
          </form>
        </li>
      </Fragment>
    );
  };
  // Rang d'une case dans le gabarit de son épisode (« Case 3 sur 6 »), ou dans le gabarit du scénario.
  // Un acte parmi les actes, une séquence parmi les séquences… (kindRanks, lot 17 ter).
  const rankOf = (start: number): KindRank | null => {
    const key = beatOf(screenplay.elements[start]?.text ?? "");
    if (!key) return null;
    if (!inSeries) return kindRanks(screenplay.elements, beatKeys).get(key) ?? null;
    const ep = episodeAt(screenplay, start);
    if (!ep) return null;
    const own = episodeScript(screenplay, ep).elements;
    const plan = screenplayPlan(own);
    const keys = plan.template === "libre" ? [] : leafBeats(plan.template, plan.custom);
    return kindRanks(own, keys).get(key) ?? null;
  };
  // Ce que choisir une autre structure retirerait (#154) : actes et séquences de « Ma structure », dans le
  // scénario ou dans l'épisode ; null si rien.
  const replaceWarning = (elements: typeof screenplay.elements): string | null => {
    const parts = describeCount(replacedParts(elements), t.plan, lang);
    return parts ? fmt(t.plan.replaceAsk, { parts }) : null;
  };
  const setTemplate = (value: string) =>
    setScreenplay(applyTemplate(screenplay, isScreenplayTemplate(value) ? value : null, (key) => t.plan.beats[key as PlanBeat].label), true);
  const moveTo = (from: number, section: number) => {
    const elements = moveToSection(screenplay.elements, from, section);
    if (elements === screenplay.elements) return;
    const title = list[from].text || sp.untitledScene;
    // Elle arrive en dernier dans sa nouvelle section.
    const n = owner.filter((o, i) => o === section && list[i].kind === "scene" && i !== from).length + 1;
    setAnnounce(fmt(t.plan.moved, { title, beat: sections.find((s) => s.index === section)?.label ?? "", n }));
    setScreenplay({ ...screenplay, elements }, true);
  };

  const scenes = list.filter((b) => b.kind === "scene").length;
  const ts = t.season;
  const toggleFold = (id: string) =>
    setFolded((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  // Blocs cachés par une saison ou un épisode replié (jusqu'à la saison, ou l'épisode, suivant).
  const hidden = new Set<number>();
  {
    let season: string | null = null;
    let episode: string | null = null;
    list.forEach((b, i) => {
      const mark = b.kind === "section" ? seriesMark(screenplay.elements[b.start]) : null;
      if (mark?.kind === "season") {
        season = folded.has(mark.id) ? mark.id : null;
        episode = null;
        return;
      }
      if (season) return void hidden.add(i);
      if (mark?.kind === "episode") {
        episode = folded.has(mark.id) ? mark.id : null;
        return;
      }
      if (episode) hidden.add(i);
    });
    // Acte ou séquence replié : ce qu'il contient se cache, sa ligne reste.
    for (const p of parts) {
      if (!foldedParts.has(p.key)) continue;
      list.forEach((b, i) => {
        if (b.start > p.at && b.start < p.end) hidden.add(i);
      });
    }
  }
  const cards = !phoneSq() && mode === "cards";
  // Frise (#173) : la troisième présentation, jamais au téléphone.
  const asFrise = !phoneSq() && mode === "timeline";

  return (
    <div className="sequencer" data-native-reorder>
      <div className={`sq-inner${cards ? " is-cards" : ""}${asFrise ? " is-frise" : ""}`}>
        {/* Même en-tête que le Plan d'un roman (#55) : seuls le vocabulaire et les actions changent. */}
        <PlanHeader
          title={sq.title}
          modeAria={sq.modeAria}
          actions={
            <>
              <button type="button" className="ghost-button plan-organize" title={t.organize.hint} onClick={() => useCosmos.getState().organizeCanvas()}>
                {t.organize.button}
              </button>
              {offerSeries && (
                <div className="sq-series-add">
                  <button type="button" className="ghost-button" onClick={() => useCosmos.getState().addSeriesEpisode()}>
                    + {ts.newEpisode}
                  </button>
                  {inSeries && (
                    <button type="button" className="ghost-button" onClick={() => useCosmos.getState().addSeriesSeason()}>
                      + {ts.newSeason}
                    </button>
                  )}
                </div>
              )}
            </>
          }
          total={
            pagination.pages > 0 && (
              <p className="sq-total">
                <strong>{fmt(sp.minutes, { n: minutesFor(pagination.pages) })}</strong> ·{" "}
                {plural(pagination.pages, sp.pagesOne, sp.pagesMany)}
              </p>
            )
          }
          template={!inSeries && <TemplatePicker value={template} options={SCREENPLAY_TEMPLATES} allowNone custom={template === "perso" ? customOf(screenplay.elements, scriptBeats) : undefined} onBuiltin={(key) => setTemplate(key ?? "")} replaceWarning={replaceWarning(screenplay.elements)} />}
          about={template && !inSeries ? t.plan.templateAbout[template] : undefined}
        />
        {asFrise ? (
          <FriseBoard mode="plan" />
        ) : (
          <>
        {scenes === 0 ? <p className="sp-empty">{sq.empty}</p> : inSeries ? <p className="sp-empty">{ts.hint}</p> : scenes > 1 && <p className="sp-empty">{sq.hint}</p>}
        {template && !inSeries && <p className="sp-empty">{sq.templateHint}</p>}
        {template === "cercleHarmon" && (
          <StoryCircle
            counts={Object.fromEntries(Object.entries(screenplayPlan(screenplay.elements).beats).map(([k, ids]) => [k, ids.length]))}
            onPick={(key) => listRef.current?.querySelector(`[data-beat="${key}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          />
        )}

        <ol className={`sq-list${cards ? " is-cards" : ""}`} ref={listRef} data-reorder-list aria-label={sq.listAria}>
          {/* Série : des scènes écrites avant le premier épisode. */}
          {inSeries && list[0]?.kind === "scene" && (
            <li className="sq-section sq-outside">
              <span className="sq-section-name">
                <span className="beat-title">{ts.outside}</span>
              </span>
            </li>
          )}
          {list.map((block, i) => withAdd(i, (() => {
            if (hidden.has(i)) return null;
            const dropClass = over === i && dragged !== null && dragged !== i ? " is-over" : "";
            const drop = {
              onDragOver: (e: React.DragEvent) => {
                if (draggedRef.current === null) return;
                e.preventDefault();
                setOver(i);
              },
              onDrop: (e: React.DragEvent) => {
                e.preventDefault();
                if (draggedRef.current !== null) move(draggedRef.current, i);
                setDragged(null);
                setOver(null);
              },
            };

            const mark = block.kind === "section" ? seriesMark(screenplay.elements[block.start]) : null;
            if (mark) {
              const season = mark.kind === "season" ? seasonById.get(mark.id) : undefined;
              const episode = mark.kind === "episode" ? episodeById.get(mark.id) : undefined;
              if (!season && !episode) return null;
              const title = season ? season.title || ts.seasonUntitled : episodeLabel(episode!);
              const open = !folded.has(mark.id);
              const pages = season ? pagesBetween(pagination, season.at + 1, season.end) : pagesBetween(pagination, episode!.start, episode!.end);
              const s = useCosmos.getState;
              return (
                <li key={`${mark.kind}-${mark.id}`} className={`sq-section sq-${mark.kind}${dropClass}`} data-series={mark.id} {...drop}>
                  <button type="button" className="icon-button sq-fold" aria-expanded={open} aria-label={fmt(open ? ts.fold : ts.unfold, { title })} onClick={() => toggleFold(mark.id)}>
                    <span className={`disclosure${open ? " is-open" : ""}`} aria-hidden="true" />
                  </button>
                  <span className="sq-section-name">
                    {episode && <span className="beat-rank">{fmt(ts.episodeNumber, { n: episode.number })}</span>}
                    <input
                      key={`${mark.id}:${season?.title ?? episode?.title}`}
                      className="sq-series-title beat-title"
                      defaultValue={season?.title ?? episode?.title}
                      placeholder={season ? ts.seasonUntitled : ts.untitled}
                      aria-label={season ? ts.seasonTitleAria : fmt(ts.episodeTitleAria, { n: episode!.number })}
                      onBlur={(e) => s().renameSeriesPart(mark.id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      }}
                    />
                    {episode && (
                      <SynopsisField value={episode.synopsis} scene={title} onSave={(text) => s().setEpisodeSynopsis(mark.id, text)} />
                    )}
                    {/* Gabarit de cet épisode seul : ses cases se posent dans son texte (lot 3). */}
                    {episode && (
                      <TemplatePicker
                        className="sq-episode-template"
                        label={ts.templateOf}
                        episode={episode.id}
                        value={episodeTemplate(episode.id)}
                        options={EPISODE_TEMPLATES}
                        allowNone
                        custom={episodeTemplate(episode.id) === "perso" ? customOf(episodeScript(screenplay, episode.id).elements, scriptBeats) : undefined}
                        onBuiltin={(key) => setEpisodeTemplate(episode.id, key ?? "")}
                        replaceWarning={replaceWarning(episodeScript(screenplay, episode.id).elements)}
                      />
                    )}
                  </span>
                  {pages > 0 && (
                    <span className="sq-section-length">
                      {fmt(sp.lengthShort, { n: number.format(pages) })}
                      {pages >= 0.5 && <> · {fmt(sp.minutes, { n: minutesFor(pages) })}</>}
                    </span>
                  )}
                  <MoreMenu
                    label={fmt(ts.menuFor, { title })}
                    items={[
                      episode && {
                        label: ts.write,
                        onSelect: () => {
                          s().openEpisode(mark.id);
                          s().setView("manuscrit");
                        },
                      },
                      season && { label: ts.newEpisodeIn, onSelect: () => s().addSeriesEpisode(mark.id) },
                      { label: ts.moveUp, onSelect: () => s().moveSeriesPart(mark.id, -1) },
                      { label: ts.moveDown, onSelect: () => s().moveSeriesPart(mark.id, 1) },
                      {
                        label: season ? ts.removeSeason : ts.removeEpisode,
                        danger: true,
                        onSelect: () => {
                          s().removeSeriesPart(mark.id);
                          setAnnounce(fmt(ts.removed, { title }));
                        },
                      },
                    ]}
                  />
                </li>
              );
            }

            // Acte ou séquence (#140, #142) : un bloc repliable, son titre modifiable sur place.
            const part = block.kind === "section" ? partAt.get(block.start) : undefined;
            if (part) {
              const open = !foldedParts.has(part.key);
              const name = partName(part);
              const pages = pagesBetween(pagination, part.at + 1, part.end);
              const kindLabel = part.kind === "act" ? sp.preserved.act : part.kind === "sub" ? sp.preserved.sub : sp.preserved.seq;
              // #148 : un acte ou une séquence est aussi une case de la structure, et se montre comme elle.
              const caseKey = beatOf(block.text);
              const rank = caseKey ? rankOf(block.start) : null;
              const kicker = rank ? fmt(rankLabel(t.plan, rank.kind), { n: rank.n, total: rank.total }) : `${kindLabel} ${part.number}`;
              return (
                <li
                  key={`part-${part.key}`}
                  className={`sq-section sq-part${caseKey ? ` is-beat${inSeries ? " in-episode" : ""}${nestClass(block.start)}` : ` sq-${part.kind}`}${dropClass}`}
                  data-part={part.key}
                  data-beat={caseKey ?? undefined}
                  {...drop}
                >
                  <ReorderHandle index={i} count={list.length}
                    label={fmt(t.controls.reorder, { label: name })}
                    canStep={{
                      up: moveStructurePart(screenplay.elements, part.at, -1) !== screenplay.elements,
                      down: moveStructurePart(screenplay.elements, part.at, 1) !== screenplay.elements,
                    }}
                    moveLabels={{ up: fmt(sq.partMoveUp, { title: name }), down: fmt(sq.partMoveDown, { title: name }) }}
                    onStep={(way) => movePart(part, name, moveStructurePart(screenplay.elements, part.at, way === "up" ? -1 : 1))}
                    onMove={(_, to) => movePart(part, name, moveStructurePartTo(screenplay.elements, part.at, list[to]?.start ?? part.at))} />
                  <button type="button" className="icon-button sq-fold" aria-expanded={open} aria-label={fmt(open ? ts.fold : ts.unfold, { title: name })} onClick={() => toggleFoldedPart(part.key)}>
                    <span className={`disclosure${open ? " is-open" : ""}`} aria-hidden="true" />
                  </button>
                  <span className="sq-section-name">
                    <span className="beat-rank">{kicker}</span>
                    <input
                      key={`${part.key}:${part.title}`}
                      className="sq-series-title beat-title"
                      defaultValue={part.title}
                      placeholder={`${kindLabel} ${part.number}`}
                      aria-label={fmt(sq.partTitleAria, { kind: kindLabel, n: part.number })}
                      onBlur={(e) => {
                        const elements = renameStructure(screenplay.elements, part.at, e.target.value);
                        if (elements !== screenplay.elements) setScreenplay({ ...screenplay, elements }, true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      }}
                    />
                  </span>
                  <span className="sq-section-length">
                    {plural(part.scenes.length, sq.partScenesOne, sq.partScenesMany)}
                    {pages > 0 && <> · {fmt(sp.lengthShort, { n: number.format(pages) })}</>}
                  </span>
                </li>
              );
            }
            if (block.kind === "section") {
              return (
                <li key={`section-${block.start}`} className={`sq-section${beatOf(block.text) ? " is-beat" : ""}${inSeries && beatOf(block.text) ? " in-episode" : ""}${nestClass(block.start)}${dropClass}`} data-beat={beatOf(block.text) ?? undefined} {...drop}>
                  <span className="sq-section-name">
                    {rankOf(block.start) && <span className="beat-rank">{fmt(rankLabel(t.plan, rankOf(block.start)!.kind), { n: rankOf(block.start)!.n, total: rankOf(block.start)!.total })}</span>}
                    <span className="beat-title">{labelOf(block.text)}</span>
                    {/* Case d'un gabarit : ce qu'on y met, en une ligne. */}
                    {beatOf(block.text) && beatInfo(beatOf(block.text)!).hint && <span className="sq-section-hint">{beatInfo(beatOf(block.text)!).hint}</span>}
                  </span>
                  {!inSeries && beatKeys.includes(beatOf(block.text) ?? "") && !beatScenes[beatOf(block.text)!]?.length && <BeatQuestion beatKey={beatOf(block.text)!} />}
                  {(sectionPages.get(i) ?? 0) > 0 && (
                    <span className="sq-section-length">
                      {fmt(sp.lengthShort, { n: number.format(sectionPages.get(i)!) })}
                      {sectionPages.get(i)! >= 0.5 && <> · {fmt(sp.minutes, { n: minutesFor(sectionPages.get(i)!) })}</>}
                    </span>
                  )}
                </li>
              );
            }

            // Scène omise (#46) : « OMIS », sa place et son numéro, rien d'autre (son texte est à la corbeille).
            if (block.omitted) {
              return (
                <li key={`omitted-${block.start}`} className={`sq-scene is-omitted${dropClass}`} {...drop}>
                  <div className="sq-body">
                    <div className="is-slugline sq-title" aria-label={fmt(sp.omittedAria, { n: screenplay.elements[block.start]?.sceneNumber ?? String(block.number) })}>
                      {block.number}. {block.text}
                    </div>
                  </div>
                </li>
              );
            }

            const title = block.text || sp.untitledScene;
            const card = block.cardId ? nodes.find((n) => n.id === block.cardId)?.data : undefined;
            const synopsis = sceneSynopsis(screenplay.elements, block.start);
            // Sans synopsis, le texte de la carte en tient lieu (plus discret : il n'est pas dans le scénario).
            const cardText = !synopsis && card?.html ? plainText(card.html) : "";
            const speakers = sceneCharacters(screenplay.elements, { index: block.start, end: block.end });
            const pages = pagesBetween(pagination, block.start, block.end);

            return (
              <li
                key={`scene-${block.start}`}
                data-scene={block.cardId || undefined}
                data-flip={block.cardId || undefined}
                className={`sq-scene${dragged === i ? " is-dragged" : ""}${inSeq(block.start) ? " in-seq" : ""}${dropClass}${plotColor(block.cardId).className}`}
                style={plotColor(block.cardId).style}
                title={plotColor(block.cardId).label}
                draggable
                onDragStart={(e) => {
                  // Pas en tirant dans le champ du synopsis : on y sélectionne du texte.
                  if ((e.target as HTMLElement).closest("textarea")) return e.preventDefault();
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", title);
                  setDragged(i);
                }}
                onDragEnd={() => {
                  setDragged(null);
                  setOver(null);
                }}
                {...drop}
              >
                {plotColor(block.cardId).label && <span className="sr-only">{plotColor(block.cardId).label}</span>}
                <div className="sq-moves">
                  <ReorderHandle index={i} count={list.length}
                    label={fmt(t.controls.reorder, { label: title })}
                    moveLabels={{ up: fmt(sq.moveUp, { title }), down: fmt(sq.moveDown, { title }) }}
                    onMove={(from, to) => move(from, to, true)} />
                </div>
                <div className="sq-body">
                  <div className="is-slugline sq-title">
                    {block.number}. {title}
                  </div>
                  <SynopsisField
                    value={synopsis}
                    scene={title}
                    onSave={(text) => setScreenplay({ ...screenplay, elements: setSceneSynopsis(screenplay.elements, block.start, text) }, true)}
                    ia={synopsisIsIa(screenplay.elements, block.start)}
                    atelier={card ? { sceneId: card.id, text: screenplaySceneText(block.start) } : undefined}
                  />
                  {cardText && <p className="sq-desc">{cardText.length > 140 ? `${cardText.slice(0, 140)}…` : cardText}</p>}
                  {card && (
                    <div className="scene-pills">
                      <SceneStatusPicker card={card} />
                      {/* Scénario : le point de vue n'apparaît ici que dès qu'une scène du projet en a un. */}
                      {anyPov && <PovPicker card={card} />}
                      <SceneShareMark id={card.id} />
                    </div>
                  )}
                  {speakers.length > 0 && (
                    <ul className="sq-speakers" aria-label={sq.charactersAria}>
                      {speakers.map((speaker) => {
                        const known = characterCards.find((n) => matchesCharacter(n.data.title, speaker.name));
                        return (
                          <li key={speaker.name}>
                            {known ? (
                              <button
                                type="button"
                                className="chip"
                                title={fmt(sq.showCharacter, { name: known.data.title })}
                                onClick={() => revealCard(known.id)}
                              >
                                {speaker.name}
                              </button>
                            ) : (
                              <span className="chip is-plain">{speaker.name}</span>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
                {sections.length > 0 && arranging === block.start && (
                  <label className="plan-to">
                    <span className="sr-only">{fmt(t.plan.moveTo, { title })}</span>
                    <span aria-hidden="true">{t.plan.moveToShort}</span>
                    <select value={owner[i]} onChange={(e) => moveTo(i, Number(e.target.value))}>
                      {owner[i] < 0 && <option value={-1}>{sq.noSection}</option>}
                      {sections.map((s) => (
                        <option key={s.index} value={s.index}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="sq-length">
                  {/* Huitièmes de page, l'unité des scénaristes (#44) ; les sections gardent leurs décimales. */}
                  <div>
                    <SceneLength eighths={eighthsOf(pages)} />
                  </div>
                  {/* Sous la demi-page, une durée arrondie à la minute ne voudrait rien dire. */}
                  {pages >= 0.5 && <div>{fmt(sp.minutes, { n: minutesFor(pages) })}</div>}
                </div>
                {/* Écrire la scène ; voir sa carte et la corbeille dans un menu (1.11.1). */}
                <div className="sq-go">
                  {sections.length > 0 && <ArrangeToggle open={arranging === block.start} title={title} onToggle={() => setArranging(arranging === block.start ? null : block.start)} />}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={fmt(sq.openText, { title })}
                    title={fmt(sq.openText, { title })}
                    onClick={() => useCosmos.getState().openInManuscript(block.cardId ?? `${SCENE_AT}${block.start}`)}
                  >
                    <span aria-hidden="true">✎</span>
                  </button>
                  <MoreMenu
                    label={fmt(t.app.moreActionsFor, { title })}
                    items={[
                      !!block.cardId && { label: t.bible.seeOnCanvas, title: fmt(sq.show, { title }), onSelect: () => revealCard(block.cardId!) },
                      !!block.cardId && !!useCosmos.getState().nextMergeable(block.cardId) && { label: t.merge.menuShort, onSelect: () => useCosmos.getState().mergeWithNext(block.cardId!) },
                      // Pages verrouillées (#46) : « OMIS » garde la place et le numéro.
                      locked && { label: sp.omitScene, title: sp.omitSceneHint, danger: true, onSelect: () => useCosmos.getState().omitScreenplayScene(block.start) },
                      { label: t.trash.remove, title: fmt(t.trash.removeAria, { title }), danger: true, onSelect: () => useCosmos.getState().trashScreenplayScene(block.start) },
                    ]}
                  />
                </div>
              </li>
            );
          })()))}
        </ol>
          </>
        )}
        <div className="sr-only" aria-live="polite">
          {announce}
        </div>
      </div>
    </div>
  );
}
