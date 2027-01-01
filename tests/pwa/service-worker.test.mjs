import assert from 'node:assert/strict'
import test from 'node:test'
import { watchAppUpdates } from '../../pwa/src/serviceWorkerUpdate.ts'

function makeTab(registration, controller = null) {
  const sw = Object.assign(new EventTarget(), {
    controller,
    register: async () => registration,
  })
  const tab = {
    reloads: 0,
    update: null,
    takeControl(worker) {
      sw.controller = worker
      sw.dispatchEvent(new Event('controllerchange'))
    },
  }
  tab.dispose = watchAppUpdates(sw, update => { tab.update = update }, () => { tab.reloads++ })
  return tab
}

test('initial service worker control keeps the welcome form open and offers no update', async () => {
  const registration = Object.assign(new EventTarget(), { installing: new EventTarget() })
  const tab = makeTab(registration)
  await Promise.resolve()
  registration.waiting = registration.installing
  registration.installing.dispatchEvent(new Event('statechange'))
  tab.takeControl(registration.waiting)
  assert.equal(tab.update, null)
  assert.equal(tab.reloads, 0)
  tab.dispose()
})

test('only the window accepting the new worker reloads, other windows can update later', async () => {
  const messages = []
  const registration = new EventTarget()
  const a = makeTab(registration, {})
  const b = makeTab(registration, {})
  await Promise.resolve()
  const worker = Object.assign(new EventTarget(), { postMessage: value => messages.push(value) })
  registration.installing = worker
  registration.dispatchEvent(new Event('updatefound'))
  assert.equal(a.update, null)
  registration.waiting = worker
  worker.dispatchEvent(new Event('statechange'))
  assert.ok(a.update && b.update)
  assert.deepEqual(messages, [])
  a.update.apply()
  a.update.apply()
  assert.deepEqual(messages, ['activate'])
  assert.equal(a.reloads, 0)
  registration.waiting = null
  a.takeControl(worker)
  b.takeControl(worker)
  assert.equal(a.reloads, 1)
  assert.equal(b.reloads, 0)
  b.update.apply()
  assert.equal(b.reloads, 1)
  a.dispose()
  b.dispose()
})

test('an existing waiting update is noticed and stale registrations cannot update a closed view', async () => {
  const registration = Object.assign(new EventTarget(), { waiting: {} })
  const tab = makeTab(registration, {})
  const closed = makeTab(registration, {})
  closed.dispose()
  await Promise.resolve()
  assert.ok(tab.update)
  assert.equal(closed.update, null)
  registration.waiting = null
  tab.update.apply()
  assert.equal(tab.reloads, 1)
  tab.dispose()
  registration.waiting = {}
  registration.dispatchEvent(new Event('updatefound'))
  closed.takeControl({})
  assert.equal(closed.update, null)
  assert.equal(closed.reloads, 0)
})
