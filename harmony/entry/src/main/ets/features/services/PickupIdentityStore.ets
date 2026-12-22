import { common } from '@kit.AbilityKit'
import { preferences } from '@kit.ArkData'
import { webview } from '@kit.ArkWeb'
import {
  IdentityChoice, decodeIdentityChoice, encodeIdentityChoice, hasAccountMarker, identitySessionOrigins, normalizeChoice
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

/** Never copy a web account into app preferences. The official page verifies the live session. */
export function pickupAccounts(): string[] {
  const signed: string[] = []
  for (const entry of ['sf', 'taobao', 'pdd']) {
    for (const url of identitySessionOrigins(entry)) {
      if (hasAccountMarker(entry, cookieNames(url))) {
        signed.push(entry)
        break
      }
    }
  }
  return signed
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

function cookieNames(url: string): string[] {
  let header: string = ''
  try {
    header = webview.WebCookieManager.fetchCookieSync(url)
  } catch {
    return []
  }
  const names: string[] = []
  for (const part of header.split(';')) {
    const split: number = part.indexOf('=')
    if (split > 0 && part.slice(split + 1).trim() !== '') names.push(part.slice(0, split).trim())
  }
  return names
}

function expireCookies(url: string): void {
  const labels: string[] = url.slice('https://'.length).split('.')
  const domains: string[] = ['']
  while (labels.length >= 2) {
    domains.push('; Domain=' + labels.join('.'))
    labels.shift()
  }
  for (const name of cookieNames(url)) {
    for (const domain of domains) {
      try {
        webview.WebCookieManager.configCookieSync(url, name + '=; Max-Age=0; Path=/; Secure; HttpOnly' + domain)
      } catch {
        try {
          webview.WebCookieManager.configCookieSync(url, name + '=; Max-Age=0; Path=/; Secure' + domain)
        } catch {
          // Some session markers can only be removed by signing out on the provider's site.
        }
      }
    }
  }
}
