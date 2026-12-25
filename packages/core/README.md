# @erdy/core

The Erdy schema syntax: the YAML parser and the converters to and from SQL,
DBML, Prisma and Drizzle ([documentation](https://trafiio.github.io/erdy/)). Data in, data out, with no dependency on the DOM or
Node.

```bash
npm install @erdy/core
```

```ts
import { exportSchema } from '@erdy/core/convert'
import { parseSchema } from '@erdy/core/schema/parse'

const schema = parseSchema('users:\n  id: serial pk\n')
const { text, warnings } = exportSchema(schema, 'postgres')
```

## Messages

The library writes no text for people. `schema.errors`, `warnings` and thrown
`CodedError`s carry a code and its values, such as
`{ code: 'export.fkType', params: { where: 'c(p_id)' } }`. Write your own words
for each code; typing your table as `Record<Code, string>`, with `Code` from
`@erdy/core/messages`, makes a missing one fail to compile.

Check `schema.errors` before using the result.
