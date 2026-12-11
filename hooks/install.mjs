#!/usr/bin/env node
// Installs the Claude Robot hooks into ~/.claude/settings.json (user scope).
//   node hooks/install.mjs --url https://robot.example.com --token <USER_TOKEN>
//   node hooks/install.mjs --uninstall
// Keeps every existing hook, is safe to run twice, and backs up settings.json first.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EVENTS = ['UserPromptSubmit', 'PostToolUse', 'PermissionRequest', 'Notification', 'Stop', 'SessionEnd'];
const TOOL_EVENTS = new Set(['PostToolUse', 'PermissionRequest']);
const MARK = 'robot-hook.mjs';

const claudeDir = join(homedir(), '.claude');
const robotDir = join(claudeDir, 'robot');
const settingsPath = join(claudeDir, 'settings.json');
const hookPath = join(robotDir, MARK);

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function loadSettings() {
  if (!existsSync(settingsPath)) return {};
  try {
    return JSON.parse(readFileSync(settingsPath, 'utf8'));
  } catch {
    fail(`${settingsPath} is not valid JSON; fix it first.`);
  }
}

function withoutRobotHooks(settings) {
  const hooks = { ...(settings.hooks ?? {}) };
  for (const ev of Object.keys(hooks)) {
    hooks[ev] = hooks[ev]
      .map((m) => ({ ...m, hooks: (m.hooks ?? []).filter((h) => !String(h.command ?? '').includes(MARK)) }))
      .filter((m) => m.hooks.length > 0);
    if (hooks[ev].length === 0) delete hooks[ev];
  }
  return { ...settings, hooks };
}

function withRobotHooks(settings) {
  const clean = withoutRobotHooks(settings);
  const command = `node "${hookPath.replaceAll('\\', '/')}"`;
  const hooks = { ...clean.hooks };
  for (const ev of EVENTS) {
    const entry = { hooks: [{ type: 'command', command, timeout: 5 }] };
    if (TOOL_EVENTS.has(ev)) entry.matcher = '*';
    hooks[ev] = [...(hooks[ev] ?? []), entry];
  }
  return { ...clean, hooks };
}

function save(settings) {
  if (existsSync(settingsPath)) {
    copyFileSync(settingsPath, `${settingsPath}.bak-robot-${Date.now()}`);
  }
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + '\n');
}

if (process.argv.includes('--uninstall')) {
  save(withoutRobotHooks(loadSettings()));
  console.log('Claude Robot hooks removed.');
  process.exit(0);
}

const url = arg('--url');
const token = arg('--token');
if (!url || !/^https:\/\/[^/\s]+\/?$/.test(url)) fail('Usage: --url https://<your-relay-host> --token <USER_TOKEN>');
if (!token || token.length < 20) fail('A --token (USER_TOKEN) is required.');

mkdirSync(robotDir, { recursive: true });
copyFileSync(join(dirname(fileURLToPath(import.meta.url)), MARK), hookPath);
writeFileSync(join(robotDir, 'config.json'), JSON.stringify({ url, token }, null, 2) + '\n', { mode: 0o600 });
save(withRobotHooks(loadSettings()));
console.log(`Claude Robot hooks installed for: ${EVENTS.join(', ')}`);
