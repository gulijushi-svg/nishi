import { ProviderRequest, ProviderTransport } from '../../core/net/TransportModel'

export class WaterDevice {
  id: string
  name: string
  constructor(id: string, name: string) {
    this.id = id
    this.name = name
  }
}

interface SourceDevice {
  id?: string | number
  name?: string
}
interface WaterData {
  account?: Object
  favos?: SourceDevice[]
}
interface WaterEnvelope {
  code?: number
  data?: WaterData
}

export function decodeWaterDevices(body: string): WaterDevice[] {
  if (body.length === 0 || body.length > 262144) throw new Error('INVALID_RESPONSE')
  const data = JSON.parse(body) as WaterEnvelope
  if (data?.code === -99 || data?.code === -21) throw new Error('SESSION_EXPIRED')
  if (typeof data !== 'object' || data === null || data.code !== 0 || data.data === undefined || data.data === null) {
    throw new Error('INVALID_RESPONSE')
  }
  if (data.data.account === undefined || data.data.account === null) throw new Error('SESSION_EXPIRED')
  // Upstream permits an absent favorites list on a new account.
  const rows: SourceDevice[] = data.data.favos ?? []
  if (!Array.isArray(rows) || rows.length > 128) throw new Error('INVALID_RESPONSE')
  const out: WaterDevice[] = []
  for (const row of rows) {
    if (row === null || typeof row !== 'object') throw new Error('INVALID_RESPONSE')
    const id = typeof row.id === 'string' ? row.id.trim() :
      (typeof row.id === 'number' && Number.isSafeInteger(row.id) ? row.id.toString() : '')
    if (!new RegExp('^[A-Za-z0-9][A-Za-z0-9_-]{5,63}$').test(id) || !new RegExp('[0-9]').test(id)) {
      throw new Error('INVALID_RESPONSE')
    }
    if (!out.some((device: WaterDevice) => device.id === id)) {
      const name = typeof row.name === 'string' ? row.name.trim() : ''
      const safe = name !== 'null' && name.length > 0 && name.length <= 64 &&
        !new RegExp('[\\x00-\\x1f\\x7f-\\x9f\\u202a-\\u202e]|://').test(name)
      out.push(new WaterDevice(id, safe ? name : '饮水设备'))
    }
  }
  return out
}

// Nishi's WaterViewModel.enter / refresh use only this GET, not the pre-start
// status probe. The transport is injected only with an already authorized session.
export async function loadWaterDevices(transport: ProviderTransport): Promise<WaterDevice[]> {
  const reply = await transport.send(new ProviderRequest('water', '/api/v1/ui/app/master'))
  if (reply.status === 401 || reply.status === 403) throw new Error('SESSION_EXPIRED')
  if (reply.status !== 200) throw new Error('INVALID_RESPONSE')
  return decodeWaterDevices(reply.body)
}
