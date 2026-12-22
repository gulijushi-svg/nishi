import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { WelcomeState, readWelcomeState } from './WelcomeState'

const PREF: string = 'nishi_welcome'
const KEY: string = 'progress'

async function storage(context: common.Context): Promise<preferences.Preferences> {
  return preferences.getPreferences(context, { name: PREF })
}

export async function readSetup(context: common.Context): Promise<WelcomeState> {
  const p: preferences.Preferences = await storage(context)
  const raw: preferences.ValueType = await p.get(KEY, '')
  if (typeof raw !== 'string') throw new Error('WELCOME_INVALID')
  return readWelcomeState(raw)
}

export async function saveSetup(context: common.Context, state: WelcomeState): Promise<void> {
  const encoded: string = JSON.stringify(state)
  readWelcomeState(encoded)
  const p: preferences.Preferences = await storage(context)
  const oldValue: preferences.ValueType = await p.get(KEY, '')
  try {
    await p.put(KEY, encoded)
    await p.flush()
  } catch {
    try {
      await p.put(KEY, oldValue)
      await p.flush()
    } catch {
      try {
        await preferences.removePreferencesFromCache(context, PREF)
      } catch {
        // Report the save failure; never claim setup has completed.
      }
    }
    throw new Error('WELCOME_SAVE_FAILED')
  }
}
