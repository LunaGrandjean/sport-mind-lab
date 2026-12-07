const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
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
    swapDuration: 0.22 + 2.28 / (1 + (level - 1) * 0.12),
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

function freeMotion(count, layout, tuning, random) {
  // Les distances sont adaptées à la silhouette des gobelets, plus haute que large.
  const sx = layout.separationX,
    sy = layout.separationY;
  const bounds = {
    left: layout.bounds.left / sx,
    right: layout.bounds.right / sx,
    top: layout.bounds.top / sy,
    bottom: layout.bounds.bottom / sy,
  };
  const particles = [];
  const speed = 2.1 / tuning.swapDuration;
  const rhythm = clamp(tuning.swapDuration * 0.55, 0.18, 1.1);
  for (let id = 0; id < count; id++) {
    let best,
      clearance = -1;
    // Dispersion irrégulière : aucun point d'arrivée ou de départ imposé par une grille.
    for (let attempt = 0; attempt < 160; attempt++) {
      const point = {
        x: bounds.left + random() * (bounds.right - bounds.left),
        y: bounds.top + random() * (bounds.bottom - bounds.top),
      };
      const distance = particles.length
        ? Math.min(...particles.map((other) => Math.hypot(point.x - other.x, point.y - other.y)))
        : random();
      if (distance > clearance) {
        best = point;
        clearance = distance;
      }
    }
    const angle = random() * Math.PI * 2;
    particles.push({
      ...best,
      angle,
      turn: (random() - 0.5) * 1.8,
      turnAt: random() * tuning.swapDuration,
      pace: 0.8 + random() * 0.4,
      paceAt: 0.4 + random() * rhythm,
      feintAt: 0.5 + random() * rhythm * 1.8,
      returnAt: Infinity,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
    });
  }
  // Échantillonner aussi les accélérations rapides pour éviter de traverser un voisin entre deux images.
  const steps = Math.ceil(tuning.duration * Math.max(90, speed * 36));
  const dt = tuning.duration / steps;
  const snapshot = () => particles.flatMap((cup) => [cup.x * sx, cup.y * sy]);
  const frames = [snapshot()];
  for (let frame = 1; frame <= steps; frame++) {
    const time = frame * dt;
    const envelope = smooth(time / 0.4) * smooth((tuning.duration - time) / 0.8);
    for (const cup of particles) {
      // Chaque gobelet a ses propres horloges : rythme et feintes ne sont pas synchronisés.
      if (time >= cup.paceAt) {
        const change = random();
        cup.pace =
          change < 0.3
            ? 0.18 + random() * 0.27
            : change < 0.75
              ? 1.25 + random() * 0.65
              : 0.65 + random() * 0.4;
        cup.paceAt = time + rhythm * (0.35 + random() * 1.05);
      }
      if (time < tuning.duration - 0.8 && (time >= cup.feintAt || time >= cup.returnAt)) {
        const returning = time >= cup.returnAt;
        const reverse = returning || random() < 0.55;
        const turn = reverse
          ? Math.PI + (random() - 0.5) * 0.3
          : (1 + random() * 1.3) * (random() < 0.5 ? -1 : 1);
        cup.angle = Math.atan2(cup.vy, cup.vx) + turn;
        const magnitude = Math.hypot(cup.vx, cup.vy);
        cup.vx = Math.cos(cup.angle) * magnitude;
        cup.vy = Math.sin(cup.angle) * magnitude;
        // Une amorce peut être annulée peu après, comme une feinte faite à la main.
        cup.returnAt =
          !returning && reverse && random() < 0.55
            ? time + clamp(rhythm * (0.18 + random() * 0.27), 0.12, 0.42)
            : Infinity;
        cup.feintAt = time + rhythm * (0.8 + random() * 1.7);
      }
      if (time >= cup.turnAt) {
        cup.turn = (random() - 0.5) * 1.8;
        cup.turnAt = time + tuning.swapDuration * (0.65 + random() * 1.2);
      }
      cup.angle += (cup.turn * dt) / tuning.swapDuration;
      const follow = Math.min(1, dt / clamp(tuning.swapDuration * 0.08, 0.045, 0.16));
      cup.vx += (Math.cos(cup.angle) * speed * cup.pace - cup.vx) * follow;
      cup.vy += (Math.sin(cup.angle) * speed * cup.pace - cup.vy) * follow;
    }
    // Anticiper les voisins adoucit les croisements ; aucun gobelet n'a de partenaire attitré.
    for (let a = 0; a < count; a++) {
      for (let b = a + 1; b < count; b++) {
        const first = particles[a],
          second = particles[b];
        const dx = second.x - first.x,
          dy = second.y - first.y,
          distance = Math.hypot(dx, dy);
        if (distance >= 1.5 || distance < 1e-9) continue;
        const push = ((1.5 - distance) * speed * speed * dt) / distance;
        first.vx -= dx * push;
        first.vy -= dy * push;
        second.vx += dx * push;
        second.vy += dy * push;
      }
    }
    for (const cup of particles) {
      const limit = Math.max(1, Math.hypot(cup.vx, cup.vy) / (speed * cup.pace * 1.2));
      cup.vx /= limit;
      cup.vy /= limit;
      cup.x += cup.vx * dt * envelope;
      cup.y += cup.vy * dt * envelope;
    }
    // Garder les silhouettes distinctes, même lorsque beaucoup de gobelets se croisent.
    for (let pass = 0; pass < 6; pass++) {
      for (const cup of particles) {
        const x = clamp(cup.x, bounds.left, bounds.right),
          y = clamp(cup.y, bounds.top, bounds.bottom);
        if (x !== cup.x) {
          cup.vx = (x === bounds.left ? 1 : -1) * Math.abs(cup.vx);
          cup.angle = Math.atan2(cup.vy, cup.vx);
        }
        if (y !== cup.y) {
          cup.vy = (y === bounds.top ? 1 : -1) * Math.abs(cup.vy);
          cup.angle = Math.atan2(cup.vy, cup.vx);
        }
        cup.x = x;
        cup.y = y;
      }
      for (let a = 0; a < count; a++) {
        for (let b = a + 1; b < count; b++) {
          const first = particles[a],
            second = particles[b];
          const dx = second.x - first.x,
            dy = second.y - first.y,
            distance = Math.hypot(dx, dy);
          if (distance >= 1.08) continue;
          const nx = distance > 1e-9 ? dx / distance : 1,
            ny = distance > 1e-9 ? dy / distance : 0;
          const push = (1.08 - distance) / 2;
          first.x -= nx * push;
          first.y -= ny * push;
          second.x += nx * push;
          second.y += ny * push;
          const closing = (second.vx - first.vx) * nx + (second.vy - first.vy) * ny;
          if (closing < 0) {
            first.vx += nx * closing;
            first.vy += ny * closing;
            second.vx -= nx * closing;
            second.vy -= ny * closing;
            first.angle = Math.atan2(first.vy, first.vx);
            second.angle = Math.atan2(second.vy, second.vx);
          }
        }
      }
    }
    for (const cup of particles) {
      cup.x = clamp(cup.x, bounds.left, bounds.right);
      cup.y = clamp(cup.y, bounds.top, bounds.bottom);
    }
    frames.push(snapshot());
  }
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
