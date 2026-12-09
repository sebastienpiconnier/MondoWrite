// Images de référence générées (1.10.0), en mode Atelier seulement (ai/imageGen.ts) :
// - `useImageGen` : l'Atelier est actif et le service branché génère des images ;
// - `ImageGenButton` : « Générer une image » (fenêtre Photos, galerie d'une fiche) ;
// - `ImageGenUnavailable` : la phrase qui dit que ce service n'en génère pas ;
// - `ImageGenPanel` : description préremplie (sans noms propres), nombre d'images, « Générer », « Annuler »,
//   images proposées et « Garder » (rien n'entre sans ce clic) ;
// - `ImageModelField` : modèle d'image dans les Réglages (réglage de l'appareil, facultatif) ;
// - `IaImageBadge` : repère « IA » d'une image générée gardée (galerie) ; `IaImageStats` : leur nombre (Statistiques).

import { useEffect, useMemo, useRef, useState } from "react";
import { useCosmos } from "../store";
import { aiConfig, useSettings } from "../settings";
import { fmt, useT } from "../i18n";
import { AiError, aiErrorText, isReady, type AiProvider } from "../ai/providers";
import type { CardData } from "../types";
import { storage } from "../storage";
import type { ScreenplayElement } from "../screenplay/model";
import { plainText } from "../search";
import { KDP_TRIMS } from "../export/printOptions";
import { imageForAi } from "../ai/image";
import { listScenes, sceneSynopsis, synopsisEnd } from "../screenplay/scenes";
import {
  IMAGE_MAX,
  GENRE_STYLES,
  IMAGE_MODEL_CHOICES,
  REFERENCE_MAX,
  canGenerateImages,
  canSizeFreely,
  castDescription,
  PRINT_COVER_DPI,
  printCoverSize,
  coverGenre,
  decodeBase64,
  describeCard,
  describeCover,
  sceneCast,
  sniffImage,
  generateImages,
  iaImageCount,
  iaImagesOf,
  imageModelChoice,
  imageModelOf,
  imagePrompt,
  properNames,
  readIaImageSource,
  stripNames,
  styleOptions,
  subjectOf,
  type CoverGenre,
  type GeneratedImage,
  type ImageModelChoice,
  type ReferenceImage,
} from "../ai/imageGen";
import { CUSTOM_STYLE_MAX, STYLE_CHOICES, cleanCustomStyle, sameImageStyle, type ImageStyleSetting, type StyleChoice } from "../imageStyle";

/** L'Atelier est actif pour ce projet (IA prête), et le service génère-t-il des images ? */
export function useImageGen() {
  const mode = useCosmos((s) => s.aiMode);
  const ai = useSettings((s) => s.ai);
  const config = useMemo(() => aiConfig(ai), [ai]);
  const atelier = mode === "atelier" && isReady(config);
  const provider = config?.provider ?? null;
  return { atelier, provider, ready: atelier && canGenerateImages(provider), config, model: canGenerateImages(provider) ? imageModelOf(provider, ai.imageModels?.[provider]) : "" };
}

/** « Ollama ne génère pas d'images… » : la fonction est absente pour ce service. */
export function ImageGenUnavailable({ provider }: { provider: AiProvider | null }) {
  const t = useT();
  if (!provider || canGenerateImages(provider)) return null;
  return <p className="settings-hint image-gen-unavailable">{fmt(t.imageGen.unavailable, { service: t.ai.providers[provider] ?? provider })}</p>;
}

/** Bouton « Générer une image » pour une cible de la fenêtre Photos (rien si l'Atelier ou le service ne le permet pas). */
export function ImageGenButton({ target, className = "ghost-button", onOpen }: { target: NonNullable<ReturnType<typeof useCosmos.getState>["photoTarget"]>; className?: string; onOpen?: () => void }) {
  const t = useT();
  const { ready } = useImageGen();
  if (!ready) return null;
  return (
    <button type="button" className={`${className} image-gen-button`} onClick={() => (onOpen ? onOpen() : useCosmos.getState().openImageGen(target))}>
      <span aria-hidden="true">✦</span> {t.imageGen.generate}
    </button>
  );
}

type ImageGenTexts = ReturnType<typeof useT>["imageGen"];

/** Genre reconnu dans la couverture de la Bible (pastilles Genre puis Ton), pour « Selon le genre ». */
export function useProjectGenre(): CoverGenre | null {
  const pitchGenre = useCosmos((s) => s.pitch.genre);
  const pitchTone = useCosmos((s) => s.pitch.ton);
  return useMemo(() => coverGenre(pitchGenre, pitchTone), [pitchGenre, pitchTone]);
}

/** Libellé d'un choix de style dans la liste (« Aquarelle (conseillé) », « Selon le genre : Peinture numérique »). */
function choiceLabel(id: StyleChoice, genre: CoverGenre | null, g: ImageGenTexts): string {
  if (id === "auto") return genre ? fmt(g.styleAuto, { style: g.styles[GENRE_STYLES[genre][0]] }) : g.styleAutoNone;
  if (id === "none") return g.styleFree;
  if (id === "custom") return g.styleCustom;
  return genre && GENRE_STYLES[genre].includes(id) ? fmt(g.styleRecommended, { style: g.styles[id] }) : g.styles[id];
}

/** Nom court d'un réglage de style, pour une phrase (« Style du projet : Aquarelle »). */
export function styleName(s: ImageStyleSetting, genre: CoverGenre | null, g: ImageGenTexts): string {
  if (s.style === "custom") return cleanCustomStyle(s.custom) || g.styleFree;
  if (s.style === "auto" || s.style === "none") return choiceLabel(s.style, genre, g);
  return g.styles[s.style];
}

/**
 * Choix du style d'image (#207 à #209) : liste des styles, et pour « Personnalisé » la consigne de l'auteur.
 * Sert à la fenêtre de génération (pour une image) et aux Réglages › Ce projet (pour tout le projet).
 */
export function ImageStyleField({ id, value, genre, disabled, describedBy, label, onChange }: { id: string; value: ImageStyleSetting; genre: CoverGenre | null; disabled?: boolean; describedBy?: string; label?: string; onChange: (next: ImageStyleSetting) => void }) {
  const g = useT().imageGen;
  return (
    <>
      <label htmlFor={id}>{label ?? g.styleLabel}</label>
      <select id={id} value={value.style} disabled={disabled} aria-describedby={describedBy} onChange={(e) => onChange({ ...value, style: e.target.value as StyleChoice })}>
        {STYLE_CHOICES.map((choice) => (
          <option key={choice} value={choice}>
            {choiceLabel(choice, genre, g)}
          </option>
        ))}
      </select>
      {value.style === "custom" && (
        <div className="image-gen-custom">
          <label htmlFor={`${id}-custom`}>{g.customLabel}</label>
          <input
            id={`${id}-custom`}
            type="text"
            value={value.custom}
            maxLength={CUSTOM_STYLE_MAX}
            disabled={disabled}
            placeholder={g.customPlaceholder}
            aria-describedby={`${id}-custom-hint`}
            onChange={(e) => onChange({ ...value, custom: e.target.value })}
          />
          <p className="settings-hint" id={`${id}-custom-hint`}>
            {fmt(g.customHint, { n: CUSTOM_STYLE_MAX })}
          </p>
        </div>
      )}
    </>
  );
}

interface Proposal {
  image: GeneratedImage;
  url: string;
  size?: { w: number; h: number };
}

/** Panneau de génération, dans la fenêtre Photos. */
export function ImageGenPanel({ onBack }: { onBack: () => void }) {
  const t = useT();
  const g = t.imageGen;
  const { ready, config, model } = useImageGen();
  const target = useCosmos((s) => s.photoTarget);
  const card = useCosmos((s) => (target && "id" in target ? s.nodes.find((n) => n.id === target.id)?.data : undefined));
  const nodes = useCosmos((s) => s.nodes);
  const cover = target?.kind === "cover";
  const profile = useSettings((s) => s.profile);
  // Noms propres connus : cartes du projet et nom de l'auteur (une personne réelle). Jamais envoyés.
  const names = useMemo(
    () => properNames(nodes.map((n) => n.data), [`${profile.firstName} ${profile.lastName}`, profile.penName].map((s) => s.trim()).filter(Boolean)),
    [nodes, profile],
  );
  const subject = cover ? "cover" : subjectOf(card?.type ?? "image");
  const labels = useMemo<Record<string, string>>(() => ({ ...t.fiche.fields, ...t.character.fields, ...t.pitch.fields, themes: t.pitch.themes }), [t]);
  // Scène illustrée (#52) : son synopsis et le début de son texte, et les personnages qu'on peut y montrer.
  const scene = useMemo(() => (card?.type === "scene" ? sceneSource(card) : null), [card]);
  const cast = useMemo(() => {
    if (!card || card.type !== "scene" || !scene) return [];
    const s = useCosmos.getState();
    return sceneCast(card, nodes.map((n) => n.data), s.edges, scene);
  }, [card, scene, nodes]);
  const [picked, setPicked] = useState<string[]>(() => cast.filter((c) => c.image).slice(0, REFERENCE_MAX).map((c) => c.id));
  const [writeTitle, setWriteTitle] = useState(false);
  // Couverture : nom signé du profil (nom de plume, sinon prénom et nom), style, place laissée au texte.
  const author = useSettings((s) => s.author).trim();
  const [writeAuthor, setWriteAuthor] = useState(false);
  const [space, setSpace] = useState(true);
  // Couverture pour le web (1024 × 1536) ou pour l'impression (taille du livre broché à 300 DPI), si le modèle le permet.
  const [use, setUse] = useState<"web" | "print">("web");
  const [notice, setNotice] = useState("");
  const trimId = useCosmos((s) => s.print.trim);
  const printSize = useMemo(() => printCoverSize(KDP_TRIMS[trimId]), [trimId]);
  const sizable = cover && !!config && canSizeFreely(config.provider, model);
  // Style (#207 à #209) : celui du projet par défaut, changeable pour cette image seulement.
  const projectStyle = useCosmos((s) => s.imageStyle);
  const [style, setStyle] = useState<ImageStyleSetting>(() => useCosmos.getState().imageStyle);
  const genre = useProjectGenre();
  const [description, setDescription] = useState(() => {
    if (cover) {
      const s = useCosmos.getState();
      const themes = s.nodes.filter((n) => n.data.type === "theme").map((n) => n.data.title);
      return stripNames(describeCover(s.pitch, themes, labels, g.fieldSep), names);
    }
    return card ? stripNames(describeCard(card, labels, g.fieldSep, scene ?? undefined), names) : "";
  });
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState<"" | "generate" | "keep">("");
  const [error, setError] = useState("");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const abort = useRef<AbortController | null>(null);
  const urls = useRef<string[]>([]);
  // Les adresses blob: des images proposées sont rendues quand la fenêtre se ferme, et la requête arrêtée.
  useEffect(
    () => () => {
      abort.current?.abort();
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const clear = () => {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
    setProposals([]);
  };

  const run = async () => {
    if (!ready || !config || busy) return;
    if (!description.trim()) {
      setError(g.noDescription);
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setBusy("generate");
    setError("");
    setNotice("");
    clear();
    try {
      // Personnages cochés : leur description (jamais leur nom), et leur portrait réduit comme image de référence.
      const chosen = cast.filter((c) => picked.includes(c.id));
      const refs: ReferenceImage[] = [];
      const members = [];
      for (const c of chosen) {
        const ref = c.image && refs.length < REFERENCE_MAX ? await referenceOf(c.image) : null;
        if (ref) refs.push(ref);
        members.push({ description: castDescription(c, labels, g.fieldSep), reference: !!ref });
      }
      const title = cover && writeTitle ? useCosmos.getState().title.trim() : "";
      const signed = cover && writeAuthor ? author : "";
      const prompt = imagePrompt(subject, description, names, { cast: members, ...styleOptions(style.style, style.custom, genre), ...(cover ? { title, author: signed, space } : {}) });
      const forPrint = sizable && use === "print";
      let images;
      try {
        images = await generateImages(config, model, prompt, count, subject, controller.signal, refs, forPrint ? `${printSize.width}x${printSize.height}` : undefined);
      } catch (err) {
        // Taille refusée (400) : on refait en 1024 × 1536, l'agrandisseur reste possible.
        if (!forPrint || !(err instanceof AiError && err.code === "model")) throw err;
        images = await generateImages(config, model, prompt, count, subject, controller.signal, refs);
        setNotice(g.printRefused);
      }
      const next = images.map((image) => {
        const url = URL.createObjectURL(new Blob([image.data as BlobPart], { type: image.mime }));
        urls.current.push(url);
        return { image, url };
      });
      setProposals(next);
    } catch (err) {
      console.error(err);
      if (!(err instanceof AiError && err.code === "cancelled")) setError(aiErrorText(err, { ...t.ai.errors, model: g.modelError }));
    } finally {
      setBusy("");
      if (abort.current === controller) abort.current = null;
    }
  };

  const keep = async (p: Proposal) => {
    if (busy || !config) return;
    setBusy("keep");
    setError("");
    const detail = p.size ? fmt(g.size, { w: p.size.w, h: p.size.h }) : "";
    const ok = await useCosmos.getState().keepGeneratedImage(p.image, { provider: config.provider, model, detail, title: description.split("\n")[0] });
    setBusy("");
    if (ok) useCosmos.getState().setDialog(null);
    else setError(g.saveFailed);
  };

  if (!ready) return null;
  return (
    <div className="image-gen">
      <p className="settings-hint">{g.generateHint}</p>
      <form
        className="image-gen-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <label htmlFor="image-gen-description">{g.descriptionLabel}</label>
        <textarea
          id="image-gen-description"
          rows={5}
          value={description}
          placeholder={g.descriptionPlaceholder}
          aria-describedby="image-gen-description-hint"
          onChange={(e) => setDescription(e.target.value)}
          onKeyDown={(e) => {
            // Cmd/Ctrl + Entrée lance la génération (Entrée seule va à la ligne).
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void run();
            }
          }}
        />
        <p className="settings-hint" id="image-gen-description-hint">
          {g.descriptionHint}
        </p>
        <div className="image-gen-style">
          <ImageStyleField id="image-gen-style" value={style} genre={genre} disabled={busy !== ""} describedBy="image-gen-style-tip" onChange={setStyle} />
          <p className="settings-hint" id="image-gen-style-tip">
            {cover ? (
              <>
                {genre ? g.genreTips[genre] : g.genreTipNone} {g.thumbnailTip}
              </>
            ) : (
              g.styleKeepTip
            )}
          </p>
          {!sameImageStyle(style, projectStyle) && (
            <p className="image-gen-project-style">
              <span>{fmt(g.projectStyle, { style: styleName(projectStyle, genre, g) })}</span>{" "}
              <button type="button" className="ghost-button" disabled={busy !== ""} onClick={() => useCosmos.getState().setImageStyle(style)}>
                {g.useForProject}
              </button>
            </p>
          )}
        </div>
        {cover && (
          <>
            {sizable && (
              <fieldset className="image-gen-use">
                <legend>{g.useLabel}</legend>
                <label className="spdf-choice">
                  <input type="radio" name="image-gen-use" checked={use === "web"} disabled={busy !== ""} onChange={() => setUse("web")} />
                  <span>{fmt(g.useWeb, { w: 1024, h: 1536 })}</span>
                </label>
                <label className="spdf-choice">
                  <input type="radio" name="image-gen-use" checked={use === "print"} disabled={busy !== ""} onChange={() => setUse("print")} />
                  <span>{fmt(g.usePrint, { w: printSize.width, h: printSize.height, trim: KDP_TRIMS[trimId].mm })}</span>
                </label>
                <p className="settings-hint">
                  {g.usePrintHint}
                  {use === "print" && printSize.dpi < PRINT_COVER_DPI && <> {fmt(g.usePrintDpi, { dpi: printSize.dpi })}</>}
                </p>
              </fieldset>
            )}
            <label className="spdf-choice image-gen-title">
              <input type="checkbox" checked={writeTitle} onChange={(e) => setWriteTitle(e.target.checked)} />
              <span>
                {g.writeTitle}
                <span className="settings-hint">{g.writeTitleHint}</span>
              </span>
            </label>
            <label className="spdf-choice image-gen-title">
              <input type="checkbox" checked={writeAuthor && !!author} disabled={!author} onChange={(e) => setWriteAuthor(e.target.checked)} />
              <span>
                {g.writeAuthor}
                <span className="settings-hint">{author ? fmt(g.writeAuthorHint, { name: author }) : g.writeAuthorNoProfile}</span>
              </span>
            </label>
            {!(writeTitle && writeAuthor && author) && (
              <label className="spdf-choice image-gen-title">
                <input type="checkbox" checked={space} onChange={(e) => setSpace(e.target.checked)} />
                <span>
                  {g.leaveSpace}
                  <span className="settings-hint">{g.leaveSpaceHint}</span>
                </span>
              </label>
            )}
          </>
        )}
        {cast.length > 0 && (
          <fieldset className="image-gen-cast">
            <legend>{g.castLabel}</legend>
            <p className="settings-hint">{fmt(g.castHint, { n: REFERENCE_MAX })}</p>
            {cast.map((c) => (
              <label key={c.id} className="spdf-choice">
                <input
                  type="checkbox"
                  checked={picked.includes(c.id)}
                  disabled={busy !== ""}
                  onChange={(e) => setPicked((list) => (e.target.checked ? [...list, c.id] : list.filter((id) => id !== c.id)))}
                />
                <span>
                  {c.title || t.bible.untitled}
                  {!c.image && <span className="settings-hint">{g.noPortrait}</span>}
                </span>
              </label>
            ))}
            {config?.provider === "openrouter" && picked.some((id) => cast.find((c) => c.id === id)?.image) && <p className="settings-hint">{g.refsOpenRouter}</p>}
          </fieldset>
        )}
        <div className="image-gen-row">
          <div className="photos-sources image-gen-count" role="group" aria-label={g.countLabel}>
            {Array.from({ length: IMAGE_MAX }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" aria-pressed={n === count} aria-label={n === 1 ? g.countOne : fmt(g.countOption, { n })} className={n === count ? "is-on" : ""} disabled={busy !== ""} onClick={() => setCount(n)}>
                {n}
              </button>
            ))}
          </div>
          <button type="submit" className="ghost-button is-primary image-gen-run" disabled={busy !== ""}>
            {busy === "generate" ? g.running : g.run}
          </button>
          {busy === "generate" && (
            <button type="button" className="ghost-button" onClick={() => abort.current?.abort()}>
              {t.ai.cancel}
            </button>
          )}
        </div>
      </form>
      <p className="settings-hint" role="status">
        {busy === "generate" ? g.running : busy === "keep" ? t.photos.adding : ""}
      </p>
      {notice && <p className="settings-hint" role="status">{notice}</p>}
      {error && (
        <p className="photos-error" role="alert">
          {error}
        </p>
      )}
      {proposals.length > 0 && (
        <>
          <p>{g.proposals}</p>
          <ul className="photos-grid image-gen-grid">
            {proposals.map((p, i) => (
              <li key={p.url}>
                <img
                  className="image-gen-image"
                  src={p.url}
                  alt={fmt(g.imageAlt, { n: i + 1 })}
                  draggable={false}
                  onLoad={(e) => {
                    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
                    setProposals((list) => list.map((o) => (o.url === p.url ? { ...o, size: { w, h } } : o)));
                  }}
                />
                <button type="button" className="ghost-button is-primary" disabled={busy !== ""} aria-label={fmt(g.keepAria, { n: i + 1 })} onClick={() => void keep(p)}>
                  {g.keep}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="link-button" disabled={busy !== ""} onClick={clear}>
            {g.none}
          </button>
        </>
      )}
      <div className="photos-foot">
        <button type="button" className="link-button" disabled={busy !== ""} onClick={onBack}>
          {g.back}
        </button>
      </div>
    </div>
  );
}

/** Synopsis, texte et éléments d'une scène (roman : manuscrit ; scénario : corps de la scène dans le Fountain). */
function sceneSource(card: CardData): { synopsis?: string; text?: string; html?: string; elements?: ScreenplayElement[] } {
  const s = useCosmos.getState();
  if (s.kind === "scenario" && s.screenplay) {
    const elements = s.screenplay.elements;
    const at = elements.findIndex((el) => el.type === "sceneHeading" && el.cardId === card.id);
    if (at === -1) return {};
    const end = listScenes(elements).find((sc) => sc.index === at)?.end ?? elements.length;
    const body = elements.slice(synopsisEnd(elements, at), end).filter((el) => el.type !== "section");
    const text = body.filter((el) => el.type === "action" || el.type === "dialogue").map((el) => el.text).join(" ");
    return { synopsis: sceneSynopsis(elements, at), text, elements: body };
  }
  const html = s.manuscript[card.id];
  return { synopsis: card.fiche?.synopsis, text: html ? plainText(html) : "", html };
}

/** Portrait d'un personnage, réduit (1 024 px, JPEG) pour partir comme image de référence. */
export async function referenceOf(name: string): Promise<ReferenceImage | null> {
  const bytes = await storage.readMedia(name).catch(() => null);
  if (!bytes) return null;
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  try {
    const small = await imageForAi(url);
    const data = decodeBase64(small.data);
    const mime = data && sniffImage(data);
    return data && mime ? { mime, data } : null;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Réglages : générateur d'images du service (#66) : GPT Image 2.6 Flare (par défaut), Sunburst, ou un autre modèle
 * tapé à la main ; ou la phrase qui dit que le service n'en génère pas.
 */
export function ImageModelField({ provider }: { provider: AiProvider | null }) {
  const t = useT();
  const ai = useSettings((s) => s.ai);
  const saved = provider ? (ai.imageModels?.[provider] ?? "") : "";
  const savedChoice = provider && canGenerateImages(provider) ? imageModelChoice(provider, saved) : "flare";
  const [other, setOther] = useState(savedChoice === "other");
  // Un autre service choisi : on repart de ce qui est enregistré pour lui.
  useEffect(() => setOther(savedChoice === "other"), [provider]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!provider) return null;
  if (!canGenerateImages(provider)) return <ImageGenUnavailable provider={provider} />;
  const choice = other ? "other" : savedChoice;
  const save = (model: string) => {
    const now = useSettings.getState().ai;
    useSettings.getState().setAi({ ...now, imageModels: { ...now.imageModels, [provider]: model } });
  };
  const choices = IMAGE_MODEL_CHOICES[provider];
  return (
    <>
      <label htmlFor="ai-image-model">{t.imageGen.modelLabel}</label>
      <select
        id="ai-image-model"
        value={choice}
        aria-describedby="ai-image-model-hint"
        onChange={(e) => {
          const value = e.target.value as ImageModelChoice | "other";
          if (value === "other") {
            setOther(true);
            // Le champ libre part du modèle en place, à modifier.
            if (!saved.trim()) save(imageModelOf(provider, saved));
            return;
          }
          setOther(false);
          // Flare, le modèle par défaut, s'enregistre vide : il suivra le défaut s'il change un jour.
          save(value === "flare" ? "" : choices[value]);
        }}
      >
        <option value="flare">{t.imageGen.models.flare}</option>
        <option value="sunburst">{t.imageGen.models.sunburst}</option>
        <option value="other">{t.imageGen.models.other}</option>
      </select>
      {choice === "other" && (
        <>
          <label htmlFor="ai-image-model-other" className="sr-only">
            {t.imageGen.models.otherLabel}
          </label>
          <input
            id="ai-image-model-other"
            type="text"
            value={saved}
            placeholder={choices.flare}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => save(e.target.value)}
          />
        </>
      )}
      <p className="settings-hint" id="ai-image-model-hint">
        {choice === "other" ? t.imageGen.modelHintOther : t.imageGen.modelHint}
      </p>
    </>
  );
}

/** Repère « IA » posé sur la vignette d'une image générée gardée (le service et le modèle dans son nom). */
export function IaImageBadge({ card, name }: { card: CardData; name: string }) {
  const t = useT();
  const source = iaImagesOf(card)?.[name];
  if (!source) return null;
  const label = fmt(t.imageGen.badgeAria, { source: readIaImageSource(source, t.ai.providers) });
  return (
    <span className="ia-image-badge" role="img" aria-label={label} title={label}>
      {t.imageGen.badge}
    </span>
  );
}

/** Crédit d'une image générée gardée, sous l'image agrandie. */
export function IaImageCredit({ card, name }: { card: CardData; name: string }) {
  const t = useT();
  const source = iaImagesOf(card)?.[name];
  if (!source) return null;
  return <p className="ia-image-credit">{fmt(t.imageGen.credit, { source: readIaImageSource(source, t.ai.providers) })}</p>;
}

/** Fenêtre Statistiques : nombre d'images générées que le projet garde encore. */
export function IaImageStats() {
  const t = useT();
  const nodes = useCosmos((s) => s.nodes);
  const n = useMemo(() => iaImageCount(nodes.map((node) => node.data)), [nodes]);
  if (n === 0) return null;
  return <p>{fmt(t.imageGen.stats, { n })}</p>;
}
