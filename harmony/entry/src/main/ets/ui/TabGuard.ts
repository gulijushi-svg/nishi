/** SwiftUI MainTabView ordering. Home notification presentation hosts a nested page. */
export const ROOT_TABS: string[] = ['首页', '课表', '学习', '服务', '我的']

export function editorKey(tab: number, homeCourseSheet: boolean = false): string {
  if (tab === 1) return 'nishiSchedule'
  if (tab === 0 && homeCourseSheet) return 'nishiCourseNote'
  if (tab === 3) return 'nishiService'
  if (tab === 4) return 'nishiProfile'
  return ''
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
