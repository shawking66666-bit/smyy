/** Split Python call arguments without treating nested commas or quoted text as separators. */
function argumentsAt(text: string, start: number): { args: string[]; end: number } | undefined {
  const args: string[] = []
  let depth = 0
  let quote = ''
  let part = start
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '#') {
      const end = text.indexOf('\n', i)
      if (end < 0) return undefined
      i = end
    } else if (ch === '"' || ch === "'") quote = ch
    else if ('([{'.includes(ch)) depth += 1
    else if (ch === ')' && depth === 0) {
      const last = text.slice(part, i).trim()
      if (last) args.push(last)
      return { args, end: i }
    } else if (')]}'.includes(ch)) depth -= 1
    else if (ch === ',' && depth === 0) {
      args.push(text.slice(part, i).trim())
      part = i + 1
    }
  }
  return undefined
}

/** Find real calls outside strings and comments; never evaluate the Python source. */
export function pythonCalls(text: string, name: string): string[][] {
  const calls: string[][] = []
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '\\') i += 1
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '#') {
      const end = text.indexOf('\n', i)
      if (end < 0) break
      i = end
    } else if (ch === '"' || ch === "'") quote = ch
    else if (text.startsWith(name, i) && !/[\w.]/.test(text[i - 1] || '')) {
      const rest = text.slice(i + name.length)
      const open = /^\s*\(/.exec(rest)
      if (!open) continue
      const call = argumentsAt(text, i + name.length + open[0].length)
      if (!call) continue
      calls.push(call.args)
      i = call.end
    }
  }
  return calls
}

/** Resolve literals, known variables and os.path.join; unknown leading bases are omitted. */
export function pythonPath(expression: string, vars: Map<string, string>): string | undefined {
  const value = expression.trim()
  const literal = /^(?:r)?(["'])([^"'\n]*)\1$/.exec(value)
  if (literal) return literal[2].replace(/\\\\/g, '\\').replace(/\\/g, '/')
  if (vars.has(value)) return vars.get(value)
  if (/^os\.getcwd\(\s*\)$/.test(value)) return ''
  if (!/^os\.path\.join\s*\(/.test(value) || !value.endsWith(')')) return undefined
  const open = value.indexOf('(')
  const call = argumentsAt(value, open + 1)
  if (!call || call.end !== value.length - 1) return undefined
  const parts: string[] = []
  for (let i = 0; i < call.args.length; i += 1) {
    const resolved = pythonPath(call.args[i], vars)
    if (resolved === undefined) {
      if (i === 0 && call.args.length > 1) continue
      return undefined
    }
    if (resolved.startsWith('/') || /^[A-Za-z]:\//.test(resolved)) parts.length = 0
    if (resolved) parts.push(resolved)
  }
  return parts.length ? parts.join('/') : undefined
}
