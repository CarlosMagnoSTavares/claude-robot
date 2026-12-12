import { describe, expect, it } from 'vitest';
import { toAscii, validateCmd, wrapText } from '../src/commands';

describe('validateCmd', () => {
  it('clamps pomodoro minutes and cycles, with 25/5 x4 defaults', () => {
    expect(validateCmd({ t: 'pomo' })).toEqual({ ok: true, cmd: { t: 'pomo', focus: 25, brk: 5, cycles: 4 } });
    expect(validateCmd({ t: 'pomo', focus: 500, brk: 0, cycles: 99 })).toEqual({
      ok: true,
      cmd: { t: 'pomo', focus: 90, brk: 1, cycles: 8 },
    });
    expect(validateCmd({ t: 'pomo_stop', x: 1 })).toEqual({ ok: true, cmd: { t: 'pomo_stop' } });
  });

  it('accepts mouth modes and tool events', () => {
    expect(validateCmd({ t: 'mouth', mode: 'talk' })).toEqual({ ok: true, cmd: { t: 'mouth', mode: 'talk' } });
    expect(validateCmd({ t: 'mouth', mode: 'scream' }).ok).toBe(false);
    expect(validateCmd({ t: 'event', e: 'tool_read' })).toEqual({ ok: true, cmd: { t: 'event', e: 'tool_read' } });
  });

  it('accepts poweroff with no arguments', () => {
    expect(validateCmd({ t: 'poweroff', extra: 1 })).toEqual({ ok: true, cmd: { t: 'poweroff' } });
  });

  it('clamps move duration and speed', () => {
    expect(validateCmd({ t: 'move', dir: 'f', ms: 99999, speed: 5 })).toEqual({
      ok: true,
      cmd: { t: 'move', dir: 'f', ms: 3000, speed: 30 },
    });
  });

  it('fills move defaults', () => {
    expect(validateCmd({ t: 'move', dir: 'l' })).toEqual({
      ok: true,
      cmd: { t: 'move', dir: 'l', ms: 600, speed: 70 },
    });
  });

  it('rejects an unknown move direction', () => {
    expect(validateCmd({ t: 'move', dir: 'x' }).ok).toBe(false);
  });

  it('accepts known faces and rejects unknown ones', () => {
    expect(validateCmd({ t: 'face', expr: 'love' })).toEqual({ ok: true, cmd: { t: 'face', expr: 'love', secs: 0 } });
    expect(validateCmd({ t: 'face', expr: 'evil' }).ok).toBe(false);
  });

  it('rejects unknown command types and non-objects', () => {
    expect(validateCmd({ t: 'selfdestruct' }).ok).toBe(false);
    expect(validateCmd(null).ok).toBe(false);
    expect(validateCmd('move').ok).toBe(false);
  });

  it('wraps msg text into lines', () => {
    expect(validateCmd({ t: 'msg', text: 'Need you!' })).toEqual({
      ok: true,
      cmd: { t: 'msg', lines: ['Need you!'], big: true, secs: 8 },
    });
  });

  it('re-validates msg lines given by a client', () => {
    const r = validateCmd({ t: 'msg', lines: ['olá', 'x'.repeat(40)], secs: 1 });
    expect(r).toEqual({ ok: true, cmd: { t: 'msg', lines: ['ola', 'x'.repeat(21)], big: false, secs: 2 } });
  });

  it('validates wifi_add', () => {
    expect(validateCmd({ t: 'wifi_add', ssid: '', pass: '12345678' }).ok).toBe(false);
    expect(validateCmd({ t: 'wifi_add', ssid: 'a'.repeat(33), pass: '12345678' }).ok).toBe(false);
    expect(validateCmd({ t: 'wifi_add', ssid: 'Home', pass: 'short' }).ok).toBe(false);
    expect(validateCmd({ t: 'wifi_add', ssid: 'Home', pass: 'x'.repeat(64) }).ok).toBe(false);
    expect(validateCmd({ t: 'wifi_add', ssid: 'Home', pass: '' })).toEqual({
      ok: true,
      cmd: { t: 'wifi_add', ssid: 'Home', pass: '' },
    });
  });

  it('truncates attention text to 21 ascii chars', () => {
    expect(validateCmd({ t: 'attn', text: 'Preciso de você agora mesmo' })).toEqual({
      ok: true,
      cmd: { t: 'attn', text: 'Preciso de voce agora' },
    });
  });
});

describe('toAscii', () => {
  it('strips accents and emoji', () => {
    expect(toAscii('ação café 🤖')).toBe('acao cafe');
  });

  it('turns newlines, tabs and non-breaking spaces into spaces', () => {
    expect(toAscii('Build done\nTests pass')).toBe('Build done Tests pass');
    expect(toAscii('a\tb c')).toBe('a b c');
  });

  it('maps typographic punctuation to ASCII', () => {
    expect(toAscii('don’t “stop” – now — ok…')).toBe('don\'t "stop" - now - ok...');
    expect(toAscii('1º lugar, Größe')).toBe('1o lugar, Grosse');
  });
});

describe('wrapText', () => {
  it('uses big font for short text', () => {
    expect(wrapText('Need you!')).toEqual({ lines: ['Need you!'], big: true });
  });

  it('word-wraps long text into 21-char lines', () => {
    expect(wrapText('The build finished and two tests are failing in auth')).toEqual({
      lines: ['The build finished', 'and two tests are', 'failing in auth'],
      big: false,
    });
  });

  it('caps at 3 lines and marks overflow', () => {
    const r = wrapText('x'.repeat(100));
    expect(r.lines).toHaveLength(3);
    expect(r.lines.every((l) => l.length <= 21)).toBe(true);
    expect(r.lines[2].endsWith('...')).toBe(true);
  });

  it('transliterates before wrapping', () => {
    expect(wrapText('Pergunta: você aprova?')).toEqual({ lines: ['Pergunta: voce', 'aprova?'], big: false });
  });
});
