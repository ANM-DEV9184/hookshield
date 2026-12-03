#!/usr/bin/env node
// PreToolUse hook for Bash: blocks destructive commands before they run.
import { readInput, projectDirOf, loadConfig, deny, isRuleEnabled } from './lib.mjs';
import { checkCommand } from './rules.mjs';

const input = await readInput();
if (input) {
  const projectDir = projectDirOf(input);
  const config = loadConfig(projectDir);
  const result = checkCommand(input.tool_input?.command, {
    projectDir,
    cwd: input.cwd || projectDir,
    allowCommands: config.allowCommands,
  });
  if (result && isRuleEnabled(config, result.rule)) deny(result);
}
