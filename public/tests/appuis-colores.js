import {
  COLORS,
  PAD_RADIUS,
  randomPose,
  validPad,
  newPadPosition,
  floorPoses,
} from "./appuis-colores-core.js";
import { draw, boardPoint } from "./appuis-colores-render.js";
const ids = [
  "menu",
  "settingsForm",
  "floorSettings",
  "colorSettings",
  "colors",
  "colorError",
  "floorWidth",
  "floorHeight",
  "footLength",
  "maxSpread",
  "maxStagger",
  "savedPlan",
  "startButton",
  "menuFullscreen",
  "editor",
  "editorMenu",
  "plan",
  "palette",
  "selection",
  "selectedColor",
  "padX",
  "padY",
  "removePad",
  "snap",
  "padCount",
  "editorError",
  "validatePlan",
  "game",
  "gameMode",
  "editPlan",
  "fullscreen",
  "gameMenu",
  "stage",
  "board",
  "phaseHint",
  "correction",
  "toggle",
];
const ui = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
const STORAGE = "sport-mind-lab:appuis-colores:v1";
const MODES = {
  1: "Placement libre",
  2: "Côte à côte ou en fente",
  3: "Mes disques au sol · échelle en cm",
};
export const app = {
  phase: "menu",
  mode: 1,
  pads: [],
  settings: null,
  pose: null,
  poses: [],
  lastIndex: -1,
  selected: null,
  drag: null,
  visible: true,
  correction: false,
  starting: false,
};

for (const color of COLORS) {
  const label = document.createElement("label"),
    box = document.createElement("input");
  box.type = "checkbox";
  box.value = color.id;
  box.name = "color";
  box.checked = ["red", "green", "blue"].includes(color.id);
  const swatch = document.createElement("span");
  swatch.className = "swatch";
  swatch.style.background = color.value;
  label.append(box, swatch, document.createTextNode(color.label));
  ui.colors.append(label);
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.color = color.id;
  button.setAttribute("aria-label", `Ajouter un disque ${color.label.toLowerCase()}`);
  button.append(swatch.cloneNode(), document.createTextNode(color.label));
  button.addEventListener("click", () => addPad(color.id));
  ui.palette.append(button);
}
const chosenColors = () => [...ui.colors.querySelectorAll("input:checked")].map((box) => box.value);
function readSettings() {
  ui.floorWidth.setCustomValidity("");
  ui.floorHeight.setCustomValidity("");
  if (app.mode === 3 && app.pads.some((pad) => pad.x + PAD_RADIUS > Number(ui.floorWidth.value)))
    ui.floorWidth.setCustomValidity("Déplacez les disques avant de réduire la largeur de la zone.");
  if (app.mode === 3 && app.pads.some((pad) => pad.y + PAD_RADIUS > Number(ui.floorHeight.value)))
    ui.floorHeight.setCustomValidity(
      "Déplacez les disques avant de réduire la profondeur de la zone.",
    );
  if (!ui.settingsForm.reportValidity()) return null;
  return {
    width: Number(ui.floorWidth.value),
    height: Number(ui.floorHeight.value),
    length: Number(ui.footLength.value),
    maxSpread: Number(ui.maxSpread.value),
    maxStagger: Number(ui.maxStagger.value),
  };
}
function save() {
  try {
    localStorage.setItem(
      STORAGE,
      JSON.stringify({
        mode: app.mode,
        colors: chosenColors(),
        pads: app.pads,
        snap: ui.snap.checked,
        fields: Object.fromEntries(
          ["floorWidth", "floorHeight", "footLength", "maxSpread", "maxStagger"].map((id) => [
            id,
            ui[id].value,
          ]),
        ),
      }),
    );
  } catch {
    ui.savedPlan.textContent =
      "Le plan reste utilisable, mais ce navigateur n’a pas pu l’enregistrer.";
  }
}
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE));
    if (!saved) return;
    for (const id of ["floorWidth", "floorHeight", "footLength", "maxSpread", "maxStagger"]) {
      const field = ui[id],
        value = Number(saved.fields?.[id]);
      if (Number.isFinite(value) && value >= Number(field.min) && value <= Number(field.max))
        field.value = String(value);
    }
    const world = { width: Number(ui.floorWidth.value), height: Number(ui.floorHeight.value) };
    if (
      Array.isArray(saved.pads) &&
      new Set(saved.pads.map((p) => p?.id)).size === saved.pads.length &&
      saved.pads.every((p) => p && typeof p.id === "string" && validPad(p, saved.pads, world, p.id))
    )
      app.pads = saved.pads;
    if (
      Array.isArray(saved.colors) &&
      saved.colors.length &&
      saved.colors.every((id) => COLORS.some((c) => c.id === id))
    ) {
      for (const box of ui.colors.querySelectorAll("input"))
        box.checked = saved.colors.includes(box.value);
    }
    if ([1, 2, 3].includes(saved.mode)) app.mode = saved.mode;
    if (typeof saved.snap === "boolean") ui.snap.checked = saved.snap;
  } catch {
    /* Une préférence ancienne ou incomplète ne bloque pas une nouvelle séance. */
  }
}
function updateMode() {
  for (const radio of ui.settingsForm.querySelectorAll("input[name=mode]"))
    radio.checked = Number(radio.value) === app.mode;
  ui.floorSettings.hidden = app.mode !== 3;
  ui.colorSettings.hidden = app.mode === 3;
  for (const field of ui.floorSettings.querySelectorAll("input")) field.disabled = app.mode !== 3;
  ui.startButton.textContent =
    app.mode === 3 ? "Placer les disques sur le plan" : "Afficher une combinaison";
  ui.savedPlan.textContent = app.pads.length
    ? `${app.pads.length} disque(s) conservé(s) dans ce navigateur.`
    : "Votre plan sera conservé dans ce navigateur.";
}
function phase(name) {
  app.phase = name;
  ui.menu.hidden = name !== "menu";
  ui.editor.hidden = name !== "editor";
  ui.game.hidden = name !== "game";
  document.body.classList.toggle("running", name === "game");
  document.body.dataset.phase = name;
}
function redraw() {
  if (app.phase === "editor")
    draw(ui.plan, { ...app.settings, pads: app.pads }, { editor: true, selected: app.selected });
  if (app.phase === "game" && app.pose)
    draw(ui.board, app.pose, { pose: app.pose, show: app.visible });
}
function select(id) {
  app.selected = id;
  const pad = app.pads.find((item) => item.id === id);
  ui.selection.hidden = !pad;
  if (pad) {
    ui.selectedColor.textContent = COLORS.find((c) => c.id === pad.color).label;
    for (const [field, coordinate, maximum] of [
      [ui.padX, pad.x, app.settings.width],
      [ui.padY, pad.y, app.settings.height],
    ]) {
      field.min = String(PAD_RADIUS);
      field.max = String(maximum - PAD_RADIUS);
      field.step = ui.snap.checked ? "1" : "0.1";
      field.value = String(Math.round(coordinate * 10) / 10);
    }
  }
  ui.padCount.textContent = `${app.pads.length} disque(s) · diamètre fixe : 8 cm.`;
  redraw();
}
function openEditor() {
  const settings = readSettings();
  if (!settings) return;
  app.settings = settings;
  app.drag = null;
  app.poses = [];
  app.lastIndex = -1;
  phase("editor");
  ui.editorError.textContent = "";
  select(null);
  window.scrollTo(0, 0);
}
function addPad(color) {
  const point = newPadPosition(app.pads, app.settings);
  if (!point) {
    ui.editorError.textContent =
      "Il n’y a plus de place libre pour un disque. Agrandissez le plan dans les réglages.";
    return;
  }
  const pad = { ...point, color, id: crypto.randomUUID() };
  app.pads.push(pad);
  app.poses = [];
  ui.editorError.textContent = "";
  select(pad.id);
  save();
}
function removePad() {
  app.pads = app.pads.filter((pad) => pad.id !== app.selected);
  app.poses = [];
  ui.editorError.textContent = "";
  select(null);
  save();
}
function movePad(x, y) {
  const pad = app.pads.find((p) => p.id === app.selected);
  if (!pad) return;
  const moved = { ...pad, x, y };
  if (!validPad(moved, app.pads, app.settings, pad.id)) {
    ui.editorError.textContent =
      "Le disque doit rester dans le plan, sans chevaucher un autre disque.";
    return;
  }
  Object.assign(pad, moved);
  app.poses = [];
  ui.editorError.textContent = "";
  select(pad.id);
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
function nextPose() {
  if (app.mode === 3) {
    const count = app.poses.length;
    let index = Math.floor(Math.random() * (count - (app.lastIndex >= 0 && count > 1 ? 1 : 0)));
    if (count > 1 && app.lastIndex >= 0 && index >= app.lastIndex) index++;
    app.lastIndex = index;
    app.pose = app.poses[index];
  } else {
    app.pose = randomPose(
      app.mode,
      chosenColors(),
      Math.max(0.3, ui.stage.clientWidth / Math.max(1, ui.stage.clientHeight)),
    );
  }
  app.visible = true;
  app.correction = false;
  updateToggle();
  redraw();
}
function updateToggle() {
  ui.toggle.textContent =
    app.visible && !app.correction ? "Masquer · Espace" : "Nouvelle combinaison · Espace";
  ui.correction.disabled = app.visible;
  ui.phaseHint.textContent = app.correction
    ? "Correction : voici la même combinaison. Espace affiche une nouvelle combinaison."
    : app.visible
      ? "Reproduisez les appuis. Espace masque cette combinaison."
      : "Combinaison masquée. Entrée la réaffiche ; Espace affiche une nouvelle combinaison.";
  ui.board.setAttribute(
    "aria-label",
    app.visible
      ? "Deux plantes de pieds colorées : G pour gauche, D pour droite."
      : "Combinaison masquée.",
  );
}
async function start() {
  if (app.starting) return;
  if (app.mode !== 3 && !chosenColors().length) {
    ui.colorError.textContent = "Choisissez au moins une couleur.";
    return;
  }
  app.starting = true;
  try {
    await enterFullscreen();
    phase("game");
    ui.gameMode.textContent = MODES[app.mode];
    ui.editPlan.hidden = app.mode !== 3;
    nextPose();
    save();
  } finally {
    app.starting = false;
  }
}
function toggle() {
  if (app.phase !== "game") return;
  if (app.visible && !app.correction) {
    app.visible = false;
    updateToggle();
    redraw();
  } else nextPose();
}
function showCorrection() {
  if (app.phase !== "game" || app.visible || !app.pose) return;
  app.visible = true;
  app.correction = true;
  updateToggle();
  redraw();
}
function menu() {
  app.drag = null;
  phase("menu");
  updateMode();
  save();
  window.scrollTo(0, 0);
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}
ui.settingsForm.addEventListener("submit", (event) => {
  event.preventDefault();
  ui.colorError.textContent = "";
  if (app.mode === 3) openEditor();
  else start();
});
for (const radio of ui.settingsForm.querySelectorAll("input[name=mode]"))
  radio.addEventListener("change", () => {
    app.mode = Number(radio.value);
    updateMode();
    save();
  });
ui.colors.addEventListener("change", () => {
  ui.colorError.textContent = "";
  save();
});
ui.validatePlan.addEventListener("click", () => {
  try {
    app.poses = floorPoses(app.settings, app.pads);
    app.lastIndex = -1;
    ui.editorError.textContent = "";
    start();
  } catch (error) {
    ui.editorError.textContent = error.message;
  }
});
for (const button of [ui.editorMenu, ui.gameMenu]) button.addEventListener("click", menu);
for (const button of [ui.menuFullscreen, ui.fullscreen])
  button.addEventListener("click", fullscreen);
ui.editPlan.addEventListener("click", openEditor);
ui.toggle.addEventListener("click", toggle);
ui.correction.addEventListener("click", showCorrection);
ui.removePad.addEventListener("click", removePad);
ui.snap.addEventListener("change", () => {
  select(app.selected);
  save();
});
for (const input of [ui.padX, ui.padY])
  input.addEventListener("change", () => {
    movePad(Number(ui.padX.value), Number(ui.padY.value));
    select(app.selected);
    save();
  });
ui.plan.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  const point = boardPoint(ui.plan, app.settings, event);
  const pad = [...app.pads]
    .reverse()
    .find((p) => Math.hypot(p.x - point.x, p.y - point.y) <= PAD_RADIUS);
  select(pad?.id || null);
  if (pad) {
    event.preventDefault();
    ui.plan.focus({ preventScroll: true });
    app.drag = { pointerId: event.pointerId, x: pad.x - point.x, y: pad.y - point.y };
    ui.plan.setPointerCapture(event.pointerId);
  }
});
ui.plan.addEventListener("pointermove", (event) => {
  if (!app.drag || event.pointerId !== app.drag.pointerId) return;
  const point = boardPoint(ui.plan, app.settings, event),
    unit = ui.snap.checked ? 1 : 0.1;
  const position = (n, maximum) =>
    Math.max(PAD_RADIUS, Math.min(maximum - PAD_RADIUS, Math.round(n / unit) * unit));
  movePad(
    position(point.x + app.drag.x, app.settings.width),
    position(point.y + app.drag.y, app.settings.height),
  );
});
for (const name of ["pointerup", "pointercancel", "lostpointercapture"])
  ui.plan.addEventListener(name, () => {
    if (app.drag) {
      app.drag = null;
      save();
    }
  });
document.addEventListener("keydown", (event) => {
  const editing = event.target instanceof Element && event.target.closest("input,select,textarea");
  if (event.key === "Escape" && app.phase !== "menu") {
    event.preventDefault();
    menu();
    return;
  }
  if (editing || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.key.toLowerCase() === "m" && app.phase !== "menu") {
    event.preventDefault();
    menu();
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    fullscreen();
  } else if (event.key.toLowerCase() === "e" && app.phase === "game" && app.mode === 3) {
    event.preventDefault();
    openEditor();
  } else if (
    (event.key === "Delete" || event.key === "Backspace") &&
    app.phase === "editor" &&
    app.selected
  ) {
    event.preventDefault();
    removePad();
  } else if (event.key === "Enter" && app.phase === "game") {
    event.preventDefault();
    showCorrection();
  } else if (event.code === "Space" && app.phase === "game") {
    event.preventDefault();
    toggle();
  }
});
document.addEventListener("fullscreenchange", () => {
  for (const button of [ui.menuFullscreen, ui.fullscreen])
    button.textContent = document.fullscreenElement ? "Quitter le plein écran" : "Plein écran";
  redraw();
});
new ResizeObserver(redraw).observe(ui.stage);
new ResizeObserver(redraw).observe(ui.plan);
window.addEventListener("resize", redraw);
restore();
updateMode();
