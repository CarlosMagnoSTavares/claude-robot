import { checkBearer } from './auth';
import { validateCmd } from './commands';
import type { Env } from './env';
import { handleMcp, type RobotApi } from './mcp';
import { servePage } from './page';

export { RobotHub } from './hub';

const MAX_BODY = 8192;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const unauthorized = () => json({ ok: false, error: 'unauthorized' }, 401);

function hub(env: Env) {
  return env.HUB.get(env.HUB.idFromName('robot'));
}

async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > MAX_BODY) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function robotApi(env: Env): RobotApi {
  const stub = hub(env);
  return {
    send: async (cmd) => (await stub.fetch('https://hub/send', { method: 'POST', body: JSON.stringify(cmd) })).json(),
    status: async () => (await stub.fetch('https://hub/status')).json(),
  };
}

async function handleCmd(req: Request, env: Env): Promise<Response> {
  const v = validateCmd(await readJson(req));
  if (!v.ok) return json(v, 400);
  return hub(env).fetch('https://hub/send', { method: 'POST', body: JSON.stringify(v.cmd) });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);

    if (pathname === '/robot') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
      if (!(await checkBearer(req, env.DEVICE_TOKEN))) return unauthorized();
      // Where the robot is (city level, from Cloudflare): morning weather and local time.
      const cf = req.cf as { latitude?: string; longitude?: string; timezone?: string } | undefined;
      const headers = new Headers(req.headers);
      headers.set('X-Robot-Geo', JSON.stringify({ lat: Number(cf?.latitude), lon: Number(cf?.longitude), tz: cf?.timezone ?? '' }));
      return hub(env).fetch(new Request('https://hub/robot', { headers }));
    }

    if (pathname === '/mcp') {
      if (!(await checkBearer(req, env.USER_TOKEN))) return unauthorized();
      return handleMcp(req, robotApi(env));
    }

    if (pathname.startsWith('/api/')) {
      if (!(await checkBearer(req, env.USER_TOKEN))) return unauthorized();
      if (pathname === '/api/cmd' && req.method === 'POST') return handleCmd(req, env);
      if (pathname === '/api/status' && req.method === 'GET') return hub(env).fetch('https://hub/status');
      if (pathname === '/api/calendar' && ['GET', 'POST', 'DELETE'].includes(req.method)) {
        const body = req.method === 'POST' ? JSON.stringify((await readJson(req)) ?? {}) : undefined;
        return hub(env).fetch('https://hub/calendar', { method: req.method, body });
      }
      if (pathname === '/api/event' && req.method === 'POST') {
        const body = await readJson(req);
        if (!body || typeof body !== 'object') return new Response(null, { status: 204 });
        return hub(env).fetch('https://hub/event', { method: 'POST', body: JSON.stringify(body) });
      }
    }

    if (req.method === 'GET') {
      const page = servePage(pathname);
      if (page) return page;
    }

    return json({ ok: false, error: 'not found' }, 404);
  },

  // Every minute: calendar reminders.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(hub(env).fetch('https://hub/tick', { method: 'POST' }));
  },
} satisfies ExportedHandler<Env>;
