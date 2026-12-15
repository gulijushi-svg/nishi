// These are host-side consistency checks, not an ArkTS compiler or a device test.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { posix, sep } from 'node:path'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const main = 'entry/src/main/'
const read = path => readFileSync(new URL(path, root), 'utf8')
// Project metadata is deliberately checked in as strict JSON, a subset of JSON5.
const json = path => JSON.parse(read(path))
const files = dir => readdirSync(new URL(dir, root), { recursive: true })
  .map(name => name.split(sep).join('/'))
const source = new Set(files(main + 'ets/').filter(name => /\.(ets|ts)$/.test(name)))
const app = json('AppScope/app.json5').app
const entry = json(main + 'module.json5').module
const profile = json('build-profile.json5')

test('Default Hvigor target points to the Stage entry for HarmonyOS API 12+', () => {
  const product = profile.app.products.find(product => product.name === 'default')
  assert.equal(product.runtimeOS, 'HarmonyOS')
  assert.equal(product.compatibleSdkVersion, '5.0.0(12)')
  assert.ok(profile.app.buildModeSet.some(mode => mode.name === 'debug'))
  const module = profile.modules.find(module => module.name === entry.name)
  assert.equal(module.srcPath, './entry')
  assert.ok(module.targets.some(target =>
    target.name === 'default' && target.applyToProducts.includes(product.name)))
  const moduleProfile = json('entry/build-profile.json5')
  assert.equal(moduleProfile.apiType, 'stageMode')
  assert.ok(moduleProfile.targets.some(target => target.name === 'default'))
  assert.match(read('hvigorfile.ts'), /\bsystem:\s*appTasks\b/)
  assert.match(read('entry/hvigorfile.ts'), /\bsystem:\s*hapTasks\b/)
  assert.equal(json('hvigor/hvigor-config.json5').modelVersion, json('oh-package.json5').modelVersion)
  assert.equal(json('entry/oh-package.json5').name, entry.name)
})

test('Test build is separate, unsigned and uses only approved capabilities', () => {
  assert.equal(app.bundleName, 'com.fengkao.timetable.harmony')
  // Stage versionName must contain only numbers and periods. OHPM retains the test suffix.
  assert.match(app.versionName, /^\d+\.\d+\.\d+$/)
  assert.equal(app.versionName + '-test', json('oh-package.json5').version)
  assert.equal(app.versionName + '-test', json('entry/oh-package.json5').version)
  assert.ok(Number.isSafeInteger(app.versionCode) && app.versionCode > 0)
  assert.equal(profile.app.signingConfigs?.length ?? 0, 0, 'Keep local IDE signing settings out of source control.')
  assert.ok(profile.app.products.every(product => !product.signingConfig))
  assert.deepEqual(entry.requestPermissions.map(item => item.name).sort(), [
    'ohos.permission.INTERNET', 'ohos.permission.PUBLISH_AGENT_REMINDER'
  ])
  assert.deepEqual(entry.definePermissions ?? [], [])
})

test('ArkUI text and layout can receive the system font scale on a fresh install', () => {
  assert.equal(app.configuration, '$profile:configuration')
  const settings = json('AppScope/resources/base/profile/configuration.json').configuration
  assert.equal(settings.fontSizeScale, 'followSystem')
  assert.equal(settings.fontSizeMaxScale, '2', 'Respect the standard UI font scales up to 200%.')
})

test('Launcher resolves to the registered @Entry page on phone and tablet', () => {
  assert.equal(entry.type, 'entry')
  assert.equal(entry.deliveryWithInstall, true)
  assert.ok(['phone', 'tablet'].every(type => entry.deviceTypes.includes(type)))
  const ability = entry.abilities.find(item => item.name === entry.mainElement)
  assert.equal(ability.exported, true)
  assert.equal(ability.launchType, 'singleton')
  assert.equal(json('AppScope/resources/base/element/string.json').string[0].value, '泥石')
  assert.ok(ability.skills.some(skill =>
    skill.entities.includes('entity.system.home') && skill.actions.includes('ohos.want.action.home')))
  const abilitySource = read(main + ability.srcEntry)
  assert.ok(abilitySource.includes('export default class ' + entry.mainElement + ' extends UIAbility'))
  const page = abilitySource.match(/\.loadContent\(\s*['"]([^'"]+)['"]/)?.[1]
  assert.ok(page, 'EntryAbility must load a page')
  const pages = entry.pages.replace(/^\$profile:/, '')
  const routes = json(main + 'resources/base/profile/' + pages + '.json').src
  assert.ok(routes.includes(page), 'Unregistered startup page: ' + page)
  for (const route of routes) {
    assert.ok(source.has(route + '.ets'), 'Missing route: ' + route)
    assert.match(read(main + 'ets/' + route + '.ets'), /@Entry\b/)
  }
})

test('The preview does not register a substitute external URI handler', () => {
  const handlers = entry.abilities.flatMap(item => item.skills.filter(skill => skill.uris))
  assert.deepEqual(handlers, [])
})

test('Native Form Kit entry points to the declared ArkTS form and supported dimensions', () => {
  const extensions = entry.extensionAbilities.filter(item => item.type === 'form')
  assert.equal(extensions.length, 1)
  const form = extensions[0]
  assert.ok(!form.exported, 'A form extension must not be exposed as a public app entry.')
  assert.match(read(main + form.srcEntry), /extends\s+FormExtensionAbility\b/)
  const metadata = form.metadata.find(item => item.name === 'ohos.extension.form')
  assert.equal(metadata.resource, '$profile:form_config')
  const forms = json(main + 'resources/base/profile/form_config.json').forms
  assert.equal(forms.filter(item => item.isDefault).length, 1)
  assert.deepEqual(forms.map(card => card.defaultDimension), ['2*2', '2*4'])
  for (const card of forms) {
    assert.equal(card.uiSyntax, 'arkts')
    assert.deepEqual(card.supportDimensions, [card.defaultDimension])
    assert.equal(card.updateDuration, 1)
    assert.match(read(main + card.src), /@Entry\b/)
  }
})

test('All local imports resolve with exact path casing', () => {
  for (const file of source) {
    const code = read(main + 'ets/' + file)
    for (const [, path] of code.matchAll(/\b(?:from|import)\s*['"](\.\.?\/[^'"]+)['"]/g)) {
      const target = posix.join(posix.dirname(file), path)
      assert.ok(['', '.ets', '.ts', '/index.ets', '/index.ts'].some(ext => source.has(target + ext)),
        file + ': cannot resolve ' + path)
    }
  }
})

function resourceNames(dir) {
  const resources = new Set()
  if (!existsSync(new URL(dir, root))) return resources
  function add(type, name) {
    const id = type + '.' + name
    assert.ok(!resources.has(id), dir + ': duplicate ' + id)
    resources.add(id)
  }
  for (const file of files(dir)) {
    if (/^element\/.+\.json$/.test(file)) {
      for (const [type, items] of Object.entries(json(dir + file))) {
        for (const item of items) add(type, item.name)
      }
    } else if (/^(media|profile)\/[^/]+\.[^/]+$/.test(file)) {
      add(posix.dirname(file), posix.parse(file).name)
    }
  }
  return resources
}

test('Manifest references and literal $r resources resolve; theme colors have dark variants', () => {
  const global = resourceNames('AppScope/resources/base/')
  const resources = new Set([...global, ...resourceNames(main + 'resources/base/')])
  const dark = resourceNames(main + 'resources/dark/')
  const forms = json(main + 'resources/base/profile/form_config.json')
  for (const [config, available] of [[app, global], [entry, resources], [forms, resources]]) {
    for (const [, type, name] of JSON.stringify(config).matchAll(/\$(\w+):(\w+)/g)) {
      assert.ok(available.has(type + '.' + name), 'Missing ' + type + ':' + name)
    }
  }
  for (const file of source) {
    const code = read(main + 'ets/' + file)
    for (const [, id] of code.matchAll(/\$r\(\s*['"]app\.(\w+\.\w+)['"]/g)) {
      assert.ok(resources.has(id), file + ': missing app.' + id)
    }
  }
  for (const id of dark) assert.ok(resources.has(id), 'Missing base resource: ' + id)
  for (const id of resources) {
    if (id.startsWith('color.')) assert.ok(dark.has(id), 'Missing dark resource: ' + id)
  }
})
