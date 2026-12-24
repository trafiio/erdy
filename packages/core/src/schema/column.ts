import { stripQuotes } from './names'
import type { Actions, Column, RelationOp, ReferentialAction } from './model'

const TYPE = /^([A-Za-z_]\w*(?:\s*\([^)]*\))?(?:\[\])?)(\?)?(?=\s|$)/
const ACTION = /(^|\s)(delete|update):\s*(cascade|restrict|set-null|set-default|no-action)(?=\s|$)/g
const DEFAULT = /(?:^|\s)=\s*('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|.+?)(?=\s+(?:pk|unique|<>|[<>-])(?:\s|$)|$)/
// target: table.column or schema.table.column, names with spaces in "quotes"
const NAME = '(?:"[^"]+"|[^\\s.<>()"]+)'
const REF = new RegExp(`(^|\\s)(<>|>|<|-)\\s*((?:${NAME}\\.)?${NAME})\\.(${NAME})(?=\\s|$)`, 'g')

export function takeActions(text: string) {
  const actions: Actions = {}
  const rest = text.replace(ACTION, (_, sp: string, event: string, action: string) => {
    actions[event === 'delete' ? 'onDelete' : 'onUpdate'] = action.replace('-', ' ') as ReferentialAction
    return sp
  })
  return { rest, actions }
}

export function parseColumn(spec: string): Omit<Column, 'name'> {
  const col: Omit<Column, 'name'> = { type: '', nullable: false, pk: false, unique: false, def: null, refs: [], unknown: [] }
  let rest = spec.trim()
  const type = TYPE.exec(rest)
  if (!type) return { ...col, unknown: [rest] }
  col.type = type[1]
  col.nullable = !!type[2]
  const { rest: without, actions } = takeActions(rest.slice(type[0].length))
  rest = without
  // default first: a quoted string may contain ">" or "-"
  const def = DEFAULT.exec(rest)
  if (def) {
    col.def = def[1].trim()
    rest = rest.slice(0, def.index) + rest.slice(def.index + def[0].length)
  }
  rest = rest.replace(REF, (_, sp: string, op: string, table: string, column: string) => {
    col.refs.push({ op: op as RelationOp, table: stripQuotes(table), column: stripQuotes(column), ...actions })
    return sp
  })
  for (const word of rest.split(/\s+/).filter(Boolean)) {
    if (word === 'pk') col.pk = true
    else if (word === 'unique') col.unique = true
    else col.unknown.push(word)
  }
  if (Object.keys(actions).length && !col.refs.length) col.orphanActions = true
  return col
}
