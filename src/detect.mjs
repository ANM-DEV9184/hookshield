// Reads a repo and works out which formatters and checks fit it. Read-only.
import fs from 'node:fs';
import path from 'node:path';

const JS_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.scss', '.json', '.vue', '.svelte'];
const TYPECHECK_SCRIPTS = ['typecheck', 'type-check', 'check-types', 'tsc'];
const NPM_DEFAULT_TEST = /no test specified/;

const PACKAGE_MANAGERS = [
  { lock: 'pnpm-lock.yaml', name: 'pnpm', exec: ['pnpm', 'exec'] },
  { lock: 'yarn.lock', name: 'yarn', exec: ['yarn'] },
  { lock: 'bun.lockb', name: 'bun', exec: ['bunx'] },
  { lock: 'bun.lock', name: 'bun', exec: ['bunx'] },
];
const NPM = { name: 'npm', exec: ['npx', '--no-install'] };

export function which(program) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  return dirs.some((dir) => {
    try {
      fs.accessSync(path.join(dir, program), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function readJson(file) {
  const text = readText(file);
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

const exists = (root, name) => fs.existsSync(path.join(root, name));
const forExtensions = (extensions, command) => Object.fromEntries(extensions.map((ext) => [ext, command]));

function runScript(pm, script) {
  if (script === 'test') return pm.name === 'bun' ? 'bun run test' : `${pm.name} test`;
  return `${pm.name} run ${script}`;
}

function detectNode(root) {
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg) return null;
  const pm = PACKAGE_MANAGERS.find((m) => exists(root, m.lock)) || NPM;
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const scripts = pkg.scripts || {};
  const stacks = ['node', ...['next', 'expo', 'react', 'vue', 'svelte', '@supabase/supabase-js'].filter((d) => deps[d])]
    .map((s) => s.replace('@supabase/supabase-js', 'supabase'));

  const typecheck = TYPECHECK_SCRIPTS.find((s) => scripts[s]);
  const checks = [
    typecheck ? runScript(pm, typecheck) : null,
    !typecheck && deps.typescript && exists(root, 'tsconfig.json') ? [...pm.exec, 'tsc', '--noEmit'].join(' ') : null,
    scripts.lint ? runScript(pm, 'lint') : null,
    scripts.test && !NPM_DEFAULT_TEST.test(scripts.test) ? runScript(pm, 'test') : null,
  ].filter(Boolean);

  let format = {};
  if (deps['@biomejs/biome']) format = forExtensions(JS_EXTENSIONS, [...pm.exec, 'biome', 'format', '--write', '{file}']);
  else if (deps.prettier) format = forExtensions(JS_EXTENSIONS, [...pm.exec, 'prettier', '--write', '{file}']);

  return { stacks, packageManager: pm.name, checks, format };
}

function detectPython(root, has) {
  const markers = ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'];
  if (!markers.some((m) => exists(root, m))) return null;
  const text = markers.map((m) => readText(path.join(root, m))).join('\n');
  const ruff = /\bruff\b/.test(text) || has('ruff');
  const black = !ruff && (/\bblack\b/.test(text) || has('black'));
  const pytest = /\bpytest\b/.test(text) || exists(root, 'pytest.ini') || exists(root, 'conftest.py');
  return {
    stacks: ['python'],
    checks: [ruff ? 'ruff check .' : null, pytest ? 'pytest -q' : null].filter(Boolean),
    format: ruff ? { '.py': ['ruff', 'format', '{file}'] } : black ? { '.py': ['black', '-q', '{file}'] } : {},
  };
}

function detectGo(root) {
  if (!exists(root, 'go.mod')) return null;
  return { stacks: ['go'], checks: ['go vet ./...', 'go test ./...'], format: { '.go': ['gofmt', '-w', '{file}'] } };
}

function detectRust(root) {
  if (!exists(root, 'Cargo.toml')) return null;
  return { stacks: ['rust'], checks: ['cargo check', 'cargo test'], format: { '.rs': ['rustfmt', '{file}'] } };
}

function detectApple(root, has) {
  const entries = fs.readdirSync(root);
  const xcode = entries.some((e) => e.endsWith('.xcodeproj') || e.endsWith('.xcworkspace'));
  const spm = exists(root, 'Package.swift');
  if (!xcode && !spm) return null;
  return {
    stacks: [xcode ? 'xcode' : 'swift'],
    checks: spm && !xcode ? ['swift build'] : [],
    format: has('swiftformat') ? { '.swift': ['swiftformat', '--quiet', '{file}'] } : {},
  };
}

function detectGradle(root, has) {
  const markers = ['build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'];
  if (!markers.some((m) => exists(root, m))) return null;
  return {
    stacks: ['gradle'],
    checks: [],
    format: has('ktlint') ? forExtensions(['.kt', '.kts'], ['ktlint', '-F', '{file}']) : {},
  };
}

export function detectStack(root, { has = which } = {}) {
  const found = [
    detectNode(root),
    detectPython(root, has),
    detectGo(root),
    detectRust(root),
    detectApple(root, has),
    detectGradle(root, has),
  ].filter(Boolean);
  const stacks = found.flatMap((f) => f.stacks);
  if (exists(root, 'supabase') && !stacks.includes('supabase')) stacks.push('supabase');
  return {
    stacks,
    packageManager: found.find((f) => f.packageManager)?.packageManager || null,
    checks: found.flatMap((f) => f.checks),
    format: Object.assign({}, ...found.map((f) => f.format)),
  };
}

export function buildConfig(stack) {
  return {
    $comment: 'hookshield config. People edit this; the agent cannot. Rule names: see README.',
    disabledRules: [],
    allowCommands: [],
    allowPaths: [],
    format: { enabled: Object.keys(stack.format).length > 0, commands: stack.format },
    checks: { enabled: stack.checks.length > 0, commands: stack.checks, timeoutSeconds: 300, maxAttempts: 3 },
  };
}
