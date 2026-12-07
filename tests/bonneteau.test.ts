import { describe, expect, test } from "bun:test";
import {
  calibration,
  makeRound,
  cupPositions,
  formatAnswer,
  parseAnswer,
  gradeAnswer,
} from "../public/tests/bonneteau-core.js";

function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

describe("Bonneteau", () => {
  test("les durées changent exactement aux niveaux 6 et 11, les niveaux restent ouverts", () => {
    for (const [level, duration] of [
      [1, 10],
      [5, 10],
      [6, 20],
      [10, 20],
      [11, 30],
      [500, 30],
      [1000000, 30],
    ])
      expect(calibration(level).duration).toBe(duration);
    expect(calibration(500).swapDuration).toBeLessThan(calibration(100).swapDuration);
    expect(calibration(100).swapDuration).toBeLessThan(calibration(11).swapDuration);
    for (const level of [0, -1, 1.5, Infinity, NaN]) expect(() => calibration(level)).toThrow();
    let previous = Infinity;
    for (let level = 1; level <= 200; level++) {
      const interval = calibration(level).swapDuration;
      expect(interval).toBeGreaterThan(0);
      expect(interval).toBeLessThan(previous);
      previous = interval;
    }
  });

  test("chaque balle suit son propre gobelet jusqu'à la numérotation finale, y compris au ralenti", () => {
    for (const cups of [2, 3, 7, 11, 16, 20]) {
      for (const balls of [1, Math.min(10, cups - 1)]) {
        for (const level of [1, 6, 11, 500]) {
          const round = makeRound({ cups, balls, level }, 1200, 600, seeded(cups + level));
          const occupied = new Set(
            round.containers.filter((cup) => cup.hasBall).map((cup) => cup.id),
          );
          expect(occupied.size).toBe(balls);
          expect(round.answers).toHaveLength(balls);
          expect((round.frames.length - 1) * round.frameDuration).toBeCloseTo(round.duration, 10);
          expect(round.finalOrder.toSorted((a, b) => a - b)).toEqual(round.initialOrder);
          for (let sample = 0; sample <= 20; sample++) {
            const time = (round.duration * sample) / 20;
            const positions = cupPositions(round, time);
            expect(positions.filter((cup) => cup.hasBall).map((cup) => cup.id)).toEqual([
              ...occupied,
            ]);
            expect(positions.every((cup) => Number.isFinite(cup.x) && Number.isFinite(cup.y))).toBe(
              true,
            );
            expect(cupPositions(round, time)).toEqual(positions);
          }
          const final = cupPositions(round, round.duration);
          round.finalOrder.forEach((id, slot) => {
            const position = final.find((cup) => cup.id === id)!;
            expect(position.x).toBeCloseTo(round.frames.at(-1)![id * 2], 8);
            expect(position.y).toBeCloseTo(round.frames.at(-1)![id * 2 + 1], 8);
            expect(round.answers.includes(slot + 1)).toBe(occupied.has(id));
          });
        }
      }
    }
  });

  test("les déplacements libres restent dans la table sans masquer les autres gobelets", () => {
    for (const [width, height] of [
      [1200, 600],
      [390, 558],
      [240, 160],
    ]) {
      const round = makeRound({ balls: 10, cups: 20, level: 100 }, width, height, seeded(92));
      for (let sample = 0; sample <= 600; sample++) {
        const time = (round.duration * sample) / 600;
        const positions = cupPositions(round, time);
        for (const [index, cup] of positions.entries()) {
          expect(cup.x).toBeGreaterThanOrEqual(round.bounds.left - 0.01);
          expect(cup.x).toBeLessThanOrEqual(round.bounds.right + 0.01);
          expect(cup.y).toBeGreaterThanOrEqual(round.bounds.top - 0.01);
          expect(cup.y).toBeLessThanOrEqual(round.bounds.bottom + 0.01);
          for (const other of positions.slice(index + 1))
            expect(
              Math.hypot(
                (cup.x - other.x) / round.separationX,
                (cup.y - other.y) / round.separationY,
              ),
            ).toBeGreaterThan(1);
        }
        const immediatelyAfter = cupPositions(round, time + 1e-7);
        positions.forEach((cup, index) =>
          expect(
            Math.hypot(cup.x - immediatelyAfter[index].x, cup.y - immediatelyAfter[index].y),
          ).toBeLessThan(0.001),
        );
      }
    }
  });

  test("trois gobelets peuvent bouger simultanément sans paire ni retour aux emplacements de départ", () => {
    const round = makeRound({ balls: 1, cups: 3, level: 1 }, 1000, 600, seeded(17));
    let independent = false;
    for (let time = 0.6; time < 9; time += 0.1) {
      const first = cupPositions(round, time),
        second = cupPositions(round, time + 0.1);
      const vectors = first.map((cup, index) => ({
        x: second[index].x - cup.x,
        y: second[index].y - cup.y,
      }));
      if (
        vectors.every((v) => Math.hypot(v.x, v.y) > 1) &&
        Math.abs(vectors[0].x * vectors[1].y - vectors[1].x * vectors[0].y) > 1
      )
        independent = true;
    }
    expect(independent).toBe(true);
    const initial = cupPositions(round, 0),
      final = cupPositions(round, round.duration);
    for (const cup of final)
      expect(
        Math.min(...initial.map((other) => Math.hypot(cup.x - other.x, cup.y - other.y))),
      ).toBeGreaterThan(1);
    const beforeStop = cupPositions(round, round.duration - 0.01);
    expect(
      Math.max(
        ...final.map((cup, index) =>
          Math.hypot(cup.x - beforeStop[index].x, cup.y - beforeStop[index].y),
        ),
      ),
    ).toBeLessThan(0.1);
  });

  test("les gobelets changent chacun de rythme et font demi-tour brusquement même loin des bords et des voisins", () => {
    let mixedRhythms = 0,
      interiorReversals = 0;
    const reversalCups = new Set<number>(),
      reversalTimes = new Map<string, Set<number>>();
    for (const seed of [9, 17, 42]) {
      const round = makeRound({ balls: 1, cups: 3, level: 1 }, 1200, 700, seeded(seed));
      const baseSpeed = 2.1 / calibration(1).swapDuration;
      const speeds = Array.from({ length: 3 }, () => [] as number[]);
      for (let time = 0.8; time < round.duration - 1; time += 0.025) {
        const before = cupPositions(round, time - 0.025),
          now = cupPositions(round, time),
          after = cupPositions(round, time + 0.025);
        const currentSpeeds: number[] = [];
        for (let id = 0; id < 3; id++) {
          const vx = (now[id].x - before[id].x) / round.separationX / 0.025,
            vy = (now[id].y - before[id].y) / round.separationY / 0.025,
            nx = (after[id].x - now[id].x) / round.separationX / 0.025,
            ny = (after[id].y - now[id].y) / round.separationY / 0.025;
          const speed = Math.hypot(vx, vy),
            nextSpeed = Math.hypot(nx, ny);
          speeds[id].push(speed);
          currentSpeeds.push(speed);
          const awayFromWalls =
            now[id].x > round.bounds.left + round.separationX * 0.8 &&
            now[id].x < round.bounds.right - round.separationX * 0.8 &&
            now[id].y > round.bounds.top + round.separationY * 0.6 &&
            now[id].y < round.bounds.bottom - round.separationY * 0.6;
          const awayFromCups = now.every(
            (cup, index) =>
              index === id ||
              Math.hypot(
                (cup.x - now[id].x) / round.separationX,
                (cup.y - now[id].y) / round.separationY,
              ) > 1.8,
          );
          if (
            speed > baseSpeed * 0.3 &&
            nextSpeed > baseSpeed * 0.3 &&
            (vx * nx + vy * ny) / (speed * nextSpeed) < -0.6
          ) {
            if (awayFromWalls && awayFromCups) interiorReversals++;
            reversalCups.add(id);
            const key = `${seed}:${Math.round(time * 10)}`;
            if (!reversalTimes.has(key)) reversalTimes.set(key, new Set());
            reversalTimes.get(key)!.add(id);
          }
        }
        if (
          Math.min(...currentSpeeds) < baseSpeed * 0.6 &&
          Math.max(...currentSpeeds) > baseSpeed * 1.1
        )
          mixedRhythms++;
      }
      for (const values of speeds)
        expect(Math.max(...values)).toBeGreaterThan(Math.min(...values) * 3);
    }
    expect(mixedRhythms).toBeGreaterThan(20);
    expect(interiorReversals).toBeGreaterThan(3);
    expect(reversalCups.size).toBe(3);
    expect([...reversalTimes.values()].some((cups) => cups.size === 1)).toBe(true);
  });

  test("il reste toujours un gobelet vide et les paramètres invalides sont refusés", () => {
    expect(() => makeRound({ balls: 3, cups: 3, level: 1 }, 800, 500)).toThrow();
    expect(() => makeRound({ balls: 10, cups: 2, level: 1 }, 800, 500)).toThrow();
    expect(() => makeRound({ balls: 0, cups: 3, level: 1 }, 800, 500)).toThrow();
    expect(() => makeRound({ balls: 1, cups: 21, level: 1 }, 800, 500)).toThrow();
  });

  test("les petites populations ne produisent pas toujours le même mélange", () => {
    for (const cups of [2, 3]) {
      const endings = new Set<string>();
      for (let seed = 0; seed < 40; seed++) {
        const round = makeRound({ balls: 1, cups, level: 1 }, 800, 500, seeded(seed));
        endings.add(round.finalOrder.join(","));
      }
      expect(endings.size).toBeGreaterThan(1);
    }
  });

  test("les numéros accolés à deux chiffres sont non ambigus et l'ordre des réponses ne compte pas", () => {
    expect(parseAnswer("0112", 20)).toEqual({ numbers: [1, 12] });
    expect(parseAnswer("1102", 20)).toEqual({ numbers: [11, 2] });
    expect(parseAnswer("010512", 20)).toEqual({ numbers: [1, 5, 12] });
    expect(parseAnswer("01 03", 20)).toEqual({ numbers: [1, 3] });
    for (const value of ["112", "0101", "0121", "0003", "01,03", "ab03", ""])
      expect(parseAnswer(value, 20).error).toBeTruthy();
    const round = makeRound({ balls: 3, cups: 20, level: 1 }, 1000, 600, seeded(4));
    expect(gradeAnswer(round, [...round.answers].reverse()).correct).toBe(true);
    const empty = Array.from({ length: 20 }, (_, i) => i + 1).find(
      (number) => !round.answers.includes(number),
    )!;
    const grade = gradeAnswer(round, [...round.answers.slice(1), empty]);
    expect(grade.correct).toBe(false);
    expect(grade.found).toHaveLength(2);
    expect(grade.missed).toEqual([round.answers[0]]);
    expect(grade.extra).toEqual([empty]);
  });

  test("la saisie groupe les chiffres sans gabarit et conserve la position dans le texte", () => {
    expect(formatAnswer("")).toEqual({ value: "", caret: 0 });
    expect(formatAnswer("0")).toEqual({ value: "0", caret: 1 });
    expect(formatAnswer("0112")).toEqual({ value: "01 12", caret: 5 });
    expect(formatAnswer("011")).toEqual({ value: "01 1", caret: 4 });
    expect(formatAnswer("01, 12; 20")).toEqual({ value: "01 12 20", caret: 8 });
    expect(formatAnswer("01 12 20", 1).caret).toBe(1);
    expect(formatAnswer("01 12 20", 3).caret).toBe(3);
    expect(formatAnswer("01 12 20", 5).caret).toBe(6);
    expect(formatAnswer("0102030405060708091011121314151617181920").value).toBe(
      "01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 20",
    );
  });

  test("le nombre de réponses est évalué à la correction sans donner d'indice à la saisie", () => {
    const round = makeRound({ balls: 2, cups: 20, level: 1 }, 1000, 600, seeded(4));
    const missing = parseAnswer(cupLabelForTest(round.answers[0]), round.cups);
    expect(missing.error).toBeUndefined();
    expect(gradeAnswer(round, missing.numbers).missed).toHaveLength(1);
    const extra = Array.from({ length: 20 }, (_, i) => i + 1).find(
      (number) => !round.answers.includes(number),
    )!;
    const tooMany = parseAnswer(
      [...round.answers, extra].map(cupLabelForTest).join(" "),
      round.cups,
    );
    expect(tooMany.error).toBeUndefined();
    expect(gradeAnswer(round, tooMany.numbers).extra).toEqual([extra]);
  });
});

function cupLabelForTest(number: number) {
  return String(number).padStart(2, "0");
}
