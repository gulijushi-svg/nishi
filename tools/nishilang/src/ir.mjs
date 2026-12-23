import { shape, stringMap } from './types.mjs'

// The IR has no unresolved names, parser tokens or target-language fragments.
// An invocation records its dispatch kind, receiver, result and argument types.
export function lower(name, checked) {
  const features = new Set()
  const ir = {
    version: 1, name, namespace: 'Nishi' + name[0].toUpperCase() + name.slice(1),
    declarations: [], externs: [], fixtures: [], tests: []
  }
  function use(type) {
    const { base, args } = shape(type)
    if (['Json', 'Envelope', 'Request', 'Url'].includes(base)) features.add(base)
    args.forEach(use)
    return type
  }
  const binding = b => ({ name: b.name, type: use(b.type) })
  const field = f => ({ ...binding(f), getter: f.getter, value: f.value && expr(f.value) })
  function expr(x) {
    const type = use(x.type)
    switch (x.kind) {
      case 'string': case 'bool': case 'number': case 'null':
        return { op: x.kind, type, value: x.value ?? null }
      case 'ref':
        return { op: 'read', type, name: x.name, scope: x.role }
      case 'member':
        if (x.role === 'case') return { op: 'case', type, name: x.name, caseKind: x.caseKind }
        return { op: 'access', type, object: expr(x.object), name: x.name }
      case 'list': return { op: 'list', type, items: x.items.map(expr) }
      case 'map': return { op: 'map', type, entries: x.entries.map(p => [expr(p.key), expr(p.value)]) }
      case 'unary': return { op: x.op, type, arg: expr(x.arg) }
      case 'binary': {
        // An absent fallback is the identity, even for a present JSON null.
        if (x.op === '??' && x.right.kind === 'null') return expr(x.left)
        if (x.op === '??' && x.left.type === 'Json?') features.add('coalesceJson')
        if ((x.op === '/' || x.op === '%') && (x.type === 'Int' || x.type === 'Long')) {
          features.add(x.op === '/' ? 'div' : 'mod')
        }
        return { op: x.op, type, left: expr(x.left), right: expr(x.right) }
      }
      case 'choose': return { op: 'choose', type, condition: expr(x.condition), yes: expr(x.yes), no: expr(x.no) }
      case 'lambda': return { op: 'lambda', type, params: x.bindings.map(binding), value: expr(x.value) }
      case 'match':
        return {
          op: 'match', type, subject: expr(x.subject),
          arms: x.arms.map(a => ({
            name: a.name, bindings: a.bindings.map(b => ({ ...binding(b), field: b.field })), value: expr(a.value)
          }))
        }
      case 'call': {
        if (x.role === 'builtin') features.add(x.name)
        const call = { op: 'call', type, dispatch: x.role, name: x.name, args: x.args.map(expr) }
        if (x.owner) call.owner = x.owner
        if (['host', 'request'].includes(x.role)) call.receiver = expr(x.callee.object)
        if (['variant', 'model'].includes(x.role)) call.labels = x.labels.slice(0, x.args.length)
        return call
      }
      default: throw new Error(`Cannot lower ${x.kind}`)
    }
  }
  function statement(s) {
    switch (s.kind) {
      case 'let': return { op: 'let', ...binding(s), value: expr(s.value) }
      case 'guard': return { op: 'guard', condition: expr(s.condition), unwrap: s.unwrap, value: expr(s.value) }
      case 'return': return { op: 'return', value: expr(s.value) }
      case 'assert': return { op: 'assert', type: use(s.type), actual: expr(s.actual), expected: expr(s.expected) }
      default: throw new Error(`Cannot lower ${s.kind}`)
    }
  }
  const signature = d => ({ ...binding(d), params: d.params.map(field) })
  function endpoint(d) {
    features.add('Request')
    const props = new Map(d.properties.map(p => [p.name, p.value]))
    const parts = props.get('url').parts.filter(x => x.value !== '').map(expr)
    const url = parts.reduce((left, right) => ({ op: '+', type: 'String', left, right }))
    const map = key => props.has(key) ? expr(props.get(key)) : { op: 'map', type: stringMap, entries: [] }
    return {
      ...signature(d), method: props.get('method').name, url, query: map('query'), form: map('form'),
      headers: map('headers'), expires: expr(props.get('expires')), parse: expr(props.get('parse'))
    }
  }
  for (const d of checked) {
    const base = { kind: d.kind, name: d.name }
    switch (d.kind) {
      case 'model': ir.declarations.push({ ...base, fields: d.fields.map(field) }); break
      case 'union': case 'enum':
        ir.declarations.push({ ...base, cases: d.cases.map(c => ({ name: c.name, params: c.params.map(field) })) })
        break
      case 'const': case 'table': ir.declarations.push({ ...base, ...binding(d), value: expr(d.value) }); break
      case 'fn': ir.declarations.push({ ...base, ...signature(d), body: d.body.map(statement) }); break
      case 'extern': ir.externs.push(signature(d)); break
      case 'service': ir.declarations.push({ ...base, endpoints: d.endpoints.map(endpoint) }); break
      case 'fixture': ir.fixtures.push({ ...binding(d), value: expr(d.value) }); break
      case 'test': ir.tests.push({ name: d.name, body: d.body.map(statement) }); break
      default: throw new Error(`Cannot lower ${d.kind}`)
    }
  }
  return { ...ir, features: [...features].sort() }
}
