#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { generate, project, publish, repo } from '../src/compiler.mjs'

const spec = (name) => join(repo, 'nishi-spec', name)
function lineCount(text) {
  if (text === '') return 0
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0)
}
function emptyCounts() {
  return {
    source: 0, sourceTest: 0, ktApi: 0, ktTests: 0, swiftApi: 0, swiftTests: 0,
    arkApi: 0, nodeTests: 0, tests: 0, asserts: 0
  }
}
function add(target, source) {
  for (const key of Object.keys(source)) target[key] += source[key]
}
function countModule(ir) {
  const c = emptyCounts()
  c.source = lineCount(readFileSync(spec(ir.name + '.nishi'), 'utf8'))
  const testPath = spec(ir.name + '.nishi.test')
  if (existsSync(testPath)) c.sourceTest = lineCount(readFileSync(testPath, 'utf8'))
  for (const [file, text] of generate(ir)) {
    const lines = lineCount(text)
    if (file.endsWith('.test.mjs')) c.nodeTests += lines
    else if (file.endsWith('Tests.swift')) c.swiftTests += lines
    else if (file.endsWith('.swift')) c.swiftApi += lines
    else if (file.endsWith('Test.kt')) c.ktTests += lines
    else if (file.endsWith('.kt')) c.ktApi += lines
    else if (file.endsWith('.ts')) c.arkApi += lines
  }
  c.tests = ir.tests.length
  c.asserts = ir.tests.reduce((n, test) => n + test.body.filter(s => s.op === 'assert').length, 0)
  return c
}
const { modules, outputs } = project(repo)
publish(outputs, repo, true)
const keys = ['source', 'sourceTest', 'ktApi', 'ktTests', 'swiftApi', 'swiftTests', 'arkApi', 'nodeTests', 'tests', 'asserts']
const headers = ['Module', '.nishi', '.nishi.test', 'Kotlin API', 'Kotlin tests', 'Swift API', 'Swift tests', 'ArkTS API', 'node:test', 'IR tests', 'IR asserts']
const total = emptyCounts()
const rows = modules.map((ir) => {
  const counts = countModule(ir)
  add(total, counts)
  return [ir.name, ...keys.map((key) => counts[key])]
})
const line = (cells) => `| ${cells.join(' | ')} |`
console.log(line(headers))
console.log(line(headers.map(() => '---')))
for (const row of rows) console.log(line(row))
console.log(line(['Total', ...keys.map((key) => total[key])]))
