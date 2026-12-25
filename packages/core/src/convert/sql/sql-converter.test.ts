import { toSql } from '../../../../../test/english'
import { describe, it, expect } from 'vitest'
import { parseSchema } from '../../schema/parse'
import { DIALECTS, type Dialect } from '..'
import { SAMPLE } from '../../schema/sample'

const sql = (yaml: string, dialect: Dialect) => toSql(parseSchema(yaml), dialect).sql

describe('toSql', () => {
  it.each(Object.keys(DIALECTS) as Dialect[])('exports the example to %s with only the warnings it needs', (d) => {
    const out = toSql(parseSchema(SAMPLE), d)
    // DuckDB drops the two cascading deletes of the example
    expect(out.warnings).toHaveLength({ duckdb: 2, sqlite: 1 }[d as string] ?? 0)
    expect(out.sql.match(/CREATE TABLE/g)).toHaveLength(5)
    expect(out.sql.match(/FOREIGN KEY/g)).toHaveLength(4)
    // the index equal to the primary key is dropped; one-to-one adds UNIQUE
    expect(out.sql).not.toContain('CREATE INDEX')
    expect(out.sql).toMatch(/uq_profiles_user_id/)
  })
  it('maps types and defaults per database', () => {
    const y = "t:\n  id: serial pk\n  on: bool = true\n  s: string = 'Zürich'\n  at: datetime = now()\n"
    expect(sql(y, 'postgres')).toContain('"id" SERIAL NOT NULL')
    expect(sql(y, 'mysql')).toContain('`id` INT AUTO_INCREMENT NOT NULL')
    expect(sql(y, 'oracle')).toContain('"on" NUMBER(1) DEFAULT 1 NOT NULL')
    expect(sql(y, 'mssql')).toContain("[s] NVARCHAR(255) DEFAULT N'Zürich' NOT NULL")
    expect(sql(y, 'mssql')).toContain('[at] DATETIME2 DEFAULT CURRENT_TIMESTAMP NOT NULL')
  })
  it('< puts the foreign key on the other table', () => {
    const y = 'a:\n  id: int pk < b.a_id\nb:\n  a_id: int\n'
    expect(sql(y, 'postgres')).toContain('ALTER TABLE "b" ADD CONSTRAINT "fk_b_a_id"')
  })
  it('<> creates a junction table', () => {
    const y = 'a:\n  id: serial pk <> b.id\nb:\n  id: int pk\n'
    const out = sql(y, 'postgres')
    expect(out).toContain('CREATE TABLE "a_b"')
    expect(out).toContain('"a_id" INTEGER NOT NULL')
  })
  it('warns about unknown types and foreign keys to non-key columns', () => {
    const out = toSql(parseSchema('a:\n  x: money\nb:\n  y: int > a.x\n'), 'mysql')
    expect(out.warnings).toHaveLength(2)
  })
  it('keeps Oracle constraint names unique and at most 30 characters', () => {
    const long = 'a_very_long_table_name_indeed'
    const out = sql(`${long}:\n  first_reference: int unique\n  second_reference: int unique\n`, 'oracle')
    const names = [...out.matchAll(/CONSTRAINT (\S+)/g)].map((m) => m[1])
    expect(names.every((n) => n.length <= 30)).toBe(true)
    expect(new Set(names).size).toBe(names.length)
  })
})

describe('toSql with custom types', () => {
  const y = '_types:\n  st: [a, "b\'c"]\n  money: decimal(12,2)\nt:\n  x: st = a\n  y: money\n'
  it('PostgreSQL creates types before tables', () => {
    const out = sql(y, 'postgres')
    expect(out).toContain(`CREATE TYPE "st" AS ENUM ('a', 'b''c');`)
    expect(out.indexOf('CREATE TYPE')).toBeLessThan(out.indexOf('CREATE TABLE'))
    expect(out).toContain(`"x" "st" DEFAULT 'a' NOT NULL`)
    expect(out).toContain('"y" DECIMAL(12,2)')
  })
  it('MySQL uses ENUM, Oracle and SQL Server use CHECK', () => {
    expect(sql(y, 'mysql')).toContain(`ENUM('a', 'b''c') DEFAULT 'a'`)
    expect(sql(y, 'oracle')).toContain(`x VARCHAR2(3 CHAR) DEFAULT 'a' NOT NULL`)
    expect(sql(y, 'oracle')).toContain(`CHECK (x IN ('a', 'b''c'))`)
    expect(sql(y, 'mssql')).toContain(`CHECK ([x] IN (N'a', N'b''c'))`)
  })
})
