// Run the host suite from any directory, including Windows without a shell glob.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [major, minor] = process.versions.node.split('.').map(Number)
if (major < 22 || (major === 22 && minor < 18)) {
  throw new Error('Use Node.js 22.18+ (24 LTS recommended) to run the HarmonyOS host checks.')
}

const project = fileURLToPath(new URL('../', import.meta.url))
const suite = join(project, 'tests')
const files = readdirSync(suite, { recursive: true })
  .filter(name => name.endsWith('.test.mjs'))
  .sort().map(name => join(suite, name))
if (files.length === 0) throw new Error('No HarmonyOS host tests found.')

const scratch = mkdtempSync(join(tmpdir(), 'nishi-harmony-'))
try {
  const run = spawnSync(process.execPath, ['--test', ...files], {
    cwd: project,
    env: { ...process.env, TMPDIR: scratch, TEMP: scratch, TMP: scratch },
    stdio: 'inherit'
  })
  if (run.error) throw run.error
  process.exitCode = run.status ?? 1
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
