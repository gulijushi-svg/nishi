import crypto from 'node:crypto'
import { CookieJar, extractSetCookies } from './sessions.mjs'
import { parseCourses, parseGrades } from '../import.js'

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
  const lhList = Array.isArray(xqjcJson?.lhList) ? xqjcJson.lhList : []
  for (const item of lhList) {
    const code = String(item?.JXLDM ?? '').trim()
    if (!code || seen.has(code)) continue
    seen.add(code)
    buildings.push({
      code,
      name: String(item?.JXLMC ?? code).trim(),
      campusId: String(item?.XQH_ID ?? '').trim(),
    })
  }
  const currentWeek = Number(qtlbJson?.DQZC) || null
  const currentDayOfWeek = Number(qtlbJson?.DQXQ) || null
  const totalWeeks = Array.isArray(qtlbJson?.nxqzcList) && qtlbJson.nxqzcList.length
    ? qtlbJson.nxqzcList.length : 18
  return { campuses: CAMPUSES, buildings, currentWeek, currentDayOfWeek, totalWeeks }
}

export function parseEmptyClassrooms(rawJson, { campusId = '', regularOnly = true, query = '' } = {}) {
  const items = Array.isArray(rawJson?.items) ? rawJson.items : []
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
    for (const req of attempts) {
      let res
      try {
        res = await this.send(req.path, { method: 'POST', form: req.form, referer: req.referer, xhr: true })
      } catch (err) {
        lastErr = err
        continue
      }
      if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
        throw new Error('教务登录已失效，请重新登录')
      }
      if (res.status < 200 || res.status >= 300) {
        lastErr = new Error(`课表接口返回异常（HTTP ${res.status}）`)
        continue
      }
      let raw
      try { raw = JSON.parse(res.text) } catch { continue }
      if (!raw || typeof raw !== 'object') continue
      const student = extractStudent(raw?.xsxx || raw?.data?.xsxx)
      let courses = []
      const list = raw.kbList || raw?.data?.kbList || raw?.kbxx || raw?.tmp_list
      if (Array.isArray(list) && list.length === 0) {
        courses = []
      } else {
        try { courses = parseCourses(raw) } catch { courses = [] }
      }
      lastValid = { courses, student, xnm: target.xnm, term: target.term }
      if (courses.length > 0) return lastValid
    }
    if (lastValid) return lastValid
    throw lastErr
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

    // 学期末教务下拉框常默认预选「下学期」（课程为空），因此优先按校历当前学期拉取，
    // 再回退首页预选学期与相邻学期，找到第一个有课程的学期立即返回。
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
    let lastErr = null
    for (const target of candidates) {
      try {
        const result = await this.queryScheduleTerm(target)
        if (result.courses.length > 0) return result
        if (!firstEmpty) firstEmpty = result
      } catch (err) {
        if (/登录已失效/.test(String(err?.message))) throw err
        lastErr = err
      }
    }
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

    for (const path of [GRADE_1, GRADE_2]) {
      const res = await this.send(path, { method: 'POST', form, referer: MENU_PATH, xhr: true })
      if (res.status === 401 || res.status === 901 || res.status === 902 || looksLikeLogin(res.text)) {
        throw new Error('教务登录已失效，请重新登录')
      }
      if (res.status < 200 || res.status >= 300) continue
      try {
        const raw = JSON.parse(res.text)
        const items = Array.isArray(raw?.items) ? raw.items : []
        if (!items.length) return { grades: [], xnm: target.xnm, term: target.term }
        return { grades: parseGrades(raw), xnm: target.xnm, term: target.term }
      } catch { /* try next endpoint */ }
    }
    throw new Error('未能读取教务成绩数据')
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
    const items = Array.isArray(json?.items) ? json.items : []
    const exams = items.map(o => ({
      course: String(o?.kcmc || o?.KCMC || '').trim(),
      time: String(o?.kssj || o?.KSSJ || '').trim(),
      place: String(o?.cdmc || o?.CDMC || '').trim(),
      campus: String(o?.cdxqmc || o?.xqmc || '').trim(),
      seat: String(o?.zwh || o?.ZWH || '').trim(),
      examName: String(o?.ksmc || o?.KSMC || '').trim(),
    })).filter(it => it.course)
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
    const qtlbRes = await this.send(ROOM_QTLB, {
      method: 'POST',
      form: { xnm: String(t.xnm), xqm: String(t.xqm), xqh_id: campusId },
      referer: ROOM_PAGE,
      xhr: true,
    })
    let xqjcJson = null
    let qtlbJson = null
    try { xqjcJson = JSON.parse(xqjcRes.text) } catch { /* ignore */ }
    try { qtlbJson = JSON.parse(qtlbRes.text) } catch { /* ignore */ }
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
    const groups = parseEmptyClassrooms(json, { campusId, regularOnly, query })
    const totalRooms = groups.reduce((sum, g) => sum + g.count, 0)
    return { groups, totalRooms, week: wk, weekday: wd, periods: pList.length ? pList : [1] }
  }
}
