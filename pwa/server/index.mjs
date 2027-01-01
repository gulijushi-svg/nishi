import crypto from 'node:crypto'
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fsSync from 'node:fs'
import { CookieJar, parseCookieHeader, sessionSummary } from './sessions.mjs'
import { PersistentStore, probeUpstreams } from './store.mjs'
import { TeachingClient } from './teaching.mjs'
import { XuexitongClient } from './xuexitong.mjs'
import { ElectricityClient, WaterClient, WashClient, PocketClient, createServiceFetch } from './services.mjs'
import { TaobaoPickupClient } from './pickup.mjs'
import { SfServerClient } from './sf.mjs'
import { PddServerClient } from './pdd.mjs'
import {
  accountRevision,
  accountChanged,
  assertBoundAccountCurrent,
  assertPickupCurrent,
  assertPocketCurrent,
  assertServiceSessionCurrent,
  assertSfCurrent,
  bumpAccountRevision,
  clonePddState,
  cloneSfState,
  isAccountChangedError,
  isBoundAccountCurrent,
  isPddCurrent,
  isPocketCurrent,
  isPickupCurrent,
  isServiceSessionCurrent,
  isSfCurrent,
  mergeSfState,
  snapshotPocket,
  snapshotPdd,
  snapshotPickup,
  snapshotServiceSession,
  snapshotSf,
  snapshotTeaching,
  snapshotXuexitong,
} from './accountGuards.mjs'
import {
  TODAY_UPSTREAM_TIMEOUT_MS,
  buildTodayView,
  cloneCookieJar,
  createAbortableFetch,
  normalizePickupIdentity,
  parseIdentityProvider,
  withTimeout,
} from './campus.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PWA_ROOT = path.resolve(__dirname, '..')
const DEFAULT_STATIC_DIR = fsSync.existsSync(path.join(PWA_ROOT, 'dist', 'index.html'))
  ? path.join(PWA_ROOT, 'dist') : PWA_ROOT
const MAX_BODY_BYTES = 256 * 1024
const COOKIE_NAME = 'nishi_sid'
const APP_VERSION = 'v2.0.0'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
}

// A request can outlive a login change while reading its body or waiting for an upstream.
const stillCurrent = Symbol('stillCurrent')
async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw new Error('请求体过大')
    chunks.push(chunk)
  }
  if (req[stillCurrent] && !req[stillCurrent]()) throw accountChanged()
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  try { return JSON.parse(text) } catch { throw new Error('请求 JSON 格式错误') }
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

function hydrateJar(rawCookies) {
  const jar = new CookieJar()
  if (Array.isArray(rawCookies)) jar.cookies = rawCookies
  return jar
}

function resolveSession(store, req, res) {
  const now = Date.now()
  store.pruneSessions(now)
  const cookies = parseCookieHeader(req.headers.cookie)
  const existingId = cookies[COOKIE_NAME]
  if (existingId && /^[a-f0-9]{64}$/.test(existingId) && store.sessions.has(existingId)) {
    const entry = store.sessions.get(existingId)
    entry.updatedAt = now
    if (entry.teaching && !entry.teaching.jar) entry.teaching.jar = hydrateJar(entry.teaching.cookies)
    if (entry.xuexitong && !entry.xuexitong.jar) entry.xuexitong.jar = hydrateJar(entry.xuexitong.cookies)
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
  store.sessions.set(id, entry)
  const isHttps = req.socket?.encrypted
    || String(req.headers['x-forwarded-proto'] || '').toLowerCase().includes('https')
    || process.env.NISHI_SECURE_COOKIE === '1'
  const secureFlag = isHttps ? '; Secure' : ''
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${id}; HttpOnly; SameSite=Lax; Path=/api; Max-Age=${30 * 24 * 3600}${secureFlag}`,
  )
  store.scheduleSave()
  return entry
}

async function serveStatic(res, staticDir, pathname) {
  let rel = pathname === '/' ? 'index.html'
    : (pathname === '/admin' || pathname === '/admin/') ? 'admin.html'
      : pathname.replace(/^\/+/, '')
  if (rel.startsWith('server/') || rel === 'server' || rel.startsWith('deploy/') || rel === 'deploy' || rel.startsWith('.data') || /(^|\/)\./.test(rel) || rel.includes('..') || rel.includes('\0')) {
    res.writeHead(404)
    return res.end('Not found')
  }
  const full = path.resolve(staticDir, rel)
  if (!full.startsWith(staticDir)) {
    res.writeHead(403)
    return res.end('Forbidden')
  }
  try {
    const stat = await fs.stat(full)
    if (!stat.isFile()) {
      res.writeHead(404)
      return res.end('Not found')
    }
    const data = await fs.readFile(full)
    const ext = path.extname(full).toLowerCase()
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' }
    if (rel === 'sw.js' || rel === 'index.html' || rel === 'admin.html') headers['Cache-Control'] = 'no-cache'
    res.writeHead(200, headers)
    res.end(data)
  } catch {
    // SPA fallback for extensionless non-asset routes (e.g. /home, /app, /pwa)
    const base = path.posix.basename(rel)
    if (!rel.startsWith('assets/') && !rel.startsWith('icons/') && !base.includes('.')) {
      try {
        const html = await fs.readFile(path.join(staticDir, 'index.html'))
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
        return res.end(html)
      } catch { /* fall through to 404 */ }
    }
    res.writeHead(404)
    res.end('Not found')
  }
}

// Login normally mints an additional identity. The PWA uses SF only for parcels.
// Keep a separate client so a legacy login in flight retains its original behavior.
class ParcelOnlySfClient extends SfServerClient {
  async refreshIdentity(state) {
    delete state.staticSeg
    return { staticSeg: null }
  }
}

export function createAppServer({
  fetchImpl = fetch,
  staticDir = DEFAULT_STATIC_DIR,
  dataDir = null,
  sessionSecret = process.env.NISHI_SESSION_SECRET,
  adminToken = process.env.NISHI_ADMIN_TOKEN,
  relayUrl = process.env.NISHI_RELAY_URL || '',
  relaySecret = process.env.NISHI_RELAY_SECRET || '',
  electricityOptions,
  sfClient,
  pddClient,
  todayTimeoutMs = TODAY_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const store = new PersistentStore({ dataDir, sessionSecret, adminToken })
  const serviceFetch = createServiceFetch(fetchImpl, { relayUrl, relaySecret })
  const electricity = new ElectricityClient(serviceFetch, electricityOptions)
  const water = new WaterClient(fetchImpl)
  const wash = new WashClient(serviceFetch)
  const pocket = new PocketClient(serviceFetch)
  const taobaoPickup = new TaobaoPickupClient(fetchImpl)
  const sfPickup = sfClient || new SfServerClient(fetchImpl)
  const sfParcels = sfClient || new ParcelOnlySfClient(fetchImpl)
  const pddPickup = pddClient || new PddServerClient(fetchImpl)
  const todayTimeout = Number.isFinite(Number(todayTimeoutMs)) && Number(todayTimeoutMs) > 0
    ? Number(todayTimeoutMs)
    : TODAY_UPSTREAM_TIMEOUT_MS

  // Run a read against a captured account/credential snapshot and re-check the
  // reference on both success and failure. A stale result must never be returned
  // or allowed to mutate the account that replaced it.
  async function guardedRead(session, snapshot, isCurrent, run) {
    let value
    try {
      value = await run()
    } catch (err) {
      if (!isCurrent(session, snapshot)) throw accountChanged()
      throw err
    }
    if (!isCurrent(session, snapshot)) throw accountChanged()
    return value
  }

  // SF reads execute on a shallow copy of the SF state. On a current-account
  // failure, merge the copy back as well so cookie refreshes and failed-channel
  // cleanup keep the same semantics as the original in-place client calls.
  async function guardedSfRead(session, snapshot, working, run) {
    let value
    try {
      value = await run()
    } catch (err) {
      if (!isSfCurrent(session, snapshot)) throw accountChanged()
      mergeSfState(session, snapshot, working)
      throw err
    }
    if (!isSfCurrent(session, snapshot)) throw accountChanged()
    mergeSfState(session, snapshot, working)
    return value
  }

  const sfHolderOf = session => session?.pickup?.sf || null

  // SF operations share one holder object, so serialize same-session reads:
  // one read's legitimate cookie/static-segment refresh must not make a queued
  // same-account read look like an account switch. Login/YJY/SMS replace the
  // holder; the pre-lock reference check still turns those into 409 for reads
  // that were already pending.
  const sfReadQueues = new WeakMap()
  async function runSfReadLocked(session, run) {
    const beforeHolder = sfHolderOf(session)
    const previous = sfReadQueues.get(session) || Promise.resolve()
    let release
    const gate = new Promise(resolve => { release = resolve })
    const tail = previous.catch(() => {}).then(() => gate)
    sfReadQueues.set(session, tail)
    await previous.catch(() => {})
    try {
      if (sfHolderOf(session) !== beforeHolder) throw accountChanged()
      return await run()
    } finally {
      release()
      if (sfReadQueues.get(session) === tail) sfReadQueues.delete(session)
    }
  }

  async function withSfHolderUnchanged(session, baselineHolder, baselineRevision, run) {
    const isCurrent = () => (
      sfHolderOf(session) === baselineHolder
      && accountRevision(session, 'sf') === baselineRevision
    )
    let value
    try {
      value = await run()
    } catch (err) {
      if (!isCurrent()) throw accountChanged()
      throw err
    }
    if (!isCurrent()) throw accountChanged()
    return value
  }

  async function guardedPddMutation(session, snapshot, baselineRevision, working, run, { commitOnError = false } = {}) {
    const isCurrent = () => (
      isPddCurrent(session, snapshot)
      && accountRevision(session, 'pdd') === baselineRevision
    )
    let value
    try {
      value = await run()
    } catch (err) {
      if (!isCurrent()) throw accountChanged()
      if (commitOnError && working) {
        if (!session.pickup) session.pickup = {}
        session.pickup.pdd = working
        bumpAccountRevision(session, 'pdd')
      }
      throw err
    }
    if (!isCurrent()) throw accountChanged()
    if (working) {
      if (!session.pickup) session.pickup = {}
      session.pickup.pdd = working
      bumpAccountRevision(session, 'pdd')
    }
    return value
  }

  async function fetchWaterDevicesAfterAuth(token) {
    try {
      return { devices: await water.fetchDevices(token) }
    } catch (err) {
      if (err?.sessionExpired || err?.httpStatus === 401 || err?.name === 'WaterSessionExpired') throw err
      return { devices: null, refreshFailed: true }
    }
  }

  const checkAdmin = req => {
    const auth = String(req.headers.authorization || '')
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.headers['x-admin-token'] || '').trim()
    return token && token.length === store.adminToken.length
      && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(store.adminToken))
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
    const pathname = url.pathname

    if (!pathname.startsWith('/api/')) {
      return serveStatic(res, staticDir, pathname)
    }

    const clientIp = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim()
    if (!pathname.startsWith('/api/admin/') && !store.checkRateLimit(clientIp)) {
      return sendJson(res, 429, { ok: false, error: '请求过于频繁，请稍后再试' })
    }

    // ---- 管理后台接口 (/api/admin/*) ----
    if (pathname.startsWith('/api/admin/')) {
      if (!checkAdmin(req)) return sendJson(res, 401, { ok: false, error: '管理员令牌无效' })
      try {
        if (req.method === 'GET' && pathname === '/api/admin/overview') {
          return sendJson(res, 200, { ok: true, version: APP_VERSION, ...store.adminOverview() })
        }
        if (req.method === 'POST' && pathname === '/api/admin/probe') {
          store.lastProbe = await probeUpstreams(fetchImpl, electricity)
          return sendJson(res, 200, { ok: true, probe: store.lastProbe })
        }
        if (req.method === 'POST' && pathname === '/api/admin/announcements') {
          const item = store.upsertAnnouncement(await readJsonBody(req))
          return sendJson(res, 200, { ok: true, item, announcements: store.announcements })
        }
        if (req.method === 'DELETE' && pathname === '/api/admin/announcements') {
          const id = url.searchParams.get('id') || (await readJsonBody(req)).id
          store.deleteAnnouncement(id)
          return sendJson(res, 200, { ok: true, announcements: store.announcements })
        }
        if (req.method === 'POST' && pathname === '/api/admin/feedback/reply') {
          const { id, text, close } = await readJsonBody(req)
          const ticket = store.replyFeedback(id, { role: 'admin', text, close })
          return sendJson(res, 200, { ok: true, ticket })
        }
        return sendJson(res, 404, { ok: false, error: '未找到管理接口' })
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : '操作失败' })
      }
    }

    const session = resolveSession(store, req, res)
    const ua = req.headers['user-agent'] || ''
    const done = (status, payload) => {
      if (req[stillCurrent] && !req[stillCurrent]()) {
        const err = accountChanged()
        status = err.httpStatus
        payload = { ok: false, code: err.code, error: err.message }
      }
      store.recordActivity(session.id, ua, pathname, status >= 200 && status < 400)
      return sendJson(res, status, payload)
    }

    try {
      // ---- 状态与启动引导 ----
      if (req.method === 'GET' && (pathname === '/api/status' || pathname === '/api/bootstrap')) {
        const myTickets = store.listFeedbackForClient(session.id)
        const repliedCount = myTickets.filter(t => t.status === 'replied').length
        return done(200, {
          ok: true,
          version: APP_VERSION,
          accounts: sessionSummary(session),
          announcements: store.activeAnnouncements(),
          repliedCount,
        })
      }

      // ---- 反馈工单（用户多轮对话） ----
      if (req.method === 'GET' && pathname === '/api/feedback') {
        return done(200, { ok: true, items: store.listFeedbackForClient(session.id) })
      }
      if (req.method === 'POST' && pathname === '/api/feedback') {
        const body = await readJsonBody(req)
        const ticket = store.createFeedback(session.id, { ...body, platform: ua.slice(0, 60) })
        return done(200, { ok: true, ticket, items: store.listFeedbackForClient(session.id) })
      }
      if (req.method === 'POST' && pathname === '/api/feedback/reply') {
        const { id, text } = await readJsonBody(req)
        const ticket = store.replyFeedback(id, { role: 'user', text, sid: session.id })
        return done(200, { ok: true, ticket, items: store.listFeedbackForClient(session.id) })
      }

      // ---- 校园首页聚合（只读；不触发支付、设备、短信或驿站出码） ----
      if (req.method === 'GET' && pathname === '/api/campus/today') {
        const nowMs = Date.now()
        const teachingSnap = snapshotTeaching(session)
        const xuexitongSnap = snapshotXuexitong(session)

        const runSource = async (snap, load) => {
          if (!snap.present) return { source: 'disconnected', value: null }
          const controller = new AbortController()
          let pending
          try {
            pending = load(controller.signal)
          } catch {
            return { source: 'error', value: null }
          }
          try {
            const value = await withTimeout(
              pending,
              todayTimeout,
              snap.key,
              () => controller.abort(),
            )
            return { source: 'ok', value }
          } catch {
            return { source: 'error', value: null }
          }
        }

        // Both reads start synchronously and each has its own finite deadline.
        const [teachingResult, xuexitongResult] = await Promise.all([
          runSource(teachingSnap, signal => new TeachingClient(
            createAbortableFetch(fetchImpl, signal),
            cloneCookieJar(teachingSnap.jar),
          ).fetchSchedule()),
          runSource(xuexitongSnap, signal => new XuexitongClient(
            createAbortableFetch(fetchImpl, signal),
            cloneCookieJar(xuexitongSnap.jar),
          ).fetchNotices(2)),
        ])

        // Any account change involving either source discards the whole result,
        // including the other source's otherwise usable data.
        if (!isBoundAccountCurrent(session, teachingSnap) || !isBoundAccountCurrent(session, xuexitongSnap)) {
          throw accountChanged()
        }

        return done(200, buildTodayView({
          nowMs,
          schedule: teachingResult.source === 'ok' ? teachingResult.value : null,
          notices: xuexitongResult.source === 'ok' ? xuexitongResult.value : null,
          sources: { teaching: teachingResult.source, xuexitong: xuexitongResult.source },
        }))
      }

      // ---- 校园快递身份码（菜鸟/多多；按需新鲜获取，不缓存、不落盘） ----
      if (req.method === 'GET' && pathname === '/api/campus/pickup/identity') {
        const provider = parseIdentityProvider(url.searchParams)
        if (!provider) {
          return done(400, { ok: false, error: '仅支持 provider=cainiao 或 provider=pdd', code: 'INVALID_PROVIDER' })
        }

        const platform = provider === 'cainiao' ? 'taobao' : 'pdd'
        const snapshot = snapshotPickup(session, platform)
        const cred = snapshot.cred
        if (provider === 'cainiao' && !cred?.cookieHeader) {
          return done(401, { ok: false, error: '请先登录淘宝账号', code: 'NOT_CONNECTED' })
        }
        if (provider === 'pdd' && !cred?.token) {
          return done(401, { ok: false, error: '请先扫码登录拼多多', code: 'NOT_CONNECTED' })
        }

        let raw
        try {
          raw = provider === 'cainiao'
            ? await taobaoPickup.fetchCainiaoOutbound(cred)
            : await pddPickup.fetchIdentity(snapshot.holder)
        } catch (err) {
          if (isAccountChangedError(err)) throw err
          // A stale failure (including a late 401) must become 409 and must not
          // clear the replacement credential or leak upstream text.
          assertPickupCurrent(session, snapshot)
          const providerMessage = err instanceof Error ? err.message : ''
          const authExpired = Boolean(
            err?.sessionExpired
            || Number(err?.httpStatus) === 401
            || err?.code === 'NEED_LOGIN'
            || /登录[^，。；\n]{0,8}(?:过期|失效)|请先登录|未登录/.test(providerMessage),
          )
          if (authExpired) {
            // Match legacy session-expiry semantics for the current account:
            // clear only the expired provider credential so the user can log in
            // again instead of being stuck on repeated 502 responses.
            if (snapshot.holder && snapshot.holder.cred === snapshot.cred) snapshot.holder.cred = null
            bumpAccountRevision(session, platform)
            store.scheduleSave()
            return done(401, {
              ok: false,
              error: provider === 'cainiao' ? '淘宝登录态已过期，请重新登录' : '拼多多登录已过期，请重新扫码登录',
              code: 'SESSION_EXPIRED',
            })
          }
          return done(502, {
            ok: false,
            error: provider === 'cainiao'
              ? '菜鸟出库码暂时不可用，请稍后重试'
              : '多多驿站身份码暂时不可用，请稍后重试',
            code: 'IDENTITY_UNAVAILABLE',
          })
        }

        assertPickupCurrent(session, snapshot)
        const identity = normalizePickupIdentity(raw, provider)
        if (!identity) {
          return done(502, {
            ok: false,
            error: provider === 'cainiao'
              ? '菜鸟出库码暂时不可用，请稍后重试'
              : '多多驿站身份码暂时不可用，请稍后重试',
            code: 'IDENTITY_UNAVAILABLE',
          })
        }
        return done(200, { ok: true, identity })
      }

      // ---- 1. 正方教务直连 ----
      if (req.method === 'POST' && pathname === '/api/teaching/login') {
        const baseline = snapshotTeaching(session)
        const baselineRevision = accountRevision(session, 'teaching')
        const { account, password } = await readJsonBody(req)
        if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'teaching') !== baselineRevision) {
          throw accountChanged()
        }
        const jar = new CookieJar()
        const client = new TeachingClient(fetchImpl, jar)
        try {
          await client.login(account, password)
        } catch (err) {
          if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'teaching') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'teaching') !== baselineRevision) {
          throw accountChanged()
        }
        const nextTeaching = { account: String(account).trim(), jar, student: null }
        session.teaching = nextTeaching
        bumpAccountRevision(session, 'teaching')
        const ownSnapshot = snapshotTeaching(session)
        const ownRevision = accountRevision(session, 'teaching')
        let schedule = null
        let scheduleError = ''
        try {
          schedule = await client.fetchSchedule()
        } catch (err) {
          if (!isBoundAccountCurrent(session, ownSnapshot) || accountRevision(session, 'teaching') !== ownRevision) {
            throw accountChanged()
          }
          scheduleError = err instanceof Error ? err.message : '课表同步失败，可在日程页重试同步'
        }
        if (!isBoundAccountCurrent(session, ownSnapshot) || accountRevision(session, 'teaching') !== ownRevision) {
          throw accountChanged()
        }
        if (schedule?.student) nextTeaching.student = schedule.student
        if (schedule && !schedule.courses?.length) {
          scheduleError = '教务登录成功，但本学期暂未读取到课程，可在日程页重试同步'
        }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session), schedule, scheduleError })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/logout') {
        session.teaching = null
        bumpAccountRevision(session, 'teaching')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/keepalive') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(200, { ok: true, alive: false })
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        let alive = false
        try {
          alive = await client.keepAlive()
        } catch {
          if (!isBoundAccountCurrent(session, snapshot)) throw accountChanged()
          alive = false
        }
        if (!isBoundAccountCurrent(session, snapshot)) throw accountChanged()
        if (!alive) {
          session.teaching = null
          bumpAccountRevision(session, 'teaching')
        }
        store.scheduleSave()
        return done(200, { ok: true, alive, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/schedule') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        const result = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchSchedule(body))
        if (result.student) snapshot.ref.student = result.student
        store.scheduleSave()
        const scheduleError = result.courses?.length ? '' : '该学期暂未读取到课程，请确认所选学期是否已排课'
        return done(200, { ok: true, ...result, scheduleError, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/grades') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        const result = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchGrades(body))
        store.scheduleSave()
        return done(200, { ok: true, ...result })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/exams') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        // A stale tab must never save a new session's exams under the old owner.
        if (body.expectedAccount !== undefined && body.expectedAccount !== snapshot.account) {
          return done(409, { ok: false, error: '教务账号已变更，请刷新后重试' })
        }
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        const result = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchExams(body))
        store.scheduleSave()
        return done(200, { ok: true, ...result })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/classroom/meta') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        const result = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchClassroomMeta(body))
        return done(200, { ok: true, ...result })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/classroom/query') {
        const snapshot = snapshotTeaching(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        const client = new TeachingClient(fetchImpl, snapshot.ref.jar)
        const result = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.queryEmptyClassrooms(body))
        return done(200, { ok: true, ...result })
      }

      // ---- 2. 学习通通知中心 & 备用课表 ----
      if (req.method === 'POST' && pathname === '/api/xuexitong/login') {
        const baseline = snapshotXuexitong(session)
        const baselineRevision = accountRevision(session, 'xuexitong')
        const { account, password } = await readJsonBody(req)
        if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'xuexitong') !== baselineRevision) {
          throw accountChanged()
        }
        const jar = new CookieJar()
        const client = new XuexitongClient(fetchImpl, jar)
        try {
          await client.login(account, password)
        } catch (err) {
          if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'xuexitong') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isBoundAccountCurrent(session, baseline) || accountRevision(session, 'xuexitong') !== baselineRevision) {
          throw accountChanged()
        }
        session.xuexitong = { account: String(account).trim(), jar }
        bumpAccountRevision(session, 'xuexitong')
        const ownSnapshot = snapshotXuexitong(session)
        const ownRevision = accountRevision(session, 'xuexitong')
        let notices = null
        try {
          notices = await client.fetchNotices(2)
        } catch (err) {
          if (!isBoundAccountCurrent(session, ownSnapshot) || accountRevision(session, 'xuexitong') !== ownRevision) {
            throw accountChanged()
          }
          /* 登录后可单独刷新 */
        }
        if (!isBoundAccountCurrent(session, ownSnapshot) || accountRevision(session, 'xuexitong') !== ownRevision) {
          throw accountChanged()
        }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session), notices })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/logout') {
        session.xuexitong = null
        bumpAccountRevision(session, 'xuexitong')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/notices') {
        const snapshot = snapshotXuexitong(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录学习通账号' })
        const { maxPages = 2 } = await readJsonBody(req)
        assertBoundAccountCurrent(session, snapshot)
        const client = new XuexitongClient(fetchImpl, snapshot.ref.jar)
        const data = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchNotices(maxPages))
        store.scheduleSave()
        return done(200, { ok: true, ...data })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/schedule') {
        const snapshot = snapshotXuexitong(session)
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录学习通账号' })
        const client = new XuexitongClient(fetchImpl, snapshot.ref.jar)
        const data = await guardedRead(session, snapshot, isBoundAccountCurrent, () => client.fetchFullSchedule())
        store.scheduleSave()
        return done(200, { ok: true, ...data })
      }

      // ---- 3. 宿舍电费 ----
      if (req.method === 'POST' && pathname.startsWith('/api/electricity/')) {
        const snapshot = snapshotTeaching(session)
        const revision = accountRevision(session, 'teaching')
        req[stillCurrent] = () => isBoundAccountCurrent(session, snapshot)
          && accountRevision(session, 'teaching') === revision
        if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
          return done(415, { ok: false, error: '请使用 JSON 请求' })
        }
      }
      if (req.method === 'POST' && pathname === '/api/electricity/rooms') {
        const { account } = await readJsonBody(req)
        const acct = String(account || session.teaching?.account || '').trim()
        const result = await electricity.fetchRooms(acct)
        return done(200, { ok: true, account: acct, ...result, fetchedAt: Date.now() })
      }
      if (req.method === 'POST' && pathname === '/api/electricity/zones') {
        const { account } = await readJsonBody(req)
        return done(200, { ok: true, items: await electricity.zones(account || session.teaching?.account || '') })
      }
      if (req.method === 'POST' && pathname === '/api/electricity/buildings') {
        const { account, zoneId } = await readJsonBody(req)
        return done(200, { ok: true, items: await electricity.buildings(account || session.teaching?.account || '', zoneId) })
      }
      if (req.method === 'POST' && pathname === '/api/electricity/floors') {
        const { account, buildId, command } = await readJsonBody(req)
        return done(200, { ok: true, items: await electricity.floors(account || session.teaching?.account || '', buildId, command) })
      }
      if (req.method === 'POST' && pathname === '/api/electricity/room-list') {
        const { account, floorId, command } = await readJsonBody(req)
        return done(200, { ok: true, items: await electricity.rooms(account || session.teaching?.account || '', floorId, command) })
      }
      if (req.method === 'POST' && pathname === '/api/electricity/bind') {
        const body = await readJsonBody(req)
        const acct = String(body.account || session.teaching?.account || '').trim()
        if (!session.teaching) return done(401, { ok: false, error: '绑定宿舍前请先登录教务' })
        if (acct !== session.teaching.account) return done(403, { ok: false, error: '只能为当前教务账号绑定宿舍' })
        return done(200, { ok: true, ...(await electricity.bindRoom(acct, body)) })
      }

      // ---- 4. 校园喝水（慧生活 798） ----
      if (req.method === 'GET' && pathname === '/api/water/captcha') {
        const key = url.searchParams.get('key') || String(Date.now())
        return done(200, { ok: true, key, ...(await water.fetchCaptcha(key)) })
      }
      if (req.method === 'POST' && pathname === '/api/water/sms') {
        const { phone, captcha, key } = await readJsonBody(req)
        await water.sendSmsCode(phone, captcha, key)
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/water/login') {
        const baseline = snapshotServiceSession(session, 'water')
        const baselineRevision = accountRevision(session, 'water')
        const { phone, code } = await readJsonBody(req)
        if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'water') !== baselineRevision) {
          throw accountChanged()
        }
        let loggedIn
        try {
          loggedIn = await water.login(phone, code)
        } catch (err) {
          if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'water') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'water') !== baselineRevision) {
          throw accountChanged()
        }
        session.water = loggedIn
        bumpAccountRevision(session, 'water')
        const ownSnapshot = snapshotServiceSession(session, 'water')
        store.scheduleSave()
        const devices = await guardedRead(
          session,
          ownSnapshot,
          isServiceSessionCurrent,
          () => fetchWaterDevicesAfterAuth(ownSnapshot.ref.token),
        )
        return done(200, { ok: true, accounts: sessionSummary(session), ...devices })
      }
      if (req.method === 'POST' && pathname === '/api/water/logout') {
        session.water = null
        bumpAccountRevision(session, 'water')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/water/devices') {
        const snapshot = snapshotServiceSession(session, 'water')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const devices = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => water.fetchDevices(snapshot.token),
        )
        return done(200, { ok: true, devices })
      }
      if (req.method === 'POST' && pathname === '/api/water/status') {
        const snapshot = snapshotServiceSession(session, 'water')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const { id } = await readJsonBody(req)
        assertServiceSessionCurrent(session, snapshot)
        const status = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => water.deviceStatus(snapshot.token, id),
        )
        return done(200, { ok: true, status })
      }
      if (req.method === 'POST' && pathname === '/api/water/bind') {
        const snapshot = snapshotServiceSession(session, 'water')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        assertServiceSessionCurrent(session, snapshot)
        const bound = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => water.bindDevice(snapshot.token, body.id, Boolean(body.fromScan)),
        )
        store.scheduleSave()
        const devices = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => fetchWaterDevicesAfterAuth(snapshot.token),
        )
        return done(200, { ok: true, ...bound, ...devices })
      }
      if (req.method === 'POST' && pathname === '/api/water/start') {
        const snapshot = snapshotServiceSession(session, 'water')
        if (!snapshot.ref?.token) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const { id } = await readJsonBody(req)
        assertServiceSessionCurrent(session, snapshot)
        if (!String(id || '').trim()) return done(400, { ok: false, error: '请先选择饮水机' })
        const sw = snapshot.ref
        let out
        try {
          out = await water.startDeviceSafe(
            sw,
            String(id).trim(),
            () => store.scheduleSave(),
            () => session.water === sw && session.water.token === snapshot.token,
          )
        } catch (err) {
          if (isServiceSessionCurrent(session, snapshot) || err?.httpStatus === 409) throw err
          throw accountChanged()
        }
        assertServiceSessionCurrent(session, snapshot)
        store.scheduleSave()
        return done(200, { ok: true, ...out })
      }

      // ---- 5. 校园自助洗衣 ----
      if (req.method === 'POST' && pathname === '/api/wash/sms') {
        const { phone } = await readJsonBody(req)
        await wash.sendSmsCode(phone)
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/wash/login') {
        const baseline = snapshotServiceSession(session, 'wash')
        const baselineRevision = accountRevision(session, 'wash')
        const { phone, code } = await readJsonBody(req)
        if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'wash') !== baselineRevision) {
          throw accountChanged()
        }
        let loggedIn
        try {
          loggedIn = await wash.login(phone, code)
        } catch (err) {
          if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'wash') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isServiceSessionCurrent(session, baseline) || accountRevision(session, 'wash') !== baselineRevision) {
          throw accountChanged()
        }
        session.wash = loggedIn
        bumpAccountRevision(session, 'wash')
        const ownSnapshot = snapshotServiceSession(session, 'wash')
        store.scheduleSave()
        const data = await guardedRead(
          session,
          ownSnapshot,
          isServiceSessionCurrent,
          () => wash.home(ownSnapshot.ref.token).catch(() => null),
        )
        return done(200, { ok: true, accounts: sessionSummary(session), data })
      }
      if (req.method === 'POST' && pathname === '/api/wash/logout') {
        session.wash = null
        bumpAccountRevision(session, 'wash')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/wash/home') {
        const snapshot = snapshotServiceSession(session, 'wash')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        const data = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => wash.home(snapshot.token),
        )
        return done(200, { ok: true, ...data })
      }
      if (req.method === 'POST' && pathname === '/api/wash/inspect') {
        const snapshot = snapshotServiceSession(session, 'wash')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        const { input } = await readJsonBody(req)
        assertServiceSessionCurrent(session, snapshot)
        const data = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => wash.inspectDevice(snapshot.token, input),
        )
        return done(200, { ok: true, ...data })
      }
      if (req.method === 'POST' && pathname === '/api/wash/order') {
        const snapshot = snapshotServiceSession(session, 'wash')
        if (!snapshot.present) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        const body = await readJsonBody(req)
        assertServiceSessionCurrent(session, snapshot)
        const data = await guardedRead(
          session,
          snapshot,
          isServiceSessionCurrent,
          () => wash.createAndPrePay(snapshot.token, body),
        )
        return done(200, { ok: true, ...data })
      }

      // ---- 6. PU 口袋第二课堂 ----
      if (req.method === 'POST' && pathname === '/api/pocket/login') {
        const baseline = snapshotPocket(session)
        const baselineRevision = accountRevision(session, 'pocket')
        const { account, password } = await readJsonBody(req)
        if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
          throw accountChanged()
        }
        let outcome
        try {
          outcome = await pocket.login(account, password)
        } catch (err) {
          if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
          throw accountChanged()
        }
        if (outcome.challenge) {
          session.pocket = { session: null, studentId: String(account).trim(), pendingChallenge: outcome.challenge }
          bumpAccountRevision(session, 'pocket')
          store.scheduleSave()
          return done(200, { ok: true, needsSms: true, challenge: outcome.challenge })
        }
        session.pocket = { session: outcome.session, studentId: String(account).trim(), pendingChallenge: null }
        bumpAccountRevision(session, 'pocket')
        store.scheduleSave()
        return done(200, { ok: true, needsSms: false, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/sms-send') {
        const { phone } = await readJsonBody(req)
        const target = phone || session.pocket?.pendingChallenge?.phone
        if (!target) throw new Error('没有可用于验证的手机号')
        await pocket.sendVerifyCode(target)
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/sms-login') {
        const baseline = snapshotPocket(session)
        const baselineRevision = accountRevision(session, 'pocket')
        const { code } = await readJsonBody(req)
        if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
          throw accountChanged()
        }
        const ch = baseline.pendingChallenge
        if (!ch) throw new Error('请先输入 PU 口袋账号和密码')
        let outcome
        try {
          outcome = await pocket.loginSms({ ...ch, code, account: baseline.studentId })
        } catch (err) {
          if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
            throw accountChanged()
          }
          throw err
        }
        if (!isPocketCurrent(session, baseline) || accountRevision(session, 'pocket') !== baselineRevision) {
          throw accountChanged()
        }
        if (!outcome.session) throw new Error('短信验证未通过，请重试')
        session.pocket = { session: outcome.session, studentId: baseline.studentId, pendingChallenge: null }
        bumpAccountRevision(session, 'pocket')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/logout') {
        session.pocket = null
        bumpAccountRevision(session, 'pocket')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/overview') {
        const snapshot = snapshotPocket(session)
        if (!snapshot.sessionRef) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const body = await readJsonBody(req)
        assertPocketCurrent(session, snapshot)
        const data = await guardedRead(session, snapshot, isPocketCurrent, () => pocket.overview(snapshot.sessionRef, body))
        return done(200, { ok: true, ...data })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/activity') {
        const snapshot = snapshotPocket(session)
        if (!snapshot.sessionRef) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const { id } = await readJsonBody(req)
        assertPocketCurrent(session, snapshot)
        const detail = await guardedRead(session, snapshot, isPocketCurrent, () => pocket.activityDetail(snapshot.sessionRef, id))
        return done(200, { ok: true, detail })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/action') {
        const snapshot = snapshotPocket(session)
        if (!snapshot.sessionRef) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const body = await readJsonBody(req)
        assertPocketCurrent(session, snapshot)
        const data = await guardedRead(session, snapshot, isPocketCurrent, () => pocket.perform(snapshot.sessionRef, body))
        return done(200, { ok: true, ...data })
      }

      // ---- 7. 快递取件（淘宝 / 菜鸟驿站真实协议） ----
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/sms') {
        const baseline = snapshotPickup(session, 'taobao')
        const baselineRevision = accountRevision(session, 'taobao')
        const isCurrent = target => (
          isPickupCurrent(target, baseline) && accountRevision(target, 'taobao') === baselineRevision
        )
        const { phone } = await readJsonBody(req)
        if (!isCurrent(session)) throw accountChanged()
        const pending = await guardedRead(
          session,
          baseline,
          isCurrent,
          () => taobaoPickup.startSmsLogin(phone),
        )
        session.pickup = { ...(session.pickup || {}), taobao: { ...(baseline.holder || {}), pending } }
        bumpAccountRevision(session, 'taobao')
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/login') {
        const baseline = snapshotPickup(session, 'taobao')
        const baselineRevision = accountRevision(session, 'taobao')
        const isCurrent = target => (
          isPickupCurrent(target, baseline) && accountRevision(target, 'taobao') === baselineRevision
        )
        const { code } = await readJsonBody(req)
        if (!isCurrent(session)) throw accountChanged()
        const pending = baseline.holder?.pending
        const outcome = await guardedRead(
          session,
          baseline,
          isCurrent,
          () => taobaoPickup.completeSmsLogin(pending, code),
        )
        if (outcome.status === 'select') {
          session.pickup = { ...(session.pickup || {}), taobao: { ...(baseline.holder || {}), pending: outcome.pending } }
          bumpAccountRevision(session, 'taobao')
          return done(200, { ok: true, needsAccountSelect: true, accounts: outcome.accounts })
        }
        if (outcome.status === 'risk') {
          return done(200, { ok: false, riskCheck: true, error: outcome.message })
        }
        session.pickup = { ...(session.pickup || {}), taobao: { cred: outcome.cred, pending: null } }
        bumpAccountRevision(session, 'taobao')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/select') {
        const baseline = snapshotPickup(session, 'taobao')
        const baselineRevision = accountRevision(session, 'taobao')
        const isCurrent = target => (
          isPickupCurrent(target, baseline) && accountRevision(target, 'taobao') === baselineRevision
        )
        const { uniqId } = await readJsonBody(req)
        if (!isCurrent(session)) throw accountChanged()
        const pending = baseline.holder?.pending
        const outcome = await guardedRead(
          session,
          baseline,
          isCurrent,
          () => taobaoPickup.selectAccount(pending, uniqId),
        )
        if (outcome.status === 'risk') {
          return done(200, { ok: false, riskCheck: true, error: outcome.message })
        }
        session.pickup = { ...(session.pickup || {}), taobao: { cred: outcome.cred, pending: null } }
        bumpAccountRevision(session, 'taobao')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/cookie') {
        const baseline = snapshotPickup(session, 'taobao')
        const baselineRevision = accountRevision(session, 'taobao')
        const isCurrent = target => (
          isPickupCurrent(target, baseline) && accountRevision(target, 'taobao') === baselineRevision
        )
        const { cookie } = await readJsonBody(req)
        if (!isCurrent(session)) throw accountChanged()
        const cred = await guardedRead(
          session,
          baseline,
          isCurrent,
          () => taobaoPickup.verifyImportedCookie(cookie),
        )
        session.pickup = { ...(session.pickup || {}), taobao: { cred, pending: null } }
        bumpAccountRevision(session, 'taobao')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/logout') {
        if (session.pickup) session.pickup.taobao = null
        bumpAccountRevision(session, 'taobao')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/taobao/packages') {
        const snapshot = snapshotPickup(session, 'taobao')
        const cred = snapshot.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const items = await guardedRead(session, snapshot, isPickupCurrent, () => taobaoPickup.fetchPackages(cred))
        store.scheduleSave()
        return done(200, { ok: true, items })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/search') {
        const snapshot = snapshotPickup(session, 'taobao')
        const cred = snapshot.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        assertPickupCurrent(session, snapshot)
        const item = await guardedRead(session, snapshot, isPickupCurrent, () => taobaoPickup.searchWaybill(cred, trackingNo))
        store.scheduleSave()
        return done(200, { ok: true, item })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/detail') {
        const snapshot = snapshotPickup(session, 'taobao')
        const cred = snapshot.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        assertPickupCurrent(session, snapshot)
        const detail = await guardedRead(session, snapshot, isPickupCurrent, () => taobaoPickup.fetchDetail(cred, body))
        store.scheduleSave()
        return done(200, { ok: true, detail })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/taobao/identity') {
        const snapshot = snapshotPickup(session, 'taobao')
        const cred = snapshot.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const kind = url.searchParams.get('kind') === 'cainiao' ? 'cainiao' : 'taobao'
        const identity = await guardedRead(session, snapshot, isPickupCurrent, () => (
          kind === 'cainiao'
            ? taobaoPickup.fetchCainiaoOutbound(cred)
            : taobaoPickup.fetchTaobaoIdentity(cred)
        ))
        store.scheduleSave()
        return done(200, { ok: true, identity })
      }

      // ---- 7b. 顺丰速运（MIMP 校园取件码 + 离线身份静态段 + 驿收发 YJY 运单轨迹） ----
      if (req.method === 'POST' && pathname === '/api/pickup/sf/sms') {
        const baselineHolder = sfHolderOf(session)
        const baselineRevision = accountRevision(session, 'sf')
        const { phone, captcha } = await readJsonBody(req)
        if (sfHolderOf(session) !== baselineHolder || accountRevision(session, 'sf') !== baselineRevision) {
          throw accountChanged()
        }
        if (!/^1\d{10}$/.test(String(phone || '').trim())) return done(400, { ok: false, error: '请输入 11 位顺丰绑定手机号' })
        const working = cloneSfState({ present: Boolean(baselineHolder), holder: baselineHolder })
        await withSfHolderUnchanged(session, baselineHolder, baselineRevision, () => (
          sfPickup.sendSmsCode(working, String(phone).trim(), captcha)
        ))
        if (!session.pickup) session.pickup = {}
        session.pickup.sf = working
        bumpAccountRevision(session, 'sf')
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/login') {
        const baselineHolder = sfHolderOf(session)
        const baselineRevision = accountRevision(session, 'sf')
        const { phone, code, parcelsOnly } = await readJsonBody(req)
        if (sfHolderOf(session) !== baselineHolder || accountRevision(session, 'sf') !== baselineRevision) {
          throw accountChanged()
        }
        const working = cloneSfState({ present: Boolean(baselineHolder), holder: baselineHolder })
        const out = await withSfHolderUnchanged(session, baselineHolder, baselineRevision, () => (
          (parcelsOnly === true ? sfParcels : sfPickup).loginByMobile(working, String(phone || '').trim(), String(code || '').trim())
        ))
        if (!session.pickup) session.pickup = {}
        session.pickup.sf = working
        bumpAccountRevision(session, 'sf')
        store.scheduleSave()
        return done(200, {
          ok: true, accounts: sessionSummary(session),
          staticSeg: out?.staticSeg || null,
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/identity') {
        return await runSfReadLocked(session, async () => {
          const snapshot = snapshotSf(session)
          const st = snapshot.holder
          if (!st?.mimpCookieHeader) {
            if (st?.staticSeg) return done(200, { ok: true, staticSeg: st.staticSeg, mimpOnline: false })
            if (st?.yjyToken) {
              const working = cloneSfState(snapshot)
              try {
                const out = await guardedSfRead(session, snapshot, working, () => sfPickup.fetchYjyIdentity(working))
                store.scheduleSave()
                return done(200, {
                  ok: true,
                  content: out.content,
                  identityCode: out.identityCode,
                  ...(out.staticSeg ? { staticSeg: out.staticSeg } : {}),
                  type: 'barcode',
                  mimpOnline: false,
                })
              } catch (err) {
                if (isAccountChangedError(err)) throw err
                if (err?.sessionExpired || err?.httpStatus === 401) throw err
                if (st?.staticSeg) return done(200, { ok: true, staticSeg: st.staticSeg, mimpOnline: false })
                throw err
              }
            }
            return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
          }
          const working = cloneSfState(snapshot)
          const out = await guardedSfRead(session, snapshot, working, () => sfPickup.refreshIdentity(working))
          store.scheduleSave()
          return done(200, { ok: true, ...out })
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/yjy') {
        const baselineHolder = sfHolderOf(session)
        const baselineRevision = accountRevision(session, 'sf')
        const { token } = await readJsonBody(req)
        if (sfHolderOf(session) !== baselineHolder || accountRevision(session, 'sf') !== baselineRevision) {
          throw accountChanged()
        }
        const working = cloneSfState({ present: Boolean(baselineHolder), holder: baselineHolder })
        await withSfHolderUnchanged(session, baselineHolder, baselineRevision, () => sfPickup.loginYjy(working, token))
        if (!session.pickup) session.pickup = {}
        session.pickup.sf = working
        bumpAccountRevision(session, 'sf')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/logout') {
        if (session.pickup) session.pickup.sf = null
        bumpAccountRevision(session, 'sf')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/sf/packages') {
        return await runSfReadLocked(session, async () => {
          const snapshot = snapshotSf(session)
          const st = snapshot.holder
          if (!st?.mimpCookieHeader && !st?.yjyToken) {
            return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
          }
          const working = cloneSfState(snapshot)
          const items = await guardedSfRead(session, snapshot, working, () => sfPickup.fetchPackages(working))
          store.scheduleSave()
          return done(200, {
            ok: true,
            items: Array.isArray(items) ? [...items] : (items || []),
            accounts: sessionSummary(session),
            ...(Array.isArray(items?.failedSources) && items.failedSources.length
              ? { failedSources: [...items.failedSources], channelStatus: items.channelStatus || undefined }
              : {}),
          })
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/search') {
        return await runSfReadLocked(session, async () => {
          const snapshot = snapshotSf(session)
          const st = snapshot.holder
          if (!st?.mimpCookieHeader && !st?.yjyToken) {
            return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
          }
          const { trackingNo } = await readJsonBody(req)
          assertSfCurrent(session, snapshot)
          const working = cloneSfState(snapshot)
          const item = await guardedSfRead(
            session,
            snapshot,
            working,
            () => sfPickup.searchWaybill(working, String(trackingNo || '').trim()),
          )
          store.scheduleSave()
          return done(200, { ok: true, item: item || null })
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/detail') {
        return await runSfReadLocked(session, async () => {
          const snapshot = snapshotSf(session)
          const st = snapshot.holder
          if (!st?.mimpCookieHeader && !st?.yjyToken) {
            return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
          }
          const { trackingNo } = await readJsonBody(req)
          assertSfCurrent(session, snapshot)
          const working = cloneSfState(snapshot)
          const detail = await guardedSfRead(
            session,
            snapshot,
            working,
            () => sfPickup.fetchDetail(working, String(trackingNo || '').trim()),
          )
          store.scheduleSave()
          return done(200, { ok: true, detail })
        })
      }

      // ---- 7c. 拼多多 / 多多驿站（扫码登录，不挤掉 App；短信登录故意不提供） ----
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/qr/start') {
        const snapshot = snapshotPdd(session)
        const baselineRevision = accountRevision(session, 'pdd')
        const working = clonePddState(snapshot)
        const res = await guardedPddMutation(
          session,
          snapshot,
          baselineRevision,
          working,
          () => pddPickup.startQr(working),
        )
        return done(200, { ok: true, qrContent: res.qrContent, createdAt: res.createdAt, expireInSec: res.expireInSec || 120 })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/qr/poll') {
        if (!session.pickup?.pdd?.pendingQr) return done(200, { ok: true, status: 'expired' })
        const snapshot = snapshotPdd(session)
        const baselineRevision = accountRevision(session, 'pdd')
        const working = clonePddState(snapshot)
        const res = await guardedPddMutation(
          session,
          snapshot,
          baselineRevision,
          working,
          () => pddPickup.pollQr(working),
          { commitOnError: true },
        )
        if (res.status === 'connected') {
          store.scheduleSave()
          return done(200, { ok: true, status: 'connected', accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, ...res })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/verify/sms') {
        const snapshot = snapshotPdd(session)
        const baselineRevision = accountRevision(session, 'pdd')
        const { code } = await readJsonBody(req)
        if (!isPddCurrent(session, snapshot) || accountRevision(session, 'pdd') !== baselineRevision) {
          throw accountChanged()
        }
        const working = snapshot.present ? clonePddState(snapshot) : null
        const res = await guardedPddMutation(
          session,
          snapshot,
          baselineRevision,
          working,
          () => pddPickup.submitVerifySms(working || undefined, String(code || '').trim()),
          { commitOnError: true },
        )
        if (res?.connected || res?.status === 'connected') {
          store.scheduleSave()
          return done(200, { ok: true, connected: true, accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, ...res, connected: false })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/verify/finish') {
        const snapshot = snapshotPdd(session)
        const baselineRevision = accountRevision(session, 'pdd')
        const working = snapshot.present ? clonePddState(snapshot) : null
        const res = await guardedPddMutation(
          session,
          snapshot,
          baselineRevision,
          working,
          () => pddPickup.retryOfficialVerify(working || undefined),
          { commitOnError: true },
        )
        if (res?.connected) {
          store.scheduleSave()
          return done(200, { ok: true, connected: true, accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, connected: false, officialUrl: res?.officialUrl })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/logout') {
        if (session.pickup) session.pickup.pdd = null
        bumpAccountRevision(session, 'pdd')
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/pdd/packages') {
        const snapshot = snapshotPickup(session, 'pdd')
        if (!snapshot.cred?.token) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const items = await guardedRead(session, snapshot, isPickupCurrent, () => pddPickup.fetchPackages(snapshot.holder))
        return done(200, { ok: true, items: Array.isArray(items) ? items : [] })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/search') {
        const snapshot = snapshotPickup(session, 'pdd')
        if (!snapshot.cred?.token) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        assertPickupCurrent(session, snapshot)
        const item = await guardedRead(session, snapshot, isPickupCurrent, () => (
          pddPickup.searchWaybill(snapshot.holder, String(trackingNo || '').trim())
        ))
        return done(200, { ok: true, item: item || null })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/detail') {
        const snapshot = snapshotPickup(session, 'pdd')
        if (!snapshot.cred?.token) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        assertPickupCurrent(session, snapshot)
        const detail = await guardedRead(session, snapshot, isPickupCurrent, () => pddPickup.fetchDetail(snapshot.holder, body))
        return done(200, { ok: true, detail })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/pdd/identity') {
        const snapshot = snapshotPickup(session, 'pdd')
        if (!snapshot.cred?.token) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const identity = await guardedRead(session, snapshot, isPickupCurrent, () => pddPickup.fetchIdentity(snapshot.holder))
        return done(200, { ok: true, identity })
      }

      return done(404, { ok: false, error: '未找到接口' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : '服务请求失败'
      const isWaterRoute = pathname.startsWith('/api/water/')
      const isWaterSessionExpiry = Boolean(err?.sessionExpired || err?.httpStatus === 401 || err?.name === 'WaterSessionExpired')
      // Explicit structured status wins. -87 代扣签约过期 is a payment contract issue (400), never session logout.
      // Water routes never infer session expiry from message text (e.g. -87 代扣签约已过期).
      let status
      if (Number(err?.code) === -87) status = 400
      else if (typeof err?.httpStatus === 'number' && err.httpStatus >= 400 && err.httpStatus < 600) status = err.httpStatus
      else if (isWaterRoute) status = isWaterSessionExpiry ? 401 : 400
      else if (err?.sessionExpired) status = 401
      else status = /过期|失效|请先登录/.test(msg) ? 401 : 400

      const isStoredTaobaoSessionRoute = pathname === '/api/pickup/taobao/packages'
        || pathname === '/api/pickup/taobao/search'
        || pathname === '/api/pickup/taobao/detail'
        || pathname === '/api/pickup/taobao/identity'

      // Only clear the specific credential that produced a session-expiry 401.
      // Non-session auth endpoints (/taobao/select, /login, /sms, /cookie) never wipe stored Taobao cred.
      if (status === 401) {
        if (isWaterRoute && session.water && isWaterSessionExpiry) {
          session.water = null
          bumpAccountRevision(session, 'water')
          store.scheduleSave()
        } else if (isStoredTaobaoSessionRoute && session.pickup?.taobao) {
          session.pickup.taobao.cred = null
          bumpAccountRevision(session, 'taobao')
          store.scheduleSave()
        } else if (pathname.startsWith('/api/pickup/sf/') && session.pickup?.sf) {
          if (pathname === '/api/pickup/sf/yjy' || err?.fromYjy) session.pickup.sf.yjyToken = undefined
          else session.pickup.sf.mimpCookieHeader = undefined
          bumpAccountRevision(session, 'sf')
          store.scheduleSave()
        } else if (pathname.startsWith('/api/pickup/pdd/') && session.pickup?.pdd && !pathname.includes('/qr/')) {
          session.pickup.pdd.cred = null
          bumpAccountRevision(session, 'pdd')
          store.scheduleSave()
        }
      }
      const payload = { ok: false, error: msg }
      if (status === 401 && (pathname.startsWith('/api/pickup/') || pathname.startsWith('/api/water/'))) {
        payload.accounts = sessionSummary(session)
      }
      if (err?.code !== undefined && err?.code !== '') payload.code = err.code
      if (err?.retryAfterSec) payload.retryAfterSec = err.retryAfterSec
      return done(status, payload)
    }
  })

  server.store = store
  return server
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 4173)
  const dataDir = process.env.NISHI_DATA_DIR || path.resolve(PWA_ROOT, '.data')
  const server = createAppServer({ dataDir })
  process.on('SIGINT', () => { server.store.flush(); process.exit(0) })
  process.on('SIGTERM', () => { server.store.flush(); process.exit(0) })
  server.listen(port, host, () => {
    console.log(`泥石 PWA 服务已启动: http://${host}:${port}/`)
    console.log(`运营总览后台: http://${host}:${port}/admin`)
    console.log('管理员令牌已保存在 .data/admin.token（可用 NISHI_ADMIN_TOKEN 环境变量覆盖），不在日志中打印')
  })
}
