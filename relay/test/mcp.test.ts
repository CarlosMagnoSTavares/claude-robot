import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { USER, connectRobot } from './helpers';

let nextId = 1;
function rpc(method: string, params?: unknown, auth: string | null = USER, notify = false) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (auth) headers.Authorization = auth;
  const body: Record<string, unknown> = { jsonrpc: '2.0', method };
  if (!notify) body.id = nextId++;
  if (params !== undefined) body.params = params;
  return SELF.fetch('https://robot.test/mcp', { method: 'POST', headers, body: JSON.stringify(body) });
}

const call = async (name: string, args: unknown = {}) => (await (await rpc('tools/call', { name, arguments: args })).json()) as any;

const TOOLS = ['robot_status', 'move', 'stop', 'set_face', 'look', 'show_message', 'get_attention',
  'clear_attention', 'do_trick', 'set_level', 'pomodoro'];

describe('MCP endpoint', () => {
  it('requires the user token', async () => {
    expect((await rpc('tools/list', undefined, null)).status).toBe(401);
  });

  it('rejects GET with 405', async () => {
    expect((await SELF.fetch('https://robot.test/mcp', { headers: { Authorization: USER } })).status).toBe(405);
  });

  it('initializes, echoing the protocol version', async () => {
    const res = (await (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).json()) as any;
    expect(res.result.protocolVersion).toBe('2025-06-18');
    expect(res.result.capabilities.tools).toBeDefined();
    expect(res.result.serverInfo.name).toBe('claude-robot');
    expect(res.result.instructions).toContain('desk robot');
    expect(res.result.instructions).toContain('Aurora');
  });

  it('accepts notifications with 202', async () => {
    const res = await rpc('notifications/initialized', undefined, USER, true);
    expect(res.status).toBe(202);
  });

  it('lists exactly the robot tools, without Wi-Fi control', async () => {
    const res = (await (await rpc('tools/list')).json()) as any;
    const names = res.result.tools.map((t: any) => t.name).sort();
    expect(names).toEqual([...TOOLS].sort());
    for (const t of res.result.tools) expect(t.inputSchema.type).toBe('object');
  });

  it('reports robot offline as a tool error', async () => {
    const res = await call('move', { direction: 'left' });
    expect(res.result.isError).toBe(true);
    expect(res.result.content[0].text).toContain('robot offline');
  });

  it('reports status offline without error', async () => {
    const res = await call('robot_status');
    expect(res.result.isError).toBeFalsy();
    expect(JSON.parse(res.result.content[0].text).online).toBe(false);
  });

  it('turns invalid arguments into a tool error', async () => {
    const res = await call('move', { direction: 'up' });
    expect(res.result.isError).toBe(true);
  });

  it('returns JSON-RPC errors for unknown tools and methods', async () => {
    expect((await call('self_destruct')).error.code).toBe(-32602);
    expect(((await (await rpc('resources/list')).json()) as any).error.code).toBe(-32601);
  });

  it('wraps and transliterates show_message text for the screen', async () => {
    const robot = await connectRobot();
    const res = await call('show_message', { text: 'Pergunta: você aprova?' });
    expect(res.result.isError).toBeFalsy();
    expect(robot.received.at(-1)).toMatchObject({ t: 'msg', lines: ['Pergunta: voce', 'aprova?'], big: false, secs: 8 });
    robot.ws.close(1000);
  });

  it('maps move and look to robot commands from the robot point of view', async () => {
    const robot = await connectRobot();
    await call('move', { direction: 'forward', ms: 500 });
    expect(robot.received.at(-1)).toMatchObject({ t: 'move', dir: 'f', ms: 500, speed: 70 });
    await call('look', { direction: 'left' });
    expect(robot.received.at(-1)).toMatchObject({ t: 'look', dir: 'e' });
    await call('set_face', { expression: 'love' });
    expect(robot.received.at(-1)).toMatchObject({ t: 'face', expr: 'love', secs: 10 });
    robot.ws.close(1000);
  });
});
