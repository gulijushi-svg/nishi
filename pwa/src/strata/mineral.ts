// 「岩彩」界面的矿物色：课程用 12 种颜料实色，五套主题对应五种主石色。
import type { CourseColor, PaletteMeta } from '../theme'

export interface Pigment { name: string; fill: string; ink: string }

const LIGHT_INK = '#ffffff'
const DARK_INK = '#14191c'

// 深浅交替排列：相邻课程分到的颜料明度差大，岩层边界清楚。
export const PIGMENTS: Pigment[] = [
  { name: '石青', fill: '#1d5c9f', ink: LIGHT_INK },
  { name: '雌黄', fill: '#e8b137', ink: DARK_INK },
  { name: '石绿', fill: '#1f7558', ink: LIGHT_INK },
  { name: '朱砂', fill: '#c23d27', ink: LIGHT_INK },
  { name: '三青', fill: '#8fbcd8', ink: DARK_INK },
  { name: '赭石', fill: '#84462a', ink: LIGHT_INK },
  { name: '三绿', fill: '#8dc6a7', ink: DARK_INK },
  { name: '群青', fill: '#2c3f90', ink: LIGHT_INK },
  { name: '云母', fill: '#c5ccc9', ink: DARK_INK },
  { name: '胭脂', fill: '#8d2c49', ink: LIGHT_INK },
  { name: '紫英', fill: '#665190', ink: LIGHT_INK },
  { name: '石墨', fill: '#475056', ink: LIGHT_INK },
]

export const MINERAL_COURSE_COLORS: CourseColor[] = PIGMENTS.map(({ fill, ink }) => ({
  bg: fill, title: ink, body: ink, dot: fill, darkBg: fill, darkTitle: ink, darkDot: fill,
}))

const LIGHT_GROUND = {
  '--bg-top': '#eef1f0',
  '--bg': '#eef1f0',
  '--sheet-bg': '#eef1f0',
  '--surface': '#ffffff',
  '--surface-solid': '#ffffff',
  '--recess': '#dde3e1',
  '--recess-hover': '#d0d8d5',
  '--card-elev': '#ffffff',
  '--field-bg': '#e0e6e4',
  '--surface-2': '#e5eae8',
  '--hairline': 'rgba(20, 25, 28, 0.10)',
  '--hairline-strong': 'rgba(20, 25, 28, 0.20)',
  '--rim': 'rgba(20, 25, 28, 0.10)',
  '--rim-strong': 'rgba(20, 25, 28, 0.20)',
  '--sheet-rim': 'transparent',
  '--ice-ink': '#ffffff',
  '--ice-muted': 'rgba(255, 255, 255, 0.84)',
  '--ice-btn': '#ffffff',
  '--meta-color': '#eef1f0',
}

const DARK_GROUND = {
  '--bg-top': '#101416',
  '--bg': '#101416',
  '--sheet-bg': '#101416',
  '--surface': '#1a2023',
  '--surface-solid': '#1a2023',
  '--recess': '#283035',
  '--recess-hover': '#333d42',
  '--card-elev': '#1a2023',
  '--field-bg': '#222a2e',
  '--surface-2': '#20272a',
  '--hairline': 'rgba(238, 241, 240, 0.10)',
  '--hairline-strong': 'rgba(238, 241, 240, 0.20)',
  '--rim': 'rgba(238, 241, 240, 0.10)',
  '--rim-strong': 'rgba(238, 241, 240, 0.20)',
  '--sheet-rim': 'transparent',
  '--ice-ink': '#ffffff',
  '--ice-muted': 'rgba(255, 255, 255, 0.84)',
  '--ice-btn': '#ffffff',
  '--meta-color': '#101416',
}

function stone(solid: string, accent: string, ground: Record<string, string>): Record<string, string> {
  const soft = `color-mix(in srgb, ${accent} 15%, ${ground['--sheet-bg']})`
  return {
    ...ground,
    '--accent': accent,
    '--accent-solid': solid,
    '--accent-soft': soft,
    '--dock-active': soft,
    '--ice-a': solid,
    '--ice-b': solid,
    '--sky-a': solid,
    '--sky-b': solid,
  }
}

export const MINERAL_PALETTES: PaletteMeta[] = ([
  ['classic', '石青', '蓝铜矿，青绿山水的青', '#1d5c9f', '#1d5c9f', '#94c2e6'],
  ['pine', '石绿', '孔雀石，青绿山水的绿', '#1f7558', '#1a694e', '#8fd0b0'],
  ['mist', '群青', '青金石，最深的一层蓝', '#3b4ba6', '#3b4ba6', '#aab5f2'],
  ['paper', '朱砂', '辰砂，印泥的红', '#b93a25', '#b13520', '#f3a48f'],
  ['obsidian', '石墨', '黑石脂，接近墨的灰', '#475056', '#3d464b', '#b9c4c9'],
] as const).map(([id, name, desc, solid, accentLight, accentDark]) => ({
  id, name, desc, swatch: solid,
  light: stone(solid, accentLight, LIGHT_GROUND),
  dark: stone(solid, accentDark, DARK_GROUND),
}))
