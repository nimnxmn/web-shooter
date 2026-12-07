# thwip — webcam web shooter

Make the web-shooter pose at your webcam (index and pinky out, middle and ring folded)
and a web flies from your wrist to the edge of the screen and sticks. Keep the pose to
hold the line: move closer and it sags, pull back and it pays out. Relax your hand and it
swings free, then fades. Runs entirely in the browser; the video never leaves the device.

Each shot plays a synthesized "thwip" (band-passed noise sweeping down; no audio files).
Bottom bar: clear · hand dots · sound · mute (slide right to gray and dim the camera so the
webs stand out; remembered on the device). Keys on a laptop: `c` · `h` · `m`.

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
3. **Aim:** from the wrist toward the middle knuckle, smoothed; the shot ray is cut where it
   leaves the screen.
4. **Web:** a 24-segment Verlet rope pinned to the wall, and to your hand while attached.

## Develop

No build step. Serve the folder over HTTP (cameras need `localhost` or HTTPS):

```bash
python -m http.server 8000   # then open http://localhost:8000
npm test                      # gesture + physics tests (node --test)
```
