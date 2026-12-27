# Gestura
*Your body is the controller.*

**Game Design Document · v0.1 · Single-player prototype**

Gestura is a collection of short motion games for visitors at a Cloud9 booth. A player steps up to a webcam and controls the game with a gesture. Someone waiting in line should be able to watch a round, understand the challenge and know what score to beat.

## First game — Egg Rush

**“Move your hand to catch the eggs.”** Catch as many as you can in 60 seconds. Each egg is worth 10 points. A missed egg breaks on the ground and costs only the chance to score.

| Moment | What the player sees and does |
| --- | --- |
| Ready | A looping animation shows a hand moving a basket under a falling egg. Raise either hand to take control. |
| Practice | Slow eggs fall one at a time. Catch one to start a three-second countdown. Practice earns no points. |
| Play | Move the basket along the bottom of the screen. Watch the score and time remaining above the play area. |
| Finish | At zero, stop scoring and show the final score and number of eggs caught. After five seconds, return to Ready with a fresh round. |

## How it should feel

- **Direct control.** Moving your hand to your left moves the basket to your left. A comfortable sweep should cover the full play area, seated or standing.
- **Readable catches.** An egg scores once when it drops through the basket opening. The basket dips and a brief +10 appears. Keep the next egg visible.
- **A close finish.** Start with short moves. Gradually increase the distance between drops and shorten the gaps. Use the same sequence for each player. Every egg should be reachable with a well-timed move.

## Booth behavior

If tracking drops during play, pause the timer and falling eggs. Show “Raise one hand to continue.” Resume with a short countdown or reset after ten seconds without a hand. Keep the camera feed off the main playfield and save no video. The game should run offline once installed.

## First playtest

Watch a first-time player try the game without coaching. Can they catch the practice egg, reach both edges and explain a miss? Do they want another round? Then let a second player step in and check that the score, timer and basket reset cleanly.

Keep the prototype to Egg Rush. Revisit additional games, multiplayer, power-ups and a persistent leaderboard after the first playtest.# Gestura
*Your body is the controller.*

**Game Design Document · v0.1 · Single-player prototype**

Gestura is a collection of short motion games for visitors at a Cloud9 booth. A player steps up to a webcam and controls the game with a gesture. Someone waiting in line should be able to watch a round, understand the challenge and know what score to beat.

## First game — Egg Rush

**“Move your hand to catch the eggs.”** Catch as many as you can in 60 seconds. Each egg is worth 10 points. A missed egg breaks on the ground and costs only the chance to score.

| Moment | What the player sees and does |
| --- | --- |
| Ready | A looping animation shows a hand moving a basket under a falling egg. Raise either hand to take control. |
| Practice | Slow eggs fall one at a time. Catch one to start a three-second countdown. Practice earns no points. |
| Play | Move the basket along the bottom of the screen. Watch the score and time remaining above the play area. |
| Finish | At zero, stop scoring and show the final score and number of eggs caught. After five seconds, return to Ready with a fresh round. |

## How it should feel

- **Direct control.** Moving your hand to your left moves the basket to your left. A comfortable sweep should cover the full play area, seated or standing.
- **Readable catches.** An egg scores once when it drops through the basket opening. The basket dips and a brief +10 appears. Keep the next egg visible.
- **A close finish.** Start with short moves. Gradually increase the distance between drops and shorten the gaps. Use the same sequence for each player. Every egg should be reachable with a well-timed move.

## Booth behavior

If tracking drops during play, pause the timer and falling eggs. Show “Raise one hand to continue.” Resume with a short countdown or reset after ten seconds without a hand. Keep the camera feed off the main playfield and save no video. The game should run offline once installed.

## First playtest

Watch a first-time player try the game without coaching. Can they catch the practice egg, reach both edges and explain a miss? Do they want another round? Then let a second player step in and check that the score, timer and basket reset cleanly.

Keep the prototype to Egg Rush. Revisit additional games, multiplayer, power-ups and a persistent leaderboard after the first playtest.