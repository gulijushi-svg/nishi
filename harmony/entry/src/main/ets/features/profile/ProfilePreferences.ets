import { ConfigurationConstant, common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'

const PREFS: string = 'nishi_app_appearance'
const KEY: string = 'appearance'
const ACTIVE: string = 'nishiAppAppearance'
let writingAppearance: boolean = false
let appearanceObserver: ((mode: string) => void) | undefined = undefined

/** EntryAbility subscribes so the window status/navigation bars follow in-app theme switches. */
export function watchAppearance(listener: ((mode: string) => void) | undefined): void {
  appearanceObserver = listener
}

function normalizeAppearance(value: preferences.ValueType): string {
  return value === 'light' || value === 'dark' ? value : 'system'
}

function setNativeAppearance(ctx: common.Context, mode: string): boolean {
  const setting: ConfigurationConstant.ColorMode = mode === 'dark' ? ConfigurationConstant.ColorMode.COLOR_MODE_DARK :
    mode === 'light' ? ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT : ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET
  try {
    ctx.getApplicationContext().setColorMode(setting)
    return true
  } catch {
    return false
  }
}

// Kept as a compatibility adapter until Profile uses the applied-mode state.
export function applyAppearance(ctx: common.Context, mode: string): void {
  if (!setNativeAppearance(ctx, mode)) throw new Error('THEME_APPLY_FAILED')
}

function publishAppearance(mode: string): void {
  AppStorage.setOrCreate<string>(ACTIVE, mode)
  if (appearanceObserver !== undefined) {
    try {
      appearanceObserver(mode)
    } catch {
      // A window-bar repaint failure must not turn a successful appearance save into an error.
    }
  }
}

function tryApplyAppearance(ctx: common.Context, mode: string): boolean {
  if (!setNativeAppearance(ctx, mode)) return false
  publishAppearance(mode)
  return true
}

/** Restore one local key before ArkUI loads. Never discard a saved choice on error. */
export function restoreAppearance(ctx: common.Context): boolean {
  if (writingAppearance) return true
  let mode: string = 'system'
  try {
    const file: preferences.Preferences = preferences.getPreferencesSync(ctx, { name: PREFS })
    mode = normalizeAppearance(file.getSync(KEY, 'system'))
  } catch {
    // Read failures and unknown values must not prevent the first page from loading.
  }
  if (tryApplyAppearance(ctx, mode)) return true

  // Some environments only accept color changes after loadContent. Keep startup
  // usable in system mode, and let EntryAbility retry once when the page is ready.
  if (mode === 'system' || !tryApplyAppearance(ctx, 'system')) publishAppearance('system')
  return false
}

async function openAppearance(ctx: common.Context): Promise<preferences.Preferences> {
  try {
    return await preferences.getPreferences(ctx, { name: PREFS })
  } catch {
    throw new Error('THEME_READ_FAILED')
  }
}

async function readStoredAppearance(file: preferences.Preferences): Promise<preferences.ValueType> {
  try {
    return await file.get(KEY, 'system')
  } catch {
    throw new Error('THEME_READ_FAILED')
  }
}

export async function readAppearance(ctx: common.Context): Promise<string> {
  return normalizeAppearance(await readStoredAppearance(await openAppearance(ctx)))
}

export async function saveAppearance(ctx: common.Context, mode: string): Promise<void> {
  if (mode !== 'system' && mode !== 'light' && mode !== 'dark') throw new Error('INVALID_THEME')
  if (writingAppearance) throw new Error('THEME_BUSY')
  writingAppearance = true
  try {
    await commitAppearance(ctx, mode)
  } finally {
    writingAppearance = false
  }
}

async function commitAppearance(ctx: common.Context, mode: string): Promise<void> {
  const file: preferences.Preferences = await openAppearance(ctx)
  const previous: preferences.ValueType = await readStoredAppearance(file)
  const previousActive: string = AppStorage.get<string>(ACTIVE) ?? normalizeAppearance(previous)

  // A rejected native mode must never become the choice restored on the next launch.
  applyAppearance(ctx, mode)
  try {
    await file.put(KEY, mode)
    await file.flush()
    publishAppearance(mode)
  } catch {
    if (!tryApplyAppearance(ctx, previousActive) && !tryApplyAppearance(ctx, 'system')) {
      publishAppearance('system')
    }
    try {
      await file.put(KEY, previous)
      await file.flush()
    } catch {
      try {
        await preferences.removePreferencesFromCache(ctx, PREFS)
      } catch {
        // Preserve the original failure even if the cache cannot be cleared.
      }
    }
    throw new Error('THEME_FAILED')
  }
}
