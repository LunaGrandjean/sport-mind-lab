export const FIGURE_POINTS = Object.freeze(
  [
    { x: 500, y: 100, color: "#c14681" },
    { x: 760, y: 250, color: "#2478bd" },
    { x: 760, y: 550, color: "#719e43" },
    { x: 500, y: 700, color: "#c52e4d" },
    { x: 240, y: 550, color: "#7c4392" },
    { x: 240, y: 250, color: "#db702f" },
    { x: 500, y: 400, color: "#e2b81e" },
  ].map((point) => Object.freeze(point)),
);

// Une marge voisine du rayon d'un point accepte les courbes approchées par quelques clics.
export const TRACE_TOLERANCE = 30;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function curveControl(link) {
  const a = FIGURE_POINTS[link.a],
    b = FIGURE_POINTS[link.b];
  return {
    x: Math.max(65, Math.min(935, (a.x + b.x) / 2 - (b.y - a.y) * link.bend)),
    y: Math.max(65, Math.min(735, (a.y + b.y) / 2 + (b.x - a.x) * link.bend)),
  };
}
export function linkPoints(link) {
  const a = FIGURE_POINTS[link.a],
    b = FIGURE_POINTS[link.b];
  if (!link.curved) return [a, b];
  const c = curveControl(link);
  return Array.from({ length: 65 }, (_, i) => {
    const t = i / 64,
      u = 1 - t;
    return {
      x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
      y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    };
  });
}
export function snapPoint(point) {
  let best = null,
    nearest = 30;
  FIGURE_POINTS.forEach((node, id) => {
    const gap = distance(point, node);
    if (gap < nearest) {
      best = { x: node.x, y: node.y, node: id };
      nearest = gap;
    }
  });
  return best || { x: point.x, y: point.y };
}
function segments(points) {
  return points
    .slice(1)
    .map((b, i) => ({ a: points[i], b }))
    .filter(({ a, b }) => distance(a, b) > 1e-6);
}
function pointDistance(point, lines) {
  let closest = Infinity;
  for (const { a, b } of lines) {
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)),
    );
    closest = Math.min(closest, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return closest;
}
function subdivide(lines) {
  return lines.flatMap(({ a, b }) => {
    const count = Math.max(1, Math.ceil(distance(a, b) / 8));
    const at = (t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    return Array.from({ length: count }, (_, i) => ({ a: at(i / count), b: at((i + 1) / count) }));
  });
}
const middle = ({ a, b }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function assessTrace(figure, strokes, tolerance = TRACE_TOLERANCE) {
  const expected = figure.map((link) => segments(linkPoints(link)));
  const allExpected = expected.flat();
  const submitted = strokes.map(segments),
    allSubmitted = submitted.flat();
  const correct = [],
    wrong = [],
    missing = [];
  let extraStrokes = 0;
  for (const stroke of submitted) {
    let extraLength = 0;
    for (const part of subdivide(stroke)) {
      if (pointDistance(middle(part), allExpected) <= tolerance) correct.push(part);
      else {
        wrong.push(part);
        extraLength += distance(part.a, part.b);
      }
    }
    if (extraLength > 0) extraStrokes++;
  }
  const links = expected.map((lines, index) => {
    let total = 0,
      covered = 0;
    for (const part of subdivide(lines)) {
      const length = distance(part.a, part.b);
      total += length;
      if (pointDistance(middle(part), allSubmitted) <= tolerance) covered += length;
      else missing.push(part);
    }
    const points = linkPoints(figure[index]);
    const complete =
      covered / total >= 0.92 &&
      pointDistance(points[0], allSubmitted) <= tolerance &&
      pointDistance(points.at(-1), allSubmitted) <= tolerance;
    return { index, complete, coverage: total ? covered / total : 0 };
  });
  return {
    links,
    found: links.filter((link) => link.complete).length,
    total: figure.length,
    extraStrokes,
    correct,
    wrong,
    missing,
  };
}
