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

  test("les déplacements restent dans la table ; les départs et les numéros finaux sont espacés", () => {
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
          for (const other of sample === 0 || sample === 600 ? positions.slice(index + 1) : [])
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

  test("20 gobelets au niveau 110 parcourent largement la table et croisent de nombreux partenaires", () => {
    for (const seed of [9, 17, 42]) {
      const round = makeRound({ balls: 1, cups: 20, level: 110 }, 1200, 600, seeded(seed));
      const paths = Array.from({ length: 20 }, () => ({
        distance: 0,
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        partners: new Set<number>(),
      }));
      let before = cupPositions(round, 0),
        inversions = 0;
      for (let time = 1 / 120; time <= round.duration; time += 1 / 120) {
        const now = cupPositions(round, time);
        for (let id = 0; id < 20; id++) {
          const path = paths[id],
            cup = now[id];
          path.distance += Math.hypot(cup.x - before[id].x, cup.y - before[id].y);
          path.minX = Math.min(path.minX, cup.x);
          path.maxX = Math.max(path.maxX, cup.x);
          path.minY = Math.min(path.minY, cup.y);
          path.maxY = Math.max(path.maxY, cup.y);
          for (let other = id + 1; other < 20; other++) {
            if (
              Math.abs(cup.x - now[other].x) < round.cupWidth * 0.7 &&
              Math.abs(cup.y - now[other].y) < round.cupWidth * 1.1
            ) {
              path.partners.add(other);
              paths[other].partners.add(id);
              if ((cup.y - now[other].y) * (before[id].y - before[other].y) < 0) inversions++;
            }
          }
        }
        before = now;
      }
      for (const path of paths) {
        expect(path.maxX - path.minX).toBeGreaterThan(
          (round.bounds.right - round.bounds.left) * 0.65,
        );
        expect(path.maxY - path.minY).toBeGreaterThan(
          (round.bounds.bottom - round.bounds.top) * 0.65,
        );
        expect(path.distance).toBeGreaterThan(Math.hypot(round.width, round.height) * 8);
        expect(path.partners.size).toBeGreaterThan(12);
      }
      expect(inversions).toBeGreaterThan(30);
    }
  });

  test("les trajectoires ne font plus de demi-tours instantanés ; le niveau augmente le déplacement utile", () => {
    const rates = [];
    for (const level of [1, 110]) {
      const round = makeRound({ balls: 1, cups: 20, level }, 1200, 600, seeded(17));
      let distance = 0;
      for (let time = 0.02; time < round.duration - 0.02; time += 0.02) {
        const before = cupPositions(round, time - 0.02),
          now = cupPositions(round, time),
          after = cupPositions(round, time + 0.02);
        for (let id = 0; id < 20; id++) {
          const vx = now[id].x - before[id].x,
            vy = now[id].y - before[id].y;
          const nx = after[id].x - now[id].x,
            ny = after[id].y - now[id].y;
          const speed = Math.hypot(vx, vy),
            nextSpeed = Math.hypot(nx, ny);
          distance += speed;
          if (speed > 4 && nextSpeed > 4)
            expect((vx * nx + vy * ny) / (speed * nextSpeed)).toBeGreaterThan(0.5);
        }
      }
      rates.push(distance / round.duration);
    }
    expect(rates[1]).toBeGreaterThan(rates[0] * 2.5);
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
