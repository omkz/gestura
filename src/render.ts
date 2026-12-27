import { BASKET_WIDTH, WORLD_HEIGHT, WORLD_WIDTH, type GameState } from './game'

export function renderGame(context: CanvasRenderingContext2D, state: GameState): void {
  const { canvas } = context
  context.save()
  context.scale(canvas.width / WORLD_WIDTH, canvas.height / WORLD_HEIGHT)

  context.fillStyle = '#f6f1e8'
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT)

  const groundY = WORLD_HEIGHT - 54
  context.strokeStyle = '#8d7964'
  context.lineWidth = 3
  context.beginPath()
  context.moveTo(0, groundY)
  context.lineTo(WORLD_WIDTH, groundY)
  context.stroke()

  const basketLeft = state.basketCenterX - BASKET_WIDTH / 2
  const basketTop = groundY - 44
  context.fillStyle = '#bd713b'
  context.strokeStyle = '#70452e'
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(basketLeft + 5, basketTop + 6)
  context.lineTo(basketLeft + 13, groundY - 4)
  context.lineTo(basketLeft + BASKET_WIDTH - 13, groundY - 4)
  context.lineTo(basketLeft + BASKET_WIDTH - 5, basketTop + 6)
  context.closePath()
  context.fill()
  context.stroke()

  context.fillStyle = '#d89156'
  context.fillRect(basketLeft, basketTop, BASKET_WIDTH, 10)
  context.strokeRect(basketLeft, basketTop, BASKET_WIDTH, 10)

  context.restore()
}