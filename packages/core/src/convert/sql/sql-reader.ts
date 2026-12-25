// Tolerant DDL reader: keeps what matters to a diagram and skips the rest.
import { createWarnings, type Locale } from '../../i18n'
import type { Actions } from '../../schema/model'
import type { ImportColumn, ImportIndex, ImportModel, ImportRel, ImportTable } from '../import/model'
import { Cursor } from './cursor'
import { statements, tokenize, type Lexicon, type Token } from './tokenize'

export interface SchemaLookup {
  table: (parts: string[]) => ImportTable | undefined
  column: (table: ImportTable | undefined, name: string) => ImportColumn | undefined
}

/** What a database adds to the common DDL. */
export interface SqlSyntax extends Lexicon {
  /** A statement the common reader does not know. */
  readStatement(c: Cursor, lookup: SchemaLookup): void
  /** An index the database creates on its own for a foreign key. */
  isImplicitIndex(index: ImportIndex, foreignKey?: string): boolean
}

/** A foreign key waiting until all tables are known. */
interface PendingRel extends Actions {
  child: ImportTable
  columns: string[]
  name?: string
  parent: string[]
  parentColumns: string[] | null
}

const STOP = new Set(('NOT NULL DEFAULT PRIMARY UNIQUE REFERENCES CHECK CONSTRAINT AUTO_INCREMENT IDENTITY GENERATED COMMENT COLLATE ' +
  'ON ENABLE DISABLE AS KEY CHARSET SPARSE ROWGUIDCOL').split(' '))

const columnList = (group: Cursor) => group.split().map((c) => ({ name: c.tokens[0].value, simple: !c.tokens[1] || ['ASC', 'DESC', 'COLLATE', '('].includes(c.tokens[1].up), tokens: c.tokens.slice(1) }))
const names = (group: Cursor) => columnList(group).map((c) => c.name)

/** What an index says about its columns that a diagram does not keep. */
function keyOptions(columns: ReturnType<typeof columnList>) {
  const found = new Set<string>()
  for (const { tokens } of columns)
    for (const t of tokens) {
      if (t.up === 'DESC') found.add('DESC')
      else if (t.up === 'COLLATE') found.add('COLLATE')
      else if (t.up === '(') found.add('prefix length')
    }
  return [...found]
}

const method = (c: Cursor) => {
  const name = c.next().value.toLowerCase()
  return name === 'btree' ? undefined : name
}

function actions(c: Cursor) {
  const out: Actions = {}
  while (c.peek() === 'ON' && ['DELETE', 'UPDATE'].includes(c.peek(1))) {
    c.next()
    const key = c.next().up === 'DELETE' ? 'onDelete' : 'onUpdate'
    if (c.take('CASCADE')) out[key] = 'cascade'
    else if (c.take('RESTRICT')) out[key] = 'restrict'
    else if (c.take('SET', 'NULL')) out[key] = 'set null'
    else if (c.take('SET', 'DEFAULT')) out[key] = 'set default'
    else if (c.take('NO', 'ACTION')) out[key] = 'no action'
  }
  return out
}

/** What a script creates that a diagram has no place for. */
function skippedObject(c: Cursor) {
  // MySQL writes DEFINER=user@host and other clauses before the keyword
  const head = c.tokens.slice(c.i, c.i + 12).map((t) => t.up)
  if (['TABLE', 'INDEX', 'TYPE'].includes(head[0])) return undefined
  return head.find((w) => ['VIEW', 'TRIGGER', 'FUNCTION', 'PROCEDURE', 'EXTENSION', 'POLICY', 'DOMAIN'].includes(w))
}

/** Reads exactly one expression (for DEFAULT). */
function expression(c: Cursor) {
  const start = c.i
  const primary = () => {
    if (c.take('-') || c.take('+')) { /* sign */ }
    if (c.peek() === '(') return c.group()
    c.next()
    while (c.take('.')) c.next()
    if (c.peek() === '(') c.group()
  }
  primary()
  for (;;) {
    if (c.take('::')) {
      c.next()
      while (['VARYING', 'PRECISION', 'WITH', 'WITHOUT', 'TIME', 'ZONE'].includes(c.peek())) c.next()
      if (c.peek() === '(') c.group()
      if (c.take('[')) c.take(']')
    } else if (['+', '-', '*', '/', '||'].includes(c.peek())) {
      c.next()
      primary()
    } else break
  }
  return c.raw(start, c.i)
}

function normalizeDefault(raw: string, type: string): string | null {
  let value = raw.trim()
  while (/^\(.*\)$/s.test(value)) value = value.slice(1, -1).trim()
  value = value.replace(/::[\w ]+(\([^)]*\))?(\[\])?$/, '').replace(/^N(?=')/i, '')
  if (/^null$/i.test(value)) return null
  if (/^(now\(\)|getdate\(\)|sysdatetime\(\)|systimestamp|sysdate|current_timestamp(\(\d*\))?)$/i.test(value)) return 'now()'
  if (/^(gen_random_uuid\(\)|newid\(\)|uuid\(\)|uuid_generate_v4\(\)|lower\(rawtohex\(sys_guid\(\)\)\))$/i.test(value)) return 'uuid()'
  if (/^(bit|bool|boolean|tinyint\(1\)|number\(1\))$/i.test(type)) {
    const flag = /^(b?'?(1|true)'?)$/i.test(value) ? 'true' : /^(b?'?(0|false)'?)$/i.test(value) ? 'false' : null
    if (flag) return flag
  }
  return value
}

function closing(tokens: Token[]) {
  let depth = 0
  return tokens.findIndex((t) => (t.up === '(' ? depth++ : t.up === ')' ? depth-- : 1) && depth === 0)
}

/** At the top level only. */
function split(tokens: Token[], word: string) {
  const out: Token[][] = [[]]
  let depth = 0
  for (const t of tokens) {
    if (t.up === '(') depth++
    else if (t.up === ')') depth--
    if (depth === 0 && t.up === word) out.push([])
    else out.at(-1)!.push(t)
  }
  return out
}

function skipsNullKey(tokens: Token[], columns: string[]) {
  let term = tokens
  while (term[0]?.up === '(' && closing(term) === term.length - 1) term = term.slice(1, -1)
  const [column, ...rest] = term
  return rest.map((t) => t.up).join(' ') === 'IS NOT NULL' && columns.some((c) => c.toLowerCase() === column.value.toLowerCase())
}

/** CHECK (col IN ('a','b')) is how Oracle and SQL Server emulate enums. */
function enumCheck(group: Cursor) {
  const [col, op] = group.tokens
  if (!col || op?.up !== 'IN') return null
  const c = new Cursor(group.tokens.slice(2), group.source)
  const inner = c.group()
  if (!inner || !c.done) return null
  const values = inner.split()
  if (!values.length || values.some((v) => v.tokens.length !== 1 || v.tokens[0].kind !== 'string')) return null
  return { column: col.value, values: values.map((v) => v.tokens[0].value) }
}

export function readSql(source: string, syntax: SqlSyntax, locale: Locale): ImportModel {
  const enums = new Map<string, string[]>()
  const tables = new Map<string, ImportTable>()
  const rels: PendingRel[] = []
  const warnings = createWarnings(locale)

  const all = statements(tokenize(source, syntax))
  // multi-database mysqldump: unqualified tables belong to the last USE
  const uses = new Set(all.filter((s) => s[0].up === 'USE').map((s) => s[1]?.value))
  let current: string | null | undefined = null

  const keyOf = (parts: string[]) => {
    const [schema, table] = parts.length > 1 ? parts.slice(-2) : [current, parts[0]]
    const space = schema && !/^(public|dbo)$/i.test(schema) ? schema : null
    return { key: `${space ?? ''}.${table}`.toLowerCase(), name: space ? `${space}.${table}` : table, space, table }
  }
  const find = (parts: string[]) => tables.get(keyOf(parts).key) ?? (parts.length === 1 && !current ? [...tables.values()].find((t) => t.short === parts[0].toLowerCase()) : undefined)
  const column = (table: ImportTable | undefined, name: string) => table?.columns.get(name.toLowerCase())
  const addEnum = (name: string, values: string[]) => {
    let id = name.replace(/\W+/g, '_')
    while (enums.has(id) && enums.get(id)!.join('\0') !== values.join('\0')) id += '_2'
    enums.set(id, values)
    return id
  }
  const applyEnumCheck = (table: ImportTable, group: Cursor) => {
    const found = enumCheck(group)
    const col = found && column(table, found.column)
    if (col) col.enumType = addEnum(`${table.short}_${col.name}`, found.values)
    return !!col
  }
  const markPk = (table: ImportTable, cols: string[]) => {
    for (const c of cols) if (column(table, c)) Object.assign(column(table, c)!, { pk: true, nullable: false })
  }
  const addUnique = (table: ImportTable, cols: string[], name?: string) => {
    if (cols.length === 1 && column(table, cols[0])) column(table, cols[0])!.unique = true
    else table.indexes.push({ columns: cols, unique: true, name })
  }

  /** Strips dialect syntax from a CHECK so other databases accept it. */
  const portable = (group: Cursor) => {
    let out = ''
    let end: number | null | undefined = null
    for (let i = 0; i < group.tokens.length; i++) {
      const t = group.tokens[i]
      if (t.up === '::') {
        i++
        while (['VARYING', 'PRECISION'].includes(group.tokens[i + 1]?.up ?? '')) i++
        end = group.tokens[i]?.end
        continue
      }
      if (end != null) out += source.slice(end, t.start)
      out += t.kind === 'ident' && /^[A-Za-z_]\w*$/.test(t.value) ? t.value : source.slice(t.start, t.end)
      end = t.end
    }
    return out
  }

  function references(c: Cursor, child: ImportTable, columns: string[], name?: string) {
    let parent = c.name()
    if (parent.length === 1 && current) parent = [current, ...parent]
    const group = c.group()
    rels.push({ child, columns, name, parent, parentColumns: group && names(group), ...actions(c) })
  }

  const lost = (table: ImportTable, clause: string) => warnings.warn('import.skipped', { table: table.name, clause })

  /** Clauses after a key that change how it behaves. */
  function keyClauses(c: Cursor, table: ImportTable) {
    let type: string | undefined
    while (!c.done) {
      if (c.take('USING') && !c.take('INDEX')) type = method(c)
      else if (c.take('DEFERRABLE')) lost(table, 'DEFERRABLE')
      else if (c.peek() === '(') c.group()
      else c.next()
    }
    return type
  }

  /** Table-level constraint; false means the item is a column. */
  function constraint(c: Cursor, table: ImportTable) {
    let name: string | undefined
    const start = c.i
    if (c.take('CONSTRAINT') && !['PRIMARY', 'UNIQUE', 'FOREIGN', 'CHECK'].includes(c.peek())) name = c.next().value
    const skip = () => { while (!c.done && c.peek() !== '(') c.next() }
    if (c.take('PRIMARY', 'KEY')) {
      skip()
      markPk(table, names(c.group()!))
    } else if (c.take('FOREIGN', 'KEY')) {
      skip()
      const cols = names(c.group()!)
      if (c.take('REFERENCES')) {
        references(c, table, cols, name)
        keyClauses(c, table)
      }
    } else if (c.take('UNIQUE')) {
      if (!c.take('KEY')) c.take('INDEX')
      if (c.peek() !== '(' && !['CLUSTERED', 'NONCLUSTERED'].includes(c.peek())) name = c.next().value
      skip()
      addUnique(table, names(c.group()!), name)
      keyClauses(c, table)
    } else if (c.take('CHECK')) {
      const group = c.group()
      if (group && !applyEnumCheck(table, group)) table.checks.push(portable(group))
    } else if ((c.peek() === 'KEY' || c.peek() === 'INDEX') && (c.peek(1) === '(' || c.peek(2) === '(')) {
      c.next()
      if (c.peek() !== '(' && c.peek() !== 'USING') name = c.next().value
      let type = c.take('USING') ? method(c) : undefined
      const columns = columnList(c.group()!)
      for (const option of keyOptions(columns)) lost(table, option)
      type = keyClauses(c, table) ?? type
      table.indexes.push({ columns: columns.map((x) => x.name), name, type })
    } else if (['FULLTEXT', 'SPATIAL', 'EXCLUDE', 'LIKE', 'PERIOD'].includes(c.peek())) {
      warnings.warn('import.skipped', { table: table.name, clause: c.peek() })
    } else {
      c.i = start
      return false
    }
    return true
  }

  function columnDef(c: Cursor, table: ImportTable) {
    const nameToken = c.next()
    const col: ImportColumn = { name: nameToken.value, type: '', def: null, pk: false, unique: false, nullable: true, note: '', checks: [] }
    const parts: string[] = []
    let enumValues: string[] | null = null
    while (!c.done) {
      const up = c.peek()
      if (up === '(') {
        const group: Cursor = c.group()!
        if (/^enum$/i.test(parts.at(-1) ?? '')) enumValues = group.split().map((v) => v.tokens[0].value)
        else if (parts.length) parts[parts.length - 1] += `(${group.tokens.map((t) => t.value).join('')})`
        continue
      }
      if (STOP.has(up) || (up === 'CHARACTER' && c.peek(1) === 'SET')) break
      const t = c.next()!
      if (t.up === '[' || t.up === ']') parts[parts.length - 1] += t.up
      else if (t.up === '.') parts[parts.length - 1] = c.next().value // schema.type_name
      else parts.push(t.value)
    }
    col.type = parts.join(' ')
    if (enumValues) col.enumType = addEnum(`${table.short}_${col.name}`, enumValues)
    let rawDefault: string | null = null
    table.columns.set(col.name.toLowerCase(), col)
    while (!c.done) {
      if (c.take('NOT', 'NULL')) col.nullable = false
      else if (c.take('NULL')) col.nullable = true
      else if (c.take('DEFAULT')) {
        c.take('ON', 'NULL')
        rawDefault = expression(c)
      } else if (c.take('PRIMARY', 'KEY')) markPk(table, [col.name])
      else if (c.take('UNIQUE')) {
        c.take('KEY')
        col.unique = true
      } else if (c.take('REFERENCES')) references(c, table, [col.name])
      else if (c.take('CHECK')) {
        const group = c.group()
        if (group && !applyEnumCheck(table, group)) col.checks.push(portable(group))
      } else if (c.take('AUTO_INCREMENT') || c.take('AUTOINCREMENT')) col.increment = true
      else if (c.take('IDENTITY')) {
        c.group()
        col.increment = true
      } else if (c.take('GENERATED')) {
        while (!c.done && !['AS'].includes(c.peek())) c.next()
        c.take('AS')
        if (c.take('IDENTITY')) {
          c.group()
          col.increment = true
        } else {
          c.group()
          warnings.warn('import.computed', { column: `${table.name}.${col.name}` })
        }
      } else if (c.take('COMMENT')) col.note = c.next().value
      else if (c.take('ON', 'UPDATE')) {
        expression(c)
        warnings.warn('import.onUpdate', { column: `${table.name}.${col.name}` })
      } else if (c.take('COLLATE')) {
        lost(table, 'COLLATE')
        c.next()
      } else if (c.take('CHARACTER', 'SET') || c.take('CHARSET')) {
        lost(table, 'CHARACTER SET')
        c.next()
      } else if (c.take('DEFERRABLE')) lost(table, 'DEFERRABLE')
      else if (c.take('CONSTRAINT')) c.next()
      else c.next()
    }
    if (rawDefault != null) {
      if (/^\(*nextval\(/i.test(rawDefault)) col.increment = true
      else col.def = normalizeDefault(rawDefault, col.type)
      if (/^(decimal|numeric|float|double|int|bigint|smallint|tinyint)/i.test(col.type)) col.def = col.def?.replace(/^'(-?\d+(\.\d+)?)'$/, '$1') ?? null
    }
  }

  function createTable(c: Cursor) {
    c.take('IF', 'NOT', 'EXISTS')
    const { key, name, table: short } = keyOf(c.name())
    const body = c.group()
    if (!body) return
    const table: ImportTable = { name, short: short.toLowerCase(), columns: new Map(), indexes: [], checks: [], note: '' }
    tables.set(key, table)
    const items = body.split()
    // columns first: constraints may name columns declared below
    const later: Cursor[] = []
    for (const item of items) {
      const probe = item.peek()
      if (['CONSTRAINT', 'PRIMARY', 'FOREIGN', 'UNIQUE', 'CHECK', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL', 'EXCLUDE', 'LIKE', 'PERIOD'].includes(probe) && item.tokens[0].kind === 'word') later.push(item)
      else columnDef(item, table)
    }
    for (const item of later) if (!constraint(item, table)) columnDef(item, table)
    while (!c.done) {
      if (c.take('COMMENT')) {
        c.take('=')
        table.note = c.next().value
      } else c.next()
    }
  }

  /** WHERE of a partial index, without the parts that only skip NULL keys of a unique one. */
  function condition(c: Cursor, columns: string[], unique: boolean) {
    while (!c.done && c.peek() !== 'WHERE') if (c.peek() === '(') c.group()
    else c.next()
    if (!c.take('WHERE')) return undefined
    const start = c.i
    while (!c.done && !(c.peek() === 'WITH' && c.peek(1) === '(') && c.peek() !== 'ON') if (c.peek() === '(') c.group()
    else c.next()
    let tokens = c.tokens.slice(start, c.i)
    while (tokens[0]?.up === '(' && closing(tokens) === tokens.length - 1) tokens = tokens.slice(1, -1)
    if (!tokens.length) return undefined
    // a unique index already lets NULL keys repeat, except in SQL Server, whose export adds this back
    const terms = split(tokens, 'AND')
    const kept = unique && split(tokens, 'OR').length === 1 ? terms.filter((t) => !skipsNullKey(t, columns)) : terms
    if (!kept.length) return undefined
    return kept.map((t) => portable(new Cursor(t, c.source))).join(' AND ')
  }

  function createIndex(c: Cursor, unique: boolean) {
    c.take('CONCURRENTLY')
    c.take('IF', 'NOT', 'EXISTS')
    const name = c.peek() === 'ON' || c.peek() === 'USING' ? undefined : c.name().at(-1)
    let type = c.take('USING') ? method(c) : undefined
    if (!c.take('ON')) return
    c.take('ONLY')
    const table = find(c.name())
    if (c.take('USING')) type = method(c)
    const group = c.group()
    if (!table || !group) return
    const cols = columnList(group)
    if (cols.some((x) => !x.simple || !column(table, x.name))) return void warnings.warn('import.expressionIndex', { table: table.name })
    const list = cols.map((x) => x.name)
    for (const option of keyOptions(cols)) lost(table, option)
    for (let i = c.i; i < c.tokens.length && c.tokens[i].up !== 'WHERE'; i++) {
      if (c.tokens[i].up === 'INCLUDE') lost(table, 'INCLUDE')
      if (c.tokens[i].up === 'DISTINCT') lost(table, 'NULLS NOT DISTINCT')
      // MySQL names the method after the columns
      if (c.tokens[i].up === 'USING' && c.tokens[i + 1]) type = c.tokens[i + 1].value.toLowerCase() === 'btree' ? undefined : c.tokens[i + 1].value.toLowerCase()
    }
    const where = condition(c, list, unique)
    if (type && !where) table.indexes.push({ columns: list, unique: unique || undefined, name, type })
    else if (where) table.indexes.push({ columns: list, unique: unique || undefined, name, type, where })
    else if (unique) addUnique(table, list, list.length > 1 ? name : undefined)
    else table.indexes.push({ columns: list, name })
  }

  function alterTable(c: Cursor) {
    c.take('IF', 'EXISTS')
    c.take('ONLY')
    const table = find(c.name())
    if (!table) return
    if (!c.take('WITH', 'CHECK')) c.take('WITH', 'NOCHECK')
    if (c.take('ALTER', 'COLUMN') || c.take('ALTER')) {
      const col = column(table, c.next().value)
      if (col && c.take('SET', 'DEFAULT')) {
        const raw = expression(c)
        if (/^nextval\(/i.test(raw)) col.increment = true
        else col.def = normalizeDefault(raw, col.type)
      } else if (col && c.take('SET', 'NOT', 'NULL')) col.nullable = false
      return
    }
    if (!c.take('ADD')) return
    // Oracle: ADD ( ... , ... )
    const items = c.peek() === '(' ? c.group()!.split() : c.split()
    for (const item of items) {
      item.take('ADD')
      item.take('COLUMN')
      if (!constraint(item, table)) columnDef(item, table)
    }
  }

  function comment(c: Cursor) {
    const kind = c.next()?.up
    const parts = c.name()
    if (!c.take('IS')) return
    const text = c.next()?.value ?? ''
    if (kind === 'TABLE') {
      const table = find(parts)
      if (table) table.note = text
    } else if (kind === 'COLUMN') {
      const col = column(find(parts.slice(0, -1)), parts.at(-1)!)
      if (col) col.note = text
    }
  }

  for (const tokens of all) {
    const c = new Cursor(tokens, source)
    if (c.take('USE')) current = uses.size > 1 ? c.next().value : null
    else if (c.take('CREATE')) {
      c.take('OR', 'REPLACE')
      while (['GLOBAL', 'LOCAL', 'TEMPORARY', 'TEMP', 'UNLOGGED'].includes(c.peek())) c.next()
      const unique = c.take('UNIQUE')
      if (!c.take('CLUSTERED')) c.take('NONCLUSTERED')
      if (c.take('TABLE')) createTable(c)
      else if (c.take('INDEX')) createIndex(c, unique)
      else if (skippedObject(c)) warnings.warn('import.skippedObject', { kind: skippedObject(c)! })
      else if (c.take('TYPE')) {
        const name = c.name().at(-1)
        const group = c.take('AS', 'ENUM') && c.group()
        if (group) addEnum(name!, group.split().map((v) => v.tokens[0].value))
      }
    } else if (c.peek() === 'GRANT') warnings.warn('import.skippedObject', { kind: 'GRANT' })
    else if (c.take('ALTER', 'TABLE')) alterTable(c)
    else if (c.take('COMMENT', 'ON')) comment(c)
    else syntax.readStatement(c, { table: find, column })
  }

  const resolved: ImportRel[] = []
  for (const rel of rels) {
    const parent = find(rel.parent)
    const parentColumns = rel.parentColumns ?? (parent && [...parent.columns.values()].filter((c) => c.pk).map((c) => c.name))
    const own = rel.columns.map((n) => column(rel.child, n))
    const theirs = parentColumns?.map((n) => column(parent, n))
    if (!parent || !theirs?.length || [...own, ...theirs].some((c) => !c) || own.length !== theirs.length) {
      warnings.warn('import.missingForeignKey', { child: rel.child.name, parent: String(rel.parent.at(-1)) })
      continue
    }
    rel.child.indexes = rel.child.indexes.filter((i) => !syntax.isImplicitIndex(i, rel.name))
    // op is decided in the loop below
    resolved.push({ op: '>', child: rel.child, columns: own as ImportColumn[], parent, parentColumns: theirs as ImportColumn[], onDelete: rel.onDelete, onUpdate: rel.onUpdate })
  }
  // one-to-one: a single foreign key column that is also unique
  for (const rel of resolved) {
    const [col] = rel.columns
    const solePk = col.pk && [...rel.child.columns.values()].filter((c) => c.pk).length === 1
    rel.op = rel.columns.length === 1 && (col.unique || solePk) ? '-' : '>'
    if (rel.op === '-') col.unique = false
  }
  return { enums, tables: [...tables.values()], rels: resolved, warnings }
}
