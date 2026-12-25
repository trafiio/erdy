import { exportSchema } from '../../../../../test/english'
import { describe, expect, it } from 'vitest'
import { parseSchema } from '../../schema/parse'

const mysql = (yaml: string) => exportSchema(parseSchema(yaml), 'mysql')

describe('MySQL schemas', () => {
  it('are prefixed when a key leads from a schema to a table without one', () => {
    const { text, warnings } = mysql('users:\n  id: int pk\nauth.sessions:\n  id: int pk\n  user_id: int > users.id\n')
    expect(text).toContain('ALTER TABLE `auth_sessions`')
    expect(text).toContain('REFERENCES `users`')
    expect(text).not.toContain('CREATE SCHEMA')
    expect(warnings).toHaveLength(2)
  })

  it.each([
    ['from a table without schema', 'auth.users:\n  id: int pk\nposts:\n  u: int > auth.users.id\n'],
    ['within a schema', 'auth.users:\n  id: int pk\nauth.sessions:\n  u: int > auth.users.id\n'],
    ['between schemas', 'auth.users:\n  id: int pk\nblog.posts:\n  u: int > auth.users.id\n'],
  ])('stay for a key %s', (_, yaml) => {
    const { text, warnings } = mysql(yaml)
    expect(text).toContain('CREATE SCHEMA IF NOT EXISTS `auth`')
    expect(warnings).toEqual([])
  })

  it('does not change PostgreSQL', () => {
    const yaml = 'users:\n  id: int pk\nauth.sessions:\n  u: int > users.id\n'
    expect(exportSchema(parseSchema(yaml), 'postgres').text).toContain('"auth"."sessions"')
  })
})

describe('MySQL JSON columns', () => {
  it.each([
    ['an index', 't:\n  id: int pk\n  m: json\n  _indexes: [[m]]\n'],
    ['an index over several columns', 't:\n  id: int pk\n  m: jsonb\n  _indexes: [[id, m]]\n'],
    ['a unique column', 't:\n  id: int pk\n  m: json unique\n'],
    ['an array column', 't:\n  id: int pk\n  m: string[]\n  _indexes: [[m]]\n'],
  ])('get no %s, with a warning', (_, yaml) => {
    const { text, warnings } = mysql(yaml)
    expect(text).not.toMatch(/CREATE (UNIQUE )?INDEX|UNIQUE \(/)
    expect(warnings.join()).toContain('left out')
  })

  it('keep the indexes of other columns', () => {
    expect(mysql('t:\n  id: int pk\n  m: json\n  n: int\n  _indexes: [[m], [n]]\n').text).toContain('CREATE INDEX `idx_t_n`')
  })

  it('leave PostgreSQL as it was', () => {
    expect(exportSchema(parseSchema('t:\n  id: int pk\n  m: jsonb\n  _indexes: [[m]]\n'), 'postgres').text).toContain('CREATE INDEX')
  })
})
