import { deviceInfo } from '@kit.BasicServicesKit'
import { DEBUG } from 'BuildProfile'
import { WashCashier } from './WashOperations'

// The vendor's native libraries ship for ARM64 only. Resolve the SDK before any trade is submitted.
export async function loadCashier(): Promise<WashCashier | undefined> {
  if (DEBUG || !deviceInfo.abiList.includes('arm64') || AppStorage.get<boolean>('nishiDemoMode')) return undefined
  try {
    const sdk = await import('@cashier_alipay/cashiersdk')
    const cashier = new sdk.Pay()
    const bridge: WashCashier = {
      pay: async (order: string): Promise<string> => {
        if (AppStorage.get<boolean>('nishiDemoMode')) return ''
        const response = await cashier.pay(order, true)
        return response.get('resultStatus') ?? ''
      }
    }
    return bridge
  } catch {
    return undefined
  }
}
