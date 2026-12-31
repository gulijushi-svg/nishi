// PWA integration tests may open an ephemeral HTTP server on loopback only.
// Reject before DNS resolution, even when a test restores fetch too early.
import { Socket } from 'node:net'
const allowed = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])
function check(host) {
  if (!allowed.has(host)) {
    process.exitCode = 1
    const error = new Error('Unexpected external request in PWA tests')
    console.error(error.stack)
    throw error
  }
}
const connect = Socket.prototype.connect
Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0]
  check(typeof first === 'object' ? first.host : args[1])
  return connect.apply(this, args)
}
const fetchLocal = globalThis.fetch
globalThis.fetch = async function (input, ...args) {
  check(new URL(input.url || input).hostname)
  return fetchLocal(input, ...args)
}
