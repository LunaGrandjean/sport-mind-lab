import {
  PEOPLE,
  difficulty,
  createSession,
  activeAppearances,
  shoot,
  summarize,
} from "./paintball-core.js";

const ids = [
  "menu",
  "settingsForm",
  "people",
  "modeInstructions",
  "menuKeys",
  "gameInstructions",
  "sideGuides",
  "actorRight",
  "shotMarkRight",
  "shootSides",
  "shootLeft",
  "shootRight",
  "sideResults",
  "emptyHint",
  "level",
  "duration",
  "levelHint",
  "menuError",
  "assetStatus",
  "start",
  "menuFullscreen",
  "game",
  "gameInfo",
  "clock",
  "pause",
  "fullscreen",
  "gameMenu",
  "stage",
  "actor",
  "shotMark",
  "overlay",
  "overlayTitle",
  "targetPreview",
  "countdown",
  "overlayText",
  "resume",
  "shoot",
  "shotStatus",
  "results",
  "resultInfo",
  "hits",
  "missed",
  "wrong",
  "empty",
  "resultDetails",
  "resultTargets",
  "errorSummary",
  "errorList",
  "moreErrors",
  "restart",
  "resultMenu",
];
const ui = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
const STORAGE = "sport-mind-lab:paintball:v1";
const seconds = (value) => `${Math.max(0, value).toFixed(1).replace(".", ",")} s`;
export const app = {
  phase: "menu",
  session: null,
  elapsed: 0,
  offset: 0,
  anchor: 0,
  frame: null,
  countdownAnchor: 0,
  countdownRemaining: 3,
  pausedFrom: null,
  assetReady: false,
  starting: false,
  shots: {},
  errors: [],
  errorCount: 0,
};
const selectedMode = () =>
  Number(ui.settingsForm.querySelector('input[name="mode"]:checked').value);
const modeName = (mode) => (mode === 2 ? "Mode 2 · Gauche / droite" : "Mode 1 · Reconnaissance");
const guide = (mode) =>
  mode === 2
    ? "X à gauche · N à droite. Deux cibles : X et N ; aucune cible : ne pas tirer."
    : "Espace pour tirer uniquement sur les personnes choisies.";
const sideName = (side) => (side === "left" ? "à gauche (X)" : "à droite (N)");

function person(id) {
  const image = document.createElement("span");
  image.className = "person";
  image.style.setProperty("--person", id);
  image.setAttribute("role", "img");
  image.setAttribute("aria-label", `Personne ${id}`);
  return image;
}
function targetCards(container, targets) {
  container.replaceChildren();
  for (const id of targets) {
    const card = document.createElement("div"),
      label = document.createElement("small");
    card.className = "target-card";
    label.textContent = `Personne ${id}`;
    card.append(person(id), label);
    container.append(card);
  }
}
for (const id of PEOPLE) {
  const label = document.createElement("label"),
    row = document.createElement("span"),
    input = document.createElement("input");
  label.className = "person-choice";
  row.className = "choice-label";
  input.type = "checkbox";
  input.name = "person";
  input.value = String(id);
  input.checked = id === 1;
  row.append(input, document.createTextNode(`Personne ${id}`));
  label.append(person(id), row);
  ui.people.append(label);
}
const chosen = () =>
  [...ui.people.querySelectorAll("input:checked")].map((input) => Number(input.value));
function save() {
  try {
    localStorage.setItem(
      STORAGE,
      JSON.stringify({
        mode: selectedMode(),
        targets: chosen(),
        level: Number(ui.level.value),
        duration: Number(ui.duration.value),
      }),
    );
  } catch {
    /* La séance fonctionne aussi sans stockage. */
  }
}
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE));
  if (saved) {
    createSession(saved);
    for (const box of ui.people.querySelectorAll("input"))
      box.checked = saved.targets.includes(Number(box.value));
    ui.level.value = saved.level;
    ui.duration.value = saved.duration;
    ui.settingsForm.querySelector(`input[name="mode"][value="${saved.mode || 1}"]`).checked = true;
  }
} catch {
  /* Des réglages anciens ne bloquent pas une séance. */
}
function updateMode() {
  const mode = selectedMode();
  ui.menuKeys.textContent =
    mode === 2 ? "Mode 2 : X à gauche · N à droite." : "Mode 1 : Espace tirer.";
  ui.modeInstructions.textContent =
    mode === 2
      ? "Une ou deux personnes apparaissent aléatoirement, une par côté. X vise à gauche, N vise à droite. Si les deux personnes sont des cibles, appuyez sur X et N, ensemble ou successivement pendant leur apparition. Ne tirez pas sur les autres. Chaque côté est évalué séparément. Choisissez au moins deux personnes pour pouvoir rencontrer deux cibles à la fois. Le bilan et les corrections s’affichent à la fin."
      : "Une seule personne apparaît à la fois, à des endroits aléatoires. Espace = tirer sur la personne visible. Ne tirez pas sur les autres. Le bilan et les corrections s’affichent à la fin.";
}
function levelHint() {
  try {
    ui.levelHint.textContent = `${seconds(difficulty(Number(ui.level.value)).exposure)} par apparition · niveaux sans plafond.`;
  } catch {
    ui.levelHint.textContent = "Choisissez un niveau entier à partir de 1.";
  }
}
function phase(name) {
  app.phase = name;
  document.body.dataset.phase = name;
  ui.menu.hidden = name !== "menu";
  ui.results.hidden = name !== "results";
  const game = ["countdown", "running", "paused"].includes(name);
  ui.game.hidden = !game;
  document.body.classList.toggle("running", game);
  ui.overlay.hidden = name === "running";
  for (const button of [ui.shoot, ui.shootLeft, ui.shootRight])
    button.disabled = name !== "running";
  ui.pause.textContent = name === "paused" ? "Reprendre (P)" : "Pause (P)";
}
function stopFrame() {
  if (app.frame !== null) cancelAnimationFrame(app.frame);
  app.frame = null;
}
async function enterFullscreen() {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      /* L’exercice reste utilisable dans la fenêtre. */
    }
  }
}
async function fullscreen() {
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch {}
  } else await enterFullscreen();
}
function position(element, event) {
  const width = ui.stage.clientWidth,
    height = ui.stage.clientHeight;
  const region = event.side ? width / 2 : width;
  const top = event.side ? 36 : 8;
  const h = Math.max(1, Math.min(330, Math.max(1, height - top) * 0.75, region * 1.1)),
    w = h * 0.6;
  const x =
    (event.side === "right" ? region : 0) + w / 2 + 8 + event.x * Math.max(0, region - w - 16);
  const y = h / 2 + top + event.y * Math.max(0, height - h - top - 8);
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  if (element.classList.contains("actor")) {
    element.style.height = `${h}px`;
    element.style.width = `${w}px`;
  }
}
function render() {
  const current = app.phase === "running" ? activeAppearances(app.session, app.elapsed) : [];
  for (const [actor, side] of [
    [ui.actor, app.session.mode === 2 ? "left" : null],
    [ui.actorRight, "right"],
  ]) {
    const event = current.find((item) => item.side === side);
    actor.hidden = !event;
    if (event) {
      actor.style.setProperty("--person", event.personId);
      position(actor, event);
    }
  }
  for (const [marker, side] of [
    [ui.shotMark, app.session.mode === 2 ? "left" : null],
    [ui.shotMarkRight, "right"],
  ]) {
    const shot = app.shots[side || "main"];
    marker.hidden = app.phase !== "running" || !shot || app.elapsed >= shot.until;
    if (!marker.hidden) position(marker, shot.event || { x: 0.5, y: 0.5, side });
  }
}
function elapsed(now = performance.now()) {
  return Math.min(app.session.duration, app.offset + (now - app.anchor) / 1000);
}
function tick(now) {
  app.frame = null;
  if (app.phase === "countdown") {
    const remaining = Math.max(0, 3 - (now - app.countdownAnchor) / 1000);
    ui.countdown.textContent = String(Math.ceil(remaining));
    if (!remaining) {
      app.anchor = now;
      app.offset = app.elapsed = 0;
      phase("running");
    }
  }
  if (app.phase === "running") {
    app.elapsed = elapsed(now);
    ui.clock.textContent = seconds(app.session.duration - app.elapsed);
    if (app.elapsed >= app.session.duration) {
      finish();
      return;
    }
  }
  render();
  if (["running", "countdown"].includes(app.phase)) app.frame = requestAnimationFrame(tick);
}
async function start() {
  if (app.starting || !app.assetReady || !ui.settingsForm.reportValidity()) return;
  let session;
  try {
    session = createSession({
      mode: selectedMode(),
      targets: chosen(),
      level: Number(ui.level.value),
      duration: Number(ui.duration.value),
    });
  } catch (error) {
    ui.menuError.textContent = error.message;
    return;
  }
  app.starting = true;
  try {
    await enterFullscreen();
    stopFrame();
    app.session = session;
    app.elapsed = app.offset = 0;
    app.shots = {};
    app.errors = [];
    app.countdownAnchor = performance.now();
    app.countdownRemaining = 3;
    ui.menuError.textContent = "";
    ui.gameInfo.textContent = `${modeName(session.mode)} · Niveau ${session.level} · ${session.duration} secondes`;
    ui.sideGuides.hidden = ui.shootSides.hidden = session.mode !== 2;
    ui.shoot.hidden = session.mode === 2;
    ui.gameInstructions.textContent = guide(session.mode);
    ui.clock.textContent = seconds(session.duration);
    ui.overlayTitle.textContent = "Mémorisez vos cibles";
    targetCards(ui.targetPreview, session.targets);
    ui.targetPreview.hidden = false;
    ui.countdown.hidden = false;
    ui.countdown.textContent = "3";
    ui.overlayText.textContent = guide(session.mode);
    ui.resume.hidden = true;
    ui.shotStatus.textContent = "";
    phase("countdown");
    save();
    render();
    if (document.hidden) pause();
    else app.frame = requestAnimationFrame(tick);
  } finally {
    app.starting = false;
  }
}
function pause() {
  if (!["running", "countdown"].includes(app.phase)) return;
  const now = performance.now();
  if (app.phase === "running") {
    app.elapsed = elapsed(now);
    if (app.elapsed >= app.session.duration) {
      finish();
      return;
    }
    app.offset = app.elapsed;
  } else app.countdownRemaining = Math.max(0, 3 - (now - app.countdownAnchor) / 1000);
  app.pausedFrom = app.phase;
  stopFrame();
  phase("paused");
  ui.overlayTitle.textContent = "Exercice en pause";
  ui.targetPreview.hidden = true;
  ui.countdown.hidden = true;
  ui.overlayText.textContent = "Le chronomètre est arrêté. P ou Reprendre pour continuer.";
  ui.resume.hidden = false;
  render();
}
function resume() {
  if (app.phase !== "paused" || document.hidden) return;
  const now = performance.now();
  if (app.pausedFrom === "countdown") {
    app.countdownAnchor = now - (3 - app.countdownRemaining) * 1000;
    ui.overlayTitle.textContent = "Mémorisez vos cibles";
    ui.targetPreview.hidden = false;
    ui.countdown.hidden = false;
    ui.overlayText.textContent = guide(app.session.mode);
    ui.resume.hidden = true;
  } else app.anchor = now;
  phase(app.pausedFrom);
  render();
  app.frame = requestAnimationFrame(tick);
}
function fire(side = null) {
  if (app.phase !== "running") return;
  app.elapsed = elapsed();
  if (app.elapsed >= app.session.duration) {
    finish();
    return;
  }
  const shot = shoot(app.session, app.elapsed, side);
  if (!shot) return;
  app.shots[side || "main"] = {
    until: Math.min(shot.time + 0.16, app.session.duration),
    event: shot.event,
  };
  ui.shotStatus.textContent = `Tir enregistré ${side ? sideName(side) : ""} à ${seconds(shot.time)}.`;
  render();
}
function moreErrors() {
  const next = Math.min(app.errorCount + 30, app.errors.length);
  for (const error of app.errors.slice(app.errorCount, next)) {
    const card = document.createElement("article"),
      text = document.createElement("div"),
      title = document.createElement("strong"),
      detail = document.createElement("p"),
      time = document.createElement("small");
    card.className = "error-card";
    if (error.personId) card.append(person(error.personId));
    title.textContent =
      error.kind === "missed"
        ? "Cible manquée"
        : error.kind === "wrong"
          ? "Mauvaise personne visée"
          : "Tir à vide";
    detail.textContent =
      error.kind === "missed"
        ? `Personne ${error.personId} : il fallait ${error.side ? `appuyer sur ${error.side === "left" ? "X" : "N"}` : "tirer"} pendant son apparition.`
        : error.kind === "wrong"
          ? `Personne ${error.personId} : elle ne faisait pas partie des personnes choisies. Il fallait s’abstenir.`
          : `Aucune personne n’était visible${error.side ? " de ce côté" : ""}. Il fallait attendre une cible.`;
    if (error.side) title.textContent += ` · ${sideName(error.side)}`;
    time.textContent = `${seconds(error.time)} après le début de l’exercice`;
    text.append(title, detail, time);
    card.append(text);
    ui.errorList.append(card);
  }
  app.errorCount = next;
  ui.moreErrors.hidden = next >= app.errors.length;
  ui.moreErrors.textContent = `Afficher la suite (${app.errors.length - next} erreur(s) restante(s))`;
}
function finish() {
  stopFrame();
  app.elapsed = app.session.duration;
  const result = summarize(app.session);
  app.errors = result.errors;
  app.errorCount = 0;
  phase("results");
  ui.resultInfo.textContent = `${modeName(app.session.mode)} · Niveau ${app.session.level} · ${app.session.duration} secondes · ${app.session.mode === 2 ? `${result.waves} vague(s), ` : ""}${result.appearances} apparition(s) de personnes.`;
  ui.emptyHint.textContent =
    app.session.mode === 2 ? "Aucune personne du côté visé" : "Aucune personne visible";
  ui.sideResults.hidden = app.session.mode !== 2;
  ui.sideResults.textContent = ["left", "right"]
    .map((side) => {
      const stats = result.bySide[side];
      return `${sideName(side)} : ${stats.hits} réussite(s), ${stats.missed} cible(s) manquée(s), ${stats.wrong} mauvais tir(s), ${stats.empty} tir(s) à vide`;
    })
    .join(" · ");
  for (const name of ["hits", "missed", "wrong", "empty"])
    ui[name].textContent = String(result[name]);
  ui.resultDetails.textContent = `${result.avoided} apparition(s) de distracteurs laissée(s) passer sans tir. ${result.reaction === null ? "Aucune cible touchée pour calculer le temps de réaction." : `Temps de réaction moyen sur les réussites : ${Math.round(result.reaction * 1000)} ms.`}`;
  targetCards(ui.resultTargets, app.session.targets);
  ui.errorSummary.textContent = result.errors.length
    ? `${result.errors.length} erreur(s) à revoir ci-dessous, dans l’ordre de la séance.`
    : "Aucune erreur sur cette séance.";
  ui.errorList.replaceChildren();
  moreErrors();
  for (const element of [ui.actor, ui.actorRight, ui.shotMark, ui.shotMarkRight])
    element.hidden = true;
  window.scrollTo(0, 0);
}
function menu() {
  stopFrame();
  phase("menu");
  app.session = null;
  app.errors = [];
  window.scrollTo(0, 0);
}
ui.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  start();
});
for (const field of [ui.people, ui.level, ui.duration])
  field.addEventListener("change", () => {
    ui.menuError.textContent = "";
    levelHint();
  });
ui.level.addEventListener("input", levelHint);
for (const button of [ui.menuFullscreen, ui.fullscreen])
  button.addEventListener("click", fullscreen);
for (const button of [ui.gameMenu, ui.resultMenu]) button.addEventListener("click", menu);
ui.restart.addEventListener("click", start);
ui.pause.addEventListener("click", () => (app.phase === "paused" ? resume() : pause()));
ui.resume.addEventListener("click", resume);
ui.shoot.addEventListener("click", () => fire());
ui.shootLeft.addEventListener("click", () => fire("left"));
ui.shootRight.addEventListener("click", () => fire("right"));
for (const radio of ui.settingsForm.querySelectorAll('input[name="mode"]'))
  radio.addEventListener("change", () => {
    ui.menuError.textContent = "";
    updateMode();
  });
ui.moreErrors.addEventListener("click", moreErrors);
document.addEventListener("keydown", (event) => {
  const key = event.key.toLowerCase();
  const playing = ["running", "countdown", "paused"].includes(app.phase);
  const gameSpace = event.code === "Space" && playing;
  const sideKey = playing && app.session.mode === 2 && ["x", "n"].includes(key);
  // Bloquer aussi l’activation native d’un bouton focalisé quand une touche est maintenue.
  if (gameSpace || sideKey) event.preventDefault();
  if (
    event.repeat ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    (event.target instanceof Element && event.target.closest("input,select,textarea"))
  )
    return;
  if (gameSpace) {
    if (app.session.mode === 1) fire();
  } else if (sideKey) {
    fire(key === "x" ? "left" : "right");
  } else if (key === "p" && ["running", "countdown", "paused"].includes(app.phase)) {
    event.preventDefault();
    app.phase === "paused" ? resume() : pause();
  } else if ((key === "m" || event.key === "Escape") && app.phase !== "menu") {
    event.preventDefault();
    menu();
  } else if (key === "f") {
    event.preventDefault();
    fullscreen();
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
document.addEventListener("fullscreenchange", () => {
  for (const button of [ui.menuFullscreen, ui.fullscreen])
    button.textContent = document.fullscreenElement ? "Quitter le plein écran" : "Plein écran (F)";
  if (app.session) render();
});
new ResizeObserver(() => {
  if (app.session) render();
}).observe(ui.stage);
const image = new Image();
image.onload = () => {
  app.assetReady = true;
  ui.start.disabled = false;
  ui.assetStatus.textContent = "";
};
image.onerror = () => {
  ui.assetStatus.textContent =
    "Impossible de charger les personnages. Rechargez la page pour réessayer.";
};
image.src = new URL("./paintball-assets/personnages.png", import.meta.url).href;
levelHint();
updateMode();
phase("menu");
