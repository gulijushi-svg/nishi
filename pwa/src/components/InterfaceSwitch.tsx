import type { InterfaceId } from '../theme'
import '../styles/interface-switch.css'

const INTERFACES: { id: InterfaceId; name: string; desc: string }[] = [
  { id: 'strata', name: '岩彩', desc: '矿物色与层叠课表' },
  { id: 'lake', name: '湖畔', desc: '校园湖景与白色纸页' },
]

export function InterfaceSwitch({ value, onChange }: { value: InterfaceId; onChange?: (ui: InterfaceId) => void }) {
  return (
    <div class="ui-switcher" role="group" aria-label="界面风格">
      {INTERFACES.map(({ id, name, desc }) => (
        <button key={id} type="button" class={value === id ? 'on' : ''} aria-pressed={value === id} onClick={() => onChange?.(id)}>
          <span class={`ui-thumb is-${id}`} aria-hidden="true"><i /><i /><i /><i /></span>
          <strong>{name}</strong>
          <small>{desc}</small>
        </button>
      ))}
    </div>
  )
}
