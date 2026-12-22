import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { TabGuard } from '../../entry/src/main/ets/ui/TabGuard.ts'

// Run the real navigation handlers, leaving only ArkUI's view tree and scroller mocked.
const ets = new URL('../../entry/src/main/ets/', import.meta.url)
function handlers(file, names, props) {
  const source = readFileSync(new URL(file, ets), 'utf8')
  const methods = names.map(name => {
    const start = source.indexOf('  private ' + name + '(')
    assert.ok(start !== -1, name)
    return source.slice(start, source.indexOf('\n  }', start) + 4)
  })
  const storage = new Map()
  const AppStorage = { get: key => storage.get(key), setOrCreate: (key, value) => storage.set(key, value) }
  const body = stripTypeScriptTypes('class View {\n' + methods.join('\n') + '\n}')
  const view = Function('AppStorage', 'Edge', body + '\nreturn new View()')(AppStorage, { Top: 'top' })
  return { view: Object.assign(view, props), storage }
}

test('rapid root taps never replace the retained pages or replay a previous deep link', () => {
  const events = ['nishiHomeReset', 'nishiScheduleToday', 'nishiStudyReset', 'nishiServiceReset', 'nishiProfileReset']
  for (const [tab, key] of events.entries()) {
    const { view, storage } = handlers('pages/Index.ets', ['selectTab', 'commitTab'], {
      tab, guard: new TabGuard(), isEditing: () => false,
      scheduleVersion: 1, studyVersion: 2, serviceVersion: 3, profileVersion: 4,
      profileDestination: 'teaching', serviceDestination: 'wash'
    })
    for (let n = 0; n < 16; n++) view.selectTab(tab)
    assert.equal(view.tab, tab)
    assert.equal(storage.get(key), 16)
    assert.deepEqual([view.scheduleVersion, view.studyVersion, view.serviceVersion, view.profileVersion], [1, 2, 3, 4])
    view.selectTab((tab + 1) % 5)
    assert.equal(storage.get(key), 16)
    assert.equal(view.tab, (tab + 1) % 5)
  }
})

test('hidden tabs remove all descendants from hit testing, including the topmost Profile list', () => {
  const source = readFileSync(new URL('pages/Index.ets', ets), 'utf8')
  const mounted = [...source.matchAll(/\.visibility\(this\.tab === (\d) \? Visibility.Visible : Visibility.Hidden\)/g)]
  assert.deepEqual(mounted.map(match => Number(match[1])), [0, 1, 2, 3, 4])
  assert.doesNotMatch(source, /\.hitTestBehavior\(this\.tab === \d/)
})

test('a tap while editing asks the editor to close without sending a root reset', () => {
  let closes = 0
  const { view, storage } = handlers('pages/Index.ets', ['selectTab', 'commitTab'], {
    tab: 4, guard: new TabGuard(), isEditing: () => true, requestClose: () => { closes++ }
  })
  view.selectTab(4)
  assert.equal(closes, 1)
  assert.equal(storage.size, 0)
})

test('profile reselect is idle at the top, scrolls an offset list, and pops a deep detail once', () => {
  let yOffset = 0
  const scrolls = []
  const pages = ['home']
  const { view, storage } = handlers('features/profile/ProfilePage.ets', ['returnHome', 'publishEditing'], {
    alive: true, active: true, scrollMounted: true, pages, page: 'home', campusDetail: () => false,
    scrollController: { currentOffset: () => ({ yOffset }), scrollEdge: edge => { scrolls.push(edge); yOffset = 0 } }
  })
  for (let i = 0; i < 16; i++) view.returnHome()
  assert.equal(view.pages, pages)
  assert.deepEqual(scrolls, [])
  yOffset = 340
  view.returnHome()
  assert.deepEqual(scrolls, ['top'])
  view.pages = ['home', 'about', 'licenses']
  view.page = 'licenses'
  view.returnHome()
  assert.deepEqual(view.pages, ['home'])
  assert.equal(view.page, 'home')
  assert.equal(storage.get('nishiProfileNested'), false)
  assert.deepEqual(scrolls, ['top'])
})

test('the embedded service inside Profile ignores a dock reset meant for the services hub', () => {
  const calls = []
  const { view } = handlers('features/services/ServicesPage.ets', ['returnToHub'], {
    alive: true, active: true, embedded: true, tab: 'wash', select: target => calls.push(target)
  })
  view.returnToHub()
  assert.deepEqual(calls, [])
  view.embedded = false
  view.returnToHub()
  assert.deepEqual(calls, [''])
})
