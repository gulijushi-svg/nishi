import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { root, useHostKits } from './integration/host-kits.mjs'

// Execute the real Ability and Preferences adapters, not their reimplementations.
// These stand-ins check call order and rollback; only DevEco/device can prove first-pixel rendering.
const events = []
const storage = new Map()
let disk
let cache
let version
let rejectReads
let failFlush
let stageReady
let rejectModes
const prefs = {
  getSync(key, fallback) {
    assert.equal(key, 'appearance')
    if (rejectReads) throw Error('unreadable local file')
    events.push(['pref:get'])
    return cache ?? fallback
  },
  async get(key, fallback) { return prefs.getSync(key, fallback) },
  async put(key, value) {
    assert.equal(key, 'appearance')
    events.push(['pref:put', value])
    cache = value
  },
  async flush() {
    events.push(['pref:flush'])
    if (failFlush > 0) {
      failFlush--
      throw Error('disk unavailable')
    }
    disk = cache
  }
}
function getPreferences(_ctx, options) {
  assert.deepEqual(options, { name: 'nishi_app_appearance' })
  return prefs
}
function noteStorage(key, value) {
  storage.set(key, value)
  events.push([key, value])
}
globalThis.AppStorage = { setOrCreate: noteStorage, get: key => storage.get(key) }
useHostKits({
  '@kit.AbilityKit': {
    AbilityConstant: {}, Configuration: {}, Want: {}, common: {},
    UIAbility: class UIAbility {},
    ConfigurationConstant: { ColorMode: { COLOR_MODE_NOT_SET: -1, COLOR_MODE_DARK: 0, COLOR_MODE_LIGHT: 1 } },
    bundleManager: {
      BundleFlag: { GET_BUNDLE_INFO_DEFAULT: 0 },
      getBundleInfoForSelfSync(flags) {
        assert.equal(flags, 0)
        events.push(['package:self'])
        if (version instanceof Error) throw version
        return { versionName: version, versionCode: 99999 }
      }
    }
  },
  '@kit.ArkData': {
    preferences: {
      getPreferencesSync: getPreferences, getPreferences,
      async removePreferencesFromCache(_ctx, name) {
        assert.equal(name, 'nishi_app_appearance')
        cache = disk
      }
    }
  },
  '@kit.ArkUI': { window: {} },
  '@kit.BasicServicesKit': { BusinessError: {} },
  '@kit.BackgroundTasksKit': { reminderAgentManager: {} },
  '@kit.PerformanceAnalysisKit': { hilog: { warn() {}, error() {} } }
})
const { default: EntryAbility } = await import(new URL('entryability/EntryAbility.ets', root))
const policy = await import(new URL('shared/ReminderPolicy.ets', root))
const { homeShortcutColumns } = await import(new URL('ui/HomeModel.ts', root))
const appearance = await import(new URL('features/profile/ProfilePreferences.ets', root))

beforeEach(() => {
  events.length = 0
  storage.clear()
  disk = undefined
  cache = undefined
  version = '9.7.2.13'
  rejectReads = false
  stageReady = false
  rejectModes = () => false
  failFlush = 0
})

function abilityAt(fontSizeScale) {
  const ability = new EntryAbility()
  ability.context = {
    config: { fontSizeScale },
    getApplicationContext: () => ({
      setColorMode(mode) {
        events.push(['mode', mode])
        if (rejectModes(mode)) throw Error('platform cannot apply color yet')
      }
    })
  }
  return ability
}
function load(ability, code = 0) {
  ability.onWindowStageCreate({ loadContent(page, cb) {
    events.push(['load', page, storage.get('nishiAppAppearance'), storage.get('nishiFontScale')])
    stageReady = true
    cb({ code })
  } })
}
function storedPreference(value) {
  disk = value
  cache = value
}
function getEvents(key) {
  return events.filter(([name]) => name === key)
}

test('Reminder budgets respect the API 12 limit and reserve one safe replacement slot', () => {
  assert.equal(policy.NOTE_REMINDER_LIMIT, 29)
  assert.equal(policy.COURSE_REMINDER_LIMIT, undefined)
  assert.equal(policy.LAUNDRY_REMINDER_LIMIT, undefined)
})

test('Reminder taps target the installed app and carry only an approved local destination', () => {
  const context = { applicationInfo: { name: 'org.example.localtest' } }
  const home = { pkgName: 'org.example.localtest', abilityName: 'EntryAbility' }
  for (const page of ['study', 'tasks']) {
    assert.deepEqual(policy.reminderTarget(context, page), { ...home, parameters: { nishiReminder: page } })
  }
  for (const page of ['', 'pay', 'laundry', 'schedule', 'https://example.invalid/', 'study?token=abc', 'tasks?other=1', 'laundry\n']) {
    assert.deepEqual(policy.reminderTarget(context, page), home)
  }
})

test('A saved numeric note ID is the only additional data that can leave in a note intent', () => {
  const context = { applicationInfo: { name: 'org.example.localtest' } }
  assert.deepEqual(policy.reminderTarget(context, 'study', 42).parameters, {
    nishiReminder: 'study', nishiCourseNoteId: 42
  })
  for (const unsafe of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, '42']) {
    assert.deepEqual(policy.reminderTarget(context, 'study', unsafe).parameters, { nishiReminder: 'study' })
  }
  assert.deepEqual(policy.reminderTarget(context, 'tasks', 42).parameters, { nishiReminder: 'tasks' })
})

test('Cold and warm starts deliver note and card intents; invalid wants cannot prevent window creation', () => {
  const ability = abilityAt(1)
  const cold = policy.reminderTarget({ applicationInfo: { name: 'org.example.test' } }, 'study', 42)
  const warm = { parameters: { params: JSON.stringify({ nishiRoute: 'schedule' }) } }
  ability.onCreate(cold)
  ability.onNewWant(warm)
  ability.onNewWant(policy.reminderTarget({ applicationInfo: { name: 'org.example.test' } }, 'tasks'))
  ability.onNewWant({ parameters: { nishiReminder: 'pay', params: 'not json' } })
  ability.onNewWant({ parameters: { params: JSON.stringify({ nishiRoute: 'https://example.invalid' }) } })
  ability.onNewWant(null)
  load(ability)
  assert.deepEqual(getEvents('nishiLaunchRoute'), [
    ['nishiLaunchRoute', 'courseNote:42'], ['nishiLaunchRoute', 'schedule'], ['nishiLaunchRoute', 'schedule']
  ])
  assert.deepEqual(getEvents('load'), [['load', 'pages/Index', 'system', 1]])
})

test('Saved light, dark, and follow-system modes take effect before each new home without opening Profile', () => {
  for (const [saved, native] of [['light', 1], ['dark', 0], ['system', -1]]) {
    storedPreference(saved)
    storage.clear()
    events.length = 0
    const ability = abilityAt(1.6)
    ability.onCreate({})
    load(ability)
    assert.deepEqual(getEvents('mode'), [['mode', native]])
    assert.deepEqual(getEvents('load'), [['load', 'pages/Index', saved, 1.6]])
    assert.ok(events.findIndex(([event]) => event === 'mode') < events.findIndex(([event]) => event === 'load'))
    assert.deepEqual(getEvents('pref:put'), [])
  }
})

test('Missing, malformed and unreadable appearance preferences fall back to system without overwriting the file', () => {
  for (const initial of [undefined, true, 'forcedDusk', 'dark']) {
    storedPreference(initial)
    rejectReads = initial === 'dark'
    events.length = 0
    const ability = abilityAt(1.75)
    ability.onCreate({})
    load(ability)
    assert.deepEqual(getEvents('mode'), [['mode', -1]])
    assert.deepEqual(getEvents('load'), [['load', 'pages/Index', 'system', 1.75]])
    assert.equal(disk, initial)
    assert.deepEqual(getEvents('pref:put'), [])
  }
})

test('A native pre-window color error retries once when the window is loaded and preserves the saved mode', () => {
  storedPreference('dark')
  rejectModes = mode => mode === 0 && !stageReady
  const ability = abilityAt(1.75)
  ability.onCreate({})
  load(ability)
  assert.deepEqual(getEvents('mode'), [['mode', 0], ['mode', -1], ['mode', 0]])
  assert.deepEqual(getEvents('load'), [['load', 'pages/Index', 'system', 1.75]])
  assert.equal(storage.get('nishiAppAppearance'), 'dark')
  assert.equal(disk, 'dark')
})

test('An entirely unsupported native color setter cannot stop the window or erase the saved preference', () => {
  storedPreference('light')
  rejectModes = () => true
  const ability = abilityAt(1.45)
  ability.onCreate({})
  load(ability)
  assert.deepEqual(getEvents('mode'), [['mode', 1], ['mode', -1], ['mode', 1], ['mode', -1]])
  assert.deepEqual(getEvents('load'), [['load', 'pages/Index', 'system', 1.45]])
  assert.equal(disk, 'light')
  load(ability)
  assert.equal(getEvents('mode').length, 4)
})

test('A failed loadContent callback never attempts a late native color reset', () => {
  storedPreference('dark')
  rejectModes = mode => mode === 0
  const ability = abilityAt(1)
  ability.onCreate({})
  load(ability, 123)
  assert.deepEqual(getEvents('mode'), [['mode', 0], ['mode', -1]])
})

test('The version comes only from the running package and never uses a stale fallback', () => {
  for (const [input, expected] of [
    ['3.18.4', '3.18.4'], ['7.0.4.12', '7.0.4.12'], ['2.0_preview', '2.0_preview'],
    ['', ''], [undefined, ''], [123, ''], ['2.0\n', ''], ['https://example.invalid/', ''],
    ['x'.repeat(128), ''], [Error('metadata unavailable'), '']
  ]) {
    version = input
    const ability = abilityAt(1)
    ability.onCreate({})
    assert.equal(storage.get('nishiVersionName'), expected)
  }
  assert.equal(getEvents('package:self').length, 10)
})

test('A settings write restores the selected mode across a fresh ability without relying on any UI', async () => {
  const first = abilityAt(1)
  first.onCreate({})
  await appearance.saveAppearance(first.context, 'dark')
  assert.equal(disk, 'dark')
  storage.clear()
  events.length = 0
  const second = abilityAt(1.6)
  second.onCreate({})
  load(second)
  assert.deepEqual(getEvents('mode'), [['mode', 0]])
  assert.deepEqual(getEvents('load'), [['load', 'pages/Index', 'dark', 1.6]])
  await appearance.saveAppearance(second.context, 'system')
  assert.equal(storage.get('nishiAppAppearance'), 'system')
  assert.equal(disk, 'system')
})

test('Rejected native modes and failed writes do not advertise or restore the rejected choice', async () => {
  storedPreference('light')
  const ability = abilityAt(1)
  ability.onCreate({})
  rejectModes = mode => mode === 0
  await assert.rejects(appearance.saveAppearance(ability.context, 'dark'), /THEME_APPLY_FAILED/)
  assert.equal(disk, 'light')
  assert.deepEqual(getEvents('pref:put'), [])

  rejectModes = () => false
  failFlush = 1
  await assert.rejects(appearance.saveAppearance(ability.context, 'dark'), /THEME_FAILED/)
  assert.deepEqual(getEvents('mode'), [['mode', 1], ['mode', 0], ['mode', 0], ['mode', 1]])
  assert.deepEqual(getEvents('pref:put'), [['pref:put', 'dark'], ['pref:put', 'light']])
  assert.equal(storage.get('nishiAppAppearance'), 'light')
  assert.equal(disk, 'light')
})

test('Overlapping writes cannot leave the selected color out of sync with preferences', async () => {
  storedPreference('light')
  const ability = abilityAt(1)
  ability.onCreate({})
  const changing = appearance.saveAppearance(ability.context, 'dark')
  await assert.rejects(appearance.saveAppearance(ability.context, 'system'), /THEME_BUSY/)
  await changing
  assert.equal(storage.get('nishiAppAppearance'), 'dark')
  assert.equal(disk, 'dark')
})

test('Foreground launch does not create pre-class alarms or request notifications', () => {
  const ability = abilityAt(1)
  assert.equal(typeof ability.onForeground, 'undefined')
})

test('Color-only configuration does not reset large fonts; real font changes propagate to layouts', () => {
  storedPreference('dark')
  const ability = abilityAt(1.5)
  ability.onCreate({})
  ability.onConfigurationUpdate({ colorMode: 0 })
  assert.equal(homeShortcutColumns(720, storage.get('nishiFontScale')), 1)
  ability.onConfigurationUpdate({ fontSizeScale: 1.65 })
  ability.onConfigurationUpdate({ colorMode: 1 })
  assert.equal(homeShortcutColumns(720, storage.get('nishiFontScale')), 1)
  ability.onConfigurationUpdate({ fontSizeScale: -1 })
  assert.equal(homeShortcutColumns(720, storage.get('nishiFontScale')), 2)
  assert.deepEqual(getEvents('nishiFontScale'), [
    ['nishiFontScale', 1.5], ['nishiFontScale', 1.65], ['nishiFontScale', 1]
  ])
  assert.deepEqual(getEvents('mode'), [['mode', 0]])
})

test('A preview does not claim a third-party or spotty replacement activity route', () => {
  const ability = abilityAt(1)
  ability.onNewWant({ action: 'ohos.want.action.viewData',
    uri: 'nishi://pocket/activity/79?sid=2', parameters: { nishiReminder: 'study' } })
  assert.deepEqual(getEvents('nishiLaunchRoute'), [])
})
