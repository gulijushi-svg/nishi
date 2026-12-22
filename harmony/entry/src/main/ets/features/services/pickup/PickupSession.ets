import { common } from '@kit.AbilityKit'
import { util } from '@kit.ArkTS'
import { webview } from '@kit.ArkWeb'
import { hasAccountMarker, identitySessionOrigins } from '../PickupIdentity'
import { clearIdentitySession } from '../PickupIdentityStore'
import {
  PICKUP_PLATFORMS, PickupAntiContent, PickupCredential, PickupExpressItem, PickupHttpReply,
  PickupHttpRequest, PickupLoginState, PickupPlatformError, jsonStr, parseCookieHeader,
  parseJsonObject, pickupDelay
} from './PickupModels'
import {
  PickupDbSnapshot, PickupHttps, PickupNativeCrypto, loadPickupSnapshot, savePickupSnapshot
} from './PickupNativeWire'
import { PickupPddClient } from './PickupPddClient'
import { PickupSfClient } from './PickupSfClient'
import { PickupTaobaoClient } from './PickupTaobaoClient'

const PDD_SERVER_TIME_URL: string = 'https://api.pinduoduo.com/api/server/_stm'
const PDD_ANTI_BASE_URL: string = 'https://mdkd.pinduoduo.com/weixin/package'

export function enablePickupWebCookies(): void {
  try { webview.WebCookieManager.putAcceptCookieEnabled(true) } catch { /* ignore */ }
  try { webview.WebCookieManager.putAcceptThirdPartyCookieEnabled(true) } catch { /* ignore */ }
}

export function cleanStationUserAgent(raw: string): string {
  return raw.replace(/;\s*wv\b/g, '').replace(/\bVersion\/\d+\.\d+\s+/g, '').replace(/\s{2,}/g, ' ').trim()
}

const TAOBAO_HTTP_ONLY_COOKIES: string[] = [
  'cookie2', 'unb', 'skt', 'csg', 'sgcookie', 'cookie1', 'cookie17', 'uc1', 'uc3', 'uc4', 'munb'
]

export function syncTaobaoCookiesToWeb(cred: PickupCredential): void {
  enablePickupWebCookies()
  if (cred.platform !== 'taobao' || cred.token === '') return
  const merged: Record<string, string> = parseCookieHeader(cred.token)
  const wantUnb: string = merged['unb'] ?? cred.extra['unb'] ?? ''
  const wantC2: string = merged['cookie2'] ?? ''
  if (wantUnb === '' || wantC2 === '') return
  // Merge any fresher cookies already present in WebView for this exact user, then re-stamp ALL
  // .taobao.com cookies with SameSite=None; Secure so cross-site page.cainiao.com SSO attaches them.
  try {
    const existing: Record<string, string> = parseCookieHeader(webview.WebCookieManager.fetchCookieSync('https://www.taobao.com/'))
    if (existing['unb'] === wantUnb) {
      const eKeys: string[] = Object.keys(existing)
      for (let i: number = 0; i < eKeys.length; i++) {
        const k: string = eKeys[i]
        if (k !== '' && existing[k] !== '') merged[k] = existing[k]
      }
    }
  } catch { /* proceed with credential cookies */ }
  const keys: string[] = Object.keys(merged)
  for (let i: number = 0; i < keys.length; i++) {
    const name: string = keys[i]
    const val: string = merged[name]
    if (name === '' || val === '') continue
    const base: string = name + '=' + val + '; Domain=.taobao.com; Path=/; Secure; SameSite=None'
    const preferHttpOnly: boolean = TAOBAO_HTTP_ONLY_COOKIES.indexOf(name) >= 0
    if (preferHttpOnly) {
      try {
        webview.WebCookieManager.configCookieSync('https://www.taobao.com/', base + '; HttpOnly')
      } catch {
        try { webview.WebCookieManager.configCookieSync('https://www.taobao.com/', base) } catch { /* ignore */ }
      }
    } else {
      try {
        webview.WebCookieManager.configCookieSync('https://www.taobao.com/', base)
      } catch {
        try { webview.WebCookieManager.configCookieSync('https://www.taobao.com/', base + '; HttpOnly') } catch { /* ignore */ }
      }
    }
  }
  try { webview.WebCookieManager.saveCookieAsync().catch(() => {}) } catch { /* ignore */ }
}

export class PddAntiContentBridge implements PickupAntiContent {
  private controller: webview.WebviewController | undefined = undefined
  private context: common.Context | undefined = undefined
  private wire: PickupHttps
  private shellRequested: boolean = false
  private pageReady: boolean = false
  private bootstrapSource: string = ''
  private waiters: (() => void)[] = []
  private gate: Promise<void> = Promise.resolve()

  constructor(wire: PickupHttps) {
    this.wire = wire
  }

  attach(controller: webview.WebviewController, context: common.Context): void {
    this.controller = controller
    this.context = context
    this.shellRequested = true
    this.pageReady = false
  }

  detach(controller: webview.WebviewController): void {
    if (this.controller !== controller) return
    this.controller = undefined
    this.shellRequested = false
    this.pageReady = false
    this.flushWaiters()
  }

  markPageReady(url: string): void {
    if (!this.shellRequested || url === '' || url === 'about:blank') return
    if (url.indexOf('mdkd.pinduoduo.com') < 0) return
    this.pageReady = true
    this.flushWaiters()
  }

  private flushWaiters(): void {
    const list: (() => void)[] = this.waiters
    this.waiters = []
    for (let i: number = 0; i < list.length; i++) list[i]()
  }

  private requestShell(): void {
    if (this.shellRequested || this.controller === undefined) return
    this.shellRequested = true
    try {
      this.controller.loadUrl(PDD_ANTI_BASE_URL)
    } catch {
      this.shellRequested = false
    }
  }

  private async buildBootstrapJs(): Promise<string> {
    if (this.bootstrapSource !== '') return this.bootstrapSource
    if (this.context === undefined) {
      throw new Error('安全校验组件缺少上下文')
    }
    const rm = this.context.resourceManager
    const decoder: util.TextDecoder = util.TextDecoder.create('utf-8')
    const shimBytes: Uint8Array = await rm.getRawFileContent('pdd/module_8oxB.js')
    const fbeZBytes: Uint8Array = await rm.getRawFileContent('pdd/module_fbeZ.js')
    const shim: string = decoder.decodeToString(shimBytes)
    const fbeZRaw: string = decoder.decodeToString(fbeZBytes).trimStart()
    const fbeZ: string = fbeZRaw.startsWith('fbeZ:') ? fbeZRaw.slice(5) : fbeZRaw
    const js: string =
      '(function(){try{' +
      'try{var _ck=document.cookie;}catch(_){try{Object.defineProperty(document,\'cookie\',{configurable:true,get:function(){return \'\';},set:function(){}});}catch(__){}}' +
      'var registry={};' +
      'window.__pddReq=function(key){' +
      '  if(registry[key]) return registry[key].exports;' +
      '  var mod=registry[key]={i:key,l:false,exports:{}};' +
      '  if(key===\'8oxB\'){ new Function(\'e\',\'t\',' + JSON.stringify(shim) + ')(mod.exports,mod); }' +
      '  else { var make=new Function(\'return (\'+' + JSON.stringify(fbeZ) + '+\');\'); make()(mod,mod.exports,window.__pddReq); }' +
      '  mod.l=true; return mod.exports;' +
      '};' +
      'window.__ac=null; window.__acErr=null;' +
      'window.startAnti = function(serverTime){' +
      '  window.__ac=null; window.__acErr=null;' +
      '  try{ var C=window.__pddReq(\'fbeZ\'); new C({serverTime:String(serverTime)}).messagePackSync()' +
      '    .then(function(v){window.__ac=String(v)},' +
      '          function(e){window.__acErr=String(e)}); }catch(e){window.__acErr=String(e)}' +
      '};' +
      'return \'READY\';' +
      '}catch(e){return \'ERR:\'+String(e);}})()'
    this.bootstrapSource = js
    return js
  }

  private async ensureBootstrapped(): Promise<void> {
    this.requestShell()
    await this.waitReady(5000)
    if (this.controller === undefined) {
      throw new Error('安全校验组件已卸载')
    }
    const fnType: string = this.decodeJsResult(await this.controller.runJavaScript('typeof window.startAnti'))
    if (fnType !== 'function') {
      const js: string = await this.buildBootstrapJs()
      if (this.controller === undefined) {
        throw new Error('安全校验组件已卸载')
      }
      const res: string = this.decodeJsResult(await this.controller.runJavaScript(js))
      if (res !== 'READY') {
        throw new Error('anti-content 注入失败: ' + res)
      }
    }
  }

  generate(): Promise<string> {
    const next: Promise<string> = this.gate.then(() => this.generateInner(), () => this.generateInner())
    this.gate = next.then(() => {}, () => {})
    return next
  }

  private async waitReady(timeoutMs: number): Promise<void> {
    if (this.pageReady) return
    await new Promise<void>((resolve: () => void) => {
      let done: boolean = false
      const finish = (): void => {
        if (done) return
        done = true
        resolve()
      }
      this.waiters.push(finish)
      setTimeout(finish, timeoutMs)
    })
  }

  private async fetchServerTime(): Promise<string> {
    try {
      const reply: PickupHttpReply = await this.wire.send(new PickupHttpRequest('GET', PDD_SERVER_TIME_URL, {}, ''))
      if (reply.status >= 200 && reply.status < 300) {
        const obj: Record<string, Object> | undefined = parseJsonObject(reply.body)
        const st: string = jsonStr(obj, 'server_time')
        if (st !== '') return st
      }
    } catch {
      // Fallback to local epoch milliseconds.
    }
    return Date.now().toString()
  }

  private decodeJsResult(raw: string): string {
    const trimmed: string = raw.trim()
    if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
      try {
        const parsed: Object = JSON.parse(trimmed) as Object
        if (typeof parsed === 'string') return parsed
      } catch {
        return trimmed.slice(1, trimmed.length - 1)
      }
    }
    return trimmed
  }

  private async generateInner(): Promise<string> {
    if (this.controller === undefined) {
      throw new Error('安全校验组件尚未就绪，请稍后重试')
    }
    await this.ensureBootstrapped()
    if (this.controller === undefined) {
      throw new Error('安全校验组件已卸载')
    }
    const serverTime: string = await this.fetchServerTime()
    const startRes: string = this.decodeJsResult(await this.controller.runJavaScript(
      '(function(){if(typeof window.startAnti!=="function")return "NO_FN";window.startAnti(' +
        JSON.stringify(serverTime) + ');return "OK";})()'
    ))
    if (startRes !== 'OK') {
      throw new Error('anti-content 启动失败: ' + startRes)
    }
    const deadline: number = Date.now() + 15000
    while (Date.now() < deadline) {
      if (this.controller === undefined) throw new Error('安全校验组件已卸载')
      const raw: string = await this.controller.runJavaScript("window.__ac+'|'+(window.__acErr||'')")
      const decoded: string = this.decodeJsResult(raw)
      const sep: number = decoded.indexOf('|')
      const ac: string = sep >= 0 ? decoded.slice(0, sep) : decoded
      const err: string = sep >= 0 ? decoded.slice(sep + 1) : ''
      if (ac !== '' && ac !== 'null' && ac.length > 50) return ac
      if (err !== '') throw new Error('anti-content 生成失败: ' + err)
      await pickupDelay(150)
    }
    throw new Error('anti-content 生成超时')
  }
}

export class PickupSessionManager {
  readonly wire: PickupHttps = new PickupHttps()
  readonly crypto: PickupNativeCrypto = new PickupNativeCrypto()
  readonly antiContent: PddAntiContentBridge
  readonly sf: PickupSfClient
  readonly taobao: PickupTaobaoClient
  readonly pdd: PickupPddClient

  credentials: Record<string, PickupCredential> = {}
  loginStates: Record<string, PickupLoginState> = {}
  pickedIds: string[] = []
  deletedIds: string[] = []
  trackedNos: string[] = []
  crossLookup: boolean = false
  pickupChannels: Record<string, string> = {}
  lastAddedPlatform: string = ''
  cachedItems: PickupExpressItem[] = []

  private loaded: boolean = false
  private lastCapturedAt: number = 0
  private lastVerifyAt: number = 0
  private verifyEpoch: number = 0
  private listeners: (() => void)[] = []

  constructor() {
    this.antiContent = new PddAntiContentBridge(this.wire)
    this.sf = new PickupSfClient(this.wire, this.crypto, (oldToken: string, newToken: string) => {
      this.updateTokenQuietly('sf', oldToken, newToken)
    })
    this.taobao = new PickupTaobaoClient(this.wire)
    this.pdd = new PickupPddClient(this.wire, this.crypto, this.antiContent)
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const p: string = PICKUP_PLATFORMS[i]
      this.loginStates[p] = new PickupLoginState(p, false, false, 0)
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener)
    return (): void => {
      const idx: number = this.listeners.indexOf(listener)
      if (idx >= 0) this.listeners.splice(idx, 1)
    }
  }

  private notify(): void {
    AppStorage.setOrCreate<number>('nishiPickupConnectedCount', this.signedPlatforms().length)
    const copy: (() => void)[] = this.listeners.slice()
    for (let i: number = 0; i < copy.length; i++) copy[i]()
  }

  async ensureLoaded(context: common.Context): Promise<void> {
    enablePickupWebCookies()
    if (!this.loaded) {
      try {
        const snap: PickupDbSnapshot = await loadPickupSnapshot(context)
        this.credentials = snap.credentials
        this.pickedIds = snap.pickedIds
        this.deletedIds = snap.deletedIds
        this.trackedNos = snap.trackedNos
        this.crossLookup = snap.crossLookup
        this.pickupChannels = snap.pickupChannels
        for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
          const p: string = PICKUP_PLATFORMS[i]
          const c: PickupCredential | undefined = this.credentials[p]
          if (c !== undefined && c.capturedAt > this.lastCapturedAt) this.lastCapturedAt = c.capturedAt
          this.loginStates[p] = new PickupLoginState(p, c !== undefined, false, 0)
        }
      } catch {
        // Continue with empty in-memory credentials; WebView adoption below still runs.
      }
      this.loaded = true
      AppStorage.setOrCreate<number>('nishiPickupConnectedCount', this.signedPlatforms().length)
    }
    const adopted: boolean = await this.adoptLegacyWebCookies(context)
    const tb: PickupCredential | undefined = this.credentials['taobao']
    if (tb !== undefined) syncTaobaoCookiesToWeb(tb)
    if (adopted) this.notify()
  }

  // Seamlessly adopt sessions already signed in via the previous WebView portal.
  async adoptLegacyWebCookies(context: common.Context): Promise<boolean> {
    let changed: boolean = false
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const p: string = PICKUP_PLATFORMS[i]
      if (this.credentials[p] !== undefined) continue
      // Read Taobao cookies only from *.taobao.com so cainiao.com cookies never overwrite _m_h5_tk.
      const origins: string[] = p === 'taobao'
        ? ['https://m.taobao.com/', 'https://www.taobao.com/']
        : identitySessionOrigins(p)
      const merged: Record<string, string> = {}
      let found: boolean = false
      for (let j: number = 0; j < origins.length; j++) {
        let header: string = ''
        try { header = webview.WebCookieManager.fetchCookieSync(origins[j]) } catch { continue }
        if (header === '') continue
        const map: Record<string, string> = parseCookieHeader(header)
        const keys: string[] = Object.keys(map)
        const nonEmpty: string[] = []
        for (let k: number = 0; k < keys.length; k++) {
          if (map[keys[k]] !== '') {
            merged[keys[k]] = map[keys[k]]
            nonEmpty.push(keys[k])
          }
        }
        if (hasAccountMarker(p, nonEmpty)) found = true
      }
      if (!found) continue
      const parts: string[] = []
      const mKeys: string[] = Object.keys(merged)
      for (let k: number = 0; k < mKeys.length; k++) parts.push(mKeys[k] + '=' + merged[mKeys[k]])
      let cred: PickupCredential | undefined = undefined
      if (p === 'taobao' && merged['cookie2'] !== undefined && merged['unb'] !== undefined) {
        cred = new PickupCredential('taobao', parts.join('; '), {
          'unb': merged['unb'],
          '_m_h5_tk': merged['_m_h5_tk'] ?? '',
          'tracknick': merged['tracknick'] ?? '',
          'mobile': merged['mobile'] ?? ''
        }, this.nextTimestamp(Date.now()))
      } else if (p === 'pdd' && merged['PDDAccessToken'] !== undefined) {
        cred = new PickupCredential('pdd', merged['PDDAccessToken'], {
          'pdd_user_id': merged['pdd_user_id'] ?? '',
          'pdd_uin': merged['pdd_user_uin'] ?? ''
        }, this.nextTimestamp(Date.now()))
      } else if (p === 'sf' && merged['_login_user_id_'] !== undefined) {
        cred = new PickupCredential('sf', parts.join('; '), { 'mimp': '1' }, this.nextTimestamp(Date.now()))
      }
      if (cred !== undefined) {
        this.credentials[p] = cred
        this.loginStates[p] = new PickupLoginState(p, true, false, 0)
        changed = true
      }
    }
    if (changed) {
      try { await this.persist(context) } catch { /* Keep in memory. */ }
    }
    return changed
  }

  signedPlatforms(): string[] {
    const out: string[] = []
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const p: string = PICKUP_PLATFORMS[i]
      const state: PickupLoginState | undefined = this.loginStates[p]
      if (this.credentials[p] !== undefined && (state === undefined || (!state.needRelogin && state.loggedIn))) {
        out.push(p)
      }
    }
    return out
  }

  isSigned(platform: string): boolean {
    const state: PickupLoginState | undefined = this.loginStates[platform]
    return this.credentials[platform] !== undefined && (state === undefined || (state.loggedIn && !state.needRelogin))
  }

  needsRelogin(platform: string): boolean {
    const state: PickupLoginState | undefined = this.loginStates[platform]
    return state !== undefined && state.needRelogin
  }

  async saveCredential(context: common.Context, cred: PickupCredential): Promise<void> {
    const next: PickupCredential = new PickupCredential(
      cred.platform, cred.token, cred.extra, this.nextTimestamp(cred.capturedAt)
    )
    this.credentials[cred.platform] = next
    this.loginStates[cred.platform] = new PickupLoginState(cred.platform, true, false, Date.now())
    if (next.platform === 'taobao') syncTaobaoCookiesToWeb(next)
    this.lastAddedPlatform = cred.platform
    this.lastVerifyAt = 0
    await this.persist(context)
    this.notify()
  }

  async rememberSfSegment(context: common.Context, expected: PickupCredential, segment: string): Promise<void> {
    if (segment.length !== 10) return
    const cur: PickupCredential | undefined = this.credentials['sf']
    if (cur === undefined || cur.capturedAt !== expected.capturedAt || cur.extra['staticSeg'] === segment) return
    cur.extra['staticSeg'] = segment
    try { await this.persist(context) } catch { /* optional cache */ }
  }

  async logout(context: common.Context, platform: string): Promise<void> {
    const nextCreds: Record<string, PickupCredential> = {}
    const cKeys: string[] = Object.keys(this.credentials)
    for (let i: number = 0; i < cKeys.length; i++) {
      const k: string = cKeys[i]
      if (k !== platform) nextCreds[k] = this.credentials[k]
    }
    this.credentials = nextCreds
    this.loginStates[platform] = new PickupLoginState(platform, false, false, 0)
    if (this.lastAddedPlatform === platform) this.lastAddedPlatform = ''
    this.lastVerifyAt = 0
    if (platform === 'taobao') this.taobao.discardPendingLogin()
    this.trackedNos = this.trackedNos.filter((entry: string) => {
      const parts: string[] = entry.split('|')
      return parts.length !== 3 || parts[1] !== platform
    })
    const nextChannels: Record<string, string> = {}
    const chKeys: string[] = Object.keys(this.pickupChannels)
    for (let i: number = 0; i < chKeys.length; i++) {
      const k: string = chKeys[i]
      if (this.pickupChannels[k] !== platform) nextChannels[k] = this.pickupChannels[k]
    }
    this.pickupChannels = nextChannels
    this.cachedItems = this.cachedItems.filter((it: PickupExpressItem) => it.platform !== platform)
    clearIdentitySession(platform)
    try { await this.persist(context) } catch { /* ignore */ }
    this.notify()
  }

  markChecked(cred: PickupCredential, alive: boolean): void {
    const cur: PickupCredential | undefined = this.credentials[cred.platform]
    if (cur === undefined || cur.capturedAt !== cred.capturedAt) return
    const prev: PickupLoginState | undefined = this.loginStates[cred.platform]
    const nextNeedRelogin: boolean = !alive
    this.loginStates[cred.platform] = new PickupLoginState(cred.platform, alive, nextNeedRelogin, Date.now())
    if (prev === undefined || prev.loggedIn !== alive || prev.needRelogin !== nextNeedRelogin) {
      this.notify()
    }
  }

  async setCrossLookup(context: common.Context, enabled: boolean): Promise<void> {
    if (this.crossLookup === enabled) return
    this.crossLookup = enabled
    await this.persist(context)
    this.notify()
  }

  async unmarkDeleted(context: common.Context, key: string): Promise<void> {
    const clean: string = key.trim()
    if (clean === '') return
    const next: string[] = this.deletedIds.filter((k: string) => k !== clean && k.toUpperCase() !== clean.toUpperCase())
    if (next.length !== this.deletedIds.length) {
      this.deletedIds = next
      await this.persist(context)
      this.notify()
    }
  }

  private removeTrackedEntry(no: string): boolean {
    const target: string = no.trim().toUpperCase()
    if (target === '') return false
    const next: string[] = this.trackedNos.filter((entry: string) => {
      const parts: string[] = entry.split('|')
      return parts[0].toUpperCase() !== target
    })
    if (next.length === this.trackedNos.length) return false
    this.trackedNos = next
    return true
  }

  async addTracked(context: common.Context, no: string, platform: string): Promise<void> {
    const clean: string = no.trim().toUpperCase()
    const cred: PickupCredential | undefined = this.credentials[platform]
    if (clean === '' || cred === undefined) return
    const value: string = clean + '|' + platform + '|' + cred.capturedAt.toString()
    if (this.trackedNos.indexOf(value) >= 0) return
    this.removeTrackedEntry(clean)
    this.trackedNos.unshift(value)
    if (this.trackedNos.length > 100) this.trackedNos = this.trackedNos.slice(0, 100)
    await this.persist(context)
    this.notify()
  }

  async stopTracking(context: common.Context, no: string): Promise<void> {
    if (this.removeTrackedEntry(no)) {
      await this.persist(context)
      this.notify()
    }
  }

  trackedForCurrentOwners(): Record<string, string> {
    const out: Record<string, string> = {}
    for (let i: number = 0; i < this.trackedNos.length; i++) {
      const parts: string[] = this.trackedNos[i].split('|')
      if (parts.length !== 3) continue
      const no: string = parts[0].trim().toUpperCase()
      const platform: string = parts[1]
      const ownerTs: number = Number(parts[2])
      const cred: PickupCredential | undefined = this.credentials[platform]
      if (no === '' || cred === undefined || !Number.isFinite(ownerTs) || cred.capturedAt !== ownerTs) continue
      out[no] = platform
    }
    return out
  }

  async savePickupChannel(context: common.Context, no: string, platform: string): Promise<void> {
    const clean: string = no.trim().toUpperCase()
    if (clean === '' || platform === '' || this.pickupChannels[clean] === platform) return
    this.pickupChannels[clean] = platform
    await this.persist(context)
  }

  async markItemPicked(context: common.Context, key: string): Promise<void> {
    let changed: boolean = false
    if (this.pickedIds.indexOf(key) < 0) {
      this.pickedIds.unshift(key)
      if (this.pickedIds.length > 200) this.pickedIds = this.pickedIds.slice(0, 200)
      changed = true
    }
    if (this.removeTrackedEntry(key)) changed = true
    if (changed) {
      await this.persist(context)
      this.notify()
    }
  }

  async deleteItem(context: common.Context, key: string): Promise<void> {
    let changed: boolean = false
    if (this.deletedIds.indexOf(key) < 0) {
      this.deletedIds.unshift(key)
      if (this.deletedIds.length > 300) this.deletedIds = this.deletedIds.slice(0, 300)
      changed = true
    }
    if (this.removeTrackedEntry(key)) changed = true
    if (changed) {
      await this.persist(context)
      this.notify()
    }
  }

  async verifyAll(force: boolean = false): Promise<void> {
    const now: number = Date.now()
    if (!force && now - this.lastVerifyAt >= 0 && now - this.lastVerifyAt < 600000) return
    this.lastVerifyAt = now
    const epoch: number = ++this.verifyEpoch
    for (let i: number = 0; i < PICKUP_PLATFORMS.length; i++) {
      const p: string = PICKUP_PLATFORMS[i]
      const cred: PickupCredential | undefined = this.credentials[p]
      if (cred === undefined) continue
      let alive: boolean = true
      try {
        if (p === 'sf') alive = await this.sf.checkAlive(cred)
        else if (p === 'taobao') alive = await this.taobao.checkAlive(cred)
        else if (p === 'pdd') alive = await this.pdd.checkAlive(cred)
      } catch (err) {
        if (err instanceof PickupPlatformError && err.kind === 'need_relogin') alive = false
        else continue
      }
      if (epoch !== this.verifyEpoch) return
      this.markChecked(cred, alive)
      await pickupDelay(200)
    }
  }

  private updateTokenQuietly(platform: string, expectedToken: string, newToken: string): void {
    const cur: PickupCredential | undefined = this.credentials[platform]
    if (cur === undefined || cur.token !== expectedToken || newToken.trim() === '' || newToken === cur.token) return
    cur.token = newToken.trim()
  }

  private nextTimestamp(candidate: number): number {
    const base: number = candidate > 0 ? candidate : Date.now()
    const next: number = Math.max(base, this.lastCapturedAt + 1)
    this.lastCapturedAt = next
    return next
  }

  private async persist(context: common.Context): Promise<void> {
    const snap: PickupDbSnapshot = new PickupDbSnapshot()
    snap.credentials = this.credentials
    snap.pickedIds = this.pickedIds
    snap.deletedIds = this.deletedIds
    snap.trackedNos = this.trackedNos
    snap.crossLookup = this.crossLookup
    snap.pickupChannels = this.pickupChannels
    await savePickupSnapshot(context, snap)
  }
}

export const pickupSession: PickupSessionManager = new PickupSessionManager()
