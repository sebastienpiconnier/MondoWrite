import { describe, expect, it } from "vitest";
import { MAX_MOVING, durationMs, rowMoves, type Spot } from "../motion";

const spots = (rows: Record<string, number>) => new Map<string, Spot>(Object.entries(rows).map(([k, top]) => [k, { left: 0, top }]));
const alone = () => undefined;

describe("mouvements (#265)", () => {
  it("lit une durée écrite en ms ou en s", () => {
    expect(durationMs("320ms")).toBe(320);
    expect(durationMs(".32s")).toBeCloseTo(320);
    expect(durationMs("")).toBe(0);
  });
  it("fait glisser les seules rangées qui changent de place", () => {
    const moves = rowMoves(spots({ a: 0, b: 40, c: 80 }), spots({ b: 0, a: 40, c: 80 }), alone);
    expect(moves).toEqual(new Map([["b", { left: 0, top: 40 }], ["a", { left: 0, top: -40 }]]));
  });
  it("ne compte pas deux fois le déplacement de la case qui contient la rangée", () => {
    const moves = rowMoves(spots({ case: 0, a: 10 }), spots({ case: 100, a: 110 }), (k) => (k === "a" ? "case" : undefined));
    expect([...moves.keys()]).toEqual(["case"]);
  });
  it("n'anime ni une arrivée, ni un départ, ni une très longue liste", () => {
    expect(rowMoves(spots({ a: 0 }), spots({ b: 0, a: 40 }), alone).size).toBe(0);
    expect(rowMoves(spots({ a: 0, b: 40 }), spots({ a: 40, c: 0 }), alone).size).toBe(0);
    const long = (from: number) => spots(Object.fromEntries(Array.from({ length: MAX_MOVING + 1 }, (_, i) => [`s${i}`, from + i * 40])));
    expect(rowMoves(long(0), long(40), alone).size).toBe(0);
  });
});
