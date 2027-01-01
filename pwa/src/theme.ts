// 泥石 v6 视觉引擎：5 套原生主题 × 深浅双态，联动全出血湖畔天光（--sky-a/b）、连续纸页（--sheet-bg）与矿物课表色阶。
import type { CourseBlock } from './types'
import { MINERAL_COURSE_COLORS, MINERAL_PALETTES } from './strata/mineral'

export type PaletteId = 'classic' | 'pine' | 'mist' | 'paper' | 'obsidian'
export type ThemeMode = 'system' | 'dark' | 'light'
export type InterfaceId = 'lake' | 'strata'

export interface Appearance { palette: PaletteId; mode: ThemeMode; ui: InterfaceId }

export interface PaletteMeta {
  id: PaletteId
  name: string
  desc: string
  swatch: string
  light: Record<string, string>
  dark: Record<string, string>
}

export const PALETTES: PaletteMeta[] = [
  {
    id: 'classic',
    name: '经典深蓝',
    desc: '湖光天青与校园深蓝',
    swatch: '#1f4cd9',
    dark: {
      '--bg-top': '#0a1222',
      '--bg': '#090f1c',
      '--sheet-bg': '#0f1624',
      '--surface': '#0f1624',
      '--surface-solid': '#0f1624',
      '--recess': '#26344f',
      '--recess-hover': '#2f3f5f',
      '--card-elev': '#1d2940',
      '--field-bg': '#131c2e',
      '--surface-2': '#172236',
      '--hairline': 'rgba(255, 255, 255, 0.085)',
      '--hairline-strong': 'rgba(255, 255, 255, 0.16)',
      '--rim': 'rgba(255, 255, 255, 0.085)',
      '--rim-strong': 'rgba(255, 255, 255, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.12)',
      '--sky-a': 'rgba(11, 22, 46, 0.86)',
      '--sky-b': 'rgba(15, 31, 64, 0.64)',
      '--accent': '#7eb0ff',
      '--accent-solid': '#2f5ef0',
      '--accent-soft': 'rgba(126, 176, 255, 0.14)',
      '--dock-active': 'rgba(126, 176, 255, 0.14)',
      '--ice-a': '#152747',
      '--ice-b': '#0e1b33',
      '--ice-ink': '#eef4ff',
      '--ice-muted': '#a1b8dc',
      '--ice-btn': '#2f5ef0',
      '--meta-color': '#0b162e',
    },
    light: {
      '--bg-top': '#163168',
      '--bg': '#f2f5fb',
      '--sheet-bg': '#f4f6fb',
      '--surface': '#ffffff',
      '--surface-solid': '#ffffff',
      '--recess': '#e2eaf6',
      '--recess-hover': '#d5e0f2',
      '--card-elev': '#ffffff',
      '--field-bg': '#e2eaf6',
      '--surface-2': '#e9eff9',
      '--hairline': 'rgba(18, 36, 70, 0.08)',
      '--hairline-strong': 'rgba(18, 36, 70, 0.15)',
      '--rim': 'rgba(18, 36, 70, 0.08)',
      '--rim-strong': 'rgba(18, 36, 70, 0.15)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.90)',
      '--sky-a': 'rgba(15, 36, 78, 0.80)',
      '--sky-b': 'rgba(22, 54, 114, 0.54)',
      '--accent': '#1f4cd9',
      '--accent-solid': '#1f4cd9',
      '--accent-soft': '#e5eefc',
      '--dock-active': '#e5eefc',
      '--ice-a': '#183770',
      '--ice-b': '#224b94',
      '--ice-ink': '#f5f9ff',
      '--ice-muted': '#bdd4f8',
      '--ice-btn': '#ffffff',
      '--meta-color': '#163168',
    },
  },
  {
    id: 'pine',
    name: '松烟青',
    desc: '松针墨绿与湖畔苍翠',
    swatch: '#0f766e',
    dark: {
      '--bg-top': '#081818',
      '--bg': '#081010',
      '--sheet-bg': '#0e1818',
      '--surface': '#0e1818',
      '--surface-solid': '#0e1818',
      '--recess': '#233a38',
      '--recess-hover': '#2c4744',
      '--card-elev': '#1b2d2c',
      '--field-bg': '#122220',
      '--surface-2': '#162626',
      '--hairline': 'rgba(255, 255, 255, 0.085)',
      '--hairline-strong': 'rgba(255, 255, 255, 0.16)',
      '--rim': 'rgba(255, 255, 255, 0.085)',
      '--rim-strong': 'rgba(255, 255, 255, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.11)',
      '--sky-a': 'rgba(9, 34, 33, 0.86)',
      '--sky-b': 'rgba(13, 49, 47, 0.64)',
      '--accent': '#5eead4',
      '--accent-solid': '#0f766e',
      '--accent-soft': 'rgba(94, 234, 212, 0.13)',
      '--dock-active': 'rgba(94, 234, 212, 0.13)',
      '--ice-a': '#113331',
      '--ice-b': '#0b2221',
      '--ice-ink': '#e8fbf8',
      '--ice-muted': '#94ccc2',
      '--ice-btn': '#0f766e',
      '--meta-color': '#092221',
    },
    light: {
      '--bg-top': '#12423d',
      '--bg': '#f1f5f3',
      '--sheet-bg': '#f3f7f5',
      '--surface': '#ffffff',
      '--surface-solid': '#ffffff',
      '--recess': '#ddebe5',
      '--recess-hover': '#cfdfda',
      '--card-elev': '#ffffff',
      '--field-bg': '#ddebe5',
      '--surface-2': '#e5efec',
      '--hairline': 'rgba(14, 48, 44, 0.08)',
      '--hairline-strong': 'rgba(14, 48, 44, 0.15)',
      '--rim': 'rgba(14, 48, 44, 0.08)',
      '--rim-strong': 'rgba(14, 48, 44, 0.15)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.90)',
      '--sky-a': 'rgba(12, 54, 49, 0.82)',
      '--sky-b': 'rgba(18, 76, 69, 0.54)',
      '--accent': '#0d6d65',
      '--accent-solid': '#0d6d65',
      '--accent-soft': '#e1f2ee',
      '--dock-active': '#e1f2ee',
      '--ice-a': '#124a45',
      '--ice-b': '#19625b',
      '--ice-ink': '#f2fbf9',
      '--ice-muted': '#b5e0d8',
      '--ice-btn': '#ffffff',
      '--meta-color': '#12423d',
    },
  },
  {
    id: 'mist',
    name: '雾靛蓝',
    desc: '晨雾钟楼与通透靛蓝',
    swatch: '#4652ca',
    dark: {
      '--bg-top': '#0e1126',
      '--bg': '#0a0c18',
      '--sheet-bg': '#121526',
      '--surface': '#121526',
      '--surface-solid': '#121526',
      '--recess': '#2d3556',
      '--recess-hover': '#374166',
      '--card-elev': '#232946',
      '--field-bg': '#181c33',
      '--surface-2': '#1c213b',
      '--hairline': 'rgba(255, 255, 255, 0.085)',
      '--hairline-strong': 'rgba(255, 255, 255, 0.16)',
      '--rim': 'rgba(255, 255, 255, 0.085)',
      '--rim-strong': 'rgba(255, 255, 255, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.12)',
      '--sky-a': 'rgba(20, 24, 58, 0.86)',
      '--sky-b': 'rgba(30, 36, 82, 0.64)',
      '--accent': '#a5b4fc',
      '--accent-solid': '#4f5bd5',
      '--accent-soft': 'rgba(165, 180, 252, 0.14)',
      '--dock-active': 'rgba(165, 180, 252, 0.14)',
      '--ice-a': '#212654',
      '--ice-b': '#15193b',
      '--ice-ink': '#f0f2ff',
      '--ice-muted': '#acb5e5',
      '--ice-btn': '#4f5bd5',
      '--meta-color': '#14183a',
    },
    light: {
      '--bg-top': '#2a3270',
      '--bg': '#f2f3fa',
      '--sheet-bg': '#f4f5fb',
      '--surface': '#ffffff',
      '--surface-solid': '#ffffff',
      '--recess': '#e2e6f5',
      '--recess-hover': '#d4daef',
      '--card-elev': '#ffffff',
      '--field-bg': '#e2e6f5',
      '--surface-2': '#e9ecf8',
      '--hairline': 'rgba(30, 37, 84, 0.08)',
      '--hairline-strong': 'rgba(30, 37, 84, 0.15)',
      '--rim': 'rgba(30, 37, 84, 0.08)',
      '--rim-strong': 'rgba(30, 37, 84, 0.15)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.90)',
      '--sky-a': 'rgba(30, 37, 88, 0.82)',
      '--sky-b': 'rgba(46, 55, 122, 0.54)',
      '--accent': '#434fc4',
      '--accent-solid': '#434fc4',
      '--accent-soft': '#e8eafc',
      '--dock-active': '#e8eafc',
      '--ice-a': '#2b3478',
      '--ice-b': '#3b4699',
      '--ice-ink': '#f5f6ff',
      '--ice-muted': '#c4cbf5',
      '--ice-btn': '#ffffff',
      '--meta-color': '#2a3270',
    },
  },
  {
    id: 'paper',
    name: '纸陶暖',
    desc: '素宣米白与落日砖红',
    swatch: '#ad4f31',
    dark: {
      '--bg-top': '#18100d',
      '--bg': '#110c0a',
      '--sheet-bg': '#1a1411',
      '--surface': '#1a1411',
      '--surface-solid': '#1a1411',
      '--recess': '#3a2e26',
      '--recess-hover': '#473930',
      '--card-elev': '#2e241e',
      '--field-bg': '#221a15',
      '--surface-2': '#271e1a',
      '--hairline': 'rgba(255, 245, 238, 0.09)',
      '--hairline-strong': 'rgba(255, 245, 238, 0.16)',
      '--rim': 'rgba(255, 245, 238, 0.09)',
      '--rim-strong': 'rgba(255, 245, 238, 0.16)',
      '--sheet-rim': 'rgba(255, 238, 224, 0.12)',
      '--sky-a': 'rgba(44, 23, 16, 0.86)',
      '--sky-b': 'rgba(66, 35, 24, 0.64)',
      '--accent': '#f2a488',
      '--accent-solid': '#b55436',
      '--accent-soft': 'rgba(242, 164, 136, 0.14)',
      '--dock-active': 'rgba(242, 164, 136, 0.14)',
      '--ice-a': '#3a2218',
      '--ice-b': '#261710',
      '--ice-ink': '#fdf1eb',
      '--ice-muted': '#d6aa95',
      '--ice-btn': '#b55436',
      '--meta-color': '#2c1710',
    },
    light: {
      '--bg-top': '#5e2b1b',
      '--bg': '#f7f2eb',
      '--sheet-bg': '#f8f4ee',
      '--surface': '#ffffff',
      '--surface-solid': '#ffffff',
      '--recess': '#e8dfd1',
      '--recess-hover': '#dfd3c3',
      '--card-elev': '#fffdf9',
      '--field-bg': '#e8dfd1',
      '--surface-2': '#efe6da',
      '--hairline': 'rgba(72, 39, 24, 0.085)',
      '--hairline-strong': 'rgba(72, 39, 24, 0.16)',
      '--rim': 'rgba(72, 39, 24, 0.085)',
      '--rim-strong': 'rgba(72, 39, 24, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.90)',
      '--sky-a': 'rgba(66, 30, 19, 0.82)',
      '--sky-b': 'rgba(98, 46, 29, 0.54)',
      '--accent': '#9c4327',
      '--accent-solid': '#ab4d2f',
      '--accent-soft': '#f5e6df',
      '--dock-active': '#f5e6df',
      '--ice-a': '#632e1d',
      '--ice-b': '#833e27',
      '--ice-ink': '#fdf6f1',
      '--ice-muted': '#ecc8b7',
      '--ice-btn': '#ffffff',
      '--meta-color': '#5e2b1b',
    },
  },
  {
    id: 'obsidian',
    name: '曜石青',
    desc: '深矿黑石与冷冽冰青',
    swatch: '#166e7e',
    dark: {
      '--bg-top': '#080e12',
      '--bg': '#070a0d',
      '--sheet-bg': '#0d1217',
      '--surface': '#0d1217',
      '--surface-solid': '#0d1217',
      '--recess': '#25323c',
      '--recess-hover': '#2e3f4b',
      '--card-elev': '#1c262e',
      '--field-bg': '#131b21',
      '--surface-2': '#151d24',
      '--hairline': 'rgba(255, 255, 255, 0.09)',
      '--hairline-strong': 'rgba(255, 255, 255, 0.16)',
      '--rim': 'rgba(255, 255, 255, 0.09)',
      '--rim-strong': 'rgba(255, 255, 255, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.12)',
      '--sky-a': 'rgba(8, 22, 29, 0.88)',
      '--sky-b': 'rgba(13, 36, 46, 0.66)',
      '--accent': '#5ee1f4',
      '--accent-solid': '#166e7e',
      '--accent-soft': 'rgba(94, 225, 244, 0.13)',
      '--dock-active': 'rgba(94, 225, 244, 0.13)',
      '--ice-a': '#132730',
      '--ice-b': '#0d1b22',
      '--ice-ink': '#edf7fa',
      '--ice-muted': '#90b2be',
      '--ice-btn': '#166e7e',
      '--meta-color': '#08161d',
    },
    light: {
      '--bg-top': '#12313b',
      '--bg': '#f1f5f7',
      '--sheet-bg': '#f3f7f8',
      '--surface': '#ffffff',
      '--surface-solid': '#ffffff',
      '--recess': '#dde9ec',
      '--recess-hover': '#cddde1',
      '--card-elev': '#ffffff',
      '--field-bg': '#dde9ec',
      '--surface-2': '#e6eef0',
      '--hairline': 'rgba(16, 38, 46, 0.085)',
      '--hairline-strong': 'rgba(16, 38, 46, 0.16)',
      '--rim': 'rgba(16, 38, 46, 0.085)',
      '--rim-strong': 'rgba(16, 38, 46, 0.16)',
      '--sheet-rim': 'rgba(255, 255, 255, 0.90)',
      '--sky-a': 'rgba(13, 38, 46, 0.84)',
      '--sky-b': 'rgba(20, 58, 70, 0.56)',
      '--accent': '#126170',
      '--accent-solid': '#166e7e',
      '--accent-soft': '#e0f1f4',
      '--dock-active': '#e0f1f4',
      '--ice-a': '#143944',
      '--ice-b': '#1c4f5e',
      '--ice-ink': '#f2f9fb',
      '--ice-muted': '#b3d7e0',
      '--ice-btn': '#ffffff',
      '--meta-color': '#12313b',
    },
  },
]

const THEME_PREF_KEY = 'nishi.pwa.appearance'

const isInterface = (v: unknown): v is InterfaceId => v === 'lake' || v === 'strata'

export const palettesFor = (ui: InterfaceId) => ui === 'strata' ? MINERAL_PALETTES : PALETTES

// 链接里的 ?ui=strata / ?ui=lake 优先于本机偏好，便于直接分享某一套界面。
export function loadAppearance(): Appearance {
  let raw: Partial<Appearance> = {}
  try { raw = JSON.parse(localStorage.getItem(THEME_PREF_KEY) || '{}') || {} } catch { /* 使用默认外观 */ }
  const linked = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('ui') : null
  return {
    palette: PALETTES.some(p => p.id === raw.palette) ? raw.palette as PaletteId : 'classic',
    mode: raw.mode === 'light' || raw.mode === 'dark' ? raw.mode : 'system',
    ui: isInterface(linked) ? linked : isInterface(raw.ui) ? raw.ui : 'strata',
  }
}

let activeInterface: InterfaceId = 'strata'

export function applyAppearance(palette: PaletteId, mode: ThemeMode, ui: InterfaceId = 'strata'): boolean {
  activeInterface = ui
  const sysDark = typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
  const dark = mode === 'dark' || (mode === 'system' && sysDark)
  const palettes = palettesFor(ui)
  const spec = palettes.find(p => p.id === palette) || palettes[0]
  const vars = dark ? spec.dark : spec.light
  const root = document.documentElement
  root.dataset.theme = dark ? 'dark' : 'light'
  root.dataset.palette = palette
  root.dataset.ui = ui
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)
  const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null
  if (meta && vars['--meta-color']) meta.content = vars['--meta-color']
  try { localStorage.setItem(THEME_PREF_KEY, JSON.stringify({ palette, mode, ui })) } catch { /* ignore */ }
  return dark
}

// 12 组矿物低浊度课程色：浅色清透纸洗 + 实色左脊；深色宝石暗洗 + 清亮字色。
export interface CourseColor {
  bg: string
  title: string
  body: string
  dot: string
  darkDot?: string
  darkBg?: string
  darkTitle?: string
}

const COURSE_SPECS: { h: number; lightTextL: number; darkH: number; darkS: number; darkL: number }[] = [
  { h: 215, lightTextL: 31, darkH: 215, darkS: 46, darkL: 20 },
  { h: 172, lightTextL: 24, darkH: 174, darkS: 42, darkL: 18 },
  { h: 256, lightTextL: 34, darkH: 255, darkS: 40, darkL: 22 },
  { h: 16,  lightTextL: 30, darkH: 15,  darkS: 42, darkL: 20 },
  { h: 146, lightTextL: 24, darkH: 150, darkS: 36, darkL: 18 },
  { h: 336, lightTextL: 33, darkH: 338, darkS: 40, darkL: 21 },
  { h: 196, lightTextL: 26, darkH: 198, darkS: 44, darkL: 19 },
  { h: 282, lightTextL: 34, darkH: 282, darkS: 36, darkL: 21 },
  { h: 34,  lightTextL: 27, darkH: 28,  darkS: 42, darkL: 20 },
  { h: 230, lightTextL: 34, darkH: 230, darkS: 42, darkL: 22 },
  { h: 352, lightTextL: 34, darkH: 352, darkS: 42, darkL: 21 },
  { h: 160, lightTextL: 25, darkH: 162, darkS: 38, darkL: 18 },
]

export const COURSE_PALETTES: CourseColor[] = COURSE_SPECS.map(({ h, lightTextL, darkH, darkS, darkL }) => ({
  bg: `hsl(${h} 48% 93%)`,
  title: `hsl(${h} 54% ${lightTextL}%)`,
  body: `hsl(${h} 40% ${lightTextL + 6}%)`,
  dot: `hsl(${h} 60% 48%)`,
  darkDot: `hsl(${darkH} 72% 66%)`,
  darkBg: `hsl(${darkH} ${darkS}% ${darkL}%)`,
  darkTitle: `hsl(${darkH} 74% 89%)`,
}))

export function buildCourseColorMap(courses: CourseBlock[], ui: InterfaceId = activeInterface): Map<string, CourseColor> {
  const colors = ui === 'strata' ? MINERAL_COURSE_COLORS : COURSE_PALETTES
  const byName = new Map<string, Set<number>>()
  for (const c of courses) {
    if (!byName.has(c.name)) byName.set(c.name, new Set())
    const set = byName.get(c.name)!
    for (const w of c.weeks) set.add(w)
  }
  const names = [...byName.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const assigned = new Map<string, number>()
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    const weeks = byName.get(name)!
    const used = new Set<number>()
    for (const [other, idx] of assigned.entries()) {
      const otherWeeks = byName.get(other)!
      for (const w of weeks) {
        if (otherWeeks.has(w)) { used.add(idx); break }
      }
    }
    let chosen = i % colors.length
    for (let k = 0; k < colors.length; k++) {
      if (!used.has(k)) { chosen = k; break }
    }
    assigned.set(name, chosen)
  }
  const out = new Map<string, CourseColor>()
  for (const [name, idx] of assigned.entries()) out.set(name, colors[idx])
  return out
}
