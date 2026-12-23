import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Diagnostic, lex } from '../src/lexer.mjs'
import { parse, NESTING_LIMIT } from '../src/parser.mjs'
import { compile, generate, publish } from '../src/compiler.mjs'

function rejects(source, pattern, name = 'sample') {
  assert.throws(() => compile(name, source), error => {
    assert.ok(error instanceof Diagnostic, error.stack)
    assert.match(error.reason, pattern)
    assert.match(error.message, /^.+\.nishi(?:\.test)?:\d+:\d+:.+\n[^\n]*\n[ \t]*\^+/)
    return true
  })
}

test('C whitespace is accepted and other Unicode spaces are rejected', () => {
  const ok = 'fn f(): Int =\u000b1;\u000cfn g(): Int = 2;'
  assert.equal(parse(ok, 'ws.nishi').length, 2)
  for (const [label, ch] of [['nbsp', '\u00a0'], ['line separator', '\u2028'], ['bom', '\ufeff']]) {
    const src = `fn f(): Int = 1;${ch}fn g(): Int = 2;`
    assert.throws(() => lex(src, 'ws.nishi'), error => {
      assert.ok(error instanceof Diagnostic, label)
      assert.match(error.reason, /Unexpected character/)
      assert.equal(error.span.line, 1)
      return true
    })
  }
  const leading = parse('\uFEFFfn f(): Int = 1;', 'ws.nishi')
  assert.equal(leading[0].name, 'f')
})

test('deep nesting is a diagnostic rather than a RangeError', () => {
  const parens = 'fn f(): Int = ' + '('.repeat(NESTING_LIMIT + 8) + '1' + ')'.repeat(NESTING_LIMIT + 8) + ';'
  rejects(parens, /Nesting exceeds/)
  const plus = 'fn f(): Int = ' + Array(NESTING_LIMIT + 8).fill('1').join('+') + ';'
  rejects(plus, /Nesting exceeds/)
  const unary = 'fn f(): Int = ' + '-'.repeat(NESTING_LIMIT + 8) + '1;'
  rejects(unary, /Nesting exceeds/)
  const ok = 'fn f(): Int = ' + '('.repeat(32) + '1' + ')'.repeat(32) + ';'
  assert.equal(compile('sample', ok).declarations[0].name, 'f')
})

test('many declarations compile without quadratic source copies', () => {
  let source = ''
  for (let i = 0; i < 2500; i++) source += `const c${i}: Int = ${i % 100};\n`
  const before = process.memoryUsage().heapUsed
  const ir = compile('bulk', source)
  const delta = process.memoryUsage().heapUsed - before
  assert.equal(ir.declarations.length, 2500)
  assert.ok(delta < 120 * 1024 * 1024, `heap grew by ${Math.round(delta / 1024 / 1024)}MB`)
})

test('portable Int arithmetic, division by zero and literal regex replacement', t => {
  const src = `
    fn add(a: Int, b: Int): Int = a + b;
    fn mul(a: Int, b: Int): Int = a * b;
    fn div(a: Int, b: Int): Int = a / b;
    fn rem(a: Int, b: Int): Int = a % b;
    fn neg(a: Int): Int = -a;
    fn ldiv(a: Long, b: Long): Long = a / b;
    fn dollar(): String = replaceRegex("a1", "(\\\\d)", "[$]");
    fn dollars(): String = replaceRegex("a1b", "(\\\\d)", "[$&]");
    fn once(): String = replaceFirstRegex("a1b2", "(\\\\d)", "<$&>");
    fn seats(raw: String): Int = intField(objectJson(raw), "zws") ?? 0;
    test "edges" {
      add(2147483647, 1) => -2147483648;
      mul(65536, 65536) => 0;
      neg(-2147483648) => -2147483648;
      div(7, 2) => 3;
      div(-7, 2) => -3;
      div(1, 0) => 0;
      div(-1, 0) => 0;
      div(0, 0) => 0;
      rem(1, 0) => 0;
      div(-2147483648, -1) => -2147483648;
      rem(-2147483648, -1) => 0;
      ldiv(7, 0) => 0;
      dollar() => "a[$]";
      dollars() => "a[$&]b";
      once() => "a<\$&>b2";
      seats(\`{"zws":2147483648}\`) => -2147483648;
      seats(\`{"zws":"2147483648"}\`) => 2147483647;
      seats(\`{"zws":"-Infinity"}\`) => -2147483648;
      seats(\`{"zws":"NaN"}\`) => 0;
      seats(\`{"zws":60.9}\`) => 60;
    }
  `
  const ir = compile('edges', src)
  const outputs = generate(ir)
  const ts = [...outputs].find(([path]) => path.endsWith('.ts'))[1]
  const kt = [...outputs].find(([path]) => path.endsWith('.kt') && !path.includes('/test/'))[1]
  const swift = [...outputs].find(([path]) => path.endsWith('.swift') && !path.includes('Tests'))[1]
  assert.match(ts, /split\('\$'\)\.join\('\$\$'\)/)
  assert.doesNotMatch(ts, /join\('\$\$\$\$'\)/)
  assert.match(ts, /Math\.imul/)
  assert.match(kt, /_nsDiv\(/)
  assert.match(swift, /&\+/)
  const root = mkdtempSync(join(tmpdir(), 'nishic-edges-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'nishi-spec'))
  publish(outputs, root)
  const run = spawnSync(process.execPath, [join(root, 'harmony/tests/generated/NishiEdges.test.mjs')],
    { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})
