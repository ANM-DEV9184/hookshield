# hookshield

**Safety hooks for Claude Code, set up in one command.** Stops the agent from running `rm -rf ~`, force-pushing over your team's work, reading your `.env`, or editing a migration that already ran. Formats every file it edits. Runs your type-check, lint and tests before it is allowed to say "done".

```bash
npx hookshield
```

<!-- demo.gif: Claude Code tries `git push --force`, hookshield blocks it -->

No dependencies. Node 18+. Works on any repo; tuned for Node/TypeScript, Python, Go, Rust, Swift and Kotlin.

## What it blocks

| Rule | Examples | Still allowed |
|---|---|---|
| `rm-dangerous` | `rm -rf ~`, `rm -rf /`, `rm -rf .`, `rm -rf ../x`, `rm -rf $UNSET_VAR/` | `rm -rf node_modules dist .next`, anything inside the project or `/tmp` |
| `force-push` | `git push --force`, `-f`, `+main`, `--force-with-lease` to main/master | `--force-with-lease` to your own branch |
| `no-verify` | `git commit --no-verify`, `git commit -n`, `git push --no-verify` | normal commits |
| `git-discard` | `git reset --hard`, `git clean -fd`, `git checkout .`, `git restore .`, `git stash clear` | `git reset --soft`, `git restore --staged .`, `git clean -n` |
| `history-rewrite` | `git filter-branch`, `git filter-repo` | |
| `db-destructive` | `DROP TABLE`, `TRUNCATE`, `DELETE FROM x` with no `WHERE`, `supabase db reset`, `prisma migrate reset`, `rails db:drop`, `terraform destroy` | `SELECT`, `DELETE ... WHERE`, `supabase migration new`, `prisma migrate dev` |
| `pipe-to-shell` | `curl ... \| bash` | |
| `disk-destructive` | `mkfs`, `dd of=/dev/...`, `chmod -R 777` | |
| `secret-file` | reading or editing `.env*`, `*.pem`, `*.p8`, `id_rsa`, `credentials.json`, service-account keys, also via `cat`, `grep`, `source`, `git add` | `.env.example`, `.env.sample`, `id_rsa.pub` |
| `migration` | editing a file that already exists under `supabase/migrations`, `prisma/migrations`, `db/migrate`, `migrations/`, `alembic/versions` | creating a new migration |
| `guard-config` | the agent editing `.claude/hookshield.json` or the hook files | you editing them |

When something is blocked, the agent is told why and asked to come back to you instead of finding a way around it.

## What else it does

- **Formats after every edit**: prettier or biome (JS/TS), ruff or black (Python), gofmt, rustfmt, swiftformat, ktlint, whichever your repo uses.
- **Checks before "done"**: if the agent changed files, your checks run when it tries to finish (for example `npm run typecheck`, `npm run lint`, `npm test`). If they fail, it gets the output and keeps working. After 3 failed attempts it stops anyway and tells you, so it can never loop forever.

## Install

```bash
cd your-repo
npx hookshield            # install (safe to run again to update)
npx hookshield --dry-run  # see what it would do first
```

Then:
1. Start a new Claude Code session in the repo (hooks load at session start). If Claude Code asks whether you trust the folder, say yes: project hooks only run in trusted folders.
2. Commit `.claude/` so everyone on the repo gets the same guard.

It merges into your existing `.claude/settings.json`: your own hooks and permissions are kept, and the first install saves a backup next to it.

```bash
npx hookshield check "git push --force"   # would this be blocked?
npx hookshield status
npx hookshield uninstall                  # removes only hookshield
```

## Config

`.claude/hookshield.json` is written once from what was detected in your repo and never overwritten:

```json
{
  "disabledRules": [],
  "allowCommands": ["^supabase db reset$"],
  "allowPaths": ["supabase/seed.sql"],
  "format": { "enabled": true, "commands": { ".ts": ["npx", "--no-install", "prettier", "--write", "{file}"] } },
  "checks": { "enabled": true, "commands": ["npm run typecheck", "npm test"], "timeoutSeconds": 300, "maxAttempts": 3 }
}
```

- `disabledRules`: rule names from the table above to switch off.
- `allowCommands`: regular expressions; a matching command is never blocked.
- `allowPaths`: path fragments that the file rules skip.
- If the file is not valid JSON, every rule stays on and the hook says so.

## How it works

Four [Claude Code hooks](https://docs.anthropic.com/en/docs/claude-code/hooks), copied into `.claude/hooks/hookshield/` so they work offline and can be reviewed in your repo:

| Hook | Runs on | Does |
|---|---|---|
| `guard-bash.mjs` | PreToolUse `Bash` | blocks dangerous commands (exit 2) |
| `guard-files.mjs` | PreToolUse `Read`, `Edit`, `Write`, `Grep`... | blocks secrets, applied migrations, its own config |
| `format.mjs` | PostToolUse `Edit`, `Write` | formats the file, notes that files changed |
| `check-on-stop.mjs` | `Stop` | runs your checks if files changed |

## Limits

hookshield is a seatbelt, not a sandbox. It reads commands with patterns, so an agent that writes a script and runs it, or builds a command in pieces, can get past it. It stops the common accidents, the ones that actually happen. Keep backups, keep branch protection on, and don't give an agent production credentials.

## License

MIT
