import { COLORS, SOLE, TOES, PAD_RADIUS, inFoot } from "./appuis-colores-core.js";
const color = (id) => COLORS.find((item) => item.id === id)?.value || "#6e7683";

export function viewport(canvas, world) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min((rect.width - 40) / world.width, (rect.height - 40) / world.height);
  return {
    rect,
    scale,
    x: (rect.width - world.width * scale) / 2,
    y: (rect.height - world.height * scale) / 2,
  };
}
export function boardPoint(canvas, world, event) {
  const view = viewport(canvas, world);
  return {
    x: (event.clientX - view.rect.left - view.x) / view.scale,
    y: (event.clientY - view.rect.top - view.y) / view.scale,
  };
}
function shape(ctx) {
  ctx.beginPath();
  const last = SOLE.at(-1),
    first = SOLE[0];
  ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  SOLE.forEach(([x, y], i) => {
    const next = SOLE[(i + 1) % SOLE.length];
    ctx.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
  });
  ctx.closePath();
  for (const [x, y, rx, ry] of TOES) {
    ctx.moveTo(x + rx, y);
    ctx.ellipse(x, y, rx, ry, 0, 0, -Math.PI * 2, true);
  }
}
function drawFoot(ctx, foot, pose, scale) {
  ctx.save();
  ctx.translate(foot.x, foot.y);
  ctx.rotate(foot.angle);
  ctx.scale(foot.length * (foot.side === "G" ? 1 : -1), foot.length);
  shape(ctx);
  const beige = ctx.createLinearGradient(-0.2, 0, 0.2, 0);
  beige.addColorStop(0, "#e4be94");
  beige.addColorStop(0.5, "#f5dfc2");
  beige.addColorStop(1, "#e8c39c");
  ctx.fillStyle = beige;
  ctx.fill();
  ctx.save();
  ctx.clip();
  if (pose.mode !== 3) {
    for (const zone of foot.zones) {
      ctx.beginPath();
      ctx.arc(zone.x, zone.y, zone.radius, 0, Math.PI * 2);
      ctx.fillStyle = color(zone.color);
      ctx.fill();
    }
  } else {
    // Revenir aux centimètres du plan tout en conservant le masque exact de la plante du pied.
    ctx.scale((foot.side === "G" ? 1 : -1) / foot.length, 1 / foot.length);
    ctx.rotate(-foot.angle);
    ctx.translate(-foot.x, -foot.y);
    for (const pad of pose.pads) {
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, PAD_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = color(pad.color);
      ctx.fill();
    }
  }
  ctx.restore();
  shape(ctx);
  ctx.strokeStyle = "#946d48";
  ctx.lineWidth = 1.2 / (scale * foot.length);
  ctx.stroke();
  ctx.restore();
  ctx.save();
  ctx.fillStyle = "#243b4c";
  ctx.font = `700 ${Math.max(3, 16 / scale)}px Arial`;
  ctx.textAlign = "center";
  ctx.fillText(foot.side, foot.x, foot.y + foot.length * 0.65);
  ctx.restore();
}
function grid(ctx, world, scale) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, world.width, world.height);
  ctx.strokeStyle = "#dae5e7";
  ctx.lineWidth = 1 / scale;
  ctx.beginPath();
  for (let x = 0; x <= world.width; x += 10) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, world.height);
  }
  for (let y = 0; y <= world.height; y += 10) {
    ctx.moveTo(0, y);
    ctx.lineTo(world.width, y);
  }
  ctx.stroke();
  ctx.strokeStyle = "#7b969d";
  ctx.strokeRect(0, 0, world.width, world.height);
  ctx.font = `${11 / scale}px Arial`;
  ctx.fillStyle = "#47636d";
  ctx.textAlign = "center";
  const step = Math.max(10, Math.ceil(32 / (10 * scale)) * 10);
  for (let x = 0; x <= world.width; x += step) ctx.fillText(String(x), x, -6 / scale);
  ctx.textAlign = "right";
  for (let y = 0; y <= world.height; y += step) ctx.fillText(String(y), -6 / scale, y + 3 / scale);
}
export function draw(
  canvas,
  world,
  { editor = false, pose = null, selected = null, show = true } = {},
) {
  const view = viewport(canvas, world),
    dpr = Math.min(devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(view.rect.width * dpr)),
    height = Math.max(1, Math.round(view.rect.height * dpr));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#f6f9fa";
  ctx.fillRect(0, 0, view.rect.width, view.rect.height);
  if (!show) return;
  ctx.save();
  ctx.translate(view.x, view.y);
  ctx.scale(view.scale, view.scale);
  if (editor || pose?.mode === 3) grid(ctx, world, view.scale);
  if (editor || pose?.mode === 3) {
    for (const pad of world.pads || pose?.pads || []) {
      const covered = pose?.feet.some((foot) => inFoot(foot, pad));
      ctx.beginPath();
      ctx.arc(pad.x, pad.y, PAD_RADIUS, 0, Math.PI * 2);
      ctx.globalAlpha = editor ? 1 : covered ? 0.18 : 0.32;
      ctx.fillStyle = color(pad.color);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = selected === pad.id ? "#163a51" : "#ffffff";
      ctx.lineWidth = (selected === pad.id ? 3 : 1.5) / view.scale;
      ctx.stroke();
    }
  }
  if (pose) for (const foot of pose.feet) drawFoot(ctx, foot, pose, view.scale);
  ctx.restore();
}
