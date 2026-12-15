import { common } from '@kit.AbilityKit'
import { fileIo as fs } from '@kit.CoreFileKit'
import { BusinessError } from '@kit.BasicServicesKit'
import type { ScheduleDisk } from './ScheduleModel'
import { Course, ScheduleData, ScheduleSummary, ScheduleVault, decodeSchedule, initialSchedule, summarize } from './ScheduleModel'

const local: ScheduleVault = new ScheduleVault()

/** Keep bulk course data in app-private storage; a single Preferences string may be too small. */
export class LocalScheduleDisk implements ScheduleDisk {
  private path: string

  constructor(context: common.Context, file: string = 'nishi-schedule-v1.json') {
    if (!/^nishi-(?:schedule-v1|term-20\d{2}-[123])\.json$/.test(file)) throw new Error('INVALID_SNAPSHOT_NAME')
    this.path = context.filesDir + '/' + file
  }

  async read(): Promise<string | undefined> {
    try {
      if (!await fs.access(this.path)) {
        return undefined
      }
      return await fs.readText(this.path)
    } catch (error) {
      if ((error as BusinessError).code === 13900002) {
        return undefined
      }
      throw new Error('SCHEDULE_READ_FAILED')
    }
  }

  async replace(content: string): Promise<void> {
    // A failed write cannot truncate the current timetable. Never promote a partial write.
    const stage: string = this.path + '.staging'
    try {
      const file: fs.File = await fs.open(stage, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC)
      try {
        await fs.write(file.fd, content)
        await fs.fsync(file.fd)
      } finally {
        await fs.close(file)
      }
      const readBack: string = await fs.readText(stage)
      if (readBack !== content) {
        throw new Error('PARTIAL_WRITE')
      }
      await fs.rename(stage, this.path)
    } catch {
      try {
        await fs.unlink(stage)
      } catch {
        // Not present or not removable: subsequent writes still replace it via TRUNC.
      }
      throw new Error('SCHEDULE_WRITE_FAILED')
    }
  }
}

/** FormExtensionAbility must return initial card data synchronously. Read the last atomic snapshot only. */
export function readScheduleSnapshot(context: common.Context): ScheduleData {
  const path: string = context.filesDir + '/nishi-schedule-v1.json'
  try {
    if (!fs.accessSync(path)) return initialSchedule()
    return decodeSchedule(fs.readTextSync(path))
  } catch (error) {
    if ((error as BusinessError).code === 13900002) return initialSchedule()
    throw new Error('SCHEDULE_READ_FAILED')
  }
}

export async function readSchedule(context: common.Context): Promise<ScheduleData> {
  return local.read(new LocalScheduleDisk(context))
}

export async function commitSchedule(context: common.Context, next: ScheduleData): Promise<ScheduleData> {
  const committed: ScheduleData = await local.commit(new LocalScheduleDisk(context), next)
  AppStorage.setOrCreate<number>('nishiScheduleRevision', committed.revision)
  return committed
}

export async function readScheduleSummary(context: common.Context, now: number = Date.now()): Promise<ScheduleSummary> {
  return summarize(await readSchedule(context), now)
}

export async function readCourseNames(context: common.Context): Promise<string[]> {
  const book: ScheduleData = await readSchedule(context)
  const names: Set<string> = new Set<string>()
  book.courses.forEach((course: Course) => {
    if (!course.hidden) {
      names.add(course.name)
    }
  })
  return Array.from(names)
}
