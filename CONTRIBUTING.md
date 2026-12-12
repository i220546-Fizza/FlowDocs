# How changes are made

These rules were set by the repository owner. They apply to every change.

## GitHub
- The repository stays private.
- Nothing is committed directly to `main`.
- Each milestone or piece of work has its own branch and pull request.
- Automated tests and checks run before merging.
- A pull request is merged only after the checks pass and the owner has reviewed and approved it.

## Secrets
- Secrets never enter the repository: no database credentials, API keys, passwords, OAuth tokens
  or production values, in code, configuration, CI files or documentation.
- `.env`, `.env.local` and other files that hold secrets are ignored by git. Only `.env.example`
  files with placeholders are committed.
- Production secrets live in the hosting provider's environment variables or secret manager, or in
  `deploy/.env` on the server when self-hosting.
- `python scripts/check_secrets.py` runs in CI.

### If a secret is committed
1. Stop other work.
2. Rotate it at once: change the password or revoke the key where it was issued. Removing it from
   the files is not enough, because it stays in the history and may already have been copied.
3. Tell the owner.
4. Clean the history with `git filter-repo`, with the owner's approval, since this rewrites
   branches and every clone has to be fetched again.
