#!/usr/bin/env node
// CLI: hookshield [init|uninstall|status|check "<command>"] [--dry-run] [--root <dir>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { install, uninstall, status, findRoot } from '../src/install.mjs';
import { checkCommand } from '../hooks/rules.mjs';

const HELP = `hookshield: safety hooks for Claude Code, set up in one command.

Usage
  npx hookshield            install into this repo (same as "init")
  npx hookshield init       install or update; your other hooks are kept
  npx hookshield status     show what is installed
  npx hookshield check "git push --force"   would this command be blocked?
  npx hookshield uninstall  remove hookshield's hooks, files and config

Options
  --dry-run       show what would change, write nothing
  --root <dir>    repo to act on (default: the git root above this folder)
  -h, --help      this help
  -v, --version   print the version
`;

const RULES_SUMMARY = [
  'rm -rf outside the project, on the project root, or on an unset variable',
  'force pushes, --no-verify, git reset --hard, git clean -f, checkout/restore of everything',
  'DROP/TRUNCATE/DELETE without WHERE, supabase db reset, prisma migrate reset, terraform destroy',
  'curl | sh, mkfs, dd to a disk, chmod -R 777',
  'reading or editing .env files, private keys and credential files',
  'editing migrations that already exist (new ones are fine)',
  'the agent editing hookshield\'s own config',
];

function parseArgs(argv) {
  const args = { command: null, positional: [], dryRun: false, root: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--root') args.root = argv[++i];
    else if (arg === '-h' || arg === '--help') args.command = 'help';
    else if (arg === '-v' || arg === '--version') args.command = 'version';
    else if (arg.startsWith('-') && !args.command) throw new Error(`Unknown option: ${arg}`);
    else if (!args.command) args.command = arg;
    else args.positional.push(arg);
  }
  return { ...args, command: args.command || 'init' };
}

function version() {
  const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
  return JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version;
}

function printInstall(result) {
  const { stack, config } = result;
  const lines = [
    `${result.dryRun ? 'Dry run, nothing written. Would install' : 'hookshield installed'} in ${result.root}`,
    `  Stack: ${stack.stacks.join(', ') || 'not detected'}${stack.packageManager ? ` (${stack.packageManager})` : ''}`,
    '  Blocks:',
    ...RULES_SUMMARY.map((r) => `    - ${r}`),
    `  Formats after each edit: ${config.format.enabled ? Object.keys(config.format.commands).join(' ') : 'off (no formatter found)'}`,
    `  Checks before the agent finishes: ${config.checks.enabled ? config.checks.commands.join(', ') : 'off (no checks found)'}`,
    `  Files: .claude/settings.json (merged${result.backup ? `, backup at ${path.basename(result.backup)}` : ''}), ` +
      `.claude/hookshield.json (${result.configExists ? 'kept yours' : 'new'}), .claude/hooks/hookshield/`,
    '',
    'Next: start a new Claude Code session so it loads the hooks.',
    'Commit .claude/ so everyone on the repo gets the same guard.',
    'Try it: npx hookshield check "git push --force"',
  ];
  console.log(lines.join('\n'));
}

function runCheck(positional, root) {
  const command = positional.join(' ');
  if (!command) throw new Error('Give a command to test, e.g. hookshield check "rm -rf ~"');
  const result = checkCommand(command, { projectDir: root, cwd: process.cwd() });
  console.log(result ? `BLOCKED (${result.rule}): ${result.reason}` : 'ALLOWED');
  return result ? 2 : 0;
}

function main(argv) {
  const args = parseArgs(argv);
  const root = path.resolve(args.root || findRoot(process.cwd()));
  switch (args.command) {
    case 'help': console.log(HELP); return 0;
    case 'version': console.log(version()); return 0;
    case 'init': printInstall(install({ root, dryRun: args.dryRun })); return 0;
    case 'uninstall': {
      const result = uninstall({ root, dryRun: args.dryRun });
      console.log(`${args.dryRun ? 'Would remove' : 'Removed'} ${result.removedHooks} hookshield hooks from ${root}. Your other hooks were kept.`);
      return 0;
    }
    case 'status': {
      const s = status({ root });
      console.log(s.installed
        ? `hookshield is installed in ${root} (${s.registeredHooks} hooks).`
        : `hookshield is not fully installed in ${root}: ${s.registeredHooks} hooks registered, missing files: ${s.missingFiles.join(', ') || 'none'}. Run: npx hookshield init`);
      return s.installed ? 0 : 1;
    }
    case 'check': return runCheck(args.positional, root);
    default: throw new Error(`Unknown command: ${args.command}\n\n${HELP}`);
  }
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(`hookshield: ${error.message}`);
  process.exitCode = 1;
}
