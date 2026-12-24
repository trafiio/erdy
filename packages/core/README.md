# @erdy/core

The Erdy schema syntax: the YAML parser and the converters to and from SQL,
DBML, Prisma and Drizzle. Data in, data out, with no dependency on the DOM or
Node. Not published to npm yet; the exports point at the TypeScript sources.

```ts
import { exportSchema } from '@erdy/core/convert'
import { parseSchema } from '@erdy/core/schema/parse'

const schema = parseSchema('users:\n  id: serial pk\n')
const { text, warnings } = exportSchema(schema, 'postgres', 'en')
```

Check `schema.errors` before using the result.
