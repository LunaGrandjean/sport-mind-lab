import { FIGURE_POINTS, curveControl, snapPoint, assessTrace } from "./memoire-liaisons-trace.js";
const SVG_NS = "http://www.w3.org/2000/svg";

const LOCAL_LINKS = [
  ...Array.from({ length: 6 }, (_, i) => [i, (i + 1) % 6]),
  ...Array.from({ length: 6 }, (_, i) => [i, 6]),
];
const CROSS_LINKS = Array.from({ length: 6 }, (_, i) => [i, (i + 2) % 6]);
const OPPOSITE_LINKS = [[0, 3], [1, 4], [2, 5]];
const FIGURE_LEVELS = {
  easy: { label: "Facile", min: 9, max: 12, longLinks: 0, pool: LOCAL_LINKS },
  medium: { label: "Moyen", min: 9, max: 11, longLinks: 2, pool: [...LOCAL_LINKS, ...CROSS_LINKS] },
  hard: { label: "Difficile", min: 10, max: 12, longLinks: 4, pool: [...LOCAL_LINKS, ...CROSS_LINKS, ...OPPOSITE_LINKS] },
};
export const appState = { phase: "menu", difficulty: "easy", exposure: 5, trial: 0, token: 0, figure: [], feedback: false, strokes: [], active: [], cursor: null, assessment: null, modelOnly: false };
const previousFigures = new Map();
let transitionTimer = null;

const menuElement = document.getElementById("menu");
const exerciseElement = document.getElementById("exercise");
const boardElement = document.getElementById("board");
const difficultyInput = document.getElementById("difficulty");
const exposureInput = document.getElementById("exposure");
const feedbackInput = document.getElementById("traceFeedback");
const traceTools = document.getElementById("traceTools");
const traceHelp = document.getElementById("traceHelp");
const traceLegend = document.getElementById("traceLegend");
const finishButton = document.getElementById("finishTrace");
const undoButton = document.getElementById("undoTrace");
const clearButton = document.getElementById("clearTrace");
const modelButton = document.getElementById("modelOnly");

function shuffled(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function linkKey(link) {
  return [link.a, link.b].sort((a, b) => a - b).join("-");
}

function figureSignature(links) {
  return links.map(link => linkKey(link) + (link.curved ? "c" : "s")).sort().join("|");
}

function isConnected(links) {
  const visited = new Set([0]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const { a, b } of links) {
      if (visited.has(a) !== visited.has(b)) {
        visited.add(a);
        visited.add(b);
        changed = true;
      }
    }
  }
  return visited.size === FIGURE_POINTS.length;
}

function isOpposite(link) {
  return link.a < 6 && link.b < 6 && Math.abs(link.a - link.b) === 3;
}

function generateFigure(difficulty) {
  const config = FIGURE_LEVELS[difficulty];
  const candidates = config.pool.map(([a, b]) => ({ a, b, curved: false, bend: 0 }));
  const longKeys = new Set([...CROSS_LINKS, ...OPPOSITE_LINKS].map(([a, b]) => linkKey({ a, b })));
  const selected = [];
  const used = new Set();
  const parents = FIGURE_POINTS.map((_, i) => i);
  const root = i => parents[i] === i ? i : (parents[i] = root(parents[i]));
  const add = link => { selected.push({ ...link }); used.add(linkKey(link)); };

  // Un arbre couvrant garantit que les sept points participent à la figure.
  for (const link of shuffled(candidates)) {
    const a = root(link.a), b = root(link.b);
    if (a !== b) { parents[a] = b; add(link); }
  }
  for (const link of shuffled(candidates.filter(link => longKeys.has(linkKey(link))))) {
    if (selected.filter(item => longKeys.has(linkKey(item))).length >= config.longLinks) break;
    if (!used.has(linkKey(link))) add(link);
  }
  const total = config.min + Math.floor(Math.random() * (config.max - config.min + 1));
  for (const link of shuffled(candidates)) {
    if (selected.length >= total) break;
    if (!used.has(linkKey(link))) add(link);
  }

  if (difficulty === "hard") {
    // Les diamètres sont courbés pour contourner le point central.
    const curves = new Set(selected.filter(isOpposite));
    const curveCount = 3 + Math.floor(Math.random() * 3);
    for (const link of shuffled(selected)) {
      if (curves.size >= curveCount) break;
      curves.add(link);
    }
    for (const link of curves) {
      link.curved = true;
      link.bend = (Math.random() < 0.5 ? -1 : 1) * (0.22 + Math.random() * 0.15);
    }
  }
  return selected;
}

function newFigure(difficulty) {
  const previous = previousFigures.get(difficulty);
  let links;
  for (let attempt = 0; attempt < 40; attempt++) {
    links = generateFigure(difficulty);
    if (figureSignature(links) !== previous) break;
  }
  if (figureSignature(links) === previous) {
    // Même en cas de tirages identiques, éviter deux figures successives égales.
    const removable = links.findIndex((_, i) => isConnected(links.filter((_, j) => j !== i)));
    const unused = FIGURE_LEVELS[difficulty].pool.find(([a, b]) => !links.some(link => linkKey(link) === linkKey({ a, b })));
    links.splice(removable, 1);
    if (unused) {
      const link = { a: unused[0], b: unused[1], curved: false, bend: 0 };
      if (difficulty === "hard") { link.curved = true; link.bend = 0.3; }
      links.push(link);
    }
  }
  previousFigures.set(difficulty, figureSignature(links));
  return links;
}

function svgElement(name, attributes) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function renderFigure(svg, links, colored = true) {
  const lines = svgElement("g", { "data-layer": "links", fill: "none", stroke: "#18212c", "stroke-width": 10, "stroke-linecap": "round" });
  for (const link of links) {
    const a = FIGURE_POINTS[link.a], b = FIGURE_POINTS[link.b];
    if (link.curved) {
      const { x: cx, y: cy } = curveControl(link);
      lines.appendChild(svgElement("path", { d: `M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}` }));
    } else {
      lines.appendChild(svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y }));
    }
  }
  const dots = svgElement("g", { "data-layer": "points" });
  FIGURE_POINTS.forEach(point => dots.appendChild(svgElement("circle", {
    cx: point.x, cy: point.y, r: 24, fill: colored ? point.color : "#000000", stroke: "#ffffff", "stroke-width": 6,
  })));
  svg.replaceChildren(lines, dots);
}

function allStrokes() {
  return [...appState.strokes, ...(appState.active.length > 1 ? [appState.active] : [])];
}
function traceLine(points, attributes = {}) {
  return svgElement("polyline", { points: points.map((point) => `${point.x},${point.y}`).join(" "), fill: "none", stroke: "#1477bc", "stroke-width": 10, "stroke-linecap": "round", "stroke-linejoin": "round", ...attributes });
}
function updateTraceTools() {
  const recall = appState.phase === "recall", correction = appState.phase === "correction";
  traceTools.hidden = !appState.feedback;
  traceTools.style.visibility = recall || correction ? "visible" : "hidden";
  for (const button of [finishButton, undoButton, clearButton]) button.hidden = !recall;
  modelButton.hidden = !correction;
  finishButton.disabled = appState.active.length < 1;
  undoButton.disabled = !appState.active.length && !appState.strokes.length;
  clearButton.disabled = undoButton.disabled;
  modelButton.textContent = appState.modelOnly ? "Voir la comparaison" : "Voir le modèle seul";
  modelButton.setAttribute("aria-pressed", String(appState.modelOnly));
  if (recall) {
    traceHelp.textContent = "Reliez les points par clics. Cliquez librement pour suivre une courbe. Terminez le trait avant de repartir ailleurs.";
    traceLegend.textContent = "Tracé bleu · Alt + clic : sans aimantation · Ctrl/Cmd + Z : annuler le dernier clic.";
  } else if (correction && appState.assessment) {
    const result = appState.assessment;
    traceHelp.textContent = `${result.found} liaison(s) retrouvée(s) sur ${result.total} · ${result.total - result.found} à compléter · ${result.extraStrokes} tracé(s) avec écart.`;
    traceLegend.textContent = appState.modelOnly ? "Modèle d’origine. Revenez à la comparaison pour revoir vos tracés." : "Vert : retrouvés · Rouge : écarts · Orange pointillé : manquants. Une marge est admise pour les courbes approchées par plusieurs clics.";
  }
}
function renderRecall() {
  renderFigure(boardElement, [], false);
  if (!appState.feedback) return;
  const layer = svgElement("g", { "data-layer": "user-traces", "pointer-events": "none" });
  for (const stroke of allStrokes()) layer.append(traceLine(stroke));
  const last = appState.active.at(-1);
  if (last && appState.cursor) layer.append(traceLine([last, appState.cursor], { "stroke-dasharray": "12 12", opacity: 0.55 }));
  if (last) layer.append(svgElement("circle", { cx: last.x, cy: last.y, r: last.node === undefined ? 12 : 32, fill: last.node === undefined ? "#ffffff" : "none", stroke: "#1477bc", "stroke-width": 5 }));
  const waypoints = svgElement("g", { "data-layer": "waypoints", fill: "#ffffff", stroke: "#1477bc", "stroke-width": 4, "pointer-events": "none" });
  for (const stroke of [...appState.strokes, appState.active]) for (const point of stroke) if (point.node === undefined) waypoints.append(svgElement("circle", { cx: point.x, cy: point.y, r: 8 }));
  boardElement.insertBefore(layer, boardElement.lastChild);boardElement.insertBefore(waypoints, boardElement.lastChild);
  updateTraceTools();
}
function renderComparison() {
  renderFigure(boardElement, appState.figure);
  if (!appState.feedback || appState.modelOnly) return;
  const expected = boardElement.querySelector('[data-layer="links"]');
  expected.setAttribute("stroke", "#c8d1d9");expected.setAttribute("stroke-width", "6");
  const layer = svgElement("g", { "data-layer": "comparison", "pointer-events": "none" });
  for (const [parts, color, dash] of [[appState.assessment.correct, "#178045", ""], [appState.assessment.wrong, "#cc3348", ""], [appState.assessment.missing, "#c27a07", "12 10"]]) {
    let d = "", previous = null;
    for (const { a, b } of parts) {
      if (!previous || Math.hypot(previous.x - a.x, previous.y - a.y) > 0.01) d += `M ${a.x} ${a.y} `;
      d += `L ${b.x} ${b.y} `;previous = b;
    }
    const path = svgElement("path", { d, fill: "none", stroke: color, "stroke-width": 11, "stroke-linecap": "round", "stroke-linejoin": "round" });
    if (dash) path.setAttribute("stroke-dasharray", dash);
    layer.append(path);
  }
  boardElement.insertBefore(layer, boardElement.lastChild);
}
function finishTrace() {
  if (appState.phase !== "recall" || !appState.feedback) return;
  if (appState.active.length > 1) appState.strokes.push(appState.active);
  appState.active = [];appState.cursor = null;renderRecall();
}
function undoTrace() {
  if (appState.phase !== "recall" || !appState.feedback) return;
  if (!appState.active.length && appState.strokes.length) appState.active = appState.strokes.pop();
  appState.active.pop();appState.cursor = null;renderRecall();
}
function clearTrace() {
  if (appState.phase !== "recall" || !appState.feedback) return;
  appState.active = [];appState.strokes = [];appState.cursor = null;renderRecall();
}
function boardPoint(event) {
  const matrix = boardElement.getScreenCTM();
  if (!matrix) return null;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  if (point.x < 0 || point.x > 1000 || point.y < 0 || point.y > 800) return null;
  return event.altKey ? { x: point.x, y: point.y } : snapPoint(point);
}

function cancelTrial() {
  clearTimeout(transitionTimer);
  transitionTimer = null;
  appState.token++;
}

function setPhase(phase) {
  appState.phase = phase;
  boardElement.style.visibility = phase === "blank" ? "hidden" : "visible";
  boardElement.setAttribute("aria-hidden", String(phase === "blank"));
  const labels = { memorize: "Mémorisation", blank: "Pause · 3 secondes", recall: "Reproduction", correction: "Correction" };
  const hints = { memorize: "Mémorisez les liaisons.", blank: "La figure a disparu. Patientez 3 secondes.", recall: "Reproduisez au laser · Entrée : correction.", correction: "Espace : nouvelle figure." };
  document.getElementById("phaseLabel").textContent = labels[phase];
  document.getElementById("phaseHint").textContent = hints[phase];
  boardElement.setAttribute("aria-label", phase === "recall" ? "Sept points noirs fixes, sans liaisons" : phase === "correction" ? "Correction : figure colorée et liaisons d’origine" : "Figure colorée à mémoriser");
  if (appState.feedback && phase === "recall") {
    document.getElementById("phaseHint").textContent = "Tracez la reproduction au clic · Entrée : comparer les tracés.";
    boardElement.setAttribute("aria-label", "Sept points noirs fixes. Cliquez pour tracer les liaisons et ajoutez des points intermédiaires libres pour les courbes.");
  }
  if (appState.feedback && phase === "correction") boardElement.setAttribute("aria-label", "Comparaison des tracés : portions retrouvées, écarts et liaisons manquantes.");
  boardElement.classList.toggle("trace-enabled", appState.feedback && phase === "recall");
  updateTraceTools();
}

function showCorrection() {
  if (appState.phase !== "recall") return;
  appState.cursor = null;
  if (appState.feedback) appState.assessment = assessTrace(appState.figure, allStrokes());
  cancelTrial();
  renderComparison();
  setPhase("correction");
}

function launchFigure() {
  cancelTrial();
  const token = appState.token;
  appState.strokes = [];appState.active = [];appState.cursor = null;appState.assessment = null;appState.modelOnly = false;
  appState.figure = newFigure(appState.difficulty);
  appState.trial++;
  renderFigure(boardElement, appState.figure);
  setPhase("memorize");
  document.getElementById("trialInfo").textContent = `${FIGURE_LEVELS[appState.difficulty].label} · ${appState.exposure} s · Figure ${appState.trial}`;
  transitionTimer = setTimeout(() => {
    if (token !== appState.token) return;
    setPhase("blank");
    // Aucun point ni aucune liaison ne reste visible pendant ces trois secondes.
    boardElement.replaceChildren();
    transitionTimer = setTimeout(() => {
      if (token !== appState.token) return;
      renderRecall();
      setPhase("recall");
      transitionTimer = null;
    }, 3000);
  }, appState.exposure * 1000);
}

function startExercise() {
  appState.difficulty = difficultyInput.value;
  appState.exposure = Number(exposureInput.value);
  appState.feedback = feedbackInput.checked;
  exerciseElement.classList.toggle("with-trace", appState.feedback);
  appState.trial = 0;
  menuElement.hidden = true;
  exerciseElement.hidden = false;
  document.body.classList.add("exercise-open");
  // Libérer le focus des boutons : Espace doit lancer une seule figure.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  document.documentElement.requestFullscreen?.().catch(() => {});
  launchFigure();
}

function returnToMenu() {
  cancelTrial();
  appState.phase = "menu";
  appState.strokes = [];appState.active = [];appState.cursor = null;appState.assessment = null;
  boardElement.replaceChildren();
  exerciseElement.hidden = true;
  menuElement.hidden = false;
  document.body.classList.remove("exercise-open");
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  document.getElementById("startExercise").focus();
}

function updatePreview() {
  const simple = LOCAL_LINKS.map(([a, b]) => ({ a, b }));
  const medium = [[0, 5], [0, 1], [4, 3], [3, 2], [5, 6], [6, 1], [4, 6], [6, 2], [6, 3]].map(([a, b]) => ({ a, b }));
  const hard = [
    ...[[0, 4], [0, 2], [0, 6], [6, 3], [5, 3], [1, 3]].map(([a, b]) => ({ a, b })),
    ...[[5, 1], [4, 2], [5, 2], [1, 4]].map(([a, b]) => ({ a, b, curved: true, bend: 0.35 })),
  ];
  const level = difficultyInput.value;
  renderFigure(document.getElementById("menuPreview"), { easy: simple, medium, hard }[level]);
  document.getElementById("previewCaption").textContent = {
    easy: "Exemple du niveau facile, inspiré de la figure 37.",
    medium: "Exemple du niveau moyen, inspiré de la figure 41.",
    hard: "Exemple du niveau difficile, inspiré de la figure 47.",
  }[level];
}

document.getElementById("startExercise").addEventListener("click", startExercise);
document.getElementById("nextFigure").addEventListener("click", launchFigure);
document.getElementById("returnMenu").addEventListener("click", returnToMenu);
finishButton.addEventListener("click", finishTrace);
undoButton.addEventListener("click", undoTrace);
clearButton.addEventListener("click", clearTrace);
modelButton.addEventListener("click", () => {
  if (appState.phase !== "correction") return;
  appState.modelOnly = !appState.modelOnly;renderComparison();updateTraceTools();
});
boardElement.addEventListener("pointerdown", (event) => {
  if (!appState.feedback || appState.phase !== "recall" || event.button !== 0 || !event.isPrimary) return;
  const point = boardPoint(event);if (!point) return;
  event.preventDefault();
  const previous = appState.active.at(-1);
  if (previous && Math.hypot(point.x - previous.x, point.y - previous.y) < 12) { finishTrace();return; }
  appState.active.push(point);appState.cursor = null;renderRecall();
});
boardElement.addEventListener("pointermove", (event) => {
  if (!appState.feedback || appState.phase !== "recall" || !appState.active.length) return;
  appState.cursor = boardPoint(event);renderRecall();
});
boardElement.addEventListener("pointerleave", () => {
  if (appState.phase !== "recall" || !appState.feedback) return;
  appState.cursor = null;renderRecall();
});
difficultyInput.addEventListener("change", updatePreview);
document.addEventListener("keydown", event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && appState.feedback && appState.phase === "recall") {
    event.preventDefault();undoTrace();return;
  }
  if (event.key === "Enter" || event.code === "Enter" || event.code === "NumpadEnter") {
    if (appState.phase !== "menu") {
      event.preventDefault();
      if (!event.repeat) showCorrection();
    }
    return;
  }
  if (event.code === "Escape" || event.key.toLowerCase() === "m") {
    if (appState.phase !== "menu") {
      event.preventDefault();
      event.stopPropagation();
      returnToMenu();
    }
    return;
  }
  if (event.code !== "Space" || event.repeat) return;
  if (appState.phase === "menu" && event.target instanceof Element && event.target.closest("select,input,textarea,button")) return;
  event.preventDefault();
  if (appState.phase === "menu") startExercise();
  else {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    launchFigure();
  }
});
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && appState.phase !== "menu") returnToMenu();
});
window.addEventListener("pagehide", cancelTrial);
updatePreview();
