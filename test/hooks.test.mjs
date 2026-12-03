// End-to-end: run each hook script as a separate process with the JSON Claude Code sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeRepo, runHook } from './helpers.mjs';

const freshState = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hookshield-state-'));
const bash = (command, projectDir) => ({ session_id: 's1', cwd: projectDir, tool_name: 'Bash', tool_input: { command } });
const fileTool = (tool, filePath, projectDir) => ({ session_id: 's1', cwd: projectDir, tool_name: tool, tool_input: { file_path: filePath } });

test('guard-bash blocks a force push with exit 2 and a reason', () => {
  const projectDir = makeRepo();
  const result = runHook('guard-bash.mjs', bash('git push --force origin main', projectDir), { projectDir, stateDir: freshState() });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /hookshield blocked this \(force-push\)/);
});

test('guard-bash lets normal commands through silently', () => {
  const projectDir = makeRepo();
  const result = runHook('guard-bash.mjs', bash('npm test', projectDir), { projectDir, stateDir: freshState() });
  assert.equal(result.code, 0);
  assert.equal(result.stderr, '');
});

test('guard-bash respects allowCommands and disabledRules from config', () => {
  const projectDir = makeRepo({
    '.claude/hookshield.json': { allowCommands: ['^supabase db reset$'], disabledRules: ['no-verify'] },
  });
  const opts = { projectDir, stateDir: freshState() };
  assert.equal(runHook('guard-bash.mjs', bash('supabase db reset', projectDir), opts).code, 0);
  assert.equal(runHook('guard-bash.mjs', bash('git commit -m x --no-verify', projectDir), opts).code, 0);
  assert.equal(runHook('guard-bash.mjs', bash('git push --force', projectDir), opts).code, 2);
});

test('a broken config keeps every rule on', () => {
  const projectDir = makeRepo({ '.claude/hookshield.json': '{ broken' });
  const result = runHook('guard-bash.mjs', bash('rm -rf ~', projectDir), { projectDir, stateDir: freshState() });
  assert.equal(result.code, 2);
  assert.match(result.stderr, /not valid JSON/);
});

test('bad or empty hook input never blocks', () => {
  const projectDir = makeRepo();
  assert.equal(runHook('guard-bash.mjs', '', { projectDir, stateDir: freshState() }).code, 0);
  assert.equal(runHook('guard-bash.mjs', 'not json', { projectDir, stateDir: freshState() }).code, 0);
});

test('guard-files blocks .env reads and edits to existing migrations, allows new migrations', () => {
  const projectDir = makeRepo({ '.env': 'KEY=1', 'supabase/migrations/001_init.sql': 'create table x();' });
  const opts = { projectDir, stateDir: freshState() };
  assert.equal(runHook('guard-files.mjs', fileTool('Read', path.join(projectDir, '.env'), projectDir), opts).code, 2);
  assert.equal(runHook('guard-files.mjs', fileTool('Edit', 'supabase/migrations/001_init.sql', projectDir), opts).code, 2);
  assert.equal(runHook('guard-files.mjs', fileTool('Write', 'supabase/migrations/002_new.sql', projectDir), opts).code, 0);
  assert.equal(runHook('guard-files.mjs', fileTool('Read', 'README.md', projectDir), opts).code, 0);
});

test('format runs the configured formatter on the edited file', () => {
  const projectDir = makeRepo({
    'src/a.txt': 'hello',
    '.claude/hookshield.json': { format: { enabled: true, commands: { '.txt': ['sh', '-c', 'echo formatted > "$0"', '{file}'] } } },
  });
  const result = runHook('format.mjs', fileTool('Edit', 'src/a.txt', projectDir), { projectDir, stateDir: freshState() });
  assert.equal(result.code, 0);
  assert.equal(fs.readFileSync(path.join(projectDir, 'src/a.txt'), 'utf8').trim(), 'formatted');
});

test('format never blocks when the formatter fails', () => {
  const projectDir = makeRepo({ '.claude/hookshield.json': { format: { enabled: true, commands: { '.ts': ['false'] } } } });
  const result = runHook('format.mjs', fileTool('Edit', 'x.ts', projectDir), { projectDir, stateDir: freshState() });
  assert.equal(result.code, 0);
  assert.match(result.stderr, /formatter "false" failed/);
});

function stopSetup(checkCommand, maxAttempts = 3) {
  const projectDir = makeRepo({ '.claude/hookshield.json': { checks: { enabled: true, commands: [checkCommand], maxAttempts } } });
  return { projectDir, opts: { projectDir, stateDir: freshState() }, stop: { session_id: 's1', cwd: projectDir, stop_hook_active: false } };
}

test('stop hook does nothing when the agent changed no files', () => {
  const { opts, stop } = stopSetup('exit 1');
  assert.equal(runHook('check-on-stop.mjs', stop, opts).code, 0);
});

test('stop hook blocks with the failing output after an edit, then passes once fixed', () => {
  const { projectDir, opts, stop } = stopSetup('test -f fixed || (echo "3 tests failed"; exit 1)');
  runHook('format.mjs', fileTool('Edit', 'a.ts', projectDir), opts);

  const failing = runHook('check-on-stop.mjs', stop, opts);
  assert.equal(failing.code, 2);
  assert.match(failing.stderr, /3 tests failed/);
  assert.match(failing.stderr, /attempt 1 of 3/);

  fs.writeFileSync(path.join(projectDir, 'fixed'), '');
  assert.equal(runHook('check-on-stop.mjs', stop, opts).code, 0);
  assert.equal(runHook('check-on-stop.mjs', stop, opts).code, 0, 'state cleared after a pass');
});

test('stop hook gives up after maxAttempts so the session can never loop forever', () => {
  const { projectDir, opts, stop } = stopSetup('exit 1', 2);
  runHook('format.mjs', fileTool('Edit', 'a.ts', projectDir), opts);
  assert.equal(runHook('check-on-stop.mjs', stop, opts).code, 2);
  assert.equal(runHook('check-on-stop.mjs', stop, opts).code, 2);
  const third = runHook('check-on-stop.mjs', stop, opts);
  assert.equal(third.code, 0);
  assert.match(JSON.parse(third.stdout).systemMessage, /still failing after 2 attempts/);
});
