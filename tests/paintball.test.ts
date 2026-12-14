import { describe, expect, test } from "bun:test";
import {
  PEOPLE,
  difficulty,
  createSession,
  activeAppearance,
  activeAppearances,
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

describe("Paintball · gauche / droite", () => {
  const makeDuel = (left = 1, right: number | null = 2) => {
    const session = createSession({ targets: [1, 2], mode: 2, duration: 5, level: 1 }, seeded(12));
    session.events = [left, right].flatMap((personId, index) =>
      personId === null
        ? []
        : [
            {
              id: index,
              wave: 0,
              side: index ? "right" : "left",
              personId,
              target: personId <= 2,
              start: 0,
              end: 2,
              x: 0.5,
              y: 0.5,
              shot: null,
            },
          ],
    );
    session.waves = 1;
    return session;
  };

  test("les vagues alternent aléatoirement une ou deux personnes et couvrent zéro, une et deux cibles", () => {
    for (let seed = 0; seed < 10; seed++) {
      const session = createSession(
        { targets: [1, 2], mode: 2, duration: 60, level: 1 },
        seeded(seed),
      );
      const cases = new Set<string>();
      let end = -1;
      for (let wave = 0; wave < session.waves; wave++) {
        const events = session.events.filter((event) => event.wave === wave);
        expect([1, 2]).toContain(events.length);
        expect(events[0].start).toBeGreaterThan(end);
        end = events[0].end;
        expect(new Set(events.map((event) => event.side)).size).toBe(events.length);
        expect(new Set(events.map((event) => event.personId)).size).toBe(events.length);
        expect(events.every((event) => event.start === events[0].start && event.end === end)).toBe(
          true,
        );
        expect(activeAppearances(session, events[0].start)).toEqual(events);
        expect(activeAppearances(session, end)).toEqual([]);
        cases.add(
          events.length === 1
            ? `solo:${events[0].side}`
            : `duo:${events.filter((event) => event.target).length}`,
        );
      }
      expect([...cases].sort()).toEqual(["duo:0", "duo:1", "duo:2", "solo:left", "solo:right"]);
    }
  });

  test("deux cibles : les deux touches au même instant sont indépendantes dans les deux ordres", () => {
    for (const sides of [
      ["left", "right"],
      ["right", "left"],
    ]) {
      const session = makeDuel();
      expect(shoot(session, 0.25, sides[0])?.kind).toBe("hit");
      expect(shoot(session, 0.25, sides[1])?.kind).toBe("hit");
      expect(shoot(session, 0.5, sides[0])).toBeNull();
      const result = summarize(session);
      expect(result).toMatchObject({
        hits: 2,
        missed: 0,
        wrong: 0,
        empty: 0,
        appearances: 2,
        waves: 1,
        errors: [],
      });
      expect(result.bySide.left.hits).toBe(1);
      expect(result.bySide.right.hits).toBe(1);
      expect(result.reaction).toBeCloseTo(0.25);
    }
  });

  test("deux cibles et une seule touche : l'autre côté reste une cible manquée", () => {
    const session = makeDuel();
    shoot(session, 0.1, "right");
    expect(summarize(session)).toMatchObject({
      hits: 1,
      missed: 1,
      wrong: 0,
      errors: [{ kind: "missed", personId: 1, side: "left" }],
    });
  });

  test("une cible et un distracteur : répondre au bon côté ou au mauvais reste distinct", () => {
    const correct = makeDuel(1, 3);
    shoot(correct, 0.2, "left");
    expect(summarize(correct)).toMatchObject({ hits: 1, missed: 0, avoided: 1, errors: [] });
    const wrong = makeDuel(1, 3);
    shoot(wrong, 0.2, "right");
    expect(summarize(wrong)).toMatchObject({ hits: 0, missed: 1, wrong: 1 });
    expect(summarize(wrong).errors.map((error) => [error.kind, error.side])).toEqual([
      ["missed", "left"],
      ["wrong", "right"],
    ]);
  });

  test("une seule personne : l'autre moitié peut recevoir un tir à vide sans toucher la cible", () => {
    const session = makeDuel(1, null);
    expect(activeAppearances(session, 0.1)).toHaveLength(1);
    expect(shoot(session, 0.1, "right")?.kind).toBe("empty");
    expect(shoot(session, 0.2, "right")).toBeNull();
    expect(shoot(session, 0.3, "left")?.kind).toBe("hit");
    expect(summarize(session)).toMatchObject({
      hits: 1,
      missed: 0,
      empty: 1,
      errors: [{ kind: "empty", side: "right" }],
    });
  });

  test("aucune cible : s'abstenir réussit les deux inhibitions ; tirer sur les deux fait deux erreurs", () => {
    const session = makeDuel(3, 4);
    expect(summarize(session)).toMatchObject({
      hits: 0,
      missed: 0,
      wrong: 0,
      avoided: 2,
      errors: [],
    });
    shoot(session, 0.1, "left");
    shoot(session, 0.1, "right");
    expect(summarize(session)).toMatchObject({ wrong: 2, avoided: 0 });
  });

  test("le mode 2 ignore Espace et compte les tirs à vide séparément par côté", () => {
    const session = makeDuel();
    expect(shoot(session, 0.1)).toBeNull();
    expect(shoot(session, 0.1, "center")).toBeNull();
    expect(shoot(session, 2.5, "left")?.kind).toBe("empty");
    expect(shoot(session, 2.5, "right")?.kind).toBe("empty");
    expect(shoot(session, 2.6, "left")).toBeNull();
    expect(shoot(session, 5, "right")).toBeNull();
    expect(summarize(session).empty).toBe(2);
    expect(shoot(make(), 0.1, "left")).toBeNull();
  });

  test("les sélections d'une ou cinq cibles génèrent des paires valides, le mode 1 reste celui par défaut", () => {
    for (const targets of [[1], [...PEOPLE]]) {
      const session = createSession({ targets, mode: 2, duration: 60, level: 8 }, seeded(9));
      expect(
        session.events.every((event) => event.target === targets.includes(event.personId)),
      ).toBe(true);
      expect(session.events.some((event) => event.side === "left")).toBe(true);
      expect(session.events.some((event) => event.side === "right")).toBe(true);
    }
    expect(make().mode).toBe(1);
    for (const mode of [0, 3, NaN])
      expect(() => createSession({ targets: [1], mode, duration: 10, level: 1 })).toThrow();
  });
});
