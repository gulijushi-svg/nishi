import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { beforeEach, test } from 'node:test'

// Execute the actual (non-UI) ArkTS methods against host stand-ins, never a real
// notification service. A device is still required for OS lifecycle verification.
const src = new URL('../entry/src/main/ets/', import.meta.url)
function sourceOf(file) {
  const code = readFileSync(new URL(file, src), 'utf8').replace(/^import .+$/gm, '')
  return stripTypeScriptTypes(code)
}
async function hostModule(file, standIns = '') {
  const host = standIns + '\n' + sourceOf(file)
  return import('data:text/javascript;base64,' + Buffer.from(host).toString('base64'))
}
const policy = await hostModule('shared/ReminderPolicy.ets')
const entry = await hostModule('entryability/EntryAbility.ets', [
  'export const routes = []',
  'const AppStorage = { setOrCreate(key, value) { routes.push([key, value]) } }',
  'class UIAbility {}',
  'const ConfigurationConstant = { ColorMode: { COLOR_MODE_NOT_SET: -1 } }',
  'const hilog = { warn() {}, error() {} }',
  "import { localDestination } from '" + new URL('widget/LaunchModel.ts', src).href + "'",
  sourceOf('widget/FormRoute.ets')
].join('\n'))

beforeEach(() => { entry.routes.length = 0 })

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

test('Cold and warm starts deliver wants, invalid parameters do not prevent window creation', () => {
  const ability = new entry.default()
  const modes = []
  ability.context = { getApplicationContext: () => ({ setColorMode: mode => modes.push(mode) }) }
  const cold = policy.reminderTarget({ applicationInfo: { name: 'org.example.test' } }, 'study', 42)
  const warm = { parameters: { params: JSON.stringify({ nishiRoute: 'schedule' }) } }
  ability.onCreate(cold)
  ability.onNewWant(warm)
  ability.onNewWant(policy.reminderTarget({ applicationInfo: { name: 'org.example.test' } }, 'tasks'))
  ability.onNewWant({ parameters: { nishiReminder: 'pay', params: 'not json' } })
  ability.onNewWant({ parameters: { params: JSON.stringify({ nishiRoute: 'https://example.invalid' }) } })
  ability.onNewWant(null)
  const loaded = []
  ability.onWindowStageCreate({ loadContent: (page, cb) => { loaded.push(page); cb({ code: 0 }) } })
  assert.deepEqual(entry.routes, [['nishiFontScale', 1], ['nishiLaunchRoute', 'courseNote:42'], ['nishiLaunchRoute', 'schedule'],
    ['nishiLaunchRoute', 'schedule']])
  assert.deepEqual(modes, [-1])
  assert.deepEqual(loaded, ['pages/Index'])
})

test('Foreground launch does not create pre-class alarms or request notifications', () => {
  const ability = new entry.default()
  assert.equal(typeof ability.onForeground, 'undefined')
})

test('System text scale crosses no network and updates the native layout model', () => {
  const ability = new entry.default()
  ability.context = { config: { fontSizeScale: 1.25 } }
  ability.onCreate({})
  ability.onConfigurationUpdate({ fontSizeScale: 1.65 })
  ability.onConfigurationUpdate({ fontSizeScale: -1 })
  assert.deepEqual(entry.routes, [['nishiFontScale', 1.25], ['nishiFontScale', 1.65], ['nishiFontScale', 1]])
})

test('A preview does not claim a third-party or spotty replacement activity route', () => {
  const ability = new entry.default()
  ability.onNewWant({ action: 'ohos.want.action.viewData',
    uri: 'nishi://pocket/activity/79?sid=2', parameters: { nishiReminder: 'study' } })
  assert.deepEqual(entry.routes, [])
})
