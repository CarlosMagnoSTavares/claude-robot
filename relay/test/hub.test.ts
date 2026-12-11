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
