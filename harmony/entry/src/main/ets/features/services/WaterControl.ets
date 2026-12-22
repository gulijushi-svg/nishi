import { WaterClient, WaterDeviceStatus, WaterWashError, waterWashInvalid } from './WaterWashClient'

// Match the iOS ten-second cooldown across pages. Only explicit business rejections admit the alternative payment route.
const OTHER_PAYMENT: string[] = [
  '请先在慧生活798完成支付', '请先在慧生活798完成代扣签约', '请先在慧生活798绑定一卡通账户'
]

export function waterState(status?: WaterDeviceStatus): string {
  if (!status) return '尚未读取状态'
  if (status.offline) return '设备离线'
  if (status.disabled) return '设备已停用'
  return status.available ? '可取水' : '设备使用中'
}

export class WaterControl {
  private until: number = 0
  private sending: boolean = false

  restore(timestamp: number, now: number = Date.now()): void {
    if (Number.isFinite(timestamp) && timestamp > 0 && timestamp <= now) this.until = Math.max(this.until, timestamp + 10000)
  }

  seconds(now: number = Date.now()): number {
    return Math.max(0, Math.ceil((this.until - now) / 1000))
  }

  async start(client: WaterClient, token: string, id: string, current: () => boolean,
    persist: (at: number) => Promise<void>, update: (value: WaterDeviceStatus) => void): Promise<void> {
    if (this.sending || this.seconds() > 0) throw waterWashInvalid('刚发送过启动请求，请先确认设备状态')
    if (!id || !token || !current()) throw new Error('ACCOUNT_CHANGED')
    this.sending = true
    try {
      let status: WaterDeviceStatus
      try {
        status = await client.deviceStatus(token, id)
      } catch (error) {
        if (error instanceof WaterWashError && error.kind === 'session') throw error
        throw waterWashInvalid('无法确认饮水机状态，本次未启动，请稍后刷新')
      }
      if (!current()) throw new Error('ACCOUNT_CHANGED')
      update(status)
      if (!status.available) throw waterWashInvalid(waterState(status) + '，本次未启动')
      const at = Date.now()
      await persist(at)
      this.restore(at)
      if (!current()) throw new Error('ACCOUNT_CHANGED')
      try {
        await client.startDevice(token, id, 91)
      } catch (error) {
        if (!current()) throw new Error('ACCOUNT_CHANGED')
        if (!(error instanceof WaterWashError) || error.kind !== 'server' || !OTHER_PAYMENT.includes(error.message)) {
          throw error as Error
        }
        try {
          await client.startDevice(token, id, 21)
        } catch (alternative) {
          if (alternative instanceof WaterWashError && alternative.kind === 'server') throw error
          throw alternative as Error
        }
      }
    } finally {
      this.sending = false
    }
  }
}

export const waterControl = new WaterControl()
