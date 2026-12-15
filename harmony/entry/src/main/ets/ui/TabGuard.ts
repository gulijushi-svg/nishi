/** Original Android main shell has exactly four tabs. Home can host a service form or study panel. */
export const ROOT_TABS: string[] = ['首页', '日程', '学习', '我的']

export function editorKey(tab: number, home: string = ''): string {
  if (tab === 1) return 'nishiSchedule'
  if (tab === 2) return 'nishiStudy'
  if (tab === 3) return 'nishiProfile'
  if (tab !== 0) return ''
  if (home === 'water' || home === 'wash' || home === 'electricity') return 'nishiService'
  if (home === 'exams' || home === 'grades' || home === 'notices') return 'nishiStudy'
  return ''
}

export function tabAt(x: number, width: number, rtl: boolean = false): number {
  if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0) return -1
  const index = Math.max(0, Math.min(ROOT_TABS.length - 1, Math.floor(x * ROOT_TABS.length / width)))
  return rtl ? ROOT_TABS.length - 1 - index : index
}

/** Single pending destination; direct Back must not resume an old tab attempt. */
export class TabGuard {
  private origin: number = -1
  private target: number = -1

  clear(): void {
    this.origin = -1
    this.target = -1
  }

  maySwitch(current: number, next: number, editing: boolean): boolean {
    this.clear()
    if (!editing) return true
    this.origin = current
    this.target = next
    return false
  }

  consume(current: number): number {
    const next = this.origin === current ? this.target : -1
    this.clear()
    return next
  }
}
