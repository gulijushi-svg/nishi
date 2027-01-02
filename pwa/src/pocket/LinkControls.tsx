import { useEffect, useRef, useState } from 'preact/hooks'
import { ClipboardPaste, Copy, Link2, Share2, X } from 'lucide-preact'
import { BottomSheet } from '../components/BottomSheet'
import { Landscape } from '../strata/Landscape'
import { extractPocketActivityId, MAX_SHARE_LENGTH, pocketLink } from './links'
import type { PocketNavigation } from './navigation'

export function parseShare(value: string) {
  return extractPocketActivityId(value, location.origin)
}

export const looksLikeShare = (value: string) => /:\/\/|activityId\s*=|pocketuni\.net/i.test(value)

export function LinkEntry({ nav, pending }: { nav: PocketNavigation; pending: boolean }) {
  const [text, setText] = useState('')
  const [hint, setHint] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)
  const read = useRef(0)
  useEffect(() => {
    if (!nav.paste) { setText(''); setHint('') }
    return () => { read.current++ }
  }, [nav.id, nav.paste, nav.screen])

  const submit = (value: string) => {
    const id = parseShare(value)
    if (!id) {
      setHint('没找到活动链接，请从微信复制完整的 PU 活动链接或分享文案。')
      return false
    }
    setText('')
    setHint('')
    nav.openActivity(id)
    return true
  }
  async function paste() {
    const request = ++read.current
    try {
      const value = await navigator.clipboard.readText()
      if (request !== read.current || submit(value)) return
    } catch {
      if (request !== read.current) return
      setHint('请长按输入框，选择「粘贴」。')
    }
    if (!nav.paste) nav.openPaste()
    else input.current?.focus()
  }

  return (
    <>
      {pending ? (
        <div class="pu-invitation">
          <Link2 size={20} />
          <div><strong>已收到活动邀请</strong><small>登录 PU 后直接查看活动，无需重新粘贴。</small></div>
          <button type="button" class="icon-circle" onClick={nav.back} aria-label="取消打开活动"><X size={17} /></button>
        </div>
      ) : (
        <div class="pu-bridge">
          <Landscape id="pu-link" />
          <button type="button" class="pu-bridge-copy" onClick={nav.openPaste}>
            <strong>微信里的活动</strong><span>粘贴链接或分享文案</span>
          </button>
          <button type="button" class="pu-bridge-paste" onClick={paste}><ClipboardPaste size={16} />粘贴打开</button>
        </div>
      )}
      <BottomSheet open={nav.paste} title="通过链接打开活动" onClose={nav.back}>
        <form class="pu-paste" onSubmit={event => { event.preventDefault(); submit(text) }}>
          <label for="pu-paste-field">活动链接或分享文案</label>
          <textarea
            ref={input} id="pu-paste-field" rows={4} maxLength={MAX_SHARE_LENGTH} value={text}
            autoCapitalize="off" autoComplete="off" spellcheck={false}
            placeholder="在微信中复制 PU 活动链接，长按这里粘贴"
            onInput={e => { setText(e.currentTarget.value); setHint('') }}
            onPaste={e => {
              const raw = e.clipboardData?.getData('text/plain')
              if (raw && submit(raw)) e.preventDefault()
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(text) }
            }}
          />
          <div class="pu-between">
            <button type="button" class="btn-text" onClick={paste}><ClipboardPaste size={15} />粘贴剪贴板</button>
            {text && <button type="button" class="btn-text" onClick={() => { setText(''); setHint(''); input.current?.focus() }}>清空</button>}
          </div>
          <p role="status">{hint || '也可以把微信里的整条消息粘贴到这里。只提取活动编号，不保存聊天内容。'}</p>
          <button class="btn primary full" disabled={!text.trim()}>打开活动</button>
        </form>
      </BottomSheet>
    </>
  )
}

export function ShareActivity({ id, name }: { id: number; name: string }) {
  const url = pocketLink(id)
  const [status, setStatus] = useState('')
  const field = useRef<HTMLInputElement>(null)
  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('已复制，可以粘贴到微信。')
    } catch {
      field.current?.select()
      setStatus('请长按上方链接并选择「复制」。')
    }
  }
  async function share() {
    try { await navigator.share({ title: name, url }) }
    catch (error) {
      if ((error as Error).name !== 'AbortError') setStatus('当前浏览器无法分享，请复制链接。')
    }
  }
  return (
    <div class="pu-paste">
      <strong>{name}</strong>
      <input aria-label="泥石活动链接" readOnly ref={field} value={url} onFocus={e => e.currentTarget.select()} />
      <p role="status">{status || '把泥石链接发到微信，点开就能查看这场活动。链接只包含活动编号。'}</p>
      <button type="button" class="btn primary full" onClick={copy}><Copy size={16} />复制泥石链接</button>
      {typeof navigator.share === 'function' &&
        <button type="button" class="btn soft full" onClick={share}><Share2 size={16} />系统分享</button>}
    </div>
  )
}
