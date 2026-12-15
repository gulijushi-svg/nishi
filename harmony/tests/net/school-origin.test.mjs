import assert from 'node:assert/strict'
import test from 'node:test'
import { SCHOOL_LOGIN_URL, isSchoolPage, isSchoolAuthenticatedCandidate } from '../../entry/src/main/ets/core/net/SchoolOrigin.ts'
test('login and later school pages remain in the approved origin and path', () => {
  assert.equal(isSchoolPage(SCHOOL_LOGIN_URL), true)
  assert.equal(isSchoolAuthenticatedCandidate(SCHOOL_LOGIN_URL), false)
  assert.equal(isSchoolAuthenticatedCandidate('https://jwgl.zznu.edu.cn/jwglxt/xtgl/index_initMenu.html'), true)
})
test('reject ambiguous authority, URLs downgraded to HTTP, or paths escaping the service', () => {
  for (const input of [
    'https://jwgl.zznu.edu.cn@other.test/jwglxt/login',
    'https://jwgl.zznu.edu.cn.bad.test/jwglxt/login',
    'https://jwgl.zznu.edu.cn:443/jwglxt/login',
    'http://jwgl.zznu.edu.cn/jwglxt/login',
    'https://jwgl.zznu.edu.cn\\@other.test/jwglxt/login',
    'https://jwgl.zznu.edu.cn/jwglxt/../home',
    'https://jwgl.zznu.edu.cn/jwglxt/%2e%2e/home',
    'https://jwgl.zznu.edu.cn/jwglxt/%252e%252e/home',
    'https://jwgl.zznu.edu.cn/other/jwglxt/login'
  ]) assert.equal(isSchoolPage(input), false, input)
})
