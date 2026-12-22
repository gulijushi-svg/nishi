import { common } from '@kit.AbilityKit'
import { COURSE_NOTE_PHOTOS_LIMIT, StudyBook, StudyEntry, copyEntry, photoRefs, removeEntry, saveEntry, setPhotoRefs } from './StudyModel'
import { assertNotebookScope, commitStudyBook, demoNotebookActive } from './StudyStore'
import { removeStudyPhoto, writeStudyPhoto } from './StudyPhoto'
import { cancelStudyReminder, publishStudyReminder } from './StudyReminders'

export class StudyChange {
  book: StudyBook = new StudyBook()
  warning: string = ''
}

// Keep the old alarm and attachment files until the replacement and its notebook
// entry are durable. Cleanup compensates only resources created by this edit.
export async function changeStudyEntry(ctx: common.Context, before: StudyBook, row: StudyEntry,
  deleting: boolean, newPhotoUri: string = '', morePhotos: string[] = []): Promise<StudyChange> {
  assertNotebookScope(before)
  const id: number = row.id === 0 ? before.nextId : row.id
  const old: StudyEntry | undefined = before.entries.find((item: StudyEntry): boolean => item.id === id)
  const result: StudyChange = new StudyChange()
  if (demoNotebookActive()) {
    if (newPhotoUri !== '' || morePhotos.length > 0) throw new Error('PHOTO_SAVE_FAILED')
    result.book = await commitStudyBook(ctx, deleting ? removeEntry(before, row) : saveEntry(before, row))
    if (!deleting && row.alarmAt > 0) result.warning = '离线演示不会发送系统提醒'
    return result
  }
  const staged: string[] = []
  let alarm: number = -1
  let incoming: StudyBook = before
  let next: StudyEntry | undefined
  try {
    const draft: StudyEntry = copyEntry(row)
    if (!deleting) {
      const chosen: string[] = newPhotoUri === '' ? morePhotos : [newPhotoUri].concat(morePhotos)
      const retained: string[] = photoRefs(draft)
      if (retained.length + chosen.length > COURSE_NOTE_PHOTOS_LIMIT) throw new Error('PHOTO_LIMIT')
      try {
        for (let i: number = 0; i < chosen.length; i++) {
          staged.push(await writeStudyPhoto(ctx, chosen[i]))
        }
      } catch {
        throw new Error('PHOTO_SAVE_FAILED')
      }
      setPhotoRefs(draft, retained.concat(staged))
    }
    incoming = deleting ? removeEntry(before, draft) : saveEntry(before, draft)
    next = incoming.entries.find((item: StudyEntry): boolean => item.id === id)
    if (old !== undefined && next !== undefined && !next.done && old.alarmAt === next.alarmAt && old.alarmAt > 0) {
      next.alarmId = old.alarmId
    }
    let reminderFallback: boolean = false
    if (next !== undefined && !next.done && next.alarmAt > 0 &&
      (old === undefined || next.alarmAt !== old.alarmAt || (old.alarmId < 0 && next.alarmAt > Date.now()))) {
      try {
        alarm = await publishStudyReminder(ctx, next)
        if (!Number.isSafeInteger(alarm) || alarm < 0) throw new Error('REMINDER_UNAVAILABLE')
        next.alarmId = alarm
      } catch (reminderError) {
        const code: string = reminderError instanceof Error ? reminderError.message : ''
        if (code === 'REMINDER_LIMIT' || code === 'REMINDER_UNAVAILABLE' || code === 'NOTE_LIMIT') {
          next.alarmId = -1
          reminderFallback = true
        } else {
          throw new Error(code !== '' ? code : 'REMINDER_UNAVAILABLE')
        }
      }
    }
    result.book = await commitStudyBook(ctx, incoming)
    if (reminderFallback) {
      result.warning = '笔记已保存，当前系统代理提醒受限，仅在应用内保留提醒时间。'
    }
  } catch (error) {
    const cleanAlarm: boolean = alarm < 0 || await cancelStudyReminder(id, alarm)
    let cleanPhotos: boolean = true
    for (let i: number = 0; i < staged.length; i++) {
      if (!await removeStudyPhoto(ctx, staged[i])) cleanPhotos = false
    }
    if (!cleanAlarm || !cleanPhotos) throw new Error('CLEANUP_FAILED')
    if (error instanceof Error) throw new Error(error.message)
    throw new Error('SAVE_FAILED')
  }
  if (old !== undefined && old.alarmId >= 0 && (next === undefined || old.alarmId !== next.alarmId)) {
    if (!await cancelStudyReminder(id, old.alarmId)) {
      result.warning += (result.warning !== '' ? ' ' : '') + '原提醒未能撤销，可能仍会收到一次通知。'
    }
  }
  if (old !== undefined) {
    const images: string[] = photoRefs(old)
    for (let i: number = 0; i < images.length; i++) {
      const file: string = images[i]
      const referenced: boolean = incoming.entries.some((item: StudyEntry): boolean => photoRefs(item).includes(file))
      if (!referenced && !await removeStudyPhoto(ctx, file)) {
        if (!result.warning.includes('原图片副本未能删除。')) result.warning += '原图片副本未能删除。'
      }
    }
  }
  return result
}
