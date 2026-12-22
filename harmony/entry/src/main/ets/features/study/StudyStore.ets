import { preferences } from '@kit.ArkData'
import { common } from '@kit.AbilityKit'
import { StudyBook, encodeBook, decodeBook } from './StudyModel'
import { StudyDisk, StudyVault } from './StudyVault'

const STORE_NAME: string = 'nishi_study_v1'
const BOOK_KEY: string = 'notebook'
const vault: StudyVault = new StudyVault()
let notebookScope: number = 0
let demoNotes: string | undefined = undefined

export function setDemoNotebook(book?: StudyBook): void {
  notebookScope++
  demoNotes = book === undefined ? undefined : encodeBook(book)
}

export function assertNotebookScope(book: StudyBook): void {
  if ((book.storageScope ?? 0) !== notebookScope) throw new Error('STALE_BOOK')
}

export function demoNotebookActive(): boolean {
  return demoNotes !== undefined
}

export class PreferenceDisk implements StudyDisk {
  private context: common.Context

  private name: string
  private key: string

  constructor(context: common.Context, name: string = STORE_NAME, key: string = BOOK_KEY) {
    this.name = name
    this.key = key
    this.context = context
  }

  async read(): Promise<string> {
    const file: preferences.Preferences = await preferences.getPreferences(this.context, { name: this.name })
    const raw: preferences.ValueType = await file.get(this.key, '')
    if (typeof raw !== 'string') throw new Error('INVALID_NOTEBOOK')
    return raw
  }

  async write(previous: string, next: string): Promise<void> {
    const file: preferences.Preferences = await preferences.getPreferences(this.context, { name: this.name })
    try {
      await file.put(this.key, next)
      await file.flush()
    } catch {
      // Preferences caches pending writes even before flush. Do not allow a failed
      // record to reappear from cache as if it were successfully committed.
      try {
        await file.put(this.key, previous)
        await file.flush()
      } catch {
        await preferences.removePreferencesFromCache(this.context, this.name)
      }
      throw new Error('SAVE_FAILED')
    }
  }
}

export async function readStudyBook(context: common.Context): Promise<StudyBook> {
  const scope = notebookScope
  const book = demoNotes === undefined ? await vault.read(new PreferenceDisk(context)) : decodeBook(demoNotes)
  if (scope !== notebookScope) throw new Error('STALE_BOOK')
  book.storageScope = scope
  return book
}

export async function commitStudyBook(context: common.Context, next: StudyBook): Promise<StudyBook> {
  const scope = notebookScope
  assertNotebookScope(next)
  let saved: StudyBook
  if (demoNotes !== undefined) {
    if (decodeBook(demoNotes).revision + 1 !== next.revision) throw new Error('STALE_BOOK')
    demoNotes = encodeBook(next)
    saved = decodeBook(demoNotes)
  } else {
    saved = await vault.commit(new PreferenceDisk(context), next)
  }
  if (scope !== notebookScope) throw new Error('STALE_BOOK')
  saved.storageScope = scope
  AppStorage.setOrCreate<number>('nishiStudyRevision', saved.revision)
  return saved
}
