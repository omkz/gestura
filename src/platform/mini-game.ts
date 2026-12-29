import type { SoundId } from './audio'

export interface Point2D {
  x: number
  y: number
}

export interface HandInput {
  palm: number | null
  fingertip: Point2D | null
  thumbsUp: boolean
}

export interface MiniGame<State> {
  create(): State
  reset(state: State): State
  resume?(state: State): State
  update(state: State, input: HandInput | null, nowMs: number): State
  render(context: CanvasRenderingContext2D, state: State, options: { reducedMotion: boolean }): void
  collectSounds(previous: State, next: State, out: SoundId[]): void
  statusText(state: State): string
  readonly control: 'palm' | 'fingertip'
  readonly objectLabel: string
  countObjects(state: State): number
  countEffects(state: State): number
}