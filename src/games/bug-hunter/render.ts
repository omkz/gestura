import {
  activationProgress,
  phaseRemainingMs,
  remainingPlayMs,
  targetLifeFraction,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type GameState,
} from './game'

function drawText(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color = '#2b2620',
): void {
  context.fillStyle = color
  context.font = `${size}px system-ui, sans-serif`
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, x, y)
}

function drawCrosshair(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.strokeStyle = '#24775a'
  context.lineWidth = 3
  context.beginPath()
  context.arc(x, y, 18, 0, Math.PI * 2)
  context.moveTo(x - 26, y)
  context.lineTo(x - 10, y)
  context.moveTo(x + 10, y)
  context.lineTo(x + 26, y)
  context.moveTo(x, y - 26)
  context.lineTo(x, y - 10)
  context.moveTo(x, y + 10)
  context.lineTo(x, y + 26)
  context.stroke()
}

function drawBug(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.strokeStyle = '#31563b'
  context.lineWidth = 3
  context.lineCap = 'round'
  for (const direction of [-1, 1]) {
    for (const offset of [-11, 0, 11]) {
      context.beginPath()
      context.moveTo(x + direction * 13, y + offset)
      context.lineTo(x + direction * 29, y + offset + direction * 7)
      context.stroke()
    }
  }

  context.beginPath()
  context.moveTo(x + 15, y - 12)
  context.quadraticCurveTo(x + 24, y - 28, x + 17, y - 32)
  context.moveTo(x + 21, y - 10)
  context.quadraticCurveTo(x + 34, y - 21, x + 29, y - 27)
  context.stroke()

  context.fillStyle = '#74a85b'
  context.strokeStyle = '#31563b'
  context.lineWidth = 3
  context.beginPath()
  context.ellipse(x - 3, y + 3, 22, 17, -0.12, 0, Math.PI * 2)
  context.fill()
  context.stroke()
  context.fillStyle = '#88bb69'
  context.beginPath()
  context.arc(x + 17, y - 8, 13, 0, Math.PI * 2)
  context.fill()
  context.stroke()
  context.fillStyle = '#fffdf5'
  context.beginPath()
  context.arc(x + 20, y - 11, 3.2, 0, Math.PI * 2)
  context.arc(x + 29, y - 8, 3.2, 0, Math.PI * 2)
  context.fill()
  context.fillStyle = '#243329'
  context.beginPath()
  context.arc(x + 21, y - 11, 1.4, 0, Math.PI * 2)
  context.arc(x + 30, y - 8, 1.4, 0, Math.PI * 2)
  context.fill()
}

function drawTarget(context: CanvasRenderingContext2D, state: GameState): void {
  const target = state.target
  if (target === null) return
  if (target.expiresAt !== null) {
    const fraction = targetLifeFraction(target, state.playClockMs)
    context.beginPath()
    context.arc(target.x, target.y, 43, 0, Math.PI * 2)
    context.strokeStyle = '#e2d7c6'
    context.lineWidth = 5
    context.stroke()
    if (fraction > 0) {
      context.beginPath()
      context.arc(target.x, target.y, 43, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * fraction)
      context.strokeStyle = '#d58b39'
      context.lineWidth = 5
      context.lineCap = 'round'
      context.stroke()
    }
  }
  drawBug(context, target.x, target.y)
}

function drawHud(context: CanvasRenderingContext2D, state: GameState): void {
  context.fillStyle = '#e9e1d4'
  context.fillRect(0, 0, WORLD_WIDTH, 56)
  if (state.phase === 'practice') {
    drawText(context, 'Practice', WORLD_WIDTH / 2, 28, 19)
    return
  }
  if (state.phase !== 'play' && state.phase !== 'paused' && state.phase !== 'resuming') return
  drawText(context, `Score ${state.score}`, 94, 28, 18)
  drawText(context, `${Math.ceil(remainingPlayMs(state) / 1_000)}s`, WORLD_WIDTH / 2, 28, 21)
  drawText(context, `Streak ${state.streak}`, WORLD_WIDTH - 100, 28, 18)
}

function drawOverlay(context: CanvasRenderingContext2D, title: string, subtitle: string): void {
  context.fillStyle = 'rgba(246, 241, 232, 0.88)'
  context.fillRect(48, 150, WORLD_WIDTH - 96, 180)
  drawText(context, title, WORLD_WIDTH / 2, 210, 34)
  drawText(context, subtitle, WORLD_WIDTH / 2, 262, 19, '#625a4f')
}

export function renderGame(context: CanvasRenderingContext2D, state: GameState): void {
  const { canvas } = context
  context.save()
  context.scale(canvas.width / WORLD_WIDTH, canvas.height / WORLD_HEIGHT)
  context.fillStyle = '#f6f1e8'
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT)

  if (state.phase === 'ready') {
    const centerX = WORLD_WIDTH / 2
    const centerY = 220
    context.beginPath()
    context.arc(centerX, centerY, 70, 0, Math.PI * 2)
    context.strokeStyle = '#d8cbb5'
    context.lineWidth = 8
    context.stroke()
    const progress = activationProgress(state)
    if (progress > 0) {
      context.beginPath()
      context.arc(centerX, centerY, 70, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress)
      context.strokeStyle = '#d79a35'
      context.lineWidth = 8
      context.stroke()
    }
    drawText(context, 'Thumbs up to start!', centerX, 330, 26)
    drawText(context, 'Hold for 0.5 seconds', centerX, 366, 18)
  } else {
    drawHud(context, state)
    if (state.phase === 'practice') {
      drawTarget(context, state)
      drawText(context, 'Hit the bug to start the round', WORLD_WIDTH / 2, WORLD_HEIGHT - 30, 20)
    } else if (state.phase === 'countdown') {
      drawOverlay(context, String(Math.max(1, Math.ceil(phaseRemainingMs(state) / 1_000))), 'Get ready!')
    } else if (state.phase === 'play') {
      drawTarget(context, state)
    } else if (state.phase === 'paused') {
      drawTarget(context, state)
      drawOverlay(context, 'Raise one hand to continue', 'The round is paused')
    } else if (state.phase === 'resuming') {
      drawTarget(context, state)
      drawOverlay(context, String(Math.max(1, Math.ceil(phaseRemainingMs(state) / 1_000))), 'Get back into position')
    } else {
      drawOverlay(context, 'Round complete!', `Score ${state.score}  ·  Catches ${state.catches}`)
      drawText(context, `Longest streak ${state.longestStreak}`, WORLD_WIDTH / 2, 300, 18, '#625a4f')
    }
  }

  if (state.crosshair !== null) drawCrosshair(context, state.crosshair.x, state.crosshair.y)
  context.restore()
}