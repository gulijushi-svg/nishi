import type { ComponentChildren } from 'preact'
import { ChevronLeft } from 'lucide-preact'

export function SubHeader({ title, onBack, right }: { title: string; onBack: () => void; right?: ComponentChildren }) {
  return (
    <div class="sub-header">
      <button type="button" class="icon-circle" onClick={onBack} aria-label="返回">
        <ChevronLeft size={23} strokeWidth={2.2} />
      </button>
      <h1>{title}</h1>
      <div class="sub-right">{right}</div>
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; count?: number }[]
  value: T
  onChange: (v: T) => void
}) {
  const idx = Math.max(0, options.findIndex(o => o.value === value))
  const widthPct = 100 / options.length
  return (
    <div class="seg-track" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      <div
        class="seg-thumb"
        style={{
          width: `calc(${widthPct}% - ${6 / options.length}px)`,
          transform: `translateX(${idx * 100}%)`,
        }}
      />
      {options.map(opt => (
        <button
          key={opt.value}
          type="button"
          class={`seg-btn ${opt.value === value ? 'active' : ''}`}
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
        >
          <span>{opt.label}</span>
          {opt.count !== undefined && opt.count > 0 && <span class="seg-count">{opt.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function IceCard({ children, className = '' }: { children: ComponentChildren; className?: string }) {
  return (
    <section class={`ice-hero ${className}`}>
      <svg class="ice-ripple" viewBox="0 0 180 180" fill="none" aria-hidden="true">
        <circle cx="145" cy="35" r="36" stroke="currentColor" stroke-width="1.2" />
        <circle cx="145" cy="35" r="58" stroke="currentColor" stroke-width="1.2" />
        <circle cx="145" cy="35" r="80" stroke="currentColor" stroke-width="1.2" />
      </svg>
      {children}
    </section>
  )
}

export function ToastPill({ message, error }: { message: string; error?: boolean }) {
  return (
    <div class={`island-toast ${message ? 'show' : ''} ${error ? 'err' : ''}`} role="status">
      {message}
    </div>
  )
}

export function StatusPillBar({
  connected,
  label,
  right,
}: {
  connected: boolean
  label: string
  right?: ComponentChildren
}) {
  return (
    <div class="status-bar">
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
        <span class={`dot ${connected ? 'ok' : 'off'}`} />
        <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</strong>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, whiteSpace: 'nowrap' }}>{right}</div>
    </div>
  )
}

export function maskPhone(p?: string) {
  if (!p) return ''
  return p.length >= 11 ? `${p.slice(0, 3)}****${p.slice(-4)}` : p
}

export function fmtClock(ts?: number) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
