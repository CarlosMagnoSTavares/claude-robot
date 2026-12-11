#!/usr/bin/env node
// Claude Code hook -> Claude Robot relay.
// Forwards only session_id, hook_event_name and notification_type (never prompts,
// tool inputs or outputs). Sends from a detached child so Claude Code never waits,
// and always exits 0 so a dead robot or network never breaks Claude Code.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CONFIG = join(homedir(), '.claude', 'robot', 'config.json');
const MAX_STDIN = 8 * 1024 * 1024;

async function send(payload) {
  const { url, token } = JSON.parse(readFileSync(CONFIG, 'utf8'));
  await fetch(new URL('/api/event', url), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: payload,
    signal: AbortSignal.timeout(4000),
  });
}

if (process.argv[2] === '--send') {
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
