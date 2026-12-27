// 泥石 PWA 国内上游中转节点（零第三方依赖，Node.js >= 20）。
// 用途：境外服务器（如 Azure 香港/首尔）访问电费、企鹅洗衣、PU 口袋时被上游 WAF 拦截 IP，
//       在国内任意有公网或隧道可达的 Linux 机器上运行本脚本即可提供干净的国内出口。
// 安全约束：
//   1. 仅允许 GET / POST，且目标域名严格限定为下面 3 个校园上游（禁止开放代理滥用）；
//   2. 必须携带 Authorization: Bearer <RELAY_SECRET>（timingSafeEqual 比较）；
//   3. 限制请求体 ≤ 256KB、单次超时 15 秒、剥离 Host/Cookie/Authorization 转发头。
// 启动：
//   RELAY_SECRET=<随机32位以上密钥> PORT=4174 node upstream-relay-server.mjs
import http from 'node:http'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'

const ALLOWED_HOSTS = new Set(['xqh5.17wanxiao.com', 'userapi.qiekj.com', 'apis.pocketuni.net'])
const ALLOWED_HEADERS = new Set([
  'content-type', 'user-agent', 'accept', 'accept-language',
  'origin', 'referer', 'x-requested-with', 'x-sign',
  'version', 'channel', 'timestamp', 'sign', 'applicationtype', 'versioncode',
])

export function createRelayServer({ secret, fetchImpl = fetch } = {}) {
  const SECRET = String(secret || '').trim()
  if (SECRET.length < 24) throw new Error('RELAY_SECRET 至少需要 24 位')

  const authorized = (header = '') => {
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
    const a = Buffer.from(token)
    const b = Buffer.from(SECRET)
    return a.length === b.length && crypto.timingSafeEqual(a, b)
  }

  return http.createServer(async (req, res) => {
    const send = (status, obj) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(obj))
    }

    if (req.method === 'GET' && req.url === '/healthz') {
      return send(200, { ok: true })
    }
    if (req.method !== 'POST' || (req.url || '').split('?')[0] !== '/forward') {
      return send(404, { ok: false, error: 'not found' })
    }
    if (!authorized(String(req.headers.authorization || ''))) {
      return send(401, { ok: false, error: 'unauthorized' })
    }

    try {
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 256 * 1024) throw new Error('payload too large')
        chunks.push(chunk)
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const target = new URL(String(payload.url || ''))
      if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname.toLowerCase())) {
        return send(403, { ok: false, error: 'target host not allowed' })
      }
      const method = String(payload.method || 'GET').toUpperCase()
      if (!['GET', 'POST'].includes(method)) return send(405, { ok: false, error: 'method not allowed' })

      const headers = {}
      for (const [k, v] of Object.entries(payload.headers || {})) {
        const key = k.toLowerCase()
        if (ALLOWED_HEADERS.has(key) && typeof v === 'string') headers[key] = v
      }
      const body = payload.bodyBase64 ? Buffer.from(String(payload.bodyBase64), 'base64') : undefined
      const upstream = await fetchImpl(target.toString(), {
        method,
        headers,
        body: method === 'GET' ? undefined : body,
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      })
      const buf = Buffer.from(await upstream.arrayBuffer())
      const outHeaders = {}
      for (const k of ['content-type', 'set-cookie']) {
        const v = upstream.headers.get(k)
        if (v) outHeaders[k] = v
      }
      return send(200, { ok: true, status: upstream.status, headers: outHeaders, bodyBase64: buf.toString('base64') })
    } catch (err) {
      return send(502, { ok: false, error: err instanceof Error ? err.message : 'relay error' })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const PORT = Number(process.env.PORT || 4174)
  const HOST = process.env.BIND_HOST || '127.0.0.1'
  const SECRET = String(process.env.RELAY_SECRET || '').trim()
  if (SECRET.length < 24) {
    console.error('请通过环境变量 RELAY_SECRET 设置至少 24 位的随机密钥')
    process.exit(1)
  }
  createRelayServer({ secret: SECRET }).listen(PORT, HOST, () => {
    console.log(`泥石国内上游中转已启动: http://${HOST}:${PORT} (仅允许 ${[...ALLOWED_HOSTS].join(', ')})`)
  })
}
