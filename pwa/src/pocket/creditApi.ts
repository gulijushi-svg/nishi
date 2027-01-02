import { activityId as id } from './links.ts'
import { plainText, pocketList, pageInfo } from './protocol.ts'
import {
  auditorModule, creditDetail, creditForms, creditModules, creditPrefill, creditRecord, creditSchema,
  creditSubmission, type Attachment, type CreditSchema, type FormValues,
} from './credit.ts'

type Call = (method: 'GET' | 'POST', path: string, body?: unknown) => Promise<any>
type Body = Record<string, any>
function required(value: unknown) {
  const key = id(value)
  if (!key) throw new Error('学分申请编号无效')
  return key
}
async function upload(file: File, call: Call): Promise<Attachment> {
  const { data } = await call('GET', 'uc/oss/token')
  if (typeof data?.token !== 'string' || !data.token) throw new Error('未能获取 PU 上传凭证')
  const prefix = String(data.object || '')
  if (!/^[\w./-]*$/.test(prefix) || prefix.includes('..')) throw new Error('PU 附件路径无效')
  const ext = /\.[a-z0-9]{1,12}$/i.exec(file.name)?.[0]?.toLowerCase() || '.bin'
  const key = prefix + crypto.randomUUID().replaceAll('-', '') + ext
  const form = new FormData()
  form.append('token', data.token)
  form.append('key', key)
  form.append('file', file, file.name)
  // Qiniu only receives the dedicated upload ticket and the selected file. No PU authorization header.
  const response = await fetch('https://upload.qiniup.com', {
    method: 'POST', body: form, credentials: 'omit', referrerPolicy: 'no-referrer',
    redirect: 'error', signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) throw new Error('证明附件上传失败')
  const result = await response.json()
  if (result?.key && result.key !== key) throw new Error('附件路径不一致，未提交申请')
  const register = await call('POST', 'uc/attach/upload', {
    list: [{ attchType: 'college-pu', name: file.name, path: key }],
  })
  const ids = register.data?.ids
  return { id: required(Array.isArray(ids) ? ids[0] : ids), name: file.name, url: '' }
}

async function submit(call: Call, schema: CreditSchema, form: FormValues, applicationId?: number) {
  creditSubmission(schema, form, applicationId, true)
  const values = { ...form, fields: { ...form.fields } }
  for (const f of schema.fields) {
    if (f.type !== 4) continue
    const val = form.fields[f.id]
    const files: Attachment[] = []
    for (const a of val.files) files.push(a.file ? await upload(a.file, call) : a)
    values.fields[f.id] = { ...val, files }
  }
  const payload = creditSubmission(schema, values, applicationId)
  await call('POST', applicationId ? 'apis/apply/edit' : 'apis/apply/add', payload)
  return { ok: true }
}

export async function pocketCredit(
  path: string, body: Body, call: Call, optional: (err: unknown) => null,
) {
  switch (path) {
    case '/api/pocket/credit/modules': {
      const [profile, modules] = await Promise.all([
        call('GET', 'uc/user/infocurr').catch(optional),
        call('POST', 'apis/mapping/module', {}).catch(optional),
      ])
      return { tabs: creditModules(profile?.data || {}, pocketList(modules)) }
    }
    case '/api/pocket/credit/catalog': {
      const type = Number(body.type)
      if (![0, 1, 3].includes(type)) throw new Error('学分类别无效')
      const response = await call('GET', 'apis/apply/list?puType=' + type)
      return { items: creditForms(pocketList(response)) }
    }
    case '/api/pocket/credit/records': {
      const page = id(body.page) || 1
      const type = required(body.type)
      if (type > 3) throw new Error('申请状态无效')
      const data = await call('POST', 'apis/apply/myList', { type, page, limit: 10 })
      return { items: pocketList(data).filter(r => id(r.id)).map(creditRecord), ...pageInfo(data, page, 10) }
    }
    case '/api/pocket/credit/detail': {
      const key = required(body.id)
      const result = await call('POST', 'apis/apply/detail', { id: key })
      return { detail: creditDetail(result.data, key) }
    }
    case '/api/pocket/credit/form': {
      const formId = required(body.formId)
      const appId = body.applicationId == null ? null : required(body.applicationId)
      const { data } = await call('POST', 'apis/apply/form', { id: formId })
      const type = Number(data?.puType || 0)
      const module = auditorModule(type)
      if (!module) throw new Error('请使用 PU 官方页面填写此类申请')
      const [orgs, titles, school, training, edit] = await Promise.all([
        call('GET', `apis/mapping/auditor-list/${module}?applyFormId=${formId}`),
        call('GET', 'apis/apply/title/' + formId).catch(optional),
        +data?.isZyfw === 1 ? call('POST', 'uc/school/basic', {}).catch(optional) : null,
        type === 3 ? call('GET', 'apis/activity/qm/form-training-classes?formId=' + formId) : null,
        appId ? call('POST', 'apis/apply/info', { id: appId }) : null,
      ])
      if (appId && (id(edit?.data?.id) !== appId || (edit.data.formId && id(edit.data.formId) !== formId))) {
        throw new Error('申请记录不一致，请刷新')
      }
      const schema = creditSchema(formId, data, pocketList(orgs), pocketList(titles), training?.data, school?.data?.zyfwMaxMinutes)
      return { schema, values: creditPrefill(schema, edit?.data) }
    }
    case '/api/pocket/credit/people': {
      const key = String(body.keyword || '').trim()
      if (!key) return { items: [] }
      const response = await call('POST', 'tribe/basic/findUser', { key, roleAliasID: [183618341568513] })
      const items = pocketList(response).map(item => {
        const name = plainText(item.realname), account = plainText(item.username)
        return name && account ? `${name}（${account}）` : name || account
      }).filter(Boolean)
      return { items: [...new Set(items)] }
    }
    case '/api/pocket/credit/submit':
      return submit(call, body.schema, body.form, body.applicationId == null ? undefined : required(body.applicationId))
    case '/api/pocket/credit/delete':
      await call('POST', 'apis/apply/del', { id: required(body.id) })
      return { ok: true }
    default: throw new Error('未知的学分服务')
  }
}
