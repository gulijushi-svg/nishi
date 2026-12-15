/** Android release setup steps; no substitutes for account identity or service status. */
export const INITIAL_SETUP_STEP: number = 0
export const LAST_SETUP_STEP: number = 4

export class WelcomeState {
  version: number = 1
  step: number
  completed: boolean

  constructor(step: number = INITIAL_SETUP_STEP, completed: boolean = false) {
    this.step = step
    this.completed = completed
  }
}

export function setupNext(step: number): number {
  return isStep(step) ? Math.min(LAST_SETUP_STEP, step + 1) : INITIAL_SETUP_STEP
}

export function setupPrevious(step: number): number {
  return isStep(step) ? Math.max(INITIAL_SETUP_STEP, step - 1) : INITIAL_SETUP_STEP
}

function isStep(value: number): boolean {
  return Number.isInteger(value) && value >= INITIAL_SETUP_STEP && value <= LAST_SETUP_STEP
}

export function readWelcomeState(raw: string): WelcomeState {
  if (raw.length === 0) return new WelcomeState()
  if (raw.length > 128) throw new Error('WELCOME_INVALID')
  const decoded: WelcomeState = JSON.parse(raw) as WelcomeState
  if (!decoded || decoded.version !== 1 || !isStep(decoded.step) || typeof decoded.completed !== 'boolean' ||
    (decoded.completed && decoded.step !== LAST_SETUP_STEP)) throw new Error('WELCOME_INVALID')
  return new WelcomeState(decoded.step, decoded.completed)
}

export function changeSetupStep(state: WelcomeState, next: number): WelcomeState {
  if (!isStep(next)) throw new Error('WELCOME_INVALID')
  if (state.completed || Math.abs(state.step - next) > 1) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(next)
}

export function completeSetup(state: WelcomeState): WelcomeState {
  if (state.step !== LAST_SETUP_STEP) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(LAST_SETUP_STEP, true)
}
