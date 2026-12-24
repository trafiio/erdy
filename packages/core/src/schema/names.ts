/** "schema.table" -> ["schema", "table"]; null schema when there is none. */
export const splitName = (name: string): [string | null, string] => {
  const dot = name.indexOf('.')
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [null, name]
}

/** Removes the quotes around a string default. */
export const unquote = (s: string): string => {
  if (/^'.*'$/.test(s)) return s.slice(1, -1).replaceAll("''", "'")
  if (/^".*"$/.test(s)) return s.slice(1, -1).replace(/\\(["\\])/g, '$1')
  return s
}

/** A name as written in a relation: parts with spaces are quoted. */
export const quoteName = (name: string): string =>
  splitName(name).filter((part) => part !== null).map((part) => (/\s/.test(part) ? `"${part}"` : part)).join('.')

export const stripQuotes = (name: string): string => name.replaceAll('"', '')

/** An index part with brackets is an SQL expression; column names cannot have them. */
export const isExpression = (part: string): boolean => part.includes('(')
