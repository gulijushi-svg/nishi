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
