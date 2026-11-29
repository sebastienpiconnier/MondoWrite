// Préparer et payer (#119) : ce qu'une scène prépare et ce qui la prépare, là où on la voit.
// - SetupBadge : pastille d'une carte Scène du canevas (« Prépare 2 · Paie 1 ») ; un clic met ses préparations
//   en avant et estompe le reste (état d'affichage `setupFocus`, jamais enregistré).
// - SceneSetupsBox : onglet « Scène » du Manuscrit et du Scénario, « Prépare » et « Payée par », chaque scène
//   y mène.
// Rien dans un roman interactif (les préparations n'y sont pas proposées).

import { MoreMenu } from "./MoreMenu";
import { useMemo, useState } from "react";
import { fmt, useT } from "../i18n";
import { sceneNumbers } from "../sceneNumbers";
import { matchChoices, sceneChoices } from "../setupChoices";
import { useInteractive } from "../interactive/useInteractive";
import { causeOf, causesOf, effectOf, payoffOf, setupOf } from "../setups";
import { PROMISES, PROMISE_MAX, readPromises } from "../promises";
import { projectSetupLetters } from "../projectJunctions";
import { useCosmos, type CosmosState } from "../store";

/** Lettres des paires que la scène prépare et qu'elle paie, en une chaîne stable (« A,C|B ») : la carte ne se
 *  redessine que si elles changent. Vide : aucune préparation. */
const lettersKey = (s: CosmosState, id: string) => {
  const mine = projectSetupLetters(s).byScene.get(id);
  return mine ? `${mine.prepares.join(",")}|${mine.pays.join(",")}` : "";
};

export function SetupBadge({ id }: { id: string }) {
  const t = useT().toile;
  const interactive = useInteractive();
  const key = useCosmos((s) => lettersKey(s, id));
  const on = useCosmos((s) => s.setupFocus === id);
  if (interactive || !key) return null;
  const [a, b] = key.split("|");
  const list = (x: string) => x.split(",").join(", ");
  const parts = [a ? fmt(t.setupBadgePrepares, { list: list(a) }) : "", b ? fmt(t.setupBadgePays, { list: list(b) }) : ""].filter(Boolean);
  return (
    <button
      type="button"
      className={`card-setups nodrag${on ? " is-on" : ""}`}
      aria-pressed={on}
      title={on ? t.followClear : t.setupBadgeShow}
      onClick={() => useCosmos.getState().focusSetups(on ? null : id)}
    >
      <span className="card-setups-dot" aria-hidden="true" />
      {parts.join(" · ")}
    </button>
  );
}

/** Numéros des scènes qu'elle entraîne et de celles dont elle est la conséquence, en une chaîne stable (« 3,5|1 »).
 *  Vide : aucune cause. */
const causesKey = (s: CosmosState, id: string) => {
  const { leadsTo, from } = causesOf(s.edges, id);
  if (leadsTo.length === 0 && from.length === 0) return "";
  const numbers = sceneNumbers(s);
  const num = (x: string) => numbers.get(x) ?? "?";
  return `${leadsTo.map(num).join(",")}|${from.map(num).join(",")}`;
};

/** Pastille des causes d'une carte Scène (« Entraîne 3 · Conséquence de 1 », numéros des scènes) ; un clic met en
 *  avant la scène, ses préparations et ses causes, comme la pastille des préparations. */
export function CauseBadge({ id }: { id: string }) {
  const t = useT().toile;
  const interactive = useInteractive();
  const key = useCosmos((s) => causesKey(s, id));
  const on = useCosmos((s) => s.setupFocus === id);
  if (interactive || !key) return null;
  const [a, b] = key.split("|");
  const list = (x: string) => x.split(",").join(", ");
  const parts = [a ? fmt(t.causeBadgeLeads, { list: list(a) }) : "", b ? fmt(t.causeBadgeFrom, { list: list(b) }) : ""].filter(Boolean);
  return (
    <button
      type="button"
      className={`card-setups is-cause nodrag${on ? " is-on" : ""}`}
      aria-pressed={on}
      title={on ? t.followClear : t.causeBadgeShow}
      onClick={() => useCosmos.getState().focusSetups(on ? null : id)}
    >
      <svg className="card-cause-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 12h15M13 6l6 6-6 6" />
      </svg>
      {parts.join(" · ")}
    </button>
  );
}

/** Choix de l'autre scène d'une préparation : recherche, liste avec numéro, titre et début du synopsis, puis nom
 *  du lien (facultatif). Rien n'est écrit avant « Relier ». */
type PickMode = "prepares" | "paidBy" | "leadsTo" | "ledBy" | { promise: number; text: string };

function SetupPicker({ id, mode, onClose }: { id: string; mode: PickMode; onClose: () => void }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const all = useMemo(() => sceneChoices(useCosmos.getState(), t.manuscript.untitled).filter((c) => c.id !== id), [id, t.manuscript.untitled]);
  const shown = matchChoices(all, query);
  const confirm = () => {
    if (!chosen) return;
    const st = useCosmos.getState();
    if (typeof mode === "object") st.payPromise(id, mode.promise, chosen);
    else if (mode === "prepares" || mode === "paidBy") st.setSceneSetup(mode === "prepares" ? id : chosen, mode === "prepares" ? chosen : id, label);
    else st.setSceneCause(mode === "leadsTo" ? id : chosen, mode === "leadsTo" ? chosen : id, label);
    onClose();
  };
  const heading =
    typeof mode === "object"
      ? fmt(t.toile.promisePickPaidBy, { text: mode.text })
      : { prepares: t.toile.setupsPickPrepares, paidBy: t.toile.setupsPickPaidBy, leadsTo: t.toile.causesPickLeadsTo, ledBy: t.toile.causesPickLedBy }[mode];
  return (
    <div className="scene-setups-pick" role="group" aria-label={heading}>
      <span className="scene-setups-label">{heading}</span>
      <input
        // Ouvert pour qu'on cherche tout de suite.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        type="search"
        value={query}
        placeholder={t.toile.setupsSearch}
        aria-label={t.toile.setupsSearch}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
          if (e.key === "Enter" && shown.length === 1) setChosen(shown[0].id);
        }}
      />
      <ul className="scene-setups-choices">
        {shown.length === 0 && <li className="scene-setups-none">{t.toile.setupsNone}</li>}
        {shown.map((c) => (
          <li key={c.id}>
            <button type="button" aria-pressed={chosen === c.id} onClick={() => setChosen(c.id)}>
              <span className="scene-setups-title">
                {c.number && <span className="scene-setups-num">{c.number}</span>}
                {c.title}
              </span>
              {c.hint && <span className="scene-setups-hint">{c.hint}</span>}
            </button>
          </li>
        ))}
      </ul>
      {typeof mode !== "object" && (
      <label className="scene-setups-name">
        <span>{t.toile.setupsName}</span>
        <input
          value={label}
          maxLength={60}
          placeholder={t.toile.setupsNameHint}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") confirm();
            if (e.key === "Escape") onClose();
          }}
        />
      </label>
      )}
      <div className="scene-setups-add">
        <button type="button" className="ghost-button" onClick={onClose}>
          {t.toile.setupsCancel}
        </button>
        <button type="button" className="ghost-button is-primary" disabled={!chosen} onClick={confirm}>
          {t.toile.setupsLink}
        </button>
      </div>
    </div>
  );
}

/** Causes (« entraîne ») et promesses d'une scène, en une chaîne stable : vide quand elle n'en a pas. */
const linksKey = (s: CosmosState, id: string) => {
  const parts: string[] = [];
  for (const e of s.edges) {
    const cause = causeOf(e);
    if (cause && (e.source === id || e.target === id)) parts.push(`${e.id}:${cause}:${typeof e.label === "string" ? e.label : ""}`);
  }
  const card = s.nodes.find((n) => n.id === id)?.data;
  return `${parts.join(",")}|${card?.fiche?.[PROMISES] ?? ""}`;
};

/** Ajouter une promesse : un champ court, Entrée ou « Ajouter ». */
function PromiseField({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT().toile;
  const [text, setText] = useState("");
  const add = () => {
    if (text.trim()) useCosmos.getState().addPromise(id, text);
    onClose();
  };
  return (
    <div className="scene-setups-pick" role="group" aria-label={t.promiseField}>
      <label className="scene-setups-name">
        <span>{t.promiseField}</span>
        <input
          // Ouvert pour qu'on écrive tout de suite.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={text}
          maxLength={PROMISE_MAX}
          placeholder={t.promiseHint}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
            if (e.key === "Escape") onClose();
          }}
        />
      </label>
      <div className="scene-setups-add">
        <button type="button" className="ghost-button" onClick={onClose}>
          {t.setupsCancel}
        </button>
        <button type="button" className="ghost-button is-primary" disabled={!text.trim()} onClick={add}>
          {t.promiseAdd}
        </button>
      </div>
    </div>
  );
}

export function SceneSetupsBox({ id }: { id: string | null | undefined }) {
  const t = useT();
  const interactive = useInteractive();
  const letters0 = useCosmos((s) => (id ? lettersKey(s, id) : ""));
  const more = useCosmos((s) => (id ? linksKey(s, id) : "|"));
  const key = letters0 || more !== "|";
  const state = useCosmos((s) => (key ? s : null));
  const [adding, setAdding] = useState<PickMode | "promise" | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  if (interactive || !id) return null;
  const picker =
    adding === "promise" ? <PromiseField id={id} onClose={() => setAdding(null)} /> : adding && <SetupPicker id={id} mode={adding} onClose={() => setAdding(null)} />;
  // Un seul bouton (cinq sur trois lignes chargeaient le volet) : chaque lien dit en phrase entière, préparations puis causes.
  const addButtons = (
    <div className="scene-setups-add">
      <MoreMenu
        className="is-text scene-setups-relate"
        label={t.toile.relateAria}
        icon={
          <>
            <span>{t.toile.relate}</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </>
        }
        items={[
          { label: `${t.toile.setupsPickPrepares}…`, onSelect: () => setAdding("prepares") },
          { label: `${t.toile.setupsPickPaidBy}…`, onSelect: () => setAdding("paidBy") },
          { label: `${t.toile.promisesPick}…`, onSelect: () => setAdding("promise") },
          { label: `${t.toile.causesPickLeadsTo}…`, onSelect: () => setAdding("leadsTo"), rule: true },
          { label: `${t.toile.causesPickLedBy}…`, onSelect: () => setAdding("ledBy") },
        ]}
      />
    </div>
  );
  if (!state) {
    return (
      <section className="sp-box scene-setups">
        <h2 className="sp-box-title">{t.toile.setupsTitle}</h2>
        {/* Rien encore (#163) : ce que sont ces liens, en une phrase. */}
        {!picker && <p className="scene-setups-hint">{t.toile.setupsEmptyHint}</p>}
        {picker || addButtons}
      </section>
    );
  }
  const letters = projectSetupLetters(state).byLink;
  const numbers = sceneNumbers(state);
  const title = (sid: string) => state.nodes.find((n) => n.id === sid)?.data.title.trim() || t.manuscript.untitled;
  type Item = { letter: string; other: string; edge: string; label: string };
  const prepares: Item[] = [];
  const paidBy: Item[] = [];
  const leadsTo: Item[] = [];
  const ledBy: Item[] = [];
  for (const e of state.edges) {
    const label = typeof e.label === "string" ? e.label : "";
    const letter = letters.get(e.id);
    const setup = setupOf(e);
    const payoff = payoffOf(e);
    if (letter && setup && payoff) {
      if (setup === id) prepares.push({ letter, other: payoff, edge: e.id, label });
      if (payoff === id) paidBy.push({ letter, other: setup, edge: e.id, label });
    }
    const cause = causeOf(e);
    const effect = effectOf(e);
    if (cause && effect) {
      // Pas de lettre pour une cause : la flèche « entraîne » suffit à la reconnaître.
      if (cause === id) leadsTo.push({ letter: "→", other: effect, edge: e.id, label });
      if (effect === id) ledBy.push({ letter: "←", other: cause, edge: e.id, label });
    }
  }
  const promises = readPromises(state.nodes.find((n) => n.id === id)?.data.fiche?.[PROMISES]);
  const sortByLetter = (a: { letter: string }, b: { letter: string }) => a.letter.length - b.letter.length || a.letter.localeCompare(b.letter);
  const list = (label: string, items: Item[], kind: "setup" | "cause") =>
    items.length > 0 && (
      <div className="scene-setups-row">
        <span className="scene-setups-label">{label}</span>
        <ul className="scene-setups-links">
          {(kind === "setup" ? [...items].sort(sortByLetter) : items).map((it) => (
            <li key={it.edge}>
              {renaming === it.edge ? (
                <input
                  // eslint-disable-next-line jsx-a11y/no-autofocus
                  autoFocus
                  className="scene-setups-rename"
                  defaultValue={it.label}
                  maxLength={60}
                  aria-label={fmt(t.toile.setupsRename, { title: title(it.other) })}
                  placeholder={t.toile.setupsNameHint}
                  onBlur={(e) => {
                    useCosmos.getState().renameLink(it.edge, e.target.value.trim());
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <>
                  <button type="button" className={`chip is-setup${kind === "cause" ? " is-cause" : ""}`} title={fmt(t.toile.setupGo, { title: title(it.other) })} onClick={() => useCosmos.getState().openInManuscript(it.other)}>
                    <span className="setup-letter" aria-hidden="true">{it.letter}</span>
                    <span className="scene-setups-text">
                      {numbers.get(it.other) && <span className="scene-setups-num">{numbers.get(it.other)}</span>}
                      {title(it.other)}
                    </span>
                    {it.label && <span className="scene-setups-linklabel">{it.label}</span>}
                  </button>
                  <button type="button" className="icon-button scene-setups-pen" aria-label={fmt(t.toile.setupsRename, { title: title(it.other) })} title={fmt(t.toile.setupsRename, { title: title(it.other) })} onClick={() => setRenaming(it.edge)}>
                    <PenIcon />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </div>
    );
  // Promesses encore à payer : le texte, « Payée par… » (choisir la scène qui paie), et le retrait.
  const promiseList = promises.length > 0 && (
    <div className="scene-setups-row">
      <span className="scene-setups-label">{t.toile.promisesTitle}</span>
      <ul className="scene-setups-links">
        {promises.map((text, index) => (
          <li key={text} className="scene-promise">
            <span className="scene-promise-text">{text}</span>
            <button type="button" className="ghost-button scene-promise-pay" aria-label={fmt(t.toile.promisePayAria, { text })} onClick={() => setAdding({ promise: index, text })}>
              {t.toile.promisePay}
            </button>
            <button type="button" className="icon-button scene-setups-pen" aria-label={fmt(t.toile.promiseRemove, { text })} title={fmt(t.toile.promiseRemove, { text })} onClick={() => useCosmos.getState().removePromise(id, index)}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <section className="sp-box scene-setups">
      <h2 className="sp-box-title">{t.toile.setupsTitle}</h2>
      {list(t.toile.setupsPrepares, prepares, "setup")}
      {list(t.toile.setupsPaidBy, paidBy, "setup")}
      {promiseList}
      {list(t.toile.causesLeadsTo, leadsTo, "cause")}
      {list(t.toile.causesLedBy, ledBy, "cause")}
      {picker || addButtons}
    </section>
  );
}

function PenIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </svg>
  );
}
