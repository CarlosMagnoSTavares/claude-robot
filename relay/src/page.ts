import { CONNECT_JS, PAGE_CSS, PAGE_HTML, PAGE_JS } from './page-assets';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const ASSETS: Record<string, { body: string; type: string }> = {
  '/': { body: PAGE_HTML, type: 'text/html; charset=utf-8' },
  '/app.js': { body: PAGE_JS, type: 'application/javascript; charset=utf-8' },
  '/app.css': { body: PAGE_CSS, type: 'text/css; charset=utf-8' },
  // Claude Code installer (no secrets: the token is passed on the command line).
  '/connect.mjs': { body: CONNECT_JS, type: 'text/javascript; charset=utf-8' },
};

/** Serves the control page assets, or null when the path is not one of them. */
export function servePage(pathname: string): Response | null {
  const asset = ASSETS[pathname];
  if (!asset) return null;
  return new Response(asset.body, {
    headers: {
      'Content-Type': asset.type,
      'Content-Security-Policy': CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    },
  });
}
