import { describe, expect, test } from "bun:test";
import {
  PEOPLE,
  difficulty,
  createSession,
  activeAppearance,
  shoot,
  summarize,
} from "../public/tests/paintball-core.js";

function seeded(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const make = (targets = [1, 3], duration = 60, level = 1) =>
  createSession({ targets, duration, level }, seeded(12));

describe("Paintball · reconnaissance", () => {
  test("les apparitions et les pauses raccourcissent au-delà des premiers niveaux", () => {
    for (const level of [1, 2, 10, 50, 100, 1000, 10000]) {
      const current = difficulty(level);
      expect(current.exposure).toBeGreaterThan(0);
      expect(current.gap).toBeGreaterThan(0);
      expect(difficulty(level + 1).exposure).toBeLessThan(current.exposure);
      expect(difficulty(level + 1).gap).toBeLessThan(current.gap);
    }
    expect(difficulty(1).exposure).toBeCloseTo(2.6);
  });
  test("les cinq identités reviennent sans chevauchement ni répétition immédiate", () => {
    for (let seed = 0; seed < 20; seed++) {
      const session = createSession({ targets: [2, 5], duration: 60, level: 8 }, seeded(seed));
      for (let i = 0; i < session.events.length; i++) {
        const event = session.events[i];
        expect(event.target).toBe([2, 5].includes(event.personId));
        expect(event.x >= 0 && event.x <= 1 && event.y >= 0 && event.y <= 1).toBe(true);
        expect(event.end).toBeLessThanOrEqual(60);
        if (i) {
          expect(event.start).toBeGreaterThan(session.events[i - 1].end);
          expect(event.personId).not.toBe(session.events[i - 1].personId);
        }
      }
      for (let i = 0; i + 5 <= session.events.length; i += 5)
        expect(
          session.events
            .slice(i, i + 5)
            .map((e) => e.personId)
            .sort(),
        ).toEqual(PEOPLE);
    }
  });
  test("les limites temporelles correspondent exactement aux apparitions", () => {
    const session = make(),
      first = session.events[0];
    expect(activeAppearance(session, 0)).toBe(first);
    expect(activeAppearance(session, first.end - 0.001)).toBe(first);
    expect(activeAppearance(session, first.end)).toBeNull();
    expect(activeAppearance(session, session.events[1].start)).toBe(session.events[1]);
    for (const time of [-1, 60, Infinity, NaN]) {
      expect(activeAppearance(session, time)).toBeNull();
      expect(shoot(session, time)).toBeNull();
    }
  });
  test("un seul tir par personne ; réussites, omissions et erreurs restent distinctes", () => {
    const session = make(),
      [hit, miss, wrong, avoid] = session.events;
    session.targets = [hit.personId, miss.personId];
    for (const event of session.events) event.target = session.targets.includes(event.personId);
    expect(shoot(session, hit.start + 0.2)?.kind).toBe("hit");
    expect(shoot(session, hit.start + 0.3)).toBeNull();
    expect(shoot(session, wrong.start + 0.4)?.kind).toBe("wrong");
    expect(shoot(session, wrong.end + 0.01)?.kind).toBe("empty");
    expect(shoot(session, wrong.end + 0.02)).toBeNull();
    const summary = summarize(session, avoid.end);
    expect(summary).toMatchObject({
      hits: 1,
      missed: 1,
      wrong: 1,
      empty: 1,
      avoided: 1,
      appearances: 4,
    });
    expect(summary.reaction).toBeCloseTo(0.2);
    expect(summary.errors.map((error) => error.kind)).toEqual(["missed", "wrong", "empty"]);
  });
  test("les séances courtes affichent une personne ; aucune cible finale tronquée", () => {
    const short = make([1], 1);
    expect(short.events).toHaveLength(1);
    expect(short.events[0]).toMatchObject({ start: 0, end: 1 });
    for (const duration of [3, 5, 12, 59]) {
      const session = make([1], duration);
      expect(session.events.every((event) => Math.abs(event.end - event.start - 2.6) < 1e-8)).toBe(
        true,
      );
    }
  });
  test("le bilan conserve toutes les cibles et toutes les décisions sans modifier la séance", () => {
    const session = make([...PEOPLE], 15, 20);
    for (const event of session.events.filter((_, i) => i % 2 === 0))
      shoot(session, event.start + 0.01);
    const before = JSON.stringify(session),
      result = summarize(session);
    expect(result.hits + result.missed).toBe(session.events.length);
    expect(result.wrong).toBe(0);
    expect(result.errors.every((error) => error.kind === "missed")).toBe(true);
    expect(JSON.stringify(session)).toBe(before);
  });
  test("les réglages invalides sont refusés ; la sélection est copiée", () => {
    for (const targets of [[], [0], [6], [1, 1]]) expect(() => make(targets)).toThrow();
    for (const duration of [0, -1, 0.5, 3601, Infinity, NaN])
      expect(() => make([1], duration)).toThrow();
    for (const level of [0, -1, 1.5, Infinity, NaN]) expect(() => make([1], 10, level)).toThrow();
    const targets = [1],
      session = make(targets);
    targets.push(2);
    expect(session.targets).toEqual([1]);
  });
});
