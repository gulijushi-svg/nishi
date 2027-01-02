// One parser for the app, the scanner and the installed PWA's offline share target.
// Only an activity number crosses this boundary. Never navigate to a pasted URL.
export const MAX_SHARE_LENGTH = 16_384
export const POCKET_PASTE = '#pocket/paste'

export function activityId(raw: unknown): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null
  const text = String(raw).trim()
  const id = Number(text)
  return /^\d+$/.test(text) && Number.isSafeInteger(id) && id > 0 ? id : null
}

export function pocketHash(id: number) {
  return `#pocket/activity/${id}`
}

function field(params: URLSearchParams, name: string) {
  for (const [key, value] of params) {
    if (key.toLowerCase() === name.toLowerCase()) return value.trim()
  }
  return ''
}

export function pocketRouteId(hash: string) {
  const [path, query] = hash.split('?', 2)
  const segment = /^#pocket\/(?:activity|event)\/(\d+)\/?$/i.exec(path)
  if (segment) return activityId(segment[1])
  return path === '#pocket' ? activityId(field(new URLSearchParams(query), 'activityId')) : null
}

export function pocketRoute(hash: string) {
  return /^#pocket(?:[/?]|$)/.test(hash)
}

export function pocketLink(id: number) {
  const base = /^https?:$/.test(location.protocol) ? new URL('./', location.href) : new URL('https://app.nishiapp.app/')
  return base.href + pocketHash(id)
}

function nestedLink(text: string, depth: number, origin?: string): number | null {
  if (typeof text !== 'string' || !text || depth > 3 || /[\\\s]/.test(text)) return null
  const authority = /^[a-z]+:\/\/([^/?#]+)/i.exec(text)?.[1]
  // URL normalises backslashes, encoded hosts, whitespace and userinfo. Reject before parsing.
  if (!authority || !/^[a-z0-9.-]+(?::\d+)?$/i.test(authority)) return null
  let url: URL
  try { url = new URL(text) } catch { return null }
  const host = url.hostname.toLowerCase()
  const path = url.pathname.replace(/\/+$/, '')
  const param = (name: string) => field(url.searchParams, name)
  if (/^https?:$/.test(url.protocol)) {
    if (url.origin === 'https://app.nishiapp.app' || url.origin === origin) {
      return pocketRouteId(url.hash) ?? activityId(param('puActivityId'))
    }
    if (host !== 'h5.pocketuni.net' || url.port) return null
    if (path === '/share/activityDetail') return activityId(param('activityId'))
    const [route, query] = url.hash.slice(1).split('?', 2)
    return /^\/?share\/activityDetail\/?$/.test(route)
      ? activityId(field(new URLSearchParams(query), 'activityId')) : null
  }
  if (url.port) return null
  if (url.protocol === 'xyhui:' && (host === 'activity' || host === 'event')) {
    return activityId(path.split('/')[1])
  }
  if (url.protocol === 'nishi:' && host === 'pocket') {
    return activityId(param('activityId')) ?? activityId(/^\/(?:activity|event)\/(\d+)(?:\/|$)/.exec(path)?.[1])
  }
  if (url.protocol !== 'puapp:' || host !== 'pocketuni.net' || (path && path !== '/share')) return null
  const ext = param('ExtPar')
  if (ext) {
    try {
      const json = JSON.parse(ext)
      if (json?.redirect_type && json.redirect_type !== 'event') return null
      const id = activityId(json?.relation_id) ?? nestedLink(json?.redirect_url, depth + 1, origin)
      if (id) return id
    } catch { /* Some shares use only the encoded param. */ }
  }
  const payload = param('param')
  if (payload) {
    try {
      const binary = atob(payload.replace(/[- ]/g, '+').replace(/_/g, '/'))
      const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, ch => ch.charCodeAt(0))))
      const id = nestedLink(json?.url, depth + 1, origin)
      if (id) return id
    } catch { /* Ignore malformed base64/JSON and try the explicit id. */ }
  }
  return activityId(param('activityId'))
}

export function extractPocketActivityId(raw: unknown, origin?: string): number | null {
  if (typeof raw !== 'string' || raw.length > MAX_SHARE_LENGTH) return null
  // Match complete URL tokens, including unrelated hosts. Never pick a target out of
  // a lookalike site's URL, userinfo, tracking parameter or student identity code.
  const text = raw.replace(/&amp;/gi, '&')
  for (const match of text.matchAll(/[a-z][a-z0-9+.-]{0,31}:\/\/[^\s"'<>）)】》。，；！？、\u200b]+/gi)) {
    const candidate = match[0].replace(/[.,;!?]+$/, '')
    const id = nestedLink(candidate, 0, origin)
    if (id) return id
  }
  return null
}
