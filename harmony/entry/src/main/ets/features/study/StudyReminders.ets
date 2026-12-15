import { common } from '@kit.AbilityKit'
import { reminderAgentManager } from '@kit.BackgroundTasksKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { notificationManager } from '@kit.NotificationKit'
import { NOTE_REMINDER_LIMIT, reminderTarget } from '../../shared/ReminderPolicy'
import { StudyEntry } from './StudyModel'

const NOTE_GROUP: string = 'nishi.study.v1.'
const START_SLOT: number = 20000
const END_SLOT: number = 30000

function owned(info: reminderAgentManager.ReminderInfo): boolean {
  const slot: number = info.reminderReq.notificationId ?? -1
  const group: string = info.reminderReq.groupId ?? ''
  return slot >= START_SLOT && slot < END_SLOT && group.startsWith(NOTE_GROUP)
}

function sameEntry(info: reminderAgentManager.ReminderInfo, id: number): boolean {
  return owned(info) && info.reminderReq.groupId === NOTE_GROUP + id.toString()
}

// The saved ID can become stale when an app is restored from backup. A lookup
// must verify both the reminder's namespace and entry before cancelling it.
export async function cancelStudyReminder(id: number, alarmId: number): Promise<boolean> {
  if (alarmId < 0) return true
  try {
    const ledger: reminderAgentManager.ReminderInfo[] = await reminderAgentManager.getAllValidReminders()
    const alarm: reminderAgentManager.ReminderInfo | undefined =
      ledger.find((info: reminderAgentManager.ReminderInfo): boolean => info.reminderId === alarmId && sameEntry(info, id))
    if (alarm !== undefined) await reminderAgentManager.cancelReminder(alarmId)
    return true
  } catch (failure) {
    return (failure as BusinessError).code === 1700003
  }
}

export async function publishStudyReminder(ctx: common.Context, entry: StudyEntry): Promise<number> {
  if (!Number.isSafeInteger(entry.id) || entry.id <= 0 || entry.kind === 'grade') throw new Error('INVALID_ENTRY')
  if (entry.alarmAt <= Date.now()) throw new Error('PAST_REMINDER')
  let enabled: boolean = false
  try {
    if (!await notificationManager.isNotificationEnabled()) {
      await notificationManager.requestEnableNotification(ctx as common.UIAbilityContext)
    }
    enabled = await notificationManager.isNotificationEnabled()
  } catch {
    enabled = false
  }
  if (!enabled) throw new Error('NOTIFICATIONS_OFF')
  let ledger: reminderAgentManager.ReminderInfo[] = []
  try {
    ledger = await reminderAgentManager.getAllValidReminders()
  } catch {
    throw new Error('REMINDER_UNAVAILABLE')
  }
  const mine: reminderAgentManager.ReminderInfo[] = ledger.filter((info: reminderAgentManager.ReminderInfo): boolean => owned(info))
  const replacing: boolean = mine.some((info: reminderAgentManager.ReminderInfo): boolean =>
    sameEntry(info, entry.id) && info.reminderId === entry.alarmId)
  if (mine.length >= NOTE_REMINDER_LIMIT && !replacing) throw new Error('NOTE_LIMIT')
  const used: Set<number> = new Set<number>()
  mine.forEach((info: reminderAgentManager.ReminderInfo) => { used.add(info.reminderReq.notificationId ?? -1) })
  let slot: number = START_SLOT
  while (slot < END_SLOT && used.has(slot)) slot++
  if (slot >= END_SLOT) throw new Error('NOTE_LIMIT')
  const at: Date = new Date(entry.alarmAt)
  const dateTime: reminderAgentManager.LocalDateTime = {
    year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate(),
    hour: at.getHours(), minute: at.getMinutes(), second: 0
  }
  const request: reminderAgentManager.ReminderRequestCalendar = {
    reminderType: reminderAgentManager.ReminderType.REMINDER_TYPE_CALENDAR,
    dateTime: dateTime, notificationId: slot, groupId: NOTE_GROUP + entry.id,
    title: '泥石 · 课程笔记提醒',
    content: '点按查看课程笔记。',
    ringDuration: 0, snoozeTimes: 0, tapDismissed: true, wantAgent: reminderTarget(ctx, 'study', entry.id)
  }
  if (entry.alarmAt <= Date.now()) throw new Error('PAST_REMINDER')
  try {
    return await reminderAgentManager.publishReminder(request)
  } catch (failure) {
    const code: number = (failure as BusinessError).code
    if (code === 1700001) throw new Error('NOTIFICATIONS_OFF')
    if (code === 1700002) throw new Error('REMINDER_LIMIT')
    throw new Error('REMINDER_UNAVAILABLE')
  }
}
