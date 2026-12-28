# Gestura — Technical Design Document

**v0.1 · Egg Rush · Single-player browser prototype**  
Companion to [GDD.md](GDD.md). The first build tests whether a player can catch eggs comfortably with either hand on a laptop webcam. Timing and scoring follow the GDD. Tracking thresholds below are starting values for playtesting.

## Runtime and ownership

Use Vite, strict TypeScript, Canvas 2D and `@mediapipe/tasks-vision`. Target desktop Chrome on one laptop. Keep session data in memory. Defer accounts, databases, leaderboards and multiplayer.

### Shared platform

| File under `src/` | Responsibility |
| --- | --- |
| `main.ts` | Connect reusable platform services to the selected mini-game, initialize the camera and run one animation loop. |
| `platform/mini-game.ts` | Define the small game contract used by the platform shell for state, updates, rendering, sound events, status and debug counts. |
| `platform/hand.ts` | Manage worker/main-thread inference, transferable frame requests, normalized coordinates and landmarks. |
| `platform/hand.worker.ts` | Load local MediaPipe assets, infer on transferred `ImageBitmap` frames and return compact results. |
| `platform/preview.ts` | Draw the local mirrored camera preview and hand-control feedback without running inference. |
| `platform/layout.ts` | Fit and position the fixed 4:3 game stage around the viewport and control dock. |
| `platform/settings.ts` | Exclude settings-overlay time from the monotonic game clock and provide keyboard-focus helpers. |
| `platform/gesture.ts` | Classify a thumbs-up from existing normalized hand landmarks without additional inference. |
| `platform/audio.ts` | Persist mute state and synthesize bounded optional effects with one reusable Web Audio context. |
| `platform/perf.ts` | Maintain bounded performance samples and expose read-only debug metrics, separate from game logic. |

### Egg Rush

| File under `src/` | Responsibility |
| --- | --- |
| `games/egg-rush/index.ts` | Adapt Egg Rush to the mini-game contract and provide its status text and active-object counts. |
| `games/egg-rush/game.ts` | Advance Egg Rush state, basket, eggs and score from elapsed time and input. No browser dependencies. |
| `games/egg-rush/pattern.ts` | Generate the seeded drop sequence, object mix and difficulty settings. |
| `games/egg-rush/render.ts` | Draw Egg Rush state, prompts and feedback; bound particles and respect reduced-motion preferences. |
| `games/egg-rush/sounds.ts` | Map Egg Rush state changes and effects to one-shot shared sound identifiers. |

The platform imports a mini-game through its adapter and does not depend on Egg Rush state, rendering or sound rules. Shared services remain under `platform/`; game-specific configuration and behavior remain under `games/<game-id>/`.

## Camera and controls

1. Request video only. Use a hidden video element and process frames locally. Never record, upload or persist frames. Show a retry action if permission is denied, the camera disconnects or model loading fails.
2. Configure Hand Landmarker with `runningMode: "VIDEO"` and `numHands: 1`. Run inference in a Vite module worker and transfer fresh frames as `ImageBitmap`s; allow only one request in flight and skip frames while busy. Keep inference capped at 20 Hz with increasing timestamps while Canvas rendering and gameplay continue on the main thread. Measure inference duration in the worker and return it with normalized hand coordinates and compact landmark coordinates. Resolve the module WASM loader and binary through Vite `?url` asset imports so worker assets remain local and work in development and production. Prefer the GPU delegate when an `OffscreenCanvas` WebGL2 probe succeeds, retry with CPU inside the worker if GPU initialization fails, and use main-thread CPU inference if worker initialization fails. Report the active inference mode and selected delegate in the debug overlay, and terminate workers on shutdown or camera restart.
3. Average the raw x coordinates of the wrist and four knuckles (0, 5, 9, 13, 17). Mirror once using `u = clamp((0.9 - x) / 0.8, 0, 1)`. This makes the active area 10%–90% of the camera image. Map 0–1 between the basket's leftmost and rightmost legal centers. Keep the basket fully visible.
4. Require a thumbs-up gesture from either hand, with the thumb extended upward and the other four fingers folded, for 500 ms before starting practice. Use the existing landmarks; reset progress when a fresh sample no longer matches or tracking is lost. After activation, map the hand to the basket normally without requiring the gesture. Start tracking after 300 ms of continuous detection, treat 250 ms without a valid sample as tracking loss, and clear old samples on reset.
5. Show a mirrored webcam preview no wider than 200 px in the lower-right dock. Draw the existing hand landmarks, a highlighted palm control point, and boundaries for the 10%–90% control range; color feedback green inside, yellow outside and red after tracking loss. Toggle it with `V`, cap preview drawing at 15 FPS, and reuse the camera stream and inference results without recording or uploading frames. Hiding the preview must not stop inference.

## Responsive layout

Fill the browser viewport without scrolling. Keep the 640×480 playfield at a uniform 4:3 scale, centered and clear of the lower-right camera dock and top-right settings gear; reserve a side or bottom safe area when needed. The fullscreen setting follows actual browser fullscreen transitions, and window resizing recalculates the stage. Keep the page heading available to assistive technology but visually hidden, and use the canvas for gameplay instructions so the separate status notice only appears during startup or errors.

## Settings overlay

Open the compact settings panel from the gear. Sound reflects the persisted mute preference, webcam preview is on by default, fullscreen reflects the browser's actual state, and the performance monitor is off by default. Keep the `V` and `D` shortcuts synchronized with their switches. While settings are open, pause all game and round timers using an adjusted monotonic clock, but keep camera inference and tracking active; resume without applying the overlay duration to gameplay. Close with Escape, the close control or an outside click, return focus to the gear, and keep Tab navigation inside the dialog.

## Round and clocks

| State | Behavior and transition |
| --- | --- |
| Ready | Clear the round and show a centered thumbs-up illustration, “Thumbs up to start!” and “Hold for 0.5 seconds” with a circular progress indicator. Start practice only after the gesture is held continuously for 500 ms; losing the gesture resets progress. |
| Practice | Drop one slow normal egg at a time. A catch clears practice eggs and starts a three-second countdown. Award no points. |
| Play | Start at zero catches. Advance only active play time. At 60 seconds, freeze results before processing further catches. |
| Tracking lost | Freeze play, including the drop schedule. Show “Raise one hand to continue.” On stable return, allow repositioning during a two-second countdown, then resume. After ten seconds of absence, return to Ready. |
| Results | Show catches and points for five seconds, then reset to Ready. |

Use a monotonic clock. On tracking loss during practice or the initial countdown, return to Ready. If tracking fails during the resume countdown, pause again. Never apply paused time as a simulation step.

## Audio

Synthesize catch, miss, countdown, ticking and round-end effects locally with the Web Audio API; do not load audio assets or music. The platform audio player owns context, mute preference and synthesis; each mini-game maps its own events to shared sound identifiers. Reuse one context, start or resume it only from a user gesture, and skip sounds while it is locked or muted rather than replaying queued events. Cap overlapping sounds and keep gameplay independent of audio support.

## Performance overlay

Press `D` to show or hide the opt-in debug overlay. It refreshes every 500 ms with render and hand-tracking rates, average and p95 inference/frame times, the active mini-game's object/effect counts and audio voice count, JS heap usage where supported, the active inference mode (`Worker` or `Main Thread`), and the selected delegate (`GPU` or `CPU`). Keep samples in bounded rolling buffers and do not couple monitoring to game state transitions.
Use the overlay's Copy button to copy the currently displayed metrics; report success briefly and continue live updates.

## Drops and scoring

Generate the round's spawn times, horizontal positions, fall durations and object kinds with a seeded pseudo-random generator. Use the same fixed seed for every round so players face the same pattern. Balance left and right positions without a predictable alternating sequence. Begin near center, widen the moves and shorten the gaps while keeping each catchable drop reachable based on the time between rim crossings. Keep gameplay coordinates independent of canvas resolution.

Keep practice eggs normal-only. The first ten seconds of play also contain only normal eggs; after that, target an approximate full-round mix of 80% normal eggs, 10% golden eggs and 10% bombs. Place bombs away from the straight path between neighboring catchable drops.

When an object's center crosses the basket rim from above, interpolate the basket position at that instant. If the center is inside the opening and play time is under 60 seconds, remove the object and apply its points: normal `+10`, golden `+30`, bomb `−20`. Floor score at zero and show brief positive or negative feedback. Count caught eggs, not bombs, in the round's catch total. Missed objects break at ground level without changing score.

## Offline build and verification

Bundle the model and matching WASM runtime under `public/`. Pin dependencies and serve the built `dist/` directory on localhost. Use local assets throughout, including module-compatible WASM for the worker. Stop camera tracks, close the detector, and terminate the worker on shutdown.

- **Vitest** — Test thumbs-up recognition for both hands and rotation tolerance, reject invalid gestures, and cover interrupted activation holds and exact activation timing. Also test seeded repeatability, left/right balance, object rates and unlock timing, reachable drops, object scoring and score floor, practice scoring, fast crossings, misses, pause and resume, the exact cutoff and consecutive resets with simulated time.
- **Booth test** — Disconnect Wi-Fi, start the local build with a cold browser cache and complete three rounds. Try both hands separately, seated and standing. Verify camera recovery, reachable drops and a clean handoff.

Build in order. Verify basket control first, then catches, then the full round and offline reset.