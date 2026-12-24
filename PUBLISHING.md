# Publishing

## Trusted publishing

Each package on npmjs.com trusts GitHub Actions: repository `trafiio/erdy`,
workflow `publish.yml`, allowed to run `npm publish`. npm drops a new trust
setting after 48 hours unless a release has used it, so set it up and publish
soon after. A package that does not exist yet cannot trust anything; publish
its first version by hand or with a short-lived token.

## Releases

Raise `version` in the package's `package.json` on a release branch (see
[gitflow.md](gitflow.md)). Once it is merged, tag that commit on `main`:

```bash
git tag core-v0.2.0   # or cli-v0.2.0
git push origin core-v0.2.0
```

The CLI has `@erdy/core` built into it, so a change in core reaches its users
only with a new CLI release.
