// 只供泥石同源后端调用。npm run build:electricity 会生成包含 index.js 的 ZIP。
import { createHash, timingSafeEqual } from 'node:crypto'
import { ElectricityClient } from '../server/services.mjs'

const MAX_BODY = 4096
const HEADER = 'x-nishi-token'
const ACTIONS = new Set(['rooms', 'zones', 'buildings', 'floors', 'room-list', 'bind'])

export async function handleElectricityAction(action, p = {}) {
  const account = String(p.account ?? '').trim()
  if (account && !/^\d{4,32}$/.test(account)) throw new Error('请输入有效的学号')
  // 云端只执行固定的电费操作，不能指定目标地址或再次调用函数。
  const client = new ElectricityClient(fetch, { functionUrl: '', functionToken: '' })
  switch (action) {
    case 'rooms': return client.fetchRooms(account)
    case 'zones': return { items: await client.zones(account) }
    case 'buildings': return { items: await client.buildings(account, p.zoneId) }
    case 'floors': return { items: await client.floors(account, p.buildId, p.command) }
    case 'room-list': return { items: await client.rooms(account, p.floorId, p.command) }
    case 'bind': return client.bindRoom(account, p)
    default: throw new Error('不支持的电费操作')
  }
}

function response(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    isBase64Encoded: false,
    body: JSON.stringify(payload),
  }
}

function fail(status, error) {
  return response(status, { ok: false, error })
}

// 腾讯云事件函数 URL 使用对象，阿里云 FC 3.0 内置运行时传入 JSON Buffer。
async function invoke(input) {
  let event
  try {
    event = typeof input === 'string' || Buffer.isBuffer(input) ? JSON.parse(input.toString()) : input
  } catch { return fail(400, '无效的调用事件') }
  const method = event?.httpMethod || event?.requestContext?.http?.method
  if (method !== 'POST') return fail(405, '只接受 POST 请求')
  const digest = process.env.NISHI_ELEC_TOKEN_SHA256 || ''
  if (!/^[a-f0-9]{64}$/i.test(digest)) return fail(503, '电费服务尚未配置')
  const token = Object.entries(event.headers || {}).find(([k]) => k.toLowerCase() === HEADER)?.[1]
  if (typeof token !== 'string' || token.length < 32 || token.length > 256 ||
      !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(digest, 'hex'))) {
    return fail(401, '请求未授权')
  }
  if (typeof event.body !== 'string') return fail(400, '缺少请求体')
  if (event.body.length > MAX_BODY * 2) return fail(413, '请求体过大')
  let body
  try {
    const encoded = event.isBase64Encoded === true || event.isBase64Encoded === 'true'
    const raw = Buffer.from(event.body, encoded ? 'base64' : 'utf8')
    if (raw.length > MAX_BODY) return fail(413, '请求体过大')
    body = JSON.parse(raw.toString('utf8'))
  } catch { return fail(400, '请求 JSON 格式错误') }
  if (!ACTIONS.has(body?.action)) return fail(400, '不支持的电费操作')
  try {
    const result = await handleElectricityAction(body.action, body)
    return response(200, { ok: true, ...result, fetchedAt: Date.now() })
  } catch (err) {
    const message = err instanceof Error ? err.message : ''
    if (/^(请输入有效的学号|宿舍信息无效|无效的电费服务类型|未查询到该学号)/.test(message)) {
      return fail(400, message)
    }
    if (body.action === 'bind') return fail(502, '未能确认绑定结果，请先查询电量核对房间')
    return fail(502, '完美校园暂时无法返回电费数据，请稍后重试')
  }
}

export const main_handler = invoke
export const handler = invoke
