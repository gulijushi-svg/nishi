import { i18n } from '@kit.LocalizationKit'
import { lunarLabel } from './ScheduleParity'

/** Native ICU lunar calendar, like Android ICU; no lookup and no separate data. */
export class ScheduleLunar {
  private calendar: i18n.Calendar | undefined = undefined
  private cache: Map<string, string> = new Map<string, string>()

  text(iso: string, full: boolean = false): string {
    const key: string = iso + (full ? 'F' : 'S')
    const found: string | undefined = this.cache.get(key)
    if (found !== undefined) return found
    try {
      if (this.calendar === undefined) {
        this.calendar = i18n.getCalendar('zh-Hans', 'chinese')
        this.calendar.setTimeZone('Asia/Shanghai')
      }
      const date: Date = new Date(iso + 'T12:00:00+08:00')
      this.calendar.setTime(date)
      const text: string = lunarLabel(this.calendar.get('month') + 1, this.calendar.get('date'), full)
      if (this.cache.size >= 1024) this.cache.clear()
      this.cache.set(key, text)
      return text
    } catch {
      return ''
    }
  }
}

export const lunar: ScheduleLunar = new ScheduleLunar()
