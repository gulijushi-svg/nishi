import crypto from 'node:crypto'

const TTL_MS = 2 * 60 * 60 * 1000
const MAX_SESSIONS = 256
const COOKIE_NAME = 'nishi_sid'

const sessions = new Map()

function prune(now = Date.now()) {
  for (const [id, entry] of sessions.entries()) {
    if (now - entry.updatedAt > TTL_MS) sessions.delete(id)
  }
  while (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next().value
    if (oldest) sessions.delete(oldest)
    else break
  }
}

export function parseCookieHeader(header = '') {
  const out = {}
  for (const part of String(header).split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim()
  }
  return out
}

export function getOrCreateSession(req, res) {
  const now = Date.now()
  prune(now)
  const cookies = parseCookieHeader(req.headers.cookie)
  const existingId = cookies[COOKIE_NAME]
  if (existingId && /^[a-f0-9]{64}$/.test(existingId) && sessions.has(existingId)) {
    const entry = sessions.get(existingId)
    entry.updatedAt = now
    return entry
  }
  const id = crypto.randomBytes(32).toString('hex')
  const entry = {
    id,
    updatedAt: now,
    teaching: null,
    xuexitong: null,
    water: null,
    wash: null,
    pocket: null,
    pickup: null,
  }
  sessions.set(id, entry)
  if (res) {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=${id}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${Math.floor(TTL_MS / 1000)}`)
  }
  return entry
}

export function sessionSummary(entry) {
  return {
    teaching: entry.teaching ? {
      connected: true,
      account: entry.teaching.account,
      student: entry.teaching.student || null,
    } : { connected: false },
    xuexitong: entry.xuexitong ? {
      connected: true,
      account: entry.xuexitong.account,
    } : { connected: false },
    water: entry.water ? {
      connected: true,
      phone: entry.water.phone,
    } : { connected: false },
    wash: entry.wash ? {
      connected: true,
      phone: entry.wash.phone,
    } : { connected: false },
    pocket: entry.pocket?.session?.lutToken ? {
      connected: true,
      studentId: entry.pocket.studentId,
      realname: entry.pocket.session.realname || '',
      userName: entry.pocket.session.userName || '',
    } : { connected: false },
    pickup: {
      taobao: entry.pickup?.taobao?.cred?.cookieHeader ? {
        connected: true,
        mobile: entry.pickup.taobao.cred.mobile || '',
        nick: entry.pickup.taobao.cred.tracknick || '',
      } : { connected: false },
      sf: entry.pickup?.sf && (entry.pickup.sf.mimpCookieHeader || entry.pickup.sf.yjyToken) ? {
        connected: true,
        phone: entry.pickup.sf.phone || '',
        mobile: entry.pickup.sf.phone || '',
        hasYjy: Boolean(entry.pickup.sf.yjyToken),
        hasMimp: Boolean(entry.pickup.sf.mimpCookieHeader),
      } : { connected: false },
      pdd: entry.pickup?.pdd?.cred?.token ? {
        connected: true,
        userId: String(entry.pickup.pdd.cred.extra?.pdd_user_id || ''),
      } : { connected: false },
    },
  }
}

export class CookieJar {
  constructor() {
    this.cookies = []
  }

  absorb(setCookies, requestUrl, now = Date.now()) {
    const url = new URL(requestUrl)
    const host = url.hostname.toLowerCase()
    const isHttps = url.protocol === 'https:'
    const defaultPath = url.pathname.slice(0, url.pathname.lastIndexOf('/')) || '/'

    for (const raw of (setCookies || []).slice(0, 64)) {
      if (!raw || raw.length > 4096 || /[\r\n\0]/.test(raw)) continue
      const parts = raw.split(';')
      const first = parts.shift() || ''
      const eq = first.indexOf('=')
      if (eq <= 0) continue
      const name = first.slice(0, eq).trim()
      const value = first.slice(eq + 1).trim()
      if (!name) continue

      let domain = host
      let hostOnly = true
      let path = defaultPath
      let expires = 0
      let secure = false

      for (const attr of parts) {
        const idx = attr.indexOf('=')
        const k = (idx < 0 ? attr : attr.slice(0, idx)).trim().toLowerCase()
        const v = idx < 0 ? '' : attr.slice(idx + 1).trim()
        if (k === 'domain' && v) {
          domain = v.replace(/^\./, '').toLowerCase()
          hostOnly = false
        } else if (k === 'path' && v.startsWith('/')) {
          path = v
        } else if (k === 'max-age' && /^-?\d{1,10}$/.test(v)) {
          const secs = Number(v)
          expires = secs <= 0 ? now - 1 : now + secs * 1000
        } else if (k === 'expires') {
          const ts = Date.parse(v)
          if (Number.isFinite(ts)) expires = ts
        } else if (k === 'secure') {
          secure = true
        }
      }

      if (host !== domain && !host.endsWith('.' + domain)) continue
      if (secure && !isHttps) continue

      this.cookies = this.cookies.filter(c => !(c.name === name && c.domain === domain && c.path === path))
      if (!value || value.toLowerCase() === 'deleteme' || (expires !== 0 && expires <= now)) continue
      this.cookies.push({ name, value, domain, path, hostOnly, expires, secure })
      if (this.cookies.length > 200) this.cookies.shift()
    }
  }

  header(requestUrl, now = Date.now()) {
    const url = new URL(requestUrl)
    const host = url.hostname.toLowerCase()
    const path = url.pathname || '/'
    const isHttps = url.protocol === 'https:'

    const matched = this.cookies.filter(c => {
      if (c.expires !== 0 && c.expires <= now) return false
      if (c.secure && !isHttps) return false
      const hostOk = c.hostOnly ? host === c.domain : (host === c.domain || host.endsWith('.' + c.domain))
      const pathOk = path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : c.path + '/')
      return hostOk && pathOk
    }).sort((a, b) => b.path.length - a.path.length)

    const seen = new Set()
    const out = []
    for (const c of matched) {
      if (seen.has(c.name)) continue
      seen.add(c.name)
      out.push(`${c.name}=${c.value}`)
    }
    return out.join('; ')
  }
}

export function extractSetCookies(headers) {
  if (!headers) return []
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie()
  const single = headers.get?.('set-cookie')
  return single ? [single] : []
}
