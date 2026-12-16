// These are host-side consistency checks, not an ArkTS compiler or a device test.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { posix, sep } from 'node:path'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'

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

// DevEco can add machine-local signing settings. Discard those fields in memory
// before checking the rest of the project. Never print a profile or a parser
// exception, since either can contain private data from the IDE.
function inspectProfile(text) {
  try {
    const profile = JSON.parse(text)
    const settings = profile.app
    let unsigned = !Object.hasOwn(settings, 'signingConfigs') ||
      (Array.isArray(settings.signingConfigs) && settings.signingConfigs.length === 0)
    delete settings.signingConfigs
    for (const product of settings.products) {
      if (Object.hasOwn(product, 'signingConfig')) unsigned = false
      delete product.signingConfig
    }
    return { profile, unsigned }
  } catch {
    throw new Error('Cannot validate the HarmonyOS project profile. Check its JSON and product definitions.')
  }
}

function indexedProfile() {
  const git = (...args) => spawnSync('git', args, {
    cwd: root, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore']
  })
  const repo = git('rev-parse', '--is-inside-work-tree')
  if (repo.status !== 0 || repo.stdout.trim() !== 'true') return undefined
  // A missing or conflicted index entry inside a checkout must fail the test.
  const staged = git('cat-file', 'blob', ':./build-profile.json5')
  if (staged.status !== 0) throw new Error('Could not verify the staged HarmonyOS project profile.')
  return inspectProfile(staged.stdout)
}

function checkProfile(local, indexed) {
  if (!(indexed ?? local).unsigned) {
    throw new Error('Keep the project unsigned in the Git index and in source distributions without Git.')
  }
  if (indexed && !isDeepStrictEqual(local.profile, indexed.profile)) {
    throw new Error('The worktree and Git index differ outside the local signing settings.')
  }
  return (indexed ?? local).profile
}

test('Project checks reject staged signing, unsigned metadata drift and signed archives', () => {
  // No files, Git operations or real IDE values are used for these failure cases.
  const clean = inspectProfile('{"app":{"products":[{}],"signingConfigs":[]}}')
  const config = inspectProfile('{"app":{"products":[{}],"signingConfigs":[{}]}}')
  const reference = inspectProfile('{"app":{"products":[{"signingConfig":""}]}}')
  const changed = inspectProfile('{"app":{"products":[{"name":"other"}]}}')
  assert.doesNotThrow(() => checkProfile(clean))
  assert.doesNotThrow(() => checkProfile(config, clean))
  assert.throws(() => checkProfile(config), /unsigned/)
  assert.throws(() => checkProfile(clean, config), /unsigned/)
  assert.throws(() => checkProfile(clean, reference), /unsigned/)
  assert.throws(() => checkProfile(changed, clean), /differ outside/)
  assert.throws(() => inspectProfile('invalid'), /^Error: Cannot validate the HarmonyOS project profile\./)
})

test('Default Hvigor target points to the Stage entry for HarmonyOS API 12+', () => {
  const profile = checkProfile(inspectProfile(read('build-profile.json5')), indexedProfile())
  const product = profile.app.products.find(product => product.name === 'default')
  assert.ok(product?.runtimeOS === 'HarmonyOS')
  assert.ok(product.compatibleSdkVersion === '5.0.0(12)')
  assert.ok(profile.app.buildModeSet.some(mode => mode.name === 'debug'))
  const module = profile.modules.find(module => module.name === entry.name)
  assert.ok(module?.srcPath === './entry')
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

test('The Stage app uses the registered bundle, release version and approved capabilities', () => {
  assert.equal(app.bundleName, 'nishi.harmon.zznu')
  assert.equal(app.versionName, '1.3.2')
  assert.equal(app.versionCode, 55)
  // Internal OHPM package metadata retains the test suffix.
  assert.equal(app.versionName + '-test', json('oh-package.json5').version)
  assert.equal(app.versionName + '-test', json('entry/oh-package.json5').version)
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
