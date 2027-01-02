// The Android H5 flow uses a native WebView bridge. The PWA can use PU's
// existing JSON form contract (also used by PocketCreditProtocol.swift)
// without ever handing a browser page a bearer token.
import { activityId as positiveId } from './links.ts'
import { plainText } from './protocol.ts'

type Row = Record<string, any>
const rows = (value: unknown): Row[] => Array.isArray(value) ? value.filter(v => v && typeof v === 'object') : []
const numbers = (value: unknown) => (Array.isArray(value) ? value : [value]).map(positiveId).filter((n): n is number => !!n)
const number = (value: unknown) => Number.isFinite(+String(value)) ? Number(value) : 0
const requireId = (raw: unknown) => {
  const id = positiveId(raw)
  if (!id) throw new Error('申请信息不完整，请刷新后重试')
  return id
}

export const creditTabs = ['待审核', '已通过', '已驳回']
export function creditModules(info: Row, modules: Row[]) {
  const enabled = (name: string) => modules.some(m => m.short === name && Number(m.status) === 1)
  const tabs = [{ id: 0, name: '二课类' }]
  if (enabled('labor')) tabs.push({ id: 1, name: (plainText(info.laborNameShort) || '劳动') + '类' })
  if (enabled('young_marx')) tabs.push({ id: 3, name: '青马类' })
  return tabs
}
export interface Entry { id: number; name: string; category: string; hint: string }
export function creditForms(nodes: unknown, path: string[] = []): Entry[] {
  if (path.length > 12) return []
  return rows(nodes).flatMap(n => {
    const child = [...path, plainText(n.name) || '其他']
    const forms = rows(n.formList).flatMap(f => {
      const id = positiveId(f.id)
      return id ? [{ id, name: plainText(f.name) || '申请表', category: child.join(' · '), hint: plainText(f.title) }] : []
    })
    return forms.concat(creditForms(n.children, child))
  })
}

function dateText(seconds: number, dateOnly: boolean) {
  if (!seconds) return ''
  const ms = seconds > 10_000_000_000 ? seconds : seconds * 1000
  const d = new Date(ms + 8 * 3600_000)
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, dateOnly ? 10 : 16) : ''
}
function asset(raw: unknown) {
  const text = plainText(raw)
  if (!text || text.includes('\\')) return ''
  try {
    const url = new URL(text.replace(/^http:\/\//i, 'https://'), 'https://img.pocketuni.net/')
    return url.origin === 'https://img.pocketuni.net' && !url.username && !url.password && url.protocol === 'https:' ? url.href : ''
  } catch { return '' }
}

export type Attachment = { id: number; name: string; url: string; file?: File }
function attachments(field: Row): Attachment[] {
  const files = rows(field.attachInfo).map(a => ({
    id: positiveId(a.id) || 0, name: plainText(a.name || a.filename) || '附件', url: asset(a.path || a.url),
  }))
  return files.length ? files : numbers(field.attaches).map(id => ({ id, name: '已上传附件', url: '' }))
}

export function creditRecord(d: Row) {
  return {
    id: requireId(d.id), formId: positiveId(d.formId) || 0, name: plainText(d.name) || '学分申请',
    category: [d.categoryName, d.subCategoryName, d.formName].map(plainText).filter(Boolean).join(' · '),
    date: plainText(d.createdAt), credit: plainText(d.credit), term: plainText(d.semName),
    auditors: [d.auditor, d.auditor2].map(plainText).filter(Boolean).join('、'),
    reason: plainText(d.deleteReason), note: plainText(d.limitStr),
    minutes: +d.isZyfw === 1 ? plainText(d.zyfw) : '',
  }
}

export function creditDetail(d: Row, id: number) {
  if (positiveId(d?.id) !== id) throw new Error('申请记录不匹配，请刷新')
  const status = Number(d.status)
  const name = status === 1 ? '已通过' : status === -1 ? '已驳回' : status === 0 ? '待审核' : '状态待确认'
  return {
    ...creditRecord(d), status: name, editable: (status === -1 || status === 0) && d.status != null && d.status !== '',
    fields: rows(d.formOpt).map(f => {
      let value = plainText(f.value)
      if (!value && (+f.type === 5 || +f.type === 6)) {
        value = numbers(f.timeRange).map(n => dateText(n, +f.type === 6).replace('T', ' ')).join(' 至 ')
      }
      if (+f.type === 3 && number(f.credit)) value += '（' + number(f.credit) + '）'
      return { name: plainText(f.name), value, files: attachments(f) }
    }),
    audits: rows(d.auditInfo).filter(a => plainText(a.name)).map(a => ({
      auditor: plainText(a.name), status: plainText(a.statusName), step: plainText(a.auditStep),
      time: plainText(a.AuditorTime || a.auditorTime), reason: plainText(a.reason),
    })),
  }
}
export type CreditRecord = ReturnType<typeof creditRecord>
export type CreditDetail = ReturnType<typeof creditDetail>

function options(input: unknown) {
  return rows(input).filter(o => positiveId(o.id) && plainText(o.name)).map(o => ({ id: Number(o.id), name: plainText(o.name) }))
}
export function auditorModule(type: number) {
  return ({ 0: 5, 1: 14, 2: 31, 3: 401 } as Record<number, number>)[type]
}
export function creditSchema(formId: number, data: Row, orgs: Row[], titles: Row[], classes: unknown, maxMinutes: unknown) {
  if (!data || !data.name || (data.formId && positiveId(data.formId) !== formId)) throw new Error('申请表不可用，请刷新或使用官方页面')
  const fields = rows(data.inputs).map(f => {
    const type = Number(f.type)
    if (![1, 2, 3, 4, 5, 6, 9].includes(type)) throw new Error('此表单包含未支持的字段，请使用 PU 官方页面')
    const id = requireId(f.id)
    const name = plainText(f.name)
    const max = type === 1 && id === 234149932269568 ? 100 : positiveId(f.max) || (type === 1 ? 30 : 0)
    const numeric = [318914139914244, 330724805312513, 330576721543170].includes(formId) && /^指导[老教]师工号$/.test(name)
    return {
      id, name, type, required: Number(f.must) === 1, desc: plainText(f.desc), numeric,
      min: positiveId(f.min) || 0, max,
      options: rows(f.opt).map(o => ({ name: plainText(o.name), credit: number(o.credit), rat: number(o.rat) })),
    }
  })
  if (new Set(fields.map(f => f.id)).size !== fields.length) throw new Error('表单字段重复，请使用 PU 官方页面')
  const special = formId === 233978686930944
  return {
    formId, fields, name: plainText(data.name), desc: plainText(data.desc), puType: Number(data.puType || 0),
    credit: plainText(data.credit), titleLabel: plainText(data.defaultTitle) || '名称', titleHint: special ? '' : plainText(data.titleDesc),
    titleMax: special ? 40 : 30, maxFiles: special ? 1 : 5, titles: titles.map(v => plainText(v.name)).filter(Boolean),
    termLabel: plainText(data.defaultSem) || '实践或获奖时间', termHint: plainText(data.semDesc),
    terms: options(data.list), classes: options(classes), volunteer: +data.isZyfw === 1,
    maxMinutes: positiveId(maxMinutes) || 0, template: asset(data.templateUrl), templateName: plainText(data.templateName),
    unique: +data.isUnique === 1 ? ['', '学期', '学年', '全部学年'][Number(data.uniqueRange)] : '',
    auditors: orgs.flatMap(org => options(org.auditors).map(person => ({ ...person, org: plainText(org.name) }))),
  }
}
export type CreditSchema = ReturnType<typeof creditSchema>
export type CreditField = CreditSchema['fields'][number]
export type FieldValue = { text: string; dates: string[]; files: Attachment[]; members: string[] }
export type FormValues = {
  title: string; term: string; minutes: string; training: string; auditor: string
  fields: Record<number, FieldValue>
}

export function creditPrefill(schema: CreditSchema, prev: Row = {}): FormValues {
  const fields: FormValues['fields'] = {}
  const oldFields = rows(prev.formOpt)
  for (const f of schema.fields) {
    const old = oldFields.find(v => Number(v.id) === f.id) || {}
    let text = plainText(old.value)
    if (f.type === 3) {
      const index = old.opt != null && old.opt !== '' && f.options[Number(old.opt)]
        ? Number(old.opt) : f.options.findIndex(o => o.name === text)
      text = index >= 0 ? String(index) : ''
    }
    fields[f.id] = {
      text, dates: numbers(old.timeRange).map(n => dateText(n, f.type === 6)), files: attachments(old),
      members: f.type === 9 ? text.split(/[,，]/).map(s => s.trim()).filter(Boolean) : [],
    }
  }
  return {
    title: plainText(prev.name), term: plainText(prev.sem), minutes: plainText(prev.zyfw),
    training: plainText(prev.ymId), auditor: plainText(prev.auditor1), fields,
  }
}

// Validation and payload construction use the exact same schema. File bytes
// stay on device until the user confirms the final review screen.
export function creditSubmission(schema: CreditSchema, form: FormValues, applicationId?: number, preview = false) {
  const title = form.title.trim()
  if (!title || [...title].length > schema.titleMax) throw new Error(`请填写${schema.titleLabel}，最多 ${schema.titleMax} 字`)
  if (schema.volunteer) {
    if (!positiveId(form.minutes) || (schema.maxMinutes && +form.minutes > schema.maxMinutes)) {
      throw new Error(schema.maxMinutes ? `志愿服务时长应为 1 至 ${schema.maxMinutes} 分钟` : '请填写志愿服务时长')
    }
  } else if (!schema.terms.some(o => o.id === +form.term)) throw new Error('请选择' + schema.termLabel)
  if (schema.puType === 3 && !schema.classes.some(o => o.id === +form.training)) throw new Error('请选择青马工程培训班')

  const formOpt = schema.fields.map(f => {
    const v = form.fields[f.id]
    const base = {
      id: f.id, name: f.name, titleDesc: f.desc, type: f.type, originType: f.type, need: f.required ? 1 : 0,
      min: f.min, max: f.max, options: f.options, value: '', opt: 0, rat: 0, credit: 0, attaches: [] as number[],
    }
    const missing = () => { throw new Error('请完善' + f.name) }
    if (f.type === 3) {
      const i = v.text === '' ? -1 : Number(v.text)
      const option = f.options[i]
      if (!option && f.required) missing()
      return option ? { ...base, opt: i, returnValue: i, value: option.name, credit: option.credit, rat: option.rat } : base
    }
    if (f.type === 4) {
      if (f.required && !v.files.length) missing()
      if (v.files.length > schema.maxFiles) throw new Error(`${f.name}最多选择 ${schema.maxFiles} 份附件`)
      const ids = v.files.filter(a => !preview || !a.file).map(a => requireId(a.id))
      return { ...base, attaches: ids, returnValue: ids }
    }
    if (f.type === 5 || f.type === 6) {
      const dates = (f.type === 5 ? [v.dates[0], v.dates[1]] : [v.dates[0]]).filter(Boolean)
      if ((f.required && !dates.length) || (f.type === 5 && dates.length === 1)) missing()
      const timeRange = dates.map(time => Date.parse(time + (f.type === 6 ? 'T00:00' : '') + ':00+08:00') / 1000)
      if (timeRange.some(t => !Number.isSafeInteger(t)) || (timeRange.length === 2 && timeRange[0] > timeRange[1])) {
        throw new Error(`请检查${f.name}的日期和先后顺序`)
      }
      return { ...base, timeRange, value: dates.map(s => s.replace('T', ' ')).join(' ~ ') }
    }
    const value = f.type === 9 ? v.members.join('，') : v.text
    const length = [...value].length
    if (f.required && !value.trim()) missing()
    if (f.numeric && value && !/^\d+$/.test(value)) throw new Error(f.name + '只能输入数字')
    if (f.type === 2 && length < f.min && (f.required || length)) throw new Error(`${f.name}至少填写 ${f.min} 字`)
    if (f.max && length > f.max) throw new Error(`${f.name}最多填写 ${f.max} 字`)
    return { ...base, value, returnValue: value }
  })
  if (!schema.auditors.some(a => a.id === +form.auditor)) throw new Error('请选择审核人')
  return {
    formId: schema.formId, name: title, auditor1: Number(form.auditor), formOpt,
    ...(applicationId ? { id: requireId(applicationId) } : {}),
    ...(schema.volunteer ? { sem: 0, zyfw: Number(form.minutes) } : { sem: Number(form.term) }),
    ...(schema.puType === 3 ? { ymId: Number(form.training) } : {}),
  }
}
