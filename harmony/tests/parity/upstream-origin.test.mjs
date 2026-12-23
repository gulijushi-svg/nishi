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
  ['img.pocketuni.net', 'PocketProtocol.kt + iOS PocketCreditProtocol.swift media/attachment CDN'],
  ['opendocs.alipay.com', 'Official HarmonyOS cashier SDK README, privacy notice only'],
  ['api.github.com', 'original update checker'],
  ['github.com', 'original update/about link'],
  // Official pickup identity pages. These are later than Android 1.3.2 and match
  // the Android pickup clients and iOS PickupIdentity official pages. Nishi only
  // embeds or opens them; it does not call a private identity API.
  ['mcs-mimp-web.sf-express.com', 'Android pickup SfMimpClient official SF campus identity page'],
  ['ant.yshoufa.com', 'Android pickup SfAdapter YJY-Auth gateway fallback'],
  ['login.m.taobao.com', 'Android pickup TaobaoAdapter and WebViewLoginDialog official mobile Taobao login page'],
  ['h5api.m.taobao.com', 'Android pickup TaobaoMtopClient official MTOP gateway'],
  ['h5.m.taobao.com', 'Android pickup TaobaoMtopClient Cainiao referer origin'],
  ['passport.taobao.com', 'Android pickup TaobaoLoginClient and WebViewLoginDialog verification host'],
  ['api.pinduoduo.com', 'Android pickup PddAntiContent official server time endpoint'],
  ['mdkd.pinduoduo.com', 'Android pickup PddAntiContent official PDD courier page origin'],
  ['page.cainiao.com', 'iOS PickupIdentity cainiao officialPage'],
  ['www.cainiao.com', 'Cainiao web session, same host family as the official identity page'],
  ['pages-fast.m.taobao.com', 'iOS PickupIdentity taobao officialPage'],
  ['login.taobao.com', 'Taobao login page reached from the official identity page'],
  ['www.taobao.com', 'Taobao web session used by the official identity page'],
  ['m.taobao.com', 'Taobao mobile web session used by the official identity page'],
  ['login.tmall.com', 'Tmall login host allowed for the Taobao identity session'],
  ['www.tmall.com', 'Tmall web session used by the Taobao identity page'],
  ['passport.alipay.com', 'Alipay login host the Taobao identity page can open'],
  ['www.alipay.com', 'Alipay web session the Taobao identity page can open'],
  ['m.pinduoduo.net', 'iOS PickupIdentity pdd officialPage'],
  ['mobile.yangkeduo.com', 'Pinduoduo mobile host allowed for the identity session'],
  ['www.pinduoduo.com', 'Pinduoduo web session used by the official identity page'],
  ['mobile.pinduoduo.com', 'Pinduoduo mobile host allowed for the identity session']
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
      assert.ok(upstream.has(host), `${path}: no documented provenance for ${host}`)
      if (m[0].startsWith('http:')) assert.fail(`${path}: no cleartext provider route`)
    }
  }
})
