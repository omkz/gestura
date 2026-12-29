# Gestura

*Your body is the controller.*

**Game design document · v0.2 · Single player**

Gestura is a collection of webcam games for the Cloud9 booth. Someone waiting in line should be able to watch a round, understand the controls and see the score to beat.

## One turn at the booth

1. Hold a thumbs-up with either hand for half a second to fill the ring.
2. Practice without a timer or points. The first catch or hit starts a three-second countdown.
3. Play for 60 seconds. Keep the score and time visible above the action.
4. At zero, stop scoring. Show results for five seconds, then clear the playfield and wait for a new thumbs-up.

Both games mirror the player's movements. Scores never drop below zero.

## Egg Rush

**Move your hand to catch eggs and avoid bombs.**

The basket follows the center of the palm. A sweep across the middle 80% of the camera view moves it from edge to edge. Practice drops one slow egg at a time.

Each object scores once as it crosses the basket opening. The basket dips and the points flash above it. A normal egg earns 10 points, a golden egg earns 30 and a bomb costs 20. Misses cost nothing. Show the final score and eggs caught.

Start near the center. After ten seconds, mix in golden eggs and bombs. Widen the moves and shorten the gaps while keeping each egg reachable. Give everyone the same drop pattern, with roughly 80% normal eggs, 10% golden eggs and 10% bombs.

## Bug Hunter (planned)

**Point at the bugs. Avoid the bombs.**

Move the crosshair left, right, up and down with the tip of either index finger. In practice, show “Point at the bug!” and place a stationary bug away from the crosshair. It stays until hit.

A bug pops and shows its points as soon as the center of the crosshair enters it. Each ordinary bug scores once, adding 10 points and extending the streak. If the ring around the bug empties first, it escapes and breaks the streak. Show the final score, bugs caught and longest streak. Streaks earn no extra points.

### First prototype

Use ordinary bugs only. Try one 72-pixel target at a time on the 640 × 480 playfield. Each bug escapes after two seconds. Wait 150 ms after a hit or escape before showing the next bug.

Use the same sequence of positions for each player. Keep bugs clear of the score and timer. If a bug appears under the crosshair, require the player to move out and back in to score.

### After the first playtest

Once aiming feels reliable, introduce golden bugs and bombs ten seconds into each round. Shorten target lifetimes as the round progresses.

- A golden bug carries a star, earns 30 points and extends the streak.
- A bomb has a fuse. Hitting it costs 20 points, breaks the streak and clears the current target. Leave a clear path to the bug.

## Booth behavior

Settings pauses the game. Losing tracking during practice or the initial countdown returns the player to the start screen. During play, keep the timer and game simulation running. Egg Rush holds the basket at its last valid position; Bug Hunter hides the crosshair until the next valid fingertip sample. Resume control immediately, without carrying a collision sweep across the tracking gap.

Keep the optional webcam preview outside the playfield. Highlight the palm in Egg Rush and the fingertip in Bug Hunter. Support offline play, remember the mute setting locally and save no video.

## Playtest

Watch two new players take consecutive turns without coaching. Can they finish practice, reach the edges while seated and explain a miss? Try a fast sweep and a brief tracking loss, confirming that the red preview indicator remains visible and the games continue. Check that the next player starts with a clear playfield, a full timer and zero points.
