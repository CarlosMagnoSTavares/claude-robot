#!/usr/bin/env node
// Connects this PC's Claude Code to the robot: the `robot` MCP server (user scope)
// plus hooks in ~/.claude/settings.json so the robot reacts while Claude works.
//   node hooks/install.mjs --url https://robot.example.com --token <USER_TOKEN>
//   node hooks/install.mjs --uninstall
// The relay also serves this file as /connect.mjs with the hook embedded, so the
// control page can show a one-line command. Keeps every existing hook, is safe to
// run twice, and backs up settings.json first.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EMBEDDED_HOOK = null; // replaced with robot-hook.mjs source when served by the relay

const EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Notification', 'Stop', 'SessionEnd'];
// PreToolUse: the kind of tool about to run (her glances) and test commands starting.
const MATCHERS = { PreToolUse: '*', PostToolUse: '*', PermissionRequest: '*' };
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
    if (MATCHERS[ev]) entry.matcher = MATCHERS[ev];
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

// The `claude` CLI is claude.exe or claude.cmd on Windows; a shell finds either.
// Arguments are fixed strings plus a validated URL and base64url token.
function claude(args) {
  return spawnSync('claude', args, { stdio: 'pipe', shell: process.platform === 'win32', encoding: 'utf8' });
}

// With shell: true (Windows) the arguments are joined by spaces, so quote the one with spaces.
function quoteForShell(s) {
  return process.platform === 'win32' ? `"${s}"` : s;
}

function removeMcp() {
  claude(['mcp', 'remove', 'robot', '--scope', 'user']);
}

function addMcp(url, token) {
  removeMcp();
  const mcpUrl = new URL('/mcp', url).href;
  const r = claude(['mcp', 'add', '--scope', 'user', '--transport', 'http', 'robot', mcpUrl,
    '--header', quoteForShell(`Authorization: Bearer ${token}`)]);
  if (r.status === 0) return true;
  console.log('Could not run the claude CLI. Add the MCP server yourself:');
  console.log(`  claude mcp add --scope user --transport http robot ${mcpUrl} --header "Authorization: Bearer ${token}"`);
  return false;
}

async function checkToken(url, token) {
  let res;
  try {
    res = await fetch(new URL('/api/status', url), {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10000),
    });
  } catch (e) {
    fail(`Cannot reach ${url}: ${e.message}`);
  }
  if (res.status === 401) fail('The token was rejected by the relay. Copy the command again from the control page.');
  if (!res.ok) fail(`Relay answered ${res.status}.`);
  return (await res.json()).online === true;
}

if (process.argv.includes('--uninstall')) {
  save(withoutRobotHooks(loadSettings()));
  removeMcp();
  console.log('Claude Robot disconnected: hooks and MCP server removed.');
  process.exit(0);
}

const url = arg('--url');
const token = arg('--token');
if (!url || !/^https:\/\/[^/\s]+\/?$/.test(url)) fail('Usage: --url https://<your-relay-host> --token <USER_TOKEN>');
if (!token || !/^[A-Za-z0-9_-]{20,}$/.test(token)) fail('A --token (USER_TOKEN) is required.');

const online = await checkToken(url, token);
mkdirSync(robotDir, { recursive: true });
if (EMBEDDED_HOOK) writeFileSync(hookPath, EMBEDDED_HOOK);
else copyFileSync(join(dirname(fileURLToPath(import.meta.url)), MARK), hookPath);
writeFileSync(join(robotDir, 'config.json'), JSON.stringify({ url, token }, null, 2) + '\n', { mode: 0o600 });
save(withRobotHooks(loadSettings()));
console.log(`Hooks installed for: ${EVENTS.join(', ')}`);
if (addMcp(url, token)) console.log('MCP server "robot" added for all projects.');
console.log(online ? 'Robot is online.' : 'Robot is offline right now; it will react once it connects.');
console.log('Done. Restart Claude Code (or open a new session) to use the robot.');
