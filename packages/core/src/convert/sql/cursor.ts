import type { Token } from './tokenize'

/** Reads the tokens of one statement or one pair of parentheses. */
export class Cursor {
  tokens: Token[]
  source: string
  i = 0
  constructor(tokens: Token[], source: string) {
    this.tokens = tokens
    this.source = source
  }
  get done() { return this.i >= this.tokens.length }
  peek(n = 0): string { return this.tokens[this.i + n]?.up ?? '' }
  next() { return this.tokens[this.i++] }
  take(...words: string[]) {
    if (!words.every((w, n) => this.peek(n) === w)) return false
    this.i += words.length
    return true
  }
  /** Content of the parentheses at the current position, without them. */
  group(): Cursor | null {
    if (this.peek() !== '(') return null
    let depth = 0
    const start = this.i
    do {
      const up = this.next().up
      if (up === '(') depth++
      if (up === ')') depth--
    } while (depth > 0 && !this.done)
    return new Cursor(this.tokens.slice(start + 1, this.i - 1), this.source)
  }
  split(): Cursor[] {
    const parts: Token[][] = [[]]
    let depth = 0
    for (const t of this.tokens.slice(this.i)) {
      if (t.up === '(') depth++
      if (t.up === ')') depth--
      if (depth === 0 && t.up === ',') parts.push([])
      else parts.at(-1)!.push(t)
    }
    return parts.filter((p) => p.length).map((p) => new Cursor(p, this.source))
  }
  raw(from = 0, to = this.tokens.length) {
    return to > from ? this.source.slice(this.tokens[from].start, this.tokens[to - 1].end) : ''
  }
  name() {
    const parts = [this.next()?.value ?? '']
    while (this.take('.')) parts.push(this.next()?.value ?? '')
    return parts
  }
}
