// Styles du livre (#258, #259) : la mise en page du livre broché et de l'EPUB, en un seul choix, gardé dans le projet
// sous `bookStyle` dans cosmos.json (à part de `print`, que `cleanPrint` d'une version d'avant viderait d'une clé
// ajoutée). Module pur et léger (lu par le store) : les clés sont écrites dans le fichier, ne jamais les renommer ni
// les traduire. Classique est la mise en page d'origine du livre broché : ses valeurs ne changent pas.

export const BOOK_STYLES = ["classic", "literary", "contemporary", "imaginary"] as const;
export type BookStyle = (typeof BOOK_STYLES)[number];
export const DEFAULT_BOOK_STYLE: BookStyle = "classic";

/** Famille du texte ; police des titres quand ce n'est pas celle du texte. Chargées par paperbackPdf.ts. */
export type BodyFont = "crimson" | "garamond" | "literata";
export type DisplayFont = "plexSansBold" | "cinzel";
/** Entre deux scènes : « *** », une ligne blanche, un filet court, un losange entre deux filets. */
export type SceneMark = "stars" | "blank" | "rule" | "diamond";
/** Numéro de chapitre : « CHAPITRE 1 », « I », « 1 », « CHAPITRE I ». */
export type HeadNumber = "label" | "roman" | "number" | "labelRoman";

export interface BookStyleSpec {
  body: BodyFont;
  display: DisplayFont | null;
  /** Corps du texte, en part de celui du format : Literata paraît plus grande que Crimson Text au même corps. */
  size: number;
  /** Interligne, en corps. */
  leading: number;
  /** Lettrine proposée : choisir le style règle la case, l'auteur la change ensuite s'il veut. */
  dropCap: boolean;
  number: HeadNumber;
  scene: SceneMark;
  /** Losange entre deux filets sous le titre du chapitre. */
  ornament: boolean;
}

export const BOOK_STYLE_SPECS: Record<BookStyle, BookStyleSpec> = {
  classic: { body: "crimson", display: null, size: 1, leading: 1.42, dropCap: true, number: "label", scene: "stars", ornament: false },
  literary: { body: "garamond", display: null, size: 1, leading: 1.42, dropCap: false, number: "roman", scene: "blank", ornament: false },
  contemporary: { body: "literata", display: "plexSansBold", size: 0.91, leading: 1.54, dropCap: false, number: "number", scene: "rule", ornament: false },
  imaginary: { body: "garamond", display: "cinzel", size: 1, leading: 1.42, dropCap: true, number: "labelRoman", scene: "diamond", ornament: true },
};

export const cleanBookStyle = (raw: unknown): BookStyle => (BOOK_STYLES.includes(raw as BookStyle) ? (raw as BookStyle) : DEFAULT_BOOK_STYLE);
/** Ce qui s'écrit dans cosmos.json : rien pour le style par défaut. */
export const bookStyleToMeta = (s: BookStyle): BookStyle | undefined => (cleanBookStyle(s) === DEFAULT_BOOK_STYLE ? undefined : s);

/** 14 → « XIV ». */
export function roman(n: number): string {
  const steps: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let rest = Math.floor(n);
  let out = "";
  for (const [value, sign] of steps)
    while (rest >= value) {
      out += sign;
      rest -= value;
    }
  return out;
}

/** Ce qui s'écrit au-dessus du titre d'un chapitre. `label` : « Chapitre 3 », dans la langue du livre ; vide sans numéro. */
export function numberText(style: HeadNumber, label: string, n: number | undefined): string {
  if (!label || !n) return label;
  if (style === "roman") return roman(n);
  if (style === "number") return String(n);
  return style === "labelRoman" ? label.replace(/\d+/, roman(n)) : label;
}
