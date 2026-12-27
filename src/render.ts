import {
  BASKET_RIM_Y,
  BASKET_WIDTH,
  EFFECT_DURATION_MS,
  EGG_RADIUS,
  EGG_SPAWN_Y,
  GROUND_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  basketCenterFromUnit,
  eggY,
  phaseRemainingMs,
  remainingPlayMs,
  scoreOf,
  type GameEffect,
  type GameState,
} from './game'
import type { DropKind } from './pattern'

const DEMO_LOOP_MS = 2_400
const DEMO_TARGETS = [0.3, 0.7] as const
const HUD_HEIGHT = 36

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

function drawObject(context: CanvasRenderingContext2D, x: number, y: number, kind: DropKind): void {
  if (kind === 'normal') {
    drawEgg(context, x, y)
    return
  }

  if (kind === 'golden') {
    context.fillStyle = '#ffd45c'
    context.strokeStyle = '#a86d13'
    context.lineWidth = 2
    context.beginPath()
    context.ellipse(x, y, EGG_RADIUS, EGG_RADIUS * 1.35, 0, 0, Math.PI * 2)
    context.fill()
    context.stroke()
    context.fillStyle = '#fff3b0'
    context.beginPath()
    context.arc(x - 3, y - 5, 2.5, 0, Math.PI * 2)
    context.fill()
    return
  }

  context.fillStyle = '#34363a'
  context.strokeStyle = '#17191c'
  context.lineWidth = 2
  context.beginPath()
  context.arc(x, y, EGG_RADIUS, 0, Math.PI * 2)
  context.fill()
  context.stroke()
  context.strokeStyle = '#9b5b39'
  context.lineWidth = 3
  context.beginPath()
  context.moveTo(x + 5, y - 9)
  context.quadraticCurveTo(x + 11, y - 18, x + 15, y - 12)
  context.stroke()
  context.fillStyle = '#f18b38'
  context.beginPath()
  context.arc(x + 15, y - 13, 2.5, 0, Math.PI * 2)
  context.fill()
}

function drawBasket(context: CanvasRenderingContext2D, centerX: number, dip: number, flash: string | null): void {
  const basketLeft = centerX - BASKET_WIDTH / 2
  const basketTop = GROUND_Y - 44 + dip
  context.fillStyle = '#bd713b'
  context.strokeStyle = '#70452e'
  context.lineWidth = 4
  context.beginPath()
  context.moveTo(basketLeft + 5, basketTop + 6)
  context.lineTo(basketLeft + 13, GROUND_Y - 4 + dip)
  context.lineTo(basketLeft + BASKET_WIDTH - 13, GROUND_Y - 4 + dip)
  context.lineTo(basketLeft + BASKET_WIDTH - 5, basketTop + 6)
  context.closePath()
  context.fill()
  context.stroke()

  context.fillStyle = flash ?? '#d89156'
  context.fillRect(basketLeft, basketTop, BASKET_WIDTH, 10)
  context.strokeRect(basketLeft, basketTop, BASKET_WIDTH, 10)
}

function drawEffect(context: CanvasRenderingContext2D, effect: GameEffect, ageMs: number): void {
  const progress = ageMs / EFFECT_DURATION_MS
  context.globalAlpha = Math.max(0, 1 - progress)

  if (effect.type === 'catch') {
    context.strokeStyle = effect.kind === 'bomb' ? '#d34f45' : effect.kind === 'golden' ? '#e5a914' : '#5c9e64'
    context.lineWidth = 4
    context.beginPath()
    context.arc(effect.x, effect.y - 5, 16 + progress * 18, 0, Math.PI * 2)
    context.stroke()
    if (effect.points !== 0) {
      context.fillStyle = effect.points < 0 ? '#b93832' : effect.kind === 'golden' ? '#a86d13' : '#367742'
      context.font = 'bold 24px system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      const feedback = effect.points > 0 ? `+${effect.points}` : String(effect.points)
      context.fillText(feedback, effect.x, effect.y - 36 - progress * 24)
    }
  } else {
    context.fillStyle = effect.kind === 'bomb' ? '#55575c' : effect.kind === 'golden' ? '#e5a914' : '#e0a84a'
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

function drawText(context: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center'): void {
  context.fillStyle = '#2b2620'
  context.font = `bold ${size}px system-ui, sans-serif`
  context.textAlign = align
  context.textBaseline = 'middle'
  context.fillText(text, x, y)
}

function drawPanel(context: CanvasRenderingContext2D, lines: readonly [string, number][]): void {
  const lineHeight = 44
  const height = lines.length * lineHeight + 28
  const top = (GROUND_Y - height) / 2 + HUD_HEIGHT / 2
  context.fillStyle = 'rgba(246, 241, 232, 0.92)'
  context.strokeStyle = '#8d7964'
  context.lineWidth = 2
  context.fillRect(WORLD_WIDTH / 2 - 210, top, 420, height)
  context.strokeRect(WORLD_WIDTH / 2 - 210, top, 420, height)
  lines.forEach(([text, size], index) => {
    drawText(context, text, WORLD_WIDTH / 2, top + 14 + lineHeight * (index + 0.5), size)
  })
}

function drawHud(context: CanvasRenderingContext2D, state: GameState): void {
  context.fillStyle = 'rgba(43, 38, 32, 0.08)'
  context.fillRect(0, 0, WORLD_WIDTH, HUD_HEIGHT)
  drawText(context, `Score ${scoreOf(state)}`, 16, HUD_HEIGHT / 2, 20, 'left')
  drawText(context, `Time ${Math.ceil(remainingPlayMs(state) / 1000)}`, WORLD_WIDTH - 16, HUD_HEIGHT / 2, 20, 'right')
}

function drawReadyDemo(context: CanvasRenderingContext2D, nowMs: number): void {
  const loop = Math.floor(nowMs / DEMO_LOOP_MS)
  const t = (nowMs % DEMO_LOOP_MS) / DEMO_LOOP_MS
  const from = basketCenterFromUnit(DEMO_TARGETS[(loop + 1) % DEMO_TARGETS.length]!)
  const to = basketCenterFromUnit(DEMO_TARGETS[loop % DEMO_TARGETS.length]!)
  const move = Math.min(1, t / 0.5)
  const basketX = from + (to - from) * (move * move * (3 - 2 * move))
  const fall = Math.min(1, t / 0.75)

  context.globalAlpha = 0.55
  if (fall < 1) drawEgg(context, to, EGG_SPAWN_Y + fall * (BASKET_RIM_Y - EGG_SPAWN_Y))
  drawBasket(context, basketX, fall >= 1 && t < 0.85 ? 4 : 0, fall >= 1 ? '#efbb59' : null)
  context.globalAlpha = 1
  context.font = '30px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText('✋', basketX, GROUND_Y + 28)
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

  if (state.phase === 'ready') {
    drawReadyDemo(context, state.lastUpdateAt ?? 0)
    drawPanel(context, [['Move your hand to catch the eggs', 24], ['Raise either hand to take control', 20]])
    context.restore()
    return
  }

  for (const egg of state.eggs) {
    drawObject(context, egg.x, eggY(egg, state.playClockMs), egg.kind)
  }

  let basketDip = 0
  let basketFlash: string | null = null
  for (const effect of state.effects) {
    const ageMs = state.effectClockMs - effect.atMs
    if (effect.type === 'catch' && ageMs >= 0 && ageMs < 300) {
      basketDip = Math.max(basketDip, Math.sin(ageMs / 300 * Math.PI) * 6)
      if (effect.kind === 'bomb') basketFlash = '#dc6256'
      else if (basketFlash === null) basketFlash = effect.kind === 'golden' ? '#efbb59' : '#90bd79'
    }
  }
  drawBasket(context, state.basketCenterX, basketDip, basketFlash)

  for (const effect of state.effects) {
    const ageMs = state.effectClockMs - effect.atMs
    if (ageMs >= 0 && ageMs < EFFECT_DURATION_MS) drawEffect(context, effect, ageMs)
  }

  const secondsLeft = Math.ceil(phaseRemainingMs(state) / 1000)
  switch (state.phase) {
    case 'practice':
      drawText(context, 'Practice — catch an egg to start', WORLD_WIDTH / 2, HUD_HEIGHT / 2, 20)
      break
    case 'countdown':
      drawText(context, 'Get ready!', WORLD_WIDTH / 2, HUD_HEIGHT / 2, 20)
      drawText(context, String(secondsLeft), WORLD_WIDTH / 2, GROUND_Y / 2, 96)
      break
    case 'play':
      drawHud(context, state)
      break
    case 'paused':
      drawHud(context, state)
      drawPanel(context, [['Raise one hand to continue', 24], [`Resetting in ${secondsLeft}`, 18]])
      break
    case 'resuming':
      drawHud(context, state)
      drawText(context, String(secondsLeft), WORLD_WIDTH / 2, GROUND_Y / 2, 96)
      break
    case 'results':
      drawHud(context, state)
      drawPanel(context, [
        ["Time's up!", 28],
        [`Final score ${scoreOf(state)}`, 24],
        [`Eggs caught ${state.catches}`, 24],
        [`Next round in ${secondsLeft}`, 18],
      ])
      break
  }

  context.restore()
}
