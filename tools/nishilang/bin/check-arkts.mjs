#!/usr/bin/env node
// Optional second line of verification using the SDK's own frontend.
// Run on temporary .ets copies so the linter applies ArkTS rules, not TS interop rules.
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { compile, generate, project, publish } from '../src/compiler.mjs'

const sdk = process.argv[2] ?? process.env.DEVECO_SDK_HOME
if (!sdk) throw new Error('Pass the DevEco SDK root or set DEVECO_SDK_HOME')
const base = resolve(sdk, 'default/openharmony/ets/build-tools/ets-loader')
const ts = createRequire(import.meta.url)(join(base, 'node_modules/typescript'))
const options = {
  target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs,
  strict: true, noEmit: true, skipLibCheck: true, allowNonTsExtensions: true,
  compatibleSdkVersion: 12, compatibleSdkVersionStage: 'release', incremental: true
}
const tmp = mkdtempSync(join(tmpdir(), 'nishic-ark-'))
function lint(paths) {
  const host = ts.createIncrementalCompilerHost(options)
  const build = ts.createSemanticDiagnosticsBuilderProgram(paths, options, host)
  const program = build.getProgram()
  for (const path of paths) {
    if (program.getSourceFile(path)?.scriptKind !== ts.ScriptKind.ETS) throw new Error(`Skipped ${path}`)
  }
  return [
    ...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics(),
    ...ts.ArkTSLinter_1_1.runArkTSLinter(build, undefined, undefined, 'ArkTS_1_1')
  ]
}
try {
  options.tsBuildInfoFile = join(tmp, 'nishic.tsbuildinfo')
  const bad = join(tmp, 'control.ets')
  writeFileSync(bad, 'export function bad(x: any): void {}')
  if (!lint([bad]).some(d => /arkts-no-any-unknown/.test(String(d.messageText)))) {
    throw new Error('ArkTS negative control failed. Check the SDK frontend version.')
  }
  const { outputs } = project()
  publish(outputs, undefined, true)
  const sample = readFileSync(new URL('../test/fixtures/badge.nishi', import.meta.url), 'utf8')
  const paths = []
  for (const [file, code] of [...outputs, ...generate(compile('badge', sample))]) {
    if (!file.endsWith('.ts')) continue
    const path = join(tmp, basename(file, '.ts') + '.ets')
    writeFileSync(path, code)
    paths.push(path)
  }
  const diagnostics = lint(paths)
  if (diagnostics.length) {
    console.error(ts.formatDiagnostics(diagnostics, ts.createCompilerHost(options)))
    process.exitCode = 1
  }
  console.log(`ArkTS 1.1 · API 12 · ${paths.length} files · ${diagnostics.length} diagnostics`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
