import { test } from 'node:test'
import assert from 'node:assert/strict'
import { changeSetupStep, completeSetup, isLoginStep, readWelcomeState, setupNext, setupPrevious, welcomeNext, welcomeRestart, welcomeSkip } from '../../entry/src/main/ets/features/welcome/WelcomeState.ts'

test('first installation follows the iOS three-page welcome, then a separate login step', () => {
  let value = readWelcomeState('')
  assert.equal(value.step, 0)
  for (const i of [1, 2, 3]) {
    value = welcomeNext(value)
    assert.equal(value.step, i)
    assert.equal(readWelcomeState(JSON.stringify(value)).step, i)
  }
  assert.equal(isLoginStep(value), true)
  assert.equal(value.completed, false)
  const done = completeSetup(value)
  assert.equal(done.completed, true)
  assert.equal(done.step, 4)
  assert.equal(readWelcomeState(JSON.stringify(done)).completed, true)
})

test('跳过引导 lands directly on the login step; 再看一遍引导 restarts at welcome page 1', () => {
  assert.equal(welcomeSkip(readWelcomeState('')).step, 3)
  assert.equal(welcomeSkip(readWelcomeState('{"version":1,"step":2,"completed":false}')).step, 3)
  assert.equal(welcomeRestart().step, 0)
  assert.equal(welcomeRestart().completed, false)
  assert.throws(() => welcomeNext(readWelcomeState('{"version":1,"step":3,"completed":false}')), /SEQUENCE/)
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
