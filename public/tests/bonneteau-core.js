const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const shuffle = (values, random) => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export const cupLabel = (number) => String(number).padStart(2, "0");

export function calibration(level) {
  if (!Number.isSafeInteger(level) || level < 1)
    throw new Error("Choisir un niveau entier positif.");
  return {
    duration: level <= 5 ? 10 : level <= 10 ? 20 : 30,
    swapDuration: 0.55 + 3.45 / (1 + (level - 1) * 0.055),
  };
}

export function tableLayout(count, width, height) {
  const columns = count <= 5 ? count : count <= 8 ? Math.ceil(count / 2) : 5;
  const rows = Math.ceil(count / columns);
  const padding = Math.min(28, width * 0.04, height * 0.05);
  const cellWidth = (width - padding * 2) / columns;
  const cellHeight = (height - padding * 2) / rows;
  const unit = Math.min(cellWidth, cellHeight);
  const cupWidth = Math.min(56, unit * 0.4);
  return {
    width,
    height,
    columns,
    rows,
    cellWidth,
    cellHeight,
    cupWidth,
    separationX: cupWidth * 1.4,
    separationY: cupWidth * 2.1 + 8,
    bounds: {
      left: padding + cupWidth * 0.65,
      right: width - padding - cupWidth * 0.65,
      top: padding + cupWidth * 1.65,
      bottom: height - padding - Math.max(22, cupWidth * 0.85),
    },
  };
}

/** Départs et arrivées espacés, sans cases auxquelles les gobelets devraient retourner. */
function scatteredPoints(count, layout, random) {
  const points = [],
    { left, right, top, bottom } = layout.bounds;
  for (let id = 0; id < count; id++) {
    let best,
      clearance = -1;
    for (let attempt = 0; attempt < 400; attempt++) {
      const point = { x: left + random() * (right - left), y: top + random() * (bottom - top) };
      const distance = points.length
        ? Math.min(
            ...points.map((other) =>
              Math.hypot(
                (point.x - other.x) / layout.separationX,
                (point.y - other.y) / layout.separationY,
              ),
            ),
          )
        : random();
      if (distance > clearance) {
        best = point;
        clearance = distance;
      }
    }
    points.push(best);
  }
  return points;
}

function farDestination(previous, bounds, random) {
  const width = bounds.right - bounds.left,
    height = bounds.bottom - bounds.top;
  let point;
  for (let attempt = 0; attempt < 80; attempt++) {
    point = {
      x: bounds.left + width * (0.04 + random() * 0.92),
      y: bounds.top + height * (0.04 + random() * 0.92),
    };
    if (Math.hypot((point.x - previous.x) / width, (point.y - previous.y) / height) > 0.6) break;
  }
  return point;
}

function freeMotion(count, layout, tuning, random) {
  const starts = scatteredPoints(count, layout, random),
    ends = scatteredPoints(count, layout, random);
  const paths = starts.map((start, id) => {
    // Horaires et destinations propres à chaque gobelet : ni paires ni permutations de cases.
    const legs = Math.max(
      3,
      Math.round(tuning.duration / (tuning.swapDuration * (0.88 + random() * 0.24))),
    );
    const weights = Array.from({ length: legs }, () => 0.75 + random() * 0.5);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const points = [{ ...start, time: 0, vx: 0, vy: 0 }];
    for (let i = 0; i < legs; i++) {
      const previous = points.at(-1),
        last = i === legs - 1;
      points.push({
        ...(last ? ends[id] : farDestination(previous, layout.bounds, random)),
        time: last ? tuning.duration : previous.time + (tuning.duration * weights[i]) / total,
        vx: 0,
        vy: 0,
      });
    }
    for (let i = 1; i < legs; i++) {
      const before = points[i - 1],
        point = points[i],
        after = points[i + 1];
      let vx = ((after.x - before.x) / (after.time - before.time)) * 0.75;
      let vy = ((after.y - before.y) / (after.time - before.time)) * 0.75;
      // Tous les points de contrôle restent dans la table, sans rebond ni correction brusque.
      const duration = Math.max(point.time - before.time, after.time - point.time);
      const limitX =
        (2.5 * Math.min(point.x - layout.bounds.left, layout.bounds.right - point.x)) / duration;
      const limitY =
        (2.5 * Math.min(point.y - layout.bounds.top, layout.bounds.bottom - point.y)) / duration;
      const scale = Math.min(
        1,
        Math.abs(vx) ? limitX / Math.abs(vx) : 1,
        Math.abs(vy) ? limitY / Math.abs(vy) : 1,
      );
      point.vx = vx * scale;
      point.vy = vy * scale;
    }
    return points.slice(0, -1).map((a, i) => {
      const b = points[i + 1],
        duration = b.time - a.time;
      const controls = (axis) => {
        const velocity = axis === "x" ? "vx" : "vy";
        return [
          a[axis],
          a[axis] + (a[velocity] * duration) / 5,
          a[axis] + (2 * a[velocity] * duration) / 5,
          b[axis] - (2 * b[velocity] * duration) / 5,
          b[axis] - (b[velocity] * duration) / 5,
          b[axis],
        ];
      };
      return { start: a.time, end: b.time, x: controls("x"), y: controls("y") };
    });
  });
  const steps = Math.ceil(tuning.duration * 120),
    dt = tuning.duration / steps;
  const indices = Array(count).fill(0),
    frames = [];
  for (let frame = 0; frame <= steps; frame++) {
    const time = frame * dt;
    frames.push(
      paths.flatMap((path, id) => {
        while (indices[id] < path.length - 1 && time > path[indices[id]].end) indices[id]++;
        const leg = path[indices[id]],
          t = clamp((time - leg.start) / (leg.end - leg.start), 0, 1),
          u = 1 - t;
        // Bézier quintique : position, vitesse et accélération continues aux raccords.
        const weights = [
          u ** 5,
          5 * u ** 4 * t,
          10 * u ** 3 * t ** 2,
          10 * u ** 2 * t ** 3,
          5 * u * t ** 4,
          t ** 5,
        ];
        return [
          leg.x.reduce((sum, value, i) => sum + value * weights[i], 0),
          leg.y.reduce((sum, value, i) => sum + value * weights[i], 0),
        ];
      }),
    );
  }
  // Les croisements sont autorisés pendant le mélange ; le rendu trie les gobelets en profondeur.
  return { frames, frameDuration: dt };
}

export function makeRound({ balls, cups, level }, width, height, random = Math.random) {
  if (!Number.isInteger(balls) || balls < 1 || balls > 10)
    throw new Error("Choisir de 1 à 10 balles.");
  if (!Number.isInteger(cups) || cups < 2 || cups > 20)
    throw new Error("Choisir de 2 à 20 gobelets.");
  if (balls >= cups)
    throw new Error("Prévoir plus de gobelets que de balles pour garder au moins un gobelet vide.");
  const tuning = calibration(level);
  const layout = tableLayout(cups, width, height);
  const ids = Array.from({ length: cups }, (_, id) => id);
  const occupied = new Set(shuffle(ids, random).slice(0, balls));
  const containers = ids.map((id) => ({ id, hasBall: occupied.has(id) }));
  const motion = freeMotion(cups, layout, tuning, random);
  const final = motion.frames.at(-1);
  const order = [...ids].sort(
    (a, b) => final[a * 2 + 1] - final[b * 2 + 1] || final[a * 2] - final[b * 2],
  );
  return {
    ...layout,
    balls,
    cups,
    level,
    duration: tuning.duration,
    containers,
    ...motion,
    initialOrder: ids,
    finalOrder: order,
    answers: order.flatMap((id, slot) => (occupied.has(id) ? [slot + 1] : [])),
  };
}

/** La balle appartient à un gobelet immuable, jamais à un emplacement de la table. */
export function cupPositions(round, time) {
  const frame = clamp(time / round.frameDuration, 0, round.frames.length - 1);
  const index = Math.floor(frame),
    progress = frame - index;
  const before = round.frames[index],
    after = round.frames[Math.min(index + 1, round.frames.length - 1)];
  return round.containers.map((container, id) => ({
    ...container,
    x: before[id * 2] + (after[id * 2] - before[id * 2]) * progress,
    y: before[id * 2 + 1] + (after[id * 2 + 1] - before[id * 2 + 1]) * progress,
  }));
}

export function formatAnswer(text, caret = text.length) {
  const digits = text.replace(/\D/g, "");
  const beforeCaret = text.slice(0, caret).replace(/\D/g, "").length;
  const value = digits.match(/.{1,2}/g)?.join(" ") || "";
  return { value, caret: Math.min(value.length, beforeCaret + Math.floor(beforeCaret / 2)) };
}

export function parseAnswer(text, cups) {
  const value = text.replace(/\s/g, "");
  if (!/^\d+$/.test(value) || value.length % 2 !== 0) {
    return {
      error: "Complétez chaque numéro avec deux chiffres (01 à 20).",
    };
  }
  const numbers = value.match(/.{2}/g).map(Number);
  if (numbers.some((number) => number < 1 || number > cups))
    return { error: `Les numéros vont de 01 à ${cupLabel(cups)}.` };
  if (new Set(numbers).size !== numbers.length)
    return { error: "Un gobelet ne peut être cité qu’une fois." };
  return { numbers };
}

export function gradeAnswer(round, numbers) {
  const expected = new Set(round.answers),
    selected = new Set(numbers);
  const found = round.answers.filter((number) => selected.has(number));
  const missed = round.answers.filter((number) => !selected.has(number));
  const extra = [...selected].filter((number) => !expected.has(number));
  return { correct: !missed.length && !extra.length, found, missed, extra };
}
