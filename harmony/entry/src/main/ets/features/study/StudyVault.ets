import { StudyBook, decodeBook, encodeBook } from './StudyModel'

export interface StudyDisk {
  read(): Promise<string>
  write(previous: string, next: string): Promise<void>
}

// One notebook per local application sandbox. Guard the whole read/modify/flush
// window: an editor which opened an old snapshot must never overwrite a newer one.
export class StudyVault {
  private inFlight: Promise<StudyBook> | undefined = undefined

  async read(disk: StudyDisk): Promise<StudyBook> {
    const pending: Promise<StudyBook> | undefined = this.inFlight
    if (pending !== undefined) {
      try {
        await pending
      } catch {
        // A failed write must not mask a successful rollback to the previous data.
      }
    }
    return decodeBook(await disk.read())
  }

  async commit(disk: StudyDisk, next: StudyBook): Promise<StudyBook> {
    if (this.inFlight !== undefined) throw new Error('STUDY_BUSY')
    const encoded: string = encodeBook(next)
    const pending: Promise<StudyBook> = this.persist(disk, encoded, next.revision)
    this.inFlight = pending
    try {
      return await pending
    } finally {
      this.inFlight = undefined
    }
  }

  private async persist(disk: StudyDisk, encoded: string, revision: number): Promise<StudyBook> {
    const raw: string = await disk.read()
    const current: StudyBook = decodeBook(raw)
    if (current.revision + 1 !== revision) throw new Error('STALE_BOOK')
    await disk.write(raw, encoded)
    return decodeBook(encoded)
  }
}
