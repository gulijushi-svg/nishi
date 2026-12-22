import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const app = new URL('../../entry/src/main/ets/features/services/', import.meta.url)
const ui = readFileSync(new URL('ElectricityParity.ets', app), 'utf8')
const session = readFileSync(new URL('ServiceSession.ets', app), 'utf8')
const reference = readFileSync(new URL('../../../ios/NishiApp/Features/Services/ElectricityBindView.swift', import.meta.url), 'utf8')
const inOrder = (source, values) => {
  let last = -1
  for (const item of values) {
    const index = source.indexOf(item, last + 1)
    assert.ok(index > last, item)
    last = index
  }
}

test('unbound electricity puts the iOS account, search, and results cards in the original order', () => {
  assert.match(reference, /Text\("绑定宿舍电费"\)/)
  assert.match(reference, /\.navigationTitle\("宿舍电费"\)/)
  inOrder(reference.slice(reference.indexOf('private var bindForm')), ['Text("户号")','Text("楼栋搜索")','搜索结果'])
  inOrder(ui.slice(ui.indexOf('  private unbound()')), ["'绑定宿舍电费'","this.cardTitle('户号')",
    "this.cardTitle('楼栋搜索')","'搜索结果'"])
  assert.match(ui, /if \(this\.room\(\) === undefined\) \{\s*this\.unbound\(\)/)
})

test('building search may be anonymous but binding requires an account, current session and confirmation', () => {
  assert.match(ui, /await searchElectricity\(electricityClient, this\.account, this\.query/)
  const confirm = ui.slice(ui.indexOf('  private confirmRoom('), ui.indexOf('  private async bind('))
  inOrder(confirm, ['electricityAccountNormalize', 'if (!account)', 'showAlertDialog', "value: '取消'", "value: '绑定'",
    "generation === serviceGeneration('electricity')", 'this.bind(account, room)'])
  assert.doesNotMatch(ui, /https?:\/\/|startAbility\(|fetch\(/)
  assert.match(ui, /\.enabled\(!this\.busy && !this\.demo\)/)
  assert.match(ui, /await electricityClient\.bindRoom/)
  assert.match(ui, /if \(result\.kind !== 'success'\)/)
  assert.match(session, /if \(generation !== power\.generation\) return ''/)
  assert.match(session, /powerData\.offline = true/)
})

test('bound view preserves verified values, selected room and a separate offline indicator', () => {
  const services = readFileSync(new URL('ServicesPage.ets', app), 'utf8')
  assert.match(reference, /size: 48, weight: \.bold, design: \.rounded/)
  assert.match(reference, /@State private var heroRoomID: String\?/)
  assert.match(ui, /Text\(this\.room\(\)!\.remaining\.toFixed\(2\)[\s\S]{0,68}\.fontSize\(48\)/)
  assert.match(ui, /room\.power === '断电'/)
  assert.match(ui, /供电状态未核实/)
  assert.match(ui, /@State private selectedRoomId: string = ''/)
  assert.match(ui, /resolveElectricityRoom\(this\.snapshot, this\.selectedRoomId\)/)
  assert.match(ui, /electricityRoomId\(room\)/)
  assert.match(ui, /else selectedElectricity\(room\)/)
  assert.match(ui, /this\.snapshot\?\.offline === true/)
  assert.doesNotMatch(ui, /private roomCard\(room:|private roomPicker\(rooms:|private hint\(text:/)
  assert.match(services, /resolveElectricityRoom\(this\.electricitySnapshot, this\.selectedRoomId\)/)
  assert.match(services, /preferredElectricityRoomId\(\)/)
  assert.match(session, /nishiElectricityRemaining/)
  assert.match(session, /nishiElectricityRoomId/)
  assert.match(session, /export function campusModeChanged\(enabled: boolean\): void/)
})
