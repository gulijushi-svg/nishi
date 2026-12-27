// 拼多多 anti-content 生成器：Node 内置 vm 沙箱复用安卓同源 webpack 模块（8oxB + fbeZ）。
// 沙箱上下文在实例内只创建一次并复用（~40-60ms/次），不在每次调用重跑 77KB 模块代码。
import fs from 'node:fs'
import vm from 'node:vm'

const WX_UA =
  'Mozilla/5.0 (Linux; Android 12) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Version/4.0 Chrome/116.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.49'
const MDKD_URL = 'https://mdkd.pinduoduo.com/weixin/package'
const SERVER_TIME_URL = 'https://api.pinduoduo.com/api/server/_stm'

export async function fetchServerTime(fetchImpl = fetch) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  try {
    const res = await fetchImpl(SERVER_TIME_URL, {
      method: 'GET',
      signal: controller.signal,
      headers: { 'User-Agent': WX_UA },
    })
    const json = await res.json()
    const st = json?.server_time
    if (st !== undefined && st !== null && String(st).trim() !== '') return String(st)
  } catch {
    // 网络失败/超时回退本地时间
  } finally {
    clearTimeout(timer)
  }
  return String(Date.now())
}

function memoryStorage() {
  const map = new Map()
  return {
    getItem: k => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => { map.set(String(k), String(v)) },
    removeItem: k => { map.delete(String(k)) },
    clear: () => { map.clear() },
    key: i => [...map.keys()][i] ?? null,
    get length() { return map.size },
  }
}

export class PddAntiContent {
  constructor(opts = {}) {
    this.fetchImpl = opts.fetchImpl || globalThis.fetch
    this.shimSrc = fs.readFileSync(new URL('./vendor/pdd/module_8oxB.js', import.meta.url), 'utf8')
    const rawFbeZ = fs.readFileSync(new URL('./vendor/pdd/module_fbeZ.js', import.meta.url), 'utf8')
    this.fbeZSrc = rawFbeZ.trimStart().replace(/^fbeZ:/, '')
    this.context = null
    this.ready = null
  }

  ensureContext() {
    if (this.context) return this.context
    const sandbox = {
      location: {
        href: MDKD_URL,
        protocol: 'https:',
        host: 'mdkd.pinduoduo.com',
        hostname: 'mdkd.pinduoduo.com',
        pathname: '/weixin/package',
        search: '',
        origin: 'https://mdkd.pinduoduo.com',
      },
      navigator: {
        userAgent: WX_UA,
        appName: 'Netscape',
        appVersion: '5.0 (Linux; Android 12)',
        platform: 'Linux aarch64',
        language: 'zh-CN',
        languages: ['zh-CN'],
        cookieEnabled: true,
        hardwareConcurrency: 8,
      },
      screen: { width: 412, height: 915, availWidth: 412, availHeight: 875, colorDepth: 24, pixelDepth: 24 },
      history: { length: 1, pushState() {}, replaceState() {} },
      document: {
        cookie: '',
        referrer: '',
        title: '多多驿站',
        readyState: 'complete',
        createElement: () => ({ style: {}, getContext: () => null, setAttribute() {}, appendChild() {} }),
        getElementsByTagName: () => [],
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener() {},
        removeEventListener() {},
        body: { appendChild() {}, removeChild() {}, style: {} },
        documentElement: { style: {} },
      },
      localStorage: memoryStorage(),
      sessionStorage: memoryStorage(),
      addEventListener() {},
      removeEventListener() {},
      performance: { now: () => Date.now() % 100000, timing: {} },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
      queueMicrotask: typeof queueMicrotask === 'function' ? queueMicrotask : undefined,
      Buffer,
    }
    sandbox.window = sandbox
    sandbox.self = sandbox

    const context = vm.createContext(sandbox)
    const bootstrap = [
      'var registry = {};',
      'function req(key) {',
      '  if (registry[key]) return registry[key].exports;',
      '  var mod = registry[key] = { i: key, l: false, exports: {} };',
      '  if (key === "8oxB") {',
      `    new Function("e", "t", ${JSON.stringify(this.shimSrc)})(mod.exports, mod);`,
      '  } else {',
      `    var make = new Function("return (" + ${JSON.stringify(this.fbeZSrc)} + ")");`,
      '    make()(mod, mod.exports, req);',
      '  }',
      '  mod.l = true;',
      '  return mod.exports;',
      '}',
      'this.__PddAntiCtor = req("fbeZ");',
      'this.__runAnti = function(serverTime) {',
      '  return new this.__PddAntiCtor({ serverTime: String(serverTime) }).messagePackSync();',
      '};',
    ].join('\n')
    vm.runInContext(bootstrap, context, { filename: 'pdd-anti-bootstrap.js' })
    this.context = context
    return context
  }

  async generate(serverTime) {
    let st = serverTime
    if (st === undefined || st === null || st === '') {
      st = await fetchServerTime(this.fetchImpl)
    }
    const context = this.ensureContext()
    const value = await context.__runAnti(st)
    const out = String(value || '')
    if (!out || out.length <= 50) {
      throw new Error('anti-content 生成失败')
    }
    return out
  }
}

export { WX_UA as PDD_WX_UA }
