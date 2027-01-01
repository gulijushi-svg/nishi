import type { ComponentChildren, JSX } from 'preact'
import type { CourseColor } from '../theme'
import { bedding } from './geology'

const veins = [0.34, 0.5, 0.68, 0.86]

export const pigment = (color: CourseColor | undefined): JSX.CSSProperties => ({
  '--pig': color?.bg || 'var(--accent-solid)',
  '--pig-ink': color?.title || '#ffffff',
} as JSX.CSSProperties)

// 一条岩层的轮廓：顶部起伏的层面，内部顺着走向的细纹。
export function Bedding({ seed, veined = false }: { seed: string; veined?: boolean }) {
  return (
    <>
      <svg class="st-edge" viewBox="0 0 400 16" preserveAspectRatio="none" aria-hidden="true">
        <path d={`${bedding(seed, 400, 15)}V16H0Z`} />
      </svg>
      {veined && (
        <svg class="st-veins" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden="true">
          {veins.map((y, i) => (
            <path key={y} d={bedding(`${seed}${i}`, 400, 26, 5)} transform={`translate(0 ${y * 200 - 13})`} />
          ))}
        </svg>
      )}
    </>
  )
}

export function Band({ seed, color, class: cls = '', veined, label, onClick, children }: {
  seed: string
  color?: CourseColor
  class?: string
  veined?: boolean
  label?: string
  onClick: () => void
  children: ComponentChildren
}) {
  return (
    <button type="button" class={`st-band ${cls}`} style={pigment(color)} aria-label={label} onClick={onClick}>
      <Bedding seed={seed} veined={veined} />
      {children}
    </button>
  )
}
