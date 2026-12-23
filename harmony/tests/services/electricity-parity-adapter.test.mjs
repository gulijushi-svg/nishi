// Adapter shape test: only success parse results map to existing ElectricityParity view model; no invention.
import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { root, useHostKits } from '../integration/host-kits.mjs'
const hooks = useHostKits({})
const { electricityParse, electricityToParitySnapshot } = await import(new URL('features/services/ElectricityClient.ts', root))
hooks.deregister()

test('electricityToParitySnapshot maps success room fields and leaves error results undefined', () => {
  const raw = JSON.stringify({ body: JSON.stringify({ roomlist: [{ roomfullname: '东1-101', roomverify: 'v1', detaillist: [{ use: '12.5', odd: '33.25', status: '1' }] }] }) })
  const view = electricityToParitySnapshot(electricityParse(raw, 1234))
  assert.equal(view.fetchedAt, 1234); assert.equal(view.offline, false)
  assert.deepEqual(JSON.parse(JSON.stringify(view.rooms)), [{ name: '东1-101', remaining: 33.25, used: 12.5, power: '供电', verify: 'v1' }])
  assert.equal(electricityToParitySnapshot(electricityParse('not-json')), undefined)
  assert.equal(electricityToParitySnapshot(electricityParse(JSON.stringify({ body: JSON.stringify({ roomlist: [] }) }))), undefined)
})
