# Git flow

`main` holds what is released, `develop` what comes next. Never commit or
push to either one directly: every change arrives through a pull request.

| Work | Branch | From | Merged into |
|---|---|---|---|
| feature, ordinary fix, docs | `feature/<name>`, `fix/<name>`, `docs/<name>` | `develop` | `develop` |
| release | `release/<version>` | `develop` | `main`, then `develop` |
| urgent fix of what is released | `hotfix/<name>` | `main` | `main`, then `develop` |

- Branch names are short and kebab-case.
- One branch holds one topic. Update it from its base before asking for
  review.
- Run the checks before committing; merge only when CI passes.
- Delete a branch once it is merged.

## For Claude

- Commit on a working branch, never on `main` or `develop`.
- Push a branch only when the user agrees. Open a pull request only when
  the user asks. The user merges.
- Never force-push `main` or `develop`, and never push to them to undo
  something: revert on a branch.

## Releases

Raise the package versions on the release branch. After it is merged into
`main`, tag that commit (`core-vX.Y.Z`, `cli-vX.Y.Z`) as described in
[PUBLISHING.md](PUBLISHING.md). Never tag a commit that is not on `main`.

## Release notes

Every release and every hotfix has its notes, written before its pull
request is opened.

- Add a section to `CHANGELOG.md` on the release or hotfix branch, newest
  on top, headed `## cli 0.3.1`, or `## core 0.4.0, cli 0.4.0` when both move.
- Write it for the people who use the product: what they can now do, what
  behaves differently and what was fixed. Not a list of commits. Mark what
  breaks for them.
- The pull request into `main` carries the same text in its description.
- After the merge, publish it as the GitHub release of each tag.
- The commit holding the notes also gives the second pull request, from
  the release or hotfix branch into `develop`, something to bring back.
  Open it from that branch, not from `main`.
