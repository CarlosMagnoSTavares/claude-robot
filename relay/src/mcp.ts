// Stateless MCP server (Streamable HTTP, JSON responses only).
import { EXPRS, LEVELS, TRICKS, validateCmd, type Cmd, type Look } from './commands';

export interface RobotApi {
  send(cmd: Cmd): Promise<{ ok: boolean; error?: string; [k: string]: unknown }>;
  status(): Promise<Record<string, unknown>>;
}

const LATEST_PROTOCOL = '2025-06-18';

export const INSTRUCTIONS =
  "This server controls Aurora, a small desk robot (two wheels, 128x64 OLED eyes) that is the user's physical companion; " +
  'call her Aurora (she/her). ' +
  'Use it to express yourself: faces, short messages, small tricks. Get the user\'s attention with get_attention ' +
  'when you need their input and they may not be looking at the terminal. Keep moves short; the robot sits on a desk. ' +
  'Do not spam: one gesture per moment is enough. Respect the current level: in quiet, prefer faces and messages over motion.';

// Directions are from the robot's own point of view; its left is the viewer's right,
// which is the right side of the screen (RoboEyes "e").
const LOOK_MAP: Record<string, Look> = {
  center: 'c', up: 'n', down: 's', left: 'e', right: 'w',
  up_left: 'ne', up_right: 'nw', down_left: 'se', down_right: 'sw',
};
const MOVE_MAP: Record<string, 'f' | 'b' | 'l' | 'r'> = { forward: 'f', back: 'b', left: 'l', right: 'r' };

type Args = Record<string, unknown>;
type Tool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  toCmd?: (a: Args) => unknown;
};

const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});

const TOOLS: Tool[] = [
  {
    name: 'robot_status',
    description: 'Is the robot online? Also its Wi-Fi network, signal, level and current face.',
    inputSchema: obj(),
  },
  {
    name: 'move',
    description: 'Drive briefly. The robot sits on a desk: keep moves short. Its eyes follow the motion.',
    inputSchema: obj(
      {
        direction: { type: 'string', enum: Object.keys(MOVE_MAP) },
        ms: { type: 'integer', minimum: 100, maximum: 3000, default: 600, description: 'Duration in ms' },
        speed: { type: 'integer', minimum: 30, maximum: 100, default: 70, description: 'Percent' },
      },
      ['direction'],
    ),
    toCmd: (a) => ({ t: 'move', dir: MOVE_MAP[String(a.direction)], ms: a.ms, speed: a.speed }),
  },
  { name: 'stop', description: 'Stop the wheels now.', inputSchema: obj(), toCmd: () => ({ t: 'stop' }) },
  {
    name: 'set_face',
    description: 'Show an expression on the eyes. "question" draws a ?; "love" draws hearts.',
    inputSchema: obj(
      {
        expression: { type: 'string', enum: [...EXPRS] },
        seconds: { type: 'integer', minimum: 0, maximum: 600, default: 10, description: '0 = keep until changed' },
      },
      ['expression'],
    ),
    toCmd: (a) => ({ t: 'face', expr: a.expression, secs: a.seconds ?? 10 }),
  },
  {
    name: 'look',
    description: "Point the eyes, from the robot's own point of view, for a few seconds.",
    inputSchema: obj({ direction: { type: 'string', enum: Object.keys(LOOK_MAP) } }, ['direction']),
    toCmd: (a) => ({ t: 'look', dir: LOOK_MAP[String(a.direction)] }),
  },
  {
    name: 'show_message',
    description:
      'Show short text on the 128x64 screen (ASCII; accents are removed). Up to ~60 chars fit; ' +
      'up to 20 chars show in big letters. Then the eyes come back.',
    inputSchema: obj(
      {
        text: { type: 'string', maxLength: 200 },
        seconds: { type: 'integer', minimum: 2, maximum: 60, default: 8 },
      },
      ['text'],
    ),
    toCmd: (a) => ({ t: 'msg', text: a.text, secs: a.seconds }),
  },
  {
    name: 'get_attention',
    description:
      'Ask for the user: "?" face, a small wiggle (unless level is quiet) and optional short text, ' +
      'repeating every 20 s until cleared or 5 minutes pass.',
    inputSchema: obj({ text: { type: 'string', maxLength: 40, description: 'Shown under the eyes (21 chars)' } }),
    toCmd: (a) => ({ t: 'attn', text: a.text ?? '' }),
  },
  {
    name: 'clear_attention',
    description: 'Stop asking for attention.',
    inputSchema: obj(),
    toCmd: () => ({ t: 'attn_clear' }),
  },
  {
    name: 'do_trick',
    description: 'Play a canned animation. dance/party/spin move a lot; look_around/yawn do not move.',
    inputSchema: obj({ name: { type: 'string', enum: [...TRICKS] } }, ['name']),
    toCmd: (a) => ({ t: 'trick', name: a.name }),
  },
  {
    name: 'pomodoro',
    description:
      'Start or stop a pomodoro on the robot: focus with a progress bar on the screen, then she asks the ' +
      'user to stand up for the break. Defaults: 25 min focus, 5 min break, 4 cycles.',
    inputSchema: obj(
      {
        action: { type: 'string', enum: ['start', 'stop'] },
        focus_minutes: { type: 'integer', minimum: 1, maximum: 90, default: 25 },
        break_minutes: { type: 'integer', minimum: 1, maximum: 30, default: 5 },
        cycles: { type: 'integer', minimum: 1, maximum: 8, default: 4 },
      },
      ['action'],
    ),
    toCmd: (a) =>
      a.action === 'stop'
        ? { t: 'pomo_stop' }
        : { t: 'pomo', focus: a.focus_minutes, brk: a.break_minutes, cycles: a.cycles },
  },
  {
    name: 'set_level',
    description: 'How lively the robot is on its own: quiet (faces only), normal, party.',
    inputSchema: obj({ level: { type: 'string', enum: [...LEVELS] } }, ['level']),
    toCmd: (a) => ({ t: 'level', level: a.level }),
  },
];

type RpcRequest = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };

const text = (value: unknown, isError = false) => ({
  content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
  ...(isError ? { isError: true } : {}),
});

async function callTool(robot: RobotApi, name: string, args: Args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  if (name === 'robot_status') {
    const cached = await robot.status();
    if (!cached.online) return text(cached);
    const live = await robot.send({ t: 'status' });
    return text({ ...cached, ...live, online: true });
  }
  const v = validateCmd(tool.toCmd!(args));
  if (!v.ok) return text(`Invalid arguments: ${v.error}`, true);
  const reply = await robot.send(v.cmd);
  return text(reply, !reply.ok);
}

const rpcResult = (id: RpcRequest['id'], result: unknown) => Response.json({ jsonrpc: '2.0', id, result });
const rpcError = (id: RpcRequest['id'], code: number, message: string) =>
  Response.json({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function handleMcp(req: Request, robot: RobotApi): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST' } });
  let msg: RpcRequest;
  try {
    msg = await req.json();
  } catch {
    return rpcError(null, -32700, 'Parse error');
  }
  if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
    return rpcError(null, -32600, 'Invalid Request');
  }
  const isNotification = msg.id === undefined;
  if (isNotification) return new Response(null, { status: 202 });

  switch (msg.method) {
    case 'initialize': {
      const asked = msg.params?.protocolVersion;
      return rpcResult(msg.id, {
        protocolVersion: typeof asked === 'string' ? asked : LATEST_PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'claude-robot', version: '1.0.0' },
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(msg.id, {});
    case 'tools/list':
      return rpcResult(msg.id, {
        tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });
    case 'tools/call': {
      const name = String(msg.params?.name ?? '');
      const args = (msg.params?.arguments ?? {}) as Args;
      const result = await callTool(robot, name, args);
      return result ? rpcResult(msg.id, result) : rpcError(msg.id, -32602, `Unknown tool: ${name}`);
    }
    default:
      return rpcError(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}
