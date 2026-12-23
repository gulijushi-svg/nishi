import test from 'node:test'
import assert from 'node:assert/strict'
import { Diagnostic } from '../src/lexer.mjs'
import { parse } from '../src/parser.mjs'
import { typecheck } from '../src/typechecker.mjs'
import { compile, generate } from '../src/compiler.mjs'

function rejects(source, pattern, tests = '') {
  assert.throws(() => compile('sample', source, tests), error => {
    assert.ok(error instanceof Diagnostic, error.stack)
    assert.match(error.reason, pattern)
    assert.match(error.message, /^sample\.nishi(?:\.test)?:\d+:\d+:.+\n[^\n]*\n[ \t]*\^+/)
    return true
  })
}

test('types, fields, defaults and references are resolved before emission', () => {
  rejects('model Room { id: Strng }', /Unknown type 'Strng'/)
  rejects('model Room { id: Int = "42" }', /Expected Int, got String/)
  rejects('model A { bad: Map<String, List<A>, String> }', /takes 2/)
  rejects('model A { bad: Set<List<String>> }', /scalar key/)
  rejects('model A { x: Int, x: Bool }', /Duplicate field/)
  rejects('model A { a: B } model B { b: A? }', /Recursive value layout/)
  rejects('model A { row: List<Json> }', /cannot be stored/)
  rejects('model X { a: Int = 1, b: Bool }', /after a default/)
  rejects('fn go(a: Int): Bool = a.isReady;', /No field/)
  rejects('fn go(a: Int): Bool = missing;', /Unresolved value/)
  rejects('fn go(): Bool = missing();', /Unresolved function/)
  rejects('fn go(): Int = "not an Int";', /Expected Int, got String/)
  rejects('fn go(): Int = 2147483648;', /out of range/)
  rejects('fn go(): Long = 9007199254740992;', /out of range/)
  rejects('fn go(): Double = 1e999;', /out of range/)
  rejects('fn go(): Bool = matches("hi", "[");', /Invalid regular expression/)
  rejects('const bad: String = trim("dynamic");', /constant value/)
})

test('collection keys, callback types and arities are checked recursively', () => {
  rejects('table t: Map<Int, String> = {1: "A", 1: "B"};', /Duplicate map key/)
  rejects('table t: String = "A";', /requires a literal Map/)
  rejects('fn f(): List<Int> = [1, false];', /Expected Int, got Bool/)
  rejects('fn f(): Int = mask([1], 31);', /between 1 and 30/)
  rejects('fn f(): Long = mask(["1"], 16);', /Int positions/)
  rejects('fn f(): Bool = contains(["a"], 1);', /Expected String/)
  rejects('fn f(): List<Int> = filter([1], x => x);', /Expected Bool/)
  rejects('fn f(): List<Int> = sort([1], a => a);', /lambda with 2/)
  rejects('fn f(): List<Int> = compactMap([1], a => a);', /optional result/)
  rejects('fn f(): String = firstText(null, [1]);', /Expected String/)
})

test('optionals narrow only after early returns', () => {
  rejects('fn id(x: String?): String = x;', /Expected String, got String\?/)
  rejects('fn id(x: String): String = x ?? "";', /must be optional/)
  rejects('fn id(): Int = null;', /optional type/)
  rejects('model A { id: String } fn id(a: A?): String = a.id;', /Unwrap/)
  const mod = compile('sample', 'model A { id: String } fn id(a: A?): String { if a == null return ""; return a.id; }')
  const [guard, result] = mod.declarations[1].body
  assert.equal(guard.unwrap, 'a')
  assert.equal(result.value.object.type, 'A')
})

test('closed unions require exact payloads and an exhaustive match', () => {
  const decl = 'union Reply { Yes(id: Int), No } fn score(r: Reply): Int = match r '
  rejects(decl + '{ Yes(n) => n };', /Non-exhaustive.*No/)
  rejects(decl + '{ Yes(n) => n, No => 0, No => 1 };', /Duplicate match arm/)
  rejects(decl + '{ Yes(n) => n, Other => 0 };', /Unknown case/)
  rejects(decl + '{ Yes => 1, No => 0 };', /1 payload bindings/)
  rejects(decl + '{ Yes(n) => true, No => 0 };', /Expected Int/)
  rejects('union Reply { No } fn bad(): Reply = Reply.No();', /without parentheses/)
  const ir = compile('sample', decl + '{ Yes(n) => n, No => 0 };')
  assert.equal(ir.declarations[1].body[0].value.arms[0].bindings[0].field, 'id')
})

test('only typed host calls can cross the native boundary', () => {
  const ext = 'extern fn sign(id: String): String; '
  rejects('extern fn sign(id: String = ""): String;', /default arguments/)
  rejects('extern fn sign(id: String, id: Int): String;', /Duplicate parameter/)
  rejects('extern fn sign(id: Tyop): String;', /Unknown type/)
  rejects('fn f(h: Host): String = h.sign("x");', /requires at least one extern/)
  rejects(ext + 'fn f(): String = sign("x");', /through a Host/)
  rejects(ext + 'fn f(h: Host): String = h.other("x");', /Undeclared extern/)
  rejects(ext + 'fn f(h: Host): String = h.sign(1);', /Expected String, got Int/)
  rejects(ext + 'fn f(h: Host): String = h.sign();', /Expected 1 arguments/)
  const ir = compile('sample', ext + 'fn f(h: Host): String = h.sign("x");')
  assert.equal(ir.declarations[0].body[0].value.dispatch, 'host')
  const sources = [...generate(ir).values()].join('\n')
  assert.match(sources, /interface Host/)
  assert.match(sources, /protocol NishiSampleHost: Sendable/)
  assert.match(sources, /sign\(id: string\): string/)
})

test('endpoint builders validate URL placeholders, transport fields and response types', () => {
  const endpoint = 'service S { endpoint read(base: String): Int { method: GET; url: "{base}/"; expires: status == 302; parse: 1; } }'
  rejects(endpoint.replace('GET', 'TRACE'), /HTTP method/)
  rejects(endpoint.replace('{base}', '{missing}'), /URL placeholder/)
  rejects(endpoint.replace('GET;', 'GET; form: {};'), /cannot send a form/)
  rejects(endpoint.replace('GET;', 'GET; headers: {"A": 1};'), /Expected String/)
  rejects(endpoint.replace('status == 302', 'body'), /Expected Bool/)
  rejects(endpoint.replace('parse: 1;', 'parse: body;'), /Expected Int/)
  rejects(endpoint.replace('parse: 1;', 'parse: status;'), /Unresolved value/)
  rejects(endpoint.replace('parse: 1;', ''), /Missing endpoint key/)
  const ep = compile('sample', endpoint).declarations[0].endpoints[0]
  assert.equal(ep.url.op, '+')
  assert.equal(ep.expires.type, 'Bool')
  assert.equal(ep.form.type, 'Map<String,String>')
  assert.equal(ep.parse.type, 'Int')
})

test('fixtures have test-only scope and assertions compare like values', () => {
  rejects('fn f(): String = demo;', /Unresolved value/, 'fixture demo = "x";')
  rejects('', /Only fixture and test/, 'const key: Int = 1;')
  rejects('', /Expected Int/, 'test "oops" { 1 => "A"; }')
  rejects('', /assertion/, 'test "no assertions" {}')
})

test('lowering keeps typed operations and leaves the parser tree reusable', () => {
  const source = 'fn inc(xs: List<Int>): List<Int> = map(xs, n => n + 1);'
  const ast = parse(source)
  const checked = typecheck(ast)
  assert.equal(ast[0].body[0].value.type, undefined)
  assert.equal(checked[0].body[0].value.type, 'List<Int>')
  const ir = compile('sample', source)
  const call = ir.declarations[0].body[0].value
  assert.equal(call.op, 'call')
  assert.equal(call.dispatch, 'builtin')
  assert.equal(call.name, 'map')
  assert.deepEqual(call.args[1].params, [{ name: 'n', type: 'Int' }])
  assert.equal(call.args[1].value.op, '+')
  assert.equal(call.args[1].value.left.type, 'Int')
  assert.doesNotMatch(JSON.stringify(ir), /"span"|"callee"|sample\.nishi/)
})

test('module names, native declaration collisions and constant regex errors are diagnosed', () => {
  for (const name of ['when', '../other']) {
    assert.throws(() => compile(name, 'fn f(): Int = 1;'), error => {
      assert.ok(error instanceof Diagnostic, error.stack)
      assert.match(error.reason, /Invalid module name/)
      assert.match(error.message, new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.nishi:1:1: Invalid module name`))
      return true
    })
  }
  rejects('fn function(): Int = 0;', /Reserved name/)
  rejects('model A { _nsHidden: Int }', /Reserved name/)
  rejects('union R { Foo, foo }', /Duplicate native case/)
  rejects('union R { String }', /hide a type/)
  rejects('union R { Gone } model RGone { id: String }', /Native declaration collision/)
  rejects('enum Flag { On } model FlagCases { id: String }', /Native declaration collision/)
  rejects('union R { Ok(kind: Int) }', /discriminant/)
  rejects('const broken: String = "["; fn testIt(x: String): Bool = matches(x, broken);',
    /Invalid regular expression/)
  rejects('const label: String = "\\uD800";', /Unpaired surrogate/)
})

test('numeric width flows from signatures, operands and typed collection elements', () => {
  const { declarations } = compile('width', `
    fn advance(ms: Long): Long = ms + 1;
    fn elapsed(ms: Long): Bool = 2147483649 < ms;
    fn total(kwh: Double): Double = 3 + kwh;
    const periods: List<Long> = [0, 2147483648, 9007199254740991];
  `)
  assert.equal(declarations[0].body[0].value.right.type, 'Long')
  assert.equal(declarations[1].body[0].value.left.type, 'Long')
  assert.equal(declarations[2].body[0].value.left.type, 'Double')
  assert.ok(declarations[3].value.items.every(x => x.type === 'Long'))
  rejects('fn f(a: Int, b: Long): Long = a + b;', /Expected Long, got Int/)
  rejects('fn f(a: Int): String = a + "kwh";', /Expected Int/)
})

test('coalescing a missing result is lazy and JSON null stays distinct from absence', () => {
  const ir = compile('options', `
    fn label(s: String?): String? = s ?? null;
    fn payload(s: String): Json? = unwrapJson(s, 2) ?? objectJson("{}");
  `)
  assert.equal(ir.declarations[0].body[0].value.op, 'read')
  const ts = [...generate(ir)].find(([p]) => p.endsWith('.ts'))[1]
  assert.match(ts, /_nsCoalesceJson\(_nsUnwrapJson\(s, 2\), \(\): Json \| undefined => _nsObjectJson/)
  assert.match(ts, /value === undefined \? fallback\(\) : value/)
})
