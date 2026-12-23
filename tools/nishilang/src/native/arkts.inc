// @Json
export type Json = Object | null

// @coalesceJson Json
export function _nsCoalesceJson<T>(value: Json | undefined, fallback: () => T): Json | T {
  return value === undefined ? fallback() : value
}

// @Request
export class Request<T> {
  readonly method: string
  readonly url: string
  readonly query: ReadonlyMap<string, string>
  readonly form: ReadonlyMap<string, string>
  readonly headers: ReadonlyMap<string, string>
  readonly expired: (status: number, body: string) => boolean
  readonly parse: (body: string) => T

  constructor(method: string, url: string, query: ReadonlyMap<string, string>, form: ReadonlyMap<string, string>,
    headers: ReadonlyMap<string, string>, expired: (status: number, body: string) => boolean,
    parse: (body: string) => T) {
    this.method = method
    this.url = url
    this.query = query
    this.form = form
    this.headers = headers
    this.expired = expired
    this.parse = parse
  }
}

// @Envelope Json
export class Envelope {
  readonly payload: Json | undefined
  readonly message: string
  readonly malformed: boolean
  readonly blank: boolean

  constructor(payload: Json | undefined = undefined, message: string = '',
    malformed: boolean = false, blank: boolean = false) {
    this.payload = payload
    this.message = message
    this.malformed = malformed
    this.blank = blank
  }
}

// @trim
// Kotlin Char.isWhitespace includes the four information separators and excludes BOM.
export function _nsTrim(text: string): string {
  return text.replace(/^[\p{Z}\t-\r\u001c-\u001f]+|[\p{Z}\t-\r\u001c-\u001f]+$/gu, '')
}

// @blank trim

// @unwrapJson Json
export function _nsUnwrapJson(raw: string, maxDepth: number): Json | undefined {
  let text: string = raw
  for (let depth: number = 0; depth < maxDepth; depth++) {
    try {
      const doc: Json = JSON.parse(text) as Json
      if (typeof doc !== 'string') { return doc }
      text = doc
    } catch {
      return undefined
    }
  }
  return undefined
}

// @isObject Json
export function _nsIsObject(value: Json | undefined): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// @objectJson isObject trim
export function _nsObjectJson(raw: string | undefined): Json | undefined {
  if (raw === undefined || _nsTrim(raw) === '') { return undefined }
  try {
    const doc: Json = JSON.parse(raw) as Json
    return _nsIsObject(doc) ? doc : undefined
  } catch {
    return undefined
  }
}

// @field isObject
function _nsField(obj: Json | undefined, key: string): Json | undefined {
  if (!_nsIsObject(obj)) { return undefined }
  const dict: Record<string, Json> = obj as Record<string, Json>
  return Object.keys(dict).includes(key) ? dict[key] : undefined
}

// @has field
export function _nsHas(obj: Json | undefined, key: string): boolean {
  return _nsField(obj, key) !== undefined
}

// @text field trim
export function _nsText(obj: Json | undefined, key: string): string {
  const value: Json | undefined = _nsField(obj, key)
  if (value === undefined || value === null) { return '' }
  const text: string = typeof value === 'object' ? JSON.stringify(value) : _nsTrim(String(value))
  return text === 'null' ? '' : text
}

// @firstText text
export function _nsFirstText(obj: Json | undefined, keys: ReadonlyArray<string>): string {
  for (let i: number = 0; i < keys.length; i++) {
    const value: string = _nsText(obj, keys[i])
    if (value !== '') { return value }
  }
  return ''
}

// @peelBody Envelope unwrapJson firstText
export function _nsPeelBody(root: Json, levels: number, depth: number, keys: ReadonlyArray<string>): Envelope {
  let current: Json = root
  let message: string = ''
  for (let level: number = 0; level < levels; level++) {
    if (!_nsIsObject(current)) { return new Envelope() }
    const next: string = _nsFirstText(current, keys)
    if (next !== '') { message = next }
    const body: Json | undefined = _nsField(current, 'body')
    if (body === undefined) { return new Envelope(current, message) }
    if (typeof body === 'string') {
      const decoded: Json | undefined = _nsUnwrapJson(body, depth)
      if (decoded === undefined) { return new Envelope(undefined, message, true, _nsTrim(body) === '') }
      current = decoded
    } else if (_nsIsObject(body)) {
      current = body
    } else {
      return new Envelope(undefined, message)
    }
  }
  return new Envelope()
}

// @firstArray field
export function _nsFirstArray(obj: Json | undefined, keys: ReadonlyArray<string>): ReadonlyArray<Json> | undefined {
  for (let i: number = 0; i < keys.length; i++) {
    const value: Json | undefined = _nsField(obj, keys[i])
    if (Array.isArray(value)) { return value as Array<Json> }
  }
  return undefined
}

// @decimal field trim
function _nsDecimal(obj: Json | undefined, key: string): number | undefined {
  const value: Json | undefined = _nsField(obj, key)
  if (typeof value === 'number') { return value }
  if (typeof value !== 'string') { return undefined }
  const text: string = _nsTrim(value)
  if (/^[+-]?(?:NaN|Infinity)$/.test(text)) { return Number(text) }
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdD]?$/.test(text)) { return undefined }
  return Number(text.replace(/[fFdD]$/, ''))
}

// @number decimal
export function _nsNumber(obj: Json | undefined, key: string): number | undefined {
  const n: number | undefined = _nsDecimal(obj, key)
  return n !== undefined && Number.isFinite(n) ? n : undefined
}

// @toInt32
export function _nsToInt32(value: number): number { return value | 0 }

// @intField decimal strictInt toInt32
export function _nsIntField(obj: Json | undefined, key: string): number | undefined {
  const raw: Json | undefined = _nsField(obj, key)
  if (typeof raw === 'number') { return _nsToInt32(raw) }
  if (typeof raw === 'string' && /[^\x00-\x7F]/.test(raw)) {
    const integer: number | undefined = _nsStrictInt(raw)
    if (integer !== undefined) { return integer }
  }
  const n: number | undefined = _nsDecimal(obj, key)
  if (n === undefined) { return undefined }
  if (Number.isNaN(n)) { return 0 }
  return Math.max(-2147483648, Math.min(2147483647, Math.trunc(n))) || 0
}

// @numericEquals field
export function _nsNumericEquals(obj: Json | undefined, key: string, expected: number): boolean {
  const value: Json | undefined = _nsField(obj, key)
  return typeof value === 'number' && value === expected
}

// @stringEquals field trim
export function _nsStringEquals(obj: Json | undefined, key: string, expected: string): boolean {
  const value: Json | undefined = _nsField(obj, key)
  return typeof value === 'string' && _nsTrim(value) === expected
}

// @digit
function _nsDigit(c: string): boolean { return /\p{Nd}/u.test(c) }

// @strictInt trim digit
export function _nsStrictInt(raw: string): number | undefined {
  const text: string = _nsTrim(raw)
  const negative: boolean = text.startsWith('-')
  const start: number = negative || text.startsWith('+') ? 1 : 0
  if (text.length === start) { return undefined }
  let value: number = 0
  for (let i: number = start; i < text.length; i++) {
    const unit: number = text.charCodeAt(i)
    let digit: number = unit - 48
    if (digit < 0 || digit > 9) {
      if (!_nsDigit(text.charAt(i))) { return undefined }
      // Decimal digits form contiguous blocks of ten in the BMP.
      let zero: number = unit
      while (_nsDigit(String.fromCharCode(zero - 1))) { zero-- }
      digit = (unit - zero) % 10
    }
    value = value * 10 + digit
    if (value > (negative ? 2147483648 : 2147483647)) { return undefined }
  }
  return negative && value !== 0 ? -value : value
}

// @extract
export function _nsExtract(text: string, pattern: string): string | undefined {
  try {
    const result: RegExpExecArray | null = new RegExp(pattern, 'su').exec(text)
    return result === null ? undefined : result[0]
  } catch {
    return undefined
  }
}

// @matches extract
export function _nsMatches(text: string, pattern: string): boolean {
  return _nsExtract(text, pattern) !== undefined
}

// @mask
export function _nsMask(positions: ReadonlyArray<number>, limit: number): number {
  let bits: number = 0
  for (let i: number = 0; i < positions.length; i++) {
    const p: number = positions[i]
    if (p >= 1 && p <= limit) { bits |= 1 << (p - 1) }
  }
  return bits === 0 ? 1 : bits
}

// @pairKey
export function _nsPairKey(a: string, b: string): string { return String(a.length) + ':' + a + b }

// @groupBy
export function _nsGroupBy<T, K, R>(rows: ReadonlyArray<T>, key: (row: T) => K,
  project: (first: T, group: ReadonlyArray<T>) => R): Array<R> {
  const groups: Map<K, Array<T>> = new Map<K, Array<T>>()
  for (let i: number = 0; i < rows.length; i++) {
    const k: K = key(rows[i])
    const existing: Array<T> | undefined = groups.get(k)
    if (existing === undefined) { groups.set(k, [rows[i]]) }
    else { existing.push(rows[i]) }
  }
  const result: Array<R> = []
  groups.forEach((group: Array<T>): void => { result.push(project(group[0], group)) })
  return result
}

// @distinctBy
export function _nsDistinctBy<T, K>(rows: ReadonlyArray<T>, key: (row: T) => K): Array<T> {
  const seen: Set<K> = new Set<K>()
  return rows.filter((row: T): boolean => {
    const k: K = key(row)
    if (seen.has(k)) { return false }
    seen.add(k)
    return true
  })
}

// @compactMap
export function _nsCompactMap<T, R>(rows: ReadonlyArray<T>, transform: (row: T) => R | undefined): Array<R> {
  const result: Array<R> = []
  for (let i: number = 0; i < rows.length; i++) {
    const value: R | undefined = transform(rows[i])
    if (value !== undefined) { result.push(value) }
  }
  return result
}

// @priority
export function _nsPriority<T>(rows: ReadonlyArray<T>, rank: (row: T) => number): T | undefined {
  let best: T | undefined = undefined
  let score: number = Number.POSITIVE_INFINITY
  for (let i: number = 0; i < rows.length; i++) {
    const next: number = rank(rows[i])
    if (next < score) {
      best = rows[i]
      score = next
    }
  }
  return best
}

// @sumBy
export function _nsSumBy<T>(rows: ReadonlyArray<T>, value: (row: T) => number): number {
  let total: number = 0
  for (let i: number = 0; i < rows.length; i++) { total = (total + value(rows[i])) | 0 }
  return total
}

// @compare
export function _nsCompare<T>(a: T, b: T): number { return a === b ? 0 : (a < b ? -1 : 1) }

// @naturalCompare digit

export function _nsNaturalCompare(a: string, b: string): number {
  let i: number = 0
  let j: number = 0
  while (i < a.length && j < b.length) {
    if (_nsDigit(a.charAt(i)) && _nsDigit(b.charAt(j))) {
      const startA: number = i
      const startB: number = j
      while (i < a.length && _nsDigit(a.charAt(i))) { i++ }
      while (j < b.length && _nsDigit(b.charAt(j))) { j++ }
      const left: string = a.slice(startA, i).replace(/^0+/, '')
      const right: string = b.slice(startB, j).replace(/^0+/, '')
      if (left.length !== right.length) { return left.length - right.length }
      for (let k: number = 0; k < left.length; k++) {
        if (left[k] !== right[k]) { return left.charCodeAt(k) - right.charCodeAt(k) }
      }
    } else {
      const x: number = a.charAt(i++).toLowerCase().charCodeAt(0)
      const y: number = b.charAt(j++).toLowerCase().charCodeAt(0)
      if (x !== y) { return x < y ? -1 : 1 }
    }
  }
  return (a.length - i) - (b.length - j)
}

// @Url
export class Url {
  readonly scheme: string
  readonly host: string
  readonly port: number | undefined
  readonly hasUserInfo: boolean
  readonly rawAuthority: string
  readonly path: string
  readonly rawQuery: string
  readonly fragment: string

  constructor(scheme: string, host: string, port: number | undefined = undefined, hasUserInfo: boolean = false,
    rawAuthority: string = '', path: string = '', rawQuery: string = '', fragment: string = '') {
    this.scheme = scheme
    this.host = host
    this.port = port
    this.hasUserInfo = hasUserInfo
    this.rawAuthority = rawAuthority
    this.path = path
    this.rawQuery = rawQuery
    this.fragment = fragment
  }
}

// @takeStr
export function _nsTakeStr(text: string, count: number): string {
  return count <= 0 ? '' : text.slice(0, count)
}

// @sliceStr
export function _nsSliceStr(text: string, start: number, end: number): string {
  const s: number = Math.max(0, Math.min(start, text.length))
  const e: number = Math.max(s, Math.min(end, text.length))
  return text.slice(s, e)
}

// @split
export function _nsSplit(text: string, sep: string): Array<string> {
  if (sep === '') {
    const out: Array<string> = []
    for (let i: number = 0; i < text.length; i++) { out.push(text.charAt(i)) }
    return out
  }
  return text.split(sep)
}

// @replace
export function _nsReplace(text: string, old: string, replacement: string): string {
  return old === '' ? text : text.split(old).join(replacement)
}

// @matchesCI
export function _nsMatchesCI(text: string, pattern: string): boolean {
  try {
    return new RegExp(pattern, 'siu').test(text)
  } catch {
    return false
  }
}

// @extractGroup
export function _nsExtractGroup(text: string, pattern: string, group: number): string | undefined {
  try {
    const hit: RegExpExecArray | null = new RegExp(pattern, 'mu').exec(text)
    if (hit === null || group < 0 || group >= hit.length) { return undefined }
    return hit[group]
  } catch {
    return undefined
  }
}

// @extractGroupCI
export function _nsExtractGroupCI(text: string, pattern: string, group: number): string | undefined {
  try {
    const hit: RegExpExecArray | null = new RegExp(pattern, 'miu').exec(text)
    if (hit === null || group < 0 || group >= hit.length) { return undefined }
    return hit[group]
  } catch {
    return undefined
  }
}

// @extractAll
export function _nsExtractAll(text: string, pattern: string, group: number): Array<string> {
  const out: Array<string> = []
  try {
    const re: RegExp = new RegExp(pattern, 'gmu')
    let hit: RegExpExecArray | null = re.exec(text)
    while (hit !== null) {
      if (group >= 0 && group < hit.length && hit[group] !== undefined) { out.push(hit[group]) }
      if (hit[0] === '') { re.lastIndex++ }
      hit = re.exec(text)
    }
  } catch {
    return []
  }
  return out
}

// @extractAllCI
export function _nsExtractAllCI(text: string, pattern: string, group: number): Array<string> {
  const out: Array<string> = []
  try {
    const re: RegExp = new RegExp(pattern, 'gmiu')
    let hit: RegExpExecArray | null = re.exec(text)
    while (hit !== null) {
      if (group >= 0 && group < hit.length && hit[group] !== undefined) { out.push(hit[group]) }
      if (hit[0] === '') { re.lastIndex++ }
      hit = re.exec(text)
    }
  } catch {
    return []
  }
  return out
}

// @div
export function _nsDiv(a: number, b: number): number {
  return b === 0 ? 0 : Math.trunc(a / b)
}

// @mod
export function _nsMod(a: number, b: number): number {
  return b === 0 ? 0 : a % b
}

// @replaceRegex
export function _nsReplaceRegex(text: string, pattern: string, replacement: string): string {
  try {
    const safe: string = replacement.split('$').join('$$')
    return text.replace(new RegExp(pattern, 'gmu'), safe)
  } catch {
    return text
  }
}

// @replaceFirstRegex
export function _nsReplaceFirstRegex(text: string, pattern: string, replacement: string): string {
  try {
    const safe: string = replacement.split('$').join('$$')
    return text.replace(new RegExp(pattern, 'mu'), safe)
  } catch {
    return text
  }
}

// @stripHtml trim
export function _nsStripHtml(raw: string): string {
  if (_nsTrim(raw) === '') { return '' }
  let text: string = raw.split('\r\n').join('\n').split('\r').join('\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n')
    .replace(/<\/div\s*>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .split('&nbsp;').join(' ')
    .split('&lt;').join('<')
    .split('&gt;').join('>')
    .split('&quot;').join('"')
    .split('&#39;').join("'")
    .split('&apos;').join("'")
    .split('&amp;').join('&')
  let decoded: string = ''
  let i: number = 0
  while (i < text.length) {
    if (text.charAt(i) === '&' && text.charAt(i + 1) === '#') {
      let j: number = i + 2
      while (j < text.length && text.charCodeAt(j) >= 48 && text.charCodeAt(j) <= 57) { j++ }
      if (j > i + 2 && text.charAt(j) === ';') {
        const code: number = Number(text.slice(i + 2, j))
        if (Number.isFinite(code) && code >= 0 && code <= 2147483647) {
          decoded += String.fromCharCode(code & 0xFFFF)
          i = j + 1
          continue
        }
      }
    }
    decoded += text.charAt(i)
    i++
  }
  const lines: Array<string> = decoded.split('\n')
  const trimmed: Array<string> = []
  for (let k: number = 0; k < lines.length; k++) { trimmed.push(_nsTrim(lines[k])) }
  return _nsTrim(trimmed.join('\n').replace(/\n{3,}/g, '\n\n'))
}

// @first
export function _nsFirst<T>(rows: ReadonlyArray<T>): T | undefined {
  return rows.length > 0 ? rows[0] : undefined
}

// @last
export function _nsLast<T>(rows: ReadonlyArray<T>): T | undefined {
  return rows.length > 0 ? rows[rows.length - 1] : undefined
}

// @mapIndexed
export function _nsMapIndexed<T, R>(rows: ReadonlyArray<T>, transform: (index: number, row: T) => R): Array<R> {
  const out: Array<R> = []
  for (let i: number = 0; i < rows.length; i++) { out.push(transform(i, rows[i])) }
  return out
}

// @jsonField field Json
export function _nsJsonField(obj: Json | undefined, key: string): Json | undefined {
  const value: Json | undefined = _nsField(obj, key)
  return value === undefined || value === null ? undefined : value
}

// @jsonText Json trim
export function _nsJsonText(value: Json | undefined): string {
  if (value === undefined || value === null) { return '' }
  const text: string = typeof value === 'object' ? JSON.stringify(value) : _nsTrim(String(value))
  return text === 'null' ? '' : text
}

// @jsonArray Json
export function _nsJsonArray(raw: string): Array<Json> | undefined {
  if (raw.trim() === '') { return undefined }
  try {
    const doc: Json = JSON.parse(raw) as Json
    return Array.isArray(doc) ? (doc as Array<Json>) : undefined
  } catch {
    return undefined
  }
}

// @stringField field Json
export function _nsStringField(obj: Json | undefined, key: string): string | undefined {
  const value: Json | undefined = _nsField(obj, key)
  return typeof value === 'string' ? value : undefined
}

// @strictLong trim
export function _nsStrictLong(raw: string): number | undefined {
  const text: string = _nsTrim(raw)
  if (!/^[+-]?[0-9]+$/.test(text)) { return undefined }
  const value: number = Number(text)
  if (!Number.isSafeInteger(value)) { return undefined }
  return value === 0 ? 0 : value
}

// @longField field strictLong Json
export function _nsLongField(obj: Json | undefined, key: string): number | undefined {
  const raw: Json | undefined = _nsField(obj, key)
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) ? (raw === 0 ? 0 : raw) : undefined
  }
  if (typeof raw === 'string') { return _nsStrictLong(raw) }
  return undefined
}

// @flagField field trim Json
export function _nsFlagField(obj: Json | undefined, key: string): boolean {
  const raw: Json | undefined = _nsField(obj, key)
  if (typeof raw === 'boolean') { return raw }
  if (typeof raw === 'number') { return raw === 1 }
  if (typeof raw === 'string') {
    const lower: string = _nsTrim(raw).toLowerCase()
    return lower === '1' || lower === 'true'
  }
  return false
}

// @objectValuesByIntKey isObject Json
export function _nsObjectValuesByIntKey(obj: Json | undefined): Array<Json> {
  if (!_nsIsObject(obj)) { return [] }
  const dict: Record<string, Json> = obj as Record<string, Json>
  const keys: Array<string> = Object.keys(dict).sort((a: string, b: string): number => {
    const aInt: boolean = /^-?[0-9]+$/.test(a)
    const bInt: boolean = /^-?[0-9]+$/.test(b)
    if (aInt && bInt) { return Number(a) - Number(b) }
    if (aInt) { return -1 }
    if (bInt) { return 1 }
    return a < b ? -1 : (a > b ? 1 : 0)
  })
  const out: Array<Json> = []
  for (let i: number = 0; i < keys.length; i++) { out.push(dict[keys[i]]) }
  return out
}

// @parseUrl Url
export function _nsParseUrl(raw: string): Url | undefined {
  if (raw === '') { return undefined }
  for (let i: number = 0; i < raw.length; i++) {
    const code: number = raw.charCodeAt(i)
    if (code <= 0x20 || code === 0x7F) { return undefined }
  }
  const sep: number = raw.indexOf('://')
  if (sep <= 0) { return undefined }
  const schemeRaw: string = raw.slice(0, sep)
  if (!/^[A-Za-z][A-Za-z0-9+.-]*$/.test(schemeRaw)) { return undefined }
  const rest: string = raw.slice(sep + 3)
  const hash: number = rest.indexOf('#')
  const beforeHash: string = hash >= 0 ? rest.slice(0, hash) : rest
  const fragment: string = hash >= 0 ? rest.slice(hash + 1) : ''
  const q: number = beforeHash.indexOf('?')
  const beforeQuery: string = q >= 0 ? beforeHash.slice(0, q) : beforeHash
  const rawQuery: string = q >= 0 ? beforeHash.slice(q + 1) : ''
  const slash: number = beforeQuery.indexOf('/')
  const rawAuthority: string = slash >= 0 ? beforeQuery.slice(0, slash) : beforeQuery
  const path: string = slash >= 0 ? beforeQuery.slice(slash) : ''
  if (rawAuthority === '') { return undefined }
  const at: number = rawAuthority.indexOf('@')
  const hasUserInfo: boolean = at >= 0
  const hostPort: string = hasUserInfo ? rawAuthority.slice(at + 1) : rawAuthority
  if (hostPort === '' || hostPort.includes('@') || hostPort.includes('[')) { return undefined }
  const colon: number = hostPort.lastIndexOf(':')
  let hostRaw: string = hostPort
  let port: number | undefined = undefined
  if (colon >= 0) {
    hostRaw = hostPort.slice(0, colon)
    const portStr: string = hostPort.slice(colon + 1)
    if (!/^[0-9]{1,5}$/.test(portStr)) { return undefined }
    const p: number = Number(portStr)
    if (p < 0 || p > 65535) { return undefined }
    port = p
  }
  if (hostRaw === '' || hostRaw.startsWith('.') || hostRaw.startsWith('-') || !/^[A-Za-z0-9.-]+$/.test(hostRaw)) {
    return undefined
  }
  return new Url(schemeRaw.toLowerCase(), hostRaw.toLowerCase(), port, hasUserInfo, rawAuthority, path, rawQuery, fragment)
}

// @urlDecode
export function _nsUrlDecode(raw: string): string {
  try {
    return decodeURIComponent(raw.split('+').join('%20'))
  } catch {
    return raw
  }
}

// @urlEncode
export function _nsUrlEncode(raw: string): string {
  return encodeURIComponent(raw)
    .split('!').join('%21')
    .split("'").join('%27')
    .split('(').join('%28')
    .split(')').join('%29')
    .split('*').join('%2A')
}

// @base64UrlDecode
export function _nsBase64UrlDecode(raw: string): string | undefined {
  const compact: string = raw.replace(/\s+/g, '')
  if (compact === '') { return undefined }
  const alphabet: string = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const norm: string = compact.split('-').join('+').split('_').join('/')
  const padLen: number = (4 - (norm.length % 4)) % 4
  const padded: string = norm + '='.repeat(padLen)
  const bytes: Array<number> = []
  for (let i: number = 0; i < padded.length; i += 4) {
    const c0: number = alphabet.indexOf(padded.charAt(i))
    const c1: number = alphabet.indexOf(padded.charAt(i + 1))
    const ch2: string = padded.charAt(i + 2)
    const ch3: string = padded.charAt(i + 3)
    const c2: number = ch2 === '=' ? 0 : alphabet.indexOf(ch2)
    const c3: number = ch3 === '=' ? 0 : alphabet.indexOf(ch3)
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) { return undefined }
    const n: number = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    bytes.push((n >> 16) & 255)
    if (ch2 !== '=') { bytes.push((n >> 8) & 255) }
    if (ch3 !== '=') { bytes.push(n & 255) }
  }
  let out: string = ''
  let i: number = 0
  while (i < bytes.length) {
    const b0: number = bytes[i++]
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xE0) === 0xC0 && i < bytes.length) {
      const b1: number = bytes[i++]
      if ((b1 & 0xC0) !== 0x80) { return undefined }
      out += String.fromCharCode(((b0 & 0x1F) << 6) | (b1 & 0x3F))
    } else if ((b0 & 0xF0) === 0xE0 && i + 1 < bytes.length) {
      const b1: number = bytes[i++]
      const b2: number = bytes[i++]
      if ((b1 & 0xC0) !== 0x80 || (b2 & 0xC0) !== 0x80) { return undefined }
      out += String.fromCharCode(((b0 & 0x0F) << 12) | ((b1 & 0x3F) << 6) | (b2 & 0x3F))
    } else if ((b0 & 0xF8) === 0xF0 && i + 2 < bytes.length) {
      const b1: number = bytes[i++]
      const b2: number = bytes[i++]
      const b3: number = bytes[i++]
      if ((b1 & 0xC0) !== 0x80 || (b2 & 0xC0) !== 0x80 || (b3 & 0xC0) !== 0x80) { return undefined }
      const cp: number = ((b0 & 0x07) << 18) | ((b1 & 0x3F) << 12) | ((b2 & 0x3F) << 6) | (b3 & 0x3F)
      out += String.fromCodePoint(cp)
    } else {
      return undefined
    }
  }
  return out
}

// @shanghaiCalendar
function _nsDaysInMonth(y: number, m: number): number {
  if (m === 2) { return ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0) ? 29 : 28 }
  if (m === 4 || m === 6 || m === 9 || m === 11) { return 30 }
  return m >= 1 && m <= 12 ? 31 : 0
}

function _nsDaysFromCivil(y: number, m: number, d: number): number {
  const yr: number = m <= 2 ? y - 1 : y
  const era: number = Math.floor(yr / 400)
  const yoe: number = yr - era * 400
  const doy: number = Math.trunc((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1
  const doe: number = yoe * 365 + Math.trunc(yoe / 4) - Math.trunc(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

function _nsCivilFromDays(z: number): Array<number> {
  const z1: number = z + 719468
  const era: number = Math.floor(z1 / 146097)
  const doe: number = z1 - era * 146097
  const yoe: number = Math.trunc((doe - Math.trunc(doe / 1460) + Math.trunc(doe / 36524) - Math.trunc(doe / 146096)) / 365)
  const y: number = yoe + era * 400
  const doy: number = doe - (365 * yoe + Math.trunc(yoe / 4) - Math.trunc(yoe / 100))
  const mp: number = Math.trunc((5 * doy + 2) / 153)
  const d: number = doy - Math.trunc((153 * mp + 2) / 5) + 1
  const m: number = mp + (mp < 10 ? 3 : -9)
  return [y + (m <= 2 ? 1 : 0), m, d]
}

function _nsShanghaiParts(millis: number): Array<number> {
  const shifted: number = millis + 28800000
  const days: number = Math.floor(shifted / 86400000)
  const tod: number = shifted - days * 86400000
  const civil: Array<number> = _nsCivilFromDays(days)
  return [civil[0], civil[1], civil[2], Math.trunc(tod / 3600000), Math.trunc((tod % 3600000) / 60000)]
}

function _nsParseIsoDate(date: string): Array<number> | undefined {
  const m: RegExpExecArray | null = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(date)
  if (m === null) { return undefined }
  const y: number = Number(m[1])
  const mo: number = Number(m[2])
  const d: number = Number(m[3])
  if (y < 1970 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > _nsDaysInMonth(y, mo)) { return undefined }
  return [y, mo, d]
}

function _nsPad(value: number, width: number): string {
  const s: string = String(value)
  return s.length >= width ? s : '0'.repeat(width - s.length) + s
}

// @shanghaiMillis shanghaiCalendar
export function _nsShanghaiMillis(year: number, month: number, day: number,
  hour: number, minute: number, second: number): number | undefined {
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > _nsDaysInMonth(year, month)) {
    return undefined
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) { return undefined }
  return _nsDaysFromCivil(year, month, day) * 86400000 + (hour * 3600 + minute * 60 + second) * 1000 - 28800000
}

// @shanghaiYear shanghaiCalendar
export function _nsShanghaiYear(millis: number): number { return _nsShanghaiParts(millis)[0] }

// @shanghaiMonth shanghaiCalendar
export function _nsShanghaiMonth(millis: number): number { return _nsShanghaiParts(millis)[1] }

// @shanghaiDay shanghaiCalendar
export function _nsShanghaiDay(millis: number): number { return _nsShanghaiParts(millis)[2] }

// @shanghaiHour shanghaiCalendar
export function _nsShanghaiHour(millis: number): number { return _nsShanghaiParts(millis)[3] }

// @shanghaiMinute shanghaiCalendar
export function _nsShanghaiMinute(millis: number): number { return _nsShanghaiParts(millis)[4] }

// @shanghaiIsoWeekday shanghaiCalendar
export function _nsShanghaiIsoWeekday(year: number, month: number, day: number): number {
  const days: number = _nsDaysFromCivil(year, month, day)
  return (((days + 3) % 7) + 7) % 7 + 1
}

// @shanghaiAddDays shanghaiCalendar
export function _nsShanghaiAddDays(date: string, delta: number): string {
  const p: Array<number> | undefined = _nsParseIsoDate(date)
  if (p === undefined) { return '' }
  const c: Array<number> = _nsCivilFromDays(_nsDaysFromCivil(p[0], p[1], p[2]) + delta)
  return _nsPad(c[0], 4) + '-' + _nsPad(c[1], 2) + '-' + _nsPad(c[2], 2)
}

// @shanghaiDateMillis shanghaiCalendar
export function _nsShanghaiDateMillis(date: string): number | undefined {
  const p: Array<number> | undefined = _nsParseIsoDate(date)
  if (p === undefined) { return undefined }
  return _nsDaysFromCivil(p[0], p[1], p[2]) * 86400000 - 28800000
}
