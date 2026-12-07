import test from "node:test";
import assert from "node:assert/strict";
import { HFOV, focal, handDistance, aimTilt, palmCenter, sampleDisparity, depthScale, marchRay } from "./depth.js";

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

// A hand whose palm (wrist → middle knuckle) is `len` px on screen and `dz` px deep, frame 1000×1000.
function hand(len, dz = 0) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[9] = { x: 0.5, y: 0.5 - len / 1000, z: dz / 1000 };
  return lm;
}

test("focal length: half the frame over tan(half the field of view), times the camera's zoom", () => {
  near(focal(1000), 500 / Math.tan(HFOV / 2), 1e-9);
  near(focal(1000, 2), 1000 / Math.tan(HFOV / 2), 1e-9);
});

test("hand distance from palm size: 9 cm palm, 90 px at f = 1000 px → 1 m", () => {
  near(handDistance(hand(90), 1000, 1000, 1000), 1, 1e-9);
  near(handDistance(hand(45), 1000, 1000, 1000), 2, 1e-9, "half the size, twice as far");
});

test("a palm tilted away isn't mistaken for a farther one", () => {
  const tilted = hand(90 * Math.cos(Math.PI / 4), 90 * Math.sin(Math.PI / 4));
  near(handDistance(tilted, 1000, 1000, 1000), 1, 1e-9);
});

test("tilt: 0 flat to the camera, positive pointing into the room", () => {
  near(aimTilt(hand(90), 1000, 1000), 0, 1e-9);
  near(aimTilt(hand(50, 50), 1000, 1000), 1, 1e-9);
  assert.ok(aimTilt(hand(50, -50), 1000, 1000) < 0);
});

test("palm center averages wrist and knuckles", () => {
  const lm = hand(100);
  const c = palmCenter(lm, 1000, 1000);
  near(c.x, 500, 1e-9); near(c.y, 480, 1e-9);
});

test("disparity sample is a median: one stray pixel doesn't move it", () => {
  const map = { w: 10, h: 10, data: new Float32Array(100).fill(2) };
  map.data[55] = 99;
  assert.equal(sampleDisparity(map, 5, 5), 2);
  assert.equal(sampleDisparity(map, 0, 0), 2); // corner: fewer pixels, still fine
});

test("depth scale: distance × disparity, median over hands, null without any", () => {
  assert.equal(depthScale([{ z: 0.5, d: 4 }]), 2);
  assert.equal(depthScale([{ z: 0.5, d: 4 }, { z: 1, d: 3 }, { z: 1, d: 10 }]), 3);
  assert.equal(depthScale([]), null);
  assert.equal(depthScale([{ z: 1, d: 0 }]), null);
});

// Frame 1000×1000, f = 500 (90°), hand in the middle 60 cm away.
const O = { x: 500, y: 500 }, F = 500, Z0 = 0.6;
const wall = () => 3;

test("pointing straight back hits the wall right behind the hand", () => {
  const hit = marchRay(O, Z0, { x: 0, y: 0, z: 1 }, F, 1000, 1000, wall);
  near(hit.x, 500, 1e-6); near(hit.y, 500, 1e-6); assert.equal(hit.z, 3);
});

test("pointing back and to the right lands on the wall where perspective puts it", () => {
  // reaches z = 3 at x = 2.4 m → u = 500 + 500 · 2.4 / 3 = 900
  const hit = marchRay(O, Z0, { x: 1, y: 0, z: 1 }, F, 1000, 1000, wall);
  near(hit.x, 900, 15, "u");
  near(hit.y, 500, 1e-6);
});

test("something closer in the way is hit first", () => {
  const scene = (u) => (u > 700 ? 1.5 : 3); // a box on the right, 1.5 m away
  const hit = marchRay(O, Z0, { x: 1, y: 0, z: 1 }, F, 1000, 1000, scene);
  assert.equal(hit.z, 1.5);
  near(hit.x, 800, 15, "u");
});

test("a ray passing behind a person doesn't stop at them", () => {
  const scene = (u) => (u >= 630 && u <= 700 ? 0.5 : 3); // someone between the hand and the wall
  const hit = marchRay(O, Z0, { x: 1, y: 0, z: 1 }, F, 1000, 1000, scene);
  assert.equal(hit.z, 3);
});

test("toward the camera, or flat out of the frame: no hit", () => {
  assert.equal(marchRay(O, Z0, { x: 0, y: 0, z: -1 }, F, 1000, 1000, wall), null);
  assert.equal(marchRay(O, Z0, { x: 1, y: 0, z: 0 }, F, 1000, 1000, wall), null);
});
