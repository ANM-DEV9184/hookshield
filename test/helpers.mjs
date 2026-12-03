// Test helpers: throwaway repos and a way to run a hook script as Claude Code would.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export function makeRepo(files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hookshield-test-')));
  fs.mkdirSync(path.join(root, '.git'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

export function runHook(script, input, { projectDir, stateDir, hooksDir = path.join(PACKAGE_ROOT, 'hooks') }) {
  const result = spawnSync(process.execPath, [path.join(hooksDir, script)], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, HOOKSHIELD_STATE_DIR: stateDir },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

export const noTool = () => false;
