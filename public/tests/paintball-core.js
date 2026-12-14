export const PEOPLE = Object.freeze([1, 2, 3, 4, 5]);

export function difficulty(level) {
  if (!Number.isSafeInteger(level) || level < 1)
    throw new Error("Choisissez un niveau entier supérieur ou égal à 1.");
  const extra = level - 1;
  return {
    exposure: 0.16 + 2.44 / (1 + extra * 0.12),
    gap: 0.2 + 0.6 / (1 + extra * 0.08),
  };
}

function shuffled(random, people = PEOPLE) {
  const bag = [...people];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** Mode 1 : une personne. Mode 2 : vagues d'une ou deux personnes, une par côté. */
export function createSession({ targets, level, duration, mode = 1 }, random = Math.random) {
  const timing = difficulty(level);
  if (![1, 2].includes(mode)) throw new Error("Choisissez le mode 1 ou 2.");
  if (
    !Array.isArray(targets) ||
    !targets.length ||
    new Set(targets).size !== targets.length ||
    targets.some((id) => !PEOPLE.includes(id))
  )
    throw new Error("Sélectionnez au moins une des cinq personnes à viser.");
  if (!Number.isInteger(duration) || duration < 1 || duration > 3600)
    throw new Error("Choisissez une durée de 1 à 3 600 secondes.");
  const events = [];
  const others = PEOPLE.filter((id) => !targets.includes(id));
  // Renouveler l'ordre des situations permet de rencontrer les différents cas en une séance.
  const scenarios = [
    null,
    null,
    ...(others.length >= 2 ? [0] : []),
    ...(others.length ? [1] : []),
    ...(targets.length >= 2 ? [2] : []),
  ];
  let time = 0,
    bag = [],
    scenarioBag = [],
    sideBag = [],
    wave = 0;
  function nextPerson() {
    if (!bag.length) {
      bag = shuffled(random);
      if (bag[0] === events.at(-1)?.personId) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    return bag.shift();
  }
  while (time < duration) {
    const exposure = Math.min(timing.exposure, duration);
    // Ne pas faire apparaître une dernière cible pendant une fraction de son temps normal.
    if (time + exposure > duration + 1e-9) break;
    let people, sides;
    if (mode === 1) {
      people = [nextPerson()];
      sides = [null];
    } else {
      if (!scenarioBag.length) scenarioBag = shuffled(random, scenarios);
      const targetCount = scenarioBag.shift();
      if (targetCount === null) {
        if (!sideBag.length) sideBag = shuffled(random, ["left", "right"]);
        people = [nextPerson()];
        sides = [sideBag.shift()];
      } else {
        people = shuffled(random, [
          ...shuffled(random, targets).slice(0, targetCount),
          ...shuffled(random, others).slice(0, 2 - targetCount),
        ]);
        sides = ["left", "right"];
      }
    }
    people.forEach((personId, index) =>
      events.push({
        id: events.length,
        wave,
        side: sides[index],
        personId,
        target: targets.includes(personId),
        start: time,
        end: Math.min(duration, time + exposure),
        x: random(),
        y: random(),
        shot: null,
      }),
    );
    wave++;
    time += exposure + timing.gap * (0.7 + random() * 0.6);
  }
  return { mode, targets: [...targets], level, duration, events, emptyShots: [], waves: wave };
}

export function activeAppearances(session, elapsed) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= session.duration) return [];
  // Recherche binaire : les longues séances restent fluides.
  let low = 0,
    high = session.events.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1,
      event = session.events[mid];
    if (elapsed < event.start) high = mid - 1;
    else if (elapsed >= event.end) low = mid + 1;
    else {
      let first = mid,
        last = mid;
      while (first > 0 && session.events[first - 1].wave === event.wave) first--;
      while (last + 1 < session.events.length && session.events[last + 1].wave === event.wave)
        last++;
      return session.events.slice(first, last + 1);
    }
  }
  return [];
}

export function activeAppearance(session, elapsed) {
  return activeAppearances(session, elapsed)[0] || null;
}

/** Un seul tir compté par apparition, ou par intervalle vide. */
export function shoot(session, elapsed, side = null) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= session.duration) return null;
  if (session.mode === 2 ? !["left", "right"].includes(side) : side !== null) return null;
  const visible = activeAppearances(session, elapsed);
  const event = visible.find((item) => item.side === side);
  if (event) {
    if (event.shot !== null) return null;
    event.shot = elapsed;
    return { kind: event.target ? "hit" : "wrong", event, time: elapsed, side };
  }
  const next = session.events.find((event) => event.start > elapsed);
  const gap = visible.length ? `wave:${visible[0].wave}` : `gap:${next?.wave ?? session.waves}`;
  if (session.emptyShots.some((shot) => shot.gap === gap && shot.side === side)) return null;
  session.emptyShots.push({ gap, time: elapsed, side });
  return { kind: "empty", time: elapsed, side };
}

export function summarize(session, elapsed = session.duration) {
  const ended = session.events.filter((event) => event.end <= elapsed);
  const hits = ended.filter((event) => event.target && event.shot !== null);
  const missed = ended.filter((event) => event.target && event.shot === null);
  const wrong = ended.filter((event) => !event.target && event.shot !== null);
  const avoided = ended.filter((event) => !event.target && event.shot === null);
  const empty = session.emptyShots.filter((shot) => shot.time <= elapsed);
  const errors = [
    ...missed.map((event) => ({
      kind: "missed",
      personId: event.personId,
      time: event.start,
      side: event.side,
    })),
    ...wrong.map((event) => ({
      kind: "wrong",
      personId: event.personId,
      time: event.shot,
      side: event.side,
    })),
    ...empty.map((shot) => ({ kind: "empty", personId: null, time: shot.time, side: shot.side })),
  ].sort((a, b) => a.time - b.time);
  return {
    hits: hits.length,
    missed: missed.length,
    wrong: wrong.length,
    avoided: avoided.length,
    empty: empty.length,
    appearances: ended.length,
    waves: new Set(ended.map((event) => event.wave)).size,
    bySide: Object.fromEntries(
      ["left", "right"].map((side) => [
        side,
        {
          hits: hits.filter((event) => event.side === side).length,
          missed: missed.filter((event) => event.side === side).length,
          wrong: wrong.filter((event) => event.side === side).length,
          empty: empty.filter((shot) => shot.side === side).length,
        },
      ]),
    ),
    reaction: hits.length
      ? hits.reduce((sum, event) => sum + event.shot - event.start, 0) / hits.length
      : null,
    errors,
  };
}
