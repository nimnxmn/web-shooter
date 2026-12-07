// Sound helpers with no Web Audio access, so Node tests can import them.

/**
 * Where a recording really starts and how much to turn it up: the first moment any channel
 * reaches 5% of the peak (minus 10 ms, to keep the attack), and the gain that brings the
 * peak to `target`. Recordings come with silence in front of them; played as they are,
 * the sound lags the shot.
 */
export function soundStart(channels, sampleRate, target = 0.9) {
  let peak = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i]));
  if (!peak) return { offset: 0, gain: 1 };
  let first = Infinity;
  for (const ch of channels) {
    for (let i = 0; i < Math.min(ch.length, first); i++) {
      if (Math.abs(ch[i]) >= peak * 0.05) { first = i; break; }
    }
  }
  return { offset: Math.max(0, first / sampleRate - 0.01), gain: target / peak };
}

/** Screen x → stereo pan, kept off the extremes so a hand at the edge isn't in one ear only. */
export function panAt(x, W, width = 0.7) {
  return Math.max(-1, Math.min(1, (x / W) * 2 - 1)) * width;
}
