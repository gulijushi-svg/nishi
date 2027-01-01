import { useState } from 'preact/hooks'
import { Check } from 'lucide-preact'
import { InterfaceSwitch } from '../../components/InterfaceSwitch'
import { palettesFor, type InterfaceId, type PaletteId, type ThemeMode } from '../../theme'
import { Segmented, SubHeader } from '../../components/Primitives'
import '../../styles/profile-study.css'

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
}

export function AppearancePage({
  palette,
  mode,
  ui = 'strata',
  onChangeInterface,
  onChangePalette,
  onChangeMode,
  onBack,
}: {
  palette: PaletteId
  mode: ThemeMode
  ui?: InterfaceId
  onChangeInterface?: (ui: InterfaceId) => void
  onChangePalette: (p: PaletteId) => void
  onChangeMode: (m: ThemeMode) => void
  onBack: () => void
}) {
  const [previewOverride, setPreviewOverride] = useState<'light' | 'dark' | null>(null)
  const palettes = palettesFor(ui)
  const spec = palettes.find(p => p.id === palette) || palettes[0]
  const resolvedDark = mode === 'dark' ? true : mode === 'light' ? false : systemPrefersDark()
  const effectiveDark = previewOverride ? previewOverride === 'dark' : resolvedDark
  const previewTokens = effectiveDark ? spec.dark : spec.light
  const previewModeValue = effectiveDark ? 'dark' : 'light'

  const sheetBg = previewTokens['--sheet-bg']
  const cardElev = previewTokens['--card-elev']
  const recess = previewTokens['--recess']
  const fieldBg = previewTokens['--field-bg']
  const accent = previewTokens['--accent']
  const accentSolid = previewTokens['--accent-solid']
  const accentSoft = previewTokens['--accent-soft']
  const ink = effectiveDark ? '#f1f5fc' : '#142038'
  const inkMuted = effectiveDark ? '#8a9bb5' : '#5c6b82'

  return (
    <div class="sub-view appearance-view">
      <SubHeader title="外观与主题" onBack={onBack} />
      <div class="sub-pad">
        <InterfaceSwitch value={ui} onChange={onChangeInterface} />
        <div class="appearance-preview" data-preview-theme={effectiveDark ? 'dark' : 'light'}>
          <div class="apv-bar-head">
            <div>
              <div class="apv-bar-title" style={{ color: 'var(--ink)' }}>{spec.name}</div>
              <div class="apv-bar-desc" style={{ color: 'var(--ink-mid)' }}>{spec.desc} · 实时预览</div>
            </div>
          </div>

          <div
            class="apv-window"
            data-testid="theme-preview-window"
            style={{ background: sheetBg, color: ink }}
          >
            <div class="apv-topbar">
              <span>泥石</span>
              <span class="apv-topbar-right">
                <span class="apv-topbar-dot" style={{ background: accent }} />
                <span style={{ fontSize: 11, fontWeight: 500, color: accent }}>{effectiveDark ? '深色' : '浅色'}</span>
              </span>
            </div>

            <div class="apv-bento">
              <div class="apv-bcard" style={{ background: cardElev }}>
                <span class="apv-bcard-label" style={{ color: inkMuted }}>平均绩点</span>
                <span class="apv-bcard-big" style={{ color: accent }}>3.85</span>
                <span class="apv-bcard-sub" style={{ color: ink }}>数据结构 · 3.5 学分</span>
              </div>
              <div class="apv-bcard" style={{ background: cardElev }}>
                <span class="apv-bcard-label" style={{ color: inkMuted }}>下节课</span>
                <span class="apv-bcard-big" style={{ color: ink, fontSize: 17 }}>大学英语</span>
                <span class="apv-bcard-sub" style={{ color: inkMuted }}>10:10 · 弘毅楼 402</span>
              </div>
            </div>

            <div class="apv-seg" style={{ background: recess }}>
              <span style={{ background: cardElev, color: accent, fontWeight: 600 }}>今天</span>
              <span style={{ color: inkMuted }}>明天</span>
              <span style={{ color: inkMuted }}>本周</span>
            </div>

            <div class="apv-actions">
              <span class="apv-primary" style={{ background: accentSolid, color: '#ffffff' }}>记一条作业</span>
              <span class="apv-chip" style={{ background: accentSoft, color: accent }}>已同步 6 门课</span>
            </div>

            <div class="apv-field" style={{ background: fieldBg, color: inkMuted }}>
              <span>搜索课程、教室或笔记</span>
              <span class="apv-field-caret" style={{ background: accent }} />
            </div>
          </div>
        </div>

        <div class="apv-preview-ctl">
          <Segmented
            value={previewModeValue}
            onChange={v => setPreviewOverride(v as 'light' | 'dark')}
            options={[
              { value: 'light', label: '浅色预览' },
              { value: 'dark', label: '深色预览' },
            ]}
          />
        </div>

        <div class="group-label" style={{ marginTop: 16 }}>应用显示模式</div>
        <Segmented
          value={mode}
          onChange={onChangeMode}
          options={[
            { value: 'light', label: '浅色' },
            { value: 'dark', label: '深色' },
            { value: 'system', label: '自动' },
          ]}
        />

        <div class="group-label">主题配色</div>
        <div class="swatch-grid">
          {palettes.map(p => {
            const on = p.id === palette
            const base = previewModeValue === 'dark' ? p.dark : p.light
            return (
              <button
                key={p.id}
                type="button"
                style={{ '--swatch': p.swatch }}
                class={`swatch-card palette-chip ${on ? 'on' : ''}`}
                aria-pressed={on}
                onClick={() => onChangePalette(p.id)}
              >
                <span class="swatch-sample" style={{ background: base['--sheet-bg'] }}>
                  <span class="sw-mini-sheet" style={{ background: base['--card-elev'] }} />
                  <span class="sw-mini-pill" style={{ background: p.swatch }} />
                  <span class="sw-mini-chip" style={{ background: base['--recess'] }} />
                  <span class="sw-mini-btn" style={{ background: base['--accent-solid'] }} />
                </span>
                <div class="swatch-card-title">
                  <strong>{p.name}</strong>
                  {on && <span class="swatch-selected"><Check size={12} strokeWidth={3} /></span>}
                </div>
                <small class="swatch-card-desc">{p.desc}</small>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
