import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const src = new URL('../../entry/src/main/ets/', import.meta.url)
// Config-or-source origins used in Android v1.3.2; adding one is a product
// change requiring evidence. This check does not enable a login or verify paths.
const upstream = new Map([
  ['jwgl.zznu.edu.cn', 'SettingsStore.kt + GradeRepository.kt'],
  ['kb.chaoxing.com', 'XuexitongApi.kt'],
  ['notice.chaoxing.com', 'XuexitongApi.kt'],
  ['passport2.chaoxing.com', 'XuexitongApi.kt'],
  ['i.ilife798.com', 'app/build.gradle.kts DEFAULT_WATER_CONFIG'],
  ['userapi.qiekj.com', 'WashRepository.kt'],
  ['xqh5.17wanxiao.com', 'ElectricityApi.kt'],
  ['pocketuni.net', 'PocketProtocol.kt'],
  ['apis.pocketuni.net', 'PocketProtocol.kt'],
  ['class.pocketuni.net', 'PocketFeatures.kt'],
  ['mobile.pocketuni.net', 'PocketFeatures.kt'],
  ['h5.pocketuni.net', 'PocketLinks.kt'],
  ['opendocs.alipay.com', 'Official HarmonyOS cashier SDK README, privacy notice only'],
  ['api.github.com', 'original update checker'],
  ['github.com', 'original update/about link']
])
const files = readdirSync(fileURLToPath(src), { recursive: true }).filter(p => /\.(ets|ts)$/.test(p))
test('Harmony code does not add an Internet origin outside the documented providers and SDK privacy notices', () => {
  for (const path of files) {
    const s = readFileSync(new URL(path, src), 'utf8')
    for (const m of s.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      const host = m[1].toLowerCase()
      if (host === 'opendocs.alipay.com') {
        assert.ok(path.endsWith('ProfilePage.ets') && s.includes('https://opendocs.alipay.com/common/02kiq3'))
      }
      assert.ok(upstream.has(host), `${path}: no Android 1.3.2 provenance for ${host}`)
      if (m[0].startsWith('http:')) assert.fail(`${path}: no cleartext provider route`)
    }
  }
})
