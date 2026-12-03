---
name: hookshield
description: Installs safety hooks for Claude Code in the current repo with one command. Blocks rm -rf outside the project, force pushes, git reset --hard, .env and key reads, edits to applied migrations, and destructive database commands; formats edited files; runs the repo's type-check, lint and tests before the agent finishes. Use when the user asks to make Claude Code safer, add guardrails or hooks, protect secrets or migrations, or stop the agent from running dangerous commands.
---

# hookshield

Sets up four Claude Code hooks in the user's repo. The installer is in this skill folder; it needs Node 18+ and nothing else.

## Steps

1. Find the repo root (the folder with `.git`). If the user is not in a repo, ask which folder to use.
2. Show what will change first:
   `node "<this skill's folder>/bin/hookshield.mjs" init --dry-run --root "<repo root>"`
3. Tell the user, in a few lines, what will be blocked and which formatter and checks were detected. Ask before installing.
4. Install:
   `node "<this skill's folder>/bin/hookshield.mjs" init --root "<repo root>"`
5. Tell the user to:
   - start a new Claude Code session in the repo, and accept the trust prompt if it appears (project hooks only run in trusted folders);
   - commit `.claude/` so their team gets the same guard;
   - edit `.claude/hookshield.json` themselves if a rule gets in their way (`allowCommands`, `allowPaths`, `disabledRules`).

## Rules for you

- Never edit `.claude/hookshield.json` or `.claude/hooks/hookshield/` yourself. Those are the user's to change; once installed, the hooks block you from doing it.
- If a hook blocks something you were asked to do, explain what was blocked and why, and let the user decide. Do not look for another way around it.
- To test a command: `node "<this skill's folder>/bin/hookshield.mjs" check "<command>"`.
- To remove: `node "<this skill's folder>/bin/hookshield.mjs" uninstall --root "<repo root>"`. It keeps the user's other hooks.

Source and docs: see README.md in this folder.
