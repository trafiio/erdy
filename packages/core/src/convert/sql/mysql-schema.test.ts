import { describe, expect, it } from 'vitest'
import { exportSchema } from '..'
import { parseSchema } from '../../schema/parse'

const mysql = (yaml: string) => exportSchema(parseSchema(yaml), 'mysql', 'en')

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
    expect(exportSchema(parseSchema(yaml), 'postgres', 'en').text).toContain('"auth"."sessions"')
  })
})
