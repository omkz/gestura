import type { SoundId } from './audio'

export interface MiniGame<State> {
  create(): State
  reset(state: State): State
  update(state: State, sample: number | null, nowMs: number, thumbsUp?: boolean): State
  render(context: CanvasRenderingContext2D, state: State, options: { reducedMotion: boolean }): void
  collectSounds(previous: State, next: State, out: SoundId[]): void
  statusText(state: State): string
  readonly objectLabel: string
  countObjects(state: State): number
  countEffects(state: State): number
}