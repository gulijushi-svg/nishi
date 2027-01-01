import crypto from 'node:crypto'
import { CookieJar, extractSetCookies } from './sessions.mjs'
import { parseCourses, parseGrades } from '../import.js'
import { defaultTerm, defaultTermStart } from '../calendar.js'

export const TEACHING_ORIGIN = 'https://jwgl.zznu.edu.cn'
const LOGIN_PATH = '/jwglxt/xtgl/login_slogin.html'
const KEY_PATH = '/jwglxt/xtgl/login_getPublicKey.html'
const MENU_PATH = '/jwglxt/xtgl/index_initMenu.html'
const SCHEDULE_INDEX = '/jwglxt/kbcx/xskbcx_cxXskbcxIndex.html?gnmkdm=N2151&layout=default'
const SCHEDULE_GRKB = '/jwglxt/kbcx/xskbcx_cxXsgrkb.html?gnmkdm=N2151'
const SCHEDULE_KB = '/jwglxt/kbcx/xskbcx_cxXsKb.html?gnmkdm=N2151'
const GRADE_1 = '/jwglxt/cjcx/cjcx_cxXsgrcj.html?doType=query&gnmkdm=N305005'
const GRADE_2 = '/jwglxt/cjcx/cjcx_cxDgXscj.html?doType=query&gnmkdm=N305005'
const EXAM_PATH = '/jwglxt/kwgl/kscx_cxXsksxxIndex.html?doType=query&gnmkdm=N358105'
const ROOM_PAGE = '/jwglxt/cdjy/cdjy_cxKxcdlb.html?gnmkdm=N2155&layout=default'
const ROOM_XQJC = '/jwglxt/cdjy/cdjy_cxXqjc.html'
const ROOM_QTLB = '/jwglxt/cdjy/cdjy_cxQtlb.html?gnmkdm=N2155'
const ROOM_QUERY = '/jwglxt/cdjy/cdjy_cxKxcdlb.html?doType=query&gnmkdm=N2155'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const CAMPUSES = [
  { id: '', name: '全部校区' },
  { id: '2', name: '东校区' },
  { id: '1', name: '西校区' },
]

function b64ToUnsignedB64Url(b64) {
  let buf = Buffer.from(b64, 'base64')
  while (buf.length > 1 && buf[0] === 0) buf = buf.subarray(1)
  return buf.toString('base64url')
}

export function rsaEncryptPassword(password, modulusB64, exponentB64) {
  const pubKey = crypto.createPublicKey({
    key: {
      kty: 'RSA',
      n: b64ToUnsignedB64Url(modulusB64),
      e: b64ToUnsignedB64Url(exponentB64),
    },
    format: 'jwk',
  })
  const cipher = crypto.publicEncrypt(
    { key: pubKey, padding: crypto.constants.RSA_PKCS1_PADDING },
    Buffer.from(password, 'utf8'),
  )
  return cipher.toString('base64')
}

function hiddenInput(html, name) {
  const re = new RegExp(`<input\\b[^>]*\\b(?:name|id)=["']${name}["'][^>]*>`, 'i')
  const tag = re.exec(html)?.[0]
  if (!tag) return null
  const val = /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*))/i.exec(tag)
  return val ? (val[1] ?? val[2] ?? val[3] ?? '') : ''
}

function tipsText(html) {
  const m = /<p\b[^>]*\bid=["']tips["'][^>]*>([\s\S]*?)<\/p>/i.exec(html)
  return m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : ''
}

function looksLikeLogin(html) {
  return (html.includes('login_slogin') && html.includes('csrftoken'))
    || (html.includes('用户登录') && html.includes('csrftoken'))
}

export function currentSchoolTerm(now = new Date()) {
  // 校历按北京时间（Asia/Shanghai）判断，避免境外服务器 UTC 时区跨月误差。
  const sh = new Date(now.getTime() + 8 * 3600 * 1000)
  const year = sh.getUTCFullYear()
  const month = sh.getUTCMonth() + 1
  if (month >= 9) return { xnm: year, term: 1, xqm: 3 }
  if (month >= 3) return { xnm: year - 1, term: 2, xqm: 12 }
  return { xnm: year - 1, term: 1, xqm: 3 }
}

export function termToXqm(term) {
  const n = Number(term)
  if (n === 2 || n === 12) return 12
  if (n === 3 || n === 16) return 16
  return 3
}

// Expose term metadata for manual synchronization and login backfill. The
// portal does not return real calendar dates, so these values are estimates
// derived from the established calendar anchors and the highest scheduled
// week. `termMetadataEstimated` tells the client to keep a same-term user
// calendar instead of treating the estimates as an explicit school calendar.
function scheduleTermMetadata(target, courses) {
  const defaultWeeks = defaultTerm().weekCount
  const maxWeek = (Array.isArray(courses) ? courses : []).reduce(
    (max, course) => (Array.isArray(course?.weeks) ? course.weeks : []).reduce(
      (inner, week) => Math.max(inner, Number(week) || 0), max,
    ),
    0,
  )
  return {
    termStart: defaultTermStart({ xnm: target.xnm, term: target.term }),
    weekCount: Math.min(30, Math.max(defaultWeeks, maxWeek)),
    termMetadataEstimated: true,
  }
}

function parseSelectedTerm(html) {
  const pick = id => {
    const sel = new RegExp(`<select\\b[^>]*\\bid=["']${id}["'][^>]*>([\\s\\S]*?)<\\/select>`, 'i').exec(html)?.[1] || ''
    const opt = /<option\b[^>]*\bselected\b[^>]*\bvalue=["']([^"']+)["']/i.exec(sel)
      || /<option\b[^>]*\bvalue=["']([^"']+)["'][^>]*\bselected\b/i.exec(sel)
    return opt?.[1]?.trim() || ''
  }
  const year = Number(pick('xnm').match(/\d{4}/)?.[0] || 0)
  const xqmRaw = pick('xqm')
  const term = xqmRaw === '12' ? 2 : xqmRaw === '16' ? 3 : xqmRaw === '3' ? 1 : 0
  return year >= 2000 && term ? { xnm: year, term, xqm: termToXqm(term) } : null
}

function extractStudent(xsxx) {
  if (!xsxx || typeof xsxx !== 'object') return null
  const first = keys => {
    for (const k of keys) {
      const v = xsxx[k]
      if (v !== undefined && v !== null && String(v).trim() && String(v).trim() !== 'null') {
        return String(v).trim()
      }
    }
    return ''
  }
  const id = first(['XH_ID', 'XH', 'xh_id', 'xh'])
  const name = first(['XM', 'xm', 'name'])
  if (!id && !name) return null
  return {
    id,
    name,
    major: first(['ZYMCM', 'ZYMC', 'zymc']),
    className: first(['BJMC', 'bjmc']),
    department: first(['JGMC', 'YXMC', 'jgmc']),
    grade: first(['NJDM_ID', 'NJMC', 'njdm_id']),
  }
}

export function parseClassroomMeta(xqjcJson, qtlbJson) {
  const buildings = []
  const seen = new Set()
  const lhList = firstArrayField(xqjcJson, ['lhList']) || []
  for (const item of lhList) {
    const code = String(item?.JXLDM ?? item?.jxldm ?? item?.code ?? '').trim()
    if (!code || seen.has(code)) continue
    seen.add(code)
    buildings.push({
      code,
      name: String(item?.JXLMC ?? item?.jxlmc ?? code).trim(),
      campusId: String(item?.XQH_ID ?? item?.xqh_id ?? '').trim(),
    })
  }
  const qtlbRoots = [qtlbJson, qtlbJson?.data].filter(isRecord)
  const field = key => {
    for (const root of qtlbRoots) {
      if (root[key] !== undefined) return root[key]
    }
    return undefined
  }
  const currentWeek = Number(field('DQZC')) || null
  const currentDayOfWeek = Number(field('DQXQ')) || null
  const nxqzcList = firstArrayField(qtlbJson, ['nxqzcList']) || []
  const totalWeeks = nxqzcList.length || 18
  return { campuses: CAMPUSES, buildings, currentWeek, currentDayOfWeek, totalWeeks }
}

export function parseEmptyClassrooms(rawJson, { campusId = '', regularOnly = true, query = '' } = {}) {
  const items = firstArrayField(rawJson, ['items', 'rows', 'list']) || []
  const q = query.trim().toLowerCase()
  const rooms = []
  for (const o of items) {
    const name = String(o?.cdmc ?? '').trim()
    const code = String(o?.cdbh ?? '').trim()
    if (!name && !code) continue
    const cid = String(o?.xqh_id ?? '').trim()
    const campusName = String(o?.xqmc ?? '').trim() || (cid === '1' ? '西校区' : cid === '2' ? '东校区' : '')
    const category = String(o?.cdlbmc ?? '').trim()
    const buildingCode = String(o?.lh ?? '').trim()
    const buildingName = String(o?.jxlmc ?? buildingCode ?? '其他楼栋').trim()
    const isRegular = !/实验|机房|琴房|画室|体操|操场|体育|舞蹈|微格|语音|实训|会议|报告厅/.test(category + name)
    if (campusId && cid !== campusId) continue
    if (regularOnly && !isRegular) continue
    if (q && !`${name} ${code} ${buildingName} ${category}`.toLowerCase().includes(q)) continue
    rooms.push({
      id: String(o?.cd_id ?? code ?? name),
      code,
      name: name || code,
      buildingCode,
      buildingName,
      campusId: cid,
      campusName,
      category,
      seats: Number(o?.zws) || 0,
      floor: String(o?.lch ?? '').trim(),
      borrowable: String(o?.sfkjy ?? '').trim() === '是',
    })
  }

  const byBuilding = new Map()
  for (const room of rooms) {
    const key = `${room.campusId}|${room.buildingCode || room.buildingName}`
    if (!byBuilding.has(key)) {
      byBuilding.set(key, {
        buildingCode: room.buildingCode,
        buildingName: room.buildingName,
        campusId: room.campusId,
        campusName: room.campusName,
        rooms: [],
      })
    }
    byBuilding.get(key).rooms.push(room)
  }

  return [...byBuilding.values()]
    .map(group => ({
      ...group,
      count: group.rooms.length,
      rooms: group.rooms.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true })),
    }))
    .sort((a, b) => b.count - a.count || a.buildingName.localeCompare(b.buildingName, 'zh-CN'))
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isBusinessFailure(raw) {
  if (!isRecord(raw)) return false
  return [raw, raw.data]
    .filter(isRecord)
    .some(source => source.success === false || source.status === false || source.ok === false)
}

// Find an explicit array in common Zhengfang response envelopes. `null` means
// the payload was not recognized (error), while `[]` is a valid empty result.
function firstArrayField(raw, fields) {
  if (Array.isArray(raw)) return raw
  if (!isRecord(raw)) return null
  for (const source of [raw, raw.data]) {
    if (Array.isArray(source)) return source
    if (!isRecord(source)) continue
    for (const field of fields) {
      if (Array.isArray(source[field])) return source[field]
    }
  }
  return null
}

function hasReadableClassroomRow(item) {
  if (!isRecord(item)) return false
  return Boolean(String(item.cdmc ?? '').trim() || String(item.cdbh ?? '').trim())
}

export class TeachingClient {
  constructor(fetchImpl = fetch, jar = new CookieJar()) {
    this.fetch = fetchImpl
    this.jar = jar
  }

  async send(path, { method = 'GET', form = null, referer = '', xhr = false } = {}) {
    const url = path.startsWith('http') ? path : TEACHING_ORIGIN + path
    const headers = {
      'User-Agent': UA,
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Accept: xhr ? 'application/json, text/javascript, */*; q=0.01' : 'text/html,application/xhtml+xml,*/*;q=0.8',
    }
    const cookie = this.jar.header(url)
    if (cookie) headers.Cookie = cookie
    if (referer) headers.Referer = referer.startsWith('http') ? referer : TEACHING_ORIGIN + referer
    if (xhr) headers['X-Requested-With'] = 'XMLHttpRequest'
    let body
    if (form !== null) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
      body = typeof form === 'string' ? form : new URLSearchParams(form).toString()
    }
    let res
    try {
      res = await this.fetch(url, { method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(20_000) })
    } catch {
      throw new Error('连接郑州师范学院教务系统超时或网络不可用')
    }
    this.jar.absorb(extractSetCookies(res.headers), url)
    const text = await res.text()
    return { status: res.status, text, location: res.headers.get('location') || '' }
  }

  async login(account, password) {
    const user = String(account ?? '').trim()
    const pass = String(password ?? '')
    if (!/^[A-Za-z0-9._-]{4,32}$/.test(user) || !pass) {
      throw new Error('请输入正确的学号和密码')
    }

    const page = await this.send(LOGIN_PATH)
    if (page.status < 200 || page.status >= 300) throw new Error(`教务登录页暂时不可用（HTTP ${page.status}）`)
    const csrf = hiddenInput(page.text, 'csrftoken')
    if (!csrf) throw new Error('未能读取教务登录表单，可能正在维护或启用了统一身份认证')
    const needCaptcha = (hiddenInput(page.text, 'dlsfbxyzm') || '0').trim()
    if ((needCaptcha !== '' && needCaptcha !== '0') || /name=["']yzm["']/i.test(page.text)) {
      throw new Error('教务系统当前要求验证码，请先在官方网页登录确认后再试')
    }

    const mmsfjm = (hiddenInput(page.text, 'mmsfjm') || '').trim()
    const duplicateMm = /id=["']hidMm["']/i.test(page.text)
    let encrypted = pass
    if (mmsfjm !== '0') {
      const keyRes = await this.send(`${KEY_PATH}?time=${Date.now()}`, { referer: LOGIN_PATH, xhr: true })
      if (keyRes.status < 200 || keyRes.status >= 300) throw new Error('未能读取教务登录公钥')
      let keyJson
      try { keyJson = JSON.parse(keyRes.text) } catch { throw new Error('教务公钥返回格式异常') }
      if (!keyJson?.modulus || !keyJson?.exponent) throw new Error('教务公钥字段缺失')
      encrypted = rsaEncryptPassword(pass, keyJson.modulus, keyJson.exponent)
    }

    const pairs = [
      ['csrftoken', csrf],
      ['language', 'zh_CN'],
      ['ydType', ''],
      ['yhm', user],
      ['mm', encrypted],
    ]
    if (duplicateMm) pairs.push(['mm', encrypted])

    const loginRes = await this.send(`${LOGIN_PATH}?time=${Date.now()}`, {
      method: 'POST',
      form: pairs,
      referer: LOGIN_PATH,
    })

    if (loginRes.status >= 200 && loginRes.status < 300) {
      const tip = tipsText(loginRes.text)
      if (/锁定|最大登录失败/.test(tip)) throw new Error('教务账号已被临时锁定，请稍后再试')
      if (/用户名|密码|不存在|错误/.test(tip)) throw new Error('学号或教务密码不正确')
      if (looksLikeLogin(loginRes.text)) throw new Error(tip || '教务登录未通过，请核对学号和密码')
    } else if (loginRes.status < 300 || loginRes.status >= 400) {
      throw new Error(`教务登录请求失败（HTTP ${loginRes.status}）`)
    }

    const menu = await this.send(MENU_PATH, { referer: LOGIN_PATH })
    if (menu.status >= 300 || looksLikeLogin(menu.text)) {
      throw new Error('教务登录会话验证未通过，请检查学号和密码')
    }
    return { account: user }
  }

  async queryScheduleTerm(target) {
    const attempts = [
      { path: SCHEDULE_GRKB, form: `xnm=${target.xnm}&xqm=${target.xqm}&kzlx=ck&xsdm=&kclbdm=&kclxdm=`, referer: SCHEDULE_INDEX },
      { path: SCHEDULE_KB, form: `xnm=${target.xnm}&xqm=${target.xqm}`, referer: SCHEDULE_INDEX },
    ]
    let lastErr = new Error('未读取到该学期课表')
    let lastValid = null
    let corruptBeforeEmpty = false
    for (const req of attempts) {
      let res
      try {
        res = await this.send(req.path, { method: 'POST', form: req.form, referer: req.referer, xhr: true })
      } catch (err) {
        if (!lastValid) corruptBeforeEmpty = true
        lastErr = err
        continue
      }
      if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
        throw new Error('教务登录已失效，请重新登录')
      }
      if (res.status < 200 || res.status >= 300) {
        if (!lastValid) corruptBeforeEmpty = true
        lastErr = new Error(`课表接口返回异常（HTTP ${res.status}）`)
        continue
      }
      let raw
      try { raw = JSON.parse(res.text) } catch {
        if (!lastValid) corruptBeforeEmpty = true
        lastErr = new Error('教务课表数据读取失败，请稍后重试')
        continue
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || isBusinessFailure(raw)) {
        if (!lastValid) corruptBeforeEmpty = true
        lastErr = new Error('教务课表数据读取失败，请稍后重试')
        continue
      }
      const student = extractStudent(raw?.xsxx || raw?.data?.xsxx)
      let courses = []
      const list = firstArrayField(raw, ['kbList', 'kbxx', 'tmp_list'])
      if (list === null) {
        if (!lastValid) corruptBeforeEmpty = true
        lastErr = new Error('教务课表数据读取失败，请稍后重试')
        continue
      }
      if (list.length > 0) {
        try { courses = parseCourses(raw) } catch {
          if (!lastValid) corruptBeforeEmpty = true
          lastErr = new Error('教务课表数据无法识别，请稍后重试')
          continue
        }
        if (!courses.length) {
          if (!lastValid) corruptBeforeEmpty = true
          lastErr = new Error('教务课表数据无法识别，请稍后重试')
          continue
        }
      }
      lastValid = {
        courses, student, xnm: target.xnm, term: target.term,
        ...scheduleTermMetadata(target, courses),
      }
      if (courses.length > 0) return lastValid
    }
    if (lastValid && lastValid.courses.length === 0 && corruptBeforeEmpty) {
      throw lastErr || new Error('教务课表数据读取失败，请稍后重试')
    }
    if (lastValid) return lastValid
    throw lastErr || new Error('教务课表数据读取失败，请稍后重试')
  }

  async fetchSchedule({ xnm, term } = {}) {
    // 手动指定学期：只查询用户选择的学期，空学期返回 courses: []，不抛错也不串改其他学期。
    if (xnm && term && [1, 2, 3].includes(Number(term))) {
      return this.queryScheduleTerm({ xnm: Number(xnm), term: Number(term), xqm: termToXqm(term) })
    }

    const auto = currentSchoolTerm()
    let discovered = null
    try {
      const idxPage = await this.send(SCHEDULE_INDEX, { referer: MENU_PATH })
      if (idxPage.status === 200 && !looksLikeLogin(idxPage.text)) {
        discovered = parseSelectedTerm(idxPage.text)
      }
    } catch { /* 首页不可达时仍按校历学期拉取 */ }

    // 学期末教务下拉框常默认预选「下学期」（课程为空），因此优先按校历当前学期拉取。
    // 当前学期必须显式成功（含显式空课表）；当前学期失败时不得回退到相邻学期，
    // 避免把上一学年的课表当成当前课表。仅当前学期明确为空时，才继续检查首页
    // 预选学期与相邻学期是否能找到真实课程。
    const rawCandidates = [
      auto,
      discovered,
      { xnm: auto.xnm, term: 3, xqm: 16 },
      { xnm: auto.xnm - 1, term: 1, xqm: 3 },
      { xnm: auto.xnm - 1, term: 2, xqm: 12 },
    ]
    const seen = new Set()
    const candidates = []
    for (const c of rawCandidates) {
      if (!c || !Number.isInteger(c.xnm) || c.xnm < 2000 || c.xnm > 2099) continue
      const key = `${c.xnm}:${c.xqm}`
      if (seen.has(key)) continue
      seen.add(key)
      candidates.push(c)
    }

    let firstEmpty = null
    let currentEmpty = null
    let lastErr = null
    for (const target of candidates) {
      const isCurrent = target.xnm === auto.xnm && target.xqm === auto.xqm
      try {
        const result = await this.queryScheduleTerm(target)
        if (result.courses.length > 0) return result
        if (isCurrent) currentEmpty = result
        if (!firstEmpty) firstEmpty = result
      } catch (err) {
        if (/登录已失效/.test(String(err?.message))) throw err
        if (isCurrent) throw err
        lastErr = err
      }
    }
    // The current school term must succeed explicitly (including an explicit
    // empty timetable). Only after that may empty results from other candidates
    // be replaced by non-empty fallback courses above.
    if (currentEmpty) return { ...currentEmpty, xnm: auto.xnm, term: auto.term }
    if (firstEmpty) return { ...firstEmpty, xnm: auto.xnm, term: auto.term }
    throw lastErr || new Error('未读取到本学期课表，请稍后重试')
  }

  async fetchGrades({ xnm, term } = {}) {
    const target = xnm && term
      ? { xnm: Number(xnm), term: Number(term), xqm: termToXqm(term) }
      : { xnm: '', term: '', xqm: '' }
    const form = new URLSearchParams({
      xnm: String(target.xnm),
      xqm: String(target.xqm),
      _search: 'false',
      nd: String(Date.now()),
      'queryModel.showCount': '500',
      'queryModel.currentPage': '1',
      'queryModel.sortName': '',
      'queryModel.sortOrder': 'asc',
      time: '0',
    }).toString()

    let firstEmpty = null
    let corruptBeforeEmpty = false
    let lastErr = null
    for (const path of [GRADE_1, GRADE_2]) {
      let res
      try {
        res = await this.send(path, { method: 'POST', form, referer: MENU_PATH, xhr: true })
      } catch (err) {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = err
        continue
      }
      if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
        throw new Error('教务登录已失效，请重新登录')
      }
      if (res.status < 200 || res.status >= 300) {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = new Error('教务成绩数据读取失败，请稍后重试')
        continue
      }
      let raw
      try {
        raw = JSON.parse(res.text)
      } catch {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = new Error('教务成绩数据读取失败，请稍后重试')
        continue
      }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw) || isBusinessFailure(raw)) {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = new Error('教务成绩数据读取失败，请稍后重试')
        continue
      }
      const items = firstArrayField(raw, ['items', 'grades', 'records', 'list'])
      if (items === null) {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = new Error('教务成绩数据读取失败，请稍后重试')
        continue
      }
      if (items.length === 0) {
        if (!firstEmpty) firstEmpty = { grades: [], xnm: target.xnm, term: target.term }
        continue
      }
      try {
        return { grades: parseGrades(raw), xnm: target.xnm, term: target.term }
      } catch {
        if (!firstEmpty) corruptBeforeEmpty = true
        lastErr = new Error('教务成绩数据无法识别，请稍后重试')
      }
    }
    if (firstEmpty && corruptBeforeEmpty) {
      throw lastErr || new Error('教务成绩数据读取失败，请稍后重试')
    }
    if (firstEmpty) return firstEmpty
    throw lastErr || new Error('未能读取教务成绩数据')
  }

  async fetchExams({ xnm, term } = {}) {
    const target = xnm && term
      ? { xnm: Number(xnm), term: Number(term), xqm: termToXqm(term) }
      : currentSchoolTerm()
    const form = new URLSearchParams({
      xnm: String(target.xnm),
      xqm: String(target.xqm),
      _search: 'false',
      nd: String(Date.now()),
      'queryModel.showCount': '200',
      'queryModel.currentPage': '1',
      'queryModel.sortName': '',
      'queryModel.sortOrder': 'asc',
      time: '0',
    }).toString()
    const res = await this.send(EXAM_PATH, { method: 'POST', form, referer: MENU_PATH, xhr: true })
    if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
      throw new Error('教务登录已失效，请重新登录')
    }
    if (res.status < 200 || res.status >= 300) throw new Error(`考试信息查询失败（HTTP ${res.status}）`)
    let json
    try { json = JSON.parse(res.text) } catch { throw new Error('考试接口返回格式异常') }
    if (!json || typeof json !== 'object' || Array.isArray(json) || isBusinessFailure(json)) {
      throw new Error('教务考试数据读取失败，请稍后重试')
    }
    const items = firstArrayField(json, ['items', 'rows', 'list'])
    if (items === null) throw new Error('教务考试数据读取失败，请稍后重试')
    const exams = items.map(o => ({
      course: String(o?.kcmc || o?.KCMC || '').trim(),
      time: String(o?.kssj || o?.KSSJ || '').trim(),
      place: String(o?.cdmc || o?.CDMC || '').trim(),
      campus: String(o?.cdxqmc || o?.xqmc || '').trim(),
      seat: String(o?.zwh || o?.ZWH || '').trim(),
      examName: String(o?.ksmc || o?.KSMC || '').trim(),
    })).filter(it => it.course)
    if (exams.length !== items.length) {
      throw new Error('教务考试数据不完整，请稍后重试')
    }
    return { exams, xnm: target.xnm, term: target.term }
  }

  async keepAlive() {
    const res = await this.send(MENU_PATH, { referer: LOGIN_PATH })
    return res.status >= 200 && res.status < 300 && !looksLikeLogin(res.text)
  }

  async fetchClassroomMeta({ xnm, term, campusId = '' } = {}) {
    const t = xnm && term
      ? { xnm: Number(xnm), xqm: termToXqm(term) }
      : currentSchoolTerm()
    const xqjcRes = await this.send(
      `${ROOM_XQJC}?gnmkdm=N2155&xqh_id=${encodeURIComponent(campusId)}&xnm=${t.xnm}&xqm=${t.xqm}`,
      { referer: ROOM_PAGE, xhr: true },
    )
    if (xqjcRes.status === 401 || xqjcRes.status === 901 || looksLikeLogin(xqjcRes.text)) {
      throw new Error('教务登录已失效，请重新登录')
    }
    if (xqjcRes.status < 200 || xqjcRes.status >= 300) {
      throw new Error(`空教室元数据查询失败（HTTP ${xqjcRes.status}）`)
    }
    const qtlbRes = await this.send(ROOM_QTLB, {
      method: 'POST',
      form: { xnm: String(t.xnm), xqm: String(t.xqm), xqh_id: campusId },
      referer: ROOM_PAGE,
      xhr: true,
    })
    if (qtlbRes.status === 401 || qtlbRes.status === 901 || looksLikeLogin(qtlbRes.text)) {
      throw new Error('教务登录已失效，请重新登录')
    }
    if (qtlbRes.status < 200 || qtlbRes.status >= 300) {
      throw new Error(`空教室元数据查询失败（HTTP ${qtlbRes.status}）`)
    }
    let xqjcJson = null
    let qtlbJson = null
    try { xqjcJson = JSON.parse(xqjcRes.text) } catch { /* ignore */ }
    try { qtlbJson = JSON.parse(qtlbRes.text) } catch { /* ignore */ }
    if (!isRecord(xqjcJson) || !isRecord(qtlbJson) || isBusinessFailure(xqjcJson) || isBusinessFailure(qtlbJson)) {
      throw new Error('空教室元数据读取失败，请稍后重试')
    }
    const lhList = firstArrayField(xqjcJson, ['lhList'])
    const qtlbRoots = [qtlbJson, qtlbJson.data].filter(isRecord)
    const hasTermFields = qtlbRoots.some(root => ['DQZC', 'DQXQ', 'nxqzcList'].some(key => key in root))
    if (lhList === null || !hasTermFields) {
      throw new Error('空教室元数据读取失败，请稍后重试')
    }
    const readableBuilding = lhList.some(item => (
      isRecord(item) && Boolean(String(item.JXLDM ?? item.jxldm ?? item.code ?? '').trim())
    ))
    if (lhList.length > 0 && !readableBuilding) {
      throw new Error('空教室元数据无法识别，请稍后重试')
    }
    return parseClassroomMeta(xqjcJson, qtlbJson)
  }

  async queryEmptyClassrooms({ xnm, term, campusId = '', building = '', week = 1, weekday = 1, periods = [1, 2], regularOnly = true, query = '' } = {}) {
    const t = xnm && term
      ? { xnm: Number(xnm), xqm: termToXqm(term) }
      : currentSchoolTerm()
    const wk = Math.max(1, Math.min(30, Number(week) || 1))
    const wd = Math.max(1, Math.min(7, Number(weekday) || 1))
    const pList = (Array.isArray(periods) ? periods : [periods]).map(Number).filter(n => n >= 1 && n <= 13)
    const jcdMask = pList.length ? pList.reduce((acc, p) => acc | (1 << (p - 1)), 0) : 1

    const form = {
      fwzt: 'cx',
      xqh_id: campusId,
      xnm: String(t.xnm),
      xqm: String(t.xqm),
      cdlb_id: '',
      cdejlb_id: '',
      qszws: '',
      jszws: '',
      cdmc: '',
      lh: building,
      jyfs: '0',
      cdjylx: '',
      zcd: String(1 << (wk - 1)),
      xqj: String(wd),
      jcd: String(jcdMask),
      _search: 'false',
      nd: String(Date.now()),
      'queryModel.showCount': '5000',
      'queryModel.currentPage': '1',
      'queryModel.sortName': 'cdbh',
      'queryModel.sortOrder': 'asc',
      time: '1',
    }
    const res = await this.send(ROOM_QUERY, { method: 'POST', form, referer: ROOM_PAGE, xhr: true })
    if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
      throw new Error('教务登录已失效，请重新登录')
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`空教室查询失败（HTTP ${res.status}）`)
    }
    let json
    try { json = JSON.parse(res.text) } catch { throw new Error('空教室接口返回格式异常') }
    if (!json || typeof json !== 'object' || Array.isArray(json) || isBusinessFailure(json)) {
      throw new Error('空教室查询返回格式异常')
    }
    const items = firstArrayField(json, ['items', 'rows', 'list'])
    if (items === null) {
      throw new Error('空教室查询返回格式异常')
    }
    if (items.length > 0 && !items.some(hasReadableClassroomRow)) {
      throw new Error('空教室查询返回数据无法识别，请稍后重试')
    }
    const groups = parseEmptyClassrooms(json, { campusId, regularOnly, query })
    const totalRooms = groups.reduce((sum, g) => sum + g.count, 0)
    return { groups, totalRooms, week: wk, weekday: wd, periods: pList.length ? pList : [1] }
  }
}
