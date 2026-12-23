import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { compile, generate, project, publish, repo } from '../src/compiler.mjs'
import { header } from '../src/codegen/shared.mjs'
import { verifyArk, verifySource } from '../src/verify.mjs'

const sample = readFileSync(new URL('fixtures/badge.nishi', import.meta.url), 'utf8')
const cli = join(repo, 'tools/nishilang/bin/nishic.mjs')
function scratch(t) {
  const path = mkdtempSync(join(tmpdir(), 'nishic-spec-'))
  t.after(() => rmSync(path, { recursive: true, force: true }))
  mkdirSync(join(path, 'nishi-spec'))
  writeFileSync(join(path, 'nishi-spec/badge.nishi'), sample)
  return path
}

test('a third module matches reviewed snapshots for all native APIs and tests', () => {
  const outputs = generate(compile('badge', sample))
  assert.equal(outputs.size, 6)
  assert.ok(outputs.has('app/src/main/java/com/fengkao/timetable/generated/badge/NishiBadge.kt'))
  assert.ok(outputs.has('app/src/test/java/com/fengkao/timetable/generated/badge/NishiBadgeTest.kt'))
  for (const [path, code] of outputs) {
    const snap = new URL('snapshots/' + basename(path) + '.snap', import.meta.url)
    assert.equal(code, readFileSync(snap, 'utf8').replaceAll('\r\n', '\n'), path)
    assert.ok(code.startsWith(header + '\n'))
    assert.doesNotMatch(code, /peelBody|naturalCompare|JSONObject|android\./)
  }
})

test('results come from source declarations and depend only on used helpers', () => {
  const changed = generate(compile('other', sample.replaceAll('Badge', 'Ticket').replaceAll('西', '南')))
  const text = [...changed.values()].join('\n')
  assert.match(text, /data class Ticket/)
  assert.match(text, /struct Ticket/)
  assert.match(text, /export class Ticket/)
  assert.doesNotMatch(text, /Badge|西/)
  assert.match(text, /南/)
  const tiny = [...generate(compile('tiny', 'fn label(s: String): String = lower(s);')).values()]
  assert.equal(tiny.length, 3)
  for (const code of tiny) {
    assert.doesNotMatch(code, /Request|Host|Envelope|_ns|JSON/)
    assert.ok(code.length < 400)
  }
})

test('build is byte reproducible on disk and inline Node contracts execute', t => {
  const root = scratch(t)
  const build = () => spawnSync(process.execPath, [cli, 'build', '--root', root], { encoding: 'utf8', windowsHide: true })
  const first = build()
  assert.equal(first.status, 0, first.stderr)
  const { outputs } = project(root)
  const bytes = () => [...outputs.keys()].map(name => readFileSync(join(root, name)))
  const before = bytes()
  writeFileSync(join(root, 'nishi-spec/badge.nishi'), sample.replace(/\r?\n/g, '\r\n'))
  const second = build()
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /0 written/)
  assert.deepEqual(bytes(), before)
  const run = spawnSync(process.execPath, [join(root, 'harmony/tests/generated/NishiBadge.test.mjs')],
    { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})

test('check is read-only and diagnostics identify bad code in test companions', t => {
  const root = scratch(t)
  const path = join(root, 'nishi-spec/badge.nishi.test')
  writeFileSync(path, 'test "bad" {\n  missing(1) => "x";\n}')
  const run = spawnSync(process.execPath, [cli, 'check', '--root', root], { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /badge\.nishi\.test:2:3: Unresolved function 'missing'/)
  assert.match(run.stderr, /\n  \^+/)
  assert.throws(() => readFileSync(join(root, 'harmony/entry/src/main/ets/generated/NishiBadge.ts')), /ENOENT/)
})

test('publishing preflights every path and never overwrites handwritten code', t => {
  const root = scratch(t)
  const { outputs } = project(root)
  assert.equal(publish(outputs, root), 6)
  const files = [...outputs.keys()].map(path => join(root, path))
  writeFileSync(files[0], header + '\n// stale\n')
  assert.throws(() => publish(outputs, root, true), /Stale/)
  writeFileSync(files.at(-1), 'handwritten\n')
  assert.throws(() => publish(outputs, root), /unmarked/)
  assert.equal(readFileSync(files[0], 'utf8'), header + '\n// stale\n')
  assert.equal(readFileSync(files.at(-1), 'utf8'), 'handwritten\n')
})

test('ArkTS guard detects forbidden syntax and ignores quoted wire data', () => {
  for (const input of [
    'function f(x: any): void {}', 'const x: unknown = JSON.parse(a)',
    'const x: Item = {id: 0}', 'return {}', 'consume({})', 'const x = new Entry()',
    'class Foo { readonly key = 4 }', 'const x: Array<Item> = [{id: 0}]',
    'function missing(a, b: number): number { return 1 }', 'function implicit(a: string) { return a }',
    'export interface Host { read(value): string }', 'class Item { constructor(key) {} }',
    'items.filter((row: Item) => true)', 'items.filter((row): boolean => true)'
  ]) assert.throws(() => verifyArk(input), /generated\.ts:1:/)
  assert.doesNotThrow(() => verifyArk('const msg: string = "any unknown {bad: 0}" // any'))
})

test('every checked-in pilot artifact is current and the IR has no platform imports', () => {
  const { modules, outputs } = project()
  for (const pilot of ['classroom', 'electricity']) {
    const ir = modules.find(m => m.name === pilot)
    assert.ok(ir?.tests.length, pilot)
    assert.equal(generate(ir).size, 6)
  }
  assert.equal(outputs.size, modules.reduce((count, m) => count + (m.tests.length ? 6 : 3), 0))
  assert.equal(publish(outputs, repo, true), 0)
  for (const ir of modules) {
    assert.doesNotMatch(JSON.stringify(ir), /android\.|import Foundation|node:test|kotlinx\./)
    assert.deepEqual(generate(ir), generate(structuredClone(ir)))
  }
})

test('stale companions and removed outputs fail preflight without deleting files', t => {
  const root = scratch(t)
  const input = join(root, 'nishi-spec/badge.nishi')
  writeFileSync(input + '.test', 'test "extra" { campus(1) => "西"; }')
  const { outputs } = project(root)
  publish(outputs, root)
  const testPath = join(root, 'harmony/tests/generated/NishiBadge.test.mjs')
  const bytes = readFileSync(testPath)
  writeFileSync(input, 'fn identity(s: String): String = s;')
  rmSync(input + '.test')
  const changed = project(root)
  assert.throws(() => publish(changed.outputs, root, true), /Orphan generated files/)
  assert.throws(() => publish(changed.outputs, root), /NishiBadgeTests\.swift/)
  assert.throws(() => publish(changed.outputs, root), /app\/src\/test\/java\/com\/fengkao\/timetable\/generated\/badge\/NishiBadgeTest\.kt/)
  assert.deepEqual(readFileSync(testPath), bytes)
  const staleMainDir = join(root, 'app/src/main/java/com/fengkao/timetable/generated/removed')
  mkdirSync(staleMainDir, { recursive: true })
  writeFileSync(join(staleMainDir, 'NishiRemoved.kt'), header + '\npackage com.fengkao.timetable.generated.removed\n')
  assert.throws(() => publish(outputs, root, true), /app\/src\/main\/java\/com\/fengkao\/timetable\/generated\/removed\/NishiRemoved\.kt/)
  rmSync(staleMainDir, { recursive: true, force: true })
  writeFileSync(input + '.test', 'test "extra" { identity("a") => "a"; }')
  rmSync(input)
  assert.throws(() => project(root), /Orphan test file/)
  rmSync(input + '.test')
  assert.throws(() => project(root), /No .nishi modules/)
})

test('Swift and Kotlin imports and native value conformances are guarded', () => {
  const swift = text => verifySource('Sources/Value.swift', header + '\nimport Foundation\n' + text + '\n')
  assert.throws(() => swift('    public struct Item { }'), /lacks conformances/)
  assert.throws(() => swift('    public enum State: Codable, Equatable { }'), /lacks conformances/)
  assert.throws(() => swift('import SwiftUI'), /unexpected Swift imports/)
  assert.throws(() => verifySource('model.kt', header + '\nimport android.os.Bundle\n'), /Android import/)
  assert.throws(() => verifySource('model.kt', header + '\r\n'), /line endings/)
})

test('the examples in the specification form a complete executable module', t => {
  const guide = readFileSync(new URL('../SPEC.md', import.meta.url), 'utf8')
  const snippets = [...guide.matchAll(/```nishi\r?\n([\s\S]*?)```/g)].map(m => m[1])
  assert.ok(snippets.length >= 2)
  const ir = compile('guide', snippets.join('\n'))
  assert.equal(ir.externs.length, 1)
  assert.ok(ir.tests.length)
  const root = scratch(t)
  publish(generate(ir), root)
  const run = spawnSync(process.execPath, [join(root, 'harmony/tests/generated/NishiGuide.test.mjs')],
    { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})

test('extended string, regex, json, url, collection, math and shanghai primitives compile and run', t => {
  const src = `
    fn checkUrl(raw: String): String {
      let u = parseUrl(raw);
      if u == null return "";
      return u.scheme + "|" + u.host + "|" + (u.port == null ? "-" : str(u.port ?? 0)) + "|" + (u.hasUserInfo ? "u" : "n") + "|" + u.path + "|" + u.rawQuery + "|" + u.fragment;
    }
    fn checkJson(raw: String): String {
      let doc = objectJson(raw);
      let nested = jsonField(doc, "meta");
      let ok = flagField(nested, "ok") ? "1" : "0";
      let id = longField(nested, "id") ?? 0;
      let label = stringField(nested, "name") ?? "";
      let vals = map(objectValuesByIntKey(jsonField(doc, "buttons")), v => jsonText(v));
      return ok + ":" + str(id) + ":" + label + ":" + join(vals, ",");
    }
    fn checkCalendar(ms: Long): String {
      return str(shanghaiYear(ms)) + "-" + str(shanghaiMonth(ms)) + "-" + str(shanghaiDay(ms)) + " " +
        str(shanghaiHour(ms)) + ":" + str(shanghaiMinute(ms)) + " w" +
        str(shanghaiIsoWeekday(shanghaiYear(ms), shanghaiMonth(ms), shanghaiDay(ms)));
    }
    test "extended primitives" {
      upper("ab") => "AB";
      endsWith("hello.kt", ".kt") => true;
      strLen("a中") => 2;
      takeStr("abcdef", 3) => "abc";
      sliceStr("2026-10-23", 8, 10) => "23";
      indexOf("a#b", "#") => 1;
      split("345", "") => ["3", "4", "5"];
      join(split("a,b,c", ","), "-") => "a-b-c";
      replace("a-b-c", "-", "_") => "a_b_c";
      matchesCI("Otp 123", "otp") => true;
      extractGroup("k:123", "k:([0-9]+)", 1) => "123";
      extractGroupCI("ID=ab9", "id=([a-z0-9]+)", 1) => "ab9";
      extractAll("a1 b22 c333", "[a-z]([0-9]+)", 1) => ["1", "22", "333"];
      extractAllCI("X1 y2", "([xy][0-9])", 1) => ["X1", "y2"];
      replaceRegex("a  b\\tc", "\\\\s+", " ") => "a b c";
      replaceFirstRegex("[作业] 第一章", "^\\\\[作业\\\\]\\\\s*", "") => "第一章";
      stripHtml("<p>Hi&nbsp;&amp; &#65;<br/>Line2</p>") => "Hi & A\\nLine2";
      concat(["a"], ["b", "c"]) => ["a", "b", "c"];
      take(["a", "b", "c"], 2) => ["a", "b"];
      first(["x", "y"]) => "x";
      last(["x", "y"]) => "y";
      mapIndexed(["a", "b"], (i, v) => str(i) + ":" + v) => ["0:a", "1:b"];
      size(jsonArray("[1,2,3]") ?? []) => 3;
      strictLong("392549955928069") => 392549955928069;
      checkJson(\`{"meta":{"ok":"1","id":"392549955928069","name":"pu"},"buttons":{"1":"b","0":"a"}}\`) => "1:392549955928069:pu:a,b";
      checkUrl("https://h5.pocketuni.net:443/share?id=1#top") => "https|h5.pocketuni.net|443|n|/share|id=1|top";
      urlDecode("a+b%20%E4%B8%AD") => "a b 中";
      urlEncode("a b/c") => "a%20b%2Fc";
      base64UrlDecode("eyJ1cmwiOiJhIn0") => \`{"url":"a"}\`;
      let ts = shanghaiMillis(2026, 10, 23, 15, 45, 0) ?? 0;
      checkCalendar(ts) => "2026-10-23 15:45 w5";
      shanghaiAddDays("2028-02-28", 1) => "2028-02-29";
      shanghaiDateMillis("2026-10-23") => shanghaiMillis(2026, 10, 23, 0, 0, 0);
      toLong(7) * 3 / 2 => 10;
      toInt(toLong(17) % 5) => 2;
      absLong(-42) => 42;
    }
  `
  const ir = compile('extprim', src)
  const outputs = generate(ir)
  assert.equal(outputs.size, 6)
  const root = scratch(t)
  publish(outputs, root)
  const run = spawnSync(process.execPath, [join(root, 'harmony/tests/generated/NishiExtprim.test.mjs')],
    { encoding: 'utf8', windowsHide: true })
  assert.equal(run.status, 0, run.stdout + run.stderr)
})
