import test from "node:test";
import assert from "node:assert/strict";
import { soundStart, panAt } from "./sound.js";

const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test("soundStart skips the silence in front, keeping 10 ms of run-up", () => {
  const sr = 1000, ch = new Float32Array(1000);
  for (let i = 450; i < 900; i++) ch[i] = 0.5; // half a second of nothing, then the sound
  const { offset, gain } = soundStart([ch], sr);
  near(offset, 0.44);
  near(gain, 0.9 / 0.5);
});

test("soundStart ignores hiss below 5% of the peak", () => {
  const sr = 1000, ch = new Float32Array(500).fill(0.01);
  ch[300] = -0.8;
  near(soundStart([ch], sr).offset, 0.29);
});

test("soundStart: the earliest channel counts; silent or instant sounds start at 0", () => {
  const l = new Float32Array(100), r = new Float32Array(100);
  l[60] = 1; r[30] = 1;
  near(soundStart([l, r], 1000).offset, 0.02);
  assert.deepEqual(soundStart([new Float32Array(10)], 1000), { offset: 0, gain: 1 });
  const hit = new Float32Array(10); hit[0] = 1;
  assert.equal(soundStart([hit], 1000).offset, 0);
});

test("panAt: left edge, middle, right edge, kept off the extremes", () => {
  near(panAt(0, 1000), -0.7);
  near(panAt(500, 1000), 0);
  near(panAt(1000, 1000), 0.7);
  near(panAt(-50, 1000), -0.7); // off screen still in range
});
