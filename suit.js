// Spider suit: which pixels get the suit, from MediaPipe's multiclass selfie segmenter.
// No DOM access, so Node tests can import it.

// selfie_multiclass_256x256 classes: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other.
const BODY = 2, FACE = 3, CLOTHES = 4;
const FACE_ASPECT = 1.3; // face height / width

/**
 * Category mask (one class per pixel, w×h, row-major) → suit alpha (0 or 255) at 1/step
 * resolution, plus the face found in it, in that resolution's px. Body skin and clothes
 * get the suit; hair and face don't. The neck is body skin too, so an ellipse under the
 * face is cut out and the suit starts at the collar.
 */
export function suitMask(cat, w, h, step = 2, neckBase = null) {
  const mw = Math.ceil(w / step), mh = Math.ceil(h / step);
  const alpha = new Uint8ClampedArray(mw * mh);
  let n = 0, sx = 0, sy = 0;
  for (let y = 0, j = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++, j++) {
      const c = cat[y * step * w + x * step];
      if (c === BODY || c === CLOTHES) alpha[j] = 255;
      else if (c === FACE) { n++; sx += x; sy += y; }
    }
  }
  const face = faceFrom(n, sx, sy, mw * mh);
  const base = neckBase && { x: neckBase.x * mw, y: neckBase.y * mh };
  if (face) cutEllipse(alpha, mw, mh, neckOf(face, base));
  return { alpha, w: mw, h: mh, face };
}

/**
 * The face as an upright ellipse with the face pixels' centroid and area. Area and
 * centroid shrug off a few stray pixels that a bounding box would not. Null when
 * there is too little face to trust (turned away, out of frame).
 */
export function faceFrom(n, sx, sy, total) {
  if (n < total * 0.002) return null;
  const w = Math.sqrt((4 * n) / (Math.PI * FACE_ASPECT));
  return { x: sx / n, y: sy / n, w, h: w * FACE_ASPECT };
}

/**
 * The neck: from just above the chin to the base of the neck, a bit narrower than the face.
 * With `base` (between the shoulders, from pose) it reaches down to there and leans toward
 * it, so a turned head doesn't drag the cut off the neck; without it, a guess from the face.
 */
export function neckOf(face, base = null) {
  const chin = face.y + face.h / 2, top = chin - 0.15 * face.h, bottom = base && base.y - 0.1 * face.h;
  if (!base || bottom < chin + 0.1 * face.h) {
    return { x: face.x, y: face.y + 0.65 * face.h, rx: 0.42 * face.w, ry: 0.45 * face.h };
  }
  return {
    x: (face.x + base.x) / 2, y: (top + bottom) / 2,
    rx: 0.42 * face.w + Math.abs(face.x - base.x) / 2, ry: (bottom - top) / 2,
  };
}

/** Where the spider goes: the middle of the chest, about one face below the chin. */
export function chestOf(face) {
  return { x: face.x, y: face.y + 1.6 * face.h };
}

// ---- blue panels, from MediaPipe Pose (33 landmarks, normalized, with visibility) ----

const L_SHOULDER = 11, R_SHOULDER = 12, L_ELBOW = 13, R_ELBOW = 14, L_WRIST = 15, R_WRIST = 16;
const L_HIP = 23, R_HIP = 24, L_KNEE = 25, R_KNEE = 26, L_ANKLE = 27, R_ANKLE = 28, L_FOOT = 31, R_FOOT = 32;

const add = (a, b, k = 1) => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const len = (a) => Math.hypot(a.x, a.y);
const unit = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Between the shoulders, normalized, or null when the shoulders aren't both in view. */
export function neckBaseOf(lm) {
  if (!lm || !visible(lm, L_SHOULDER, R_SHOULDER)) return null;
  return mid(lm[L_SHOULDER], lm[R_SHOULDER]);
}

const visible = (lm, ...ids) => ids.every((i) => (lm[i].visibility ?? 1) > 0.5);

/**
 * Pose → the blue panels of the suit, in w×h px, as draw ops in order:
 * { blue: true, pts } adds blue, { blue: false, pts } takes it back to red; `width` set
 * means a stroked polyline, else a filled polygon. The suit mask clips them later, so
 * the shapes can be generous on the outside. Also the chest (where the spider goes)
 * and a size unit. Null without both shoulders.
 *
 * Blue: the sides of the torso (armpit to hip, the red narrowing at the waist), the
 * legs, a stripe down the inside of each arm. Red: the arms over the blue sides, boots.
 */
export function suitFromPose(lm, w, h) {
  if (!lm || !visible(lm, L_SHOULDER, R_SHOULDER)) return null;
  const P = (i) => ({ x: lm[i].x * w, y: lm[i].y * h });
  const ls = P(L_SHOULDER), rs = P(R_SHOULDER), S = mid(ls, rs), sw = len(sub(ls, rs));
  if (sw < 4) return null;
  // Hips are often below the frame; the model still guesses them, good enough for a torso axis.
  const lh = P(L_HIP), rh = P(R_HIP), H = mid(lh, rh), torso = len(sub(H, S)) || sw * 1.3;
  const down = unit(sub(H, S));
  const ops = [];

  for (const [sh, hip] of [[ls, lh], [rs, rh]]) {
    const out = unit(sub(sh, S)), outHip = unit(sub(hip, H));
    const armpit = add(add(S, out, 0.38 * sw), down, 0.22 * torso);
    const waist = add(H, outHip, 0.55 * len(sub(hip, H)));
    const bow = add(mid(armpit, waist), out, -0.06 * sw); // inner edge bows in: red narrows at the waist
    const inner = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return lerp(lerp(armpit, bow, t), lerp(bow, waist, t), t);
    });
    ops.push({ blue: true, pts: [...inner, add(waist, outHip, sw), add(armpit, out, sw)] });
  }

  const legs = [[L_HIP, L_KNEE, L_ANKLE, L_FOOT], [R_HIP, R_KNEE, R_ANKLE, R_FOOT]];
  for (const [hip, knee, ankle, foot] of legs) {
    if (!visible(lm, knee)) continue;
    const pts = [P(hip), P(knee)];
    if (visible(lm, ankle)) pts.push(P(ankle));
    ops.push({ blue: true, width: 0.6 * sw, pts });
  }

  const arms = [[L_SHOULDER, L_ELBOW, L_WRIST], [R_SHOULDER, R_ELBOW, R_WRIST]];
  for (const [sh, el, wr] of arms) {
    if (!visible(lm, el)) continue;
    const pts = [P(sh), P(el)];
    if (visible(lm, wr)) pts.push(P(wr));
    ops.push({ blue: false, width: 0.42 * sw, pts });
    ops.push({ blue: true, width: 0.1 * sw, pts: insideOf(pts, mid(S, H), 0.14 * sw) });
  }

  for (const [, knee, ankle, foot] of legs) {
    if (!visible(lm, knee, ankle)) continue;
    const pts = [lerp(P(knee), P(ankle), 0.55), P(ankle)];
    if (visible(lm, foot)) pts.push(P(foot));
    ops.push({ blue: false, width: 0.45 * sw, pts });
  }

  return { ops, chest: add(S, down, 0.3 * torso), unit: 0.5 * sw };
}

/** The polyline shifted sideways by `d`, toward `center` (the inside of an arm). */
function insideOf(pts, center, d) {
  const normals = pts.slice(1).map((b, i) => {
    const a = pts[i], dir = unit(sub(b, a)), n = { x: -dir.y, y: dir.x };
    const toC = sub(center, mid(a, b));
    return n.x * toC.x + n.y * toC.y >= 0 ? n : { x: -n.x, y: -n.y };
  });
  return pts.map((p, i) => {
    const n = unit(add(normals[Math.max(0, i - 1)], normals[Math.min(normals.length - 1, i)]));
    return add(p, n, d);
  });
}

function cutEllipse(alpha, w, h, { x: cx, y: cy, rx, ry }) {
  const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(h - 1, Math.ceil(cy + ry));
  const x0 = Math.max(0, Math.floor(cx - rx)), x1 = Math.min(w - 1, Math.ceil(cx + rx));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) alpha[y * w + x] = 0;
    }
  }
}
