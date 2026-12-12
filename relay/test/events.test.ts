import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { applyHook, mapHook, mergeState, STALE_MS, type Sessions } from '../src/events';
import { USER, connectRobot } from './helpers';

const NOW = 1_000_000_000;

describe('mapHook', () => {
  it('maps Claude Code hook events to robot states', () => {
    expect(mapHook({ hook_event_name: 'UserPromptSubmit' })).toEqual({ kind: 'set', state: 'working' });
    expect(mapHook({ hook_event_name: 'PostToolUse' })).toEqual({ kind: 'set', state: 'working' });
    expect(mapHook({ hook_event_name: 'PermissionRequest' })).toEqual({ kind: 'set', state: 'waiting' });
    expect(mapHook({ hook_event_name: 'Notification', notification_type: 'elicitation_dialog' })).toEqual({ kind: 'set', state: 'waiting' });
    expect(mapHook({ hook_event_name: 'Stop' })).toEqual({ kind: 'set', state: 'done' });
    expect(mapHook({ hook_event_name: 'SessionEnd' })).toEqual({ kind: 'end' });
  });

  it('ignores idle reminders and unknown events', () => {
    expect(mapHook({ hook_event_name: 'Notification', notification_type: 'idle_prompt' })).toBeNull();
    expect(mapHook({ hook_event_name: 'Whatever' })).toBeNull();
  });
});

describe('mergeState', () => {
  it('prefers waiting over working over done', () => {
    const s: Sessions = { a: { state: 'working', at: NOW }, b: { state: 'waiting', at: NOW } };
    expect(mergeState(s, NOW)).toBe('waiting');
    expect(mergeState({ a: { state: 'done', at: NOW }, b: { state: 'working', at: NOW } }, NOW)).toBe('working');
  });

  it('ignores stale sessions and is idle when empty', () => {
    const s: Sessions = { a: { state: 'waiting', at: NOW - STALE_MS - 60_000 }, b: { state: 'working', at: NOW } };
    expect(mergeState(s, NOW)).toBe('working');
    expect(mergeState({}, NOW)).toBe('idle');
  });
});

describe('applyHook', () => {
  it('sends a state only when the merged state changes', () => {
    let r = applyHook({}, 'a', { kind: 'set', state: 'working' }, NOW);
    expect(r.send).toEqual(['working']);
    r = applyHook(r.sessions, 'a', { kind: 'set', state: 'working' }, NOW + 1);
    expect(r.send).toEqual([]);
  });

  it('always sends done, then the state still running elsewhere', () => {
    let r = applyHook({}, 'a', { kind: 'set', state: 'working' }, NOW);
    r = applyHook(r.sessions, 'b', { kind: 'set', state: 'working' }, NOW);
    r = applyHook(r.sessions, 'b', { kind: 'set', state: 'done' }, NOW);
    expect(r.send).toEqual(['done', 'working']);
  });

  it('drops a session on end and goes idle when none remain', () => {
    let r = applyHook({}, 'a', { kind: 'set', state: 'waiting' }, NOW);
    r = applyHook(r.sessions, 'a', { kind: 'end' }, NOW);
    expect(r.sessions).toEqual({});
    expect(r.send).toEqual(['idle']);
  });
});

function postEvent(body: unknown, auth: string | null = USER) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  return SELF.fetch('https://robot.test/api/event', { method: 'POST', headers, body: JSON.stringify(body) });
}

describe('/api/event', () => {
  it('requires the user token', async () => {
    expect((await postEvent({ session_id: 's', hook_event_name: 'Stop' }, null)).status).toBe(401);
  });

  it('answers 204 even when the robot is offline', async () => {
    expect((await postEvent({ session_id: 's', hook_event_name: 'Stop' })).status).toBe(204);
  });

  it('drives the robot from hook events across sessions', async () => {
    const robot = await connectRobot();
    const events = () => robot.received.filter((m) => m.t === 'event').map((m) => m.e);
    await postEvent({ session_id: 's1', hook_event_name: 'UserPromptSubmit' });
    await postEvent({ session_id: 's2', hook_event_name: 'PermissionRequest' });
    await postEvent({ session_id: 's1', hook_event_name: 'PostToolUse' });
    await postEvent({ session_id: 's2', hook_event_name: 'PostToolUse' });
    expect(events()).toEqual(['working', 'waiting', 'working']);
    robot.ws.close(1000);
  });
});

describe('testReaction', () => {
  it('cheers while tests run, nods when they pass, sulks when they fail', async () => {
    const { testReaction } = await import('../src/events');
    expect(testReaction('start', 'normal')).toEqual([{ t: 'face', expr: 'curious', secs: 90 }]);
    expect(testReaction('pass', 'normal')).toEqual([{ t: 'face', expr: 'happy', secs: 6 }, { t: 'trick', name: 'nod' }]);
    expect(testReaction('fail', 'party')).toEqual([{ t: 'face', expr: 'angry', secs: 8 }, { t: 'trick', name: 'shake' }]);
  });

  it('keeps the wheels still in quiet and ignores anything else', async () => {
    const { testReaction } = await import('../src/events');
    expect(testReaction('pass', 'quiet')).toEqual([{ t: 'face', expr: 'happy', secs: 6 }]);
    expect(testReaction('fail', 'quiet')).toEqual([{ t: 'face', expr: 'angry', secs: 8 }]);
    expect(testReaction('rm -rf', 'normal')).toEqual([]);
    expect(testReaction(undefined, 'normal')).toEqual([]);
  });
});
