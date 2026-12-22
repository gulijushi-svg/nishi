import { existsSync, readFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'

export const root = new URL('../../entry/src/main/ets/', import.meta.url)

// Resolve only this app's modules. Only explicitly supplied test doubles are accepted.
export function useHostKits(kits) {
  globalThis.nishiTestKits = kits
  return registerHooks({
    resolve(specifier, ctx, next) {
      if (Object.hasOwn(kits, specifier)) return { url: 'nishi-test:' + specifier, shortCircuit: true }
      if (specifier.startsWith('.') && ctx.parentURL?.startsWith(root.href)) {
        for (const ext of ['.ets', '.ts']) {
          const url = new URL(specifier + ext, ctx.parentURL)
          if (url.href.startsWith(root.href) && existsSync(url)) return { url: url.href, shortCircuit: true }
        }
      }
      return next(specifier, ctx)
    },
    load(url, ctx, next) {
      if (url.startsWith('nishi-test:')) {
        const kit = url.slice('nishi-test:'.length)
        const names = Object.keys(kits[kit]).join(', ')
        const source = 'export const { ' + names + ' } = globalThis.nishiTestKits[' + JSON.stringify(kit) + ']'
        return { shortCircuit: true, format: 'module', source }
      }
      if (!url.startsWith(root.href) || !/\.e?ts$/.test(new URL(url).pathname)) return next(url, ctx)
      const text = readFileSync(new URL(url), 'utf8')
      // Node strips type declarations but preserves their named imports, unlike ArkTS.
      const erased = Array.from(text.matchAll(/^export (?:interface|type) (\w+)\b/gm), m => 'export const ' + m[1] + ' = undefined')
      return { shortCircuit: true, format: 'module', source: [stripTypeScriptTypes(text), ...erased].join('\n') }
    }
  })
}
