import { getMultiplicities } from '@dbml/parse'

/**
 * The parser leaves `~partial` markers unexpanded. A table's own settings win,
 * then the partial written last.
 */
export function mergePartials(database: any) {
  const refs = [...database.refs]
  const tables = database.tables.map((table: any) => {
    if (!table.partials.length) return table
    const taken = new Set<string>(table.fields.map((f: any) => f.name))
    const slots: any[] = [...table.fields]
    const used = [...table.partials].sort((a, b) => a.order - b.order)
    for (const { order } of used) slots.splice(order, 0, [])

    const merged = { ...table }
    const indexes: any[] = []
    const checks: any[] = []
    for (const { order, name } of used.reverse()) {
      const partial = database.tablePartials.find((p: any) => p.name === name)
      const added = partial.fields.filter((f: any) => !taken.has(f.name))
      for (const field of added) {
        taken.add(field.name)
        for (const ref of field.inline_refs) addRef(refs, table, field.name, ref)
      }
      slots[order] = added
      indexes.push(...partial.indexes)
      checks.push(...partial.checks)
      merged.note ??= partial.note
      merged.headerColor ??= partial.headerColor
    }
    return { ...merged, fields: slots.flat(), indexes: [...indexes, ...table.indexes], checks: [...checks, ...table.checks] }
  })
  return { ...database, tables, refs }
}

/** A ref written inside a partial belongs to every table that uses it. */
function addRef(refs: any[], table: any, column: string, target: any) {
  const [mine, theirs] = getMultiplicities(target.relation) ?? ['*', '*']
  const endpoints = [
    { schemaName: table.schemaName, tableName: table.name, fieldNames: [column], relation: mine },
    { ...target, relation: theirs },
  ]
  const key = (e: any) => `${e.schemaName ?? 'public'}.${e.tableName}(${e.fieldNames.join()})`
  const pair = (list: any[]) => list.map(key).sort().join()
  if (!refs.some((r) => pair(r.endpoints) === pair(endpoints))) refs.push({ endpoints })
}
