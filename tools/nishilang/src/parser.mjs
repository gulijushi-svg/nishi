import { lex, fail, Diagnostic } from './lexer.mjs'

const precedence = new Map([
  ['??', 1], ['||', 2], ['&&', 3], ['==', 4], ['!=', 4],
  ['<', 5], ['<=', 5], ['>', 5], ['>=', 5], ['+', 6], ['-', 6],
  ['*', 7], ['/', 7], ['%', 7]
])

// Translation limit, in the same spirit as C compilers: hostile nesting becomes
// a diagnostic instead of exhausting the JavaScript call stack.
export const NESTING_LIMIT = 256

export function cloneAst(node) {
  if (node === null || typeof node !== 'object') return node
  if (Array.isArray(node)) return node.map(cloneAst)
  const copy = {}
  for (const key of Object.keys(node)) {
    copy[key] = key === 'span' ? node.span : cloneAst(node[key])
  }
  return copy
}

function origin(source, file) {
  return { file, source, start: 0, end: Math.min(1, source.length), line: 1, column: 1 }
}

function checkNesting(node, depth = 0) {
  if (node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) checkNesting(item, depth)
    return
  }
  const next = node.kind || node.op ? depth + 1 : depth
  if (next > NESTING_LIMIT) fail(node.span ?? node, `Nesting exceeds ${NESTING_LIMIT}`)
  for (const key of Object.keys(node)) {
    if (key !== 'span') checkNesting(node[key], next)
  }
}

export function parse(source, file) {
  try {
    const declarations = parseTokens(lex(source, file))
    checkNesting(declarations)
    return declarations
  } catch (error) {
    if (error instanceof Diagnostic) throw error
    if (error instanceof RangeError) fail(origin(source, file), `Nesting exceeds ${NESTING_LIMIT}`)
    throw error
  }
}

export function parseTokens(tokens) {
  let index = 0
  const peek = (n = 0) => tokens[index + n]
  const at = value => ['id', 'op'].includes(peek().kind) && peek().value === value
  const take = () => tokens[index++]
  const eat = value => at(value) && take()
  const expected = description => fail(peek(), `Expected ${description}, found '${peek().value}'`)
  const need = value => eat(value) || expected(`'${value}'`)
  const token = (kind, label) => peek().kind === kind ? take() : expected(label)
  const name = () => {
    const { value, span } = token('id', 'an identifier')
    return { name: value, span }
  }
  function list(end, read, required = false) {
    const result = []
    if (!required && eat(end)) return result
    do { result.push(read()) } while (eat(',') && !at(end))
    need(end)
    return result
  }
  function type() {
    let t = name().name
    if (eat('<')) {
      const args = [type()]
      while (eat(',')) args.push(type())
      // Whitespace is optional between a closing generic and '='.
      if (at('>=')) {
        const { span } = peek()
        tokens[index] = { kind: 'op', value: '=', span: { ...span, start: span.start + 1, column: span.column + 1 } }
      } else need('>')
      t += '<' + args.join(',') + '>'
    }
    return t + (eat('?') ? '?' : '')
  }
  function field(computed = false) {
    const id = name()
    need(':')
    const t = type()
    const getter = computed && !!eat('=>')
    const value = getter || eat('=') ? expr() : null
    return { ...id, type: t, getter, value }
  }
  function params() {
    need('(')
    return list(')', () => field())
  }
  function signature() {
    const id = name()
    const args = params()
    need(':')
    return { ...id, params: args, type: type() }
  }
  function pair() {
    const key = expr()
    need(':')
    return { key, value: expr() }
  }
  function arm() {
    const id = name()
    const bindings = eat('(') ? list(')', name, true) : []
    need('=>')
    return { ...id, bindings, value: expr() }
  }
  function argument() {
    const { span } = peek()
    if (peek().kind === 'id' && peek(1).value === '=>') {
      const binding = name()
      need('=>')
      return { kind: 'lambda', span, bindings: [binding], value: expr() }
    }
    if (at('(') && peek(1).kind === 'id' && (peek(2).value === ',' || (peek(2).value === ')' && peek(3)?.value === '=>'))) {
      take()
      const bindings = list(')', name, true)
      need('=>')
      return { kind: 'lambda', span, bindings, value: expr() }
    }
    return expr()
  }
  function primary() {
    const { kind, span, value } = peek()
    if (eat('(')) {
      const x = expr()
      need(')')
      return x
    }
    if (eat('[')) return { kind: 'list', span, items: list(']', () => expr()) }
    if (eat('{')) return { kind: 'map', span, entries: list('}', pair) }
    if (eat('match')) {
      const subject = expr()
      need('{')
      return { kind: 'match', span, subject, arms: list('}', arm, true) }
    }
    if (kind === 'string' || kind === 'number') {
      take()
      return { kind, span, value }
    }
    if (eat('true') || eat('false')) return { kind: 'bool', span, value: value === 'true' }
    if (eat('null')) return { kind: 'null', span }
    if (kind === 'id') return { kind: 'ref', ...name() }
    expected('an expression')
  }
  function unary() {
    const op = eat('!') || eat('-')
    if (op) {
      const arg = unary()
      if (op.value === '-' && arg.kind === 'number' && !arg.value.startsWith('-')) {
        return { ...arg, span: op.span, value: '-' + arg.value }
      }
      return { kind: 'unary', span: op.span, op: op.value, arg }
    }
    let x = primary()
    for (;;) {
      if (eat('.')) x = { kind: 'member', object: x, ...name() }
      else if (eat('(')) x = { kind: 'call', span: x.span, callee: x, args: list(')', argument) }
      else return x
    }
  }
  function expr(min = 0) {
    let left = unary()
    while (peek().kind === 'op' && (precedence.get(peek().value) ?? -1) >= min) {
      const { value: op, span } = take()
      const right = expr(precedence.get(op) + (op === '??' ? 0 : 1))
      left = { kind: 'binary', span, op, left, right }
    }
    if (min === 0 && eat('?')) {
      const yes = expr()
      need(':')
      return { kind: 'choose', span: left.span, condition: left, yes, no: expr() }
    }
    return left
  }
  function local() {
    const id = name()
    const t = eat(':') ? type() : null
    need('=')
    const value = expr()
    need(';')
    return { kind: 'let', ...id, type: t, value }
  }
  function block() {
    const body = []
    const short = eat('=')
    if (!short) {
      need('{')
      while (!at('return')) {
        if (eat('let')) body.push(local())
        else if (eat('if')) {
          const condition = expr()
          need('return')
          body.push({ kind: 'guard', span: condition.span, condition, value: expr() })
          need(';')
        } else expected("'let', 'if' or a final 'return'")
      }
      need('return')
    }
    const value = expr()
    body.push({ kind: 'return', span: value.span, value })
    need(';')
    if (!short) need('}')
    return body
  }
  function endpoint() {
    need('endpoint')
    const decl = signature()
    need('{')
    const properties = []
    while (!eat('}')) {
      const id = name()
      need(':')
      properties.push({ ...id, value: expr() })
      need(';')
    }
    return { kind: 'endpoint', ...decl, properties }
  }
  function test() {
    const { value: title, span } = token('string', 'a quoted test name')
    const body = []
    need('{')
    while (!eat('}')) {
      if (eat('let')) body.push(local())
      else {
        const actual = expr()
        need('=>')
        body.push({ kind: 'assert', span: actual.span, actual, expected: expr() })
        need(';')
      }
    }
    return { kind: 'test', name: title, span, body }
  }
  function declaration() {
    const { value: kind } = token('id', 'a declaration')
    switch (kind) {
      case 'model': case 'enum': case 'union': {
        const id = name()
        need('{')
        if (kind === 'model') return { kind, ...id, fields: list('}', () => field(true), true) }
        const cases = list('}', () => ({
          ...name(), params: kind === 'union' && at('(') ? params() : []
        }), true)
        return { kind, ...id, cases }
      }
      case 'const': case 'table': {
        const id = name()
        need(':')
        const t = type()
        need('=')
        const value = expr()
        need(';')
        return { kind, ...id, type: t, value }
      }
      case 'extern': {
        need('fn')
        const decl = signature()
        need(';')
        return { kind, ...decl }
      }
      case 'fn': return { kind, ...signature(), body: block() }
      case 'service': {
        const id = name()
        const endpoints = []
        need('{')
        do { endpoints.push(endpoint()) } while (!eat('}'))
        return { kind, ...id, endpoints }
      }
      case 'fixture': {
        const id = name()
        need('=')
        const value = token('string', 'a fixture string')
        need(';')
        return { kind, ...id, type: 'String', value }
      }
      case 'test': return test()
      default: fail(tokens[index - 1], `Unknown declaration '${kind}'`)
    }
  }
  let depth = 0
  function enter() {
    if (++depth > NESTING_LIMIT) fail(peek(), `Nesting exceeds ${NESTING_LIMIT}`)
  }
  function leave() { depth-- }
  const rawType = type
  const rawUnary = unary
  const rawExpr = expr
  type = function typed() {
    enter()
    try { return rawType() } finally { leave() }
  }
  unary = function negated() {
    const prefix = at('!') || at('-')
    if (prefix) enter()
    try { return rawUnary() } finally { if (prefix) leave() }
  }
  expr = function nested(min = 0) {
    enter()
    try { return rawExpr(min) } finally { leave() }
  }
  const declarations = []
  while (peek().kind !== 'eof') declarations.push(declaration())
  return declarations
}
