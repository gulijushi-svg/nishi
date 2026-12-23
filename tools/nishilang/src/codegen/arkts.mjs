import { Expressions, header, helpers, indent, pack, sections, stored, getters, lowerFirst } from './shared.mjs'

// Use the intersection of ArkTS and Node's erasable TypeScript subset.
class ArkTS extends Expressions {
  constructor(ir, tests) { super(ir, 'arkts', tests) }

  params(fields) {
    return fields.map(p => `${p.name}: ${this.type(p.type)}` + (p.value ? ' = ' + this.expr(p.value) : ''))
  }

  record(name, fields, props = [], tag = null) {
    const members = fields.map(p => `readonly ${p.name}: ${this.type(p.type)}`)
    if (tag) members.unshift(`readonly kind: '${tag}' = '${tag}'`)
    if (fields.length) {
      const ctor = pack('constructor(', this.params(fields), ')')
      const assignments = fields.map(p => `this.${p.name} = ${p.name}`).join('\n')
      members.push(`\n${ctor} {\n${indent(assignments, 2)}\n}`)
    }
    for (const p of props) {
      members.push(`\nget ${p.name}(): ${this.type(p.type)} {\n${indent('return ' + this.expr(p.value), 2)}\n}`)
    }
    return `export class ${name} {\n${indent(members.join('\n'), 2)}\n}`
  }

  statement(s) {
    switch (s.op) {
      case 'let': return `const ${s.name}${this.js ? '' : ': ' + this.type(s.type)} = ${this.expr(s.value)}`
      case 'assert': return pack('assert.deepStrictEqual(', [this.expr(s.actual), this.expr(s.expected)], ')')
      case 'guard': return `if (${this.expr(s.condition)}) { return ${this.expr(s.value)} }`
      case 'return': return s.value.op === 'match' ? this.match(s.value) : 'return ' + this.expr(s.value)
    }
  }

  match(x) {
    const result = [`const _nsSubject: ${x.subject.type} = ${this.expr(x.subject)}`]
    x.arms.forEach((arm, i) => {
      const body = arm.bindings.map(b => `const ${b.name}: ${this.type(b.type)} = _nsSubject.${b.field}`)
      body.push('return ' + this.expr(arm.value))
      if (i + 1 === x.arms.length) result.push(...body)
      else result.push(`if (_nsSubject instanceof ${x.subject.type}${arm.name}) {\n${indent(body.join('\n'), 2)}\n}`)
    })
    return result.join('\n')
  }

  endpoint(ep) {
    const type = this.type(ep.type)
    const signature = pack(`static ${ep.name}(`, this.params(ep.params), ')')
    const args = [
      `'${ep.method}'`, this.expr(ep.url), this.expr(ep.query), this.expr(ep.form), this.expr(ep.headers),
      `(status: number, body: string): boolean => ${this.expr(ep.expires)}`,
      `(body: string): ${type} => ${this.expr(ep.parse)}`
    ]
    const body = `return new Request<${type}>(\n${indent(args.join(',\n'), 2)}\n)`
    return `${signature}: Request<${type}> {\n${indent(body, 2)}\n}`
  }

  declaration(d) {
    switch (d.kind) {
      case 'const': case 'table':
        return `export const ${d.name}: ${this.type(d.type)} = ${this.expr(d.value)}`
      case 'model': return this.record(d.name, stored(d), getters(d))
      case 'enum': {
        const cases = d.cases.map(c => `static readonly ${c.name}: ${d.name} = '${c.name}'`)
        return `export type ${d.name} = ${d.cases.map(c => this.quote(c.name)).join(' | ')}\n` +
          `export class ${d.name}Cases {\n${indent(cases.join('\n'), 2)}\n}`
      }
      case 'union': {
        const variants = d.cases.map(c => this.record(d.name + c.name, c.params, [], lowerFirst(c.name)))
        const union = d.cases.map(c => d.name + c.name).join(' |\n  ')
        return [...variants, `export type ${d.name} =\n  ${union}`].join('\n\n')
      }
      case 'fn': {
        const signature = pack(`export function ${d.name}(`, this.params(d.params), ')')
        const body = d.body.map(s => this.statement(s)).join('\n')
        return `${signature}: ${this.type(d.type)} {\n${indent(body, 2)}\n}`
      }
      case 'service':
        return `export class ${d.name} {\n${indent(d.endpoints.map(ep => this.endpoint(ep)).join('\n\n'), 2)}\n}`
    }
  }

  render() {
    const { ir } = this
    const parts = [header]
    if (this.tests) {
      parts.push("import assert from 'node:assert/strict'\nimport { test } from 'node:test'\n" +
        `import * as M from '../../entry/src/main/ets/generated/${ir.namespace}.ts'`)
      parts.push(ir.fixtures.map(f => `const ${f.name} = ${this.expr(f.value)}`).join('\n'))
      for (const t of ir.tests) {
        const body = t.body.map(s => this.statement(s)).join('\n')
        parts.push(`test(${this.quote(ir.name + ' / ' + t.name)}, () => {\n${indent(body, 2)}\n})`)
      }
    } else {
      if (ir.externs.length) {
        const methods = ir.externs.map(d => pack(d.name + '(', this.params(d.params), ')') + ': ' + this.type(d.type))
        parts.push(`export interface Host {\n${indent(methods.join('\n'), 2)}\n}`)
      }
      // Classes must be initialized before a top-level value calls a constructor.
      const types = ir.declarations.filter(d => ['model', 'union', 'enum'].includes(d.kind))
      const values = ir.declarations.filter(d => !['model', 'union', 'enum'].includes(d.kind))
      parts.push(helpers('arkts', ir.features), ...[...types, ...values].map(d => this.declaration(d)))
    }
    return sections(parts)
  }
}

export function arkts(ir) {
  return { source: new ArkTS(ir).render(), tests: new ArkTS(ir, true).render() }
}
