import { util } from '@kit.ArkTS'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import {
  XUEXITONG_AES_KEY, XUEXITONG_MAX_BODY, XUEXITONG_NETWORK, XUEXITONG_RESPONSE, XUEXITONG_USER_AGENT,
  XuexitongCipher, XuexitongHttpReply, XuexitongHttpRequest, XuexitongWire
} from './XuexitongClient'

/**
 * HarmonyOS Remote Communication Kit transport for the 学习通 protocol.
 * Mirrors SchoolHttps in features/teaching/TeachingNative.ets: one bounded
 * session per request, system TLS validation, no redirects to arbitrary hosts.
 */
export class XuexitongHttps implements XuexitongWire {
  async send(request: XuexitongHttpRequest): Promise<XuexitongHttpReply> {
    const headers: rcp.RequestHeaders = {
      'accept': 'application/json,text/html,*/*;q=0.01',
      'cache-control': 'no-store',
      'user-agent': XUEXITONG_USER_AGENT
    }
    if (request.referer !== '') headers['referer'] = request.referer
    if (request.cookie !== '') headers['cookie'] = request.cookie
    if (request.body !== '') headers['content-type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
    const policy: rcp.Configuration = {
      transfer: { autoRedirect: true, timeout: { connectMs: 15000, transferMs: 25000 } },
      security: { remoteValidation: 'system' }
    }
    const method: rcp.HttpMethod = request.method === 'POST' ? 'POST' : 'GET'
    let session: rcp.Session | undefined = undefined
    try {
      session = rcp.createSession({ requestConfiguration: policy })
      const input: rcp.Request = method === 'POST' ?
        new rcp.Request(request.url(), method, headers, request.body) :
        new rcp.Request(request.url(), method, headers)
      const response: rcp.Response = await session.fetch(input)
      if (response.body !== undefined && response.body.byteLength > XUEXITONG_MAX_BODY) throw new Error(XUEXITONG_RESPONSE)
      const decoded: string | null = response.toString()
      if (decoded === null && response.body !== undefined && response.body.byteLength > 0 &&
        response.statusCode >= 200 && response.statusCode < 300) throw new Error(XUEXITONG_RESPONSE)
      const all: rcp.ResponseHeaders | undefined = response.headers
      const out: string[] = []
      if (all !== undefined) {
        Object.keys(all).forEach((name: string) => {
          const value: string | string[] | undefined = all[name]
          if (value === undefined) return
          if (name.toLowerCase() === 'set-cookie') {
            if (Array.isArray(value)) value.forEach((part: string) => { out.push(part) })
            else out.push(value)
          }
        })
      }
      const cookies: rcp.ResponseCookie[] | undefined = response.cookies
      if (cookies !== undefined && cookies.length > 0) {
        out.length = 0
        cookies.forEach((cookie: rcp.ResponseCookie) => {
          let header: string = cookie.name + '=' + (cookie.value ?? '')
          if (cookie.domain !== undefined) header += '; Domain=' + cookie.domain
          if (cookie.path !== undefined) header += '; Path=' + cookie.path
          if (cookie.expires !== undefined) header += '; Expires=' + cookie.expires
          if (cookie.maxAge !== undefined) header += '; Max-Age=' + cookie.maxAge
          if (cookie.httpOnly === true) header += '; HttpOnly'
          if (cookie.isSecure === true) header += '; Secure'
          out.push(header)
        })
      }
      const effective: string = response.effectiveUrl === undefined ? '' : response.effectiveUrl.toString()
      return new XuexitongHttpReply(response.statusCode, decoded ?? '', out, effective)
    } catch (error) {
      if (error instanceof Error && (error.message === XUEXITONG_RESPONSE || error.message === XUEXITONG_NETWORK)) throw error
      // BusinessError.message may contain request details. Never surface it.
      throw new Error(XUEXITONG_NETWORK)
    } finally {
      if (session !== undefined) {
        try { session.close() } catch { /* Keep the classified outcome. */ }
      }
    }
  }
}

/**
 * 学习通登录字段加密：AES-128-CBC, PKCS7 padding, key == IV == XUEXITONG_AES_KEY (16 ASCII bytes),
 * output Base64. Matches iOS XuexitongCrypto.encrypt and Android XuexitongCrypto.encrypt.
 * The key is a public protocol constant from the web login page, not a user secret.
 */
export class XuexitongAes implements XuexitongCipher {
  async encrypt(text: string): Promise<string> {
    const keyBytes: Uint8Array = new util.TextEncoder().encodeInto(XUEXITONG_AES_KEY)
    const input: Uint8Array = new util.TextEncoder().encodeInto(text)
    try {
      if (keyBytes.length !== 16) throw new Error(XUEXITONG_RESPONSE)
      const symKey: cryptoFramework.SymKey = await cryptoFramework.createSymKeyGenerator('AES128').convertKey({ data: keyBytes })
      const cipher: cryptoFramework.Cipher = cryptoFramework.createCipher('AES128|CBC|PKCS7')
      const iv: cryptoFramework.IvParamsSpec = { algName: 'IvParamsSpec', iv: { data: keyBytes } }
      await cipher.init(cryptoFramework.CryptoMode.ENCRYPT_MODE, symKey, iv)
      const encrypted: cryptoFramework.DataBlob = await cipher.doFinal({ data: input })
      return new util.Base64Helper().encodeToStringSync(encrypted.data)
    } finally {
      input.fill(0)
      keyBytes.fill(0)
    }
  }
}
