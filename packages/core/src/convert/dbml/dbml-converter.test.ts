import { importSchema } from '../../../../../test/english'
import { describe, expect, it } from 'vitest'

const SOURCE = `Table users as U {
  id int [pk]
}
TablePartial owned [headercolor: #123456] {
  owner_id int [ref: > U.id]
  created_at date
  indexes { owner_id }
}
TablePartial stamped {
  created_at timestamp
}
Table posts {
  id int [pk]
  ~owned
  ~stamped
  title varchar
}
`

describe('DBML table partials', () => {
  it('puts partial columns at the marker, the later partial winning', async () => {
    const { yaml } = await importSchema(SOURCE, 'dbml')
    expect(yaml).toContain([
      'posts:',
      '  _color: "#123456"',
      '  id: int pk',
      '  owner_id: int? > users.id',
      '  created_at: datetime?',
      '  title: varchar?',
      '  _indexes:',
      '    - [owner_id]',
    ].join('\n'))
  })

  it('reports the line of a syntax error', async () => {
    await expect(importSchema('Table a {\n  id int [pk\n}\n', 'dbml')).rejects.toThrow('Line 3')
  })
})
