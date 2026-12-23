import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from './parser.mjs'
import { fail } from './lexer.mjs'
import { typecheck } from './typechecker.mjs'
import { lower } from './ir.mjs'
import { header } from './codegen/shared.mjs'
import { kotlin } from './codegen/kotlin.mjs'
import { swift } from './codegen/swift.mjs'
import { arkts } from './codegen/arkts.mjs'
import { verifySource } from './verify.mjs'

export const repo = fileURLToPath(new URL('../../../', import.meta.url))
const androidSource = 'app/src/main/java/com/fengkao/timetable/generated'
const androidTests = 'app/src/test/java/com/fengkao/timetable/generated'
const ios = 'ios/NishiCore'
const ark = 'harmony/entry/src/main/ets/generated'
const host = 'harmony/tests/generated'
const swiftSource = `${ios}/Sources/NishiCore/generated`
const swiftTests = `${ios}/Tests/NishiCoreTests/generated`
const packageKeywords = new Set('as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while'.split(' '))

export function compile(name, source, tests = '', file = name + '.nishi') {
  if (!/^[a-z][a-z0-9_]*$/.test(name) || packageKeywords.has(name)) {
    fail({ file, source, start: 0, end: Math.min(1, source.length), line: 1, column: 1 },
      `Invalid module name '${name}'`)
  }
  try {
    const declarations = parse(source, file)
    const contract = parse(tests, file + '.test')
    for (const d of contract) {
      if (!['fixture', 'test'].includes(d.kind)) fail(d, 'Only fixture and test declarations are allowed in .nishi.test')
    }
    return lower(name, typecheck([...declarations, ...contract]))
  } catch (error) {
    if (error instanceof RangeError) {
      fail({ file, source, start: 0, end: Math.min(1, source.length), line: 1, column: 1 },
        'Nesting exceeds compiler limits')
    }
    throw error
  }
}

export function generate(ir) {
  const kt = kotlin(ir), sw = swift(ir), ts = arkts(ir)
  const base = ir.namespace
  const out = new Map([
    [`${androidSource}/${ir.name}/${base}.kt`, kt.source],
    [`${swiftSource}/${base}.swift`, sw.source],
    [`${ark}/${base}.ts`, ts.source]
  ])
  if (ir.tests.length) {
    out.set(`${androidTests}/${ir.name}/${base}Test.kt`, kt.tests)
    out.set(`${swiftTests}/${base}Tests.swift`, sw.tests)
    out.set(`${host}/${base}.test.mjs`, ts.tests)
  }
  for (const [path, text] of out) verifySource(path, text)
  return out
}

export function project(root = repo) {
  const folder = join(root, 'nishi-spec')
  const inputs = readdirSync(folder).sort()
  const modules = [], outputs = new Map()
  for (const file of inputs) {
    if (file.endsWith('.nishi.test') && !inputs.includes(file.slice(0, -5))) {
      throw new Error(`Orphan test file ${file}`)
    }
    if (!file.endsWith('.nishi')) continue
    const tests = inputs.includes(file + '.test') ? readFileSync(join(folder, file + '.test'), 'utf8') : ''
    const ir = compile(file.slice(0, -6), readFileSync(join(folder, file), 'utf8'), tests, 'nishi-spec/' + file)
    modules.push(ir)
    for (const [path, text] of generate(ir)) outputs.set(path, text)
  }
  if (!modules.length) throw new Error('No .nishi modules in nishi-spec/')
  return { modules, outputs }
}

// Detect deleted or renamed modules and removed test companions. Never delete
// files behind the user's back, or scan unrelated source or build directories.
function orphans(outputs, root) {
  function entries(dir) {
    const path = join(root, dir)
    return existsSync(path) ? readdirSync(path, { withFileTypes: true }) : []
  }
  const dirs = [swiftSource, swiftTests, ark, host]
  for (const rootDir of [androidSource, androidTests]) {
    for (const entry of entries(rootDir)) {
      if (entry.isDirectory() && /^[a-z][a-z0-9_]*$/.test(entry.name)) dirs.push(`${rootDir}/${entry.name}`)
    }
  }
  const stale = []
  for (const dir of dirs) {
    for (const entry of entries(dir)) {
      if (!entry.isFile() || !/^Nishi\w+\.(?:kt|swift|ts|test\.mjs)$/.test(entry.name)) continue
      const file = dir + '/' + entry.name
      if (!outputs.has(file) && readFileSync(join(root, file), 'utf8').startsWith(header)) stale.push(file)
    }
  }
  return stale.sort()
}

export function publish(outputs, root = repo, frozen = false) {
  const changes = []
  for (const [file, text] of outputs) {
    const path = join(root, file)
    const previous = existsSync(path) ? readFileSync(path, 'utf8') : null
    if (previous === text) continue
    if (previous !== null && !previous.startsWith(header)) throw new Error(`Refusing to overwrite unmarked file ${file}`)
    changes.push([file, text])
  }
  const stale = orphans(outputs, root)
  if (stale.length) throw new Error('Orphan generated files, remove or relocate after review\n' + stale.join('\n'))
  if (frozen && changes.length) {
    throw new Error('Stale generated files, run nishic build\n' + changes.map(([file]) => file).join('\n'))
  }
  for (const [file, text] of changes) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, text)
  }
  return changes.length
}
