import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { lex, Diagnostic } from '../src/lexer.mjs'
import { parse } from '../src/parser.mjs'

function shape(node) {
  if (node.kind === 'ref') return node.name
  if (node.kind === 'number') return node.value
  if (node.kind === 'bool') return String(node.value)
  if (node.kind === 'binary') return `(${shape(node.left)} ${node.op} ${shape(node.right)})`
  if (node.kind === 'unary') return `(${node.op}${shape(node.arg)})`
  if (node.kind === 'choose') {
    return `(${shape(node.condition)} ? ${shape(node.yes)} : ${shape(node.no)})`
  }
  return node.kind
}

function exprShape(src) {
  return shape(parse(`const x: Bool = ${src};`, 'p.nishi')[0].value)
}

test('identifiers and JSON escapes', () => {
  const ids = lex('_a1 foo_2 model').filter(token => token.kind === 'id')
  assert.deepEqual(ids.map(token => token.value), ['_a1', 'foo_2', 'model'])
  assert.throws(() => lex('let 变量 = 1;', 'id.nishi'), error => {
    assert.ok(error instanceof Diagnostic)
    assert.equal(error.span.column, 5)
    assert.match(error.message, /Unexpected character "变"/)
    return true
  })
  const [str] = lex(String.raw`"a\n\u4e2d\/\\\"\ud83d\ude00"`, 'esc.nishi')
  assert.equal(str.value, 'a\n中/\\"😀')
  assert.equal(str.value.length, 8)
  assert.deepEqual([str.span.start, str.span.end], [0, 29])
  assert.throws(() => lex('"a\\q"', 'esc.nishi'), /Invalid JSON string escape or control character/)
})

test('raw strings and comments', () => {
  const src = 'const a: String = `line1 // not comment\n"quoted" \\n 中文`;'
  const tokens = lex(src, 'raw.nishi')
  const str = tokens.find(token => token.kind === 'string')
  assert.equal(tokens.length, 8)
  assert.equal(str.value, 'line1 // not comment\n"quoted" \\n 中文')
  assert.equal(
    src.slice(str.span.start, str.span.end),
    '`line1 // not comment\n"quoted" \\n 中文`',
  )
  const next = lex('const a: String = `x\ny`; const b: Int = 1;', 'raw.nishi')
    .find(token => token.value === 'const' && token.span.line === 2)
  assert.deepEqual([next.span.line, next.span.column], [2, 5])
  const cs = lex('let x = 1; // 中文 comment\n/* a\n b */ let y = 2;', 'c.nishi')
  assert.deepEqual(cs.map(token => token.value), [
    'let', 'x', '=', '1', ';', 'let', 'y', '=', '2', ';', '<end>',
  ])
  assert.deepEqual([cs[5].span.line, cs[5].span.column], [3, 7])
  assert.equal(lex('/* a /* b */ let z = 3;', 'c.nishi')[0].value, 'let')
})

test('raw multiline values normalize CRLF and CR to LF', () => {
  const src = 'const a: String = `a\r\nb\rc`;'
  const tokens = lex(src, 'raw.nishi')
  const str = tokens.find(token => token.kind === 'string')
  const semi = tokens.find(token => token.value === ';')
  assert.equal(str.value, 'a\nb\nc')
  assert.equal(src.slice(str.span.start, str.span.end), '`a\r\nb\rc`')
  assert.deepEqual([str.span.line, str.span.column], [1, 19])
  assert.deepEqual([semi.span.line, semi.span.column, semi.span.start], [
    3,
    3,
    src.indexOf(';'),
  ])
})

test('invalid tokens, escapes and caret diagnostics', () => {
  const invalid = [
    ['@', /Unexpected character "@"/],
    ['01', /Invalid decimal literal/],
    ['1e', /Invalid decimal literal/],
    ['"a\\q"', /Invalid JSON string escape or control character/],
    ['"abc', /Unterminated string/],
    ['`abc', /Unterminated raw string/],
    ['/* abc', /Unterminated block comment/],
  ]
  for (const [src, reason] of invalid) {
    assert.throws(() => lex(src, 'bad.nishi'), error => {
      assert.ok(error instanceof Diagnostic)
      assert.equal(error.span.file, 'bad.nishi')
      assert.equal(error.span.line, 1)
      assert.equal(error.span.column, 1)
      assert.match(error.reason, reason)
      assert.match(error.message, /^bad\.nishi:1:1: /)
      return true
    })
  }
  const zh = 'const s: String = "中文"; @'
  const zc = zh.indexOf('@') + 1
  const bad = 'fn f(x: Int): Int { let y: Int = x + ; return y; }'
  const bc = bad.indexOf(';') + 1
  assert.throws(() => lex(zh, 'zh.nishi'), error => {
    const expected = `zh.nishi:1:${zc}: Unexpected character "@"\n${zh}\n` +
      `${' '.repeat(zc - 1)}^`
    assert.equal(error.message, expected)
    return true
  })
  assert.throws(() => parse(bad, 'p.nishi'), error => {
    assert.equal(error.span.line, 1)
    assert.equal(error.span.column, bc)
    const expected = `p.nishi:1:${bc}: Expected an expression, found ';'\n${bad}\n` +
      `${' '.repeat(bc - 1)}^`
    assert.equal(error.message, expected)
    return true
  })
  assert.throws(() => lex('let x = 1;\r\n@', 'crlf.nishi'), error => {
    assert.equal(error.span.line, 2)
    assert.equal(error.span.column, 1)
    assert.equal(error.message, 'crlf.nishi:2:1: Unexpected character "@"\n@\n^')
    return true
  })
})

test('operator precedence and associativity', () => {
  assert.equal(exprShape('a ?? b ?? c'), '(a ?? (b ?? c))')
  assert.equal(exprShape('a || b && c'), '(a || (b && c))')
  assert.equal(exprShape('a || b ?? c'), '((a || b) ?? c)')
  assert.equal(exprShape('a == b < c'), '(a == (b < c))')
  assert.equal(exprShape('a < b == c'), '((a < b) == c)')
  assert.equal(exprShape('a + b - c'), '((a + b) - c)')
  assert.equal(exprShape('!a == b'), '((!a) == b)')
  assert.equal(exprShape('a ?? b ? c : d'), '((a ?? b) ? c : d)')
})

test('parenthesized lambdas and expressions', () => {
  const [one] = parse('const f: Int = apply(xs, (a) => a + 1);', 'lam.nishi')
  const lam = one.value.args[1]
  assert.equal(lam.kind, 'lambda')
  assert.deepEqual(lam.bindings.map(binding => binding.name), ['a'])
  assert.equal(shape(lam.value), '(a + 1)')
  assert.equal(lam.span.start, one.span.source.indexOf('(a)'))
  const [expr] = parse('const g: Int = apply(xs, (a + 1));', 'lam.nishi')
  const [paren] = parse('const h: Int = (a);', 'lam.nishi')
  assert.equal(expr.value.args[1].kind, 'binary')
  assert.equal(shape(expr.value.args[1]), '(a + 1)')
  assert.equal(paren.value.kind, 'ref')
  assert.equal(paren.value.name, 'a')
  const [multi] = parse('const k: Int = apply(xs, (a, b) => a + b, x => x);', 'lam.nishi')
  const bindings = multi.value.args.map(arg => arg.kind === 'lambda'
    ? arg.bindings.map(binding => binding.name)
    : arg.name)
  assert.deepEqual(bindings, ['xs', ['a', 'b'], ['x']])
})

test('nested collection parsing', () => {
  const mapSource = 'const data: Map<String, List<Int>> = {"a": [1, 2,], "b": [],};'
  const listSource = 'const grid: List<Map<String, Int?>> = [{"k": 1},];'
  const [map] = parse(mapSource, 'nested.nishi')
  const [list] = parse(listSource, 'nested.nishi')
  assert.equal(map.type, 'Map<String,List<Int>>')
  assert.deepEqual(map.value.entries.map(entry => entry.key.value), ['a', 'b'])
  assert.deepEqual(map.value.entries[0].value.items.map(item => item.value), ['1', '2'])
  assert.deepEqual(map.value.entries[1].value.items, [])
  assert.equal(list.type, 'List<Map<String,Int?>>')
  assert.equal(list.value.items[0].entries[0].value.value, '1')
})

test('match and service syntax', () => {
  const matchSource = 'fn f(r: Reply): Bool = match r { Ok(x) => x > 0, Absent => false, };'
  const [fn] = parse(matchSource, 'm.nishi')
  const match = fn.body[0].value
  assert.equal(match.kind, 'match')
  assert.equal(match.subject.name, 'r')
  assert.deepEqual(
    match.arms.map(arm => [arm.name, arm.bindings.map(binding => binding.name)]),
    [['Ok', ['x']], ['Absent', []]],
  )
  assert.equal(match.arms[0].value.op, '>')
  assert.equal(match.arms[1].value.value, false)
  const serviceSource = 'service Dorm { endpoint read(host: Host, base: String): Reply { ' +
    'method: POST; url: "{base}/rooms"; query: {"method": "read"}; ' +
    'expires: status == 302 || contains(body, "login_slogin"); ' +
    'parse: parseReply(body); } }'
  const [service] = parse(serviceSource, 's.nishi')
  const [endpoint] = service.endpoints
  assert.equal(service.kind, 'service')
  assert.equal(service.name, 'Dorm')
  assert.deepEqual(
    [endpoint.name, endpoint.params.map(param => `${param.name}:${param.type}`), endpoint.type],
    ['read', ['host:Host', 'base:String'], 'Reply'],
  )
  assert.deepEqual(endpoint.properties.map(property => property.name), [
    'method', 'url', 'query', 'expires', 'parse',
  ])
  assert.equal(endpoint.properties[3].value.op, '||')
  assert.equal(endpoint.properties[3].value.left.op, '==')
  assert.equal(endpoint.properties[4].value.kind, 'call')
})

test('half-open UTF-16 spans with Chinese', () => {
  const src = 'const s: String = "中文"; ok'
  const tokens = lex(src, 'zh.nishi')
  const str = tokens.find(token => token.kind === 'string')
  const ok = tokens.find(token => token.value === 'ok')
  assert.deepEqual(
    [str.span.start, str.span.end, str.span.line, str.span.column],
    [src.indexOf('"中文"'), src.indexOf('"中文"') + 4, 1, 19],
  )
  assert.equal(str.value, '中文')
  assert.equal(str.value.length, 2)
  assert.equal(str.span.end - str.span.start, 4)
  assert.equal(ok.span.start, src.indexOf('ok'))
  assert.equal(ok.span.column, src.indexOf('ok') + 1)
})

test('BOM and CRLF keep original half-open offsets', () => {
  const src = '\uFEFFfn f(): String = "中文";\r\nconst s: String = "值";\r\n'
  const tokens = lex(src, 'crlf.nishi')
  const cn = tokens.find(token => token.value === '中文')
  const first = tokens[0]
  assert.deepEqual(
    [first.value, first.span.start, first.span.end, first.span.line, first.span.column],
    ['fn', 1, 3, 1, 1],
  )
  assert.equal(src.slice(cn.span.start, cn.span.end), '"中文"')
  assert.deepEqual([cn.span.line, cn.span.column], [1, 18])
  const c = tokens.find(token => token.value === 'const')
  const at = src.indexOf('const')
  const zh = tokens.find(token => token.value === '值')
  assert.deepEqual(
    [c.span.start, c.span.end, c.span.line, c.span.column],
    [at, at + 5, 2, 1],
  )
  assert.deepEqual(
    [zh.span.start, zh.span.end, zh.span.line, zh.span.column],
    [src.indexOf('"值"'), src.indexOf('"值"') + 3, 2, 19],
  )
  assert.equal(tokens.at(-1).span.start, src.length)
})

test('BOM caret snippets omit BOM and keep columns', () => {
  const src = '\uFEFFconst s: String = "中文"; @'
  const at = src.indexOf('@')
  const col = at
  assert.throws(() => lex(src, 'bom.nishi'), error => {
    assert.equal(error.span.source, src)
    assert.equal(error.span.start, at)
    assert.equal(error.span.end, at + 1)
    assert.equal(error.span.line, 1)
    assert.equal(error.span.column, col)
    const expected = `bom.nishi:1:${col}: Unexpected character "@"\n` +
      `${src.slice(1)}\n${' '.repeat(col - 1)}^`
    assert.equal(error.message, expected)
    return true
  })
  const eof = lex('\uFEFF', 'bom.nishi').at(-1)
  assert.deepEqual(
    [eof.span.start, eof.span.end, eof.span.line, eof.span.column],
    [1, 1, 1, 1],
  )
  const bad = '\uFEFFfn f(): Int {\r\n  let x: Int = ;\r\n}'
  assert.throws(() => parse(bad, 'bom.nishi'), error => {
    assert.equal(error.span.source, bad)
    assert.equal(error.span.line, 2)
    assert.equal(error.span.column, 16)
    const expected = 'bom.nishi:2:16: Expected an expression, found \';\'\n' +
      '  let x: Int = ;\n               ^'
    assert.equal(error.message, expected)
    return true
  })
})

test('standalone CR line endings keep original offsets and caret', () => {
  const src = 'let a = 1;\rlet b = 2;\r\nlet c = 3;\n'
  const tokens = lex(src, 'cr.nishi')
  const lets = tokens.filter(token => token.value === 'let')
  assert.deepEqual(
    lets.map(token => [token.span.start, token.span.line, token.span.column]),
    [[0, 1, 1], [src.indexOf('let b'), 2, 1], [src.indexOf('let c'), 3, 1]],
  )
  const names = tokens.filter(token => token.value === 'b' || token.value === 'c')
  assert.deepEqual(
    names.map(token => [token.value, token.span.line, token.span.column]),
    [['b', 2, 5], ['c', 3, 5]],
  )
  const eof = tokens.at(-1)
  assert.deepEqual([eof.span.start, eof.span.line, eof.span.column], [src.length, 4, 1])
  const cs = lex('/* a\r\nb\rc */ let z = 1;', 'cr.nishi')
    .find(token => token.value === 'let')
  assert.deepEqual([cs.span.start, cs.span.line, cs.span.column], [13, 3, 6])
  const errSrc = 'let x = 1;\r@'
  assert.throws(() => lex(errSrc, 'cr.nishi'), error => {
    assert.equal(error.span.source, errSrc)
    assert.equal(error.span.start, errSrc.indexOf('@'))
    assert.equal(error.span.line, 2)
    assert.equal(error.span.column, 1)
    assert.equal(error.message, 'cr.nishi:2:1: Unexpected character "@"\n@\n^')
    return true
  })
})

test('pilot sources parse', () => {
  for (const name of ['electricity.nishi', 'classroom.nishi']) {
    const src = readFileSync(new URL(`../../../nishi-spec/${name}`, import.meta.url), 'utf8')
    const decls = parse(src, name)
    assert.ok(decls.length > 0)
    assert.ok(decls.some(decl => decl.kind === 'service'))
    const crlf = src.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n')
    const crlfDecls = parse(crlf, name)
    assert.equal(crlfDecls.length, decls.length)
    assert.ok(crlfDecls.some(decl => decl.kind === 'service'))
  }
})

test('VS Code grammar JSON and extension registration', () => {
  const dir = new URL('../vscode/', import.meta.url)
  const pkg = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8'))
  const lang = pkg.contributes.languages.find(language => language.id === 'nishi')
  const grammar = pkg.contributes.grammars.find(item => item.language === 'nishi')
  assert.ok(lang)
  assert.ok(lang.extensions.includes('.nishi'))
  assert.ok(lang.extensions.includes('.nishi.test'))
  assert.ok(grammar)
  const tm = JSON.parse(readFileSync(new URL(grammar.path, dir), 'utf8'))
  assert.equal(tm.scopeName, grammar.scopeName)
  assert.ok(Array.isArray(tm.patterns) && tm.patterns.length > 0)
})
