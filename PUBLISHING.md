# Publishing

## The first release

npm can only trust a workflow for a package that already exists, so the first
version of each package is published with a token:

1. On npmjs.com, create a granular access token: read and write on the
   `@erdy` scope, "bypass 2FA" on, expiring in a few days.
2. In this repository on GitHub, add it as the Actions secret `NPM_TOKEN`.
3. Push the tags, core first:

   ```bash
   git tag core-v0.1.0 && git push origin core-v0.1.0
   git tag cli-v0.1.0 && git push origin cli-v0.1.0
   ```

4. For both `@erdy/core` and `@erdy/cli` on npmjs.com, open the package's
   settings and add a trusted publisher: GitHub Actions, repository
   `trafiio/erdy`, workflow `publish.yml`. Allow it to run `npm publish`.
5. Delete the `NPM_TOKEN` secret and revoke the token.

## Later releases

Raise `version` in the package's `package.json`, commit, then push a tag:

```bash
git tag core-v0.2.0   # or cli-v0.2.0
git push origin core-v0.2.0
```

The CLI has `@erdy/core` built into it, so a change in core reaches its users
only with a new CLI release.
