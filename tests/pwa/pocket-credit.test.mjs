import assert from 'node:assert/strict'
import test from 'node:test'
import {
  creditModules, creditForms, creditDetail, creditSchema, creditPrefill, creditSubmission,
} from '../../pwa/src/pocket/credit.ts'
import { pocketCredit } from '../../pwa/src/pocket/creditApi.ts'

const schema = (extra = {}) => creditSchema(55, {
  name: '实践申请表', formId: 55, defaultTitle: '活动名称', list: [{ id: 80, name: '第一学期' }],
  inputs: [
    { id: 1, type: 1, must: 1, name: '项目' }, { id: 2, type: 2, must: 1, min: 3, max: 20, name: '说明' },
    { id: 3, type: 3, must: 1, name: '等级', opt: [{ name: '院级', credit: '1.5' }] },
    { id: 4, type: 4, must: 1, name: '证书' }, { id: 5, type: 5, must: 1, name: '开始和结束' },
    { id: 6, type: 6, name: '获奖日' }, { id: 9, type: 9, name: '团队成员' },
  ], ...extra,
}, [{ id: 1, name: '学院', auditors: [{ id: 8, name: '审核人' }] }], [{ name: '活动' }], [{ id: 9, name: '培训班' }], 30)
const filled = s => creditPrefill(s, {
  name: '线下比赛', sem: 80, auditor1: 8,
  formOpt: [
    { id: 1, value: '阅读' }, { id: 2, value: '团体赛' }, { id: 3, opt: 0, value: '院级' },
    { id: 4, attachInfo: [{ id: 44, name: '证书', path: 'sample/cert.jpg' }] },
    { id: 5, timeRange: [1800000000, 1800003600] }, { id: 6, timeRange: Date.parse('2027-01-01T16:00Z') },
    { id: 9, value: '甲，乙' },
  ],
})

test('credit modules and nested categories only show available forms. Attachment links stay on the PU CDN', () => {
  assert.deepEqual(creditModules({ laborNameShort: '实践' }, [{ short: 'labor', status: 1 }, { short: 'young_marx', status: 0 }]),
    [{ id: 0, name: '二课类' }, { id: 1, name: '实践类' }])
  assert.deepEqual(creditForms([{ name: '<b>创新</b>', children: [
    { name: '竞赛', formList: [{ id: '55', name: '表一' }, { id: 0 }] }, { name: '未开放' },
  ] }]), [{ id: 55, name: '表一', category: '创新 · 竞赛', hint: '' }])
  const d = creditDetail({ id: 4, status: 1, formOpt: [{ name: '附件', attachInfo: [
    { path: '//invalid.example/student.pdf' }, { path: 'pu/example.pdf' }, { path: 'javascript:alert(1)' },
  ] }], auditInfo: [{ name: '审核人', AuditorTime: '昨天' }] }, 4)
  assert.equal(d.editable, false)
  assert.equal(d.status, '已通过')
  assert.equal(d.audits[0].time, '昨天')
  assert.deepEqual(d.fields[0].files.map(f => f.url), ['', 'https://img.pocketuni.net/pu/example.pdf', ''])
  assert.equal(creditDetail({ id: 4, status: -1 }, 4).editable, true)
  assert.equal(creditDetail({ id: 4, status: 0 }, 4).status, '待审核')
  assert.equal(creditDetail({ id: 4 }, 4).editable, false)
  assert.throws(() => creditDetail({ id: 4 }, 5), /不匹配/)
})

test('all seven PU credit field types round-trip through prefill and confirmation. Dates stay in China time', () => {
  const s = schema(), values = filled(s)
  const payload = creditSubmission(s, values)
  assert.equal(payload.formId, 55)
  assert.equal(payload.auditor1, 8)
  assert(!Object.hasOwn(payload, 'id'))
  assert.equal(payload.formOpt[0].returnValue, '阅读')
  assert.equal(payload.formOpt[1].value, '团体赛')
  assert.equal(payload.formOpt[2].opt, 0)
  assert.equal(payload.formOpt[2].credit, 1.5)
  assert.deepEqual(payload.formOpt[3].attaches, [44])
  assert.deepEqual(payload.formOpt[4].timeRange, [1800000000, 1800003600])
  assert.equal(payload.formOpt[5].value, '2027-01-02')
  assert.equal(payload.formOpt[6].value, '甲，乙')
  assert.equal(creditSubmission(s, values, 10).id, 10)
})

test('invalid applications stop before network, including volunteer limit, training, missing auditor and unsupported types', async () => {
  let calls = 0
  const fail = () => { calls++; throw Error('Unexpected network') }
  const s = schema(), values = filled(s)
  values.fields[2].text = '短'
  await assert.rejects(pocketCredit('/api/pocket/credit/submit', { schema: s, form: values }, fail, fail), /至少/)
  assert.equal(calls, 0)
  assert.throws(() => schema({ inputs: [{ id: 1, type: 888 }] }), /未支持/)
  const volunteer = schema({ isZyfw: 1, puType: 3 })
  const v = filled(volunteer)
  v.minutes = '31'
  assert.throws(() => creditSubmission(volunteer, v), /30 分钟/)
  v.minutes = '30'
  assert.throws(() => creditSubmission(volunteer, v), /培训班/)
  v.training = '9'
  const ready = creditSubmission(volunteer, v)
  assert.equal(ready.ymId, 9)
  assert.equal(ready.zyfw, 30)
  assert.equal(ready.sem, 0)
  v.auditor = '999'
  assert.throws(() => creditSubmission(volunteer, v), /审核人/)
})

test('only explicit submission uploads files. No PU authorization goes to object storage and no mutation is replayed', async t => {
  const s = schema(), form = filled(s)
  form.fields[4].files = [{ id: 0, name: 'a.pdf', url: '', file: new File(['sample'], 'a.pdf') }]
  const calls = []
  const original = globalThis.fetch
  t.after(() => { globalThis.fetch = original })
  globalThis.fetch = async (url, request) => {
    assert.equal(url, 'https://upload.qiniup.com')
    assert.equal(request.credentials, 'omit')
    assert.equal(request.referrerPolicy, 'no-referrer')
    assert.equal(request.redirect, 'error')
    assert.equal(request.headers, undefined)
    assert.equal(request.body.get('token'), 'mock-upload-only')
    calls.push('storage')
    return Response.json({ key: request.body.get('key') })
  }
  const call = async (_method, path, body) => {
    calls.push(path)
    if (path === 'uc/oss/token') return { data: { token: 'mock-upload-only', object: 'example/' } }
    if (path === 'uc/attach/upload') {
      assert.equal(body.list[0].attchType, 'college-pu')
      assert.match(body.list[0].path, /^example\/[\da-f]+\.pdf$/)
      return { data: { ids: [808] } }
    }
    assert.equal(path, 'apis/apply/add')
    assert.deepEqual(body.formOpt[3].attaches, [808])
    throw Error('模拟连接中断')
  }
  creditSubmission(s, form, undefined, true)
  assert.deepEqual(calls, [])
  await assert.rejects(pocketCredit('/api/pocket/credit/submit', { schema: s, form }, call, () => null), /中断/)
  assert.deepEqual(calls, ['uc/oss/token', 'storage', 'uc/attach/upload', 'apis/apply/add'])
})
