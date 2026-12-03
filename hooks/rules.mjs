// Pure rule checks. No I/O: every input arrives as an argument, so this file is easy to test
// and safe to copy into any repo. A check returns null (allowed) or { rule, reason } (blocked).
import path from 'node:path';

const REASONS = {
  'rm-dangerous': 'recursive delete of a path outside the project, the project root itself, or an unresolved variable',
  'force-push': 'force push can overwrite commits on the remote that other people rely on',
  'no-verify': '--no-verify skips the git hooks that guard this repo',
  'git-discard': 'this throws away uncommitted work and cannot be undone',
  'history-rewrite': 'rewriting history can lose commits for everyone on the branch',
  'db-destructive': 'this deletes data or resets a database',
  'pipe-to-shell': 'piping a download straight into a shell runs code nobody has read',
  'disk-destructive': 'this can wipe a disk or open up permissions on every file',
  'secret-file': 'this file holds secrets (keys, tokens, passwords) that should never enter the chat',
  'migration': 'this migration has probably already run; add a new migration instead of editing it',
  'guard-config': 'hookshield\'s own rules can only be changed by a person, not by the agent',
};

const WRITE_TOOLS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob']);
const PREFIX_WORDS = new Set(['sudo', 'env', 'command', 'time', 'nohup', 'exec', 'xargs']);
const SECRET_READERS = new Set([
  'cat', 'less', 'more', 'head', 'tail', 'bat', 'nl', 'strings', 'od', 'xxd', 'hexdump', 'base64',
  'grep', 'rg', 'ag', 'awk', 'sed', 'cut', 'sort', 'uniq', 'source', '.', 'cp', 'mv', 'scp', 'rsync',
  'curl', 'tee', 'open', 'code', 'vim', 'vi', 'nano', 'diff', 'jq', 'yq',
]);
const SAFE_TMP_ROOTS = ['/tmp/', '/private/tmp/', '/var/folders/', '/private/var/folders/'];
const PROTECTED_BRANCH = /^(?:\S+:)?(?:origin\/)?(main|master|prod|production|release)$/;

const DB_PATTERNS = [
  /\bdrop\s+(table|database|schema|view)\b/i,
  /\btruncate\s+(table\s+)?["\w.]+/i,
  /\bdelete\s+from\s+["\w.]+\s*(;|"|'|$)/i,
  /\bsupabase\s+db\s+reset\b/,
  /\bprisma\s+migrate\s+reset\b/,
  /\bprisma\s+db\s+push\b.*--(force-reset|accept-data-loss)/,
  /\b(rails|rake)\s+db:(drop|reset|purge)\b/,
  /\b(manage\.py|django-admin)\s+flush\b/,
  /\bdropdb\b/,
  /\bterraform\s+destroy\b/,
  /\bkubectl\s+delete\s+(ns|namespace|namespaces)\b/,
];
const DISK_PATTERNS = [
  /\bmkfs(\.\w+)?\b/,
  /\bdd\b[^|;&]*\bof=\/dev\//,
  /\bchmod\s+(-\w*R\w*|--recursive)\s+0?777\b/,
  />\s*\/dev\/(sd|disk|nvme)/,
];
const PIPE_TO_SHELL = /\b(curl|wget)\b[^|;&]*\|\s*(sudo\s+)?(ba|z|da|k)?sh\b/;

const block = (rule) => ({ rule, reason: REASONS[rule] });
const baseName = (token = '') => token.split('/').pop();
const toPosix = (p) => p.replace(/\\/g, '/');

export function isSecretPath(filePath) {
  const norm = toPosix(String(filePath || ''));
  const name = baseName(norm);
  if (/^\.env(\.|$)/.test(name)) return !/\.(example|sample|template|dist|defaults|schema)$/.test(name);
  if (name === '.envrc') return true;
  if (/\.(pem|key|p12|pfx|keystore|jks|p8)$/i.test(name)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(name)) return true;
  if (['credentials.json', '.git-credentials', '.netrc', '.pgpass', 'secrets.json', 'secrets.yml', 'secrets.yaml'].includes(name)) return true;
  if (/^service[-_]?account.*\.json$/i.test(name)) return true;
  if (/firebase-adminsdk.*\.json$/i.test(name)) return true;
  return /(^|\/)\.aws\/credentials$/.test(norm);
}

export function isMigrationPath(relPath) {
  return /(^|\/)(supabase\/migrations|prisma\/migrations|db\/migrate|alembic\/versions|migrations|drizzle)\/.+/
    .test(toPosix(relPath));
}

export function isGuardPath(relPath) {
  const norm = toPosix(relPath);
  return /(^|\/)\.claude\/hookshield\.json$/.test(norm) || /(^|\/)\.claude\/hooks\/hookshield\//.test(norm);
}

// Splits on quote-aware whitespace. Good enough for rule matching; not a full shell parser.
function tokenize(segment) {
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = re.exec(segment)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function stripPrefixes(tokens) {
  let start = 0;
  while (start < tokens.length) {
    const token = tokens[start];
    if (PREFIX_WORDS.has(token) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) start += 1;
    else if (start > 0 && PREFIX_WORDS.has(tokens[start - 1]) && token.startsWith('-')) start += 1;
    else break;
  }
  return tokens.slice(start);
}

function splitSegments(command) {
  return command.split(/&&|\|\||;|\n|\|/).map((s) => stripPrefixes(tokenize(s.trim()))).filter((t) => t.length > 0);
}

function isInside(child, parent) {
  return child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

function isDangerousRmTarget(target, { projectDir, cwd, homeDir }) {
  if (/^\$|\$\{|\$\(|`/.test(target)) return true;
  let cleaned = target;
  if (/(^|\/)\*$/.test(cleaned)) {
    cleaned = cleaned.replace(/\/?\*$/, '');
    if (cleaned === '' || cleaned === '.') return true;
  } else if (cleaned.includes('*')) {
    return false;
  }
  if (cleaned === '~' || cleaned.startsWith('~/')) cleaned = homeDir + cleaned.slice(1);
  const resolved = path.resolve(cwd, cleaned || '/');
  if (SAFE_TMP_ROOTS.some((root) => (resolved + '/').startsWith(root) && resolved + '/' !== root)) return false;
  return resolved === projectDir || !isInside(resolved, projectDir);
}

function rmRule(tokens, ctx) {
  if (baseName(tokens[0]) !== 'rm') return null;
  let recursive = false;
  let endOfOptions = false;
  const targets = [];
  for (const token of tokens.slice(1)) {
    if (!endOfOptions && token === '--') endOfOptions = true;
    else if (!endOfOptions && token.startsWith('--')) recursive = recursive || token === '--recursive';
    else if (!endOfOptions && /^-[a-zA-Z]+$/.test(token)) recursive = recursive || /[rR]/.test(token);
    else targets.push(token);
  }
  if (!recursive) return null;
  return targets.some((t) => isDangerousRmTarget(t, ctx)) ? block('rm-dangerous') : null;
}

function parseGit(tokens) {
  let i = 1;
  while (i < tokens.length && tokens[i].startsWith('-')) {
    i += ['-C', '-c', '--git-dir', '--work-tree'].includes(tokens[i]) ? 2 : 1;
  }
  const args = tokens.slice(i + 1);
  const shortFlags = args.filter((a) => /^-[a-zA-Z]+$/.test(a)).map((a) => a.slice(1)).join('');
  return { sub: tokens[i], args, shortFlags, has: (...names) => args.some((a) => names.includes(a)) };
}

function gitPushRule({ args, shortFlags, has }) {
  if (has('--no-verify')) return block('no-verify');
  if (has('--force') || shortFlags.includes('f') || args.some((a) => a.startsWith('+'))) return block('force-push');
  const lease = args.some((a) => a.startsWith('--force-with-lease') || a === '--force-if-includes');
  return lease && args.some((a) => PROTECTED_BRANCH.test(a)) ? block('force-push') : null;
}

function gitRule(tokens) {
  if (baseName(tokens[0]) !== 'git') return null;
  const git = parseGit(tokens);
  const { sub, args, shortFlags, has } = git;
  switch (sub) {
    case 'push': return gitPushRule(git);
    case 'commit': return has('--no-verify') || shortFlags.includes('n') ? block('no-verify') : null;
    case 'reset': return has('--hard') ? block('git-discard') : null;
    case 'clean': return (has('--force') || shortFlags.includes('f')) && !shortFlags.includes('n') ? block('git-discard') : null;
    case 'checkout': return has('.') ? block('git-discard') : null;
    case 'restore': return has('.') && !has('--staged', '-S') ? block('git-discard') : null;
    case 'stash': return args[0] === 'clear' ? block('git-discard') : null;
    case 'filter-branch':
    case 'filter-repo': return block('history-rewrite');
    default: return null;
  }
}

function secretShellRule(tokens) {
  const name = baseName(tokens[0]);
  const isGitAdd = name === 'git' && parseGit(tokens).sub === 'add';
  if (!isGitAdd && !SECRET_READERS.has(name)) return null;
  const operands = tokens.slice(1).map((t) => t.replace(/^</, '').replace(/^--[\w-]+=/, '')).filter(Boolean);
  return operands.some(isSecretPath) ? block('secret-file') : null;
}

function isAllowed(text, patterns = []) {
  return patterns.some((pattern) => {
    try {
      return new RegExp(pattern).test(text);
    } catch {
      return text.includes(pattern);
    }
  });
}

export function checkCommand(command, options = {}) {
  const text = String(command || '').trim();
  if (!text) return null;
  if (isAllowed(text, options.allowCommands)) return null;
  const projectDir = path.resolve(options.projectDir || process.cwd());
  const ctx = { projectDir, cwd: path.resolve(options.cwd || projectDir), homeDir: options.homeDir || process.env.HOME || '/' };

  if (PIPE_TO_SHELL.test(text)) return block('pipe-to-shell');
  if (DB_PATTERNS.some((re) => re.test(text))) return block('db-destructive');
  if (DISK_PATTERNS.some((re) => re.test(text))) return block('disk-destructive');
  for (const tokens of splitSegments(text)) {
    const hit = rmRule(tokens, ctx) || gitRule(tokens) || secretShellRule(tokens);
    if (hit) return hit;
  }
  return null;
}

export function checkFileAccess({ tool, filePath, exists, projectDir, allowPaths = [] }) {
  if (!filePath || !(WRITE_TOOLS.has(tool) || READ_TOOLS.has(tool))) return null;
  const root = path.resolve(projectDir || process.cwd());
  const rel = toPosix(path.relative(root, path.resolve(root, filePath)));
  if (allowPaths.some((p) => rel.includes(p) || toPosix(filePath).includes(p))) return null;
  if (isSecretPath(filePath)) return block('secret-file');
  if (!WRITE_TOOLS.has(tool)) return null;
  if (isGuardPath(rel)) return block('guard-config');
  if (exists && isMigrationPath(rel)) return block('migration');
  return null;
}
