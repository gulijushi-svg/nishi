import assert from 'node:assert/strict'
import test from 'node:test'
import { ProviderRequest, resolveTarget, safeAuthorization, validateResponse } from '../../entry/src/main/ets/core/net/TransportModel.ts'
test('only the named HTTPS providers and approved read-only paths resolve', () => {
  const target = resolveTarget(new ProviderRequest('water', '/api/v1/ui/app/master'))
  assert.equal(target.url, 'https://i.ilife798.com/api/v1/ui/app/master')
  assert.equal(target.requiresSession, true)
  assert.throws(() => resolveTarget(new ProviderRequest('water', '/api/v1/ui/app/dev/status?did=AB12CD34&more=false')))
  // Android uses the status probe only in its confirmed device-start flow.
  for (const [provider, path] of [
    ['unknown', '/api/v1/ui/app/master'],
    ['water', 'https://example.test/api/v1/ui/app/master'],
    ['water', '//example.test/api/v1/ui/app/master'],
    ['water', '/api/v1/ui/app/master\n'],
    ['water', '/api/v1/ui/app/dev/status?did=AB12CD34&more=false&start=1'],
    ['water', '/api/v1/ui/app/dev/status?did=AB12CD34&more=true']
  ]) assert.throws(() => resolveTarget(new ProviderRequest(provider, path)))
})
test('missing, oversized or unsafe authorization fails before sending', () => {
  assert.equal(safeAuthorization('Bearer test-token'), 'Bearer test-token')
  for (const v of [undefined, '', 'Bearer aa\r\nCookie: private', ' Bearer aa', 'a'.repeat(1025), 'Bearer 😼']) {
    assert.throws(() => safeAuthorization(v))
  }
})
test('response policy does not follow redirects and rejects bad, oversized and retryable responses', () => {
  assert.equal(validateResponse(200, '{}').body, '{}')
  for (const [code, body] of [[302,'{}'],[401,'{}'],[403,'{}'],[429,'{}'],[503,'{}'],[200,'x'.repeat(262145)],[999,'{}']]) {
    assert.throws(() => validateResponse(code, body))
  }
})
