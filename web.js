// Gesture + web physics with no DOM access, so Node tests can import it.
// Landmarks are MediaPipe hand points {x, y, z}, normalized to the video frame
// (z is on roughly the same scale as x).

export const SHOT_SPEED = 5000; // px/s, how fast the web flies to the wall: about 0.2 s across a screen
export const GRAVITY = 1800;    // px/s²
const DAMPING = 0.99;

const WRIST = 0, MIDDLE_MCP = 9;
// [pip, tip] landmark indices per finger.
const FINGERS = { index: [6, 8], middle: [10, 12], ring: [14, 16], pinky: [18, 20] };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/**
 * wrist→tip over wrist→pip: about 1.3+ for a straight finger, below 1 for one
 * curled into the palm. A ratio, so it ignores hand size and rotation.
 */
export function fingerRatio(lm, finger, w, h) {
  const [pip, tip] = FINGERS[finger];
  const px = (p) => [p.x * w, p.y * h, p.z * w];
  const d = (a, b) => Math.hypot(...px(a).map((v, i) => v - px(b)[i]));
  return d(lm[WRIST], lm[tip]) / d(lm[WRIST], lm[pip]);
}

/** The web-shooter pose: index and pinky out, middle and ring folded. Thumb is ignored. */
export function isShooterPose(lm, w, h) {
  const r = (f) => fingerRatio(lm, f, w, h);
  return r("index") > 1.15 && r("pinky") > 1.15 && r("middle") < 1.0 && r("ring") < 1.0;
}

/**
 * Tracking flickers for a frame or two; a state only changes after it has been
 * seen `on` (or `off`) detections in a row. Letting go is slower on purpose, so a
 * dropped frame does not cut the web.
 */
export function makeDebounce(on = 2, off = 4) {
  let state = false, count = 0;
  return (raw) => {
    if (raw === state) count = 0;
    else if (++count >= (raw ? on : off)) { state = raw; count = 0; }
    return state;
  };
}

/** Normalized video point → screen px, for a video shown object-fit: cover, mirrored, and zoomed about the center. */
export function toScreen(p, vw, vh, W, H, mirror = true, zoom = 1) {
  const s = Math.max(W / vw, H / vh) * zoom;
  const x = p.x * vw * s + (W - vw * s) / 2;
  return { x: mirror ? W - x : x, y: p.y * vh * s + (H - vh * s) / 2 };
}

/** Where the web leaves the hand (wrist, toward the palm) and where it heads (wrist → middle knuckle). */
export function handAim(pts) {
  const w = pts[WRIST], m = pts[MIDDLE_MCP];
  const len = dist(w, m) || 1;
  return { o: lerp(w, m, 0.35), d: { x: (m.x - w.x) / len, y: (m.y - w.y) / len } };
}

/** First point where a ray from `o` along unit `d` leaves the W×H screen. */
export function rayToEdge(o, d, W, H) {
  const ox = clamp(o.x, 0, W), oy = clamp(o.y, 0, H);
  let t = Infinity;
  if (d.x > 0) t = Math.min(t, (W - ox) / d.x);
  if (d.x < 0) t = Math.min(t, -ox / d.x);
  if (d.y > 0) t = Math.min(t, (H - oy) / d.y);
  if (d.y < 0) t = Math.min(t, -oy / d.y);
  if (!Number.isFinite(t)) t = 0;
  return { x: clamp(ox + d.x * t, 0, W), y: clamp(oy + d.y * t, 0, H) };
}

/** Detector box (video px) → screen rect {x, y, w, h}, same cover + mirror as toScreen. */
export function boxToScreen(bb, vw, vh, W, H, mirror = true, zoom = 1) {
  const a = toScreen({ x: bb.originX / vw, y: bb.originY / vh }, vw, vh, W, H, mirror, zoom);
  const b = toScreen({ x: (bb.originX + bb.width) / vw, y: (bb.originY + bb.height) / vh }, vw, vh, W, H, mirror, zoom);
  return { x: Math.min(a.x, b.x), y: a.y, w: Math.abs(b.x - a.x), h: b.y - a.y };
}

const contains = (b, p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

/** Ray (origin o, unit d) vs rect: distances where it enters and leaves, or null on a miss. */
export function rayBox(o, d, b) {
  let near = -Infinity, far = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, b.x, b.x + b.w], [o.y, d.y, b.y, b.y + b.h]]) {
    if (Math.abs(v) < 1e-9) { if (p < lo || p > hi) return null; continue; }
    const t1 = (lo - p) / v, t2 = (hi - p) / v;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far && far >= 0 ? { near, far } : null;
}

/**
 * The object the web hits: the nearest box along the ray. Boxes around the hand itself
 * (you, or a cup you are holding) are skipped. The hit lands 40% into the box along the
 * ray, since a box's edge is usually air around the object. Returns
 * { point, index, u, v } with u, v the hit's position inside the box (0..1), or null.
 */
export function pickTarget(o, d, boxes, minDist = 40) {
  let best = null;
  boxes.forEach((b, index) => {
    if (contains(b, o)) return;
    const hit = rayBox(o, d, b);
    if (!hit || hit.near < minDist || (best && hit.near >= best.near)) return;
    best = { near: hit.near, far: hit.far, index };
  });
  if (!best) return null;
  const b = boxes[best.index], t = best.near + 0.4 * (best.far - best.near);
  const point = { x: o.x + d.x * t, y: o.y + d.y * t };
  return { point, index: best.index, u: (point.x - b.x) / b.w, v: (point.y - b.y) / b.h };
}

/**
 * The box a point landed in: the smallest one containing it, skipping boxes around the
 * hand (you, or a cup you hold). -1 if none.
 */
export function boxAt(p, boxes, hand) {
  let best = -1;
  boxes.forEach((b, i) => {
    if (!contains(b, p) || contains(b, hand)) return;
    if (best < 0 || b.w * b.h < boxes[best].w * boxes[best].h) best = i;
  });
  return best;
}

export function iou(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a.w * a.h + b.w * b.h - inter);
}

/** Finds the same object in a new set of detections: same label, best overlap above 0.2. */
export function matchBox(box, label, dets) {
  let best = null, bestIou = 0.2;
  for (const d of dets) {
    if (d.label !== label) continue;
    const s = iou(box, d.box);
    if (s > bestIou) { best = d; bestIou = s; }
  }
  return best;
}

/** The little web that splats where the strand hits: spokes fanned back toward the shooter, two rings. `size` < 1 for far away. */
export function makeSplat(at, inward, rand = Math.random, size = 1) {
  const base = Math.atan2(inward.y, inward.x);
  const spokes = Array.from({ length: 7 }, (_, i) => {
    const a = base + (i / 6 - 0.5) * 2.4 + (rand() - 0.5) * 0.25;
    const len = (16 + rand() * 14) * size;
    return { x: at.x + Math.cos(a) * len, y: at.y + Math.sin(a) * len };
  });
  const ring = (f) => spokes.map((s) => lerp(at, s, f));
  return { at, spokes, rings: [ring(0.45), ring(0.8)] };
}

/** Opacity of a released web: holds, then fades out. */
export function fade(age, hold = 2.5, out = 1.2) {
  return clamp(1 - (age - hold) / out, 0, 1);
}

/**
 * Verlet rope. Point 0 is stuck to the wall; the last point follows the hand while
 * attached and swings free once released. Pulling away pays out more line, moving
 * closer lets it sag.
 */
export class Rope {
  constructor(anchor, end, n = 24) {
    this.n = n;
    this.pts = Array.from({ length: n + 1 }, (_, i) => lerp(anchor, end, i / n));
    this.prev = this.pts.map((p) => ({ ...p }));
    this.rest = Math.max(dist(anchor, end) / n, 1);
  }

  get length() { return this.rest * this.n; }

  step(dt, hand = null, gravity = GRAVITY, iterations = 16) {
    const { pts, prev, n } = this, g = gravity * dt * dt;
    for (let i = 1; i < (hand ? n : n + 1); i++) {
      const p = pts[i], q = prev[i];
      const vx = (p.x - q.x) * DAMPING, vy = (p.y - q.y) * DAMPING;
      q.x = p.x; q.y = p.y;
      p.x += vx; p.y += vy + g;
    }
    if (hand) {
      prev[n].x = pts[n].x; prev[n].y = pts[n].y; // so the end keeps the hand's speed when released
      pts[n].x = hand.x; pts[n].y = hand.y;
      this.rest = Math.max(this.rest, dist(pts[0], hand) / n);
    }
    for (let k = 0; k < iterations; k++) {
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1e-6;
        const diff = (d - this.rest) / d;
        const aFixed = i === 0, bFixed = hand && i + 1 === n;
        const wa = aFixed ? 0 : bFixed ? 1 : 0.5, wb = bFixed ? 0 : aFixed ? 1 : 0.5;
        a.x += dx * diff * wa; a.y += dy * diff * wa;
        b.x -= dx * diff * wb; b.y -= dy * diff * wb;
      }
    }
  }
}
