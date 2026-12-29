# Gestura — Technical Design Document

**v0.2 · Single-player browser prototype**

Egg Rush and Bug Hunter's first gameplay loop are implemented. Both games keep active gameplay running during tracking loss while preserving tracking-loss behavior during practice and the initial countdown. The [game design document](GDD.md) defines the rules for both games.

## Runtime and ownership

Use Vite, strict TypeScript, Canvas 2D and `@mediapipe/tasks-vision`. Target desktop Chrome on one laptop. Keep session data in memory. Defer accounts, databases, leaderboards and multiplayer.

### Shared platform

| File under `src/` | Responsibility |
| --- | --- |
| `main.ts` | Connect reusable platform services to the selected mini-game, initialize the camera and run one animation loop. |
| `platform/mini-game.ts` | Define the small game contract used by the platform shell for state, palm/fingertip input, rendering, sound events, status and debug counts. |
| `platform/hand.ts` | Manage worker/main-thread inference, transferable frame requests, normalized coordinates and landmarks. |
| `platform/hand.worker.ts` | Load local MediaPipe assets, infer on transferred `ImageBitmap` frames and return compact results. |
| `platform/preview.ts` | Draw the local mirrored camera preview and hand-control feedback without running inference. |
| `platform/layout.ts` | Fit and position the fixed 4:3 game stage around the viewport and control dock. |
| `platform/settings.ts` | Exclude settings-overlay time from the monotonic game clock and provide keyboard-focus helpers. |
| `platform/gesture.ts` | Classify a thumbs-up from existing normalized hand landmarks without additional inference. |
| `platform/audio.ts` | Persist mute state and synthesize bounded optional effects with one reusable Web Audio context. |
| `platform/perf.ts` | Maintain bounded performance samples and expose read-only debug metrics, separate from game logic. |

### Game modules

Egg Rush lives in `src/games/egg-rush/`. Use the same structure for `src/games/bug-hunter/` as each feature lands.

| File | Responsibility |
| --- | --- |
| `index.ts` | Adapt the game to `MiniGame` and expose status text and object counts. |
| `game.ts` | Update state, collisions, clocks and scoring without browser dependencies. |
| `pattern.ts` | Generate seeded drops or target positions. |
| `render.ts` | Draw the playfield, prompts and feedback. Bound particle counts and respect reduced motion. |
| `sounds.ts` | Map game events to one-shot sounds from the shared player. |

For the Bug Hunter prototype, select the adapter with `?game=bug-hunter`. Keep Egg Rush as the default. Run only the selected game with one camera stream, one tracker and one animation loop.

## Camera and controls

Request video only. Use a hidden video element and process frames locally. Never record, upload or persist frames. Show a retry action if permission is denied, the camera disconnects or model loading fails.

Configure Hand Landmarker with `runningMode: "VIDEO"` and `numHands: 1`. Run inference in a Vite module worker and transfer fresh frames as `ImageBitmap`s. Allow only one request in flight and skip frames while busy. Keep inference capped at 20 Hz with increasing timestamps while Canvas rendering and gameplay continue on the main thread. Measure inference duration in the worker and return it with normalized hand coordinates and compact landmark coordinates. Resolve the module WASM loader and binary through Vite `?url` asset imports so worker assets remain local and work in development and production. Prefer the GPU delegate when an `OffscreenCanvas` WebGL2 probe succeeds, retry with CPU inside the worker if GPU initialization fails, and use main-thread CPU inference if worker initialization fails. Report the active inference mode and selected delegate in the debug overlay, and terminate workers on shutdown or camera restart.

Acquire tracking after 300 ms of continuous detection. Treat 250 ms without a valid sample as tracking loss. Clear old samples on reset.

### Egg Rush

Average the raw x coordinates of the wrist and four knuckles (0, 5, 9, 13, 17). Mirror once using `u = clamp((0.9 - x) / 0.8, 0, 1)`. This makes the active area 10%–90% of the camera image. Map 0–1 between the basket's leftmost and rightmost legal centers. Keep the basket fully visible.

### Bug Hunter input

`MiniGame.update` carries the existing palm value, an optional fingertip point and the thumbs-up classification from the same inference. Egg Rush continues to use only the palm value for movement. A `null` input means a render frame with no new result; a fresh input with null coordinates means no valid hand sample.

Read index fingertip landmark 8 from the packed array at offsets 16 and 17. Reject missing or non-finite coordinates. Map the middle 80% of each camera axis to the logical playfield. Mirror x once. The camera and canvas both measure y from the top.

```ts
const x = 640 * clamp((0.9 - tipX) / 0.8, 0, 1)
const y = 480 * clamp((tipY - 0.1) / 0.8, 0, 1)
```

### Preview

Draw the mirrored preview in the lower-right dock at up to 200 px wide and 15 FPS. Use raw landmarks for the overlay so the preview's mirror applies only once. Highlight the palm and horizontal limits in Egg Rush. For Bug Hunter, highlight the fingertip and the active rectangle. Use green inside, yellow outside and red on tracking loss. Hiding the preview with `V` leaves tracking active.

## Responsive layout

Fill the browser viewport without scrolling. Keep the 640×480 playfield at a uniform 4:3 scale, centered and clear of the lower-right camera dock and top-right settings gear. Reserve a side or bottom safe area when needed. The fullscreen setting follows actual browser fullscreen transitions, and window resizing recalculates the stage. Keep the page heading available to assistive technology but visually hidden, and use the canvas for gameplay instructions so the separate status notice only appears during startup or errors.

## Settings overlay

Open the compact settings panel from the gear. Sound reflects the persisted mute preference, webcam preview is on by default, fullscreen reflects the browser's actual state, and the performance monitor is off by default. Keep the `V` and `D` shortcuts synchronized with their switches. While settings are open, pause all game and round timers using an adjusted monotonic clock, but keep camera inference and tracking active. Resume without applying the overlay duration to gameplay. Close with Escape, the close control or an outside click, return focus to the gear, and keep Tab navigation inside the dialog.

## Round and clocks

| State | Behavior and transition |
| --- | --- |
| Ready | Show “Thumbs up to start!” and a progress ring. Hold a thumbs-up with either hand for 500 ms to start practice; completion requires a fresh valid thumbs-up result. Reset progress on a fresh non-matching sample or tracking loss. |
| Practice | Drop one slow egg at a time in Egg Rush. In Bug Hunter, place one stationary bug away from the crosshair with no expiry. The first catch or hit starts a three-second countdown and earns no points. |
| Play | Start with zero points and cleared counters. Advance the monotonic round timer, objects and spawn timers regardless of tracking; bound each simulation step to 100 ms. Exclude Settings pause time and stop scoring at 60 seconds of elapsed play time. |
| Tracking lost during play | Do not pause or reset. Hold the Egg Rush basket at its last valid position; hide the Bug Hunter crosshair. Restore control on the next valid sample without a collision sweep across the gap. |
| Results | Show points and catches for five seconds. Include the longest streak in Bug Hunter. Reset to Ready for the next player. |

Use a monotonic clock. On tracking loss during practice or the initial countdown, return to Ready. Settings pauses gameplay through the shared adjusted clock; tracking loss never pauses or resets an active round.

## Audio

Synthesize catch, miss, countdown, ticking and round-end effects locally with the Web Audio API. Do not load audio assets or music. The shared audio player manages the context, mute preference and synthesis. Each mini-game maps its own events to shared sound identifiers. Reuse one context, start or resume it only from a user gesture, and discard sound events while locked or muted. Cap overlapping sounds and keep gameplay independent of audio support.

## Performance overlay

Press `D` to show or hide the opt-in debug overlay. It refreshes every 500 ms with render and hand-tracking rates, completed-inference FPS, valid-tracking FPS, detection rate, tracking-loss count and longest loss, average and p95 input latency, average and p95 inference/frame times, the active mini-game's object/effect counts and audio voice count, JS heap usage where supported, the active inference mode (`Worker` or `Main Thread`), and the selected delegate (`GPU` or `CPU`). Calculate inference, tracking, detection and loss metrics over a 10-second rolling window, distinguishing completed results without a hand from render frames with no new result. Keep samples in bounded rolling buffers and do not couple monitoring to game state transitions; monitoring remains off by default.
Use the overlay's Copy button to copy the currently displayed metrics. Report success briefly and continue live updates.

## Egg Rush drops and scoring

Generate the round's spawn times, horizontal positions, fall durations and object kinds with a seeded pseudo-random generator. Use the same fixed seed for every round so players face the same pattern. Balance left and right positions without a predictable alternating sequence. Begin near center, widen the moves and shorten the gaps while keeping each catchable drop reachable based on the time between rim crossings. Keep gameplay coordinates independent of canvas resolution.

Use only normal eggs in practice and during the first ten seconds of play. After that, target an approximate full-round mix of 80% normal eggs, 10% golden eggs and 10% bombs. Place bombs away from the straight path between neighboring catchable drops.

When an object's center crosses the basket rim from above, interpolate the basket position at that instant. If the center is inside the opening and play time is under 60 seconds, remove the object and award 10 points for a normal egg, 30 for a golden egg or −20 for a bomb. Floor the score at zero. Show the point change and count only eggs as catches. Missed objects break at ground level without changing the score.

## Bug Hunter targets and scoring

Start with one ordinary bug at a time. Generate the same sequence of positions for every player. Keep consecutive targets 96–320 logical px apart, including the wraparound, and keep the full 36 px radius inside the 640 × 480 playfield and clear of the score and timer. Draw a shrinking ring from the time remaining on the two-second target clock. Wait 150 ms of play time after a hit or escape before spawning the next bug.

### Hit detection

Camera samples arrive less often than render frames. A fast sweep can cross a bug even when both sampled positions fall outside it.

1. On each fresh valid sample, test the segment between the previous and current crosshair centers against the target circle. Count a hit if the closest point on the segment is within the radius. If the points coincide, test the current point directly.
2. Only test movement during the current target's lifetime. Reset the sweep baseline whenever a bug spawns. If the cursor is already inside at spawn, wait for it to leave and re-enter. Never carry a sweep across a target change.
3. Discard the previous point on missing hand data, tracking loss or reset. Use the first point after a break as a new baseline. Reacquiring a hand cannot score from a sweep across the gap.
4. Resolve each target once. At expiry the bug escapes. At the round cutoff freeze the score. A render frame without a new camera result can advance clocks but cannot cause a hit.

In timed play, an ordinary hit adds 10 points and increments the catch count and streak. Update the longest streak before clearing the target. An escape resets the current streak. Streaks do not multiply points.

After the first playtest, introduce golden bugs and bombs from ten seconds onward and shorten target lifetimes. Golden bugs earn 30 points. A bomb ends the encounter, resets the streak and subtracts 20 points down to a minimum of zero. If one sweep crosses both objects, resolve the first contact along the path.

## Offline build and verification

Bundle the model and matching WASM runtime under `public/`. Pin dependencies and serve the built `dist/` directory on localhost. Use local assets throughout, including module-compatible WASM for the worker. Stop camera tracks, close the detector, and terminate the worker on shutdown.

- **Shared tests.** Cover both hands, gesture rotation, interrupted holds, timing boundaries, manual Settings pause and resume, tracking loss and recovery, the 60-second cutoff and consecutive resets.
- **Egg Rush.** Check palm mapping, seeded drops, object mix, reachable moves, fast rim crossings, misses, practice and the score floor.
- **Bug Hunter.** Check all four corners, clamping and the center point. Test a fast sweep, a near miss, repeated samples, spawn overlap, expiry, streaks and tracking recovery. A sweep from (260, 240) to (380, 240) across a bug centered at (320, 240) should award exactly 10 points.
- **Booth test.** Disconnect Wi-Fi, start the local build with a cold browser cache and play three consecutive rounds. Try each hand seated and standing. Check camera recovery and player handoff. Compare render FPS, tracking FPS and p95 inference time on the same laptop with the preview on and off.
