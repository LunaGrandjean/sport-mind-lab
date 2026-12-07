import { describe, expect, test } from "bun:test";
import {
  FIGURE_POINTS,
  TRACE_TOLERANCE,
  snapPoint,
  curveControl,
  linkPoints,
  assessTrace,
} from "../public/tests/memoire-liaisons-trace.js";

describe("Mémoire des liaisons : tracé facultatif", () => {
  test("les clics sur un point s'aimantent, ceux à côté restent libres", () => {
    expect(snapPoint({ x: 510, y: 112 })).toEqual({ x: 500, y: 100, node: 0 });
    expect(snapPoint({ x: 535, y: 100 })).toEqual({ x: 535, y: 100 });
    expect(snapPoint({ x: 400, y: 300 })).toEqual({ x: 400, y: 300 });
    expect(Object.isFrozen(FIGURE_POINTS)).toBe(true);
  });
  test("une liaison droite et la même liaison tracée dans l'autre sens sont équivalentes", () => {
    const figure = [
      { a: 0, b: 1 },
      { a: 1, b: 2 },
    ];
    for (const stroke of [
      [FIGURE_POINTS[0], FIGURE_POINTS[1], FIGURE_POINTS[2]],
      [FIGURE_POINTS[2], FIGURE_POINTS[1], FIGURE_POINTS[0]],
    ]) {
      const result = assessTrace(figure, [stroke]);
      expect(result.found).toBe(2);
      expect(result.extraStrokes).toBe(0);
      expect(result.wrong).toHaveLength(0);
      expect(result.missing).toHaveLength(0);
    }
  });
  test("une ligne continue qui passe par le centre retrouve les deux liaisons visibles", () => {
    const result = assessTrace(
      [
        { a: 0, b: 6 },
        { a: 6, b: 3 },
      ],
      [[FIGURE_POINTS[0], FIGURE_POINTS[3]]],
    );
    expect(result.found).toBe(2);
    expect(result.wrong).toHaveLength(0);
    expect(result.missing).toHaveLength(0);
  });
  test("la correction distingue portions retrouvées, liaison oubliée et trajet erroné", () => {
    const figure = [
      { a: 0, b: 6 },
      { a: 6, b: 1 },
    ];
    const strokes = [
      [FIGURE_POINTS[0], FIGURE_POINTS[6]],
      [FIGURE_POINTS[6], FIGURE_POINTS[4]],
    ];
    const before = JSON.stringify({ figure, strokes });
    const result = assessTrace(figure, strokes);
    expect(result.found).toBe(1);
    expect(result.total).toBe(2);
    expect(result.extraStrokes).toBe(1);
    expect(result.correct.length).toBeGreaterThan(0);
    expect(result.wrong.length).toBeGreaterThan(0);
    expect(result.missing.length).toBeGreaterThan(0);
    expect(JSON.stringify({ figure, strokes })).toBe(before);
  });
  test("une courbe peut être approchée par des étapes libres mais pas remplacée par une droite ou une courbe inversée", () => {
    const curve = { a: 0, b: 3, curved: true, bend: 0.37 };
    const points = linkPoints(curve),
      a = points[0],
      b = points.at(-1)!,
      middle = points[32];
    const control = curveControl(curve);
    expect(control.x).toBeGreaterThanOrEqual(65);
    expect(control.x).toBeLessThanOrEqual(935);
    expect(Math.abs(middle.x - 500)).toBeGreaterThan(TRACE_TOLERANCE);
    const approximation = assessTrace([curve], [[a, middle, b]]);
    expect(approximation.found).toBe(1);
    expect(approximation.wrong).toHaveLength(0);
    const straight = assessTrace([curve], [[a, b]]);
    expect(straight.found).toBe(0);
    expect(straight.wrong.length).toBeGreaterThan(0);
    expect(straight.missing.length).toBeGreaterThan(0);
    const reversedCurve = assessTrace([curve], [[a, { x: 1000 - middle.x, y: middle.y }, b]]);
    expect(reversedCurve.found).toBe(0);
    expect(reversedCurve.wrong.length).toBeGreaterThan(0);
    expect(assessTrace([curve], [points.toReversed()]).found).toBe(1);
  });
  test("une liaison partiellement tracée reste à compléter, sans être considérée comme un trajet en trop", () => {
    const result = assessTrace([{ a: 0, b: 3 }], [[FIGURE_POINTS[0], { x: 500, y: 500 }]]);
    expect(result.found).toBe(0);
    expect(result.extraStrokes).toBe(0);
    expect(result.correct.length).toBeGreaterThan(0);
    expect(result.missing.length).toBeGreaterThan(0);
  });
  test("sans tracé ou avec seulement un clic, toutes les liaisons attendues sont indiquées comme manquantes", () => {
    const figure = [
      { a: 0, b: 6 },
      { a: 6, b: 1 },
    ];
    for (const strokes of [[], [[FIGURE_POINTS[0]]]]) {
      const result = assessTrace(figure, strokes);
      expect(result.found).toBe(0);
      expect(result.extraStrokes).toBe(0);
      expect(result.correct).toHaveLength(0);
      expect(result.wrong).toHaveLength(0);
      expect(result.missing.length).toBeGreaterThan(0);
    }
  });
  test("la tolérance accepte une petite imprécision sans valider une liaison parallèle éloignée", () => {
    const link = { a: 0, b: 3 };
    const stroke = (offset: number) => [
      { x: 500 + offset, y: 100 },
      { x: 500 + offset, y: 700 },
    ];
    expect(assessTrace([link], [stroke(20)]).found).toBe(1);
    const far = assessTrace([link], [stroke(50)]);
    expect(far.found).toBe(0);
    expect(far.extraStrokes).toBe(1);
  });
});
