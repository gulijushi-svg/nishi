import { fail } from './lexer.mjs'
import { cloneAst } from './parser.mjs'
import { primitives, builtin } from './builtins.mjs'
import {
  arity, bare, collections, expectType, listOf, nullable, numbers, optional,
  scalars, shape, stringMap, transient, unique, validateType
} from './types.mjs'

const reserved = new Set(`model union enum const table fn extern service endpoint fixture test let if return match
  true false null nil undefined class interface typealias public function private protected internal static override func
  fun switch case default break continue super self this import export extends implements as is in instanceof
  val var constructor object protocol struct do while for when else try catch finally throw new package
  await async yield typeof void operator mutating associatedtype extension init deinit throws rethrows
  guard defer where repeat fallthrough fileprivate inout subscript precedencegroup Any Unit Boolean Array Object Number JSON RegExp Date Math Record
  Request StringBuilder JSONObject JSONTokener JSONException JSONArray NSNumber NSNull
  Url Base64 URLDecoder URLEncoder
  any unknown readonly bigint keyof satisfies dynamic arguments eval NaN Infinity undefined _`.split(/\s+/))
const envelopeFields = new Map([['payload', 'Json?'], ['message', 'String'], ['malformed', 'Bool'], ['blank', 'Bool']])
const urlFields = new Map([
  ['scheme', 'String'], ['host', 'String'], ['port', 'Int?'], ['hasUserInfo', 'Bool'],
  ['rawAuthority', 'String'], ['path', 'String'], ['rawQuery', 'String'], ['fragment', 'String']
])
const requestFields = new Map([['method', 'String'], ['url', 'String'], ['headers', stringMap], ['query', stringMap], ['form', stringMap]])

function identifier(node) {
  if (reserved.has(node.name) || node.name.startsWith('_ns')) fail(node, `Reserved name '${node.name}'`)
}
function scopeWith(scope, bindings, role = 'local') {
  const next = new Map(scope)
  for (const binding of bindings) {
    identifier(binding)
    if (next.has(binding.name)) fail(binding, `Duplicate binding '${binding.name}'`)
    next.set(binding.name, { role, type: binding.type })
  }
  return next
}

export function typecheck(declarations) {
  const tree = cloneAst(declarations)
  const symbols = unique(tree.filter(d => d.kind !== 'test'), 'declaration')
  unique(tree.filter(d => d.kind === 'test'), 'test title')
  // A sum generates additional names in ArkTS. Reject collisions here so the
  // same valid source has a single meaning in all three native namespaces.
  const nativeNames = new Set(symbols.keys())
  for (const d of symbols.values()) {
    if (!d.cases) continue
    const tags = new Set()
    const reserve = (name, at) => {
      if (nativeNames.has(name)) fail(at, `Native declaration collision '${name}'`)
      nativeNames.add(name)
    }
    if (d.kind === 'enum') reserve(d.name + 'Cases', d)
    for (const c of d.cases) {
      const tag = c.name[0].toLowerCase() + c.name.slice(1)
      if (c.name === d.name || scalars.has(c.name) || collections.has(c.name) || transient.has(c.name)) {
        fail(c, `Case name '${c.name}' would hide a type`)
      }
      if (tags.has(tag)) fail(c, `Duplicate native case '${tag}'`)
      tags.add(tag)
      if (d.kind === 'union') reserve(d.name + c.name, c)
    }
  }
  const checker = new Checker(symbols)
  for (const d of symbols.values()) checker.declare(d)
  checker.checkLayout()
  for (const d of tree) checker.definition(d)
  return tree
}

class Checker {
  constructor(symbols) {
    this.symbols = symbols
    this.constants = new Set()
  }

  declare(d) {
    identifier(d)
    if (['Error', 'System', 'Serializable', 'Sendable', 'Codable', 'Equatable', 'Int64', 'Int32'].includes(d.name) ||
        [scalars, collections, transient, primitives].some(set => set.has(d.name))) {
      fail(d, `'${d.name}' is a built-in name`)
    }
    const validate = (node, stored = false) => validateType(node.type, node, this.symbols, stored)
    const parameters = (params, kind) => {
      unique(params, 'parameter')
      let defaults = false
      for (const p of params) {
        identifier(p)
        validate(p, ['extern', 'model', 'union'].includes(kind))
        if (p.value && ['extern', 'union'].includes(kind)) fail(p, `No default arguments in ${kind} signatures`)
        if (!p.value && defaults) fail(p, 'Required parameter after a default')
        defaults ||= !!p.value
      }
    }
    if (d.kind === 'model') {
      unique(d.fields, 'field')
      const stored = d.fields.filter(f => !f.getter)
      if (!stored.length) fail(d, 'A model needs at least one stored field')
      parameters(stored, 'model')
      for (const f of d.fields) if (f.getter) { identifier(f); validate(f, true) }
    } else if (d.cases) {
      unique(d.cases, 'case')
      for (const c of d.cases) {
        identifier(c)
        parameters(c.params, 'union')
        if (c.params.some(p => p.name === 'kind')) fail(c, "A union reserves 'kind' for its discriminant")
      }
    } else if (d.kind === 'service') {
      unique(d.endpoints, 'endpoint')
      for (const ep of d.endpoints) {
        identifier(ep)
        validate(ep, true)
        parameters(ep.params, 'endpoint')
        if (ep.params.some(p => ['status', 'body'].includes(p.name))) fail(ep, "Endpoints reserve 'body' and 'status'")
      }
    } else {
      validate(d, d.kind === 'extern' || d.kind === 'const' || d.kind === 'table')
      if (d.params) parameters(d.params, d.kind)
      if (d.kind === 'table' && (shape(d.type).base !== 'Map' || d.value.kind !== 'map' || optional(d.type))) {
        fail(d, 'A table requires a literal Map')
      }
    }
  }

  // A direct value cycle has no finite layout in Swift. Collections add indirection.
  checkLayout() {
    const active = new Set(), done = new Set()
    const visit = decl => {
      if (!decl || done.has(decl)) return
      if (active.has(decl)) fail(decl, 'Recursive value layout requires a collection')
      active.add(decl)
      const fields = decl.fields?.filter(f => !f.getter) ?? decl.cases?.flatMap(c => c.params) ?? []
      for (const f of fields) visit(this.symbols.get(bare(f.type)))
      active.delete(decl)
      done.add(decl)
    }
    for (const d of this.symbols.values()) visit(d)
  }

  definition(d) {
    this.inTest = d.kind === 'test'
    const empty = new Map()
    const defaults = fields => {
      for (const p of fields) {
        if (p.value && !p.getter) this.check(p.value, empty, p.type)
      }
    }
    switch (d.kind) {
      case 'model': {
        defaults(d.fields)
        const scope = scopeWith(empty, d.fields.filter(f => !f.getter), 'field')
        for (const f of d.fields) if (f.getter) this.check(f.value, scope, f.type)
        break
      }
      case 'const': case 'table': case 'fixture':
        this.check(d.value, empty, d.type)
        this.checkConstant(d.value)
        this.constants.add(d.name)
        break
      case 'fn':
        defaults(d.params)
        this.statements(d, scopeWith(empty, d.params))
        break
      case 'service':
        for (const ep of d.endpoints) {
          defaults(ep.params)
          this.endpoint(ep, scopeWith(empty, ep.params))
        }
        break
      case 'test':
        if (!d.name.trim() || !d.body.some(s => s.kind === 'assert')) fail(d, 'A test needs a name and an assertion')
        this.statements(d, empty)
        break
    }
  }

  checkConstant(x) {
    if (['number', 'string', 'null', 'bool'].includes(x.kind) || x.role === 'case') return
    if (x.kind === 'ref' && this.constants.has(x.name)) return
    if (x.kind === 'list') return x.items.forEach(i => this.checkConstant(i))
    if (x.kind === 'map') return x.entries.forEach(p => this.checkConstant(p.value))
    if (x.kind === 'call' && ['model', 'variant'].includes(x.role)) return x.args.forEach(a => this.checkConstant(a))
    fail(x, 'Expected a constant value or a previously declared constant')
  }

  endpoint(ep, scope) {
    const fields = unique(ep.properties, 'endpoint key')
    for (const key of ['method', 'url', 'expires', 'parse']) {
      if (!fields.has(key)) fail(ep, `Missing endpoint key '${key}'`)
    }
    const method = fields.get('method').value
    if (method.kind !== 'ref' || !['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method.name)) {
      fail(method, 'Expected HTTP method GET, POST, PUT, PATCH or DELETE')
    }
    if (method.name === 'GET' && fields.has('form')) fail(fields.get('form'), 'A GET endpoint cannot send a form')
    const response = new Map(scope).set('body', { type: 'String', role: 'local' })
    for (const { name, value } of ep.properties) {
      if (name === 'method') continue
      if (name === 'url') {
        if (value.kind !== 'string' || !value.value.trim()) fail(value, 'Expected a URL template string')
        const chunks = value.value.split(/\{([a-zA-Z_]\w*)\}/)
        value.parts = chunks.map((s, i) => {
          if (i % 2) {
            if (scope.get(s)?.type !== 'String') fail(value, `URL placeholder '${s}' requires a String parameter`)
            return { kind: 'ref', name: s, role: 'local', type: 'String' }
          }
          if (/[{}]/.test(s)) fail(value, 'Invalid URL template')
          return { kind: 'string', value: s, type: 'String' }
        })
      } else if (name === 'expires') {
        this.check(value, new Map(response).set('status', { type: 'Int', role: 'local' }), 'Bool')
      } else if (name === 'parse') this.check(value, response, ep.type)
      else if (['form', 'query', 'headers'].includes(name)) this.check(value, scope, stringMap)
      else fail(value, `Unknown endpoint key '${name}'`)
    }
  }

  statements(d, scope) {
    for (const s of d.body) {
      if (s.kind === 'let') {
        if (s.type) validateType(s.type, s, this.symbols)
        const type = this.check(s.value, scope, s.type)
        s.type ??= type
        scope = scopeWith(scope, [s])
      } else if (s.kind === 'assert') {
        const type = this.check(s.actual, scope)
        const comparable = t => {
          const { base, args } = shape(t)
          return base !== 'Request' && !transient.has(base) && args.every(comparable)
        }
        if (!comparable(type)) fail(s.actual, 'Assert a comparable value')
        this.check(s.expected, scope, type)
        s.type = type
      } else {
        if (s.kind === 'guard') this.check(s.condition, scope, 'Bool')
        if (s.kind === 'return' && s.value.kind === 'match') this.match(s.value, scope, d.type)
        else this.check(s.value, scope, d.type)
        const c = s.condition
        if (c?.kind === 'binary' && c.op === '==' && c.right.kind === 'null' && c.left.role === 'local') {
          s.unwrap = c.left.name
          scope.set(s.unwrap, { type: bare(c.left.type), role: 'local' })
        }
      }
    }
  }

  match(x, scope, target) {
    x.type = target
    const subjectType = this.check(x.subject, scope)
    const union = this.symbols.get(subjectType)
    if (union?.kind !== 'union') fail(x.subject, 'match requires a non-optional union')
    const missing = new Map(union.cases.map(c => [c.name, c]))
    unique(x.arms, 'match arm')
    for (const arm of x.arms) {
      const variant = missing.get(arm.name)
      if (!variant) fail(arm, `Unknown case '${arm.name}' of ${subjectType}`)
      missing.delete(arm.name)
      if (arm.bindings.length !== variant.params.length) fail(arm, `Expected ${variant.params.length} payload bindings`)
      arm.bindings.forEach((b, i) => {
        b.type = variant.params[i].type
        b.field = variant.params[i].name
      })
      this.check(arm.value, scopeWith(scope, arm.bindings), target)
    }
    if (missing.size) fail(x, `Non-exhaustive match, missing ${[...missing.keys()].join(', ')}`)
  }

  check(x, scope, expected) {
    const type = this.infer(x, scope, expected)
    x.type = expectType(x, type, expected)
    return type
  }

  infer(x, scope, expected) {
    const check = (node, target) => this.check(node, scope, target)
    const context = expected && bare(expected)
    switch (x.kind) {
      case 'null':
        if (!expected || !optional(expected)) fail(x, `null needs an optional type${expected ? ', got ' + expected : ''}`)
        return expected
      case 'string': return 'String'
      case 'bool': return 'Bool'
      case 'number': {
        const value = Number(x.value)
        const type = /[.eE]/.test(x.value) || context === 'Double' ? 'Double' : context === 'Long' ? 'Long' : 'Int'
        if (!Number.isFinite(value) || (type === 'Int' && (value < -2147483648 || value > 2147483647)) ||
            (type === 'Long' && !Number.isSafeInteger(value))) fail(x, `Literal out of range for ${type}`)
        return type
      }
      case 'ref': {
        const binding = scope.get(x.name)
        if (binding) { x.role = binding.role; return binding.type }
        const decl = this.symbols.get(x.name)
        if (['const', 'table'].includes(decl?.kind) || (this.inTest && decl?.kind === 'fixture')) {
          x.role = decl.kind
          return decl.type
        }
        fail(x, `Unresolved value '${x.name}'`)
        break
      }
      case 'list': {
        const { base, args } = shape(context || '')
        const itemType = args[0] ?? (x.items.length && check(x.items[0]))
        if (!itemType) fail(x, 'An empty collection needs a contextual type')
        for (const item of x.items) check(item, itemType)
        return base === 'Set' ? context : listOf(itemType)
      }
      case 'map': {
        const { base, args: [keyType, valueType] } = shape(context || '')
        if (base !== 'Map') fail(x, 'Map literal needs a Map type')
        const seen = new Set()
        for (const { key, value } of x.entries) {
          if (!['string', 'number', 'bool'].includes(key.kind)) fail(key, 'Expected a literal map key')
          check(key, keyType)
          const id = key.kind === 'number' ? Number(key.value) : key.value
          if (seen.has(id)) fail(key, `Duplicate map key '${id}'`)
          seen.add(id)
          check(value, valueType)
        }
        return context
      }
      case 'member': {
        const owner = x.object.kind === 'ref' && !scope.has(x.object.name) && this.symbols.get(x.object.name)
        if (owner?.cases) {
          const c = owner.cases.find(c => c.name === x.name)
          if (!c) fail(x, `Unknown case '${x.name}' of ${owner.name}`)
          if (c.params.length) fail(x, `Case '${x.name}' needs a payload`)
          x.role = 'case'
          x.owner = owner.name
          x.caseKind = owner.kind
          return owner.name
        }
        const type = check(x.object)
        if (optional(type)) fail(x, `Unwrap ${type} before accessing '${x.name}'`)
        if (type === 'Envelope' && envelopeFields.has(x.name)) return envelopeFields.get(x.name)
        if (type === 'Url' && urlFields.has(x.name)) return urlFields.get(x.name)
        if (shape(type).base === 'Request' && requestFields.has(x.name)) return requestFields.get(x.name)
        const field = this.symbols.get(type)?.fields?.find(f => f.name === x.name)
        if (!field) fail(x, `No field '${x.name}' on ${type}`)
        return field.type
      }
      case 'unary':
        if (x.op === '!') return check(x.arg, 'Bool')
        if (!numbers.has(check(x.arg, context))) fail(x, 'Unary minus requires a number')
        return x.arg.type
      case 'binary': return this.binary(x, check, context)
      case 'choose': {
        check(x.condition, 'Bool')
        const [a, b] = x.yes.kind === 'null' ? [x.no, x.yes] : [x.yes, x.no]
        const t = check(a, expected)
        const u = check(b, expected ?? nullable(t))
        return optional(t) || optional(u) ? nullable(t) : t
      }
      case 'call': return this.call(x, scope, check)
      case 'lambda': fail(x, 'A lambda requires a collection operation'); break
      case 'match': fail(x, 'Use match as the final return expression'); break
      default: throw new Error(`Unhandled expression ${x.kind}`)
    }
  }

  binary(x, check, context) {
    const { left, right, op } = x
    if (['&&', '||'].includes(op)) { check(left, 'Bool'); return check(right, 'Bool') }
    const arithmetic = ['+', '-', '*', '/', '%'].includes(op)
    const hint = arithmetic && numbers.has(context) ? context : undefined
    // Delay a literal on the left until its peer fixes the numeric width.
    if (!hint && op !== '??' && left.kind === 'number' && right.kind !== 'null') {
      const peer = check(right)
      if (!numbers.has(peer) || (op === '%' && peer === 'Double')) fail(right, `Invalid ${op} operand ${peer}`)
      check(left, peer)
      return arithmetic ? peer : 'Bool'
    }
    const a = check(left, hint)
    if (op === '??') {
      if (!optional(a)) fail(left, 'Left operand of ?? must be optional')
      return check(right, a)
    }
    if (['==', '!='].includes(op)) {
      if (right.kind !== 'null' && !scalars.has(bare(a)) && this.symbols.get(bare(a))?.kind !== 'enum') {
        fail(x, 'Only scalar and enum values support equality')
      }
      check(right, a)
      return 'Bool'
    }
    if ((!numbers.has(a) && !(op === '+' && a === 'String')) || (op === '%' && a === 'Double')) {
      fail(left, `Invalid ${op} operand ${a}`)
    }
    check(right, a)
    return arithmetic ? a : 'Bool'
  }

  call(x, scope, check) {
    const callee = x.callee
    const apply = (role, name, params, type, owner) => {
      arity(x, params.filter(p => !p.value).length, params.length)
      x.args.forEach((arg, i) => check(arg, params[i].type))
      Object.assign(x, { role, name, owner, labels: params.map(p => p.name) })
      return type
    }
    if (callee.kind === 'ref') {
      const name = callee.name
      if (scope.has(name)) fail(callee, `'${name}' is a value, not a function`)
      if (primitives.has(name)) {
        x.role = 'builtin'
        x.name = name
        return builtin(x, name, check, (lambda, types, expected) => {
          if (lambda.kind !== 'lambda' || lambda.bindings.length !== types.length) {
            fail(lambda, `Expected a lambda with ${types.length} parameters`)
          }
          lambda.bindings.forEach((b, i) => { b.type = types[i] })
          lambda.type = this.check(lambda.value, scopeWith(scope, lambda.bindings), expected)
          return lambda.type
        }, this.symbols)
      }
      const d = this.symbols.get(name)
      if (d?.kind === 'fn') return apply('fn', name, d.params, d.type)
      if (d?.kind === 'model') return apply('model', name, d.fields.filter(f => !f.getter), name)
      if (d?.kind === 'extern') fail(callee, `Call extern '${name}' through a Host parameter`)
      fail(callee, `Unresolved function '${name}'`)
    }
    if (callee.kind === 'member') {
      const { name, object } = callee
      const owner = object.kind === 'ref' && !scope.has(object.name) && this.symbols.get(object.name)
      if (owner?.kind === 'union') {
        const c = owner.cases.find(c => c.name === name)
        if (!c) fail(callee, `Unknown case '${name}' of ${owner.name}`)
        if (!c.params.length) fail(callee, `Use ${owner.name}.${name} without parentheses`)
        return apply('variant', name, c.params, owner.name, owner.name)
      }
      if (owner?.kind === 'service') {
        const ep = owner.endpoints.find(ep => ep.name === name)
        if (!ep) fail(callee, `Unknown endpoint '${name}'`)
        return apply('endpoint', name, ep.params, `Request<${ep.type}>`, owner.name)
      }
      const type = check(object)
      if (type === 'Host') {
        const d = this.symbols.get(name)
        if (d?.kind !== 'extern') fail(callee, `Undeclared extern '${name}'`)
        return apply('host', name, d.params, d.type)
      }
      if (shape(type).base === 'Request') {
        if (name === 'parse') return apply('request', name, [{ type: 'String' }], shape(type).args[0])
        if (name === 'expired') return apply('request', name, [{ type: 'Int' }, { type: 'String' }], 'Bool')
      }
    }
    fail(callee, 'Expected a function, constructor, endpoint or host operation')
  }
}
