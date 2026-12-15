import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
const app = new URL('../../entry/src/main/ets/features/services/', import.meta.url)
const ui = readFileSync(new URL('ElectricityParity.ets', app), 'utf8')
const dialog = readFileSync(new URL('ElectricityServiceDialog.ets', app), 'utf8')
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
    "this.cardTitle('楼栋搜索')","this.cardTitle('搜索结果')"])
  assert.match(ui, /if \(this\.room\(\) === undefined\) \{\s*this\.unbound\(\)/)
})

test('the form does not take an account or claim a lookup when the real service is unavailable', () => {
  assert.match(ui, /未接通完美校园，不会收集户号或绑定宿舍/)
  assert.match(ui, /当前无法读取楼栋列表/)
  assert.match(ui, /TextInput\(\{ placeholder: label \}\)[\s\S]{0,390}\.enabled\(false\)/)
  assert.match(ui, /this\.searchDisabled\('查询已绑定房间'\)/)
  assert.match(ui, /this\.searchDisabled\('搜索楼栋'\)/)
  assert.doesNotMatch(ui, /https?:\/\/|startAbility\(|fetch\(|\.onChange\(/)
  assert.match(dialog, /this\.link\('解绑', false/)
})

test('bound view preserves verified data, room changes are local, and threshold saves remain safe', () => {
  assert.match(reference, /size: 48, weight: \.bold, design: \.rounded/)
  assert.match(ui, /Text\(room\.remaining\.toFixed\(2\)[\s\S]{0,68}\.fontSize\(48\)/)
  assert.match(ui, /room\.power === '断电'/)
  assert.match(ui, /供电状态未核实/)
  assert.match(ui, /this\.selectedRoom = index/)
  assert.match(ui, /onSave: \(value: number\): Promise<boolean> => this\.saveThreshold\(value\)/)
  assert.match(ui, /await file\.flush\(\)/)
  assert.match(ui, /this\.saving \|\| this\.dialog !== 'threshold'/)
  assert.match(ui, /暂不发送通知/)
})
