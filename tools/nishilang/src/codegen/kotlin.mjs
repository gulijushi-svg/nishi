import { Expressions, header, helpers, indent, pack, sections, stored, getters, contractName, lowerFirst } from './shared.mjs'

class Kotlin extends Expressions {
  constructor(ir, tests) { super(ir, 'kotlin', tests) }

  params(params, property = '') {
    return params.map(p => `${property}${p.name}: ${this.type(p.type)}` + (p.value ? ' = ' + this.expr(p.value) : ''))
  }

  signature(d) {
    return pack(`fun ${d.name}(`, this.params(d.params), ')') + ': ' + this.type(d.type)
  }

  statement(s) {
    switch (s.op) {
      case 'let': return `val ${s.name}: ${this.type(s.type)} = ${this.expr(s.value)}`
      case 'assert': {
        const args = [this.expr(s.expected), this.expr(s.actual)]
        if (s.type === 'Double') args.push('0.0')
        return pack('assertEquals(', args, ')')
      }
      case 'guard': return `if (${this.expr(s.condition)}) return ${this.expr(s.value)}`
      case 'return': return 'return ' + (s.value.op === 'match' ? this.match(s.value) : this.expr(s.value))
    }
  }

  match(x) {
    const arms = x.arms.map(arm => {
      const name = `${x.subject.type}.${arm.name}`
      if (!arm.bindings.length) return `${name} -> ${this.expr(arm.value)}`
      const body = arm.bindings.map(b => `val ${b.name} = _nsSubject.${b.field}`)
      body.push(this.expr(arm.value))
      return `is ${name} -> {\n${indent(body.join('\n'))}\n}`
    })
    const binding = x.arms.some(a => a.bindings.length) ? 'val _nsSubject = ' : ''
    return `when (${binding}${this.expr(x.subject)}) {\n${indent(arms.join('\n'))}\n}`
  }

  endpoint(ep) {
    const t = this.type(ep.type)
    const signature = pack(`fun ${ep.name}(`, this.params(ep.params), ')')
    const args = [
      `method = "${ep.method}"`, `url = ${this.expr(ep.url)}`,
      ...['query', 'form', 'headers'].map(k => `${k} = ${this.expr(ep[k])}`),
      `expired = { status, body -> ${this.expr(ep.expires)} }`, `parse = { body -> ${this.expr(ep.parse)} }`
    ]
    return `${signature}: Request<${t}> = Request(\n${indent(args.join(',\n'))}\n)`
  }

  declaration(d) {
    switch (d.kind) {
      case 'const': case 'table': {
        const keyword = ['bool', 'number', 'string'].includes(d.value.op) && !d.type.endsWith('?') ? 'const val' : 'val'
        return `${keyword} ${d.name}: ${this.type(d.type)} = ${this.expr(d.value)}`
      }
      case 'model': {
        const signature = pack(`data class ${d.name}(`, this.params(stored(d), 'val '), ')')
        const props = getters(d).map(p => `val ${p.name}: ${this.type(p.type)} get() = ${this.expr(p.value)}`)
        return '@Serializable\n' + signature + (props.length ? ` {\n${indent(props.join('\n'))}\n}` : '')
      }
      case 'enum': return `@Serializable\nenum class ${d.name} { ${d.cases.map(c => c.name).join(', ')} }`
      case 'union': {
        const cases = d.cases.map(c => {
          const decl = c.params.length ? pack(`data class ${c.name}(`, this.params(c.params, 'val '), ')') : `data object ${c.name}`
          return `@Serializable\n${decl} : ${d.name}`
        })
        return `@Serializable\nsealed interface ${d.name} {\n${indent(cases.join('\n\n'))}\n}`
      }
      case 'fn': {
        const body = d.body.map(s => this.statement(s)).join('\n')
        return `${this.signature(d)} {\n${indent(body)}\n}`
      }
      case 'service':
        return `object ${d.name} {\n${indent(d.endpoints.map(ep => this.endpoint(ep)).join('\n\n'))}\n}`
    }
  }

  render() {
    const { ir } = this
    const parts = [header, `package com.fengkao.timetable.generated.${ir.name}`]
    if (this.tests) {
      const imports = ['import org.junit.Assert.assertEquals', 'import org.junit.Test']
      if (ir.features.includes('isObject')) imports.unshift('import org.json.JSONObject')
      parts.push(imports.join('\n'))
      const tests = ir.tests.map((d, i) => {
        const body = d.body.map(s => this.statement(s)).join('\n')
        return `// ${this.quote(d.name)}\n@Test\nfun ${lowerFirst(contractName(d, i))}() {\n${indent(body)}\n}`
      })
      const fixtures = ir.fixtures.map(f => `private val ${f.name} = ${this.expr(f.value)}`)
      parts.push(`class ${ir.namespace}Test {\n${indent([...fixtures, ...tests].join('\n\n'))}\n}`)
    } else {
      const imports = []
      if (ir.declarations.some(d => ['model', 'union', 'enum'].includes(d.kind))) imports.push('import kotlinx.serialization.Serializable')
      const native = helpers('kotlin', ir.features)
      if (ir.features.includes('Json') || /\bJSONObject\b/.test(native)) imports.push('import org.json.JSONObject')
      for (const symbol of ['JSONTokener', 'JSONException', 'JSONArray']) {
        if (new RegExp(`\\b${symbol}\\b`).test(native)) imports.push('import org.json.' + symbol)
      }
      if (/\bBase64\b/.test(native)) imports.push('import java.util.Base64')
      if (/\bURLDecoder\b/.test(native)) imports.push('import java.net.URLDecoder')
      if (/\bURLEncoder\b/.test(native)) imports.push('import java.net.URLEncoder')
      parts.push(imports.sort().join('\n'))
      if (ir.externs.length) parts.push(`interface Host {\n${indent(ir.externs.map(d => this.signature(d)).join('\n'))}\n}`)
      parts.push(...ir.declarations.map(d => this.declaration(d)), native)
    }
    return sections(parts)
  }
}

export function kotlin(ir) {
  return { source: new Kotlin(ir).render(), tests: new Kotlin(ir, true).render() }
}
