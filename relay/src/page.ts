import {
  CONNECT_JS, EYES_CORE_JS, EYES_HTML, EYES_JS, PAGE_CSS, PAGE_HTML, PAGE_JS, VOICE_CORE_JS, VOICE_JS,
} from './page-assets';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  // Voice mode calls OpenRouter (and, with its key, ElevenLabs) straight from the
  // browser: the keys never reach the relay.
  "connect-src 'self' https://openrouter.ai https://api.elevenlabs.io",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

// /eyes runs MediaPipe's face detector in the browser: its pinned CDN, the model
// bucket, WebAssembly and the webcam. Nothing is uploaded; only /api/cmd is called.
const EYES_CSP = [
  "default-src 'none'",
  "script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'",
  "style-src 'self'",
  "connect-src 'self' https://cdn.jsdelivr.net https://storage.googleapis.com",
  "media-src 'self' blob: mediastream:",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const ASSETS: Record<string, { body: string; type: string; csp?: string }> = {
  '/': { body: PAGE_HTML, type: 'text/html; charset=utf-8' },
  '/app.js': { body: PAGE_JS, type: 'application/javascript; charset=utf-8' },
  '/app.css': { body: PAGE_CSS, type: 'text/css; charset=utf-8' },
  '/voice.mjs': { body: VOICE_JS, type: 'text/javascript; charset=utf-8' },
  '/voice-core.mjs': { body: VOICE_CORE_JS, type: 'text/javascript; charset=utf-8' },
  '/eyes': { body: EYES_HTML, type: 'text/html; charset=utf-8', csp: EYES_CSP },
  '/eyes.mjs': { body: EYES_JS, type: 'text/javascript; charset=utf-8' },
  '/eyes-core.mjs': { body: EYES_CORE_JS, type: 'text/javascript; charset=utf-8' },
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
      'Content-Security-Policy': asset.csp ?? CSP,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-cache',
    },
  });
}
