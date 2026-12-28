# Gestura
*Your body is the controller.*

**Game Design Document · v0.1 · Single-player prototype**

Gestura is a collection of short motion games for visitors at a Cloud9 booth. A player steps up to a webcam and controls the game with a gesture. Someone waiting in line should be able to watch a round, understand the challenge and know what score to beat.

## First game — Egg Rush

**“Move your hand to catch eggs and avoid bombs.”** Catch as many as you can in 60 seconds. Normal eggs are worth 10 points, golden eggs are worth 30, and caught bombs subtract 20 points; the score cannot go below zero. Missing an object does not change the score.

| Moment | What the player sees and does |
| --- | --- |
| Ready | A thumbs-up illustration invites the player to hold a thumbs-up with either hand for 0.5 seconds. A circular indicator shows activation progress. |
| Practice | Slow normal eggs fall one at a time. Catch one to start a three-second countdown. Practice earns no points. |
| Play | Move the basket along the bottom of the screen. After the first ten seconds, golden eggs and bombs join normal eggs. Watch the score and time remaining above the play area. |
| Finish | At zero, stop scoring and show the final score and number of eggs caught. After five seconds, return to Ready with a fresh round. |

## How it should feel

- **Direct control.** Moving your hand to your left moves the basket to your left. A comfortable sweep should cover the full play area, seated or standing.
- **Readable catches.** An object scores once when it drops through the basket opening. The basket dips and brief positive or negative points appear. Keep the next object visible.
- **A close finish.** Start with short moves. Gradually increase the travel and shorten the gaps while keeping eggs reachable with a well-timed move. Use the same seeded pattern for every player so scores are comparable. Across a round, aim for approximately 80% normal eggs, 10% golden eggs and 10% bombs.

## Booth behavior

If tracking drops during play, pause the timer and falling eggs. Show “Raise one hand to continue.” Resume with a short countdown or reset after ten seconds without a hand. Keep the camera feed off the main playfield and save no video. Provide a mute toggle for procedural sound effects and remember that preference locally. The game should run offline once installed.

## First playtest

Watch a first-time player try the game without coaching. Can they catch the practice egg, reach both edges and explain a miss? Do they want another round? Then let a second player step in and check that the score, timer and basket reset cleanly.

Keep the prototype to Egg Rush. Revisit additional games, multiplayer, power-ups and a persistent leaderboard after the first playtest.