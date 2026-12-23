import { fail } from './lexer.mjs'
import { arity, bare, listOf, nullable, numbers, optional, scalars, shape } from './types.mjs'

// The final element of each signature is its result. Generic collection operators
// infer their callbacks from the first argument, never from target-language casts.
const fixed = new Map(Object.entries({
  unwrapJson: ['String', 'Int', 'Json?'],
  objectJson: ['String?', 'Json?'],
  peelBody: ['Json', 'Int', 'Int', 'List<String>', 'Envelope'],
  has: ['Json?', 'String', 'Bool'], isObject: ['Json?', 'Bool'],
  text: ['Json?', 'String', 'String'], firstText: ['Json?', 'List<String>', 'String'],
  firstArray: ['Json?', 'List<String>', 'List<Json>?'],
  number: ['Json?', 'String', 'Double?'], intField: ['Json?', 'String', 'Int?'],
  numericEquals: ['Json?', 'String', 'Double', 'Bool'], stringEquals: ['Json?', 'String', 'String', 'Bool'],
  jsonField: ['Json?', 'String', 'Json?'], jsonText: ['Json?', 'String'],
  jsonArray: ['String', 'List<Json>?'], stringField: ['Json?', 'String', 'String?'],
  longField: ['Json?', 'String', 'Long?'], strictLong: ['String', 'Long?'],
  flagField: ['Json?', 'String', 'Bool'], objectValuesByIntKey: ['Json?', 'List<Json>'],
  trim: ['String', 'String'], lower: ['String', 'String'], upper: ['String', 'String'],
  blank: ['String', 'Bool'], startsWith: ['String', 'String', 'Bool'], endsWith: ['String', 'String', 'Bool'],
  containsCI: ['String', 'String', 'Bool'], strLen: ['String', 'Int'],
  takeStr: ['String', 'Int', 'String'], sliceStr: ['String', 'Int', 'Int', 'String'],
  indexOf: ['String', 'String', 'Int'], split: ['String', 'String', 'List<String>'],
  join: ['List<String>', 'String', 'String'], replace: ['String', 'String', 'String', 'String'],
  matches: ['String', 'String', 'Bool'], matchesCI: ['String', 'String', 'Bool'],
  extract: ['String', 'String', 'String?'],
  extractGroup: ['String', 'String', 'Int', 'String?'], extractGroupCI: ['String', 'String', 'Int', 'String?'],
  extractAll: ['String', 'String', 'Int', 'List<String>'], extractAllCI: ['String', 'String', 'Int', 'List<String>'],
  replaceRegex: ['String', 'String', 'String', 'String'], replaceFirstRegex: ['String', 'String', 'String', 'String'],
  stripHtml: ['String', 'String'],
  parseUrl: ['String', 'Url?'], urlDecode: ['String', 'String'], urlEncode: ['String', 'String'],
  base64UrlDecode: ['String', 'String?'],
  shanghaiMillis: ['Int', 'Int', 'Int', 'Int', 'Int', 'Int', 'Long?'],
  shanghaiYear: ['Long', 'Int'], shanghaiMonth: ['Long', 'Int'], shanghaiDay: ['Long', 'Int'],
  shanghaiHour: ['Long', 'Int'], shanghaiMinute: ['Long', 'Int'],
  shanghaiIsoWeekday: ['Int', 'Int', 'Int', 'Int'],
  shanghaiAddDays: ['String', 'Int', 'String'], shanghaiDateMillis: ['String', 'Long?'],
  toLong: ['Int', 'Long'], toInt: ['Long', 'Int'], absLong: ['Long', 'Long'],
  strictInt: ['String', 'Int?'], naturalCompare: ['String', 'String', 'Int'],
  pairKey: ['String', 'String', 'String'], nowMillis: ['Long']
}))

export const primitives = new Set([...fixed.keys(), 'str', 'size', 'contains', 'lookup', 'compare',
  'mask', 'filter', 'compactMap', 'map', 'mapIndexed', 'priority', 'distinctBy', 'groupBy', 'sort', 'sumBy',
  'concat', 'take', 'first', 'last'])

const regexBuiltins = new Set([
  'matches', 'matchesCI', 'extract', 'extractGroup', 'extractGroupCI',
  'extractAll', 'extractAllCI', 'replaceRegex', 'replaceFirstRegex'
])

export function builtin(call, name, check, lambda, symbols) {
  const signature = fixed.get(name)
  const [xs, callback, projection] = call.args
  if (signature) {
    arity(call, signature.length - 1)
    call.args.forEach((arg, i) => check(arg, signature[i]))
    if (regexBuiltins.has(name)) {
      let pattern = callback
      const seen = new Set()
      while (pattern.kind === 'ref' && ['const', 'fixture'].includes(pattern.role) && !seen.has(pattern.name)) {
        seen.add(pattern.name)
        pattern = symbols.get(pattern.name).value
      }
      if (pattern.kind === 'string') {
        const flags = ['matches', 'extract'].includes(name) ? 'su'
          : name === 'matchesCI' ? 'siu'
          : name.endsWith('CI') ? 'miu' : 'mu'
        try { new RegExp(pattern.value, flags) }
        catch { fail(pattern, 'Invalid regular expression') }
      }
    }
    return signature.at(-1)
  }
  arity(call, ['str', 'size', 'first', 'last'].includes(name) ? 1 : name === 'groupBy' ? 3 : 2)
  const type = check(xs)
  const { base, args: [element, value] } = shape(type)
  function requireType(condition, expected) {
    if (!condition) fail(xs, `${name} expects ${expected}, got ${type}`)
  }
  switch (name) {
    case 'str':
      requireType(scalars.has(type), 'a scalar')
      return 'String'
    case 'compare':
      requireType(type === 'String' || numbers.has(type), 'two strings or two numbers')
      check(callback, type)
      return 'Int'
    case 'size':
      requireType(!optional(type) && ['List', 'Set', 'Map'].includes(base), 'a collection')
      return 'Int'
    case 'mask':
      requireType(type === 'List<Int>' || type === 'Set<Int>', 'Int positions')
      check(callback, 'Int')
      if (callback.kind !== 'number' || +callback.value < 1 || +callback.value > 30) {
        fail(callback, 'Mask limit must be a literal between 1 and 30')
      }
      return 'Long'
    case 'lookup':
      requireType(!optional(type) && base === 'Map', 'a Map')
      check(callback, element)
      return nullable(value)
    case 'contains':
      requireType(type === 'String' || (!optional(type) && ['List', 'Set'].includes(base) && scalars.has(element)),
        'a String or scalar collection')
      check(callback, element ?? 'String')
      return 'Bool'
  }
  requireType(!optional(type) && base === 'List', 'a List')
  switch (name) {
    case 'first': case 'last': return nullable(element)
    case 'concat': check(callback, type); return type
    case 'take': check(callback, 'Int'); return type
    case 'filter': lambda(callback, [element], 'Bool'); return type
    case 'sort': lambda(callback, [element, element], 'Int'); return type
    case 'sumBy': lambda(callback, [element], 'Int'); return 'Int'
    case 'priority': lambda(callback, [element], 'Int'); return nullable(element)
    case 'map': return listOf(lambda(callback, [element]))
    case 'mapIndexed': return listOf(lambda(callback, ['Int', element]))
    case 'compactMap': {
      const result = lambda(callback, [element])
      if (!optional(result)) fail(callback, 'compactMap needs an optional result')
      return listOf(bare(result))
    }
    case 'distinctBy': case 'groupBy': {
      const key = lambda(callback, [element])
      if (!scalars.has(key)) fail(callback, 'Group keys must be non-optional scalars')
      return name === 'distinctBy' ? type : listOf(lambda(projection, [element, type]))
    }
    default: throw new Error(`Missing signature for ${name}`)
  }
}
