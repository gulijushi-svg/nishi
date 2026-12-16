import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { stripTypeScriptTypes } from 'node:module'
const root = new URL('../../entry/src/main/ets/features/services/', import.meta.url)
const source = name => readFileSync(new URL(name, root), 'utf8').replaceAll('\r\n', '\n')
const wash = source('WashParity.ets')
const swift = readFileSync(new URL('../../../ios/NishiApp/Features/Services/WashServiceView.swift', import.meta.url), 'utf8')
const model = await import('data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(source('ServiceParityModel.ts'))).toString('base64'))
const cut = (s, a, b) => {
  const i=s.indexOf(a), j=s.indexOf(b,i+a.length)
  assert.ok(i >= 0 && j > i, a+' → '+b)
  return s.slice(i,j)
}

test('iOS detail uses an actual native dismissible sheet, current device identity and order data', () => {
  assert.match(swift, /\.sheet\(isPresented: \$showDetail/)
  assert.match(swift, /\.sheet\(item: \$openedOrder/)
  assert.match(wash, /\.bindSheet\(this\.washSheetOpen, this\.washSheet\(\)/)
  assert.match(wash, /shouldDismiss: \(action: SheetDismiss\) => \{ if \(!this\.reviewOpen && !this\.paying\) action\.dismiss\(\) \}/)
  assert.match(wash, /this\.detailId !== goodsId \|\| detail\.goodsId !== goodsId/)
  assert.match(wash, /if \(!this\.active \|\| this\.reviewOpen/)
  assert.match(wash, /this\.closeWashSheet\(\)[\s\S]{0,137}nishiContinueTab/)
})

test('an order renders only fields from its current unique record; list price is not represented as paid', () => {
  assert.match(swift, /Section\("订单"\)/)
  for (const [label,key] of [['设备','machine'], ['套餐','mode'], ['下单','created']]) {
    assert.ok(wash.includes(`this.receiptRow('${label}', order.${key})`), label)
  }
  assert.match(wash, /this\.receiptRow\('实付', this\.displayedPrice\(order\.payPrice\)\)/)
  assert.match(wash, /this\.receiptRow\('标价', this\.displayedPrice\(order\.markPrice\)\)/)
  assert.match(wash, /!book\.ordersOutdated/)
  assert.match(wash, /book\.orders\.filter\(\(row: WashOrder\): boolean => row\.id === order\.id\)\.length === 1/)
  assert.match(wash, /if \(order\.finish !== ''\) this\.receiptRow\('完成', order\.finish\)/)
  assert.match(wash, /if \(order\.minutes > 0\) this\.receiptRow\('时长'/)
  assert.match(wash, /if \(order\.lines\.length > 0\)/)
  assert.match(wash, /receiptFor\(order, receipt\)/)
})

test('stepper uses real offered counts, skips duplicate quantities, reaches zero and never estimates price', () => {
  const code = cut(wash, '  private choice(', '  private toggle(')
    .replaceAll('  private ', '  ')
    + cut(wash, '  private nextAddonIndex(', '  @Builder\n  private quantity').replaceAll('  private ', '  ')
  const logic = new Function('WashChoice','addonCopies','changeChoice',
    stripTypeScriptTypes(`class Step { choices: WashChoice[] = []; ${code} }`) + '\nreturn Step;')(
      model.WashChoice, model.addonCopies, model.changeChoice
    )
  const step = new logic()
  const variants = [2, 2, 5, 7].map(count => Object.assign(new model.WashAddon(), {copies:count}))
  const group = new model.WashAddonGroup('测试洗护用品', variants)
  const count = () => step.choice(group).checked ? model.addonCopies(variants[step.shownAddonIndex(group)]) : 0
  assert.equal(count(), 0)
  for (const [action, expected] of [['plus',2], ['plus',5], ['plus',7], ['plus',7], ['minus',5], ['minus',2], ['minus',0], ['minus',0]]) {
    step.stepOfficial(group, action)
    assert.equal(count(), expected)
  }
  assert.match(wash, /this\.displayedPrice\(group\.variants\[this\.shownAddonIndex\(group\)\]\.price\)/)
})

test('timed detail starts unselected, preserves valid duration across ports, covers keys and drops stale @Builder params', () => {
  assert.match(swift, /selectedPortID = available\?\.skuId\s+selectedMinutes = nil/)
  assert.match(swift, /if enabledWashTier\(port, minutes: selectedMinutes \?\? -1\) == nil \{\s+selectedMinutes = nil/)
  assert.match(wash, /const port = initialTimedPort\(detail\)\s+this\.portId = port !== undefined \? port\.id : 0\s+this\.minutes = 0/)
  assert.match(wash, /this\.portId = mode\.id\s+this\.minutes = preserveTimedMinutes\(mode, this\.minutes\)/)
  assert.match(wash, /washTierKey\(this\.portId, tier, this\.minutes === tier\.time\)/)
  assert.doesNotMatch(wash, /private stepButton\(|private tierList\(|private sheetTitle\(label:|private note\(label:/)
  assert.match(wash, /private sheetTitle\(\)/)
  assert.match(wash, /private timed\(\)/)
  assert.match(wash, /private modes\(\)/)
  assert.match(wash, /CampusScanGate/)
  assert.match(wash, /const preservingScan = this\.scanGate\.deactivate\(\)/)
})

test('review uses only real SKU or port tiers and cannot order before the cashier is ready', () => {
  assert.match(wash, /this\.currentDetail\(\) !== detail/)
  assert.match(wash, /prepareReview\(detail, mode, minutes, this\.choices, this\.simple\)/)
  assert.match(wash, /secondaryButton: \{ value: '确认下单并去支付', action:/)
  assert.doesNotMatch(wash, /openLink\(|startAbility\(|https?:\/\/|fetch\(/)
  const confirm = cut(wash, '  private async confirm(', '  private port(')
  assert.ok(confirm.indexOf('if (this.demo)') < confirm.indexOf('await loadCashier()'))
  assert.match(confirm, /await loadCashier\(\)[\s\S]+washCheckout\.confirm\(/)
  assert.match(source('WashPayment.ets'), /DEBUG \|\| !deviceInfo\.abiList\.includes\('arm64'\)/)
  assert.match(source('WashPayment.ets'), /await import\('@cashier_alipay\/cashiersdk'\)/)
  assert.doesNotMatch(source('WashPayment.ets'), /console\.|hilog\./)
})
