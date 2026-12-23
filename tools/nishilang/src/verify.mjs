import { header } from './codegen/shared.mjs'

// Scan the restricted output grammar, ignoring strings, comments and regexes.
// Every value object in the backend is constructed with new. A bare brace may
// introduce a declaration, a control block, a function body or a named import.
const token = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\r\n])+\/[a-z]*|[A-Za-z_$][\w$]*|=>|\S/g

// This checks the small signature grammar the generator emits. Generic type
// arguments and parameter defaults may contain their own comma-separated lists.
function checkSignatures(tokens, reject) {
  const words = tokens.map(t => t[0])
  const opens = []
  let declaration = false, inInterface = false
  const signatures = new Set()
  for (const [i, word] of words.entries()) {
    if (word === 'function') declaration = true
    if (word === 'interface') inInterface = true
    if (word === '}') inInterface = false
    if (word === '(') {
      if (declaration || inInterface || ['static', 'get'].includes(words[i - 2]) || words[i - 1] === 'constructor') {
        signatures.add(i)
      }
      declaration = false
      opens.push(i)
    }
    if (word !== ')') continue
    const open = opens.pop()
    if (open === undefined) reject(tokens[i], 'Unmatched closing parenthesis')
    const prefix = words[open - 1]
    const suffix = words[i + 1]
    const typedArrow = suffix === '=>' && prefix === ':'
    if (suffix === '=>' && !typedArrow) reject(tokens[i], 'A callback needs an explicit return type')
    const callback = suffix === ':' && ['(', ',', '=', '=>'].includes(prefix)
    if (!signatures.has(open) && !typedArrow && !callback) continue
    if (!typedArrow && prefix !== 'constructor' && suffix !== ':') {
      reject(tokens[i], 'A function needs an explicit return type')
    }
    let depth = 0
    for (let j = open + 1; j < i; j++) {
      if (!depth && (j === open + 1 || words[j - 1] === ',') && words[j + 1] !== ':') {
        reject(tokens[j], 'A parameter needs an explicit type')
      }
      if (['(', '<', '['].includes(words[j])) depth++
      if ([')', '>', ']'].includes(words[j])) depth--
    }
  }
}

export function verifyArk(source, file = 'generated.ts') {
  const tokens = [...source.matchAll(token)].filter(m => !m[0].startsWith('//') && !m[0].startsWith('/*'))
  const reject = (m, reason) => {
    const line = source.slice(0, m.index).split('\n').length
    throw new Error(`${file}:${line}: ${reason}`)
  }
  if (file.endsWith('.ts')) checkSignatures(tokens, reject)
  for (const [i, match] of tokens.entries()) {
    const word = match[0], prev = tokens[i - 1]?.[0], next = tokens[i + 1]?.[0]
    if (word === 'any' || word === 'unknown') reject(match, 'Forbidden ArkTS type ' + word)
    if (word === '{') {
      if (['=', '(', '[', ',', ':', '?', 'return', 'throw', '||', '&', '|'].includes(prev) ||
          (next !== 'readonly' && tokens[i + 2]?.[0] === ':')) reject(match, 'Unexpected object literal or anonymous object type')
    }
    if (file.endsWith('.ts') && (word === 'let' || word === 'const') && tokens[i + 2]?.[0] !== ':') {
      reject(match, 'A generated variable needs an explicit type')
    }
    if (file.endsWith('.ts') && word === 'readonly' && tokens[i + 2]?.[0] !== ':') {
      reject(match, 'A generated field needs an explicit type')
    }
  }
}

export function verifySource(path, text) {
  if (!text.startsWith(header + '\n') || !text.endsWith('\n') || text.includes('\r')) {
    throw new Error(`${path}: missing generated header or non-canonical line endings`)
  }
  if (path.endsWith('.kt') && /^import android\./m.test(text)) throw new Error(`${path}: Android import`)
  if (path.endsWith('.swift')) {
    const imports = text.match(/^(?:@testable )?import .+$/gm)
    const expected = path.includes('/Tests/') ? 'import XCTest\n@testable import NishiCore' : 'import Foundation'
    if (imports?.join('\n') !== expected) throw new Error(`${path}: unexpected Swift imports`)
    for (const [, kind, name, suffix] of text.matchAll(/^ +public (struct|enum) (\w+)([^\n]*)/gm)) {
      // Request captures closures and Envelope holds a transient JSON object.
      if (kind === 'struct' && ['Request', 'Envelope'].includes(name)) continue
      if (kind === 'enum' && !suffix.includes(':')) continue // service namespace
      if (!suffix.includes('Codable, Equatable, Sendable')) {
        throw new Error(`${path}: Swift value ${name} lacks conformances`)
      }
    }
  }
  if (path.endsWith('.ts') || path.endsWith('.mjs')) verifyArk(text, path)
}
