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

async function readJsonBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw new Error('请求体过大')
    chunks.push(chunk)
  }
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
} = {}) {
  const store = new PersistentStore({ dataDir, sessionSecret, adminToken })
  const serviceFetch = createServiceFetch(fetchImpl, { relayUrl, relaySecret })
  const electricity = new ElectricityClient(serviceFetch, electricityOptions)
  const water = new WaterClient(fetchImpl)
  const wash = new WashClient(serviceFetch)
  const pocket = new PocketClient(serviceFetch)
  const taobaoPickup = new TaobaoPickupClient(fetchImpl)
  const sfPickup = sfClient || new SfServerClient(fetchImpl)
  const pddPickup = pddClient || new PddServerClient(fetchImpl)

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

      // ---- 1. 正方教务直连 ----
      if (req.method === 'POST' && pathname === '/api/teaching/login') {
        const { account, password } = await readJsonBody(req)
        const jar = new CookieJar()
        const client = new TeachingClient(fetchImpl, jar)
        await client.login(account, password)
        session.teaching = { account: String(account).trim(), jar, student: null }
        let schedule = null
        let scheduleError = ''
        try {
          schedule = await client.fetchSchedule()
          if (schedule.student) session.teaching.student = schedule.student
          if (!schedule.courses?.length) {
            scheduleError = '教务登录成功，但本学期暂未读取到课程，可在日程页重试同步'
          }
        } catch (err) {
          scheduleError = err instanceof Error ? err.message : '课表同步失败，可在日程页重试同步'
        }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session), schedule, scheduleError })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/logout') {
        session.teaching = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/keepalive') {
        if (!session.teaching) return done(200, { ok: true, alive: false })
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        const alive = await client.keepAlive().catch(() => false)
        if (!alive) session.teaching = null
        store.scheduleSave()
        return done(200, { ok: true, alive, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/schedule') {
        if (!session.teaching) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        const result = await client.fetchSchedule(body)
        if (result.student) session.teaching.student = result.student
        store.scheduleSave()
        const scheduleError = result.courses?.length ? '' : '该学期暂未读取到课程，请确认所选学期是否已排课'
        return done(200, { ok: true, ...result, scheduleError, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/grades') {
        if (!session.teaching) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        const result = await client.fetchGrades(body)
        store.scheduleSave()
        return done(200, { ok: true, ...result })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/exams') {
        if (!session.teaching) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        const result = await client.fetchExams(body)
        store.scheduleSave()
        return done(200, { ok: true, ...result })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/classroom/meta') {
        if (!session.teaching) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        return done(200, { ok: true, ...(await client.fetchClassroomMeta(body)) })
      }
      if (req.method === 'POST' && pathname === '/api/teaching/classroom/query') {
        if (!session.teaching) return done(401, { ok: false, error: '请先登录郑州师范学院教务账号' })
        const body = await readJsonBody(req)
        const client = new TeachingClient(fetchImpl, session.teaching.jar)
        return done(200, { ok: true, ...(await client.queryEmptyClassrooms(body)) })
      }

      // ---- 2. 学习通通知中心 & 备用课表 ----
      if (req.method === 'POST' && pathname === '/api/xuexitong/login') {
        const { account, password } = await readJsonBody(req)
        const jar = new CookieJar()
        const client = new XuexitongClient(fetchImpl, jar)
        await client.login(account, password)
        session.xuexitong = { account: String(account).trim(), jar }
        let notices = null
        try { notices = await client.fetchNotices(2) } catch { /* 登录后可单独刷新 */ }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session), notices })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/logout') {
        session.xuexitong = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/notices') {
        if (!session.xuexitong) return done(401, { ok: false, error: '请先登录学习通账号' })
        const { maxPages = 2 } = await readJsonBody(req)
        const client = new XuexitongClient(fetchImpl, session.xuexitong.jar)
        const data = await client.fetchNotices(maxPages)
        store.scheduleSave()
        return done(200, { ok: true, ...data })
      }
      if (req.method === 'POST' && pathname === '/api/xuexitong/schedule') {
        if (!session.xuexitong) return done(401, { ok: false, error: '请先登录学习通账号' })
        const client = new XuexitongClient(fetchImpl, session.xuexitong.jar)
        const data = await client.fetchFullSchedule()
        store.scheduleSave()
        return done(200, { ok: true, ...data })
      }

      // ---- 3. 宿舍电费 ----
      if (req.method === 'POST' && pathname.startsWith('/api/electricity/')) {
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
        const { phone, code } = await readJsonBody(req)
        session.water = await water.login(phone, code)
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session), ...(await fetchWaterDevicesAfterAuth(session.water.token)) })
      }
      if (req.method === 'POST' && pathname === '/api/water/logout') {
        session.water = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/water/devices') {
        if (!session.water) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        return done(200, { ok: true, devices: await water.fetchDevices(session.water.token) })
      }
      if (req.method === 'POST' && pathname === '/api/water/status') {
        if (!session.water) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const { id } = await readJsonBody(req)
        return done(200, { ok: true, status: await water.deviceStatus(session.water.token, id) })
      }
      if (req.method === 'POST' && pathname === '/api/water/bind') {
        if (!session.water) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        const bound = await water.bindDevice(session.water.token, body.id, Boolean(body.fromScan))
        store.scheduleSave()
        return done(200, { ok: true, ...bound, ...(await fetchWaterDevicesAfterAuth(session.water.token)) })
      }
      if (req.method === 'POST' && pathname === '/api/water/start') {
        if (!session.water?.token) return done(401, { ok: false, error: '请先登录慧生活798账号', accounts: sessionSummary(session) })
        const { id } = await readJsonBody(req)
        if (!String(id || '').trim()) return done(400, { ok: false, error: '请先选择饮水机' })
        const sw = session.water
        const out = await water.startDeviceSafe(
          sw,
          String(id).trim(),
          () => store.scheduleSave(),
          () => session.water === sw && session.water.token === sw.token,
        )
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
        const { phone, code } = await readJsonBody(req)
        session.wash = await wash.login(phone, code)
        store.scheduleSave()
        const data = await wash.home(session.wash.token).catch(() => null)
        return done(200, { ok: true, accounts: sessionSummary(session), data })
      }
      if (req.method === 'POST' && pathname === '/api/wash/logout') {
        session.wash = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/wash/home') {
        if (!session.wash) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        return done(200, { ok: true, ...(await wash.home(session.wash.token)) })
      }
      if (req.method === 'POST' && pathname === '/api/wash/inspect') {
        if (!session.wash) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        const { input } = await readJsonBody(req)
        return done(200, { ok: true, ...(await wash.inspectDevice(session.wash.token, input)) })
      }
      if (req.method === 'POST' && pathname === '/api/wash/order') {
        if (!session.wash) return done(401, { ok: false, error: '请先登录校园洗衣账号' })
        const body = await readJsonBody(req)
        return done(200, { ok: true, ...(await wash.createAndPrePay(session.wash.token, body)) })
      }

      // ---- 6. PU 口袋第二课堂 ----
      if (req.method === 'POST' && pathname === '/api/pocket/login') {
        const { account, password } = await readJsonBody(req)
        const outcome = await pocket.login(account, password)
        if (outcome.challenge) {
          session.pocket = { session: null, studentId: String(account).trim(), pendingChallenge: outcome.challenge }
          store.scheduleSave()
          return done(200, { ok: true, needsSms: true, challenge: outcome.challenge })
        }
        session.pocket = { session: outcome.session, studentId: String(account).trim(), pendingChallenge: null }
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
        const { code } = await readJsonBody(req)
        const ch = session.pocket?.pendingChallenge
        if (!ch) throw new Error('请先输入 PU 口袋账号和密码')
        const outcome = await pocket.loginSms({ ...ch, code, account: session.pocket.studentId })
        if (!outcome.session) throw new Error('短信验证未通过，请重试')
        session.pocket = { session: outcome.session, studentId: session.pocket.studentId, pendingChallenge: null }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/logout') {
        session.pocket = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/overview') {
        if (!session.pocket?.session) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const body = await readJsonBody(req)
        return done(200, { ok: true, ...(await pocket.overview(session.pocket.session, body)) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/activity') {
        if (!session.pocket?.session) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const { id } = await readJsonBody(req)
        return done(200, { ok: true, detail: await pocket.activityDetail(session.pocket.session, id) })
      }
      if (req.method === 'POST' && pathname === '/api/pocket/action') {
        if (!session.pocket?.session) return done(401, { ok: false, error: '请先登录 PU 口袋账号' })
        const body = await readJsonBody(req)
        return done(200, { ok: true, ...(await pocket.perform(session.pocket.session, body)) })
      }

      // ---- 7. 快递取件（淘宝 / 菜鸟驿站真实协议） ----
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/sms') {
        const { phone } = await readJsonBody(req)
        const pending = await taobaoPickup.startSmsLogin(phone)
        session.pickup = { ...(session.pickup || {}), taobao: { ...(session.pickup?.taobao || {}), pending } }
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/login') {
        const { code } = await readJsonBody(req)
        const pending = session.pickup?.taobao?.pending
        const outcome = await taobaoPickup.completeSmsLogin(pending, code)
        if (outcome.status === 'select') {
          session.pickup = { ...(session.pickup || {}), taobao: { ...(session.pickup?.taobao || {}), pending: outcome.pending } }
          return done(200, { ok: true, needsAccountSelect: true, accounts: outcome.accounts })
        }
        if (outcome.status === 'risk') {
          return done(200, { ok: false, riskCheck: true, error: outcome.message })
        }
        session.pickup = { ...(session.pickup || {}), taobao: { cred: outcome.cred, pending: null } }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/select') {
        const { uniqId } = await readJsonBody(req)
        const pending = session.pickup?.taobao?.pending
        const outcome = await taobaoPickup.selectAccount(pending, uniqId)
        if (outcome.status === 'risk') {
          return done(200, { ok: false, riskCheck: true, error: outcome.message })
        }
        session.pickup = { ...(session.pickup || {}), taobao: { cred: outcome.cred, pending: null } }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/cookie') {
        const { cookie } = await readJsonBody(req)
        const cred = await taobaoPickup.verifyImportedCookie(cookie)
        session.pickup = { ...(session.pickup || {}), taobao: { cred, pending: null } }
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/logout') {
        if (session.pickup) session.pickup.taobao = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/taobao/packages') {
        const cred = session.pickup?.taobao?.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const items = await taobaoPickup.fetchPackages(cred)
        store.scheduleSave()
        return done(200, { ok: true, items })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/search') {
        const cred = session.pickup?.taobao?.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        const item = await taobaoPickup.searchWaybill(cred, trackingNo)
        store.scheduleSave()
        return done(200, { ok: true, item })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/taobao/detail') {
        const cred = session.pickup?.taobao?.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        const detail = await taobaoPickup.fetchDetail(cred, body)
        store.scheduleSave()
        return done(200, { ok: true, detail })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/taobao/identity') {
        const cred = session.pickup?.taobao?.cred
        if (!cred?.cookieHeader) return done(401, { ok: false, error: '请先登录淘宝账号', accounts: sessionSummary(session) })
        const kind = url.searchParams.get('kind') === 'cainiao' ? 'cainiao' : 'taobao'
        const identity = kind === 'cainiao'
          ? await taobaoPickup.fetchCainiaoOutbound(cred)
          : await taobaoPickup.fetchTaobaoIdentity(cred)
        store.scheduleSave()
        return done(200, { ok: true, identity })
      }

      // ---- 7b. 顺丰速运（MIMP 校园取件码 + 离线身份静态段 + 驿收发 YJY 运单轨迹） ----
      const ensureSf = () => {
        if (!session.pickup) session.pickup = {}
        if (!session.pickup.sf) session.pickup.sf = {}
        return session.pickup.sf
      }
      const hasSf = () => Boolean(session.pickup?.sf?.mimpCookieHeader || session.pickup?.sf?.yjyToken)
      if (req.method === 'POST' && pathname === '/api/pickup/sf/sms') {
        const { phone, captcha } = await readJsonBody(req)
        if (!/^1\d{10}$/.test(String(phone || '').trim())) return done(400, { ok: false, error: '请输入 11 位顺丰绑定手机号' })
        await sfPickup.sendSmsCode(ensureSf(), String(phone).trim(), captcha)
        return done(200, { ok: true })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/login') {
        const { phone, code } = await readJsonBody(req)
        const out = await sfPickup.loginByMobile(ensureSf(), String(phone || '').trim(), String(code || '').trim())
        store.scheduleSave()
        return done(200, {
          ok: true, accounts: sessionSummary(session),
          staticSeg: out?.staticSeg || null,
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/identity') {
        const st = session.pickup?.sf
        if (!st?.mimpCookieHeader) {
          if (st?.staticSeg) return done(200, { ok: true, staticSeg: st.staticSeg, mimpOnline: false })
          if (st?.yjyToken) {
            try {
              const out = await sfPickup.fetchYjyIdentity(st)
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
              if (err?.sessionExpired || err?.httpStatus === 401) throw err
              if (st?.staticSeg) return done(200, { ok: true, staticSeg: st.staticSeg, mimpOnline: false })
              throw err
            }
          }
          return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
        }
        const out = await sfPickup.refreshIdentity(st)
        store.scheduleSave()
        return done(200, { ok: true, ...out })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/yjy') {
        const { token } = await readJsonBody(req)
        await sfPickup.loginYjy(ensureSf(), token)
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/logout') {
        if (session.pickup) session.pickup.sf = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/sf/packages') {
        if (!hasSf()) return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
        const items = await sfPickup.fetchPackages(session.pickup.sf)
        store.scheduleSave()
        return done(200, {
          ok: true,
          items: Array.isArray(items) ? [...items] : (items || []),
          accounts: sessionSummary(session),
          ...(Array.isArray(items?.failedSources) && items.failedSources.length
            ? { failedSources: [...items.failedSources], channelStatus: items.channelStatus || undefined }
            : {}),
        })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/search') {
        if (!hasSf()) return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        const item = await sfPickup.searchWaybill(session.pickup.sf, String(trackingNo || '').trim())
        store.scheduleSave()
        return done(200, { ok: true, item: item || null })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/sf/detail') {
        if (!hasSf()) return done(401, { ok: false, error: '请先登录顺丰账号', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        const detail = await sfPickup.fetchDetail(session.pickup.sf, String(trackingNo || '').trim())
        store.scheduleSave()
        return done(200, { ok: true, detail })
      }

      // ---- 7c. 拼多多 / 多多驿站（扫码登录，不挤掉 App；短信登录故意不提供） ----
      const ensurePdd = () => {
        if (!session.pickup) session.pickup = {}
        if (!session.pickup.pdd) session.pickup.pdd = { cred: null, pendingQr: null }
        return session.pickup.pdd
      }
      const hasPdd = () => Boolean(session.pickup?.pdd?.cred?.token)
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/qr/start') {
        const res = await pddPickup.startQr(ensurePdd())
        return done(200, { ok: true, qrContent: res.qrContent, createdAt: res.createdAt, expireInSec: res.expireInSec || 120 })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/qr/poll') {
        if (!session.pickup?.pdd?.pendingQr) return done(200, { ok: true, status: 'expired' })
        const res = await pddPickup.pollQr(session.pickup.pdd)
        if (res.status === 'connected') {
          store.scheduleSave()
          return done(200, { ok: true, status: 'connected', accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, ...res })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/verify/sms') {
        const { code } = await readJsonBody(req)
        const res = await pddPickup.submitVerifySms(session.pickup?.pdd, String(code || '').trim())
        if (res?.connected || res?.status === 'connected') {
          store.scheduleSave()
          return done(200, { ok: true, connected: true, accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, ...res, connected: false })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/verify/finish') {
        const res = await pddPickup.retryOfficialVerify(session.pickup?.pdd)
        if (res?.connected) {
          store.scheduleSave()
          return done(200, { ok: true, connected: true, accounts: sessionSummary(session) })
        }
        return done(200, { ok: true, connected: false, officialUrl: res?.officialUrl })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/logout') {
        if (session.pickup) session.pickup.pdd = null
        store.scheduleSave()
        return done(200, { ok: true, accounts: sessionSummary(session) })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/pdd/packages') {
        if (!hasPdd()) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const items = await pddPickup.fetchPackages(session.pickup.pdd)
        return done(200, { ok: true, items: Array.isArray(items) ? items : [] })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/search') {
        if (!hasPdd()) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const { trackingNo } = await readJsonBody(req)
        const item = await pddPickup.searchWaybill(session.pickup.pdd, String(trackingNo || '').trim())
        return done(200, { ok: true, item: item || null })
      }
      if (req.method === 'POST' && pathname === '/api/pickup/pdd/detail') {
        if (!hasPdd()) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const body = await readJsonBody(req)
        const detail = await pddPickup.fetchDetail(session.pickup.pdd, body)
        return done(200, { ok: true, detail })
      }
      if (req.method === 'GET' && pathname === '/api/pickup/pdd/identity') {
        if (!hasPdd()) return done(401, { ok: false, error: '请先扫码登录拼多多', accounts: sessionSummary(session) })
        const identity = await pddPickup.fetchIdentity(session.pickup.pdd)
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
          store.scheduleSave()
        } else if (isStoredTaobaoSessionRoute && session.pickup?.taobao) {
          session.pickup.taobao.cred = null
          store.scheduleSave()
        } else if (pathname.startsWith('/api/pickup/sf/') && session.pickup?.sf) {
          if (pathname === '/api/pickup/sf/yjy' || err?.fromYjy) session.pickup.sf.yjyToken = undefined
          else session.pickup.sf.mimpCookieHeader = undefined
          store.scheduleSave()
        } else if (pathname.startsWith('/api/pickup/pdd/') && session.pickup?.pdd && !pathname.includes('/qr/')) {
          session.pickup.pdd.cred = null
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
