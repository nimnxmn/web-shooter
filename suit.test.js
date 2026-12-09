import test from "node:test";
import assert from "node:assert/strict";
import { suitMask, faceFrom, neckOf, chestOf, suitFromPose, neckBaseOf } from "./suit.js";

// Synthetic 200×200 person: hair on top, face, neck skin, clothes, arms of skin, background around.
function person() {
  const w = 200, h = 200, cat = new Uint8Array(w * h);
  const fill = (x0, y0, x1, y1, c) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) cat[y * w + x] = c;
  };
  fill(80, 10, 120, 30, 1);   // hair
  fill(80, 30, 120, 82, 3);   // face: 40 wide, 52 tall
  fill(88, 82, 112, 100, 2);  // neck
  fill(50, 100, 150, 200, 4); // torso in clothes
  fill(30, 100, 50, 180, 2);  // bare arm
  return { cat, w, h };
}
const at = (m, x, y) => m.alpha[y * m.w + x];

test("suit covers clothes and body skin, not hair, face or background", () => {
  const { cat, w, h } = person();
  const m = suitMask(cat, w, h, 1);
  assert.equal(at(m, 100, 150), 255); // torso
  assert.equal(at(m, 40, 150), 255);  // arm
  assert.equal(at(m, 100, 20), 0);    // hair
  assert.equal(at(m, 100, 50), 0);    // face
  assert.equal(at(m, 5, 5), 0);       // background
});

test("the neck is cut out, the chest below it is not", () => {
  const { cat, w, h } = person();
  const m = suitMask(cat, w, h, 1);
  assert.equal(at(m, 100, 88), 0);    // neck
  assert.equal(at(m, 100, 140), 255); // chest
});

test("face is found where the face pixels are, about the right size", () => {
  const { cat, w, h } = person();
  const { face } = suitMask(cat, w, h, 1);
  assert.ok(Math.abs(face.x - 99.5) < 0.01 && Math.abs(face.y - 55.5) < 0.01);
  assert.ok(face.w > 35 && face.w < 55, `w ${face.w}`);
  assert.ok(chestOf(face).y > 100, "spider sits below the collar");
});

test("step downsamples the mask and scales the face with it", () => {
  const { cat, w, h } = person();
  const full = suitMask(cat, w, h, 1), half = suitMask(cat, w, h, 2);
  assert.equal(half.w, 100); assert.equal(half.h, 100);
  assert.ok(Math.abs(half.face.x * 2 - full.face.x) < 1.5);
  assert.ok(Math.abs(half.face.w * 2 - full.face.w) < 2);
});

test("no face (turned away) → no neck cut, suit still drawn", () => {
  const { cat, w, h } = person();
  for (let i = 0; i < cat.length; i++) if (cat[i] === 3) cat[i] = 1; // back of the head: all hair
  const m = suitMask(cat, w, h, 1);
  assert.equal(m.face, null);
  assert.equal(at(m, 100, 88), 255);
});

test("a few stray face pixels are not a face", () => {
  assert.equal(faceFrom(10, 500, 500, 100 * 100), null);
});

test("neck hangs under the face, narrower than it", () => {
  const face = { x: 50, y: 50, w: 40, h: 52 };
  const n = neckOf(face);
  assert.ok(n.y > face.y + face.h / 2 - n.ry); // reaches up past the chin
  assert.ok(n.y + n.ry > face.y + face.h / 2);  // and below it
  assert.ok(n.rx * 2 < face.w);
});

test("with shoulders from pose, the neck cut stops at the shoulders", () => {
  const { cat, w, h } = person();
  assert.equal(at(suitMask(cat, w, h, 1), 100, 110), 0); // face-only guess runs into the torso here
  const m = suitMask(cat, w, h, 1, { x: 0.5, y: 0.5 });  // shoulders at y = 100
  assert.equal(at(m, 100, 88), 0);
  assert.equal(at(m, 100, 110), 255);
});

test("neck leans toward the shoulders when the head is turned", () => {
  const face = { x: 40, y: 50, w: 40, h: 52 };
  const n = neckOf(face, { x: 60, y: 110 });
  assert.ok(n.x > 40 && n.x < 60);
  assert.ok(n.x - n.rx <= 40 && n.x + n.rx >= 60); // still covers under the chin and above the shoulders
});

// Synthetic standing person facing the camera, 200×200 px (normalized ×200).
function pose(seen = {}) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.2, visibility: 1 }));
  const set = (i, x, y) => { lm[i] = { x: x / 200, y: y / 200, visibility: seen[i] ?? 1 }; };
  set(11, 120, 60); set(12, 80, 60);    // shoulders
  set(13, 130, 90); set(14, 70, 90);    // elbows
  set(15, 132, 116); set(16, 68, 116);  // wrists
  set(23, 112, 120); set(24, 88, 120);  // hips
  set(25, 112, 156); set(26, 88, 156);  // knees
  set(27, 112, 188); set(28, 88, 188);  // ankles
  set(31, 114, 196); set(32, 86, 196);  // feet
  return lm;
}

// Final color at p after the ops, in order: "blue" or "red".
function colorAt(ops, p) {
  let c = "red";
  for (const op of ops) if (op.width ? nearLine(op.pts, p, op.width / 2) : inPoly(op.pts, p)) c = op.blue ? "blue" : "red";
  return c;
}
function inPoly(pts, p) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function nearLine(pts, p, r) {
  return pts.slice(1).some((b, i) => {
    const a = pts[i], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) <= r;
  });
}

test("suit from pose: red chest and arms, blue sides and legs, red boots", () => {
  const { ops, chest } = suitFromPose(pose(), 200, 200);
  const c = (x, y) => colorAt(ops, { x, y });
  assert.equal(c(chest.x, chest.y), "red");
  assert.equal(c(100, 100), "red");   // middle of the torso
  assert.equal(c(116, 100), "blue");  // left side, below the armpit
  assert.equal(c(84, 100), "blue");   // right side
  assert.equal(c(125, 75), "red");    // upper arm
  assert.equal(c(112, 145), "blue");  // thigh
  assert.equal(c(112, 185), "red");   // boot
});

test("a blue stripe runs down the inside of each arm", () => {
  const { ops } = suitFromPose(pose(), 200, 200);
  // upper arm (120,60)→(130,90): midpoint (125,75), 5.6 px in toward the body
  assert.equal(colorAt(ops, { x: 119.7, y: 76.8 }), "blue");
  assert.equal(colorAt(ops, { x: 130.3, y: 73.2 }), "red"); // same distance, outside of the arm
});

test("legs out of view (sitting at a desk) get no leg panels or boots", () => {
  const { ops } = suitFromPose(pose({ 25: 0.1, 26: 0.1, 27: 0.1, 28: 0.1, 31: 0.1, 32: 0.1 }), 200, 200);
  assert.equal(colorAt(ops, { x: 112, y: 145 }), "red");
  assert.equal(colorAt(ops, { x: 116, y: 100 }), "blue"); // sides still there
});

test("no shoulders → no pose suit, no neck base", () => {
  const lm = pose({ 11: 0.2 });
  assert.equal(suitFromPose(lm, 200, 200), null);
  assert.equal(neckBaseOf(lm), null);
  assert.deepEqual(neckBaseOf(pose()), { x: 0.5, y: 0.3 });
});

test("spider sits on the chest, below the shoulders", () => {
  const { chest, unit } = suitFromPose(pose(), 200, 200);
  assert.ok(Math.abs(chest.x - 100) < 0.01 && chest.y > 60 && chest.y < 100);
  assert.equal(unit, 20);
});
