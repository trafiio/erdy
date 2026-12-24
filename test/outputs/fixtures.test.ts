import { expect, it } from 'vitest'
import { schemaOf, valid } from './fixtures'

it.each(valid)('$name has no errors', (fixture) => {
  expect(schemaOf(fixture).errors).toEqual([])
})
