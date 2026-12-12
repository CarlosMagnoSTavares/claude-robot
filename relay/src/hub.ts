import { DurableObject } from 'cloudflare:workers';
import { toAscii, validateCmd, type Cmd, type Level } from './commands';
import { checkCalendarUrl, dueReminders, isCalendarHost, upcoming, type Occurrence } from './calendar';
import { idleDelayMs, isLegacy, legacyPlan, pickIdle, type Plan } from './compat';
import type { Env } from './env';
import { applyHook, mapHook, testReaction, type HookPayload, type Sessions } from './events';
import { diaryText, emptyDiary, localClock, toolEvent, weatherText, type Diary } from './daily';

export type Reply = { ok: boolean; error?: string; [k: string]: unknown };

const ACK_TIMEOUT_MS = 3000;
const ROBOT_TAG = 'robot';
const IDLE_AFTER_CMD_MS = 60_000; // relay fidgets never interrupt someone driving the robot
const CAL_REFRESH_MS = 15 * 60_000;
const CAL_HORIZON_MS = 36 * 3_600_000;
const CAL_MAX_BYTES = 3_000_000;
const CAL_SENT_KEEP = 50;

type CalCache = { at: number; events: Occurrence[]; error?: string };
type Geo = { lat: number; lon: number; tz: string };

const TOOL_GAP_MS = 1500; // her glances at what Claude does: never frantic
const TOOL_SAME_MS = 5000;
const WEATHER_AT = 8 * 60; // local minutes
const DIARY_AT = 17 * 60 + 30;
const SLOT_MIN = 15; // a missed minute still fires within this window
const ARRIVAL_FROM = 6 * 60;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One instance (idFromName("robot")) holds the robot's WebSocket.
 * Commands are sent with an id and resolved by the robot's ack; they are never
 * queued, so a robot that reconnects later does not replay stale motion.
 */
export class RobotHub extends DurableObject<Env> {
  private pending = new Map<number, (r: Reply) => void>();
  private nextId = (Date.now() % 1_000_000) * 10;
  private run = 0; // bumps to cancel a replayed trick
  private busyUntil = 0;
  private lastCmdAt = 0;
  private lastTool = '';
  private lastToolAt = 0;

  async fetch(req: Request): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (pathname === '/robot') {
      await this.saveGeo(req.headers.get('X-Robot-Geo'));
      return this.acceptRobot();
    }
    if (pathname === '/send') return Response.json(await this.command((await req.json()) as Cmd));
    if (pathname === '/status') return Response.json(await this.status());
    if (pathname === '/calendar') return Response.json(...(await this.calendarApi(req)));
    if (pathname === '/tick') {
      await this.calendarTick();
      await this.dailyTick();
      return new Response(null, { status: 204 });
    }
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

  /** A command from Claude, the page or voice mode. Legacy firmware gets calibrated turns. */
  async command(cmd: Cmd): Promise<Reply> {
    if (!isLegacy(await this.cachedStatus())) return this.send(cmd);
    if (cmd.t === 'level') {
      await this.ctx.storage.put('wantLevel', cmd.level);
      await this.scheduleIdle(cmd.level);
      return this.send({ t: 'level', level: 'quiet' }); // the firmware's own wheel fidgets drift
    }
    if (cmd.t === 'move' || cmd.t === 'stop' || cmd.t === 'trick') {
      this.run++;
      this.lastCmdAt = Date.now();
    }
    const plan = legacyPlan(cmd);
    return plan ? this.play(plan) : this.send(cmd);
  }

  /** Sends the first step now and the rest in the background; any new motion cancels it. */
  private async play(plan: Plan): Promise<Reply> {
    const mine = this.run;
    const [first, ...rest] = plan.steps;
    const reply = await this.send(first.cmd);
    if (!reply.ok) return reply;
    this.busyUntil = Date.now() + plan.busyMs;
    void (async () => {
      let wait = first.waitMs;
      for (const step of rest) {
        if (wait) await sleep(wait);
        if (mine !== this.run || !(await this.send(step.cmd)).ok) return;
        wait = step.waitMs;
      }
    })();
    return { ...reply, busyMs: plan.busyMs };
  }

  private async scheduleIdle(level: Level): Promise<void> {
    if (level === 'quiet') await this.ctx.storage.deleteAlarm();
    else if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + idleDelayMs(level, Math.random()));
    }
  }

  async alarm(): Promise<void> {
    if (!this.robotSocket() || !isLegacy(await this.cachedStatus())) return;
    const level = (await this.ctx.storage.get<Level>('wantLevel')) ?? 'normal';
    if (level === 'quiet') return;
    const now = Date.now();
    if (now > this.busyUntil && now - this.lastCmdAt > IDLE_AFTER_CMD_MS) {
      const name = pickIdle(level, Math.random());
      const plan = legacyPlan({ t: 'trick', name });
      if (plan) await this.play(plan);
      else await this.send({ t: 'trick', name });
    }
    await this.ctx.storage.setAlarm(Date.now() + idleDelayMs(level, Math.random()));
  }

  private async cachedStatus(): Promise<Record<string, unknown>> {
    return (await this.ctx.storage.get<Record<string, unknown>>('status')) ?? {};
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
    for (const cmd of testReaction(p.test, (await this.cachedStatus()).level)) await this.send(cmd);
    if (p.test === 'pass' || p.test === 'fail') {
      await this.bumpDiary((d) => (p.test === 'pass' ? { ...d, testsOk: d.testsOk + 1 } : { ...d, testsFail: d.testsFail + 1 }));
    }
    await this.glance(p.tool);
    const mapped = mapHook(p);
    if (mapped?.kind === 'set' && mapped.state === 'done') await this.bumpDiary((d) => ({ ...d, tasks: d.tasks + 1 }));
    const sessionId = typeof p.session_id === 'string' ? p.session_id.slice(0, 100) : '';
    if (!mapped || !sessionId) return;
    const sessions = (await this.ctx.storage.get<Sessions>('sessions')) ?? {};
    const { sessions: next, send } = applyHook(sessions, sessionId, mapped, Date.now());
    await this.ctx.storage.put('sessions', next);
    for (const e of send) await this.send({ t: 'event', e });
  }

  // ---- Calendar reminders (cron calls /tick every minute) ----

  private async calendarApi(req: Request): Promise<[Record<string, unknown>, ResponseInit?]> {
    if (req.method === 'DELETE') {
      await this.ctx.storage.delete(['calUrl', 'calCache', 'calSent']);
      return [{ ok: true, set: false }];
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as { url?: unknown } | null;
      const url = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!checkCalendarUrl(url)) {
        return [{ ok: false, error: 'use the https ICS link from Outlook or Google Calendar' }, { status: 400 }];
      }
      await this.ctx.storage.put('calUrl', url);
      await this.ctx.storage.delete('calCache');
      await this.calendarTick();
    }
    const set = !!(await this.ctx.storage.get<string>('calUrl'));
    const cache = await this.ctx.storage.get<CalCache>('calCache');
    const next = cache?.events.find((e) => e.start > Date.now());
    return [{ ok: !cache?.error, set, ...(cache?.error ? { error: cache.error } : {}), next: next ?? null }];
  }

  private async fetchCalendar(url: string): Promise<CalCache> {
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000) });
      if (!isCalendarHost(res.url || url)) return { at: Date.now(), events: [], error: 'calendar link redirected elsewhere' };
      if (!res.ok) return { at: Date.now(), events: [], error: `calendar answered ${res.status}` };
      const text = await res.text();
      if (text.length > CAL_MAX_BYTES || !text.includes('BEGIN:VCALENDAR')) {
        return { at: Date.now(), events: [], error: 'not an ICS calendar' };
      }
      const now = Date.now();
      return { at: now, events: upcoming(text, now - 5 * 60_000, CAL_HORIZON_MS) };
    } catch {
      return { at: Date.now(), events: [], error: 'could not reach the calendar' };
    }
  }

  async calendarTick(): Promise<void> {
    const url = await this.ctx.storage.get<string>('calUrl');
    if (!url) return;
    let cache = await this.ctx.storage.get<CalCache>('calCache');
    if (!cache || Date.now() - cache.at > CAL_REFRESH_MS) {
      cache = await this.fetchCalendar(url);
      await this.ctx.storage.put('calCache', cache);
    }
    if (!this.robotSocket()) return;
    const sent = (await this.ctx.storage.get<string[]>('calSent')) ?? [];
    const due = dueReminders(cache.events, Date.now(), sent);
    if (!due.length) return;
    for (const r of due) {
      if (r.kind === 'soon') {
        await this.send({ t: 'attn', text: toAscii(`Reuniao: ${r.title}`).slice(0, 21) });
      } else {
        await this.send({ t: 'attn_clear' });
        const v = validateCmd({ t: 'msg', text: `Agora: ${r.title}`, secs: 10 });
        if (v.ok) await this.send(v.cmd);
      }
    }
    await this.ctx.storage.put('calSent', [...sent, ...due.map((r) => r.key)].slice(-CAL_SENT_KEEP));
  }

  /** What Claude is doing, as a glance; at most one every TOOL_GAP_MS, repeats spaced out. */
  private async glance(kind: unknown): Promise<void> {
    const e = toolEvent(kind);
    const now = Date.now();
    if (!e || now - this.lastToolAt < TOOL_GAP_MS || (e === this.lastTool && now - this.lastToolAt < TOOL_SAME_MS)) return;
    this.lastTool = e;
    this.lastToolAt = now;
    await this.send({ t: 'event', e });
  }

  // ---- The robot's day: morning weather, evening diary ----

  private async saveGeo(raw: string | null): Promise<void> {
    try {
      const g = JSON.parse(raw ?? '') as Geo;
      const ok = Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180 && typeof g.tz === 'string' && localClock(g.tz, Date.now());
      if (ok) await this.ctx.storage.put('geo', { lat: g.lat, lon: g.lon, tz: g.tz });
    } catch {
      // no location: no weather, diary on UTC days
    }
  }

  private async today(): Promise<{ date: string; minutes: number } | null> {
    const geo = await this.ctx.storage.get<Geo>('geo');
    return localClock(geo?.tz || 'UTC', Date.now());
  }

  private async bumpDiary(change: (d: Diary) => Diary): Promise<void> {
    const clock = await this.today();
    if (!clock) return;
    const saved = await this.ctx.storage.get<Diary>('diary');
    const d = saved?.date === clock.date ? saved : emptyDiary(clock.date);
    await this.ctx.storage.put('diary', change(d));
  }

  /** Status pushes: count finished focus blocks and note the first arrival of the day. */
  private async noteStatus(prev: Record<string, unknown>, next: Record<string, unknown>): Promise<void> {
    if (prev.pomo === 'focus' && next.pomo === 'break') await this.bumpDiary((d) => ({ ...d, pomos: d.pomos + 1 }));
    if (prev.here === false && next.here === true) {
      const clock = await this.today();
      if (clock && clock.minutes >= ARRIVAL_FROM) {
        const hhmm = `${String(Math.floor(clock.minutes / 60)).padStart(2, '0')}:${String(clock.minutes % 60).padStart(2, '0')}`;
        await this.bumpDiary((d) => (d.arrivedAt ? d : { ...d, arrivedAt: hhmm }));
      }
    }
  }

  async dailyTick(): Promise<void> {
    const clock = await this.today();
    if (!clock || !this.robotSocket()) return;
    const inSlot = (at: number) => clock.minutes >= at && clock.minutes < at + SLOT_MIN;
    if (inSlot(WEATHER_AT) && (await this.ctx.storage.get('weatherDate')) !== clock.date) {
      await this.ctx.storage.put('weatherDate', clock.date);
      await this.showWeather();
    }
    if (inSlot(DIARY_AT) && (await this.ctx.storage.get('diaryDate')) !== clock.date) {
      await this.ctx.storage.put('diaryDate', clock.date);
      const d = await this.ctx.storage.get<Diary>('diary');
      const text = d?.date === clock.date ? diaryText(d) : null;
      const v = text ? validateCmd({ t: 'msg', text, secs: 15 }) : null;
      if (v?.ok) {
        await this.send({ t: 'face', expr: 'love', secs: 4 });
        await this.send(v.cmd);
      }
    }
  }

  private async showWeather(): Promise<void> {
    const geo = await this.ctx.storage.get<Geo>('geo');
    if (!geo) return;
    const url = 'https://api.open-meteo.com/v1/forecast?daily=weather_code,temperature_2m_max,temperature_2m_min,' +
      `precipitation_probability_max&forecast_days=1&timezone=auto&latitude=${geo.lat}&longitude=${geo.lon}`;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const w = res.ok ? weatherText(await res.json()) : null;
      const v = w ? validateCmd({ t: 'msg', text: w.text, secs: 15 }) : null;
      if (!w || !v?.ok) return;
      await this.send({ t: 'face', expr: w.face, secs: 20 });
      await this.send(v.cmd);
    } catch {
      // no forecast today
    }
  }

  async status(): Promise<Record<string, unknown>> {
    const cached = await this.cachedStatus();
    const want = isLegacy(cached) ? await this.ctx.storage.get<Level>('wantLevel') : undefined;
    return { ...cached, ...(want ? { level: want } : {}), online: !!this.robotSocket() };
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
      const prev = await this.cachedStatus();
      await this.ctx.storage.put('status', { ...rest, at: Date.now() });
      await this.noteStatus(prev, rest);
      if (isLegacy(rest)) await this.adoptLegacy(rest.level);
      return;
    }
    if (typeof m.id === 'number') {
      const resolve = this.pending.get(m.id);
      this.pending.delete(m.id);
      const { id: _id, ...reply } = m;
      resolve?.(reply as Reply);
    }
  }

  /** A legacy robot found at a moving level: remember that level, quiet the firmware. */
  private async adoptLegacy(reported: unknown): Promise<void> {
    let want = await this.ctx.storage.get<Level>('wantLevel');
    if (!want) {
      want = reported === 'party' ? 'party' : 'normal';
      await this.ctx.storage.put('wantLevel', want);
    }
    if (reported !== 'quiet') void this.send({ t: 'level', level: 'quiet' });
    await this.scheduleIdle(want);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      // already closed
    }
  }
}
