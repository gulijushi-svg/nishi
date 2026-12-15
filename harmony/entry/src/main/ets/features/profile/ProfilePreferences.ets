import { ConfigurationConstant, common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'

const PREFS: string = 'nishi_app_appearance'
const KEY: string = 'appearance'

export function applyAppearance(ctx: common.Context, mode: string): void {
  const setting: ConfigurationConstant.ColorMode = mode === 'dark' ? ConfigurationConstant.ColorMode.COLOR_MODE_DARK :
    mode === 'light' ? ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT : ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET
  ctx.getApplicationContext().setColorMode(setting)
}

export async function readAppearance(ctx: common.Context): Promise<string> {
  const file: preferences.Preferences = await preferences.getPreferences(ctx, { name: PREFS })
  const value: preferences.ValueType = await file.get(KEY, 'system')
  return value === 'light' || value === 'dark' ? value : 'system'
}

export async function saveAppearance(ctx: common.Context, mode: string): Promise<void> {
  if (mode !== 'system' && mode !== 'light' && mode !== 'dark') throw new Error('INVALID_THEME')
  const file: preferences.Preferences = await preferences.getPreferences(ctx, { name: PREFS })
  const previous: string = await readAppearance(ctx)
  try {
    applyAppearance(ctx, mode)
    await file.put(KEY, mode)
    await file.flush()
  } catch {
    applyAppearance(ctx, previous)
    try {
      await file.put(KEY, previous)
      await file.flush()
    } catch {
      await preferences.removePreferencesFromCache(ctx, PREFS)
    }
    throw new Error('THEME_FAILED')
  }
}
