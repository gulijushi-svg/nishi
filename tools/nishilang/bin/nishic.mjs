#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { project, publish, repo } from '../src/compiler.mjs'

const usage = 'Usage: node tools/nishilang/bin/nishic.mjs <check|build|test> [--root DIR] [--frozen]'
function run(args) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) throw new Error('Use Node 22.18 or later')
  const action = args.shift()
  if (action === '--help' || action === '-h') return console.log(usage)
  if (!['check', 'build', 'test'].includes(action)) throw new Error(usage)
  let root = repo, frozen = action === 'test'
  while (args.length) {
    const flag = args.shift()
    if (flag === '--root' && args.length) root = resolve(args.shift())
    else if (flag === '--frozen' && action === 'check') frozen = true
    else throw new Error(usage)
  }
  const { modules, outputs } = project(root)
  const changed = action === 'build' || frozen ? publish(outputs, root, frozen) : 0
  console.log(`nishic ${action} · ${modules.length} modules · ${outputs.size} files · ${changed} written`)
  if (action !== 'test') return
  const suite = join(repo, 'tools/nishilang/test')
  const files = readdirSync(suite).filter(n => n.endsWith('.test.mjs')).sort().map(n => join(suite, n))
  for (const path of outputs.keys()) if (path.endsWith('.test.mjs')) files.push(join(root, path))
  const result = spawnSync(process.execPath, ['--test', ...files], { cwd: repo, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
try { run(process.argv.slice(2)) }
catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
