// Shooting into the room: a 3D ray from the hand against a depth map. No DOM access,
// so Node tests can import it.
//
// Camera axes: x right, y down (video px around the center), z away from the camera (m).
// Depth Anything gives relative inverse depth ("disparity", bigger = closer) with no
// scale; distance ≈ scale / disparity. The scale comes from the hand: a palm is about
// 9 cm, so its size in pixels says how far away it is, and the depth map says what
// disparity that distance has.

export const HFOV = (110 * Math.PI) / 180; // the camera's horizontal field of view: an ultrawide front camera (122° diagonal, 16:9)
const PALM = 0.09;                        // wrist → middle knuckle, m
const WRIST = 0, MIDDLE_MCP = 9, PALM_PTS = [0, 5, 9, 13, 17];

/** Focal length in px for a frame `vw` wide, zoomed `zoom`× by the camera itself. */
export function focal(vw, zoom = 1) {
  return (vw / 2 / Math.tan(HFOV / 2)) * zoom;
}

/** Wrist → middle knuckle in video px; MediaPipe's z is on the same scale as x. */
function palmVec(lm, vw, vh) {
  const a = lm[WRIST], b = lm[MIDDLE_MCP];
  return { x: (b.x - a.x) * vw, y: (b.y - a.y) * vh, z: (b.z - a.z) * vw };
}

/** How far the hand is from the camera, m. The palm's 3D length, so a tilted hand doesn't look farther. */
export function handDistance(lm, vw, vh, f) {
  const p = palmVec(lm, vw, vh);
  return (f * PALM) / (Math.hypot(p.x, p.y, p.z) || 1);
}

/** How much the hand points into the room: z per unit of on-screen length (0 = flat to the camera, + = away). */
export function aimTilt(lm, vw, vh) {
  const p = palmVec(lm, vw, vh);
  return p.z / (Math.hypot(p.x, p.y) || 1e-6);
}

/** Middle of the palm in video px. */
export function palmCenter(lm, vw, vh) {
  let x = 0, y = 0;
  for (const i of PALM_PTS) { x += lm[i].x; y += lm[i].y; }
  return { x: (x / PALM_PTS.length) * vw, y: (y / PALM_PTS.length) * vh };
}

/** Median disparity in a 5×5 window around map px (x, y): one stray pixel at an edge doesn't count. */
export function sampleDisparity(map, x, y) {
  const vals = [];
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const px = Math.round(x) + dx, py = Math.round(y) + dy;
      if (px >= 0 && py >= 0 && px < map.w && py < map.h) vals.push(map.data[py * map.w + px]);
    }
  }
  vals.sort((a, b) => a - b);
  return vals.length ? vals[vals.length >> 1] : 0;
}

/** The scale (distance = scale / disparity) from hands of known distance: [{ z, d }]. Null without any. */
export function depthScale(samples) {
  const s = samples.filter((p) => p.d > 0 && p.z > 0).map((p) => p.z * p.d).sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : null;
}

/**
 * Marches a ray from the hand into the room until it goes behind a surface.
 * o: the hand in video px, z0: its distance (m), dir: {x, y, z} in camera axes,
 * f: focal px, vw×vh: the frame, depthAt(u, v): scene distance (m) at video px.
 * Returns the hit {x, y} in video px and its distance z, or null if the ray leaves
 * the frame or comes back toward the camera. A surface is only so thick (15 cm + 10%),
 * so a ray passing behind a person doesn't stop at them. It starts 30 cm out so the
 * hand doesn't hit itself.
 */
export function marchRay(o, z0, dir, f, vw, vh, depthAt, start = 0.3, far = 10) {
  const n = Math.hypot(dir.x, dir.y, dir.z) || 1, cx = vw / 2, cy = vh / 2;
  const d = { x: dir.x / n, y: dir.y / n, z: dir.z / n };
  const O = { x: ((o.x - cx) * z0) / f, y: ((o.y - cy) * z0) / f, z: z0 };
  for (let t = start; t < far; t += 0.02 + 0.02 * t) {
    const z = O.z + d.z * t;
    if (z < 0.1) return null;
    const u = cx + (f * (O.x + d.x * t)) / z, v = cy + (f * (O.y + d.y * t)) / z;
    if (u < 0 || u >= vw || v < 0 || v >= vh) return null;
    const zs = depthAt(u, v);
    if (z >= zs && z - zs <= 0.15 + 0.1 * zs) return { x: u, y: v, z: zs };
  }
  return null;
}
