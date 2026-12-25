// CHECK and WHERE are SQL kept as written. The exporters quote their column
// names, so a name that only works quoted has to be quoted in there too.

/** column names people use that SQL takes for keywords */
const KEYWORDS = new Set('check column constraint default desc asc from grant group index key limit offset order primary references select table user'.split(' '))
// strings first, so that nothing inside them is taken for a name
const PART = /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]'"]*\]|[\p{L}_][\p{L}\p{N}_$]*|[^]/gu

const needsQuotes = (name: string) => !/^[a-z_][a-z0-9_$]*$/.test(name) || KEYWORDS.has(name)

export function quoteColumns(expression: string, columns: { name: string }[], quote: (name: string) => string): string {
  const names = new Set(columns.map((c) => c.name).filter(needsQuotes))
  if (!names.size) return expression
  return expression.replace(PART, (part: string, offset: number) => {
    if (part[0] === "'") return part
    const quoted = /^["`[]/.test(part) && part.length > 1
    const name = quoted ? part.slice(1, -1) : part
    if (!names.has(name)) return part
    // ARRAY[x] is a subscript, order(...) a function
    if (part[0] === '[' && /[\w\])]$/.test(expression.slice(0, offset))) return part
    if (!quoted && /^\s*\(/.test(expression.slice(offset + part.length))) return part
    return quote(name)
  })
}
