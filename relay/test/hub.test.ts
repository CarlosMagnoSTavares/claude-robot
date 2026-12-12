import { SELF } from 'cloudflare:test';
import { USER, DEVICE, connectRobot } from './helpers';
import { describe, expect, it } from 'vitest';

function cmd(body: unknown, auth: string | null = USER) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  return SELF.fetch('https://robot.test/api/cmd', { method: 'POST', headers, body: JSON.stringify(body) });
}

describe('auth', () => {
  it('rejects /api/cmd without a token', async () => {
    expect((await cmd({ t: 'stop' }, null)).status).toBe(401);
  });

  it('rejects /api/cmd with the device token', async () => {
    expect((await cmd({ t: 'stop' }, DEVICE)).status).toBe(401);
  });

  it('rejects a robot connection with a wrong device token', async () => {
    const res = await SELF.fetch('https://robot.test/robot', {
      headers: { Upgrade: 'websocket', Authorization: USER },
    });
    expect(res.status).toBe(401);
  });
});

describe('commands', () => {
  it('reports robot offline and rejects invalid commands', async () => {
    expect(await (await cmd({ t: 'stop' })).json()).toEqual({ ok: false, error: 'robot offline' });
    const bad = await cmd({ t: 'move', dir: 'x' });
    expect(bad.status).toBe(400);
  });

  it('forwards a validated command to the robot and returns its reply', async () => {
    const robot = await connectRobot();
    const res = await cmd({ t: 'move', dir: 'f', ms: 99999 });
    expect(await res.json()).toEqual({ ok: true });
    expect(robot.received.at(-1)).toMatchObject({ t: 'move', dir: 'f', ms: 3000, speed: 70 });
    robot.ws.close(1000);
  });

  it('newest robot connection wins', async () => {
    const first = await connectRobot();
    const second = await connectRobot();
    expect(await first.closed).toBe(4000);
    await cmd({ t: 'stop' });
    expect(second.received.some((m) => m.t === 'stop')).toBe(true);
    expect(first.received.some((m) => m.t === 'stop')).toBe(false);
    second.ws.close(1000);
  });

  it('times out when the robot never acks and does not resend later', async () => {
    const silent = await connectRobot(false);
    const res = await cmd({ t: 'trick', name: 'dance' });
    expect(await res.json()).toEqual({ ok: false, error: 'timeout' });
    silent.ws.close(1000);
    const again = await connectRobot();
    await new Promise((r) => setTimeout(r, 200));
    expect(again.received.some((m) => m.t === 'trick')).toBe(false);
    again.ws.close(1000);
  }, 10000);

  it('serves cached status with online flag', async () => {
    const robot = await connectRobot();
    robot.ws.send(JSON.stringify({ t: 'status', ssid: 'Home', rssi: -50, level: 'normal' }));
    await new Promise((r) => setTimeout(r, 100));
    const res = await SELF.fetch('https://robot.test/api/status', { headers: { Authorization: USER } });
    expect(await res.json()).toMatchObject({ online: true, ssid: 'Home', level: 'normal' });
    robot.ws.close(1000);
  });
});

describe('robot on firmware without turn calibration', () => {
  async function legacyRobot() {
    const robot = await connectRobot();
    robot.ws.send(JSON.stringify({ t: 'status', uptime_s: 5, level: 'quiet' }));
    await new Promise((r) => setTimeout(r, 50));
    return robot;
  }

  it('replays a dance as calibrated moves and reports how long it runs', async () => {
    const robot = await legacyRobot();
    const reply = (await (await cmd({ t: 'trick', name: 'wiggle' })).json()) as { ok: boolean; busyMs: number };
    expect(reply.ok).toBe(true);
    expect(reply.busyMs).toBeGreaterThan(1000);
    await new Promise((r) => setTimeout(r, reply.busyMs + 200));
    const moves = robot.received.filter((m) => m.t === 'move');
    expect(moves.map((m) => `${m.dir}${m.ms}`)).toEqual(['l100', 'r130', 'l100', 'r130', 'l100', 'r130']);
    expect(robot.received.some((m) => m.t === 'trick')).toBe(false);
    robot.ws.close(1000);
  });

  it('a stop cancels the rest of a replayed trick', async () => {
    const robot = await legacyRobot();
    await cmd({ t: 'trick', name: 'party' });
    await cmd({ t: 'stop' });
    const sent = robot.received.length;
    await new Promise((r) => setTimeout(r, 1500));
    expect(robot.received.length).toBe(sent);
    robot.ws.close(1000);
  });

  it('keeps the firmware quiet but remembers and reports the chosen level', async () => {
    const robot = await legacyRobot();
    expect(await (await cmd({ t: 'level', level: 'party' })).json()).toMatchObject({ ok: true });
    expect(robot.received.at(-1)).toMatchObject({ t: 'level', level: 'quiet' });
    const status = (await (await SELF.fetch('https://robot.test/api/status', { headers: { Authorization: USER } })).json()) as any;
    expect(status.level).toBe('party');
    robot.ws.close(1000);
  });
});

describe('calendar API', () => {
  const api = (method: string, body?: unknown) =>
    SELF.fetch('https://robot.test/api/calendar', {
      method,
      headers: { Authorization: USER, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  it('needs the user token', async () => {
    expect((await SELF.fetch('https://robot.test/api/calendar')).status).toBe(401);
  });

  it('rejects links that are not Outlook or Google calendars, and never echoes the link', async () => {
    const r = await api('POST', { url: 'https://evil.com/cal.ics' });
    expect(r.status).toBe(400);
    expect(JSON.stringify(await r.json())).not.toContain('evil');
    expect(await (await api('GET')).json()).toMatchObject({ ok: true, set: false });
  });

  it('forgets the link on DELETE', async () => {
    expect(await (await api('DELETE')).json()).toEqual({ ok: true, set: false });
  });
});

describe('Claude tool glances', () => {
  it('sends one glance per burst of the same tool', async () => {
    const robot = await connectRobot();
    const ev = (tool: string) =>
      SELF.fetch('https://robot.test/api/event', {
        method: 'POST',
        headers: { Authorization: USER, 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 's1', hook_event_name: 'PreToolUse', tool }),
      });
    await ev('read');
    await ev('read');
    await ev('bogus');
    const glances = robot.received.filter((m) => m.t === 'event' && String(m.e).startsWith('tool_'));
    expect(glances.map((m) => m.e)).toEqual(['tool_read']);
    robot.ws.close(1000);
  });
});
