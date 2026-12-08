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

function shuffled(random) {
  const bag = [...PEOPLE];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

/** Une seule personne visible à la fois ; toutes reviennent dans un ordre renouvelé. */
export function createSession({ targets, level, duration }, random = Math.random) {
  const timing = difficulty(level);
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
  let time = 0,
    bag = [];
  while (time < duration) {
    const exposure = Math.min(timing.exposure, duration);
    // Ne pas faire apparaître une dernière cible pendant une fraction de son temps normal.
    if (time + exposure > duration + 1e-9) break;
    if (!bag.length) {
      bag = shuffled(random);
      if (bag[0] === events.at(-1)?.personId) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    const personId = bag.shift();
    events.push({
      id: events.length,
      personId,
      target: targets.includes(personId),
      start: time,
      end: Math.min(duration, time + exposure),
      x: random(),
      y: random(),
      shot: null,
    });
    time += exposure + timing.gap * (0.7 + random() * 0.6);
  }
  return { targets: [...targets], level, duration, events, emptyShots: [] };
}

export function activeAppearance(session, elapsed) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= session.duration) return null;
  // Recherche binaire : les longues séances restent fluides.
  let low = 0,
    high = session.events.length - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1,
      event = session.events[mid];
    if (elapsed < event.start) high = mid - 1;
    else if (elapsed >= event.end) low = mid + 1;
    else return event;
  }
  return null;
}

/** Un seul tir compté par apparition, ou par intervalle vide. */
export function shoot(session, elapsed) {
  if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed >= session.duration) return null;
  const event = activeAppearance(session, elapsed);
  if (event) {
    if (event.shot !== null) return null;
    event.shot = elapsed;
    return { kind: event.target ? "hit" : "wrong", event, time: elapsed };
  }
  const next = session.events.find((event) => event.start > elapsed);
  const gap = next?.id ?? session.events.length;
  if (session.emptyShots.some((shot) => shot.gap === gap)) return null;
  session.emptyShots.push({ gap, time: elapsed });
  return { kind: "empty", time: elapsed };
}

export function summarize(session, elapsed = session.duration) {
  const ended = session.events.filter((event) => event.end <= elapsed);
  const hits = ended.filter((event) => event.target && event.shot !== null);
  const missed = ended.filter((event) => event.target && event.shot === null);
  const wrong = ended.filter((event) => !event.target && event.shot !== null);
  const avoided = ended.filter((event) => !event.target && event.shot === null);
  const empty = session.emptyShots.filter((shot) => shot.time <= elapsed);
  const errors = [
    ...missed.map((event) => ({ kind: "missed", personId: event.personId, time: event.start })),
    ...wrong.map((event) => ({ kind: "wrong", personId: event.personId, time: event.shot })),
    ...empty.map((shot) => ({ kind: "empty", personId: null, time: shot.time })),
  ].sort((a, b) => a.time - b.time);
  return {
    hits: hits.length,
    missed: missed.length,
    wrong: wrong.length,
    avoided: avoided.length,
    empty: empty.length,
    appearances: ended.length,
    reaction: hits.length
      ? hits.reduce((sum, event) => sum + event.shot - event.start, 0) / hits.length
      : null,
    errors,
  };
}
