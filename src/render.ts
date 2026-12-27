import {
  BASKET_WIDTH,
  EFFECT_DURATION_MS,
  EGG_RADIUS,
  GROUND_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  eggY,
  type GameEffect,
  type GameState,
} from './game'

function drawEgg(context: CanvasRenderingContext2D, x: number, y: number): void {
  context.fillStyle = '#fffdf5'
  context.strokeStyle = '#c99a52'
  context.lineWidth = 2
  context.beginPath()
  context.ellipse(x, y, EGG_RADIUS, EGG_RADIUS * 1.35, 0, 0, Math.PI * 2)
  context.fill()
  context.stroke()
  context.fillStyle = '#f1d8a8'
  context.beginPath()
  context.ellipse(x - 3, y - 5, 2, 4, -0.3, 0, Math.PI * 2)
  context.fill()
}

function drawEffect(context: CanvasRenderingContext2D, effect: GameEffect, ageMs: number): void {
  const progress = ageMs / EFFECT_DURATION_MS
  context.globalAlpha = Math.max(0, 1 - progress)

  if (effect.type === 'catch') {
    context.strokeStyle = '#efac35'
    context.lineWidth = 4
    context.beginPath()
    context.arc(effect.x, effect.y - 5, 16 + progress * 18, 0, Math.PI * 2)
    context.stroke()
    context.fillStyle = '#efac35'
    context.beginPath()
    context.arc(effect.x, effect.y - 5, 4, 0, Math.PI * 2)
    context.fill()
  } else {
    context.fillStyle = '#e0a84a'
    for (let shard = 0; shard < 4; shard += 1) {
      const angle = shard * Math.PI / 2 + Math.PI / 4
      const distance = 8 + progress * 18
      const shardX = effect.x + Math.cos(angle) * distance
      const shardY = effect.y - 3 + Math.sin(angle) * distance * 0.45
      context.beginPath()
      context.moveTo(shardX, shardY)
      context.lineTo(shardX + Math.cos(angle) * 7, shardY + Math.sin(angle) * 7)
      context.lineTo(shardX - Math.sin(angle) * 5, shardY + Math.cos(angle) * 5)
      context.closePath()
      context.fill()
    }
  }

  context.globalAlpha = 1
}

export function renderGame(context: CanvasRenderingContext2D, state: GameState): void {
  const { canvas } = context
  context.save()
  context.scale(canvas.width / WORLD_WIDTH, canvas.height / WORLD_HEIGHT)

  context.fillStyle = '#f6f1e8'
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT)

  context.strokeStyle = '#8d7964'
  context.lineWidth = 3
  context.beginPath()
  context.moveTo(0, GROUND_Y)
  context.lineTo(WORLD_WIDTH, GROUND_Y)
  context.stroke()

  for (const egg of state.eggs) {
    drawEgg(context, egg.x, eggY(egg, state.playClockMs))
  }

  let basketDip = 0
  let basketFlash = false
  for (const effect of state.effects) {
    const ageMs = state.playClockMs - effect.atMs
    if (effect.type === 'catch' && ageMs >= 0 && ageMs < 300) {
      basketDip = Math.max(basketDip, Math.sin(ageMs / 300 * Math.PI) * 6)
      basketFlash = true
    }
  }

  const basketLeft = state.basketCenterX - BASKET_WIDTH / 2
  const basketTop = GROUND_Y - 44 + basketDip
  context.fillStyle = '#bd713b'
  context.strokeStyle = '#70452e'
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(basketLeft + 5, basketTop + 6)
  context.lineTo(basketLeft + 13, GROUND_Y - 4 + basketDip)
  context.lineTo(basketLeft + BASKET_WIDTH - 13, GROUND_Y - 4 + basketDip)
  context.lineTo(basketLeft + BASKET_WIDTH - 5, basketTop + 6)
  context.closePath()
  context.fill()
  context.stroke()

  context.fillStyle = basketFlash ? '#efbb59' : '#d89156'
  context.fillRect(basketLeft, basketTop, BASKET_WIDTH, 10)
  context.strokeRect(basketLeft, basketTop, BASKET_WIDTH, 10)

  for (const effect of state.effects) {
    const ageMs = state.playClockMs - effect.atMs
    if (ageMs >= 0 && ageMs < EFFECT_DURATION_MS) drawEffect(context, effect, ageMs)
  }

  context.restore()
}