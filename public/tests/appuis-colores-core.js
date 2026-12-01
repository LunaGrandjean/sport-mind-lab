export const COLORS = [
  { id: "red", label: "Rouge", value: "#d94141" },
  { id: "orange", label: "Orange", value: "#ee8834" },
  { id: "green", label: "Vert", value: "#32976b" },
  { id: "blue", label: "Bleu", value: "#327fc4" },
  { id: "yellow", label: "Jaune", value: "#f2ce32" },
  { id: "purple", label: "Violet", value: "#9160b5" },
];
export const PAD_RADIUS = 4;
export const SOLE = [
  [-0.085, 0.49],
  [0.07, 0.49],
  [0.115, 0.4],
  [0.11, 0.25],
  [0.064, 0.12],
  [0.047, -0.02],
  [0.094, -0.16],
  [0.153, -0.25],
  [0.136, -0.34],
  [0.034, -0.365],
  [-0.085, -0.33],
  [-0.17, -0.26],
  [-0.187, -0.13],
  [-0.162, 0.01],
  [-0.128, 0.2],
  [-0.119, 0.36],
];
export const TOES = [
  [0.102, -0.435, 0.066, 0.08],
  [0.004, -0.455, 0.046, 0.065],
  [-0.077, -0.425, 0.04, 0.059],
  [-0.14, -0.37, 0.035, 0.05],
  [-0.185, -0.3, 0.03, 0.044],
];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const between = (low, high, random) => low + (high - low) * random();
const shuffled = (values, random) => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export function toWorld(foot, point) {
  const x = point.x * foot.length * (foot.side === "G" ? 1 : -1),
    y = point.y * foot.length;
  return {
    x: foot.x + x * Math.cos(foot.angle) - y * Math.sin(foot.angle),
    y: foot.y + x * Math.sin(foot.angle) + y * Math.cos(foot.angle),
  };
}
export function inFoot(foot, point) {
  const dx = point.x - foot.x,
    dy = point.y - foot.y;
  const x =
    ((dx * Math.cos(foot.angle) + dy * Math.sin(foot.angle)) / foot.length) *
    (foot.side === "G" ? 1 : -1);
  const y = (-dx * Math.sin(foot.angle) + dy * Math.cos(foot.angle)) / foot.length;
  if (TOES.some(([cx, cy, rx, ry]) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1))
    return true;
  let inside = false;
  for (let i = 0, j = SOLE.length - 1; i < SOLE.length; j = i++) {
    const [xi, yi] = SOLE[i],
      [xj, yj] = SOLE[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function corners(foot) {
  return [
    [-0.22, -0.54],
    [0.22, -0.54],
    [0.22, 0.5],
    [-0.22, 0.5],
  ].map(([x, y]) => toWorld(foot, { x, y }));
}
export function fits(foot, world) {
  return corners(foot).every(
    (p) => p.x >= 1 && p.x <= world.width - 1 && p.y >= 1 && p.y <= world.height - 1,
  );
}
export function separateFeet(left, right) {
  const a = corners(left),
    b = corners(right);
  return [left.angle, right.angle].some((angle) =>
    [angle, angle + Math.PI / 2].some((axis) => {
      const project = (points) => points.map((p) => p.x * Math.cos(axis) + p.y * Math.sin(axis));
      const pa = project(a),
        pb = project(b);
      return Math.max(...pa) + 0.3 <= Math.min(...pb) || Math.max(...pb) + 0.3 <= Math.min(...pa);
    }),
  );
}

export function randomPose(mode, colors, aspect = 1.4, random = Math.random) {
  if (
    ![1, 2].includes(mode) ||
    !colors.length ||
    colors.some((id) => !COLORS.some((c) => c.id === id))
  )
    throw new Error("Choisissez au moins une couleur.");
  const world =
    mode === 1 ? { width: 110, height: clamp(110 / aspect, 70, 165) } : { width: 110, height: 100 };
  let feet;
  for (let attempt = 0; attempt < 300; attempt++) {
    const size = Math.min(world.width, world.height);
    const left = {
      side: "G",
      length: between(size * 0.29, size * 0.43, random),
      angle: between(-0.45, 0.45, random),
    };
    const right = {
      side: "D",
      length: between(size * 0.29, size * 0.43, random),
      angle: between(-0.45, 0.45, random),
    };
    if (mode === 1) {
      for (const foot of [left, right]) {
        foot.x = between(10, world.width - 10, random);
        foot.y = between(foot.length * 0.65, world.height - foot.length * 0.65, random);
      }
    } else {
      const gap = between(19, 62, random),
        stagger = between(-35, 35, random);
      left.x = world.width / 2 - gap / 2;
      right.x = world.width / 2 + gap / 2;
      left.y = world.height / 2 - stagger / 2;
      right.y = world.height / 2 + stagger / 2;
      left.angle *= 0.4;
      right.angle *= 0.4;
    }
    if (fits(left, world) && fits(right, world) && separateFeet(left, right)) {
      feet = [left, right];
      break;
    }
  }
  if (!feet) throw new Error("Impossible de placer les pieds dans cette zone.");
  const palette = shuffled(colors, random);
  let index = 0;
  for (const foot of feet) {
    foot.zones = [-0.24, 0.02, 0.32].map((y) => ({
      x: between(-0.055, 0.005, random),
      y: y + between(-0.02, 0.02, random),
      radius: 0.14,
      color: palette[index++ % palette.length],
    }));
  }
  return { ...world, feet, pads: [], mode };
}

export function validPad(pad, pads, world, ignoreId = null) {
  return (
    COLORS.some((c) => c.id === pad.color) &&
    Number.isFinite(pad.x) &&
    Number.isFinite(pad.y) &&
    pad.x >= PAD_RADIUS &&
    pad.x <= world.width - PAD_RADIUS &&
    pad.y >= PAD_RADIUS &&
    pad.y <= world.height - PAD_RADIUS &&
    pads.every(
      (other) =>
        other.id === ignoreId ||
        Math.hypot(other.x - pad.x, other.y - pad.y) >= PAD_RADIUS * 2 - 1e-6,
    )
  );
}
export function newPadPosition(pads, world) {
  // Aucun nombre maximal de disques : seule la place disponible au sol compte.
  let best = null,
    distance = Infinity;
  for (let y = 8; y <= world.height - PAD_RADIUS; y += 9) {
    for (let x = 8; x <= world.width - PAD_RADIUS; x += 9) {
      const point = { x, y, color: COLORS[0].id };
      const score = Math.hypot(x - world.width / 2, y - world.height / 2);
      if (score < distance && validPad(point, pads, world)) {
        best = { x, y };
        distance = score;
      }
    }
  }
  return best;
}
export function floorPoses(settings, pads, random = Math.random) {
  const { width, height, length, maxSpread, maxStagger } = settings;
  if (
    ![width, height, length, maxSpread, maxStagger].every(Number.isFinite) ||
    width < 40 ||
    width > 600 ||
    height < 40 ||
    height > 600 ||
    length < 18 ||
    length > 35 ||
    maxSpread < 15 ||
    maxSpread > 80 ||
    maxStagger < 0 ||
    maxStagger > 70
  )
    throw new Error("Vérifiez les dimensions et les limites de la position.");
  const ids = new Set(pads.map((pad) => pad.id));
  if (ids.size !== pads.length || pads.some((pad) => !validPad(pad, pads, settings, pad.id)))
    throw new Error("Les disques doivent rester dans la zone et ne pas se chevaucher.");
  if (pads.length < 2)
    throw new Error("Placez au moins deux disques pour proposer un appui à chaque pied.");
  const candidates = (side) =>
    pads
      .flatMap((pad) =>
        [-0.2, 0, 0.2].flatMap((angle) =>
          [-0.24, 0.02, 0.32].map((y) => {
            const foot = { side, angle, length, x: 0, y: 0 };
            const anchor = toWorld(foot, { x: -0.025, y });
            foot.x = pad.x - anchor.x;
            foot.y = pad.y - anchor.y;
            return foot;
          }),
        ),
      )
      .filter((foot) => fits(foot, settings));
  const rightBuckets = new Map();
  for (const foot of shuffled(candidates("D"), random)) {
    const key = `${Math.floor(foot.x / 20)},${Math.floor(foot.y / 20)}`;
    if (!rightBuckets.has(key)) rightBuckets.set(key, []);
    rightBuckets.get(key).push(foot);
  }
  const poses = [],
    seen = new Set();
  for (const left of shuffled(candidates("G"), random)) {
    const possible = [];
    for (let x = Math.floor(left.x / 20); x <= Math.floor((left.x + maxSpread) / 20); x++) {
      for (
        let y = Math.floor((left.y - maxStagger - length * 0.2) / 20);
        y <= Math.floor((left.y + maxStagger + length * 0.2) / 20);
        y++
      )
        possible.push(...(rightBuckets.get(`${x},${y}`) || []));
    }
    let choices = 0;
    for (const candidate of shuffled(possible, random)) {
      const first = { ...left },
        right = { ...candidate };
      const excess = Math.abs(right.y - first.y) - maxStagger;
      if (excess > 0) {
        if (excess > length * 0.2) continue;
        const shift = (Math.sign(right.y - first.y) * excess) / 2;
        first.y += shift;
        right.y -= shift;
      }
      if (
        right.x <= first.x ||
        right.x - first.x > maxSpread ||
        !fits(first, settings) ||
        !fits(right, settings) ||
        !separateFeet(first, right) ||
        !pads.some((pad) => inFoot(first, pad)) ||
        !pads.some((pad) => inFoot(right, pad))
      )
        continue;
      const key = [first.x, first.y, first.angle, right.x, right.y, right.angle]
        .map((n) => n.toFixed(2))
        .join("/");
      if (seen.has(key)) continue;
      seen.add(key);
      poses.push({ width, height, mode: 3, feet: [first, right], pads });
      if (poses.length >= 400) return poses;
      // Diversifier les deux pieds plutôt que remplir la liste avec le même appui gauche.
      if (++choices >= 4) break;
    }
  }
  if (!poses.length)
    throw new Error(
      "Aucune position possible avec ce plan et ces limites. Rapprochez les disques ou ajustez l’écartement, le décalage et la longueur de pied.",
    );
  return poses;
}
