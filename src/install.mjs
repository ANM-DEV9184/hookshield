// Installs, removes and reports hookshield in a repo. All file writes live here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectStack, buildConfig, which } from './detect.mjs';
import { addHookshield, removeHookshield, countHookshield, HOOKS_DIR, HOOK_FILES } from './settings.mjs';

const PACKAGE_HOOKS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hooks');
const BACKUP_SUFFIX = '.hookshield-backup';

const paths = (root) => ({
  settings: path.join(root, '.claude', 'settings.json'),
  config: path.join(root, '.claude', 'hookshield.json'),
  hooksDir: path.join(root, HOOKS_DIR),
});

export function findRoot(start) {
  let dir = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return { exists: false, value: fallback };
  const text = fs.readFileSync(file, 'utf8');
  try {
    return { exists: true, value: text.trim() ? JSON.parse(text) : fallback };
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}). Fix it first; nothing was changed.`);
  }
}

const writeJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);

function removeIfEmpty(dir) {
  if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

export function install({ root, dryRun = false, has = which }) {
  const p = paths(root);
  const settings = readJsonFile(p.settings, {});
  const existingConfig = readJsonFile(p.config, null);
  const stack = detectStack(root, { has });
  const config = existingConfig.exists ? existingConfig.value : buildConfig(stack);
  const backup = settings.exists && !fs.existsSync(p.settings + BACKUP_SUFFIX) ? p.settings + BACKUP_SUFFIX : null;

  if (!dryRun) {
    fs.mkdirSync(p.hooksDir, { recursive: true });
    for (const file of HOOK_FILES) fs.copyFileSync(path.join(PACKAGE_HOOKS, file), path.join(p.hooksDir, file));
    if (backup) fs.copyFileSync(p.settings, backup);
    writeJson(p.settings, addHookshield(settings.value));
    if (!existingConfig.exists) writeJson(p.config, config);
  }
  return { root, stack, config, configExists: existingConfig.exists, backup, dryRun };
}

export function uninstall({ root, dryRun = false }) {
  const p = paths(root);
  const settings = readJsonFile(p.settings, {});
  const removedHooks = countHookshield(settings.value);
  if (!dryRun) {
    if (settings.exists) writeJson(p.settings, removeHookshield(settings.value));
    fs.rmSync(p.hooksDir, { recursive: true, force: true });
    fs.rmSync(p.config, { force: true });
    removeIfEmpty(path.dirname(p.hooksDir));
  }
  return { root, removedHooks, dryRun };
}

export function status({ root }) {
  const p = paths(root);
  const settings = readJsonFile(p.settings, {});
  const registeredHooks = countHookshield(settings.value);
  const missingFiles = HOOK_FILES.filter((f) => !fs.existsSync(path.join(p.hooksDir, f)));
  return {
    root,
    registeredHooks,
    missingFiles,
    configPresent: fs.existsSync(p.config),
    installed: registeredHooks > 0 && missingFiles.length === 0,
  };
}
