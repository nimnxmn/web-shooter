import test from "node:test";
import assert from "node:assert/strict";
import {
  isShooterPose, makeDebounce, toScreen, handAim, rayToEdge, makeSplat, fade, Rope,
  boxToScreen, rayBox, pickTarget, iou, matchBox, boxAt,
} from "./web.js";

// Synthetic upright hand (fingers pointing up, wrist at the bottom), normalized coords.
function hand({ index = true, middle = true, ring = true, pinky = true } = {}) {
  const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.8, z: 0 }));
  lm[4] = { x: 0.4, y: 0.66, z: 0 }; // thumb tip, ignored
  const finger = (mcp, x, straight) => {
    const ys = straight ? [0.65, 0.58, 0.53, 0.48] : [0.65, 0.59, 0.62, 0.66];
    ys.forEach((y, k) => { lm[mcp + k] = { x, y, z: 0 }; });
  };
  finger(5, 0.44, index); finger(9, 0.48, middle); finger(13, 0.52, ring); finger(17, 0.56, pinky);
  return lm;
}

test("shooter pose: index + pinky out, middle + ring folded", () => {
  assert.equal(isShooterPose(hand({ middle: false, ring: false }), 1280, 720), true);
});

test("open palm, fist and pointing are not the shooter pose", () => {
  const no = (h) => assert.equal(isShooterPose(h, 1280, 720), false);
  no(hand());
  no(hand({ index: false, middle: false, ring: false, pinky: false }));
  no(hand({ middle: false, ring: false, pinky: false }));
});

test("pose still reads when the hand is rotated sideways", () => {
  const lm = hand({ middle: false, ring: false }).map((p) => ({ x: 0.5 + (p.y - 0.8), y: 0.5 - (p.x - 0.5), z: 0 }));
  assert.equal(isShooterPose(lm, 1000, 1000), true);
});

test("debounce ignores single-frame flicker, lets go slower than it grabs", () => {
  const db = makeDebounce(2, 4);
  assert.deepEqual([true, false, true, true].map(db), [false, false, false, true]);
  assert.deepEqual([false, false, true, false, false, false, false].map(db),
    [true, true, true, true, true, true, false]);
});

test("toScreen mirrors and handles cover cropping", () => {
  // 16:9 video on a square screen: width is cropped, height fills.
  assert.deepEqual(toScreen({ x: 0.5, y: 0.5 }, 1600, 900, 900, 900), { x: 450, y: 450 });
  const left = toScreen({ x: 0, y: 0 }, 1600, 900, 900, 900, false);
  assert.ok(Math.abs(left.x - -350) < 1e-9 && left.y === 0);
  assert.equal(toScreen({ x: 0.25, y: 1 }, 100, 100, 100, 100).x, 75);
});

test("handAim points from wrist toward the middle knuckle", () => {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  pts[0] = { x: 100, y: 300 }; pts[9] = { x: 100, y: 200 };
  const { o, d } = handAim(pts);
  assert.deepEqual(d, { x: 0, y: -1 });
  assert.deepEqual(o, { x: 100, y: 265 });
});

test("rayToEdge hits the right wall", () => {
  assert.deepEqual(rayToEdge({ x: 50, y: 50 }, { x: 1, y: 0 }, 200, 100), { x: 200, y: 50 });
  assert.deepEqual(rayToEdge({ x: 50, y: 50 }, { x: 0, y: -1 }, 200, 100), { x: 50, y: 0 });
  const r = Math.SQRT1_2, hit = rayToEdge({ x: 150, y: 50 }, { x: r, y: r }, 200, 100);
  assert.ok(Math.abs(hit.x - 200) < 1e-9 && Math.abs(hit.y - 100) < 1e-9);
  assert.deepEqual(rayToEdge({ x: -30, y: 50 }, { x: -1, y: 0 }, 200, 100), { x: 0, y: 50 });
});

test("splat fans back toward the shooter", () => {
  const s = makeSplat({ x: 0, y: 50 }, { x: 1, y: 0 }, () => 0.5);
  assert.equal(s.spokes.length, 7);
  assert.ok(s.spokes.filter((p) => p.x > 0).length >= 5);
  assert.equal(s.rings.length, 2);
});

test("fade holds, then goes to zero", () => {
  assert.equal(fade(0), 1);
  assert.equal(fade(2.5), 1);
  assert.equal(fade(10), 0);
  assert.ok(fade(3.1) > 0 && fade(3.1) < 1);
});

const run = (rope, steps, hand) => { for (let i = 0; i < steps; i++) rope.step(1 / 60, hand); };

test("rope sags when the hand moves closer, and keeps its length", () => {
  const rope = new Rope({ x: 0, y: 0 }, { x: 400, y: 0 });
  run(rope, 300, { x: 200, y: 0 });
  assert.ok(rope.pts[12].y > 50, `mid point should hang down, got ${rope.pts[12].y}`);
  const segs = rope.pts.slice(1).map((p, i) => Math.hypot(p.x - rope.pts[i].x, p.y - rope.pts[i].y));
  assert.ok(segs.every((s) => Math.abs(s - rope.rest) / rope.rest < 0.05));
});

test("rope pays out line when the hand pulls away", () => {
  const rope = new Rope({ x: 0, y: 0 }, { x: 100, y: 0 });
  run(rope, 10, { x: 500, y: 0 });
  assert.ok(rope.length >= 500);
});

test("released rope ends up hanging below the anchor", () => {
  const rope = new Rope({ x: 0, y: 0 }, { x: 300, y: 0 });
  run(rope, 900, null);
  const end = rope.pts[rope.n];
  assert.deepEqual(rope.pts[0], { x: 0, y: 0 });
  assert.ok(Math.abs(end.x) < 30 && end.y > 270, `end at ${end.x}, ${end.y}`);
});

test("boxToScreen mirrors detector boxes into screen rects", () => {
  // 100×100 video on a 100×100 screen: a box on the left of the video lands on the right.
  assert.deepEqual(boxToScreen({ originX: 10, originY: 20, width: 30, height: 40 }, 100, 100, 100, 100),
    { x: 60, y: 20, w: 30, h: 40 });
});

test("rayBox finds entry and exit, misses and boxes behind", () => {
  const box = { x: 100, y: 0, w: 50, h: 100 };
  assert.deepEqual(rayBox({ x: 0, y: 50 }, { x: 1, y: 0 }, box), { near: 100, far: 150 });
  assert.equal(rayBox({ x: 0, y: 150 }, { x: 1, y: 0 }, box), null);
  assert.equal(rayBox({ x: 0, y: 50 }, { x: -1, y: 0 }, box), null);
});

test("pickTarget hits the nearest box, 40% in", () => {
  const near = { x: 100, y: 0, w: 50, h: 100 }, far = { x: 300, y: 0, w: 50, h: 100 };
  const hit = pickTarget({ x: 0, y: 50 }, { x: 1, y: 0 }, [far, near]);
  assert.equal(hit.index, 1);
  assert.deepEqual(hit.point, { x: 120, y: 50 });
  assert.ok(Math.abs(hit.u - 0.4) < 1e-9 && Math.abs(hit.v - 0.5) < 1e-9);
});

test("pickTarget skips the box around the hand and returns null on a miss", () => {
  const you = { x: -50, y: 0, w: 200, h: 100 }, cup = { x: 300, y: 40, w: 20, h: 20 };
  assert.equal(pickTarget({ x: 0, y: 50 }, { x: 1, y: 0 }, [you, cup]).index, 1);
  assert.equal(pickTarget({ x: 0, y: 50 }, { x: 0, y: -1 }, [you, cup]), null);
});

test("matchBox follows the same object, ignores other labels", () => {
  const cup = { x: 0, y: 0, w: 10, h: 10 };
  const dets = [
    { label: "bottle", box: { x: 0, y: 0, w: 10, h: 10 } },
    { label: "cup", box: { x: 3, y: 0, w: 10, h: 10 } },
    { label: "cup", box: { x: 50, y: 50, w: 10, h: 10 } },
  ];
  assert.equal(matchBox(cup, "cup", dets), dets[1]);
  assert.equal(matchBox(cup, "cup", dets.slice(2)), null);
  assert.equal(iou(cup, cup), 1);
});

test("toScreen zoom: the center stays put, everything else spreads out from it", () => {
  const c = toScreen({ x: 0.5, y: 0.5 }, 1280, 720, 1280, 720, true, 2);
  assert.deepEqual(c, { x: 640, y: 360 });
  const p = toScreen({ x: 0.75, y: 0.75 }, 1280, 720, 1280, 720, false, 2);
  assert.deepEqual(p, { x: 1280, y: 720 }); // a quarter in from the corner → the corner at 2×
});

test("boxAt: smallest box holding the point, never the one around the hand", () => {
  const room = { x: 0, y: 0, w: 1000, h: 1000 }, person = { x: 0, y: 0, w: 300, h: 1000 };
  const shelf = { x: 500, y: 100, w: 300, h: 300 }, book = { x: 600, y: 200, w: 50, h: 50 };
  const hand = { x: 100, y: 500 };
  assert.equal(boxAt({ x: 620, y: 220 }, [room, person, shelf, book], hand), 3); // book, not shelf; room holds the hand
  assert.equal(boxAt({ x: 620, y: 220 }, [person, shelf, book], hand), 2);
  assert.equal(boxAt({ x: 520, y: 380 }, [person, shelf, book], hand), 1);
  assert.equal(boxAt({ x: 900, y: 900 }, [person, shelf, book], hand), -1);
  assert.equal(boxAt({ x: 200, y: 500 }, [person, shelf, book], hand), -1); // on yourself
});

test("makeSplat size shrinks the splat", () => {
  const r = () => 0.5;
  const big = makeSplat({ x: 0, y: 0 }, { x: 1, y: 0 }, r), small = makeSplat({ x: 0, y: 0 }, { x: 1, y: 0 }, r, 0.5);
  const len = (s) => Math.hypot(s.spokes[0].x, s.spokes[0].y);
  assert.ok(Math.abs(len(small) - len(big) / 2) < 1e-9);
});
