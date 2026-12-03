import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addHookshield, removeHookshield, countHookshield } from '../src/settings.mjs';

const theirHook = { type: 'command', command: 'node scripts/my-own-hook.js' };
const existing = Object.freeze({
  permissions: { allow: ['Bash(npm test)'] },
  hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [theirHook] }] },
});

test('adds hookshield to empty settings', () => {
  const result = addHookshield({});
  assert.equal(countHookshield(result), 4);
  assert.deepEqual(Object.keys(result.hooks).sort(), ['PostToolUse', 'PreToolUse', 'Stop']);
});

test('keeps the user\'s own hooks and other settings', () => {
  const result = addHookshield(existing);
  assert.deepEqual(result.permissions, existing.permissions);
  assert.deepEqual(result.hooks.PreToolUse[0], { matcher: 'Bash', hooks: [theirHook] });
  assert.equal(countHookshield(result), 4);
});

test('does not mutate its input', () => {
  const input = structuredClone(existing);
  addHookshield(input);
  assert.deepEqual(input, existing);
});

test('is idempotent: installing twice registers the hooks once', () => {
  assert.deepEqual(addHookshield(addHookshield(existing)), addHookshield(existing));
});

test('remove restores the original settings exactly', () => {
  assert.deepEqual(removeHookshield(addHookshield(existing)), existing);
  assert.deepEqual(removeHookshield(addHookshield({})), {});
});

test('hook commands use the project dir so they work from any folder', () => {
  const commands = Object.values(addHookshield({}).hooks).flat().flatMap((g) => g.hooks).map((h) => h.command);
  for (const command of commands) assert.match(command, /^node "\$CLAUDE_PROJECT_DIR\/\.claude\/hooks\/hookshield\/[\w-]+\.mjs"$/);
});
