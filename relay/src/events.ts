// Claude Code hook events → one robot mood, merged across sessions.
import type { Cmd, RobotEvent } from './commands';

export type State = 'waiting' | 'working' | 'done' | 'idle';
export type Sessions = Record<string, { state: State; at: number }>;
export type Mapped = { kind: 'set'; state: Exclude<State, 'idle'> } | { kind: 'end' } | null;

export const STALE_MS = 30 * 60 * 1000;
const PRIORITY: State[] = ['waiting', 'working', 'done', 'idle'];
const ASKS_USER = new Set(['permission_prompt', 'elicitation_dialog']);

export type HookPayload = { hook_event_name?: unknown; notification_type?: unknown; test?: unknown; tool?: unknown };

export function mapHook(p: HookPayload): Mapped {
  switch (p.hook_event_name) {
    case 'UserPromptSubmit':
    case 'PostToolUse':
      return { kind: 'set', state: 'working' };
    case 'PermissionRequest':
      return { kind: 'set', state: 'waiting' };
    case 'Notification':
      // idle_prompt fires ~60 s after every answer: "done" already covered it.
      return ASKS_USER.has(String(p.notification_type)) ? { kind: 'set', state: 'waiting' } : null;
    case 'Stop':
      return { kind: 'set', state: 'done' };
    case 'SessionEnd':
      return { kind: 'end' };
    default:
      return null;
  }
}

export function mergeState(sessions: Sessions, now: number): State {
  let best: State = 'idle';
  for (const { state, at } of Object.values(sessions)) {
    if (now - at > STALE_MS) continue;
    if (PRIORITY.indexOf(state) < PRIORITY.indexOf(best)) best = state;
  }
  return best;
}

function prune(sessions: Sessions, now: number): Sessions {
  return Object.fromEntries(Object.entries(sessions).filter(([, s]) => now - s.at <= STALE_MS));
}

/** Returns the new session map and the robot events to send, in order. */
export function applyHook(
  sessions: Sessions,
  sessionId: string,
  mapped: Exclude<Mapped, null>,
  now: number,
): { sessions: Sessions; send: RobotEvent[] } {
  const before = mergeState(sessions, now);
  const next = prune(sessions, now);
  if (mapped.kind === 'end') delete next[sessionId];
  else next[sessionId] = { state: mapped.state, at: now };
  const after = mergeState(next, now);

  const send: RobotEvent[] = [];
  if (mapped.kind === 'set' && mapped.state === 'done') {
    send.push('done');  // one-shot celebration, even if another session is busy
    if (after === 'working' || after === 'waiting') send.push(after);
  } else if (after !== before && after !== 'done') {
    send.push(after);
  }
  return { sessions: next, send };
}

/** The hook saw a test command start or finish (it sends only start/pass/fail, never output). */
export function testReaction(test: unknown, level: unknown): Cmd[] {
  const still = level === 'quiet';
  switch (test) {
    case 'start':
      return [{ t: 'face', expr: 'curious', secs: 90 }]; // watching, fingers crossed
    case 'pass':
      return still ? [{ t: 'face', expr: 'happy', secs: 6 }] : [{ t: 'face', expr: 'happy', secs: 6 }, { t: 'trick', name: 'nod' }];
    case 'fail':
      return still ? [{ t: 'face', expr: 'angry', secs: 8 }] : [{ t: 'face', expr: 'angry', secs: 8 }, { t: 'trick', name: 'shake' }];
    default:
      return [];
  }
}
