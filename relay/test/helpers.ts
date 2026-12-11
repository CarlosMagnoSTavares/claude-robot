import { SELF } from 'cloudflare:test';
import { expect } from 'vitest';

export const USER = 'Bearer test-user-token';
export const DEVICE = 'Bearer test-device-token';

export type FakeRobot = { ws: WebSocket; received: any[]; closed: Promise<number> };

/** Connects like the firmware and acks every command (unless ack=false). */
export async function connectRobot(ack = true): Promise<FakeRobot> {
  const res = await SELF.fetch('https://robot.test/robot', {
    headers: { Upgrade: 'websocket', Authorization: DEVICE },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket!;
  const received: any[] = [];
  let onClose: (code: number) => void = () => {};
  const closed = new Promise<number>((r) => (onClose = r));
  ws.accept();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data as string);
    received.push(m);
    if (ack) ws.send(JSON.stringify({ id: m.id, ok: true }));
  });
  ws.addEventListener('close', (e) => onClose(e.code));
  return { ws, received, closed };
}
