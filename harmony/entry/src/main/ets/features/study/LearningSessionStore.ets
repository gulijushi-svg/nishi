import { asset } from '@kit.AssetStoreKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { util } from '@kit.ArkTS'

// The Asset Store limits each secret to 1024 bytes. All fields, including account
// information, stay in the device-local protected store. The index is committed last.
const ROOT: string = 'nishi.learning.v1'
const CHUNK: number = 1024
const MAX_BYTES: number = 32 * CHUNK

export class SavedLearning {
  owner: string = ''
  account: string = ''
  student: string = ''
  group: string = ''
  session: string = ''
  clearing: boolean = false
}

class LearningIndex {
  owner: string = ''
  slot: string = ''
  length: number = 0
  clearing: boolean = false
}

function encode(value: string): Uint8Array {
  return new util.TextEncoder().encodeInto(value)
}

function attributes(alias: string): asset.AssetMap {
  const attrs: asset.AssetMap = new Map<asset.Tag, asset.Value>()
  attrs.set(asset.Tag.ALIAS, encode(alias))
  return attrs
}

async function getPart(alias: string): Promise<Uint8Array | undefined> {
  const query = attributes(alias)
  query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
  query.set(asset.Tag.RETURN_LIMIT, 1)
  let results: asset.AssetMap[]
  try {
    results = await asset.query(query)
  } catch (error) {
    if ((error as BusinessError).code === asset.ErrorCode.NOT_FOUND) return undefined
    throw new Error('SECURE_STORE_UNAVAILABLE')
  }
  if (results.length === 0) return undefined
  const raw = results[0].get(asset.Tag.SECRET)
  if (!(raw instanceof Uint8Array)) throw new Error('SECURE_STORE_INVALID')
  return raw
}

async function putPart(alias: string, value: Uint8Array, slot: string = ''): Promise<void> {
  const attrs = attributes(alias)
  if (slot) attrs.set(asset.Tag.DATA_LABEL_CRITICAL_1, encode(ROOT + '.' + slot))
  attrs.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED)
  attrs.set(asset.Tag.SYNC_TYPE, asset.SyncType.NEVER)
  attrs.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
  attrs.set(asset.Tag.SECRET, value)
  try {
    await asset.add(attrs)
  } catch {
    throw new Error('SECURE_STORE_UNAVAILABLE')
  } finally {
    attrs.delete(asset.Tag.SECRET)
    value.fill(0)
  }
}

async function removeParts(slot: string): Promise<void> {
  const query: asset.AssetMap = new Map<asset.Tag, asset.Value>()
  if (slot === '') query.set(asset.Tag.ALIAS, encode(ROOT))
  else query.set(asset.Tag.DATA_LABEL_CRITICAL_1, encode(ROOT + '.' + slot))
  try {
    await asset.remove(query)
  } catch (error) {
    if ((error as BusinessError).code !== asset.ErrorCode.NOT_FOUND) throw new Error('SECURE_STORE_UNAVAILABLE')
  }
}

function validOwner(value: string): boolean {
  return typeof value === 'string' && /^[a-f0-9]{32,64}$/.test(value)
}

async function readIndex(): Promise<LearningIndex | undefined> {
  const raw = await getPart(ROOT)
  if (!raw) return undefined
  try {
    const index = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(raw)) as LearningIndex
    if (!index || !validOwner(index.owner) || typeof index.clearing !== 'boolean' ||
      !Number.isInteger(index.length) || index.length < 0 || index.length > MAX_BYTES ||
      (index.length === 0 ? index.slot !== '' : !['a', 'b'].includes(index.slot) || index.clearing)) {
      throw new Error('SECURE_STORE_INVALID')
    }
    return index
  } catch {
    throw new Error('SECURE_STORE_INVALID')
  } finally {
    raw.fill(0)
  }
}

export async function readLearning(): Promise<SavedLearning | undefined> {
  const index = await readIndex()
  if (!index) return undefined
  const cached = new SavedLearning()
  cached.owner = index.owner
  cached.clearing = index.clearing
  if (index.length === 0) return cached
  const buffer = new Uint8Array(index.length)
  try {
    for (let start = 0; start < index.length; start += CHUNK) {
      const part = await getPart(ROOT + '.' + index.slot + '.' + (start / CHUNK))
      if (!part) return cached
      try {
        if (part.length !== Math.min(CHUNK, index.length - start)) return cached
        buffer.set(part, start)
      } finally { part.fill(0) }
    }
    try {
      const saved = JSON.parse(util.TextDecoder.create('utf-8').decodeToString(buffer)) as SavedLearning
      if (!saved || saved.owner !== index.owner || saved.clearing !== false ||
        typeof saved.account !== 'string' || !saved.account.trim() ||
        typeof saved.student !== 'string' || typeof saved.group !== 'string' ||
        typeof saved.session !== 'string') return cached
      return saved
    } catch { return cached }
  } finally {
    buffer.fill(0)
  }
}

export async function saveLearning(record: SavedLearning): Promise<void> {
  if (!validOwner(record.owner) || !record.account.trim() || !record.session || record.clearing) {
    throw new Error('SECURE_STORE_INVALID')
  }
  const old = await readIndex()
  const next = new LearningIndex()
  next.owner = record.owner
  next.slot = old?.slot === 'a' ? 'b' : 'a'
  const buffer = encode(JSON.stringify(record))
  next.length = buffer.length
  try {
    if (next.length > MAX_BYTES) throw new Error('SECURE_STORE_TOO_LARGE')
    await removeParts(next.slot)
    for (let start = 0; start < buffer.length; start += CHUNK) {
      await putPart(ROOT + '.' + next.slot + '.' + (start / CHUNK), buffer.slice(start, start + CHUNK), next.slot)
    }
    await putPart(ROOT, encode(JSON.stringify(next)))
  } catch (error) {
    try { await removeParts(next.slot) } catch { /* An incomplete inactive slot cannot be selected. */ }
    throw error instanceof Error ? error : new Error('SECURE_STORE_UNAVAILABLE')
  } finally {
    buffer.fill(0)
  }
  if (old?.slot) {
    try { await removeParts(old.slot) } catch { /* The inactive slot is swept before reuse or logout. */ }
  }
}

// First invalidate the pointer. Interrupted cleanup can never reopen the previous session.
export async function disconnectLearning(owner: string, clearing: boolean): Promise<void> {
  if (!validOwner(owner)) throw new Error('SECURE_STORE_INVALID')
  const index = new LearningIndex()
  index.owner = owner
  index.clearing = clearing
  await putPart(ROOT, encode(JSON.stringify(index)))
  await removeParts('a')
  await removeParts('b')
}

export async function forgetLearning(): Promise<void> {
  await removeParts('a')
  await removeParts('b')
  await removeParts('')
}
