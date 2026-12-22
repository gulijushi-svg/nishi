import { common } from '@kit.AbilityKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { fileIo as fs } from '@kit.CoreFileKit'
import { formBindingData, formProvider } from '@kit.FormKit'
import { readScheduleSnapshot } from '../features/schedule/ScheduleStore'
import { ScheduleData } from '../features/schedule/ScheduleModel'
import { CardPlan, failedCard, formIdentifier, makeCard } from './WidgetModel'

const PREFIX: string = 'nishi-card-v1-'

export class WidgetUpdate {
  updated: number = 0
  failed: number = 0
}

// One tiny, app-private marker per instance: extension callbacks do not overwrite
// another instance's registration, and the UI never has to cache another process's preferences.
function marker(context: common.Context, id: string): string {
  return context.filesDir + '/' + PREFIX + id
}

function writeSetting(path: string, value: string): void {
  const stage = path + '.pending'
  try {
    const file: fs.File = fs.openSync(stage, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC)
    try {
      if (fs.writeSync(file.fd, value) !== value.length) throw new Error('INCOMPLETE')
      fs.fsyncSync(file.fd)
    } finally {
      fs.closeSync(file.fd)
    }
    fs.renameSync(stage, path)
  } catch {
    try {
      fs.unlinkSync(stage)
    } catch {
      // No staged value on an open failure.
    }
    throw new Error('CARD_SETTING_FAILED')
  }
}

export function unregisterCard(context: common.Context, id: string): void {
  if (formIdentifier(id).length === 0) return
  try {
    fs.unlinkSync(marker(context, id))
  } catch {
    // A host may deliver onRemoveForm more than once.
  }
}

function isWide(context: common.Context, id: string): boolean {
  try {
    return fs.readTextSync(marker(context, id)) === 'wide'
  } catch {
    return false
  }
}

function later(id: string, plan: CardPlan): void {
  if (plan.refreshMinutes < 5 || id.length === 0) return
  try {
    formProvider.setFormNextRefreshTime(id, plan.refreshMinutes).catch(() => {
      // The OS may defer or decline an extra update. Periodic updates remain enabled.
    })
  } catch {
    // A failed timing hint should not suppress the current card.
  }
}

function snapshot(context: common.Context, wide: boolean): CardPlan {
  const now = Date.now()
  try {
    return makeCard(readScheduleSnapshot(context), now, wide)
  } catch {
    return failedCard(now, wide)
  }
}

export function addCard(context: common.Context, id: string, wide: boolean): formBindingData.FormBindingData {
  const key = formIdentifier(id)
  if (key.length > 0) {
    try {
      writeSetting(marker(context, key), wide ? 'wide' : 'compact')
    } catch {
      // The host still receives an initial snapshot. Manual and passive updates continue.
    }
  }
  const plan = snapshot(context, wide)
  later(key, plan)
  return formBindingData.createFormBindingData(plan.data)
}

async function publish(context: common.Context, id: string, plan: CardPlan): Promise<boolean> {
  try {
    await formProvider.updateForm(id, formBindingData.createFormBindingData(plan.data))
    later(id, plan)
    return true
  } catch (error) {
    // Only definitive "does not exist" responses retire instances; never transient IPC errors.
    if ((error as BusinessError).code === 16501001) unregisterCard(context, id)
    return false
  }
}

export async function refreshOneCard(context: common.Context, id: string): Promise<void> {
  if (formIdentifier(id).length === 0) return
  const plan = snapshot(context, isWide(context, id))
  await publish(context, id, plan)
}

async function refreshRegistered(context: common.Context): Promise<WidgetUpdate> {
  const outcome = new WidgetUpdate()
  try {
    const names: string[] = await fs.listFile(context.filesDir)
    const ids = names.filter((name: string) => name.startsWith(PREFIX))
      .map((name: string) => formIdentifier(name.slice(PREFIX.length)))
      .filter((id: string) => id.length > 0)
    if (ids.length === 0) return outcome
    let source: ScheduleData | undefined = undefined
    try {
      // Cards must never be populated with the foreground app's demo timetable.
      source = readScheduleSnapshot(context)
    } catch {
      // Replace stale or privacy-sensitive data with an explicit read error.
    }
    for (const id of ids) {
      const now = Date.now()
      const wide = isWide(context, id)
      let plan = failedCard(now, wide)
      if (source !== undefined) {
        try {
          plan = makeCard(source, now, wide)
        } catch {
          // Keep an error on the affected card rather than failing the batch.
        }
      }
      if (await publish(context, id, plan)) {
        outcome.updated++
      } else {
        outcome.failed++
      }
    }
  } catch {
    outcome.failed++
  }
  return outcome
}

// Serialize foreground, privacy and timetable change pushes: an older request
// must not complete after a newly hidden classroom is already on the launcher.
let pending: Promise<WidgetUpdate> = Promise.resolve(new WidgetUpdate())

export function refreshCards(context: common.Context): Promise<WidgetUpdate> {
  pending = pending.then(() => refreshRegistered(context))
  return pending
}
