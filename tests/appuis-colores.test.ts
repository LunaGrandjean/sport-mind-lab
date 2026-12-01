import { describe, expect, test } from "bun:test";
import {
  COLORS,
  PAD_RADIUS,
  randomPose,
  toWorld,
  inFoot,
  fits,
  separateFeet,
  validPad,
  newPadPosition,
  floorPoses,
} from "../public/tests/appuis-colores-core.js";
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}
const settings = { width: 120, height: 100, length: 26, maxSpread: 60, maxStagger: 40 };
const pads = [
  { id: "a", x: 35, y: 25, color: "red" },
  { id: "b", x: 35, y: 50, color: "blue" },
  { id: "c", x: 35, y: 75, color: "green" },
  { id: "d", x: 70, y: 25, color: "yellow" },
  { id: "e", x: 70, y: 50, color: "purple" },
  { id: "f", x: 70, y: 75, color: "orange" },
];
describe("Appuis colorés", () => {
  test("mode libre : les deux côtés peuvent être inversés, avec des tailles différentes et les seules couleurs choisies", () => {
    const orders = new Set<boolean>();
    for (let seed = 0; seed < 100; seed++) {
      for (const aspect of [0.5, 1.4, 3]) {
        const pose = randomPose(1, ["red", "blue"], aspect, seeded(seed));
        expect(pose.feet.map((foot) => foot.side)).toEqual(["G", "D"]);
        expect(pose.feet.every((foot) => fits(foot, pose))).toBe(true);
        expect(separateFeet(pose.feet[0], pose.feet[1])).toBe(true);
        orders.add(pose.feet[0].x < pose.feet[1].x);
        expect(pose.feet[0].length).not.toBe(pose.feet[1].length);
        for (const foot of pose.feet)
          expect(foot.zones.every((zone) => ["red", "blue"].includes(zone.color))).toBe(true);
      }
    }
    expect(orders.size).toBe(2);
    expect(() => randomPose(1, [])).toThrow();
  });
  test("mode fente : G reste à gauche, D à droite, avec différentes profondeurs et six couleurs possibles", () => {
    let staggered = 0;
    for (let seed = 0; seed < 100; seed++) {
      const pose = randomPose(
        2,
        COLORS.map((c) => c.id),
        1,
        seeded(seed),
      );
      expect(pose.feet[0].x).toBeLessThan(pose.feet[1].x);
      expect(separateFeet(pose.feet[0], pose.feet[1])).toBe(true);
      expect(pose.feet.every((foot) => fits(foot, pose))).toBe(true);
      expect(new Set(pose.feet.flatMap((f) => f.zones.map((z) => z.color))).size).toBe(6);
      if (Math.abs(pose.feet[0].y - pose.feet[1].y) > 10) staggered++;
    }
    expect(staggered).toBeGreaterThan(30);
  });
  test("la géométrie des appuis suit la rotation et le miroir G/D", () => {
    for (const side of ["G", "D"]) {
      const foot = { side, x: 60, y: 50, length: 26, angle: 0.2 };
      for (const y of [-0.24, 0.02, 0.32])
        expect(inFoot(foot, toWorld(foot, { x: -0.025, y }))).toBe(true);
      expect(inFoot(foot, { x: 0, y: 0 })).toBe(false);
    }
  });
  test("mode plan : les disques restent fixes, chaque pied a un vrai appui, les écartements et la taille sont à l'échelle", () => {
    const original = JSON.stringify(pads),
      poses = floorPoses(settings, pads, seeded(9));
    expect(poses.length).toBeGreaterThan(10);
    expect(PAD_RADIUS * 2).toBe(8);
    for (const pose of poses) {
      const [left, right] = pose.feet;
      expect(left.side).toBe("G");
      expect(right.side).toBe("D");
      expect(right.x - left.x).toBeGreaterThan(0);
      expect(right.x - left.x).toBeLessThanOrEqual(settings.maxSpread);
      expect(Math.abs(right.y - left.y)).toBeLessThanOrEqual(settings.maxStagger + 1e-8);
      expect(separateFeet(left, right)).toBe(true);
      for (const foot of pose.feet) {
        expect(foot.length).toBe(26);
        expect(fits(foot, settings)).toBe(true);
        expect(pads.some((pad) => inFoot(foot, pad))).toBe(true);
      }
      expect(pose.pads).toEqual(pads);
    }
    expect(JSON.stringify(pads)).toBe(original);
  });
  test("les pieds peuvent rester alignés même si les disques sont légèrement décalés", () => {
    const plan = [
      { id: "l", x: 40, y: 50, color: "red" },
      { id: "r", x: 70, y: 51.5, color: "blue" },
    ];
    const poses = floorPoses({ ...settings, maxStagger: 0 }, plan, seeded(2));
    expect(poses.every((p) => Math.abs(p.feet[0].y - p.feet[1].y) < 1e-8)).toBe(true);
  });
  test("les plans impossibles et les disques qui se chevauchent sont refusés sans inventer d'appui", () => {
    expect(() => floorPoses(settings, [])).toThrow();
    expect(() =>
      floorPoses(settings, [pads[0], { ...pads[1], x: pads[0].x, y: pads[0].y }]),
    ).toThrow();
    expect(() =>
      floorPoses({ ...settings, width: 300 }, [
        { ...pads[0], x: 30 },
        { ...pads[1], x: 260 },
      ]),
    ).toThrow();
    expect(() => floorPoses({ ...settings, length: 1 }, pads)).toThrow();
    expect(validPad({ ...pads[0], x: 0 }, [], settings)).toBe(false);
    expect(validPad({ ...pads[0], x: NaN }, [], settings)).toBe(false);
  });
  test("l'ajout n'impose pas de plafond de disques et respecte le diamètre de 8 cm", () => {
    const plan = [];
    for (let id = 0; id < 35; id++) {
      const point = newPadPosition(plan, settings);
      expect(point).not.toBeNull();
      const pad = { ...point!, id: String(id), color: "red" };
      expect(validPad(pad, plan, settings)).toBe(true);
      plan.push(pad);
    }
    expect(plan).toHaveLength(35);
  });
});
