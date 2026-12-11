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
