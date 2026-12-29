import { activationProgress, WORLD_HEIGHT, WORLD_WIDTH, type GameState } from './game'

function drawText(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number): void {
  context.fillStyle = '#2b2620'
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
    drawText(context, 'Point at the bug!', WORLD_WIDTH / 2, 28, 22)
  }

  if (state.crosshair !== null) drawCrosshair(context, state.crosshair.x, state.crosshair.y)
  context.restore()
}