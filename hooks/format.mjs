#!/usr/bin/env node
// PostToolUse hook for edits: formats the edited file and marks the session as having changes,
// so the Stop hook knows checks need to run. Never blocks.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readInput, projectDirOf, loadConfig, statePath, readState, writeState } from './lib.mjs';

const FORMAT_TIMEOUT_MS = 30_000;

const input = await readInput();
if (input) {
  const projectDir = projectDirOf(input);
  const config = loadConfig(projectDir);
  const filePath = input.tool_input?.file_path;

  const stateFile = statePath(projectDir, input.session_id);
  writeState(stateFile, { ...readState(stateFile), dirty: true });

  const command = filePath && config.format.enabled ? config.format.commands[path.extname(filePath)] : null;
  if (Array.isArray(command) && command.length > 0) {
    const absolute = path.resolve(input.cwd || projectDir, filePath);
    const [program, ...args] = command.map((part) => part.replaceAll('{file}', absolute));
    try {
      execFileSync(program, args, { cwd: projectDir, timeout: FORMAT_TIMEOUT_MS, stdio: 'pipe' });
    } catch (error) {
      const detail = error.stderr?.toString().trim().split('\n').slice(-3).join(' ') || error.message;
      process.stderr.write(`hookshield: formatter "${program}" failed on ${filePath}: ${detail}\n`);
    }
  }
}
