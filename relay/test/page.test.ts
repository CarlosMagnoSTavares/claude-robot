import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('online control page', () => {
  it('serves the English page in relay mode without secrets', async () => {
    const res = await SELF.fetch('https://robot.test/');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('text/html');
    const html = await res.text();
    expect(html).toContain('Claude Robot');
    expect(html).toContain('data-mode="relay"');
    expect(html).not.toContain('test-user-token');
    expect(html).not.toContain('test-device-token');
  });

  it('sends a strict CSP without unsafe-inline', async () => {
    const res = await SELF.fetch('https://robot.test/');
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('unsafe-inline');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('serves the script and stylesheet with the right types', async () => {
    const js = await SELF.fetch('https://robot.test/app.js');
    expect(js.headers.get('Content-Type')).toContain('javascript');
    expect(await js.text()).toContain('/api/cmd');
    const css = await SELF.fetch('https://robot.test/app.css');
    expect(css.headers.get('Content-Type')).toContain('text/css');
  });

  it('protects status behind the user token', async () => {
    expect((await SELF.fetch('https://robot.test/api/status')).status).toBe(401);
  });
});

describe('Claude Code connect script', () => {
  it('serves a self-contained installer with the hook embedded and no secrets', async () => {
    const res = await SELF.fetch('https://robot.test/connect.mjs');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toContain('javascript');
    const js = await res.text();
    expect(js).toContain('const EMBEDDED_HOOK = "');
    expect(js).toContain('/api/event');
    expect(js).toContain('mcp');
    expect(js).not.toContain('test-user-token');
    expect(js).not.toContain('test-device-token');
  });

  it('has a Connect Claude Code panel on the page', async () => {
    const html = await (await SELF.fetch('https://robot.test/')).text();
    expect(html).toContain('Connect Claude Code');
    expect(html).toContain('id="connect-cmd"');
  });
});

describe('voice mode', () => {
  it('serves the voice modules', async () => {
    for (const path of ['/voice.mjs', '/voice-core.mjs']) {
      const res = await SELF.fetch(`https://robot.test${path}`);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toContain('javascript');
    }
    expect(await (await SELF.fetch('https://robot.test/voice-core.mjs')).text()).toContain('export function parseReply');
  });

  it('lets the page reach OpenRouter and ElevenLabs directly and nothing else external', async () => {
    const csp = (await SELF.fetch('https://robot.test/')).headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("connect-src 'self' https://openrouter.ai https://api.elevenlabs.io;");
    expect(csp).not.toContain('unsafe-inline');
  });

  it('has a Voice panel loaded as a module', async () => {
    const html = await (await SELF.fetch('https://robot.test/')).text();
    expect(html).toContain('id="voiceCard"');
    expect(html).toContain('<script type="module" src="/voice.mjs"></script>');
  });
});

describe('robot name', () => {
  it('shows the robot as Aurora on the page', async () => {
    const html = await (await SELF.fetch('https://robot.test/')).text();
    expect(html).toContain('<h1>Aurora</h1>');
    expect(html).toContain('id="orVoice"');
  });
});
