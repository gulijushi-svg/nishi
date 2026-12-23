import { Expressions, header, helpers, indent, pack, sections, stored, getters, swiftCase, contractName } from './shared.mjs'

class Swift extends Expressions {
  constructor(ir, tests) {
    super(ir, 'swift', tests)
    this.defaultHelpers = new Set()
  }

  // Public default arguments are evaluated in the caller's module. Expose
  // only the native helpers those expressions reference.
  defaultValue(expr) {
    const value = this.expr(expr)
    for (const match of value.matchAll(/\b(_ns\w+)\(/g)) this.defaultHelpers.add(match[1])
    return ' = ' + value
  }

  params(params, labels = false) {
    return params.map(p => `${labels ? '' : '_ '}${p.name}: ${this.type(p.type)}` +
      (p.value ? this.defaultValue(p.value) : ''))
  }

  signature(d, result = this.type(d.type)) {
    return pack(`public static func ${d.name}(`, this.params(d.params), ')') + ' -> ' + result
  }

  statement(s) {
    switch (s.op) {
      case 'let': return `let ${s.name}: ${this.type(s.type)} = ${this.expr(s.value)}`
      case 'assert': return pack('XCTAssertEqual(', [this.expr(s.actual), this.expr(s.expected)], ')')
      case 'guard':
        if (s.unwrap) return `guard let ${s.unwrap} = ${s.unwrap} else { return ${this.expr(s.value)} }`
        return `if ${this.expr(s.condition)} { return ${this.expr(s.value)} }`
      case 'return': return s.value.op === 'match' ? this.match(s.value) : 'return ' + this.expr(s.value)
    }
  }

  match(x) {
    const cases = x.arms.map(arm => {
      const params = arm.bindings.map(b => 'let ' + b.name).join(', ')
      const pattern = '.' + swiftCase(arm.name) + (params ? `(${params})` : '')
      return `case ${pattern}:\n${indent('return ' + this.expr(arm.value))}`
    })
    return `switch ${this.expr(x.subject)} {\n${cases.join('\n')}\n}`
  }

  endpoint(ep) {
    const request = `Request<${this.type(ep.type)}>`
    const args = [
      `method: "${ep.method}"`, `url: ${this.expr(ep.url)}`,
      ...['query', 'form', 'headers'].map(k => `${k}: ${this.expr(ep[k])}`),
      `expired: { status, body in ${this.expr(ep.expires)} }`,
      `parse: { body in ${this.expr(ep.parse)} }`
    ]
    const body = `return ${request}(\n${indent(args.join(',\n'))}\n)`
    return `${this.signature(ep, request)} {\n${indent(body)}\n}`
  }

  declaration(d) {
    const conformances = 'Codable, Equatable, Sendable'
    switch (d.kind) {
      case 'const': case 'table':
        return `public static let ${d.name}: ${this.type(d.type)} = ${this.expr(d.value)}`
      case 'model': {
        const fields = stored(d)
        const props = fields.map(p => `public let ${p.name}: ${this.type(p.type)}`)
        const init = pack('public init(', this.params(fields, true), ')')
        const assigns = fields.map(p => `self.${p.name} = ${p.name}`)
        const body = [props.join('\n'), `${init} {\n${indent(assigns.join('\n'))}\n}`]
        for (const p of getters(d)) body.push(`public var ${p.name}: ${this.type(p.type)} {\n${indent(this.expr(p.value))}\n}`)
        return `public struct ${d.name}: ${conformances} {\n${indent(body.join('\n\n'))}\n}`
      }
      case 'enum': case 'union': {
        const raw = d.kind === 'enum'
        const cases = d.cases.map(c => {
          const prefix = 'case ' + swiftCase(c.name)
          if (raw) return prefix + ' = ' + this.quote(c.name)
          return c.params.length ? pack(prefix + '(', this.params(c.params, true), ')') : prefix
        })
        return `public enum ${d.name}: ${raw ? 'String, ' : ''}${conformances} {\n${indent(cases.join('\n'))}\n}`
      }
      case 'fn':
        return `${this.signature(d)} {\n${indent(d.body.map(s => this.statement(s)).join('\n'))}\n}`
      case 'service':
        return `public enum ${d.name} {\n${indent(d.endpoints.map(ep => this.endpoint(ep)).join('\n\n'))}\n}`
    }
  }

  render() {
    const { ir } = this
    if (this.tests) {
      const fixtures = ir.fixtures.map(f => `private let ${f.name} = ${this.expr(f.value)}`)
      const tests = ir.tests.map((t, i) => {
        const body = t.body.map(s => this.statement(s)).join('\n')
        return `// ${this.quote(t.name)}\nfunc test${contractName(t, i)}() {\n${indent(body)}\n}`
      })
      const body = indent([...fixtures, ...tests].join('\n\n'))
      return sections([header, 'import XCTest\n@testable import NishiCore',
        `final class ${ir.namespace}Tests: XCTestCase {\n${body}\n}`])
    }
    const parts = [header, 'import Foundation']
    // Swift 5.9 requires protocols at file scope. Qualify nested model types.
    if (ir.externs.length) {
      const qualified = new Swift(ir, true)
      const methods = ir.externs.map(d => pack(`func ${d.name}(`, qualified.params(d.params), ')') +
        ' -> ' + qualified.type(d.type))
      parts.push(`public protocol ${ir.namespace}Host: Sendable {\n${indent(methods.join('\n'))}\n}`)
    }
    const declarations = ir.declarations.map(d => this.declaration(d))
    const native = helpers('swift', ir.features).replace(/^static func (_ns\w+)/gm, (prefix, name) =>
      this.defaultHelpers.has(name) ? 'public ' + prefix : prefix)
    const body = sections([...declarations, native]).trimEnd()
    parts.push(`public enum ${ir.namespace} {\n${indent(body)}\n}`)
    return sections(parts)
  }
}

export function swift(ir) {
  return { source: new Swift(ir).render(), tests: new Swift(ir, true).render() }
}
