// Pure functions that add or remove hookshield's entries in a Claude Code settings object.
// They never mutate the input and never touch hooks that belong to anyone else.

export const HOOKS_DIR = '.claude/hooks/hookshield';
export const HOOK_FILES = ['lib.mjs', 'rules.mjs', 'guard-bash.mjs', 'guard-files.mjs', 'format.mjs', 'check-on-stop.mjs'];

const command = (file) => `node "$CLAUDE_PROJECT_DIR/${HOOKS_DIR}/${file}"`;
const hook = (file, timeout) => ({ type: 'command', command: command(file), timeout });

export const HOOKSHIELD_ENTRIES = Object.freeze({
  PreToolUse: [
    { matcher: 'Bash', hooks: [hook('guard-bash.mjs', 10)] },
    { matcher: 'Read|Edit|MultiEdit|Write|NotebookEdit|Grep', hooks: [hook('guard-files.mjs', 10)] },
  ],
  PostToolUse: [{ matcher: 'Edit|MultiEdit|Write', hooks: [hook('format.mjs', 60)] }],
  Stop: [{ hooks: [hook('check-on-stop.mjs', 900)] }],
});

const isOurs = (h) => typeof h?.command === 'string' && h.command.includes(`${HOOKS_DIR}/`);

export function removeHookshield(settings = {}) {
  const hooks = settings.hooks || {};
  const cleaned = Object.fromEntries(
    Object.entries(hooks)
      .map(([event, groups]) => [
        event,
        (Array.isArray(groups) ? groups : [])
          .map((group) => ({ ...group, hooks: (group.hooks || []).filter((h) => !isOurs(h)) }))
          .filter((group) => group.hooks.length > 0),
      ])
      .filter(([, groups]) => groups.length > 0),
  );
  const { hooks: _dropped, ...rest } = settings;
  return Object.keys(cleaned).length > 0 ? { ...rest, hooks: cleaned } : rest;
}

export function addHookshield(settings = {}) {
  const base = removeHookshield(settings);
  const hooks = { ...(base.hooks || {}) };
  for (const [event, groups] of Object.entries(HOOKSHIELD_ENTRIES)) {
    hooks[event] = [...(hooks[event] || []), ...structuredClone(groups)];
  }
  return { ...base, hooks };
}

export function countHookshield(settings = {}) {
  return Object.values(settings.hooks || {})
    .flatMap((groups) => (Array.isArray(groups) ? groups : []))
    .flatMap((group) => group.hooks || [])
    .filter(isOurs).length;
}
