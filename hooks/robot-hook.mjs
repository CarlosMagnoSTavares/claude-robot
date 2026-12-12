#!/usr/bin/env node
// Claude Code hook -> Claude Robot relay.
// Forwards only session_id, hook_event_name, notification_type, the kind of tool about
// to run (read/edit/run/web) and, for test commands, "start" / "pass" / "fail" worked
// out here (never prompts, commands, file names or outputs). Sends from a detached
// child so Claude Code never waits, and always exits 0 so a dead robot or network
// never breaks Claude Code.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CONFIG = join(homedir(), '.claude', 'robot', 'config.json');
const MAX_STDIN = 8 * 1024 * 1024;

const TEST_CMD = new RegExp(String.raw`(^|[\s;&|(])(npx |rtk |pnpm |yarn |bunx? )?` +
  String.raw`(vitest|jest|pytest|mocha|playwright test|cargo test|go test|dotnet test|phpunit|rspec|` +
  String.raw`(npm|pnpm|yarn|bun)( run)? test|node --test|rtk test)(?=$|[\s;&|)])`);
const FAILED = [
  /\b[1-9]\d* (failed|failing|failures?)\b/i,
  /^# fail [1-9]/m,
  /^\s*FAIL\b/m,
  /\b(Error: Cannot find module|SyntaxError|command not found)\b/,
];
const PASSED = [/\b\d+ (passed|passing)\b/i, /^# pass \d+/m, /\btest result: ok\b/, /^OK\b/m];

const TOOL_KINDS = [
  [/^(Read|Grep|Glob|LS|NotebookRead)$/, 'read'],
  [/^(Edit|MultiEdit|Write|NotebookEdit)$/, 'edit'],
  [/^(Bash|PowerShell|BashOutput)$/, 'run'],
  [/^(WebSearch|WebFetch)$|^mcp__.*(browser|chrome|devtools)/i, 'web'],
];

/** What kind of tool Claude is about to use ("read" | "edit" | "run" | "web"), from its name only. */
export function toolKind(hook) {
  if (hook?.hook_event_name !== 'PreToolUse') return null;
  const name = String(hook.tool_name ?? '');
  for (const [re, kind] of TOOL_KINDS) if (re.test(name)) return kind;
  return null;
}

/** "start" | "pass" | "fail" for a test command run through Bash, else null. */
export function testSignal(hook) {
  if (hook?.tool_name !== 'Bash' || !TEST_CMD.test(String(hook.tool_input?.command ?? ''))) return null;
  if (hook.hook_event_name === 'PreToolUse') return 'start';
  if (hook.hook_event_name !== 'PostToolUse') return null;
  const r = hook.tool_response ?? {};
  const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}${typeof r === 'string' ? r : ''}`;
  if (FAILED.some((re) => re.test(out))) return 'fail';
  return PASSED.some((re) => re.test(out)) ? 'pass' : null;
}

async function send(payload) {
  const { url, token } = JSON.parse(readFileSync(CONFIG, 'utf8'));
  await fetch(new URL('/api/event', url), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: payload,
    signal: AbortSignal.timeout(4000),
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (!isMain) {
  // imported by tests
} else if (process.argv[2] === '--send') {
  send(process.argv[3]).catch(() => {}).finally(() => process.exit(0));
} else {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    if (raw.length < MAX_STDIN) raw += chunk;
  });
  process.stdin.on('end', () => {
    try {
      const hook = JSON.parse(raw);
      const payload = JSON.stringify({
        session_id: hook.session_id,
        hook_event_name: hook.hook_event_name,
        notification_type: hook.notification_type,
        test: testSignal(hook) ?? undefined,
        tool: toolKind(hook) ?? undefined,
      });
      spawn(process.execPath, [fileURLToPath(import.meta.url), '--send', payload], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } catch {
      // not JSON (or truncated): skip this event
    }
    process.exit(0);
  });
}
