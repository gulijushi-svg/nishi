import { build } from 'vite'
import { zipSync } from 'fflate'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

export async function electricityZip() {
  const bundle = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'error',
    build: {
      ssr: fileURLToPath(new URL('./electricity-fc-function.mjs', import.meta.url)),
      target: 'node20',
      write: false,
      minify: false,
      rollupOptions: { output: { format: 'cjs', exports: 'named', entryFileNames: 'index.js' } },
    },
  })
  const [entry] = bundle.output
  if (bundle.output.length !== 1 || entry.type !== 'chunk' || entry.fileName !== 'index.js'
      || !entry.exports.includes('main_handler') || !entry.exports.includes('handler')
      || entry.imports.some(name => !name.startsWith('node:'))) {
    throw new Error('电费函数必须是独立的 Node.js 入口')
  }
  return zipSync({ 'index.js': Buffer.from(entry.code) }, { mtime: new Date(1980, 0, 1) })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const zip = await electricityZip()
  const output = new URL('./out/', import.meta.url)
  await mkdir(output, { recursive: true })
  await writeFile(new URL('nishi-electricity.zip', output), zip)
  console.log('已生成 deploy/out/nishi-electricity.zip')
}
