#!/usr/bin/env node
// Stop hook: if the agent changed files this session, run the project's checks before it may finish.
// A failure sends the output back to the agent (exit 2). After maxAttempts it lets the agent stop
// and tells the user, so a broken environment can never trap the session in a loop.
import { spawnSync } from 'node:child_process';
import { readInput, projectDirOf, loadConfig, statePath, readState, writeState, clearState } from './lib.mjs';

const OUTPUT_TAIL_LINES = 40;
const MAX_BUFFER_BYTES = 20 * 1024 * 1024;

function runCheck(command, cwd, timeoutSeconds) {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutSeconds * 1000,
    maxBuffer: MAX_BUFFER_BYTES,
  });
  if (result.status === 0) return null;
  const output = `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-OUTPUT_TAIL_LINES).join('\n');
  const why = result.error?.code === 'ETIMEDOUT' || result.signal ? `timed out after ${timeoutSeconds}s` : `exited with ${result.status}`;
  return { command, why, output };
}

function describe(failures) {
  return failures.map((f) => `\n$ ${f.command}  (${f.why})\n${f.output}`).join('\n');
}

const input = await readInput();
if (input) {
  const projectDir = projectDirOf(input);
  const { checks } = loadConfig(projectDir);
  const stateFile = statePath(projectDir, input.session_id);
  const state = readState(stateFile);

  if (checks.enabled && checks.commands.length > 0 && state.dirty) {
    const failures = checks.commands.map((c) => runCheck(c, projectDir, checks.timeoutSeconds)).filter(Boolean);
    if (failures.length === 0) {
      clearState(stateFile);
    } else {
      const attempts = (state.attempts || 0) + 1;
      writeState(stateFile, { dirty: true, attempts });
      if (attempts <= checks.maxAttempts) {
        process.stderr.write(
          `hookshield: you changed files, and these checks fail. Fix them before you finish ` +
          `(attempt ${attempts} of ${checks.maxAttempts}):${describe(failures)}\n`,
        );
        process.exit(2);
      }
      const names = failures.map((f) => f.command).join(', ');
      process.stdout.write(JSON.stringify({
        systemMessage: `hookshield: checks still failing after ${checks.maxAttempts} attempts (${names}). Stopping anyway; please look.`,
      }));
    }
  }
}
