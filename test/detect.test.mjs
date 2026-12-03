import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectStack, buildConfig } from '../src/detect.mjs';
import { makeRepo, noTool } from './helpers.mjs';

test('Next.js + Supabase with pnpm, prettier and scripts', () => {
  const root = makeRepo({
    'package.json': {
      scripts: { typecheck: 'tsc --noEmit', lint: 'next lint', test: 'vitest run' },
      dependencies: { next: '15', '@supabase/supabase-js': '2' },
      devDependencies: { prettier: '3', typescript: '5' },
    },
    'pnpm-lock.yaml': '',
    'supabase/config.toml': '',
  });
  const stack = detectStack(root, { has: noTool });
  assert.deepEqual(stack.stacks, ['node', 'next', 'supabase']);
  assert.equal(stack.packageManager, 'pnpm');
  assert.deepEqual(stack.checks, ['pnpm run typecheck', 'pnpm run lint', 'pnpm test']);
  assert.deepEqual(stack.format['.tsx'], ['pnpm', 'exec', 'prettier', '--write', '{file}']);
});

test('falls back to tsc when there is no typecheck script, and skips npm\'s placeholder test', () => {
  const root = makeRepo({
    'package.json': { scripts: { test: 'echo "Error: no test specified" && exit 1' }, devDependencies: { typescript: '5' } },
    'tsconfig.json': '{}',
  });
  const stack = detectStack(root, { has: noTool });
  assert.deepEqual(stack.checks, ['npx --no-install tsc --noEmit']);
  assert.deepEqual(stack.format, {});
});

test('Python with ruff and pytest', () => {
  const root = makeRepo({ 'pyproject.toml': '[tool.ruff]\n[tool.pytest.ini_options]\n' });
  const stack = detectStack(root, { has: noTool });
  assert.deepEqual(stack.checks, ['ruff check .', 'pytest -q']);
  assert.deepEqual(stack.format['.py'], ['ruff', 'format', '{file}']);
});

test('Go and Rust', () => {
  assert.deepEqual(detectStack(makeRepo({ 'go.mod': 'module x' }), { has: noTool }).checks, ['go vet ./...', 'go test ./...']);
  assert.deepEqual(detectStack(makeRepo({ 'Cargo.toml': '' }), { has: noTool }).checks, ['cargo check', 'cargo test']);
});

test('Xcode project gets no slow checks; swiftformat only if installed', () => {
  const root = makeRepo({ 'App.xcodeproj/project.pbxproj': '' });
  assert.deepEqual(detectStack(root, { has: noTool }), { stacks: ['xcode'], packageManager: null, checks: [], format: {} });
  const withFormatter = detectStack(root, { has: (p) => p === 'swiftformat' });
  assert.deepEqual(withFormatter.format['.swift'], ['swiftformat', '--quiet', '{file}']);
});

test('empty repo: everything off, nothing guessed', () => {
  const config = buildConfig(detectStack(makeRepo(), { has: noTool }));
  assert.equal(config.format.enabled, false);
  assert.equal(config.checks.enabled, false);
});
