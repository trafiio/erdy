# Publishing

## The first release

npm can only trust a workflow for a package that already exists, so the first
version of each package is published by hand:

```bash
npm ci
npm test
npm run build
./scripts/check-packages.sh
npm login
npm publish ./packages/core/dist --access public
npm publish -w @erdy/cli --access public
```

Then, for both `@erdy/core` and `@erdy/cli` on npmjs.com, open the package's
settings and add a trusted publisher: GitHub Actions, repository
`trafiio/erdy`, workflow `publish.yml`. Allow it to run `npm publish`.

## Later releases

Raise `version` in the package's `package.json`, commit, then push a tag:

```bash
git tag core-v0.2.0   # or cli-v0.2.0
git push origin core-v0.2.0
```

The CLI has `@erdy/core` built into it, so a change in core reaches its users
only with a new CLI release.
