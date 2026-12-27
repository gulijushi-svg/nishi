import logo from '../nishi-logo.png'

// 与 Android / HarmonyOS 欢迎页共用原始透明图，不叠底、不裁切。
export function BrandLogo({ label = '' }: { label?: string }) {
  return <img class="brand-mark" src={logo} width="48" height="48" alt={label} draggable={false} />
}
