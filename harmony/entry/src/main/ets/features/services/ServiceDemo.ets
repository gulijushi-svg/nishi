import { ElectricityRoom, ElectricitySnapshot, WashDetail, WashDevice, WashOrder, WashSku, WashSnapshot } from './ServiceParityModel'
import { WaterDevice } from './WaterParityRead'

// Mirrors DemoFixtures.swift and DemoServices.swift. Never persist or pass a demo identifier to a provider.
export function demoElectricity(): ElectricitySnapshot {
  const room = new ElectricityRoom()
  room.name = '东校区 · 3号公寓 412'
  room.remaining = 42.6
  room.used = 158.4
  room.power = '供电'
  room.verify = 'DEMO-ROOM-412'
  const snapshot = new ElectricitySnapshot()
  snapshot.rooms = [room]
  snapshot.fetchedAt = Date.now() - 600000
  return snapshot
}

class DemoCampus {
  devices: WaterDevice[] = [
    new WaterDevice('DEMO-WATER-01', '示例饮水机 · 教学楼一层'),
    new WaterDevice('DEMO-WATER-02', '示例饮水机 · 图书馆二层')
  ]
  selected: string = 'DEMO-WATER-01'
  until: number = 0
  electricityRoomId: string = 'DEMO-ROOM-412'
}

export const demoCampus = new DemoCampus()

export function resetDemoCampus(): void {
  const initial = new DemoCampus()
  demoCampus.devices = initial.devices
  demoCampus.selected = initial.selected
  demoCampus.until = 0
  demoCampus.electricityRoomId = initial.electricityRoomId
}

export function demoWater(): WaterDevice[] {
  return demoCampus.devices.slice()
}

export function addDemoWater(id: string): void {
  if (!demoCampus.devices.some((item: WaterDevice): boolean => item.id === id)) {
    demoCampus.devices.push(new WaterDevice(id, '示例饮水机 · 手动添加'))
  }
  demoCampus.selected = id
}

export function demoWash(): WashSnapshot {
  const result = new WashSnapshot()
  const names = ['洗衣机 01 · 滚筒', '洗衣机 02 · 滚筒', '烘干机 03']
  result.devices = names.map((name: string, index: number): WashDevice => {
    const row = new WashDevice()
    row.goodsId = index + 101
    row.goodsName = name
    row.orgName = '东校区 · 3号公寓洗衣房'
    row.workStatus = index === 2 ? 20 : 10
    return row
  })
  result.orders = ['ORD20261201001', 'ORD20261128002'].map((id: string, index: number): WashOrder => {
    const row = new WashOrder()
    row.id = id
    row.created = index === 0 ? '今天 14:20' : '11-28 20:10'
    row.state = index + 3
    row.machine = names[index * 2]
    row.mode = index === 0 ? '标准洗' : '低温烘干'
    row.markPrice = index === 0 ? '4.00' : '3.00'
    row.minutes = index === 0 ? 35 : 30
    row.payPrice = '3.00'
    return row
  })
  return result
}

export function demoDetail(device: WashDevice): WashDetail {
  const detail = new WashDetail()
  detail.goodsId = device.goodsId
  detail.orgId = 1
  detail.name = device.goodsName
  detail.orgName = device.orgName
  detail.modes = ['标准洗', '大件洗'].map((name: string, index: number): WashSku => {
    const row = new WashSku()
    row.id = index + 1
    row.name = name
    row.price = index === 0 ? '3.00' : '5.00'
    row.feature = index === 0 ? '约 35 分钟' : '约 50 分钟'
    row.unit = '次'
    return row
  })
  return detail
}
