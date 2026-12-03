#!/usr/bin/env node
// PreToolUse hook for file tools: keeps secrets out of the chat and applied migrations untouched.
import fs from 'node:fs';
import path from 'node:path';
import { readInput, projectDirOf, loadConfig, deny, isRuleEnabled } from './lib.mjs';
import { checkFileAccess } from './rules.mjs';

const input = await readInput();
if (input) {
  const projectDir = projectDirOf(input);
  const config = loadConfig(projectDir);
  const toolInput = input.tool_input || {};
  const filePath = toolInput.file_path || toolInput.notebook_path || toolInput.path;
  if (filePath) {
    const absolute = path.resolve(input.cwd || projectDir, filePath);
    const result = checkFileAccess({
      tool: input.tool_name,
      filePath: absolute,
      exists: fs.existsSync(absolute),
      projectDir,
      allowPaths: config.allowPaths,
    });
    if (result && isRuleEnabled(config, result.rule)) deny(result);
  }
}
