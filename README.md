# thwip — webcam web shooter

Make the web-shooter pose at your webcam (index and pinky out, middle and ring folded)
and a web flies from your wrist and sticks to whatever it meets in the room: a wall, a door,
a shelf, the thing behind you. Point back over your shoulder or away from the camera and it
lands in the room behind you. Hit a cup, chair, laptop, … (the 80 COCO classes) and the web
follows it when you move it. Until the depth model has loaded, webs stick to those objects
or the screen edge. Keep the pose to
hold the line: move closer and it sags, pull back and it pays out. Relax your hand and it
swings free, then fades.
Runs entirely in the browser; the video never leaves the device.

Each shot plays one of two recorded "thwip"s, pitched a little differently every time, and a
wet splat when the web lands: quieter and more echoey the farther away it sticks. Both are
panned to where they happen, through a short synthetic room. CC0 recordings from
freesound.org, see [sounds/CREDITS.md](sounds/CREDITS.md); the silence in front of each
file is skipped so the sound doesn't lag the shot. Until they load, the shot is synthesized.
Fingertip dots and boxes around detected objects are always shown. Bottom bar: sound ·
zoom 1–2× (starts at 2×, an ultrawide front camera brought to a normal view; the camera's own
zoom where it has one, else a digital crop of a 1080p picture) ·
color ↔ gray (slide right to gray and dim the camera so the webs stand out). Zoom and color
are remembered on the device. Key on a laptop: `m` for sound.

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
   makes a depth map of a 320 px copy of the frame about once a second (the room barely moves). It is relative inverse depth,
   so each map is calibrated with the hands in that frame: a palm is ~9 cm, so its size in
   pixels gives its distance (assuming an ultrawide's ~110° field of view). A shot is a 3D ray: the on-screen
   aim plus how far the hand tilts away from the camera (MediaPipe's z). It is marched into
   the room until it goes behind a surface; surfaces are 15 cm + 10% thick, so a ray passing
   behind you doesn't stop at you. Far hits get a smaller splat. Distances are rough.
5. **Objects:** MediaPipe Object Detector (EfficientDet-Lite0) runs every 6th camera frame, on a
   screen refresh of its own so it never stacks onto hand tracking's frame (that was the hitch).
   A depth hit inside a box sticks to that object (boxes around the hand itself, i.e. you or
   a cup you hold, are skipped). Without depth, or when the 3D ray leaves the frame, the 2D
   ray hits the nearest box along it, landing 40% into the box since box edges are mostly
   air, else the screen edge. Each detection pass re-finds the object (same label, best
   overlap) and the anchor glides to its new position.
6. **Web:** a 24-segment Verlet rope pinned to its anchor, and to your hand while attached.

## Develop

No build step. Serve the folder over HTTP (cameras need `localhost` or HTTPS):

```bash
python -m http.server 8000   # then open http://localhost:8000
npm test                      # gesture, physics, depth and sound tests (node --test)
```

Open the page with `?debug` for a panel with fps, time per model, depth backend and speed,
and how long a shot takes from pose to fire, plus switches to compare 1080p/720p, depth and
object detection on/off, and one thwip take at a time.
