// Depth Anything V2 (small) in its own thread, so inference never stalls the camera loop.
// In: { image: RGBA bytes, w, h }. Out: { ready } once loaded, then { disparity, w, h } per
// image (relative inverse depth: bigger = closer), or { error } if it can't load.
import { pipeline, RawImage } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

const MODEL = "onnx-community/depth-anything-v2-small";
let depth, device = "webgpu"; // [DBG-perf] device reported to the debug panel

async function load() {
  // WebGPU (fp16, ~50 MB) where there is one, else WASM (8-bit, ~27 MB). Cached after the first visit.
  depth = await pipeline("depth-estimation", MODEL, { device: "webgpu", dtype: "fp16" })
    .catch(() => { device = "wasm"; return pipeline("depth-estimation", MODEL, { device: "wasm", dtype: "q8" }); });
  // 252 px instead of 518: 2–5× faster, and coarse is fine for walls and furniture.
  depth.processor.image_processor.size = { height: 252, width: 252 };
  postMessage({ ready: true, device });
}
const ready = load().catch((e) => postMessage({ error: String(e?.message ?? e) }));

onmessage = async ({ data: { image, w, h } }) => {
  await ready;
  try {
    const t = performance.now(); // [DBG-perf]
    const { predicted_depth: d } = await depth(new RawImage(image, w, h, 4));
    postMessage({ disparity: d.data, w, h, ms: performance.now() - t }, [d.data.buffer]);
  } catch {
    postMessage({ disparity: null }); // always answer, so the page asks again
  }
};
