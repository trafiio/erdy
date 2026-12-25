import { exportSchema, importSchema } from '../../../../test/english'
import { describe, expect, it } from 'vitest'
import { parseSchema } from '../schema/parse'

const sql = (yaml: string, format: 'mysql' | 'postgres' | 'mssql' | 'oracle') => exportSchema(parseSchema(yaml), format)

describe('statements a database would refuse', () => {
  it.each(['mysql', 'postgres', 'mssql', 'oracle'] as const)('%s gets no foreign key between different types', (format) => {
    const out = sql('p:\n  id: int pk\nc:\n  a: string > p.id\n', format)
    expect(out.text).not.toContain('REFERENCES')
    expect(out.warnings).toHaveLength(1)
  })

  it('writes the columns of a foreign key in the order of the key', () => {
    const out = sql('p:\n  a: int\n  b: int\n  _indexes:\n    - unique: [a, b]\nc:\n  x: int\n  y: int\n  _refs: ["(y, x) > p.(b, a)"]\n', 'mysql')
    expect(out.text).toContain('FOREIGN KEY (`x`, `y`) REFERENCES `p` (`a`, `b`)')
  })

  it('gives a long text key a length', () => {
    expect(sql('p:\n  id: text pk\n', 'mysql').text).toContain('`id` VARCHAR(255)')
  })

  it('leaves out an index over json', () => {
    expect(sql('p:\n  a: json\n  _indexes: [[a]]\n', 'postgres').text).not.toContain('CREATE INDEX')
  })
})

describe('import', () => {
  it('keeps unsigned auto increment and binary lengths of MySQL', async () => {
    const { yaml } = await importSchema('CREATE TABLE t (id int(11) unsigned NOT NULL AUTO_INCREMENT PRIMARY KEY, u binary(16));', 'mysql')
    expect(yaml).toContain('id: serial_unsigned pk')
    expect(yaml).toContain('u: varbinary(16)')
  })

  it('keeps the index method and reports what it drops', async () => {
    const { yaml, warnings } = await importSchema(
      'CREATE TABLE t (a text, b jsonb);\nCREATE INDEX i ON t USING gin (b);\nCREATE INDEX j ON t (a DESC) INCLUDE (b);\nGRANT SELECT ON t TO r;', 'postgres')
    expect(yaml).toContain('type: gin')
    for (const lost of ['DESC', 'INCLUDE', 'GRANT']) expect(warnings.join('\n')).toContain(lost)
  })
})
