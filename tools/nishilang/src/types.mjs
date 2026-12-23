import { fail } from './lexer.mjs'

export const scalars = new Set(['String', 'Bool', 'Int', 'Long', 'Double'])
export const transient = new Set(['Json', 'Envelope', 'Host', 'Url'])
export const collections = new Set(['List', 'Set', 'Map'])
export const numbers = new Set(['Int', 'Long', 'Double'])
export const optional = t => t.endsWith('?')
export const bare = t => t.replace(/\?$/, '')
export const nullable = t => bare(t) + '?'
export const listOf = t => `List<${t}>`
export const stringMap = 'Map<String,String>'

// Types have canonical spellings throughout the compiler. Split only at depth zero.
export function shape(t) {
  const s = bare(t)
  const first = s.indexOf('<')
  if (first < 0) return { base: s, args: [] }
  const args = []
  let depth = 0, start = first + 1
  for (let i = start; i < s.length - 1; i++) {
    if (s[i] === '<') depth++
    if (s[i] === '>') depth--
    if (s[i] === ',' && !depth) {
      args.push(s.slice(start, i))
      start = i + 1
    }
  }
  args.push(s.slice(start, -1))
  return { base: s.slice(0, first), args }
}

export function expectType(node, actual, target) {
  if (target && actual !== target && !(optional(target) && actual === bare(target))) {
    fail(node, `Expected ${target}, got ${actual}`)
  }
  return actual
}

export function validateType(t, node, symbols, stored = false) {
  const { base, args } = shape(t)
  const arity = base === 'Map' ? 2 : collections.has(base) ? 1 : 0
  if (args.length !== arity) fail(node, `${base} takes ${arity} type arguments`)
  if (!arity && !scalars.has(base) && !transient.has(base) &&
      !['model', 'union', 'enum'].includes(symbols.get(base)?.kind)) {
    fail(node, `Unknown type '${base}'`)
  }
  if (stored && transient.has(base)) fail(node, `${base} cannot be stored in a serializable value`)
  if (base === 'Host' && ![...symbols.values()].some(d => d.kind === 'extern')) {
    fail(node, 'Host requires at least one extern fn')
  }
  if ((base === 'Map' || base === 'Set') && !scalars.has(args[0])) {
    fail(node, `${base} requires a non-optional scalar key`)
  }
  for (const arg of args) validateType(arg, node, symbols, stored)
}

export function unique(nodes, label) {
  const result = new Map()
  for (const n of nodes) {
    if (result.has(n.name)) fail(n, `Duplicate ${label} '${n.name}'`)
    result.set(n.name, n)
  }
  return result
}

export function arity(node, min, max = min) {
  if (node.args.length < min || node.args.length > max) {
    const count = min === max ? min : `${min}–${max}`
    fail(node, `Expected ${count} arguments, got ${node.args.length}`)
  }
}
