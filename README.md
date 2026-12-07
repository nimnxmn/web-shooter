# thwip — webcam web shooter

Make the web-shooter pose at your webcam (index and pinky out, middle and ring folded)
and a web flies from your wrist and sticks to whatever it meets in the room: a wall, a door,
a shelf, the thing behind you. Point back over your shoulder or away from the camera and it
lands in the room behind you. Hit a cup, chair, laptop, … (the 80 COCO classes) and the web
follows it when you move it. Until the depth model has loaded, webs stick to those objects
or the screen edge. Keep the pose to
hold the line: move closer and it sags, pull back and it pays out. Relax your hand and it
swings free, then fades. You wear a spider suit too: red with a black web and a spider on
the chest, blue down the sides, the legs and the inside of the arms, red boots; on your body
and clothes but not your head or neck. Runs entirely in the browser; the video never leaves the device.

Each shot plays a synthesized "thwip" (no audio files): a puff of air, then noise through two
resonant band-passes sweeping up together like the vowel in "wi", cut off sharply for the "p".
Bottom bar: clear · guides (hand dots + boxes around detected objects) · sound · suit ·
zoom (the camera's own zoom where it has one, for ultrawides; else a digital crop) ·
color ↔ gray (slide right to gray and dim the camera so the webs stand out). Zoom and color
are remembered on the device. Keys on a laptop: `c` · `h` · `m` · `s`.

## iPad / iPhone

Works in Safari on iPadOS / iOS 15+. The camera only opens on an HTTPS page (or `localhost`
on the device itself), so open the deployed link, not `http://<laptop-ip>:8000`. Add to Home
Screen for full screen. Turn Center Stage off in Control Center: it crops toward your face
and can cut your hands out of frame.

## How it works

1. **Hand tracking:** MediaPipe Hand Landmarker (21 points per hand, up to 2 hands).
2. **Pose:** for each finger, `|wrist→tip| / |wrist→pip|`: above 1.15 is straight, below 1.0
   is folded. A ratio, so hand size and rotation don't matter. A debounce (2 frames to grab,
   4 to let go) stops tracking flicker from firing or cutting the web.
3. **Aim:** from the wrist toward the middle knuckle, smoothed.
4. **Into the room:** Depth Anything V2 (small, transformers.js, in a worker; WebGPU or WASM)
   makes a depth map of a 320 px copy of the frame about 3×/s. It is relative inverse depth,
   so each map is calibrated with the hands in that frame: a palm is ~9 cm, so its size in
   pixels gives its distance (a guessed 90° field of view). A shot is a 3D ray: the on-screen
   aim plus how far the hand tilts away from the camera (MediaPipe's z). It is marched into
   the room until it goes behind a surface; surfaces are 15 cm + 10% thick, so a ray passing
   behind you doesn't stop at you. Far hits get a smaller splat. Distances are rough.
5. **Objects:** MediaPipe Object Detector (EfficientDet-Lite0) runs on every 3rd camera frame.
   A depth hit inside a box sticks to that object (boxes around the hand itself, i.e. you or
   a cup you hold, are skipped). Without depth, or when the 3D ray leaves the frame, the 2D
   ray hits the nearest box along it, landing 40% into the box since box edges are mostly
   air, else the screen edge. Each detection pass re-finds the object (same label, best
   overlap) and the anchor glides to its new position.
6. **Web:** a 24-segment Verlet rope pinned to its anchor, and to your hand while attached.
7. **Suit:** MediaPipe multiclass selfie segmenter labels each pixel hair / body skin / face
   skin / clothes. Body skin and clothes get the suit. The neck is body skin too, so an
   ellipse from the chin down to between the shoulders is cut out. MediaPipe Pose Landmarker
   (lite, 33 points) places the blue panels: sides from armpit to hip, legs along hip → knee →
   ankle, a stripe inside each arm; arms and boots stay red. The segmentation mask clips
   them, so they follow your real outline. The web pattern is centered on the chest so it
   moves with you, and the blue parts have no web. Shading is the camera image in grayscale,
   multiplied in, so folds show through. Without pose (or shoulders out of view) the suit is
   all red and placed from the face. One person only.

## Develop

No build step. Serve the folder over HTTP (cameras need `localhost` or HTTPS):

```bash
python -m http.server 8000   # then open http://localhost:8000
npm test                      # gesture, physics, suit and depth tests (node --test)
```
