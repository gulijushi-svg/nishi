import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { webview } from '@kit.ArkWeb'
import {
  IdentityChoice, decodeIdentityChoice, encodeIdentityChoice, identitySessionOrigins, normalizeChoice
} from './PickupIdentity'

const STORE: string = 'nishi_identity_choice'
const KEY: string = 'choice'

export async function loadIdentityChoice(context: common.Context): Promise<IdentityChoice> {
  const file: preferences.Preferences = await preferences.getPreferences(context, { name: STORE })
  const raw: preferences.ValueType = await file.get(KEY, '')
  if (typeof raw !== 'string') return normalizeChoice([], '')
  return decodeIdentityChoice(raw)
}

export async function saveIdentityChoice(context: common.Context, choice: IdentityChoice): Promise<void> {
  const file: preferences.Preferences = await preferences.getPreferences(context, { name: STORE })
  await file.put(KEY, encodeIdentityChoice(choice))
  await file.flush()
}

/** Expire cookies that this platform's pages would send. Other platforms stay signed in. */
export function clearIdentitySession(entry: string): void {
  const origins: string[] = identitySessionOrigins(entry)
  for (let index: number = 0; index < origins.length; index++) {
    expireCookies(origins[index])
    try {
      webview.WebStorage.deleteOrigin(origins[index])
    } catch {
      // Storage for an origin that was never opened is already empty.
    }
  }
  try {
    webview.WebCookieManager.saveCookieSync()
  } catch {
    // The expired values are still applied in memory for the next page load.
  }
}

function expireCookies(url: string): void {
  let header: string = ''
  try {
    header = webview.WebCookieManager.fetchCookieSync(url)
  } catch {
    return
  }
  if (header === '') return
  const parts: string[] = header.split(';')
  for (let index: number = 0; index < parts.length; index++) {
    const name: string = parts[index].split('=')[0].trim()
    if (name === '') continue
    try {
      webview.WebCookieManager.configCookieSync(url, name + '=; Max-Age=0; Path=/')
    } catch {
      // A cookie the store will not overwrite stays until that site signs out.
    }
  }
}
