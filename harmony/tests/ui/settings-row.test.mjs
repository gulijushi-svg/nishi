import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const file = '../../entry/src/main/ets/features/profile/ParitySettings.ets'
const row = readFileSync(new URL(file, import.meta.url), 'utf8').split('@Component')[1]

test('Settings rows use native disabled semantics and defensively refuse unavailable actions', () => {
  assert.match(row, /\.enabled\(this\.available\)/)
  assert.match(row, /\.onClick\(\(\) => \{ if \(this\.available\) this\.action\(\) \}\)/)
  assert.match(row, /if \(this\.available\) \{\s*Text\('›'\).*\.accessibilityLevel\('no'\)/)
})

test('Disabled rows retain readable text and tell accessibility services why no action opens', () => {
  // nishi_muted is tested against light/dark surfaces by integration/palette.test.mjs.
  assert.match(row, /\.fontColor\(this\.available \? \$r\('app\.color\.nishi_text'\) : \$r\('app\.color\.nishi_muted'\)\)/)
  assert.doesNotMatch(row, /\.(opacity|lineHeight)\(/)
  assert.match(row, /\.accessibilityGroup\(true\)\.accessibilityLevel\('yes'\)/)
  assert.match(row, /this\.available \? '' : '，当前不可用'/)
  assert.match(row, /this\.subtitle === '' \? '' : '，' \+ this\.subtitle/)
})
