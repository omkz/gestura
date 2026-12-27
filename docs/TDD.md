# Gestura — Technical Design Document

**v0.1 · Egg Rush · Single-player browser prototype**  
Companion to [GDD.md](GDD.md). The first build tests whether a player can catch eggs comfortably with either hand on a laptop webcam. Timing and scoring follow the GDD. Tracking thresholds below are starting values for playtesting.

## Runtime and ownership

Use Vite, strict TypeScript, Canvas 2D and `@mediapipe/tasks-vision`. Target desktop Chrome on one laptop. Keep session data in memory. Defer accounts, databases, leaderboards and multiplayer.

| File under `src/` | Responsibility |
| --- | --- |
| `main.ts` | Initialize assets and camera, run one animation loop, handle retry and shutdown. |
| `hand.ts` | Convert camera frames into a normalized horizontal position or a missing-hand signal. |
| `game.ts` | Advance session state, basket, eggs and score from elapsed time and input. No browser dependencies. |
| `pattern.ts` | Define the shared drop sequence and difficulty settings. |
| `render.ts` | Draw the current state, prompts and feedback without changing gameplay. |

## Camera and controls

1. Request video only. Use a hidden video element and process frames locally. Never record, upload or persist frames. Show a retry action if permission is denied, the camera disconnects or model loading fails.
2. Configure Hand Landmarker with `runningMode: "VIDEO"` and `numHands: 1`. Call `detectForVideo` once per fresh frame at up to 20 Hz with increasing timestamps. Draw independently with `requestAnimationFrame`. Skip stale frames. Measure stalls before moving inference to a worker.
3. Average the raw x coordinates of the wrist and four knuckles (0, 5, 9, 13, 17). Mirror once using `u = clamp((0.8 - x) / 0.6, 0, 1)`. Map 0–1 between the basket's leftmost and rightmost legal centers. Keep the basket fully visible.
4. Start practice after 300 ms of continuous detection. Treat 250 ms without a valid sample as tracking loss. Clear old samples on reset.

## Round and clocks

| State | Behavior and transition |
| --- | --- |
| Ready | Center the basket, clear the round and loop the control demo. |
| Practice | Drop one slow egg at a time. A catch clears practice eggs and starts a three-second countdown. Award no points. |
| Play | Start at zero catches. Advance only active play time. At 60 seconds, freeze results before processing further catches. |
| Tracking lost | Freeze play, including the drop schedule. Show “Raise one hand to continue.” On stable return, allow repositioning during a two-second countdown, then resume. After ten seconds of absence, return to Ready. |
| Results | Show catches and points for five seconds, then reset to Ready. |

Use a monotonic clock. On tracking loss during practice or the initial countdown, return to Ready. If tracking fails during the resume countdown, pause again. Never apply paused time as a simulation step.

## Drops and scoring

Use a fixed list of spawn times, horizontal positions and fall durations for every round. Begin near center, widen the moves and shorten the gaps. Check reachability on the target laptop. Keep gameplay coordinates independent of canvas resolution.

When an egg's center crosses the basket rim from above, interpolate the egg and basket positions at that instant. If the center is inside the opening and play time is under 60 seconds, remove the egg, increment catches and flash **+10** with a basket dip. Misses break at ground level. Derive score as `10 × catches`.

## Offline build and verification

Bundle the model and matching WASM runtime under `public/`. Pin dependencies and serve the built `dist/` directory on localhost. Use local assets throughout. Stop camera tracks and close the detector on shutdown.

- **Vitest** — Test mirrored edges, practice scoring, fast crossings, misses, pause and resume, the exact cutoff and consecutive resets with simulated time.
- **Booth test** — Disconnect Wi-Fi, start the local build with a cold browser cache and complete three rounds. Try both hands separately, seated and standing. Verify camera recovery, reachable drops and a clean handoff.

Build in order. Verify basket control first, then catches, then the full round and offline reset.