/** Bounded symbolic file analysis over Python syntax trees. Never executes source code. */
import { pythonLanguage } from '@codemirror/lang-python'

type Node = ReturnType<typeof pythonLanguage.parser.parse>['topNode']
type Value = Atom[]
type Atom = { kind: 'string' | 'path' | 'external'; text: string }
  | { kind: 'number'; number: number } | { kind: 'unknown' }
  | { kind: 'list'; items: Value[] } | { kind: 'dict'; items: Map<string, Value> }
  | { kind: 'function'; module: Module; node: Node }
  | { kind: 'module'; module: Module }
  | { kind: 'method'; receiver: Atom; name: string }
  | { kind: 'resource'; name: string }
interface Module { path: string; text: string; node: Node; env: Map<string, Value> }
export interface PythonFileEffects { reads: Set<string>; writes: Set<string>; unresolved: Set<string>; limited: boolean }
const unknown = (): Value => [{ kind: 'unknown' }]
const scalar = (text: string, kind: 'string' | 'path' | 'external' = 'string'): Value => [{ kind, text }]
const children = (n: Node): Node[] => { const out: Node[] = []; for (let c = n.firstChild; c; c = c.nextSibling) out.push(c); return out }
const punctuation = new Set(['(', ')', '[', ']', '{', '}', ',', ':', '=', 'AssignOp', 'TypeDef'])
const exprs = (n: Node) => children(n).filter(c => !punctuation.has(c.name))
const strings = (v: Value): string[] => v.flatMap(a => a.kind === 'string' || a.kind === 'path' ? [a.text] : [])
const unique = (values: Value): Value => values.filter((a, i, all) => all.findIndex(b => 'text' in a && 'text' in b ? a.kind === b.kind && a.text === b.text : a === b) === i).slice(0, 48)
const normalize = (path: string): string => { const out: string[] = []; for (const part of path.replace(/\\/g, '/').split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part) } return out.join('/') }
const dirname = (path: string) => path.split('/').slice(0, -1).join('/')
const filePath = (s: string) => /\.[a-zA-Z0-9]{1,8}$/.test(s) && !/[{}*?]/.test(s)

/** Effects are potential static paths. Unresolved operations remain explicit, not invented filenames. */
export function analyzePythonProject(sources: ReadonlyArray<{ path: string; text: string }>): Map<string, PythonFileEffects> {
  const byPath = new Map(sources.map(s => [normalize(s.path), s]))
  const result = new Map<string, PythonFileEffects>()
  for (const source of sources) {
    const effects: PythonFileEffects = { reads: new Set(), writes: new Set(), unresolved: new Set(), limited: false }
    const modules = new Map<string, Module>()
    const active = new Set<Node>()
    const returned = new WeakSet<Map<string, Value>>()
    let budget = 24000
    const spend = () => { if (--budget > 0) return true; effects.limited = true; return false }
    const mark = (role: 'reads' | 'writes', values: Value, operation: string) => {
      const paths = strings(values).filter(filePath)
      paths.forEach(p => effects[role].add(normalize(p)))
      if (!paths.length || values.some(a => a.kind === 'unknown') || strings(values).some(p => /[{}*?]/.test(p))) effects.unresolved.add(operation)
    }
    function resolveModule(from: Module, name: string): Module | undefined {
      const dots = /^\.+/.exec(name)?.[0].length ?? 0
      const tail = name.slice(dots).replace(/\./g, '/')
      let base = dirname(from.path)
      if (dots) { for (let i = 1; i < dots; i++) base = dirname(base) }
      const bases: string[] = []
      do { bases.push(base); if (dots || !base) break; base = dirname(base) } while (true)
      for (const prefix of bases) for (const suffix of [tail + '.py', tail + '/__init__.py']) {
        const path = normalize(prefix + '/' + suffix)
        if (byPath.has(path)) return load(path)
      }
      return undefined
    }
    function load(path: string): Module {
      const existing = modules.get(path)
      if (existing) return existing
      const src = byPath.get(path)!
      if (src.text.length > 512 * 1024 || modules.size >= 128) effects.limited = true
      const safeText = src.text.length > 512 * 1024 || modules.size >= 128 ? '' : src.text
      const module: Module = { path, text: safeText, node: pythonLanguage.parser.parse(safeText).topNode, env: new Map() }
      modules.set(path, module)
      module.env.set('__file__', scalar(path, 'path'))
      module.env.set('__name__', scalar(path === normalize(source.path) ? '__main__' : path))
      // Imported modules contribute definitions, not all their uncalled functions.
      block(module.node, module, module.env)
      return module
    }
    function imports(n: Node, m: Module, env: Map<string, Value>) {
      const text = m.text.slice(n.from, n.to).replace(/[()\n]/g, ' ')
      const from = /^from\s+([.\w]+)\s+import\s+(.+)$/.exec(text)
      if (from) {
        const owner = resolveModule(m, from[1])
        for (const part of from[2].split(',')) {
          const match = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
          if (!match) continue
          const child = owner?.env.get(match[1])
          const sub = child ? undefined : resolveModule(m, from[1] + (from[1].endsWith('.') ? '' : '.') + match[1])
          env.set(match[2] || match[1], child ?? (sub ? [{ kind: 'module', module: sub }] : scalar(from[1] + '.' + match[1], 'external')))
        }
      } else {
        for (const part of text.replace(/^import\s+/, '').split(',')) {
          const match = /^\s*([.\w]+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
          if (!match) continue
          const target = resolveModule(m, match[1])
          env.set(match[2] || match[1].split('.')[0], target ? [{ kind: 'module', module: target }] : scalar(match[2] ? match[1] : match[1].split('.')[0], 'external'))
        }
      }
    }
    function evaluate(n: Node | undefined, m: Module, env: Map<string, Value>): Value {
      if (!n || !spend()) return unknown()
      const parts = children(n), text = m.text.slice(n.from, n.to)
      if (n.name === 'String') {
        const match = /^(?:[rub]*)(['"])([\s\S]*)\1$/i.exec(text)
        return match ? scalar(match[2]) : unknown()
      }
      if (text === 'True' || text === 'False') return [{ kind: 'number', number: text === 'True' ? 1 : 0 }]
      if (n.name === 'Number') return [{ kind: 'number', number: Number(text) }]
      if (n.name === 'VariableName') return env.get(text) ?? scalar(text, 'external')
      if (n.name === 'ParenthesizedExpression') return evaluate(exprs(n)[0], m, env)
      if (n.name === 'ArrayExpression' || n.name === 'TupleExpression') return [{ kind: 'list', items: exprs(n).map(c => evaluate(c, m, env)) }]
      if (n.name === 'DictionaryExpression') {
        const items = new Map<string, Value>(), entries = exprs(n)
        for (let i = 0; i + 1 < entries.length; i += 2) for (const k of strings(evaluate(entries[i], m, env))) items.set(k, evaluate(entries[i + 1], m, env))
        return [{ kind: 'dict', items }]
      }
      if (n.name === 'FormatString') {
        let values = [''], at = text.indexOf(text.match(/["']/)?.[0] || '"') + 1
        for (const replacement of parts.filter(c => c.name === 'FormatReplacement')) {
          const prefix = m.text.slice(n.from + at, replacement.from)
          const choices = strings(evaluate(exprs(replacement)[0], m, env))
          values = values.flatMap(v => (choices.length ? choices : ['{dynamic}']).map(c => v + prefix + c)).slice(0, 48)
          at = replacement.to - n.from
        }
        return values.flatMap(v => scalar(v + text.slice(at, -1)))
      }
      if (n.name === 'ConditionalExpression') {
        const condition = truth(evaluate(parts[2], m, env))
        return condition === true ? evaluate(parts[0], m, env) : condition === false ? evaluate(parts.at(-1), m, env)
          : unique([...evaluate(parts[0], m, env), ...evaluate(parts.at(-1), m, env)])
      }
      if (n.name === 'BinaryExpression') {
        const left = evaluate(parts[0], m, env), right = evaluate(parts.at(-1), m, env), op = parts[1] && m.text.slice(parts[1].from, parts[1].to)
        if (op === '/' || op === '+') {
          const out: Value = []
          for (const a of left) for (const b of right) {
            if ((a.kind === 'path' || a.kind === 'string') && (b.kind === 'path' || b.kind === 'string')) out.push(...scalar(op === '/' ? normalize(a.text + '/' + b.text) : a.text + b.text, op === '/' ? 'path' : a.kind))
            else if (op === '/' && (a.kind === 'path' || a.kind === 'string')) out.push(...scalar(normalize(a.text + '/{dynamic}'), 'path'))
            else out.push(...unknown())
          }
          return unique(out)
        }
        if ((op === '==' || op === '!=') && left.length === 1 && right.length === 1 && strings(left).length && strings(right).length) return [{ kind: 'number', number: Number((strings(left)[0] === strings(right)[0]) === (op === '==')) }]
        if (op === 'or') return unique([...left, ...right])
        return unknown()
      }
      if (n.name === 'MemberExpression') {
        const receiver = evaluate(parts[0], m, env)
        if (parts[1]?.name === '[') {
          const indexes = evaluate(parts[2], m, env)
          return unique(receiver.flatMap(a => {
            if (a.kind === 'dict') { const keys = strings(indexes); return keys.length ? keys.flatMap(k => a.items.get(k) ?? unknown()) : [...a.items.values()].flat() }
            if (a.kind === 'list') return indexes.flatMap(i => i.kind === 'number' ? a.items.at(i.number) ?? unknown() : a.items.flat())
            return unknown()
          }))
        }
        const name = parts.at(-1) ? m.text.slice(parts.at(-1)!.from, parts.at(-1)!.to) : ''
        return unique(receiver.flatMap(a => {
          if (a.kind === 'module') return a.module.env.get(name) ?? unknown()
          if (a.kind === 'external') return scalar(a.text + '.' + name, 'external')
          if (a.kind === 'path' && name === 'parent') return scalar(dirname(a.text), 'path')
          if (a.kind === 'path' && name === 'parents') { const items: Value[] = []; let p = a.text; while (p) { p = dirname(p); items.push(scalar(p, 'path')) } return [{ kind: 'list' as const, items }] }
          if ((a.kind === 'path' || a.kind === 'string') && name === 'name') return scalar(a.text.split('/').at(-1) || '')
          return [{ kind: 'method' as const, receiver: a, name }]
        }))
      }
      if (n.name === 'CallExpression') {
        const values = evaluate(parts[0], m, env), argNodes = exprs(parts[1]), args: Value[] = [], kwargs = new Map<string, Value>()
        for (let i = 0; i < argNodes.length; i++) {
          if (argNodes[i + 1]?.name === 'AssignOp') continue
          // ArgList uses separate VariableName / AssignOp / value nodes for keywords.
          const raw = children(parts[1])
          const at = raw.findIndex(c => c.from === argNodes[i].from)
          if (raw[at + 1]?.name === 'AssignOp') { kwargs.set(m.text.slice(argNodes[i].from, argNodes[i].to), evaluate(raw[at + 2], m, env)); i += 1 }
          else args.push(evaluate(argNodes[i], m, env))
        }
        return unique(values.flatMap(v => invoke(v, args, kwargs, m)))
      }
      // Unsupported expressions can still contain real calls, but strings/comments are never searched for I/O.
      for (const child of parts) if (child.name.endsWith('Expression')) evaluate(child, m, env)
      return unknown()
    }
    function invoke(v: Atom, args: Value[], kwargs: Map<string, Value>, caller: Module): Value {
      if (!spend()) return unknown()
      if (v.kind === 'function') {
        if (active.has(v.node) || active.size >= 16) { effects.limited = true; return unknown() }
        active.add(v.node)
        try {
          const env = new Map(v.module.env), params = children(v.node).find(c => c.name === 'ParamList')
          let index = 0
          if (params) for (const group of splitParams(params)) {
            const name = v.module.text.slice(group[0].from, group[0].to)
            const assign = group.findIndex(c => c.name === 'AssignOp')
            env.set(name, kwargs.get(name) ?? args[index++] ?? (assign >= 0 ? evaluate(group[assign + 1], v.module, env) : unknown()))
          }
          const body = children(v.node).find(c => c.name === 'Body')
          return body ? unique(block(body, v.module, env)) : unknown()
        } finally { active.delete(v.node) }
      }
      if (v.kind === 'external') {
        const name = v.text, path = args[0] ?? unknown()
        if (/^(pathlib\.)?(PurePosixPath|PurePath|Path)$/.test(name)) return strings(path).length ? strings(path).flatMap(p => scalar(p, 'path')) : scalar('{dynamic}', 'path')
        if (name === 'str') return path.map(a => a.kind === 'number' ? { kind: 'string', text: String(a.number) } : a)
        if (name === 'sorted' || name === 'list' || name === 'tuple') return path
        if (name === 'os.getcwd') return scalar('', 'path')
        if (name === 'os.path.join') { let out = ['']; for (const a of args) { const choices = strings(a); if (!choices.length) return unknown(); out = out.flatMap(p => choices.map(c => normalize(p + '/' + c))).slice(0, 48) } return out.flatMap(p => scalar(p, 'path')) }
        if (name === 'open' || name === 'io.open') { const modes = strings(kwargs.get('mode') ?? args[1] ?? scalar('r')); for (const mode of modes) mark(/[wax+]/.test(mode) ? 'writes' : 'reads', kwargs.get('file') ?? path, name); return [{ kind: 'resource', name: 'file' }] }
        if (/^(?:pandas\.(?:read_csv|read_excel|read_json|read_pickle|ExcelFile)|numpy\.(?:load|loadtxt|genfromtxt)|openpyxl\.load_workbook|scipy\.io\.loadmat)$/.test(name)) { mark('reads', path, name); return [{ kind: 'resource', name: name.startsWith('openpyxl') ? 'workbook' : 'dataframe' }] }
        if (name === 'openpyxl.Workbook') return [{ kind: 'resource', name: 'workbook' }]
        if (/^(?:pandas\.ExcelWriter|numpy\.save|scipy\.io\.savemat|matplotlib\.pyplot\.savefig)$/.test(name)) { mark('writes', path, name); return [{ kind: 'resource', name: 'writer' }] }
        return unknown()
      }
      if (v.kind === 'method') {
        const {receiver: r, name} = v
        if (r.kind === 'dict' && name === 'get') {
          const keys = strings(args[0] ?? unknown())
          return unique(keys.length ? keys.flatMap(k => r.items.get(k) ?? args[1] ?? unknown()) : [...r.items.values()].flat())
        }
        if (r.kind === 'path') {
          if (name === 'resolve' || name === 'absolute' || name === 'expanduser') return [r]
          if (name === 'joinpath') { let paths = [r.text]; for (const arg of args) { const choices = strings(arg); if (!choices.length) return unknown(); paths = paths.flatMap(p => choices.map(c => normalize(p + '/' + c))).slice(0, 48) } return paths.flatMap(p => scalar(p, 'path')) }
          if (name === 'read_text' || name === 'read_bytes') { mark('reads', [r], 'Path.' + name); return unknown() }
          if (name === 'write_text' || name === 'write_bytes') { mark('writes', [r], 'Path.' + name); return unknown() }
          if (name === 'open') { const mode = strings(args[0] ?? kwargs.get('mode') ?? scalar('r'))[0] ?? ''; mark(/[wax+]/.test(mode) ? 'writes' : 'reads', [r], 'Path.open'); return [{ kind: 'resource', name: 'file' }] }
        }
        if (r.kind === 'unknown' && /^(read_text|read_bytes|write_text|write_bytes)$/.test(name)) mark(name.startsWith('read') ? 'reads' : 'writes', unknown(), name)
        if (r.kind === 'resource' && ((r.name === 'workbook' && name === 'save') || /^(to_csv|to_excel|to_json|to_pickle|savefig)$/.test(name))) mark('writes', args[0] ?? kwargs.get('path_or_buf') ?? kwargs.get('excel_writer') ?? unknown(), name)
        return unknown()
      }
      return unknown()
    }
    function truth(v: Value): boolean | undefined { if (v.length !== 1) return undefined; const a = v[0]; return a.kind === 'number' ? !!a.number : a.kind === 'string' ? !!a.text : undefined }
    function splitParams(n: Node): Node[][] { const out: Node[][] = []; let group: Node[] = []; for (const c of children(n)) { if (c.name === ',' || c.name === ')') { if (group[0]?.name === 'VariableName') out.push(group); group = [] } else if (c.name !== '(' && c.name !== '*') group.push(c) } return out }
    function merge(env: Map<string, Value>, branches: Map<string, Value>[]) { for (const name of new Set(branches.flatMap(b => [...b.keys()]))) env.set(name, unique(branches.flatMap(b => b.get(name) ?? unknown()))) }
    function block(node: Node, m: Module, env: Map<string, Value>): Value {
      const returns: Value = []
      for (const n of children(node)) {
        if (!spend()) break
        const parts = children(n)
        if (n.name === 'ImportStatement') imports(n, m, env)
        else if (n.name === 'FunctionDefinition') { const name = parts.find(c => c.name === 'VariableName'); if (name) env.set(m.text.slice(name.from, name.to), [{ kind: 'function', module: m, node: n }]) }
        else if (n.name === 'AssignStatement') { const op = parts.findIndex(c => c.name === 'AssignOp'); if (op >= 1 && parts[0].name === 'VariableName') env.set(m.text.slice(parts[0].from, parts[0].to), evaluate(parts[op + 1], m, env)); else for (const c of parts) if (c.name.endsWith('Expression')) evaluate(c, m, env) }
        else if (n.name === 'ReturnStatement') { returns.push(...evaluate(parts[1], m, env)); returned.add(env); break }
        else if (n.name === 'ForStatement') {
          const at = parts.findIndex(c => c.name === 'in'), body = parts.find(c => c.name === 'Body')
          const value = evaluate(parts[at + 1], m, env), items = value.flatMap(a => a.kind === 'list' ? a.items : [unknown()]).slice(0, 32)
          const scopes: Map<string, Value>[] = []
          for (const item of items.length ? items : [unknown()]) { const local = new Map(env); if (parts[1]?.name === 'VariableName') local.set(m.text.slice(parts[1].from, parts[1].to), item); if (body) returns.push(...block(body, m, local)); scopes.push(local) }
          merge(env, scopes)
        } else if (n.name === 'IfStatement') {
          const scopes: Map<string, Value>[] = []
          let mayContinue = true
          for (let i = 0; i < parts.length && mayContinue; i++) {
            if (parts[i].name !== 'if' && parts[i].name !== 'elif' && parts[i].name !== 'else') continue
            const isElse = parts[i].name === 'else', condition = isElse ? true : truth(evaluate(parts[i + 1], m, env))
            const body = parts[i + (isElse ? 1 : 2)]
            if (condition !== false && body?.name === 'Body') { const local = new Map(env); returns.push(...block(body, m, local)); scopes.push(local) }
            if (condition === true) mayContinue = false
          }
          if (mayContinue) scopes.push(new Map(env))
          merge(env, scopes)
          if (scopes.length && scopes.every(scope => returned.has(scope))) { returned.add(env); break }
        } else if (n.name === 'TryStatement' || n.name === 'WithStatement' || n.name === 'WhileStatement') {
          const scopes = [new Map(env)]
          for (const c of parts) { if (c.name === 'Body') { const local = new Map(env); returns.push(...block(c, m, local)); scopes.push(local) } else if (c.name.endsWith('Expression')) evaluate(c, m, env) }
          merge(env, scopes)
        } else if (n.name === 'ExpressionStatement') { for (const c of parts) evaluate(c, m, env) }
      }
      return returns
    }
    const module = load(normalize(source.path))
    // A standalone module card summarizes potential effects of its functions. Calls in other modules are specialized with their actual arguments.
    for (const value of module.env.values()) for (const v of value) if (v.kind === 'function' && v.module === module) invoke(v, [], new Map(), module)
    result.set(source.path, effects)
  }
  return result
}
