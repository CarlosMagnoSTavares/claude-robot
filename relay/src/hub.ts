import { DurableObject } from 'cloudflare:workers';
import type { Cmd } from './commands';
import type { Env } from './env';
import { applyHook, mapHook, type HookPayload, type Sessions } from './events';

export type Reply = { ok: boolean; error?: string; [k: string]: unknown };

const ACK_TIMEOUT_MS = 3000;
const ROBOT_TAG = 'robot';

/**
 * One instance (idFromName("robot")) holds the robot's WebSocket.
 * Commands are sent with an id and resolved by the robot's ack; they are never
 * queued, so a robot that reconnects later does not replay stale motion.
 */
export class RobotHub extends DurableObject<Env> {
  private pending = new Map<number, (r: Reply) => void>();
  private nextId = (Date.now() % 1_000_000) * 10;

  async fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === '/robot') return this.acceptRobot();
    if (pathname === '/send') return Response.json(await this.send((await req.json()) as Cmd));
    if (pathname === '/status') return Response.json(await this.status());
    if (pathname === '/event') {
      await this.hookEvent((await req.json()) as HookPayload & { session_id?: unknown });
      return new Response(null, { status: 204 });
    }
    return new Response('not found', { status: 404 });
  }

  private acceptRobot(): Response {
    // Newest connection wins: a rebooted robot may leave a half-open socket behind.
    for (const old of this.ctx.getWebSockets(ROBOT_TAG)) {
      try {
        old.close(4000, 'replaced');
      } catch {
        // already closed
      }
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [ROBOT_TAG]);
    return new Response(null, { status: 101, webSocket: client });
  }

  private robotSocket(): WebSocket | undefined {
    return this.ctx.getWebSockets(ROBOT_TAG).find((ws) => ws.readyState === WebSocket.OPEN);
  }

  async send(cmd: Cmd): Promise<Reply> {
    const ws = this.robotSocket();
    if (!ws) return { ok: false, error: 'robot offline' };
    const id = ++this.nextId;
    return new Promise<Reply>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve({ ok: false, error: 'timeout' });
      }, ACK_TIMEOUT_MS);
      this.pending.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      try {
        ws.send(JSON.stringify({ id, ...cmd }));
      } catch {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve({ ok: false, error: 'robot offline' });
      }
    });
  }

  private async hookEvent(p: HookPayload & { session_id?: unknown }): Promise<void> {
    const mapped = mapHook(p);
    const sessionId = typeof p.session_id === 'string' ? p.session_id.slice(0, 100) : '';
    if (!mapped || !sessionId) return;
    const sessions = (await this.ctx.storage.get<Sessions>('sessions')) ?? {};
    const { sessions: next, send } = applyHook(sessions, sessionId, mapped, Date.now());
    await this.ctx.storage.put('sessions', next);
    for (const e of send) await this.send({ t: 'event', e });
  }

  async status(): Promise<Record<string, unknown>> {
    const cached = (await this.ctx.storage.get<Record<string, unknown>>('status')) ?? {};
    return { ...cached, online: !!this.robotSocket() };
  }

  async webSocketMessage(_ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string' || message.length > 4096) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(message);
    } catch {
      return;
    }
    if (m.t === 'status') {
      const { t: _t, ...rest } = m;
      await this.ctx.storage.put('status', { ...rest, at: Date.now() });
      return;
    }
    if (typeof m.id === 'number') {
      const resolve = this.pending.get(m.id);
      this.pending.delete(m.id);
      const { id: _id, ...reply } = m;
      resolve?.(reply as Reply);
    }
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      // already closed
    }
  }
}
