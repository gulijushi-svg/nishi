import { useEffect, useRef, useState } from 'preact/hooks'
import { ChevronRight, ExternalLink, Search } from 'lucide-preact'
import { api } from '../api'
import { BottomSheet } from '../components/BottomSheet'
import { Segmented } from '../components/Primitives'
import { CreditForm, FileLabel } from './CreditForm'
import { creditTabs, type CreditDetail, type CreditRecord, type CreditSchema, type Entry, type FormValues } from './credit'
import { PageCaption, type HubProps } from './Hub'
import { ListStatus } from './Lists'
import { type Batch, usePages } from './navigation'
import './credit.css'

type Dialog = { kind: 'record'; record: CreditRecord } | { kind: 'form'; formId: number; applicationId?: number }
type SchemaResponse = { schema: CreditSchema; values: FormValues }
type Props = HubProps & { toast: (message: string, error?: boolean) => void }
const official = <a class="btn-text" href="https://mobile.pocketuni.net/applyNew/#/" target="_blank" rel="noopener noreferrer">PU 官方页面<ExternalLink size={13} /></a>

export default function CreditPage({ nav, onError, toast }: Props) {
  const [tabs, setTabs] = useState([{ id: 0, name: '二课类' }])
  const [tab, setTab] = useState<'catalog' | 'history'>('catalog')
  const [category, setCategory] = useState('0')
  const [filter, setFilter] = useState('')
  const [status, setStatus] = useState('1')
  const [revision, setRevision] = useState(0)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [schema, setSchema] = useState<SchemaResponse | null>(null)
  const [detail, setDetail] = useState<CreditDetail | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [discard, setDiscard] = useState(false)
  const dirty = useRef(false)
  const lock = useRef(false)
  const generation = useRef(0)
  const active = !nav.id && !nav.paste
  const catalog = usePages<Entry>(category, active && tab === 'catalog',
    () => api<Batch<Entry>>('/api/pocket/credit/catalog', { type: +category }), onError)
  const historyList = usePages<CreditRecord>(`${status}-${revision}`, active && tab === 'history',
    page => api<Batch<CreditRecord>>('/api/pocket/credit/records', { type: +status, page }), onError)
  useEffect(() => {
    let alive = true
    api<{ tabs: typeof tabs }>('/api/pocket/credit/modules', {}).then(r => {
      if (alive && r.tabs?.length) setTabs(r.tabs)
    }).catch(err => { if (alive) onError(err, '读取认定类别失败') })
    return () => { alive = false; generation.current++ }
  }, [])

  const close = () => {
    generation.current++
    dirty.current = false
    setDiscard(false)
    setDialog(null)
    setSchema(null)
    setDetail(null)
    if (history.state?.pocketCredit) history.back()
  }
  const dismiss = () => {
    if (busy) return
    if (dirty.current && !discard) { setDiscard(true); return }
    if (discard) { setDiscard(false); return }
    close()
  }
  useEffect(() => {
    if (!dialog) return
    const back = () => {
      if (history.state?.pocketCredit) return
      if (location.hash === '#pocket/credits' && (dirty.current || busy)) {
        history.pushState({ ...history.state, pocketCredit: true }, '', location.hash)
        if (!busy) setDiscard(true)
      } else close()
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [dialog, busy])

  const open = async (d: Dialog) => {
    const version = ++generation.current
    setDetail(null); setSchema(null); setError(''); setDeleting(false); setDiscard(false)
    setDialog(d)
    if (!history.state?.pocketCredit) history.pushState({ ...history.state, pocketCredit: true }, '', location.hash)
    try {
      if (d.kind === 'record') {
        const result = await api<{ detail: CreditDetail }>('/api/pocket/credit/detail', { id: d.record.id })
        if (generation.current === version) setDetail(result.detail)
      } else {
        const data = await api<SchemaResponse>('/api/pocket/credit/form', { formId: d.formId, applicationId: d.applicationId })
        if (generation.current === version) setSchema(data)
      }
    } catch (err) {
      if (generation.current === version && !onError(err, '申请信息加载失败')) setError((err as Error).message || '读取失败')
    }
  }
  const afterChange = () => {
    close()
    setBusy(false)
    setRevision(v => v + 1)
  }
  const submitted = (success = true) => {
    afterChange()
    setStatus('1')
    setTab('history')
    if (success) toast('申请已提交，可以在我的申请中查看进度')
  }
  const remove = async () => {
    if (!detail?.editable || !deleting || busy || lock.current) return
    const version = generation.current
    lock.current = true
    setBusy(true)
    try {
      await api('/api/pocket/credit/delete', { id: detail.id })
      if (version === generation.current) { afterChange(); toast('已删除这条申请') }
    } catch (err) {
      if (version === generation.current && !onError(err, '删除失败')) {
        setDeleting(false)
        setError('删除结果未确认，请重新查看记录。')
      }
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  const forms = catalog.items.filter(f => (f.name + f.category + f.hint).includes(filter.trim()))
  const formId = detail?.formId || (dialog?.kind === 'record' ? dialog.record.formId : 0)
  return (
    <div class="pu-credits">
      <Segmented value={tab} onChange={setTab} options={[{ value: 'catalog', label: '申请认定' }, { value: 'history', label: '我的申请' }]} />
      {tab === 'catalog' ? (
        <>
          <div class="search-bar">
            <Search size={16} />
            <input type="search" aria-label="搜索学分认定" placeholder="搜索分类或申请表名称" value={filter} onInput={e => setFilter(e.currentTarget.value)} />
            {filter && <button type="button" class="btn-text" onClick={() => setFilter('')}>清空</button>}
          </div>
          {tabs.length > 1 && <div class="pu-options">{tabs.map(t => (
            <button key={t.id} type="button" aria-pressed={+category === t.id} onClick={() => { setCategory(String(t.id)); setFilter('') }}>{t.name}</button>
          ))}</div>}
          <PageCaption title="选择申请表" refresh={catalog.refresh} loading={catalog.busy} />
          <div class="pocket-list">
            {forms.map(f => (
              <button key={f.id} type="button" class="pocket-act-item" onClick={() => void open({ kind: 'form', formId: f.id })}>
                <div class="pac-head"><strong>{f.name}</strong><ChevronRight size={16} /></div>
                <div class="pac-meta">{f.category}{f.hint && <span>{f.hint}</span>}</div>
              </button>
            ))}
          </div>
          <ListStatus page={{ ...catalog, items: forms }} empty={filter ? '没有匹配的申请表' : '当前类别没有可用的申请表'} />
        </>
      ) : (
        <>
          <div class="pu-options">{creditTabs.map((name, i) => (
            <button key={name} type="button" aria-pressed={+status === i + 1} onClick={() => setStatus(String(i + 1))}>{name}</button>
          ))}</div>
          <PageCaption title="申请记录" refresh={historyList.refresh} loading={historyList.busy} />
          <div class="pocket-list">
            {historyList.items.map(record => (
              <button key={record.id} type="button" class="pocket-act-item" onClick={() => void open({ kind: 'record', record })}>
                <div class="pac-head"><strong>{record.name}</strong><ChevronRight size={16} /></div>
                <div class="pac-meta">
                  <span>{record.category}</span>
                  <span>{[record.term, record.date].filter(Boolean).join(' · ')}</span>
                  {record.auditors && <span>审核人 {record.auditors}</span>}
                  {record.reason && <span class="pu-error">{record.reason}</span>}
                  {record.note && <span>{record.note}</span>}
                </div>
                <div class="pu-tags">
                  <span class="pu-tag">{creditTabs[+status - 1]}</span>
                  {record.credit && <span class="pu-tag good">{record.credit} 学分</span>}
                  {record.minutes && <span class="pu-tag">{record.minutes} 分钟</span>}
                </div>
              </button>
            ))}
          </div>
          <ListStatus page={historyList} empty="没有这类申请" />
        </>
      )}
      <div class="pu-between pu-note"><span>特殊表单可在官方页面办理</span>{official}</div>
      <BottomSheet open={!!dialog && active} title={discard ? '放弃本次填写？' : dialog?.kind === 'record' ? '申请详情' : dialog?.applicationId ? '修改申请' : '填写申请'}
        onClose={dismiss} closeDisabled={busy}>
        {discard && <div class="pu-paste">
          <p>尚未提交的内容不会保存在设备上。</p>
          <button class="btn primary full" type="button" onClick={() => setDiscard(false)}>继续填写</button>
          <button class="btn soft full" type="button" onClick={close}>放弃填写</button>
        </div>}
        <div hidden={discard} class="pu-credit-content">
          {error && dialog ? <div class="pocket-empty" role="alert"><span>{error}</span>
            <button type="button" class="btn-text" onClick={() => void open(dialog)}>重新读取</button>{official}</div>
            : detail ? (
              <>
                <section class="pu-block">
                  <div class="pu-between"><strong>{detail.name}</strong><span class="pu-tag">{detail.status}</span></div>
                  <small>{detail.category}</small>
                  <p>{[detail.term, detail.minutes && detail.minutes + ' 分钟', detail.date].filter(Boolean).join(' · ')}</p>
                  {detail.reason && <p>{detail.reason}</p>}
                </section>
                {!!detail.fields.length && <dl class="pu-block pu-facts">{detail.fields.map((f, i) => (
                  <div key={i}><dt>{f.name}</dt><dd>{f.value}{f.files.map((a, j) => <FileLabel key={j} file={a} />)}</dd></div>
                ))}</dl>}
                {!!detail.audits.length && <section class="pu-block"><h3>审核进度</h3>{detail.audits.map((a, i) => (
                  <div key={i}><strong>{[a.step, a.auditor, a.status].filter(Boolean).join(' · ')}</strong><small>{a.time}</small>{a.reason && <p>{a.reason}</p>}</div>
                ))}</section>}
                {detail.editable && (deleting ? (
                  <div class="pu-paste">
                    <p>确定删除「{detail.name}」？删除后无法恢复。</p>
                    <button type="button" class="btn danger full" disabled={busy} onClick={remove}>确认删除申请</button>
                    <button type="button" class="btn soft full" disabled={busy} onClick={() => setDeleting(false)}>保留申请</button>
                  </div>
                ) : <div class="pu-form-buttons">
                  <button type="button" class="btn soft" onClick={() => setDeleting(true)}>删除申请</button>
                  {formId > 0 && <button type="button" class="btn primary" onClick={() => void open({ kind: 'form', formId, applicationId: detail.id })}>修改申请</button>}
                </div>)}
              </>
            ) : schema && dialog?.kind === 'form' ?
              <CreditForm schema={schema.schema} initial={schema.values} applicationId={dialog.applicationId}
                busy={busy} setBusy={setBusy} dirty={value => { dirty.current = value }} done={submitted} onError={onError} />
              : <div class="pu-loading" role="status">正在加载…</div>}
        </div>
      </BottomSheet>
    </div>
  )
}
