# Contributing

```bash
npm ci
npm test
npm run test:outputs   # Prisma, TypeScript and databases; servers are used when
                       # MYSQL_URL, MARIADB_URL, MSSQL_URL or ORACLE_URL is set
npm run bench          # timings on large generated schemas
npm run build
```

- Branches and pull requests follow [gitflow.md](gitflow.md).
- `packages/core` is pure: no DOM, no Node. `test/architecture.test.ts`
  enforces it.
- What differs between databases goes in that database's converter or
  exporter class.
- Code, comments and file names are in English; files are kebab-case.
- `packages/core` writes no text for people: it returns the codes of
  `src/messages.ts`. The command line words them in its locale files, in `en`,
  `zh` and `vi`.
- A syntax change also updates `docs/` (all three languages) and
  `schema/erdy.schema.json`.
- Commit messages: `<type>(<scope>): <subject>`, with a body that says why.

Contributions are accepted under the Apache-2.0 licence, as in section 5 of
[LICENSE](LICENSE).
