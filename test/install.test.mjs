import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { install, uninstall, status } from '../src/install.mjs';
import { countHookshield, HOOK_FILES } from '../src/settings.mjs';
import { makeRepo, noTool, PACKAGE_ROOT } from './helpers.mjs';

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const theirSettings = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } };

test('fresh install writes hooks, settings and config', () => {
  const root = makeRepo({ 'package.json': { scripts: { lint: 'eslint .' } } });
  install({ root, has: noTool });
  for (const file of HOOK_FILES) assert.ok(fs.existsSync(path.join(root, '.claude/hooks/hookshield', file)));
  assert.equal(countHookshield(readJson(path.join(root, '.claude/settings.json'))), 4);
  assert.deepEqual(readJson(path.join(root, '.claude/hookshield.json')).checks.commands, ['npm run lint']);
  assert.equal(status({ root }).installed, true);
});

test('merges into existing settings, keeps their hooks, and backs up once', () => {
  const root = makeRepo({ '.claude/settings.json': theirSettings });
  const first = install({ root, has: noTool });
  install({ root, has: noTool });
  const settings = readJson(path.join(root, '.claude/settings.json'));
  assert.equal(settings.hooks.Stop[0].hooks[0].command, 'say done');
  assert.equal(countHookshield(settings), 4);
  assert.deepEqual(readJson(first.backup), theirSettings);
});

test('never overwrites a config the user already edited', () => {
  const custom = { allowCommands: ['^supabase db reset$'] };
  const root = makeRepo({ '.claude/hookshield.json': custom });
  const result = install({ root, has: noTool });
  assert.equal(result.configExists, true);
  assert.deepEqual(readJson(path.join(root, '.claude/hookshield.json')), custom);
});

test('refuses to touch broken settings JSON', () => {
  const root = makeRepo({ '.claude/settings.json': '{ not json' });
  assert.throws(() => install({ root, has: noTool }), /not valid JSON.*nothing was changed/);
  assert.equal(fs.existsSync(path.join(root, '.claude/hooks/hookshield')), false);
});

test('dry run writes nothing', () => {
  const root = makeRepo();
  install({ root, dryRun: true, has: noTool });
  assert.equal(fs.existsSync(path.join(root, '.claude')), false);
});

test('uninstall removes only hookshield', () => {
  const root = makeRepo({ '.claude/settings.json': theirSettings });
  install({ root, has: noTool });
  const result = uninstall({ root });
  assert.equal(result.removedHooks, 4);
  assert.deepEqual(readJson(path.join(root, '.claude/settings.json')), theirSettings);
  assert.equal(fs.existsSync(path.join(root, '.claude/hooks')), false, 'empty hooks folder removed');
  assert.equal(fs.existsSync(path.join(root, '.claude/hookshield.json')), false);
});

test('uninstall keeps a hooks folder that holds other people\'s hooks', () => {
  const root = makeRepo({ '.claude/hooks/mine.sh': 'echo hi' });
  install({ root, has: noTool });
  uninstall({ root });
  assert.ok(fs.existsSync(path.join(root, '.claude/hooks/mine.sh')));
});

test('CLI check command reports blocks with exit code 2', () => {
  const run = (cmd) => spawnSync(process.execPath, [path.join(PACKAGE_ROOT, 'bin/hookshield.mjs'), 'check', cmd], { encoding: 'utf8' });
  const blocked = run('git push --force');
  assert.equal(blocked.status, 2);
  assert.match(blocked.stdout, /^BLOCKED \(force-push\)/);
  const allowed = run('git status');
  assert.equal(allowed.status, 0);
  assert.match(allowed.stdout, /^ALLOWED/);
});
