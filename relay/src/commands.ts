// Every command that reaches the robot passes through validateCmd: the firmware
// trusts these shapes (it still re-clamps numbers defensively).

export const EXPRS = [
  'neutral', 'happy', 'sad', 'angry', 'tired', 'surprised', 'curious',
  'confused', 'thinking', 'love', 'question', 'sleepy',
] as const;
export const LOOKS = ['c', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export const TRICKS = ['dance', 'wiggle', 'party', 'spin', 'nod', 'shake', 'look_around', 'yawn', 'rest'] as const;
export const LEVELS = ['quiet', 'normal', 'party'] as const;
export const EVENTS = ['working', 'waiting', 'done', 'idle', 'tool_read', 'tool_edit', 'tool_run', 'tool_web'] as const;
export const MOUTHS = ['off', 'on', 'talk'] as const;
export const MOVE_DIRS = ['f', 'b', 'l', 'r'] as const;

export type Expr = (typeof EXPRS)[number];
export type Look = (typeof LOOKS)[number];
export type TrickName = (typeof TRICKS)[number];
export type Level = (typeof LEVELS)[number];
export type RobotEvent = (typeof EVENTS)[number];

export type Cmd =
  | { t: 'move'; dir: (typeof MOVE_DIRS)[number]; ms: number; speed: number }
  | { t: 'stop' | 'status' | 'attn_clear' | 'wifi_list' | 'reboot' | 'poweroff' | 'pomo_stop' }
  | { t: 'pomo'; focus: number; brk: number; cycles: number }
  | { t: 'mouth'; mode: (typeof MOUTHS)[number] }
  | { t: 'face'; expr: Expr; secs: number }
  | { t: 'look'; dir: Look }
  | { t: 'msg'; lines: string[]; big: boolean; secs: number }
  | { t: 'attn'; text: string }
  | { t: 'trick'; name: TrickName }
  | { t: 'level'; level: Level }
  | { t: 'event'; e: RobotEvent }
  | { t: 'wifi_add'; ssid: string; pass: string }
  | { t: 'wifi_remove'; ssid: string };

export type Validated = { ok: true; cmd: Cmd } | { ok: false; error: string };

const LINE_WIDTH = 21;
const BIG_WIDTH = 10;
const MAX_LINES = 3;

const PUNCT: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-', 'ß': 'ss', '«': '"', '»': '"',
};

/** OLED font is ASCII only: whitespace to spaces, accents and typography to ASCII, drop the rest. */
export function toAscii(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .normalize('NFKD') // also … -> ..., º -> o
    .replace(/\p{M}/gu, '')
    .replace(/[‘’‚“”„–—−ß«»]/g, (c) => PUNCT[c])
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/ +/g, ' ')
    .trim();
}

function wrapWords(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (let word of text.split(' ')) {
    while (word.length > width) {
      if (line) lines.push(line), (line = '');
      lines.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ' ' + word;
    else lines.push(line), (line = word);
  }
  if (line) lines.push(line);
  return lines;
}

/** Fits text on the 128x64 screen: 2 big lines of 10 chars, else 3 lines of 21. */
export function wrapText(s: string): { lines: string[]; big: boolean } {
  const text = toAscii(s);
  const big = wrapWords(text, BIG_WIDTH);
  if (big.length <= 2 && text.split(' ').every((w) => w.length <= BIG_WIDTH)) {
    return { lines: big, big: true };
  }
  const lines = wrapWords(text, LINE_WIDTH);
  if (lines.length <= MAX_LINES) return { lines, big: false };
  const cut = lines.slice(0, MAX_LINES);
  cut[MAX_LINES - 1] = cut[MAX_LINES - 1].slice(0, LINE_WIDTH - 3) + '...';
  return { lines: cut, big: false };
}

function num(v: unknown, def: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : def;
  return Math.min(max, Math.max(min, n));
}

function oneOf<T extends string>(list: readonly T[], v: unknown): v is T {
  return typeof v === 'string' && (list as readonly string[]).includes(v);
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;
const bad = (error: string): Validated => ({ ok: false, error });
const good = (cmd: Cmd): Validated => ({ ok: true, cmd });

function validateMsg(o: Record<string, unknown>): Validated {
  const secs = num(o.secs, 8, 2, 60);
  if (typeof o.text === 'string') {
    const { lines, big } = wrapText(o.text);
    return lines.length ? good({ t: 'msg', lines, big, secs }) : bad('empty message');
  }
  if (!Array.isArray(o.lines)) return bad('msg needs text or lines');
  const lines = o.lines
    .filter((l): l is string => typeof l === 'string')
    .map((l) => toAscii(l).slice(0, LINE_WIDTH))
    .filter(Boolean)
    .slice(0, MAX_LINES);
  if (!lines.length) return bad('empty message');
  const big = o.big === true && lines.length <= 2 && lines.every((l) => l.length <= BIG_WIDTH);
  return good({ t: 'msg', lines, big, secs });
}

function validateWifi(o: Record<string, unknown>, t: 'wifi_add' | 'wifi_remove'): Validated {
  const ssid = o.ssid;
  if (typeof ssid !== 'string' || byteLength(ssid) < 1 || byteLength(ssid) > 32) return bad('invalid ssid');
  if (t === 'wifi_remove') return good({ t, ssid });
  const pass = o.pass ?? '';
  if (typeof pass !== 'string') return bad('invalid password');
  const len = byteLength(pass);
  if (len > 63 || (len > 0 && len < 8)) return bad('password must be 8-63 chars (or empty for open networks)');
  return good({ t, ssid, pass });
}

export function validateCmd(input: unknown): Validated {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return bad('command must be an object');
  const o = input as Record<string, unknown>;
  switch (o.t) {
    case 'move':
      if (!oneOf(MOVE_DIRS, o.dir)) return bad('dir must be f, b, l or r');
      return good({ t: 'move', dir: o.dir, ms: num(o.ms, 600, 100, 3000), speed: num(o.speed, 70, 30, 100) });
    case 'stop':
    case 'status':
    case 'attn_clear':
    case 'wifi_list':
    case 'reboot':
    case 'poweroff':
    case 'pomo_stop':
      return good({ t: o.t });
    case 'mouth':
      if (!oneOf(MOUTHS, o.mode)) return bad('mode must be off, on or talk');
      return good({ t: 'mouth', mode: o.mode });
    case 'pomo':
      return good({ t: 'pomo', focus: num(o.focus, 25, 1, 90), brk: num(o.brk, 5, 1, 30), cycles: num(o.cycles, 4, 1, 8) });
    case 'face':
      if (!oneOf(EXPRS, o.expr)) return bad(`expr must be one of ${EXPRS.join(', ')}`);
      return good({ t: 'face', expr: o.expr, secs: num(o.secs, 0, 0, 600) });
    case 'look':
      if (!oneOf(LOOKS, o.dir)) return bad(`dir must be one of ${LOOKS.join(', ')}`);
      return good({ t: 'look', dir: o.dir });
    case 'msg':
      return validateMsg(o);
    case 'attn':
      return good({ t: 'attn', text: toAscii(typeof o.text === 'string' ? o.text : '').slice(0, LINE_WIDTH).trim() });
    case 'trick':
      if (!oneOf(TRICKS, o.name)) return bad(`name must be one of ${TRICKS.join(', ')}`);
      return good({ t: 'trick', name: o.name });
    case 'level':
      if (!oneOf(LEVELS, o.level)) return bad(`level must be one of ${LEVELS.join(', ')}`);
      return good({ t: 'level', level: o.level });
    case 'event':
      if (!oneOf(EVENTS, o.e)) return bad(`e must be one of ${EVENTS.join(', ')}`);
      return good({ t: 'event', e: o.e });
    case 'wifi_add':
    case 'wifi_remove':
      return validateWifi(o, o.t);
    default:
      return bad('unknown command');
  }
}
