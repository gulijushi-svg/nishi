import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'

const endpoint = 'https://api.github.com/repos/gulijushi-svg/nishi/releases/latest'
const assetRoot = 'https://github.com/gulijushi-svg/nishi/releases/download'
const latest = 'v1.10.3'
const nishiAsset = (name, tag = latest, changes = {}) => ({
  name, size: 4096, state: 'uploaded', browser_download_url: `${assetRoot}/${tag}/${name}`, ...changes
})
const body = (assets = [], tag = latest, changes = {}) =>
  JSON.stringify({ tag_name: tag, draft: false, prerelease: false, assets, ...changes })
const valid = nishiAsset('nishi-harmonyos-1.10.3-signed.hap')
const trace = []
let state

function response(statusCode, string, bytes = new ArrayBuffer(string.length)) {
  return {
    body: bytes, statusCode,
    toString() { trace.push(['decoded']); return string }
  }
}

useHostKits({
  '@kit.RemoteCommunicationKit': {
    rcp: {
      Request: class {
        constructor(url, method, headers) {
          trace.push(['request', url, method, headers])
        }
      },
      createSession(options) {
        trace.push(['session', options])
        if (state === 'session-error') throw new Error('Detailed network state is not published')
        return {
          async fetch() {
            if (state === 'fetch-error') throw new Error('Detailed network state is not published')
            return state
          },
          close() { trace.push(['close']) }
        }
      }
    }
  }
})

const { evaluateRelease, MAX_RELEASE_BYTES, RELEASE_READ_FAILED } =
  await import(new URL('features/update/ReleaseStatus.ts', root))
const { checkHarmonyUpdate } = await import(new URL('features/update/HarmonyUpdate.ets', root))
beforeEach(() => { trace.length = 0; state = response(200, body()) })

test('Actual published v1.3.2 APK and IPA assets neither enable updates nor claim Harmony is current', () => {
  const tag = 'v1.3.2'
  const realNames = ['nishi-1.3.2-release.apk', 'nishi-ios-1.3.2-sideload.ipa', 'nishi-ios-1.3.2-unsigned.ipa']
  const assets = realNames.map(name => nishiAsset(name, tag))
  assert.equal(evaluateRelease(200, body(assets, tag), '1.3.1'), '最新发布未提供鸿蒙安装包')
})

test('A platform-qualified release HAP alone participates in numeric version comparison', () => {
  assert.equal(evaluateRelease(200, body([valid]), '1.9.99'), '发现鸿蒙新版本 v1.10.3（当前 1.9.99）')
  assert.equal(evaluateRelease(200, body([valid]), '1.10.3.0'), '已是最新鸿蒙版本（v1.10.3）')
  assert.equal(evaluateRelease(200, body([valid]), '1.10.4'), '当前版本 1.10.4 高于公开鸿蒙版本 v1.10.3')
  assert.equal(evaluateRelease(200, body([valid]), ''), '发现鸿蒙发布 v1.10.3（本机版本不可读）')
})

test('Recognizes only uploaded assets for the same tag and official repository', () => {
  assert.equal(evaluateRelease(200, body([
    nishiAsset('nishi-harmony-1.10.3-release-signed.app')
  ]), '1.10.0'), '发现鸿蒙新版本 v1.10.3（当前 1.10.0）')
  for (const asset of [
    nishiAsset('entry-default-unsigned.hap'),
    nishiAsset('nishi-harmony-1.10.3-debug.hap'),
    nishiAsset('nishi-harmonyos-1.10.3-unsigned.hap'),
    nishiAsset('nishi-harmonyos-1.10.3-signed.hap.zip'),
    nishiAsset('nishi-harmony-1.9.3-signed.hap'),
    nishiAsset('nishi-harmony-1.10.3-signed.hap', 'v1.9.3'),
    nishiAsset(valid.name, latest, { state: 'new' }),
    nishiAsset(valid.name, latest, { size: 0 }),
    nishiAsset(valid.name, latest, { browser_download_url: 'https://example.invalid/fake.hap' }),
    nishiAsset(valid.name, latest, { browser_download_url: valid.browser_download_url + '?id=extra' }),
    nishiAsset(valid.name, latest, { browser_download_url: valid.browser_download_url.replace('/nishi/', '/other/') }),
    null
  ]) assert.equal(evaluateRelease(200, body([asset]), '1.3.2'), '最新发布未提供鸿蒙安装包')
})

test('HTTP failures, malformation, validation errors and throttling are distinct from no Harmony asset', () => {
  for (const status of [301, 302, 404, 500]) assert.equal(evaluateRelease(status, '', '1.3.2'), RELEASE_READ_FAILED)
  assert.match(evaluateRelease(429, 'raw server body', '1.3.2'), /GitHub 暂时无法提供查询/)
  assert.match(evaluateRelease(403, 'raw server body', '1.3.2'), /GitHub 暂时无法提供查询/)
  for (const payload of [
    'null', '{}', '[]', 'malformed', 'x'.repeat(MAX_RELEASE_BYTES + 1),
    body([], 'release-test'), body([], 'v1.2.3\n'), body([], latest, { draft: true }),
    body([], latest, { prerelease: true }), body({}, latest), body([], latest, { tag_name: 123 })
  ]) assert.equal(evaluateRelease(200, payload, '1.3.2'), RELEASE_READ_FAILED)
})

test('Native adapter makes one bounded, credential-free GET to the original URL and closes the session', async () => {
  state = response(200, body([valid]))
  assert.equal(await checkHarmonyUpdate('1.3.2'), '发现鸿蒙新版本 v1.10.3（当前 1.3.2）')
  assert.deepEqual(trace, [
    ['session', { requestConfiguration: {
      transfer: { autoRedirect: false, timeout: { connectMs: 5000, transferMs: 9000 } },
      security: { remoteValidation: 'system' }
    } }],
    ['request', endpoint, 'GET', {
      Accept: 'application/vnd.github+json', 'User-Agent': 'Nishi-HarmonyOS', 'Cache-Control': 'no-cache'
    }],
    ['decoded'], ['close']
  ])
})

test('Native failures, redirects and excessive responses close the session without downloading or leaking errors', async () => {
  for (const item of ['fetch-error', response(301, body([valid])), response(200, '', new ArrayBuffer(MAX_RELEASE_BYTES + 1))]) {
    trace.length = 0
    state = item
    assert.equal(await checkHarmonyUpdate('1.3.2'), RELEASE_READ_FAILED)
    assert.equal(trace.filter(([name]) => name === 'request').length, 1)
    assert.ok(!trace.some(([name]) => name === 'decoded'))
    assert.deepEqual(trace.at(-1), ['close'])
  }
  state = 'session-error'
  assert.equal(await checkHarmonyUpdate('1.3.2'), RELEASE_READ_FAILED)
})
