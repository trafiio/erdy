export interface Token {
  kind: 'string' | 'body' | 'ident' | 'word' | 'punct'
  value: string
  /** Upper-cased keyword or punctuation; empty for quoted names and strings. */
  up: string
  start: number
  end: number
  /** first on its line */
  newline: boolean
}

/** The lexical rules that differ between databases. */
export interface Lexicon {
  readonly lineComment: RegExp
  readonly stringPattern: RegExp
  readonly identPatterns: readonly RegExp[]
  unescapeString(value: string): string
}

export function tokenize(source: string, lexicon: Lexicon): Token[] {
  type Pattern = [Token['kind'] | 'space', RegExp]
  const patterns: Pattern[] = [
    ['space', /\s+/y],
    ['space', lexicon.lineComment],
    ['space', /\/\*[\s\S]*?(\*\/|$)/y],
    ['string', lexicon.stringPattern],
    ['body', /\$(\w*)\$[\s\S]*?\$\1\$/y],
    ...lexicon.identPatterns.map((re): Pattern => ['ident', re]),
    ['word', /[\p{L}\p{N}_$#@]+(\.\d+)?/uy],
    ['punct', /::|\|\||<>|<=|>=|!=|[\s\S]/y],
  ]
  const tokens: Token[] = []
  let pos = 0
  let newline = true
  while (pos < source.length) {
    for (const [kind, re] of patterns) {
      re.lastIndex = pos
      const m = re.exec(source)
      if (!m) continue
      const text = m[0]
      if (kind === 'space') newline ||= text.includes('\n')
      else {
        let value = text
        if (kind === 'ident') {
          const end = text.at(-1)!
          value = text.slice(1, -1).replaceAll(end + end, end)
        } else if (kind === 'string') {
          value = lexicon.unescapeString(text.slice(text.indexOf("'") + 1, -1).replaceAll("''", "'"))
        }
        tokens.push({ kind, value, up: kind === 'word' ? text.toUpperCase() : kind === 'punct' ? text : '', start: pos, end: pos + text.length, newline })
        newline = false
      }
      pos += text.length
      break
    }
  }
  return tokens
}

/** Words that start a statement, never a line of an index condition. */
const AFTER_INDEX = ['INSERT', 'UPDATE', 'DELETE', 'SELECT', 'SET', 'DROP', 'GRANT', 'REVOKE', 'COMMENT', 'DECLARE', 'IF', 'BEGIN', 'PRINT', 'USE']

/** Splits into statements, also in scripts without ";". */
export function statements(tokens: Token[]): Token[][] {
  const out: Token[][] = []
  let current: Token[] = []
  let depth = 0
  const flush = () => {
    if (current.length) out.push(current)
    current = []
    depth = 0
  }
  tokens.forEach((t, i) => {
    const next = tokens[i + 1]?.up
    const alone = t.newline && (!tokens[i + 1] || tokens[i + 1].newline)
    if ((t.up === 'GO' || t.up === '/') && alone) return flush()
    if (depth === 0 && t.up === ';') return flush()
    // scripts without ";"
    if (depth === 0 && t.newline && ((t.up === 'CREATE') || (t.up === 'ALTER' && next === 'TABLE') || t.up === 'EXEC')) flush()
    // CREATE [UNIQUE] [NONCLUSTERED] INDEX ... WHERE
    if (depth === 0 && t.newline && AFTER_INDEX.includes(t.up) && current[0]?.up === 'CREATE' && current.slice(1, 4).some((x) => x.up === 'INDEX')) flush()
    if (t.up === '(') depth++
    if (t.up === ')') depth--
    current.push(t)
  })
  flush()
  return out
}
