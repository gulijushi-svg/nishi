// 青绿山水：取《千里江山图》的设色次序，峰顶石青、山腰石绿、坡脚赭石。没课的日子和欢迎页用它。
import { ridge, type Peak } from './geology'

// 画幅按横卷取景：手机和竖屏只截取中段，宽屏展开两侧。
const SPAN: [number, number] = [-250, 1050]
const H = 460

const RANGES: { tone: 'far' | 'mid' | 'near' | 'front'; base: number; peaks: Peak[] }[] = [
  { tone: 'far', base: 330, peaks: [{ x: -170, h: 78, w: 104 }, { x: 90, h: 96, w: 92 }, { x: 250, h: 142, w: 84 }, { x: 420, h: 84, w: 110 }, { x: 640, h: 128, w: 96 }, { x: 780, h: 92, w: 80 }, { x: 930, h: 150, w: 90 }] },
  { tone: 'mid', base: 372, peaks: [{ x: -240, h: 120, w: 90 }, { x: 20, h: 168, w: 82 }, { x: 168, h: 112, w: 70 }, { x: 372, h: 216, w: 78 }, { x: 468, h: 128, w: 70 }, { x: 716, h: 188, w: 88 }, { x: 1020, h: 204, w: 86 }] },
  { tone: 'near', base: 418, peaks: [{ x: -110, h: 112, w: 92 }, { x: 110, h: 176, w: 74 }, { x: 236, h: 92, w: 70 }, { x: 556, h: 196, w: 84 }, { x: 664, h: 104, w: 72 }, { x: 880, h: 172, w: 80 }] },
  { tone: 'front', base: 470, peaks: [{ x: -230, h: 130, w: 120 }, { x: -10, h: 118, w: 120 }, { x: 318, h: 92, w: 130 }, { x: 800, h: 148, w: 128 }, { x: 1040, h: 110, w: 110 }] },
]

const FOLDS = [0.86, 0.72, 0.58, 0.45, 0.33]

const scene = RANGES.map(range => ({
  ...range,
  body: `${ridge(range.tone, range.peaks, SPAN, range.base)}V${H + 20}H${SPAN[0]}Z`,
  folds: FOLDS.map(k => ridge(range.tone, range.peaks, SPAN, range.base, k)),
}))

export function Landscape({ id }: { id: string }) {
  return (
    <svg class="st-scene" viewBox={`${SPAN[0]} 0 ${SPAN[1] - SPAN[0]} ${H}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        {scene.map(({ tone }) => (
          <linearGradient key={tone} id={`${id}-${tone}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" class={`st-${tone}-top`} />
            <stop offset=".52" class={`st-${tone}-mid`} />
            <stop offset="1" class={`st-${tone}-foot`} />
          </linearGradient>
        ))}
      </defs>
      <circle class="st-sun" cx="500" cy="96" r="32" />
      {scene.map(({ tone, body, folds }) => (
        <g key={tone} class={`st-range st-range-${tone}`}>
          <path d={body} fill={`url(#${id}-${tone})`} />
          {folds.map((d, i) => <path key={i} class="st-fold" d={d} />)}
        </g>
      ))}
    </svg>
  )
}
