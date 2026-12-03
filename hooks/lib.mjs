// Shared runtime for the hook scripts: read Claude Code's hook JSON, load config, block, keep state.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CONFIG_RELATIVE_PATH = '.claude/hookshield.json';

export const DEFAULT_CONFIG = Object.freeze({
  disabledRules: [],
  allowCommands: [],
  allowPaths: [],
  format: { enabled: true, commands: {} },
  checks: { enabled: true, commands: [], timeoutSeconds: 300, maxAttempts: 3 },
});

export async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (error) {
    process.stderr.write(`hookshield: could not parse hook input (${error.message}); allowing this call.\n`);
    return null;
  }
}

export function projectDirOf(input) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || input?.cwd || process.cwd());
}

export function loadConfig(projectDir) {
  const file = path.join(projectDir, CONFIG_RELATIVE_PATH);
  if (!fs.existsSync(file)) return DEFAULT_CONFIG;
  try {
    const user = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      ...DEFAULT_CONFIG,
      ...user,
      format: { ...DEFAULT_CONFIG.format, ...user.format },
      checks: { ...DEFAULT_CONFIG.checks, ...user.checks },
    };
  } catch (error) {
    // Broken config must not switch the guard off: keep every rule on and say why.
    process.stderr.write(`hookshield: ${CONFIG_RELATIVE_PATH} is not valid JSON (${error.message}); using defaults.\n`);
    return DEFAULT_CONFIG;
  }
}

export function deny(result) {
  process.stderr.write(
    `hookshield blocked this (${result.rule}): ${result.reason}.\n` +
    'Do not try to get around this block another way. If it is really needed, stop and tell the user ' +
    'what you wanted to do and why. They can do it themselves, or allow it in .claude/hookshield.json.\n',
  );
  process.exit(2);
}

export function isRuleEnabled(config, rule) {
  return !(config.disabledRules || []).includes(rule);
}

function stateDir() {
  return process.env.HOOKSHIELD_STATE_DIR || path.join(os.tmpdir(), 'hookshield');
}

export function statePath(projectDir, sessionId) {
  const hash = crypto.createHash('sha1').update(projectDir).digest('hex').slice(0, 12);
  const session = String(sessionId || 'default').replace(/[^\w-]/g, '_');
  return path.join(stateDir(), `${hash}-${session}.json`);
}

export function readState(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { dirty: false, attempts: 0 };
  }
}

export function writeState(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
}

export function clearState(file) {
  fs.rmSync(file, { force: true });
}
