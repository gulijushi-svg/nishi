/** First-run flow mirrors iOS AuthEntryView (v1.3.2): three welcome pages then the login page.
 * step 0..2 = welcome page, step 3 = login page (welcome completed), step 4 = setup completed.
 * Older v1 records (step 0..4 five-step) remain readable: completed step 4 is the same record.
 */
export const INITIAL_SETUP_STEP: number = 0
export const LAST_SETUP_STEP: number = 4
export const WELCOME_PAGE_COUNT: number = 3
export const LOGIN_STEP: number = 3

export class WelcomePagerEffect {
  page: number
  action: string

  constructor(page: number, action: string = 'none') {
    this.page = page
    this.action = action
  }
}

export function clampWelcomePage(page: number): number {
  return Number.isInteger(page) && page >= 0 && page < WELCOME_PAGE_COUNT ? page : 0
}

/** Resolve horizontal swipe / dot navigation between welcome slides (0..2) against host step. */
export function resolveWelcomeSwipe(currentPage: number, targetPage: number, hostPage: number): WelcomePagerEffect {
  const current: number = clampWelcomePage(currentPage)
  const target: number = clampWelcomePage(targetPage)
  const host: number = clampWelcomePage(hostPage)
  if (target === current) return new WelcomePagerEffect(current, 'none')
  if (target > current && target === host + 1) return new WelcomePagerEffect(target, 'continue')
  if (target < current && target === host - 1) return new WelcomePagerEffect(target, 'previous')
  return new WelcomePagerEffect(target, 'none')
}

/** Resolve primary button ("继续" / "开始使用"): advances slide, or enters login step on last slide. */
export function resolveWelcomeContinue(currentPage: number, hostPage: number): WelcomePagerEffect {
  const current: number = clampWelcomePage(currentPage)
  const host: number = clampWelcomePage(hostPage)
  if (current < WELCOME_PAGE_COUNT - 1) {
    const next: number = current + 1
    return new WelcomePagerEffect(next, next === host + 1 ? 'continue' : 'none')
  }
  return new WelcomePagerEffect(current, host === WELCOME_PAGE_COUNT - 1 ? 'continue' : 'skip')
}

export class WelcomeState {
  version: number = 1
  step: number
  completed: boolean
  manualSchedule: boolean

  constructor(step: number = INITIAL_SETUP_STEP, completed: boolean = false, manualSchedule: boolean = false) {
    this.step = step
    this.completed = completed
    this.manualSchedule = manualSchedule
  }
}

export function setupNext(step: number): number {
  return isStep(step) ? Math.min(LAST_SETUP_STEP, step + 1) : INITIAL_SETUP_STEP
}

export function setupPrevious(step: number): number {
  return isStep(step) ? Math.max(INITIAL_SETUP_STEP, step - 1) : INITIAL_SETUP_STEP
}

/** Advance one iOS welcome page (0→1→2→3 login page). */
export function welcomeNext(state: WelcomeState): WelcomeState {
  if (state.completed || state.step < INITIAL_SETUP_STEP || state.step >= LOGIN_STEP) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(state.step + 1)
}

/** "跳过引导" lands on the login page (iOS welcomeCompleted = true). */
export function welcomeSkip(state: WelcomeState): WelcomeState {
  if (state.completed) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(LOGIN_STEP)
}

/** "再看一遍引导": back to welcome page 1 without any account state. */
export function welcomeRestart(): WelcomeState {
  return new WelcomeState()
}

export function isLoginStep(state: WelcomeState): boolean {
  return !state.completed && state.step === LOGIN_STEP
}

function isStep(value: number): boolean {
  return Number.isInteger(value) && value >= INITIAL_SETUP_STEP && value <= LAST_SETUP_STEP
}

export function readWelcomeState(raw: string): WelcomeState {
  if (raw.length === 0) return new WelcomeState()
  if (raw.length > 128) throw new Error('WELCOME_INVALID')
  const decoded: WelcomeState = JSON.parse(raw) as WelcomeState
  if (!decoded || decoded.version !== 1 || !isStep(decoded.step) || typeof decoded.completed !== 'boolean' ||
    (decoded.completed && decoded.step !== LAST_SETUP_STEP) ||
    (decoded.manualSchedule !== undefined && typeof decoded.manualSchedule !== 'boolean') ||
    (decoded.manualSchedule === true && !decoded.completed)) throw new Error('WELCOME_INVALID')
  return new WelcomeState(decoded.step, decoded.completed, decoded.manualSchedule === true)
}

export function changeSetupStep(state: WelcomeState, next: number): WelcomeState {
  if (!isStep(next)) throw new Error('WELCOME_INVALID')
  if (state.completed || Math.abs(state.step - next) > 1) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(next)
}

export function completeSetup(state: WelcomeState, manualSchedule: boolean = false): WelcomeState {
  // Accept both the iOS login step (3) and the historic completed marker (4).
  if (state.step < LOGIN_STEP || state.step > LAST_SETUP_STEP) throw new Error('WELCOME_SEQUENCE')
  return new WelcomeState(LAST_SETUP_STEP, true, manualSchedule || state.manualSchedule)
}

/** A valid local cache, verified account or explicit manual choice permits the real app.
 * No profile identity is fabricated, and only explicit preference changes can reset setup.
 */
export function resolveSetupEntry(state: WelcomeState, connected: boolean, courseCount: number): string {
  if (!state.completed) return 'welcome'
  return state.manualSchedule || connected || courseCount > 0 ? 'main' : 'login'
}

export function shouldRefreshSetupEntry(ready: boolean, completed: boolean, stage: string, connected: boolean): boolean {
  if (!ready || !completed) return false
  return stage === 'main' || (connected && (stage === 'login' || stage === 'checking'))
}
