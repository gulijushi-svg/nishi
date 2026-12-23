// Offsets are half-open UTF-16 spans, the same units used by VS Code.
export class Diagnostic extends Error {
  constructor(span, reason) {
    const { file, source, start, end, line, column } = span
    const row = source.slice(start - column + 1).split(/\r\n|\r|\n/, 1)[0]
    const pad = row.slice(0, column - 1).replace(/[^\t]/g, ' ')
    const width = Math.max(1, Math.min(end - start, row.length - column + 1))
    super(`${file}:${line}:${column}: ${reason}\n${row}\n${pad}${'^'.repeat(width)}`)
    this.name = 'Diagnostic'
    this.span = span
    this.reason = reason
  }
}

export function fail(node, reason) {
  throw new Diagnostic(node.span ?? node, reason)
}

const two = new Set(['=>', '==', '!=', '<=', '>=', '&&', '||', '??'])
const ident = /[A-Za-z_]\w*/y
const numeric = /(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?/y
// C translation-phase whitespace: space, tab, LF, VT, FF, CR. Other Unicode
// spaces and a mid-file U+FEFF are ordinary characters, not separators.
const whitespace = new Set([' ', '\t', '\n', '\r', '\u000b', '\u000c'])

export function lex(input, file = '<input>') {
  const source = input
  const tokens = []
  let pos = source.startsWith('\uFEFF') ? 1 : 0
  let line = 1, lineStart = pos
  function advance(end) {
    while (pos < end) {
      const c = source[pos++]
      if (c === '\r' && source[pos] === '\n') pos++
      if (c === '\n' || c === '\r') {
        line++
        lineStart = pos
      }
    }
  }
  function location() {
    return { file, source, start: pos, end: pos + 1, line, column: pos - lineStart + 1 }
  }
  while (pos < source.length) {
    const c = source[pos]
    if (whitespace.has(c)) {
      advance(pos + (c === '\r' && source[pos + 1] === '\n' ? 2 : 1))
      continue
    }
    if (source.startsWith('//', pos)) {
      let end = pos + 2
      while (end < source.length && source[end] !== '\n' && source[end] !== '\r') end++
      advance(end)
      continue
    }
    const span = location()
    if (source.startsWith('/*', pos)) {
      const end = source.indexOf('*/', pos + 2)
      if (end < 0) fail(span, 'Unterminated block comment')
      advance(end + 2)
      continue
    }
    function push(kind, end, value = source.slice(pos, end)) {
      tokens.push({ kind, value, span: { ...span, end } })
      advance(end)
    }
    if (c === '`') {
      const end = source.indexOf('`', pos + 1)
      if (end < 0) fail(span, 'Unterminated raw string')
      push('string', end + 1, source.slice(pos + 1, end).replace(/\r\n?/g, '\n'))
    } else if (c === '"') {
      let i = pos + 1
      for (; i < source.length && source[i] !== '"'; i++) {
        if (source[i] === '\n' || source[i] === '\r') fail(span, 'Unterminated string')
        if (source[i] === '\\') {
          i++
          if (i >= source.length || source[i] === '\n' || source[i] === '\r') fail(span, 'Unterminated string')
        }
      }
      if (i >= source.length) fail(span, 'Unterminated string')
      let value
      try { value = JSON.parse(source.slice(pos, i + 1)) }
      catch { fail({ ...span, end: i + 1 }, 'Invalid JSON string escape or control character') }
      if (!value.isWellFormed()) fail({ ...span, end: i + 1 }, 'Unpaired surrogate in string')
      push('string', i + 1, value)
    } else if (/[A-Za-z_]/.test(c)) {
      ident.lastIndex = pos
      ident.exec(source)
      push('id', ident.lastIndex)
    } else if (/\d/.test(c)) {
      numeric.lastIndex = pos
      numeric.exec(source)
      const end = numeric.lastIndex
      if (/[0-9A-Za-z_]/.test(source[end] ?? '')) fail(span, 'Invalid decimal literal')
      push('number', end)
    } else if (two.has(source.slice(pos, pos + 2))) {
      push('op', pos + 2)
    } else if ('(){}[]<>.,:;?!+-*/%='.includes(c)) {
      push('op', pos + 1)
    } else {
      fail(span, `Unexpected character ${JSON.stringify(c)}`)
    }
  }
  tokens.push({ kind: 'eof', value: '<end>', span: { ...location(), end: pos } })
  return tokens
}
