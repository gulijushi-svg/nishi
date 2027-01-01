// 岩层的数据与几何：把一天的课排成由浅到深的地层，并生成可复现的层理曲线。
import type { CourseBlock, PeriodTime } from '../types'

export const toMinutes = (clock: string) => {
  const [h, m] = clock.split(':').map(Number)
  return h * 60 + m
}

export type Phase = 'now' | 'next' | 'later' | 'past'

export interface Stratum {
  course: CourseBlock
  start: string
  end: string
  phase: Phase
  /** 距离下课（now）或上课（next / later）的分钟数 */
  minutes: number
  /** 已经过去的比例，只有正在上的课大于 0 且小于 1 */
  progress: number
}

// 正在上的课在最表层，其次是还没上的；上完的沉到底部，越早结束埋得越深。
export function dayStrata(courses: CourseBlock[], periods: PeriodTime[], nowMinutes: number): Stratum[] {
  const layers = courses.flatMap((course): Stratum[] => {
    const start = periods[course.startPeriod - 1]?.start
    const end = periods[course.endPeriod - 1]?.end
    if (!start || !end) return []
    const a = toMinutes(start)
    const b = toMinutes(end)
    const phase: Phase = nowMinutes >= b ? 'past' : nowMinutes >= a ? 'now' : 'later'
    return [{
      course, start, end, phase,
      minutes: phase === 'now' ? b - nowMinutes : Math.max(0, a - nowMinutes),
      progress: phase === 'now' ? (nowMinutes - a) / Math.max(1, b - a) : phase === 'past' ? 1 : 0,
    }]
  })
  const byStart = (x: Stratum, y: Stratum) => x.start.localeCompare(y.start)
  const live = layers.filter(l => l.phase === 'now').sort(byStart)
  const ahead = layers.filter(l => l.phase === 'later').sort(byStart)
  const past = layers.filter(l => l.phase === 'past').sort((x, y) => byStart(y, x))
  if (ahead[0]) ahead[0].phase = 'next'
  return [...live, ...ahead, ...past]
}

function seeded(seed: string): () => number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

type Point = [number, number]
const r = (n: number) => Math.round(n * 10) / 10

// Catmull-Rom 转三次贝塞尔：曲线穿过每个点且没有折角。
function smooth(points: Point[]): string {
  let d = `M${r(points[0][0])} ${r(points[0][1])}`
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] || points[i]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[i + 2] || p2
    d += `C${r(p1[0] + (p2[0] - p0[0]) / 6)} ${r(p1[1] + (p2[1] - p0[1]) / 6)} ${r(p2[0] - (p3[0] - p1[0]) / 6)} ${r(p2[1] - (p3[1] - p1[1]) / 6)} ${r(p2[0])} ${r(p2[1])}`
  }
  return d
}

// 层理曲线，坐标落在 [0, width] × [0, height]。
export function bedding(seed: string, width: number, height: number, steps = 6): string {
  const rand = seeded(seed)
  return smooth(Array.from({ length: steps + 1 }, (_, i): Point => [
    (width / steps) * i,
    height * (0.12 + 0.76 * rand()),
  ]))
}

export interface Peak { x: number; h: number; w: number }

// 山脊线：每座峰是一个尖顶缓坡的隆起，叠加后取样。scale 小于 1 时得到山体内部的皴线。
export function ridge(seed: string, peaks: Peak[], [from, to]: [number, number], base: number, scale = 1): string {
  const rand = seeded(seed)
  const phase = rand() * 6
  const steps = 96
  return smooth(Array.from({ length: steps + 1 }, (_, i): Point => {
    const x = from + ((to - from) / steps) * i
    const rise = peaks.reduce((top, p) => {
      const t = Math.abs(x - p.x) / p.w
      return Math.max(top, p.h * Math.exp(-(t ** 1.25)))
    }, 0)
    const rough = (Math.sin(x / 17 + phase) * 2.6 + Math.sin(x / 7.3 + phase * 2) * 1.3) * Math.min(1, rise / 60)
    return [x, base - (rise + rough) * scale]
  }))
}
