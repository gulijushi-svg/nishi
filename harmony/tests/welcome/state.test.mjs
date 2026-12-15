import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeSetupStep, completeSetup, readWelcomeState, setupNext, setupPrevious } from '../../entry/src/main/ets/features/welcome/WelcomeState.ts'

test('first installation follows the Android five-step route in its original order', () => {
  let value = readWelcomeState('')
  assert.equal(value.step, 0)
  for (const i of [1,2,3,4]) {
    value = changeSetupStep(value, setupNext(value.step))
    assert.equal(value.step,i)
    assert.equal(readWelcomeState(JSON.stringify(value)).step,i)
  }
  assert.equal(setupNext(value.step),4)
  value = completeSetup(value)
  assert.equal(readWelcomeState(JSON.stringify(value)).completed,true)
})

test('previous at the first step does not skip; invalid data does not grant completion', () => {
  assert.equal(setupPrevious(0),0)
  assert.throws(() => changeSetupStep(readWelcomeState(''), 4), /SEQUENCE/)
  assert.throws(() => completeSetup(readWelcomeState('')), /SEQUENCE/)
  assert.throws(() => readWelcomeState('{"version":1,"step":2,"completed":true}'), /INVALID/)
  assert.throws(() => readWelcomeState('{"version":1,"step":null,"completed":false}'), /INVALID/)
})

test('manual-timetable selection completes setup without writing an account or relaunching setup', async () => {
  const { resolveSetupEntry } = await import('../../entry/src/main/ets/features/welcome/WelcomeState.ts')
  let fresh = readWelcomeState('')
  for (let step = 1; step <= 4; step++) fresh = changeSetupStep(fresh, step)
  assert.equal(resolveSetupEntry(fresh, false, 0), 'welcome')
  const manual = completeSetup(fresh, true)
  const coldRestart = readWelcomeState(JSON.stringify(manual))
  assert.equal(coldRestart.step, 4)
  assert.equal(coldRestart.completed, true)
  assert.equal(coldRestart.manualSchedule, true)
  assert.equal(resolveSetupEntry(coldRestart, false, 0), 'main')
  assert.equal(resolveSetupEntry(coldRestart, true, 1), 'main')
  assert.equal(resolveSetupEntry(coldRestart, false, 0), 'main')
  assert.equal(completeSetup(coldRestart).manualSchedule, true)
})

test('existing completed state can leave optional login in manual mode without reopening welcome', async () => {
  const { resolveSetupEntry } = await import('../../entry/src/main/ets/features/welcome/WelcomeState.ts')
  const upgrading = readWelcomeState('{"version":1,"step":4,"completed":true}')
  assert.equal(upgrading.manualSchedule, false)
  assert.equal(resolveSetupEntry(upgrading, false, 0), 'login')
  assert.equal(resolveSetupEntry(upgrading, true, 0), 'main')
  assert.equal(resolveSetupEntry(upgrading, false, 1), 'main')
  assert.equal(resolveSetupEntry(completeSetup(upgrading, true), false, 0), 'main')
  assert.throws(() => readWelcomeState('{"version":1,"step":3,"completed":false,"manualSchedule":true}'), /INVALID/)
})

test('late verified session can unlock the completed welcome flow without a course cache', async () => {
  const { shouldRefreshSetupEntry, resolveSetupEntry } = await import('../../entry/src/main/ets/features/welcome/WelcomeState.ts')
  const setup = readWelcomeState('{"version":1,"step":4,"completed":true}')
  assert.equal(resolveSetupEntry(setup, false, 0), 'login')
  assert.equal(shouldRefreshSetupEntry(true, true, 'login', false), false)
  assert.equal(shouldRefreshSetupEntry(true, false, 'login', true), false)
  assert.equal(shouldRefreshSetupEntry(false, true, 'login', true), false)
  assert.equal(shouldRefreshSetupEntry(true, true, 'login', true), true)
  assert.equal(shouldRefreshSetupEntry(true, true, 'checking', true), true)
  assert.equal(shouldRefreshSetupEntry(true, true, 'main', false), true)
  assert.equal(resolveSetupEntry(setup, true, 0), 'main')
})
