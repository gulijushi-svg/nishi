// The adapter is real ArkTS source; session creation and responses are isolated fakes.
// No external request, real account, credential, SMS, order or payment is used.
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { root, useHostKits } from './host-kits.mjs'

const sessions = []
let response, sends, reads
class Request {
  constructor(url, method, headers) { Object.assign(this, { url, method, headers }) }
}
const rcp = {
  Request,
  createSession(options) {
    const session = {
      options, closed: 0,
      async fetch(request) {
        this.request = request
        sends++
        if (response instanceof Error) throw response
        return response
      },
      close() { this.closed++ }
    }
    sessions.push(session)
    return session
  }
}
const hooks = useHostKits({ '@kit.RemoteCommunicationKit': { rcp } })
const { NativeTransport } = await import(new URL('core/net/NativeTransport.ets', root))
const { ProviderRequest } = await import(new URL('core/net/TransportModel.ts', root))
const { loadWaterDevices } = await import(new URL('features/services/WaterParityRead.ets', root))
hooks.deregister()
after(() => { delete globalThis.nishiTestKits })
beforeEach(() => {
  sessions.length = 0
  sends = reads = 0
  response = { statusCode: 200, body: new ArrayBuffer(2), toString: () => '{}' }
})
const request = () => new ProviderRequest('water', '/api/v1/ui/app/master')
function client(authorization = 'Bearer demo') {
  return new NativeTransport({
    async readAuthorization(provider) { reads++; assert.equal(provider, 'water'); return authorization }
  })
}

test('native adapter uses an isolated, authenticated read with no redirect and system certificate validation', async () => {
  const result = await client().send(request())
  assert.equal(result.status, 200)
  assert.equal(result.body, '{}')
  assert.deepEqual([reads, sends, sessions.length, sessions[0].closed], [1, 1, 1, 1])
  const { options, request: sent } = sessions[0]
  assert.equal(sent.url, 'https://i.ilife798.com/api/v1/ui/app/master')
  assert.equal(sent.method, 'GET')
  assert.equal(sent.headers.Authorization, 'Bearer demo')
  assert.equal(sent.headers['Cache-Control'], 'no-store')
  assert.equal(options.requestConfiguration.transfer.autoRedirect, false)
  assert.equal(options.requestConfiguration.security.remoteValidation, 'system')
  assert.ok(options.requestConfiguration.transfer.timeout.connectMs > 0)
  assert.ok(options.requestConfiguration.transfer.timeout.transferMs > 0)
})

test('unsupported paths do not read secrets; blank or malformed session never opens a connection', async () => {
  await assert.rejects(client().send(new ProviderRequest('water', '/unsupported')))
  assert.equal(reads, 0)
  await assert.rejects(client('').send(request()))
  await assert.rejects(client('invalid\r\nsession').send(request()))
  assert.deepEqual([sends, sessions.length], [0, 0])
})

test('redirect, expiry, timeout and oversized payload each close exactly once and never replay', async () => {
  for (const [code, error] of [[301, 'UNEXPECTED_REDIRECT'], [401, 'SESSION_EXPIRED'], [503, 'SERVICE_UNAVAILABLE']]) {
    response.statusCode = code
    await assert.rejects(client().send(request()), { message: error })
  }
  response = { statusCode: 200, body: new ArrayBuffer(262145), toString: () => assert.fail('oversized body decoded') }
  await assert.rejects(client().send(request()), { message: 'RESPONSE_TOO_LARGE' })
  response = new Error('provider detail must not reach the UI')
  await assert.rejects(client().send(request()), { message: 'CONNECTION_FAILED' })
  assert.equal(sends, 5)
  assert.deepEqual(sessions.map(session => session.closed), [1, 1, 1, 1, 1])
})

test('original water page reads only the provider favorites and never exposes the account', async () => {
  const transport = client()
  response.toString = () => JSON.stringify({
    code: 0, data: { account: { displayName: 'private' }, favos: [{ id: 'AB12CD34', name: '测试设备' }] }
  })
  const devices = await loadWaterDevices(transport)
  assert.equal(devices.length, 1)
  assert.equal(devices[0].id, 'AB12CD34')
  assert.doesNotMatch(JSON.stringify(devices), /private/)
  assert.equal(sessions[0].request.url, 'https://i.ilife798.com/api/v1/ui/app/master')
  assert.equal(sends, 1)
  response.statusCode = 401
  await assert.rejects(loadWaterDevices(transport), { message: 'SESSION_EXPIRED' })
  assert.ok(sessions.every(session => session.request.method === 'GET' && session.closed === 1))
})
