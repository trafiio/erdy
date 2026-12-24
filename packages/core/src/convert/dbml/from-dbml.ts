import { createWarnings, type Locale } from '../../i18n'
import type { ImportColumn, ImportIndex, ImportModel, ImportRel, ImportTable } from '../import/model'
import { isExpression } from '../../schema/names'
import type { ReferentialAction } from '../../schema/model'

function defaultText(value: any): string | null {
  if (!value) return null
  const text = String(value.value)
  if (value.type === 'string') return `'${text.replaceAll("'", "''")}'`
  return text
}

// brackets are how an expression is told from a column
const asExpression = (text: string) => (isExpression(text) ? text : `(${text})`)

const schemaOf = (item: { schemaName?: string | null }) => item.schemaName ?? 'public'

/** `database` is the parser's raw data; its types do not cover what is read here. */
export function fromDbml(database: any, locale: Locale): ImportModel {
  const warnings = createWarnings(locale)
  const space = (s?: string) => (s && s !== 'public' ? `${s}.` : '')

  // keeps each schema's items together, in the order the schemas first appear
  const order = [...new Set([...database.enums, ...database.tables].map(schemaOf))]
  const rank = (item: any) => (order.indexOf(schemaOf(item)) + 1) || order.length + 1
  const bySchema = (items: any[]): any[] => [...items].sort((a, b) => rank(a) - rank(b))

  const enums = new Map<string, string[]>()
  const enumNames = new Map<string, string>()
  for (const e of bySchema(database.enums)) {
    let name = e.name.replace(/\W+/g, '_')
    while (enums.has(name)) name += '_2'
    enums.set(name, e.values.map((v: any) => v.name))
    enumNames.set(`${schemaOf(e)}.${e.name}`, name)
  }

  const tables = new Map<string, ImportTable>()
  for (const t of bySchema(database.tables)) {
    const schema = schemaOf(t)
    const columns = new Map<string, ImportColumn>()
    for (const f of t.fields)
      columns.set(f.name.toLowerCase(), {
        name: f.name,
        type: f.type.type_name,
        enumType: enumNames.get(`${f.type.schemaName ?? 'public'}.${f.type.type_name}`) ?? enumNames.get(`${schema}.${f.type.type_name}`),
        increment: !!f.increment,
        def: defaultText(f.dbdefault),
        pk: !!f.pk,
        unique: !!f.unique,
        nullable: !f.not_null && !f.pk,
        note: f.note?.value || '',
        checks: (f.checks ?? []).map((c: any) => c.expression),
      })
    const indexes: ImportIndex[] = []
    for (const index of t.indexes) {
      if (index.pk && index.columns.some((c: any) => c.type !== 'column')) warnings.warn('import.expressionIndex', { table: t.name })
      else if (index.pk) for (const c of index.columns) Object.assign(columns.get(c.value.toLowerCase())!, { pk: true, nullable: false })
      else indexes.push({ columns: index.columns.map((c: any) => (c.type === 'column' ? c.value : asExpression(c.value))), unique: !!index.unique, name: index.name || undefined, type: index.type || undefined })
    }
    tables.set(`${schema}.${t.name}`, {
      name: space(schema) + t.name, columns, indexes,
      checks: (t.checks ?? []).map((c: any) => c.expression), note: t.note?.value || '', color: t.headerColor || '', alias: t.alias || undefined,
    })
  }

  for (const block of database.records) {
    const table = tables.get(`${schemaOf(block)}.${block.tableName}`)
    if (!table) continue
    for (const values of block.values)
      (table.records ??= []).push(Object.fromEntries(block.columns.map((column: string, i: number) => [column, values[i]?.value ?? null])))
  }

  const rels: ImportRel[] = []
  for (const ref of bySchema(database.refs)) {
    const ends = ref.endpoints.map((e: any) => {
      const table = tables.get(`${schemaOf(e)}.${e.tableName}`)
      return { table: table!, columns: e.fieldNames.map((n: string) => table?.columns.get(n.toLowerCase())) as ImportColumn[], many: String(e.relation).includes('*') }
    })
    type DbmlEnd = { table: ImportTable; columns: ImportColumn[]; many: boolean }
    if (ends.some((e: DbmlEnd) => !e.table || e.columns.some((c) => !c))) {
      warnings.warn('import.missingRefTable')
      continue
    }
    let [child, parent] = ends as DbmlEnd[]
    const isPk = (e: DbmlEnd) => e.columns.every((c) => c.pk)
    let op: ImportRel['op'] = '>'
    if (child.many && parent.many) op = '<>'
    else if (!child.many && parent.many) [child, parent] = [parent, child]
    else if (!child.many && !parent.many) {
      op = '-'
      if (isPk(child) && !isPk(parent)) [child, parent] = [parent, child]
    }
    rels.push({ op, child: child.table, columns: child.columns, parent: parent.table, parentColumns: parent.columns, onDelete: ref.onDelete as ReferentialAction | undefined, onUpdate: ref.onUpdate as ReferentialAction | undefined })
  }

  const groups: NonNullable<ImportModel['groups']> = {}
  for (const g of bySchema(database.tableGroups)) {
    const list = g.tables.map((t: any) => tables.get(`${schemaOf(t)}.${t.name}`)?.name).filter(Boolean) as string[]
    const note = g.note?.value
    groups[g.name] = g.color || note ? { tables: list, ...(g.color && { color: g.color }), ...(note && { note }) } : list
  }
  const { name, database_type: target, note } = database.project ?? {}
  const project = { name: name || '', database: target || '', note: note?.value || '' }
  const notes = Object.fromEntries(database.notes.map((n: any) => [n.name, n.content]))
  return { enums, tables: [...tables.values()], rels, groups, project, notes, warnings }
}
