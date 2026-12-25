// Relations a database would refuse. The schema still reads and draws, so
// these are warnings, not errors.
import { lower, sameSet } from '../convert/relational'
import { plainInteger, splitType } from '../convert/sql/sql-types'
import { msg, type Message } from '../messages'
import type { Schema } from './model'

export function checkRelations(schema: Schema): Message[] {
  const { tables, fks } = lower(schema, () => {})
  return fks.flatMap(({ child, parent }) => {
    const target = tables.get(parent.table)!
    const where = `${child.table}(${child.columns.join(', ')})`
    const to = `${parent.table}(${parent.columns.join(', ')})`
    if (![target.pk, ...target.uniques.map((u) => u.columns)].some((key) => key.length && sameSet(key, parent.columns)))
      return [msg('check.fkNotKey', { where, target: to })]
    const written = (table: string, column: string) => {
      const c = tables.get(table)!.columns.find((x) => x.name === column)!
      return { shown: c.type, kind: c.enum?.name ?? plainInteger(splitType(c.base ?? c.type).base).replace(/^string$/, 'varchar') }
    }
    return child.columns.flatMap((column, i) => {
      const a = written(child.table, column)
      const b = written(parent.table, parent.columns[i])
      return a.kind === b.kind ? [] : [msg('check.fkType', { where: `${child.table}.${column}`, type: a.shown, target: `${parent.table}.${parent.columns[i]}`, targetType: b.shown })]
    })
  })
}
