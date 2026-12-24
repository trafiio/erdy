# Erdy

Describe a database in YAML, then turn it into SQL or ORM code.

```yaml
users:
  id: serial pk
  email: varchar(255) unique

posts:
  id: serial pk
  author_id: int > users.id delete:cascade
  title: string
```

This repository holds the syntax and the tools that read it. The web editor,
which draws the diagram as you type, is at
[erd.trafi.io.vn](https://erd.trafi.io.vn/); its code is not part of this
repository.

| Path | Contents |
|---|---|
| [`packages/core`](packages/core) | `@erdy/core`: parser and converters |
| [`packages/cli`](packages/cli) | `@erdy/cli`: the `erdy` command |
| [`schema/erdy.schema.json`](schema/erdy.schema.json) | JSON Schema for editor autocomplete |
| [`docs`](docs) | syntax reference, also [online](https://erd.trafi.io.vn/docs/) |

## Command line

The packages are not on npm yet, so build from source (Node 22):

```bash
npm ci
npm run build
node packages/cli/dist/erdy.js export packages/cli/example/erdy.yml --format postgres
```

It writes PostgreSQL, MySQL, Oracle, SQL Server, DBML, Prisma and Drizzle. See
[the CLI README](packages/cli/README.md).

## Licence

[Apache-2.0](LICENSE). The licence does not grant the right to use the Erdy
name for your own product.
