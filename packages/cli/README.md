# @erdy/cli

Checks [Erdy](https://erd.trafi.io.vn/) schema files and exports them to SQL,
DBML, Prisma and Drizzle, and imports SQL and DBML. [Documentation](https://trafiio.github.io/erdy/).

```bash
npm install -g @erdy/cli
```

```bash
erdy check erdy.yml
erdy export erdy.yml --format postgres -o schema.sql
erdy export erdy.yml -f prisma-postgres -o prisma/schema.prisma
```

Formats: `postgres`, `mysql`, `mariadb`, `sqlite` (also Turso and
Cloudflare D1), `duckdb`, `oracle`, `mssql`, `dbml`, `prisma-postgres`,
`prisma-mysql`, `prisma-mssql`, `drizzle-postgres`, `drizzle-mysql`.

## Reading an existing database

Dump the structure with the database's own tool, then import the file. Erdy
never connects to a database.

```bash
pg_dump --schema-only mydb > dump.sql
erdy import dump.sql --format postgres -o erdy.yml
```

With MySQL or MariaDB use `mysqldump --no-data mydb`, with SQLite
`sqlite3 app.db .schema`. Sources: `postgres`, `mysql`, `mariadb`, `sqlite`,
`duckdb`, `oracle`, `mssql`, `dbml`.

## Comparing two versions

```bash
git show main:erdy.yml > old.yml
erdy diff old.yml erdy.yml
```

```
~ column users.email: type string → varchar(200)
+ column users.phone
+ index users unique (email) where deleted_at IS NULL
```

It lists added (`+`), removed (`-`) and changed (`~`) tables, columns,
indexes, checks, relations and enums. Layout, colours, groups, notes on the
canvas and sample rows are ignored. A rename shows as a removal and an
addition. It writes no migration script.

## Renaming a table

```bash
erdy rename erdy.yml --table products --to goods
```

It changes the declaration, the relations and the groups that name the table,
in every included file, and leaves comments and layout alone. Aliases keep
their names. The files are written in place.

Exit code: `0` fine, `1` the schema has errors or the input
cannot be imported (nothing is written), `2`
wrong usage or an unreadable file. Messages follow `LANG`, or `--lang en|zh|vi`.

## Splitting a schema into files

```yaml
# erdy.yml
_project:
  name: Blog
_include:
  - modules/auth.yml
  - modules/blog.yml
```

- Paths are relative to the file that names them. Included files may include
  others; a file is read once.
- Tables, `_types`, `_partials`, `_groups` and `_notes` of all files are
  merged, so a file may use what another one defines. Defining a name twice is
  an error.
- `_project` is read from the entry file only.
- Check the entry file: a module alone may refer to tables it does not have.

The web editor does not read `_include`. See [`example/`](example).

## Developing

From the repository root: `npm run build:cli`, then
`node packages/cli/dist/erdy.js check packages/cli/example/erdy.yml`.
