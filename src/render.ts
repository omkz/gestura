import {
  BASKET_WIDTH,
  EFFECT_DURATION_MS,
  EGG_RADIUS,
  GROUND_Y,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  activationProgress,
  eggY,
  phaseRemainingMs,
  remainingPlayMs,
  scoreOf,
  type GameEffect,
  type GameState,
} from './game'
import type { DropKind } from './pattern'

const HUD_HEIGHT = 36
export const GOLDEN_PARTICLES = 8
export const MAX_PARTICLES = 24

export interface ParticlePoint {
  x: number
  y: number
  radius: number
  alpha: number
}

export interface TimerPulse {
  scale: number
  urgent: boolean
}

export interface ScorePop {
  scale: number
  color: string | null
}

export interface RenderOptions {
  reducedMotion?: boolean
}

const PARTICLE_POINTS: ParticlePoint[] = Array.from({ length: MAX_PARTICLES }, () => ({
  x: 0,
  y: 0,
  radius: 0,
  alpha: 0,
}))
const TIMER_PULSE: TimerPulse = { scale: 1, urgent: false }
const SCORE_POP: ScorePop = { scale: 1, color: null }
const DEFAULT_RENDER_OPTIONS: RenderOptions = { reducedMotion: false }

export function goldenParticle(
  effect: GameEffect,
  index: number,
  ageMs: number,
  out: ParticlePoint,
  reducedMotion = false,
): void {
  const progress = reducedMotion ? 0 : Math.min(1, Math.max(0, ageMs / 600))
  const angle = index * 2.399963 + effect.x * 0.013 + effect.atMs * 0.001
  const distance = (10 + index % 4 * 3) * progress
  out.x = effect.x + Math.cos(angle) * distance
  out.y = effect.y - 7 + Math.sin(angle) * distance + progress * progress * 12
  out.radius = 1.5 + index % 3 * 0.35
  out.alpha = reducedMotion ? 0.65 : 1 - progress
}

export function timerPulse(remainingMs: number, reducedMotion = false): TimerPulse {
  const urgent = remainingMs > 0 && remainingMs <= 10_000
  TIMER_PULSE.urgent = urgent
  TIMER_PULSE.scale = urgent && !reducedMotion
    ? 1 + 0.04 * ((Math.sin((10_000 - Math.max(0, remainingMs)) / 250 * Math.PI * 2) + 1) / 2)
    : 1
  return TIMER_PULSE
}

export function scorePop(state: GameState, reducedMotion = false): ScorePop {
  let latestCatch: GameEffect | null = null
  for (const effect of state.effects) {
    if (effect.type === 'catch' && effect.points !== 0 && (latestCatch === null || effect.atMs > latestCatch.atMs)) {
      latestCatch = effect
    }
  }

  const ageMs = latestCatch === null ? Number.POSITIVE_INFINITY : state.effectClockMs - latestCatch.atMs
  if (latestCatch === null || ageMs < 0 || ageMs >= 300) {
    SCORE_POP.scale = 1
    SCORE_POP.color = null
    return SCORE_POP
  }

  SCORE_POP.scale = reducedMotion ? 1 : 1 + Math.sin(ageMs / 300 * Math.PI) * 0.06
  SCORE_POP.color = latestCatch.points < 0 ? '#b93832' : latestCatch.kind === 'golden' ? '#a86d13' : '#367742'
  return SCORE_POP
}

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

function drawBombExplosion(
  context: CanvasRenderingContext2D,
  effect: GameEffect,
  progress: number,
  reducedMotion: boolean,
): void {
  const burstProgress = reducedMotion ? 0.5 : progress
  const outerRadius = 9 + burstProgress * 18
  const innerRadius = outerRadius * 0.55
  context.fillStyle = '#e66c39'
  context.strokeStyle = '#ab382c'
  context.lineWidth = 2
  context.beginPath()
  for (let point = 0; point < 12; point += 1) {
    const angle = point * Math.PI / 6
    const radius = point % 2 === 0 ? outerRadius : innerRadius
    const x = effect.x + Math.cos(angle) * radius
    const y = effect.y - 5 + Math.sin(angle) * radius * 0.8
    if (point === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  }
  context.closePath()
  context.fill()
  context.stroke()

  context.fillStyle = '#55575c'
  for (let puff = 0; puff < 3; puff += 1) {
    const angle = puff * Math.PI * 2 / 3 - Math.PI / 2
    const distance = reducedMotion ? 12 : 7 + progress * 12
    context.beginPath()
    context.arc(
      effect.x + Math.cos(angle) * distance,
      effect.y - 5 + Math.sin(angle) * distance * 0.55,
      reducedMotion ? 4 : 3 + progress * 2,
      0,
      Math.PI * 2,
    )
    context.fill()
  }
}

function drawGoldenParticles(
  context: CanvasRenderingContext2D,
  effect: GameEffect,
  ageMs: number,
  reducedMotion: boolean,
  available: number,
): number {
  const count = Math.min(GOLDEN_PARTICLES, available)
  context.fillStyle = '#f2b928'
  for (let index = 0; index < count; index += 1) {
    const particle = PARTICLE_POINTS[index]!
    goldenParticle(effect, index, ageMs, particle, reducedMotion)
    context.globalAlpha = particle.alpha
    context.beginPath()
    context.moveTo(particle.x, particle.y - particle.radius * 2)
    context.lineTo(particle.x + particle.radius * 0.55, particle.y - particle.radius * 0.55)
    context.lineTo(particle.x + particle.radius * 2, particle.y)
    context.lineTo(particle.x + particle.radius * 0.55, particle.y + particle.radius * 0.55)
    context.lineTo(particle.x, particle.y + particle.radius * 2)
    context.lineTo(particle.x - particle.radius * 0.55, particle.y + particle.radius * 0.55)
    context.lineTo(particle.x - particle.radius * 2, particle.y)
    context.lineTo(particle.x - particle.radius * 0.55, particle.y - particle.radius * 0.55)
    context.closePath()
    context.fill()
  }
  context.globalAlpha = reducedMotion ? 0.55 : 1
  return count
}

function drawEffect(context: CanvasRenderingContext2D, effect: GameEffect, ageMs: number, reducedMotion: boolean): void {
  const progress = ageMs / EFFECT_DURATION_MS
  context.globalAlpha = reducedMotion ? 0.55 : Math.max(0, 1 - progress)

  if (effect.type === 'catch') {
    context.strokeStyle = effect.kind === 'bomb' ? '#d34f45' : effect.kind === 'golden' ? '#e5a914' : '#5c9e64'
    context.lineWidth = 4
    context.beginPath()
    context.arc(effect.x, effect.y - 5, 16 + (reducedMotion ? 0 : progress * 18), 0, Math.PI * 2)
    context.stroke()
    if (effect.kind === 'bomb') drawBombExplosion(context, effect, progress, reducedMotion)
    if (effect.points !== 0 || effect.kind === 'bomb') {
      context.fillStyle = effect.kind === 'bomb' || effect.points < 0
        ? '#b93832'
        : effect.kind === 'golden' ? '#a86d13' : '#367742'
      context.font = 'bold 24px system-ui, sans-serif'
      context.textAlign = 'center'
      context.textBaseline = 'middle'
      const feedback = effect.points > 0 ? `+${effect.points}` : String(effect.points)
      context.fillText(feedback, effect.x, effect.y - 36 - (reducedMotion ? 0 : progress * 24))
    }
  } else {
    context.fillStyle = effect.kind === 'bomb' ? '#55575c' : effect.kind === 'golden' ? '#e5a914' : '#e0a84a'
    for (let shard = 0; shard < 4; shard += 1) {
      const angle = shard * Math.PI / 2 + Math.PI / 4
      const distance = 8 + (reducedMotion ? 0 : progress * 18)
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

function drawHud(context: CanvasRenderingContext2D, state: GameState, reducedMotion: boolean): void {
  context.fillStyle = 'rgba(43, 38, 32, 0.08)'
  context.fillRect(0, 0, WORLD_WIDTH, HUD_HEIGHT)

  const pop = scorePop(state, reducedMotion)
  context.save()
  context.translate(16, HUD_HEIGHT / 2)
  context.scale(pop.scale, pop.scale)
  context.fillStyle = pop.color ?? '#2b2620'
  context.font = 'bold 20px system-ui, sans-serif'
  context.textAlign = 'left'
  context.textBaseline = 'middle'
  context.fillText(`Score ${scoreOf(state)}`, 0, 0)
  context.restore()

  const remainingMs = remainingPlayMs(state)
  const pulse = timerPulse(state.phase === 'results' ? 0 : remainingMs, reducedMotion)
  context.save()
  context.translate(WORLD_WIDTH - 16, HUD_HEIGHT / 2)
  context.scale(pulse.scale, pulse.scale)
  context.fillStyle = pulse.urgent ? '#b93832' : '#2b2620'
  context.font = 'bold 20px system-ui, sans-serif'
  context.textAlign = 'right'
  context.textBaseline = 'middle'
  context.fillText(`Time ${Math.ceil(remainingMs / 1000)}`, 0, 0)
  context.restore()
}

function drawReadyPrompt(context: CanvasRenderingContext2D, progress: number): void {
  const centerX = WORLD_WIDTH / 2
  const centerY = 228
  context.beginPath()
  context.arc(centerX, centerY, 82, 0, Math.PI * 2)
  context.strokeStyle = '#d8cbb5'
  context.lineWidth = 9
  context.stroke()
  if (progress > 0) {
    context.beginPath()
    context.arc(centerX, centerY, 82, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress)
    context.strokeStyle = '#d79a35'
    context.lineWidth = 9
    context.lineCap = 'round'
    context.stroke()
    context.lineCap = 'butt'
  }

  context.beginPath()
  context.moveTo(295, 247)
  context.bezierCurveTo(302, 253, 310, 249, 314, 238)
  context.lineTo(322, 207)
  context.bezierCurveTo(327, 187, 326, 170, 339, 170)
  context.bezierCurveTo(351, 170, 353, 182, 349, 201)
  context.lineTo(344, 225)
  context.bezierCurveTo(350, 230, 359, 230, 365, 237)
  context.bezierCurveTo(372, 244, 370, 253, 366, 260)
  context.bezierCurveTo(372, 268, 369, 277, 364, 283)
  context.bezierCurveTo(367, 291, 361, 298, 352, 298)
  context.lineTo(310, 298)
  context.bezierCurveTo(298, 296, 292, 289, 295, 278)
  context.bezierCurveTo(286, 270, 287, 259, 295, 252)
  context.closePath()
  context.fillStyle = '#f1d8a8'
  context.strokeStyle = '#8d7964'
  context.lineWidth = 4
  context.fill()
  context.stroke()

  context.beginPath()
  context.moveTo(300, 270)
  context.quadraticCurveTo(320, 278, 341, 274)
  context.moveTo(300, 284)
  context.quadraticCurveTo(326, 290, 350, 285)
  context.strokeStyle = '#c99a72'
  context.lineWidth = 3
  context.stroke()

  drawText(context, 'Thumbs up to start!', centerX, 344, 26)
  drawText(context, 'Hold for 0.5 seconds', centerX, 378, 18)
}

export function renderGame(
  context: CanvasRenderingContext2D,
  state: GameState,
  options: RenderOptions = DEFAULT_RENDER_OPTIONS,
): void {
  const reducedMotion = options.reducedMotion ?? false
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
    drawReadyPrompt(context, activationProgress(state))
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
      if (!reducedMotion) basketDip = Math.max(basketDip, Math.sin(ageMs / 300 * Math.PI) * 6)
      if (effect.kind === 'bomb') basketFlash = '#dc6256'
      else if (basketFlash === null) basketFlash = effect.kind === 'golden' ? '#efbb59' : '#90bd79'
    }
  }
  drawBasket(context, state.basketCenterX, basketDip, basketFlash)

  let particlesDrawn = 0
  for (const effect of state.effects) {
    const ageMs = state.effectClockMs - effect.atMs
    if (ageMs >= 0 && ageMs < EFFECT_DURATION_MS) {
      if (effect.type === 'catch' && effect.kind === 'golden' && particlesDrawn < MAX_PARTICLES) {
        particlesDrawn += drawGoldenParticles(
          context,
          effect,
          ageMs,
          reducedMotion,
          MAX_PARTICLES - particlesDrawn,
        )
      }
      drawEffect(context, effect, ageMs, reducedMotion)
    }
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
      drawHud(context, state, reducedMotion)
      break
    case 'paused':
      drawHud(context, state, reducedMotion)
      drawPanel(context, [['Raise one hand to continue', 24], [`Resetting in ${secondsLeft}`, 18]])
      break
    case 'resuming':
      drawHud(context, state, reducedMotion)
      drawText(context, String(secondsLeft), WORLD_WIDTH / 2, GROUND_Y / 2, 96)
      break
    case 'results':
      drawHud(context, state, reducedMotion)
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
