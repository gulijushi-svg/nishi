import { useEffect, useState } from 'preact/hooks'
import { Loader2, MessageSquare, Send } from 'lucide-preact'
import { api } from '../../api'
import { SubHeader, fmtClock } from '../../components/Primitives'
import type { FeedbackTicket } from '../../types'
import '../../styles/feedback.css'

const CATEGORIES = ['功能建议', 'Bug 反馈', '接口适配', '其他'] as const

export function FeedbackPage({
  onBack,
  onToast,
}: {
  onBack: () => void
  onToast: (msg: string, err?: boolean) => void
}) {
  const [items, setItems] = useState<FeedbackTicket[]>([])
  const [loaded, setLoaded] = useState(false)
  const [category, setCategory] = useState<string>('功能建议')
  const [contact, setContact] = useState('')
  const [text, setText] = useState('')
  const [replies, setReplies] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [composeOpen, setComposeOpen] = useState(false)

  const load = async () => {
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback')
      const list = res.items || []
      setItems(list)
      setComposeOpen(list.length === 0)
    } catch { /* offline: still allow drafting */ }
    finally { setLoaded(true) }
  }

  useEffect(() => { load() }, [])

  const submit = async (e: Event) => {
    e.preventDefault()
    if (!text.trim()) return onToast('请先写下你的反馈内容', true)
    setBusy(true)
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback', {
        category, contact: contact.trim(), message: text.trim(),
      })
      const next = res.items || []
      setItems(next)
      setText('')
      setComposeOpen(false)
      onToast('反馈已提交，管理员回复后会在此显示')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交失败', true)
    } finally { setBusy(false) }
  }

  const sendReply = async (id: string) => {
    const msg = (replies[id] || '').trim()
    if (!msg) return
    setBusy(true)
    try {
      const res = await api<{ items: FeedbackTicket[] }>('/api/feedback/reply', { id, text: msg })
      setItems(res.items || [])
      setReplies(r => ({ ...r, [id]: '' }))
      onToast('已发送补充说明')
    } catch (err) {
      onToast(err instanceof Error ? err.message : '发送失败', true)
    } finally { setBusy(false) }
  }

  return (
    <div class="sub-view">
      <SubHeader
        title="问题反馈"
        onBack={onBack}
        right={items.length > 0 && !composeOpen ? (
          <button type="button" class="btn soft sm" onClick={() => setComposeOpen(true)}>新反馈</button>
        ) : undefined}
      />

      <div class="sub-pad">
        {composeOpen || items.length === 0 ? (
          <form class="fb-compose" onSubmit={submit} noValidate>
            <strong class="fb-title">告诉我们哪里可以更好</strong>
            <p class="fb-sub">提交后可在本页直接追问，开发者回复会实时显示在工单里。</p>
            <div class="fb-cats" role="group" aria-label="反馈类型">
              {CATEGORIES.map(c => (
                <button
                  key={c}
                  type="button"
                  class={`fb-cat ${category === c ? 'active' : ''}`}
                  aria-pressed={category === c}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <div class="field">
              <input
                value={contact}
                aria-label="联系方式"
                onInput={e => setContact((e.target as HTMLInputElement).value)}
                placeholder="联系方式（选填：QQ / 微信 / 邮箱）"
              />
            </div>
            <div class="field">
              <textarea
                rows={4}
                value={text}
                aria-label="详细说明"
                onInput={e => setText((e.target as HTMLTextAreaElement).value)}
                placeholder="描述你遇到的问题（机型/页面/提示语）或想要的新功能…"
              />
            </div>
            <div class="fb-compose-actions">
              {items.length > 0 && (
                <button type="button" class="btn soft" onClick={() => setComposeOpen(false)}>查看记录</button>
              )}
              <button type="submit" class="btn primary" style={{ flex: 1 }} disabled={busy}>
                {busy ? <Loader2 size={16} class="spin" /> : <Send size={15} />}提交反馈
              </button>
            </div>
          </form>
        ) : null}

        {items.length > 0 && (
          <>
            <div class="section-label" style={{ marginTop: composeOpen ? 20 : 4 }}>
              <span>我的工单</span><small>{items.length} 条</small>
            </div>
            <div class="fb-list">
              {items.map(t => (
                <div key={t.id} class="fb-ticket">
                  <div class="fb-ticket-head">
                    <strong>{t.category} · #{t.id.slice(-6)}</strong>
                    <span class={`pill-badge ${t.status === 'replied' ? 'ok' : t.status === 'open' ? 'warn' : ''}`}>
                      {t.status === 'replied' ? '已回复' : t.status === 'open' ? '待处理' : '已关闭'}
                    </span>
                  </div>
                  <div class="fb-thread">
                    {t.messages.map((m, i) => (
                      <div key={i} class={`fb-bubble ${m.role === 'admin' ? 'is-admin' : 'is-me'}`}>
                        <div class="fb-bubble-meta">
                          <strong>{m.role === 'admin' ? '开发者回复' : '我'}</strong>
                          <span>{fmtClock(m.ts)}</span>
                        </div>
                        <div class="fb-bubble-text">{m.text}</div>
                      </div>
                    ))}
                  </div>
                  {t.status !== 'closed' && (
                    <div class="captcha-row" style={{ marginTop: 12 }}>
                      <input
                        class="inp"
                        aria-label="继续补充说明"
                        placeholder="继续补充说明…"
                        value={replies[t.id] || ''}
                        onInput={e => setReplies(r => ({ ...r, [t.id]: (e.target as HTMLInputElement).value }))}
                      />
                      <button
                        type="button"
                        class="btn soft sm"
                        style={{ height: 42, flexShrink: 0 }}
                        onClick={() => sendReply(t.id)}
                        disabled={busy || !(replies[t.id] || '').trim()}
                      >
                        发送
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {!loaded && <div class="card empty-box"><MessageSquare size={26} /><span>正在读取反馈记录…</span></div>}
      </div>

    </div>
  )
}
