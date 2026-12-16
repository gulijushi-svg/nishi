import { common } from '@kit.AbilityKit'
import { fileIo as fs } from '@kit.CoreFileKit'
import { BusinessError } from '@kit.BasicServicesKit'
import type { ScheduleDisk } from './ScheduleModel'
import { Course, ScheduleData, ScheduleSummary, ScheduleVault, decodeSchedule, initialSchedule, summarize } from './ScheduleModel'
import { demoSchedule } from './DemoSchedule'

const local: ScheduleVault = new ScheduleVault()
const ACTIVE_FILE: string = 'nishi-schedule-v1.json'
let generation: number = 0
let demoFiles: Map<string, string> | undefined = undefined
let demoVault: ScheduleVault | undefined = undefined

/** Switch the app store only. FormExtensionAbility always reads the real snapshot below. */
export function setDemoSchedule(enabled: boolean): void {
  if (enabled === (demoFiles !== undefined)) return
  generation++
  if (enabled) {
    demoFiles = new Map<string, string>()
    demoFiles.set(ACTIVE_FILE, JSON.stringify(demoSchedule()))
    demoVault = new ScheduleVault()
  } else {
    demoFiles = undefined
    demoVault = undefined
  }
}

function requireScope(scope: number): void {
  if (generation !== scope) throw new Error('SCHEDULE_SESSION_CHANGED')
}

export function requireCurrentSchedule(book: ScheduleData): void {
  requireScope(book.storageScope ?? 0)
}

export async function scheduleFiles(context: common.Context, book: ScheduleData): Promise<string[]> {
  requireCurrentSchedule(book)
  if (demoFiles !== undefined) return Array.from(demoFiles.keys())
  return fs.listFile(context.filesDir)
}

/** Keep bulk course data in app-private storage; a single Preferences string may be too small. */
export class LocalScheduleDisk implements ScheduleDisk {
  private path: string
  private file: string
  private scope: number = generation

  constructor(context: common.Context, file: string = ACTIVE_FILE, owner?: ScheduleData) {
    if (owner) requireCurrentSchedule(owner)
    if (!/^nishi-(?:schedule-v1|term-20\d{2}-[123])\.json$/.test(file)) throw new Error('INVALID_SNAPSHOT_NAME')
    this.file = file
    this.path = context.filesDir + '/' + file
  }

  async read(): Promise<string | undefined> {
    requireScope(this.scope)
    if (demoFiles !== undefined) return demoFiles.get(this.file)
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
    requireScope(this.scope)
    if (demoFiles !== undefined) {
      demoFiles.set(this.file, content)
      return
    }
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
      requireScope(this.scope)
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
  const scope: number = generation
  const book: ScheduleData = await (demoVault ?? local).read(new LocalScheduleDisk(context))
  requireScope(scope)
  if (scope !== 0) book.storageScope = scope
  return book
}

export async function commitSchedule(context: common.Context, next: ScheduleData): Promise<ScheduleData> {
  requireCurrentSchedule(next)
  const scope: number = generation
  const committed: ScheduleData = await (demoVault ?? local).commit(new LocalScheduleDisk(context), next)
  requireScope(scope)
  if (scope !== 0) committed.storageScope = scope
  // The demo and persistent disks can commit identical revisions. Notify every observer once per change.
  const revision = Math.max(committed.revision, (AppStorage.get<number>('nishiScheduleRevision') ?? 0) + 1)
  AppStorage.setOrCreate<number>('nishiScheduleRevision', revision)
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
