import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_MAX_SESSIONS = Math.max(256, Number(process.env.NISHI_MAX_SESSIONS || 5000))
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 天持久令牌，防掉登录
const RATE_WINDOW_MS = 60 * 1000
const RATE_MAX_REQ = Math.max(60, Number(process.env.NISHI_RATE_LIMIT || 180))

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function atomicWrite(filePath, content, mode = 0o600) {
  ensureDir(path.dirname(filePath))
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`
  fs.writeFileSync(tmp, content, { mode })
  fs.renameSync(tmp, filePath)
}

function dayKey(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000) // Asia/Shanghai
  return d.toISOString().slice(0, 10)
}

function detectPlatform(ua = '') {
  const s = String(ua)
  if (/iPhone|iPad|iPod/i.test(s)) return 'iOS'
  if (/Android/i.test(s)) return 'Android'
  if (/HarmonyOS|OpenHarmony/i.test(s)) return 'HarmonyOS'
  return 'Desktop'
}

function loadOrCreateSecret(filePath, envVal, bytes = 32) {
  if (envVal && envVal.length >= 16) {
    return crypto.createHash('sha256').update(envVal).digest()
  }
  try {
    const hex = fs.readFileSync(filePath, 'utf8').trim()
    if (/^[a-f0-9]{64}$/i.test(hex)) return Buffer.from(hex, 'hex')
  } catch { /* create fresh */ }
  const key = crypto.randomBytes(bytes)
  atomicWrite(filePath, key.toString('hex'), 0o600)
  return key
}

function loadOrCreateToken(filePath, envVal) {
  if (envVal && envVal.trim().length >= 8) return envVal.trim()
  try {
    const existing = fs.readFileSync(filePath, 'utf8').trim()
    if (existing.length >= 16) return existing
  } catch { /* generate */ }
  const tok = crypto.randomBytes(24).toString('base64url')
  atomicWrite(filePath, tok, 0o600)
  return tok
}

export class PersistentStore {
  constructor({ dataDir, sessionSecret, adminToken } = {}) {
    this.dataDir = dataDir || null
    this.masterKey = this.dataDir
      ? loadOrCreateSecret(path.join(this.dataDir, 'master.key'), sessionSecret)
      : crypto.createHash('sha256').update(sessionSecret || 'nishi-ephemeral-memory-key').digest()
    this.adminToken = this.dataDir
      ? loadOrCreateToken(path.join(this.dataDir, 'admin.token'), adminToken)
      : (adminToken || 'test-admin-token')
    this.salt = crypto.createHash('sha256').update(this.masterKey).update('telemetry').digest('hex').slice(0, 32)

    this.sessions = new Map()
    this.rateHits = new Map()
    this.saveTimer = null

    this.announcements = [
      {
        id: 'welcome-pwa-v2',
        title: '泥石 PWA 正式版已上线',
        summary: '支持教务课表/成绩/考试/空教室、学习通通知、电费、798 喝水、企鹅洗衣、PU 口袋与扫码。',
        content: '建议在 Safari（分享 → 添加到主屏幕）或 Chrome/Edge（安装应用）中添加到桌面，享受全屏原生体验与离线缓存。密码仅在登录瞬间经由本服务端转交学校官方接口认证，绝不保存任何账号密码。',
        level: 'success',
        version: 'v2.0',
        active: true,
        createdAt: Date.now(),
      },
    ]
    this.feedback = []
    this.telemetry = {
      dailyUsers: {}, // { 'YYYY-MM-DD': [hash, ...] }
      platforms: {},  // { 'iOS': count, ... }
      requests: [],   // [{ ts, ok, path }] rolling 24h
    }
    this.lastProbe = null

    if (this.dataDir) this.loadFromDisk()
  }

  encryptJson(obj) {
    const iv = crypto.randomBytes(12)
    const cipher = crypto.createCipheriv('aes-256-gcm', this.masterKey, iv)
    const plain = Buffer.from(JSON.stringify(obj), 'utf8')
    const enc = Buffer.concat([cipher.update(plain), cipher.final()])
    const tag = cipher.getAuthTag()
    return Buffer.concat([iv, tag, enc]).toString('base64')
  }

  decryptJson(b64) {
    const buf = Buffer.from(b64, 'base64')
    if (buf.length < 28) throw new Error('corrupt')
    const iv = buf.subarray(0, 12)
    const tag = buf.subarray(12, 28)
    const enc = buf.subarray(28)
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.masterKey, iv)
    decipher.setAuthTag(tag)
    const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
    return JSON.parse(plain)
  }

  loadFromDisk() {
    const readPlain = (name, fallback) => {
      try { return JSON.parse(fs.readFileSync(path.join(this.dataDir, name), 'utf8')) } catch { return fallback }
    }
    const ann = readPlain('announcements.json', null)
    if (Array.isArray(ann) && ann.length) this.announcements = ann
    const fb = readPlain('feedback.json', null)
    if (Array.isArray(fb)) this.feedback = fb
    const tel = readPlain('telemetry.json', null)
    if (tel && typeof tel === 'object') {
      this.telemetry = {
        dailyUsers: tel.dailyUsers || {},
        platforms: tel.platforms || {},
        requests: Array.isArray(tel.requests) ? tel.requests : [],
      }
    }
    try {
      const enc = fs.readFileSync(path.join(this.dataDir, 'sessions.enc'), 'utf8').trim()
      if (enc) {
        const rows = this.decryptJson(enc)
        const now = Date.now()
        if (Array.isArray(rows)) {
          for (const row of rows) {
            if (row?.id && now - (row.updatedAt || 0) <= SESSION_TTL_MS) {
              this.sessions.set(row.id, row)
            }
          }
        }
      }
    } catch { /* fresh session file */ }
  }

  scheduleSave() {
    if (!this.dataDir) return
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.flush(), 400)
    this.saveTimer.unref?.()
  }

  flush() {
    if (!this.dataDir) return
    try {
      const serialized = [...this.sessions.values()].map(s => ({
        id: s.id,
        updatedAt: s.updatedAt,
        platform: s.platform || 'Desktop',
        teaching: s.teaching ? {
          account: s.teaching.account,
          student: s.teaching.student || null,
          cookies: s.teaching.jar?.cookies || s.teaching.cookies || [],
        } : null,
        xuexitong: s.xuexitong ? {
          account: s.xuexitong.account,
          cookies: s.xuexitong.jar?.cookies || s.xuexitong.cookies || [],
        } : null,
        water: s.water ? {
          token: s.water.token,
          phone: s.water.phone,
          lastControlAttempt: s.water.lastControlAttempt || 0,
        } : null,
        wash: s.wash ? { token: s.wash.token, phone: s.wash.phone } : null,
        pocket: s.pocket ? {
          session: s.pocket.session || null,
          studentId: s.pocket.studentId || '',
          pendingChallenge: s.pocket.pendingChallenge || null,
        } : null,
        pickup: s.pickup ? {
          taobao: s.pickup.taobao ? {
            cred: s.pickup.taobao.cred || null,
          } : null,
          sf: s.pickup.sf ? {
            mimpCookieHeader: s.pickup.sf.mimpCookieHeader || '',
            staticSeg: s.pickup.sf.staticSeg || '',
            phone: s.pickup.sf.phone || '',
            yjyToken: s.pickup.sf.yjyToken || '',
            capturedAt: s.pickup.sf.capturedAt || 0,
          } : null,
          pdd: s.pickup.pdd ? {
            cred: s.pickup.pdd.cred || null,
            capturedAt: s.pickup.pdd.capturedAt || 0,
          } : null,
        } : null,
      }))
      atomicWrite(path.join(this.dataDir, 'sessions.enc'), this.encryptJson(serialized), 0o600)
      atomicWrite(path.join(this.dataDir, 'announcements.json'), JSON.stringify(this.announcements, null, 2), 0o600)
      atomicWrite(path.join(this.dataDir, 'feedback.json'), JSON.stringify(this.feedback, null, 2), 0o600)
      atomicWrite(path.join(this.dataDir, 'telemetry.json'), JSON.stringify(this.telemetry), 0o600)
    } catch { /* ignore transient fs errors */ }
  }

  pruneSessions(now = Date.now()) {
    for (const [id, entry] of this.sessions.entries()) {
      if (now - entry.updatedAt > SESSION_TTL_MS) this.sessions.delete(id)
    }
    while (this.sessions.size > DEFAULT_MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value
      if (oldest) this.sessions.delete(oldest)
      else break
    }
  }

  checkRateLimit(ip, now = Date.now()) {
    const key = String(ip || 'local')
    const arr = (this.rateHits.get(key) || []).filter(ts => now - ts < RATE_WINDOW_MS)
    if (arr.length >= RATE_MAX_REQ) return false
    arr.push(now)
    this.rateHits.set(key, arr)
    if (this.rateHits.size > 4000) {
      for (const [k, v] of this.rateHits.entries()) {
        if (!v.length || now - v[v.length - 1] >= RATE_WINDOW_MS) this.rateHits.delete(k)
      }
    }
    return true
  }

  recordActivity(sid, ua, pathname, ok, now = Date.now()) {
    const dk = dayKey(now)
    const anon = crypto.createHash('sha256').update(`${this.salt}:${sid}:${dk}`).digest('hex').slice(0, 16)
    if (!this.telemetry.dailyUsers[dk]) this.telemetry.dailyUsers[dk] = []
    if (!this.telemetry.dailyUsers[dk].includes(anon)) {
      this.telemetry.dailyUsers[dk].push(anon)
      const plat = detectPlatform(ua)
      this.telemetry.platforms[plat] = (this.telemetry.platforms[plat] || 0) + 1
    }
    // Keep last 45 days of DAU buckets
    const allDays = Object.keys(this.telemetry.dailyUsers).sort()
    while (allDays.length > 45) {
      delete this.telemetry.dailyUsers[allDays.shift()]
    }

    const cutoff = now - 24 * 3600 * 1000
    this.telemetry.requests.push({ ts: now, ok: Boolean(ok), path: pathname })
    if (this.telemetry.requests.length > 20_000) {
      this.telemetry.requests = this.telemetry.requests.filter(r => r.ts >= cutoff).slice(-15_000)
    }
    this.scheduleSave()
  }

  // ---- 公告 ----
  activeAnnouncements() {
    return this.announcements.filter(a => a.active).sort((a, b) => b.createdAt - a.createdAt)
  }

  upsertAnnouncement({ id, title, summary, content, level = 'info', version = '', active = true }) {
    const cleanTitle = String(title || '').trim()
    if (!cleanTitle) throw new Error('请填写公告标题')
    const item = {
      id: id || `ann-${Date.now().toString(36)}`,
      title: cleanTitle.slice(0, 80),
      summary: String(summary || '').trim().slice(0, 180),
      content: String(content || '').trim().slice(0, 2000),
      level: ['info', 'success', 'warn'].includes(level) ? level : 'info',
      version: String(version || '').trim().slice(0, 24),
      active: Boolean(active),
      createdAt: Date.now(),
    }
    const idx = this.announcements.findIndex(a => a.id === item.id)
    if (idx >= 0) this.announcements[idx] = { ...this.announcements[idx], ...item }
    else this.announcements.unshift(item)
    this.scheduleSave()
    return item
  }

  deleteAnnouncement(id) {
    this.announcements = this.announcements.filter(a => a.id !== id)
    this.scheduleSave()
  }

  // ---- 多轮反馈工单 ----
  listFeedbackForClient(sid) {
    const owner = crypto.createHash('sha256').update(`${this.salt}:fb:${sid}`).digest('hex').slice(0, 20)
    return this.feedback.filter(f => f.owner === owner).sort((a, b) => b.updatedAt - a.updatedAt)
  }

  createFeedback(sid, { category = '功能建议', message = '', contact = '', platform = '' }) {
    const text = String(message || '').trim()
    if (text.length < 2) throw new Error('请填写具体反馈内容')
    const owner = crypto.createHash('sha256').update(`${this.salt}:fb:${sid}`).digest('hex').slice(0, 20)
    const now = Date.now()
    const ticket = {
      id: `fb-${now.toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      owner,
      category: String(category || '功能建议').slice(0, 24),
      contact: String(contact || '').trim().slice(0, 64),
      platform: String(platform || ''),
      status: 'open',
      createdAt: now,
      updatedAt: now,
      messages: [{ role: 'user', text: text.slice(0, 1000), ts: now }],
    }
    this.feedback.unshift(ticket)
    if (this.feedback.length > 500) this.feedback = this.feedback.slice(0, 500)
    this.scheduleSave()
    return ticket
  }

  replyFeedback(id, { role, text, close = false, sid = '' }) {
    const ticket = this.feedback.find(f => f.id === id)
    if (!ticket) throw new Error('未找到该反馈工单')
    if (role === 'user') {
      const owner = crypto.createHash('sha256').update(`${this.salt}:fb:${sid}`).digest('hex').slice(0, 20)
      if (ticket.owner !== owner) throw new Error('无权回复该工单')
    }
    const clean = String(text || '').trim()
    if (clean) {
      ticket.messages.push({ role, text: clean.slice(0, 1000), ts: Date.now() })
    }
    ticket.status = close ? 'closed' : (role === 'admin' ? 'replied' : 'open')
    ticket.updatedAt = Date.now()
    this.scheduleSave()
    return ticket
  }

  // ---- 运营总览汇总 ----
  adminOverview(now = Date.now()) {
    this.pruneSessions(now)
    const today = dayKey(now)
    const dau = (this.telemetry.dailyUsers[today] || []).length

    const trend = []
    const set7 = new Set()
    const set30 = new Set()
    for (let i = 29; i >= 0; i--) {
      const dk = dayKey(now - i * 86_400_000)
      const list = this.telemetry.dailyUsers[dk] || []
      for (const h of list) {
        set30.add(h)
        if (i < 7) set7.add(h)
      }
      if (i < 14) trend.push({ date: dk.slice(5), count: list.length })
    }

    const cutoff24h = now - 24 * 3600 * 1000
    const req24h = this.telemetry.requests.filter(r => r.ts >= cutoff24h)
    const err24h = req24h.filter(r => !r.ok).length

    let teachingCount = 0
    let xxtCount = 0
    let serviceCount = 0
    for (const s of this.sessions.values()) {
      if (s.teaching) teachingCount += 1
      if (s.xuexitong) xxtCount += 1
      if (s.water || s.wash || s.pocket?.session?.lutToken) serviceCount += 1
    }

    return {
      dau,
      wau: set7.size,
      mau: set30.size,
      sessions: {
        total: this.sessions.size,
        teaching: teachingCount,
        xuexitong: xxtCount,
        services: serviceCount,
      },
      requests24h: req24h.length,
      errorRate: req24h.length ? Number(((err24h / req24h.length) * 100).toFixed(2)) : 0,
      openTickets: this.feedback.filter(f => f.status === 'open').length,
      totalTickets: this.feedback.length,
      activeAnnouncements: this.activeAnnouncements().length,
      trend,
      platforms: this.telemetry.platforms,
      lastProbe: this.lastProbe,
      announcements: this.announcements,
      feedback: this.feedback.slice(0, 60),
    }
  }
}

const UPSTREAMS = [
  { key: 'teaching', name: '郑州师范正方教务', url: 'https://jwgl.zznu.edu.cn/jwglxt/xtgl/login_slogin.html' },
  { key: 'xuexitong', name: '超星学习通认证', url: 'https://passport2.chaoxing.com/login' },
  { key: 'electricity', name: '完美校园宿舍电费', url: 'https://xqh5.17wanxiao.com/userwaterelecmini/index.html' },
  { key: 'water', name: '慧生活 798 喝水', url: 'https://i.ilife798.com/api/v1/captcha/?s=probe' },
  { key: 'wash', name: '企鹅校园洗衣', url: 'https://userapi.qiekj.com/' },
  { key: 'pocket', name: 'PU 口袋第二课堂', url: 'https://apis.pocketuni.net/uc/school/list' },
]

export async function probeUpstreams(fetchImpl = fetch, electricity) {
  const checkedAt = Date.now()
  const items = await Promise.all(UPSTREAMS.map(async u => {
    const t0 = Date.now()
    try {
      if (u.key === 'electricity' && electricity) {
        // 使用与 PWA 相同的只读查询验证整条线路，避免把 HTML 拦截页判为可用。
        const zones = await electricity.zones('')
        if (!zones.length) throw new Error('未返回校区列表')
        return { ...u, ok: true, status: 200, latencyMs: Date.now() - t0, error: '' }
      }
      const res = await fetchImpl(u.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) })
      const ok = res.status >= 200 && res.status < 500 && res.status !== 405
      return { ...u, ok, status: res.status, latencyMs: Date.now() - t0, error: '' }
    } catch (err) {
      return { ...u, ok: false, status: 0, latencyMs: Date.now() - t0, error: err?.message || '连接超时' }
    }
  }))
  return { checkedAt, items }
}
