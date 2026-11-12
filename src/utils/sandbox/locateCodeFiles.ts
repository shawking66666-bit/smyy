interface CodeFileHint {
  reference: string
  candidates: string[]
}

export function locateCodeFiles(text: string, workspacePaths: readonly string[]): CodeFileHint[] {
  const normalize = (path: string) => path.replace(/\\/g, '/').replace(/^\.\//, '')
  const frames = [...text.matchAll(/\bFile ["']([^"'\r\n]+)["'], line (\d+)/g)]
  const references = frames.length
    ? frames.map(([, path, line]) => ({ path, reference: `${path}:${line}` }))
    : [...text.matchAll(/(?<![\p{L}\p{N}_./\\-])(?:[\p{L}\p{N}_.-]+[/\\])*[\p{L}\p{N}_.-]+\.[a-z0-9]+\b/giu)]
      .map(([path]) => ({ path, reference: path }))
  const hints = new Map<string, CodeFileHint>()
  for (const { path, reference } of references) {
    const source = normalize(path).replace(/^\/workspace\//, '')
    if (source.startsWith('<')) continue
    const exact = workspacePaths.filter(candidate => normalize(candidate) === source)
    const candidates = exact.length ? exact : workspacePaths.filter(candidate => {
      const target = normalize(candidate)
      return target.endsWith('/' + source) || (target.includes('/') && source.endsWith('/' + target))
    })
    if (candidates.length) hints.set(reference, { reference, candidates: [...new Set(candidates)] })
  }
  return [...hints.values()].slice(-8)
}
