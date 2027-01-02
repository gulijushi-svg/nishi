import { useEffect, useRef, useState } from 'preact/hooks'
import { Check, FileText, Loader2, Search, X } from 'lucide-preact'
import { api } from '../api'
import {
  creditSubmission, type Attachment, type CreditField, type CreditSchema, type FieldValue, type FormValues,
} from './credit'
import type { OnError } from './navigation'

export function FileLabel({ file }: { file: Attachment }) {
  return file.url ? <a href={file.url} target="_blank" rel="noopener noreferrer">{file.name}</a> : <span>{file.name}</span>
}

function Members({ members, set, onError }: { members: string[]; set: (members: string[]) => void; onError: OnError }) {
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])
  async function search() {
    if (busy || !keyword.trim()) return
    const n = ++request.current
    setBusy(true)
    try {
      const res = await api<{ items: string[] }>('/api/pocket/credit/people', { keyword: keyword.trim() })
      if (n === request.current) setResults(res.items)
    } catch (err) { if (n === request.current) onError(err, '查询成员失败') }
    finally { if (n === request.current) setBusy(false) }
  }
  return (
    <>
      <div class="pu-between">
        <input type="search" aria-label="成员姓名或学号" placeholder="输入成员姓名或学号" value={keyword} onInput={e => {
          setKeyword(e.currentTarget.value); request.current++; setResults(null); setBusy(false)
        }} onKeyDown={e => { if (e.key === 'Enter' && !e.isComposing) void search() }} />
        <button type="button" class="btn soft" disabled={busy || !keyword.trim()} onClick={search}><Search size={15} />查找</button>
      </div>
      {results && !results.length && <small>没有找到成员</small>}
      {results?.map(name => (
        <button type="button" key={name} class="btn-text" disabled={members.includes(name)} onClick={() => {
          set([...members, name]); setResults(null); setKeyword('')
        }}>添加 {name}</button>
      ))}
      {members.map(name => (
        <div key={name} class="pu-between">
          <span>{name}</span>
          <button type="button" class="icon-circle" aria-label={'移除' + name} onClick={() => set(members.filter(m => m !== name))}><X size={15} /></button>
        </div>
      ))}
    </>
  )
}

type FieldProps = {
  f: CreditField; v: FieldValue; maxFiles: number; update: (partial: Partial<FieldValue>) => void; onError: OnError
}
function Field({ f, v, maxFiles, update, onError }: FieldProps) {
  const [hint, setHint] = useState('')
  const props = { 'aria-label': f.name, 'aria-required': f.required, value: v.text }
  return (
    <div class="pu-apply-field">
      <strong>{f.name}{f.required && <em>必填</em>}</strong>
      {f.desc && <small>{f.desc}</small>}
      {f.type === 1 && <input {...props} inputMode={f.numeric ? 'numeric' : 'text'} onInput={e => update({ text: e.currentTarget.value })} />}
      {f.type === 2 && <textarea {...props} rows={4} onInput={e => update({ text: e.currentTarget.value })} />}
      {(f.type === 1 || f.type === 2) && !!f.max && <small>{[...v.text].length} / {f.max} 字</small>}
      {f.type === 3 && (
        <select {...props} onChange={e => update({ text: e.currentTarget.value })}>
          <option value="">请选择</option>
          {f.options.map((o, i) => <option key={i} value={String(i)}>{o.name}{o.credit ? `（${o.credit}）` : ''}</option>)}
        </select>
      )}
      {f.type === 4 && (
        <>
          {v.files.map((a, i) => (
            <div key={i} class="pu-between">
              <FileLabel file={a} />
              <button class="icon-circle" aria-label={'移除' + a.name} type="button" onClick={() => {
                update({ files: v.files.filter((_, j) => i !== j) }); setHint('')
              }}><X size={16} /></button>
            </div>
          ))}
          {v.files.length < maxFiles && <input type="file" aria-label={f.name} multiple={maxFiles > 1}
            accept="image/*,.pdf,.doc,.docx,.xlsx,.xls,.ppt,.pptx"
            onChange={e => {
              const files = Array.from(e.currentTarget.files || [])
              e.currentTarget.value = ''
              if (v.files.length + files.length > maxFiles) return setHint(`最多选择 ${maxFiles} 份附件`)
              if (files.some(f => f.size === 0)) return setHint('不能上传空文件')
              setHint('')
              update({ files: [...v.files, ...files.map(file => ({ file, id: 0, name: file.name, url: '' }))] })
            }}
          />}
          <small role="status">{hint || `${v.files.length} / ${maxFiles} 份 · 确认提交时上传，当前仅在本机选择。`}</small>
        </>
      )}
      {(f.type === 5 || f.type === 6) && (f.type === 5 ? ['开始', '结束'] : ['']).map((caption, i) => (
        <label key={caption}>{caption}
          <input type={f.type === 5 ? 'datetime-local' : 'date'} value={v.dates[i] || ''} aria-label={f.name + caption}
            onInput={e => { const dates = v.dates.slice(); dates[i] = e.currentTarget.value; update({ dates }) }} />
        </label>
      ))}
      {f.type === 9 && <Members members={v.members} set={members => update({ members })} onError={onError} />}
    </div>
  )
}

type Props = {
  schema: CreditSchema; initial: FormValues; applicationId?: number; onError: OnError
  busy: boolean; setBusy: (v: boolean) => void; dirty: (v: boolean) => void; done: (success?: boolean) => void
}
export function CreditForm({ schema: s, initial, applicationId, busy, setBusy, onError, dirty, done }: Props) {
  const [form, set] = useState(initial)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [uncertain, setUncertain] = useState(false)
  const lock = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  useEffect(() => { root.current?.closest('.sheet-body')?.scrollTo(0, 0) }, [review])
  const change = (next: Partial<FormValues>) => { dirty(true); setError(''); set(v => ({ ...v, ...next })) }
  const update = (id: number, patch: Partial<FieldValue>) =>
    change({ fields: { ...form.fields, [id]: { ...form.fields[id], ...patch } } })
  const pending = Object.values(form.fields).flatMap(f => f.files.filter(a => a.file))
  const check = () => {
    setError('')
    try { creditSubmission(s, form, applicationId, true); setReview(true) }
    catch (err) { setError((err as Error).message) }
  }
  const confirm = async () => {
    if (busy || lock.current || !review || uncertain) return
    lock.current = true
    setError('')
    setBusy(true)
    try {
      await api('/api/pocket/credit/submit', { schema: s, form, applicationId })
      if (alive.current) done()
    } catch (err) {
      if (!alive.current || onError(err, '学分申请提交失败')) return
      if (/网络|连接|暂时不可用|JSON|timeout|fetch/i.test(String(err))) {
        setUncertain(true)
        setError('提交结果未确认，请查看申请记录，避免重复提交。')
      } else setError((err as Error).message || '提交失败，请检查表单')
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  const auditor = s.auditors.find(a => a.id === +form.auditor)
  const term = s.volunteer ? form.minutes + ' 分钟' : s.terms.find(t => t.id === +form.term)?.name
  return (
    <div class="pu-apply-form" ref={root}>
      <section class="pu-block">
        <h3>{s.name}</h3>
        {s.desc && <p>{s.desc}</p>}
        {s.unique && <small>同一{ s.unique }内不可重复申请</small>}
        {!!+s.credit && <small>基础学分 {s.credit}</small>}
        {s.template && <a href={s.template} target="_blank" rel="noopener noreferrer"><FileText size={15} />{s.templateName || '申请模板'}</a>}
      </section>
      {review ? (
        <section class="pu-block">
          <h3>核对申请</h3>
          <dl class="pu-facts">
            <div><dt>{s.titleLabel}</dt><dd>{form.title}</dd></div>
            <div><dt>{s.volunteer ? '服务时长' : s.termLabel}</dt><dd>{term}</dd></div>
            {s.puType === 3 && <div><dt>培训班</dt><dd>{s.classes.find(c => c.id === +form.training)?.name}</dd></div>}
            {s.fields.map(f => {
              const v = form.fields[f.id]
              const content = f.type === 3 ? v.text !== '' && f.options[+v.text]?.name : f.type === 4 ? v.files.map(a => a.name).join('、')
                : f.type === 9 ? v.members.join('、') : v.dates.length ? v.dates.join(' 至 ').replaceAll('T', ' ') : v.text
              return <div key={f.id}><dt>{f.name}</dt><dd>{content || '—'}</dd></div>
            })}
            <div><dt>审核人</dt><dd>{auditor?.org} · {auditor?.name}</dd></div>
          </dl>
          <p>{pending.length ? `确认后将通过 PU 的七牛云存储上传 ${pending.length} 份附件，并向 PU 提交申请。` : '确认后将向 PU 提交申请。'}</p>
        </section>
      ) : (
        <section class="pu-block">
          <label class="pu-apply-field">
            <strong>{s.titleLabel}<em>必填</em></strong>
            {s.titleHint && <small>{s.titleHint}</small>}
            <input aria-label={s.titleLabel} list="pu-title-presets" value={form.title} maxLength={s.titleMax} onInput={e => change({ title: e.currentTarget.value })} />
            <datalist id="pu-title-presets">{s.titles.map(name => <option key={name} value={name} />)}</datalist>
          </label>
          <label class="pu-apply-field">
            <strong>{s.volunteer ? '志愿服务时长（分钟）' : s.termLabel}<em>必填</em></strong>
            {s.termHint && <small>{s.termHint}</small>}
            {s.volunteer ? <input aria-label="志愿服务时长" inputMode="numeric" value={form.minutes} onInput={e => change({ minutes: e.currentTarget.value })} />
              : <select aria-label={s.termLabel} value={form.term} onChange={e => change({ term: e.currentTarget.value })}>
                <option value="">请选择学期</option>
                {s.terms.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>}
          </label>
          {s.puType === 3 && (
            <label class="pu-apply-field">
              <strong>青马工程培训班<em>必填</em></strong>
              <select value={form.training} onChange={e => change({ training: e.currentTarget.value })}>
                <option value="">选择培训班</option>
                {s.classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          {s.fields.map(f => <Field key={f.id} f={f} v={form.fields[f.id]} maxFiles={s.maxFiles} update={v => update(f.id, v)} onError={onError} />)}
          <label class="pu-apply-field">
            <strong>审核人<em>必填</em></strong>
            <select aria-label="审核人" value={form.auditor} onChange={e => change({ auditor: e.currentTarget.value })}>
              <option value="">{s.auditors.length ? '请选择审核人' : '暂无可用审核人'}</option>
              {s.auditors.map(a => <option key={a.org + a.id} value={a.id}>{a.org} · {a.name}</option>)}
            </select>
          </label>
        </section>
      )}
      {error && <p class="pu-error" role="alert">{error}</p>}
      <div class="pu-form-buttons">
        {review && !uncertain && <button type="button" class="btn soft" disabled={busy} onClick={() => { setReview(false); setError('') }}>返回修改</button>}
        {uncertain ? <button type="button" class="btn primary full" onClick={() => done(false)}>查看申请记录</button>
          : <button type="button" class="btn primary" disabled={busy} onClick={review ? confirm : check}>
            {busy ? <Loader2 size={15} class="spin" /> : <Check size={15} />}{busy ? '提交中…' : review ? '确认提交' : '核对申请'}
          </button>}
      </div>
    </div>
  )
}
