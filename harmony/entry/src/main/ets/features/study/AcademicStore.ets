import { common } from '@kit.AbilityKit'
import { AcademicBook, decodeAcademics, encodeAcademics } from './AcademicBook'
import { PreferenceDisk } from './StudyStore'
import { StudyDisk } from './StudyVault'

function verifiedOwner(owner: string | undefined): boolean {
  return owner !== undefined && /^[0-9a-f]{32,64}$/.test(owner)
}

function disk(context: common.Context, owner?: string): StudyDisk {
  // Keep the old database readable for migration/diagnostics, but never show
  // anonymous preview imports as belonging to a verified account in production.
  const name: string = owner === undefined ? 'nishi_academics_v1' : 'nishi_academics_v2_' + owner
  return new PreferenceDisk(context, name, 'datasets')
}

let activeCommit: Promise<AcademicBook> | undefined = undefined
// This owner is never eligible for the real account's Preferences database.
export const DEMO_OWNER: string = 'offline-demo'
let preview: string | undefined = undefined
let lastDemoRevision: number = 0

function publishAcademicChange(): void {
  // Each provider has a separate disk revision. Observers need a process-wide sequence.
  AppStorage.setOrCreate<number>('nishiAcademicRevision', (AppStorage.get<number>('nishiAcademicRevision') ?? 0) + 1)
}

export function setDemoAcademics(book?: AcademicBook): void {
  if (book === undefined) { preview = undefined; return }
  const snapshot = decodeAcademics(encodeAcademics(book))
  snapshot.revision = ++lastDemoRevision
  preview = encodeAcademics(snapshot)
}

export async function readAcademics(context: common.Context, owner?: string): Promise<AcademicBook> {
  if (owner === DEMO_OWNER) return decodeAcademics(preview ?? '')
  if (owner !== undefined && !verifiedOwner(owner)) return new AcademicBook()
  if (activeCommit !== undefined) {
    try {
      await activeCommit
    } catch {
      // Read the previous durable snapshot after a failed flush.
    }
  }
  return decodeAcademics(await disk(context, owner).read())
}

async function commit(drive: StudyDisk, raw: string, revision: number): Promise<AcademicBook> {
  const previous: string = await drive.read()
  if (decodeAcademics(previous).revision + 1 !== revision) throw new Error('STALE_SET')
  await drive.write(previous, raw)
  return decodeAcademics(raw)
}

export async function saveAcademics(context: common.Context, book: AcademicBook, owner?: string): Promise<AcademicBook> {
  if (owner === DEMO_OWNER) {
    if (preview === undefined || decodeAcademics(preview).revision + 1 !== book.revision) throw new Error('STALE_SET')
    preview = encodeAcademics(book)
    lastDemoRevision = book.revision
    publishAcademicChange()
    return decodeAcademics(preview)
  }
  if (owner !== undefined && !verifiedOwner(owner)) throw new Error('SESSION_REQUIRED')
  if (activeCommit !== undefined) throw new Error('STUDY_BUSY')
  const pending: Promise<AcademicBook> = commit(disk(context, owner), encodeAcademics(book), book.revision)
  activeCommit = pending
  try {
    const stored: AcademicBook = await pending
    publishAcademicChange()
    return stored
  } finally {
    activeCommit = undefined
  }
}
