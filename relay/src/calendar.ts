// Calendar reminders from a private ICS link (Outlook or Google "publish calendar").
// Pure helpers: URL check, ICS -> upcoming occurrences, which reminders are due.

const HOSTS = new Set(['outlook.office365.com', 'outlook.office.com', 'outlook.live.com', 'calendar.google.com']);
const MAX_URL = 1000;
const DAY = 86_400_000;
const SOON_MS = 2 * 60_000;
const NOW_MS = 60_000;
const MAX_STEPS = 4000; // recurrence expansion guard

export type Occurrence = { id: string; title: string; start: number };
export type Reminder = { key: string; kind: 'soon' | 'now'; title: string };

/** Only https links on the known calendar hosts (no userinfo, no custom port). */
export function checkCalendarUrl(raw: string): boolean {
  if (typeof raw !== 'string' || raw.length > MAX_URL || !raw.startsWith('https://')) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  return u.protocol === 'https:' && !u.username && !u.password && !u.port && HOSTS.has(u.hostname);
}

export function isCalendarHost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

// Outlook writes Windows zone names; map the common ones to IANA for Intl.
const WINDOWS_ZONES: Record<string, string> = {
  'E. South America Standard Time': 'America/Sao_Paulo',
  'SA Eastern Standard Time': 'America/Fortaleza',
  'Central Brazilian Standard Time': 'America/Cuiaba',
  'SA Western Standard Time': 'America/Manaus',
  'Tocantins Standard Time': 'America/Araguaina',
  'Bahia Standard Time': 'America/Bahia',
  'Argentina Standard Time': 'America/Buenos_Aires',
  'UTC': 'UTC',
  'GMT Standard Time': 'Europe/London',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'GTB Standard Time': 'Europe/Bucharest',
  'Eastern Standard Time': 'America/New_York',
  'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver',
  'Pacific Standard Time': 'America/Los_Angeles',
  'India Standard Time': 'Asia/Kolkata',
  'Tokyo Standard Time': 'Asia/Tokyo',
};

type Local = { y: number; mo: number; d: number; h: number; mi: number; s: number };
type Stamp = { local: Local; zone: string | null; utc: boolean; date: boolean };

function unfold(text: string): string[] {
  return text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
}

function unescape(v: string): string {
  return v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
}

function parseStamp(params: string, value: string): Stamp | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const tz = /;TZID=("?)([^;:"]+)\1/i.exec(params);
  return {
    local: { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) },
    zone: tz ? tz[2] : null,
    utc: m[7] === 'Z',
    date: m[4] === undefined,
  };
}

const offsetCache = new Map<string, Intl.DateTimeFormat>();
function zoneOffsetMs(zone: string, utcMs: number): number {
  let f = offsetCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    offsetCache.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}

function ianaZone(zone: string | null): string | null {
  if (!zone) return null;
  const z = WINDOWS_ZONES[zone] ?? zone;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return z;
  } catch {
    return null;
  }
}

/** Wall-clock time in a zone -> UTC ms (floating times without a zone count as UTC). */
function toUtc(l: Local, zone: string | null): number {
  const wall = Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi, l.s);
  if (!zone) return wall;
  let utc = wall - zoneOffsetMs(zone, wall);
  utc = wall - zoneOffsetMs(zone, utc); // second pass settles DST edges
  return utc;
}

function addDays(l: Local, n: number): Local {
  const t = new Date(Date.UTC(l.y, l.mo - 1, l.d + n));
  return { ...l, y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const dayKey = (l: Local) => Date.UTC(l.y, l.mo - 1, l.d);
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

type Raw = {
  uid: string;
  title: string;
  start: Stamp | null;
  rrule: Record<string, string> | null;
  exdates: number[];
  recurrenceId: number | null;
  cancelled: boolean;
};

function stampUtc(s: Stamp): number {
  return s.utc ? toUtc(s.local, null) : toUtc(s.local, ianaZone(s.zone));
}

function readEvents(text: string): Raw[] {
  const out: Raw[] = [];
  let cur: Raw | null = null;
  for (const line of unfold(text)) {
    if (line === 'BEGIN:VEVENT') {
      cur = { uid: '', title: '', start: null, rrule: null, exdates: [], recurrenceId: null, cancelled: false };
      continue;
    }
    if (!cur) continue;
    if (line === 'END:VEVENT') {
      out.push(cur);
      cur = null;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const head = line.slice(0, colon);
    const value = line.slice(colon + 1);
    const semi = head.indexOf(';');
    const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
    const params = semi < 0 ? '' : head.slice(semi);
    if (name === 'UID') cur.uid = value.trim();
    else if (name === 'SUMMARY') cur.title = unescape(value);
    else if (name === 'STATUS') cur.cancelled = value.trim().toUpperCase() === 'CANCELLED';
    else if (name === 'DTSTART') cur.start = parseStamp(params, value);
    else if (name === 'RRULE') {
      cur.rrule = Object.fromEntries(value.split(';').map((kv) => kv.split('=') as [string, string]));
    } else if (name === 'EXDATE') {
      for (const v of value.split(',')) {
        const s = parseStamp(params, v);
        if (s) cur.exdates.push(stampUtc(s));
      }
    } else if (name === 'RECURRENCE-ID') {
      const s = parseStamp(params, value);
      if (s) cur.recurrenceId = stampUtc(s);
    }
  }
  return out;
}

function untilMs(v: string | undefined): number {
  if (!v) return Infinity;
  const s = parseStamp('', v);
  return s ? (s.date ? toUtc({ ...s.local, h: 23, mi: 59, s: 59 }, null) : stampUtc(s)) : Infinity;
}

/** Start times (UTC ms) of a recurring event that fall in [from, to). */
function expand(ev: Raw, from: number, to: number): number[] {
  const st = ev.start!;
  const zone = st.utc ? null : ianaZone(st.zone);
  const r = ev.rrule!;
  const freq = (r.FREQ ?? '').toUpperCase();
  const interval = Math.max(1, Number(r.INTERVAL) || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = untilMs(r.UNTIL);
  const byDay = (r.BYDAY ?? '').split(',').filter(Boolean).map((d) => WEEKDAYS.indexOf(d.slice(-2)));
  const first = st.local;
  const firstDay = dayKey(first);
  const weekStart = firstDay - new Date(firstDay).getUTCDay() * DAY;
  const out: number[] = [];
  let n = 0;

  const accept = (l: Local): boolean => {
    const t = toUtc(l, zone);
    if (t > until || n >= count) return false;
    n++;
    if (t >= from && t < to) out.push(t);
    return t < to;
  };

  // Skip far-past whole periods when no COUNT needs them counted.
  let k0 = 0;
  const behindDays = Math.floor((from - 2 * DAY - toUtc(first, zone)) / DAY);
  if (count === Infinity && behindDays > 0) {
    if (freq === 'DAILY') k0 = Math.floor(behindDays / interval);
    if (freq === 'WEEKLY') k0 = Math.floor(behindDays / 7 / interval);
  }

  for (let k = k0, steps = 0; steps < MAX_STEPS; k++, steps++) {
    if (freq === 'DAILY') {
      if (!accept(addDays(first, k * interval))) break;
    } else if (freq === 'WEEKLY') {
      const days = byDay.length ? byDay : [new Date(firstDay).getUTCDay()];
      let go = true;
      for (const wd of [...days].sort((a, b) => a - b)) {
        const day = weekStart + (k * interval * 7 + wd) * DAY;
        if (day < firstDay) continue;
        const d = new Date(day);
        go = accept({ ...first, y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() });
        if (!go) break;
      }
      if (!go) break;
    } else if (freq === 'MONTHLY' && !r.BYDAY) {
      const m = first.mo - 1 + k * interval;
      const y = first.y + Math.floor(m / 12);
      const mo = (m % 12) + 1;
      if (new Date(Date.UTC(y, mo - 1, first.d)).getUTCMonth() !== mo - 1) continue; // no 31st
      if (!accept({ ...first, y, mo })) break;
    } else {
      break; // other rules: not supported, skip the series
    }
  }
  return out;
}

/** Timed occurrences starting after now and within horizonMs, soonest first. */
export function upcoming(text: string, now: number, horizonMs: number): Occurrence[] {
  const events = readEvents(text);
  const to = now + horizonMs;
  const moved = new Set(events.filter((e) => e.recurrenceId !== null).map((e) => `${e.uid}@${e.recurrenceId}`));
  const out: Occurrence[] = [];
  for (const ev of events) {
    if (!ev.start || ev.start.date || ev.cancelled) continue;
    const starts = ev.rrule && ev.recurrenceId === null ? expand(ev, now, to) : [stampUtc(ev.start)];
    for (const t of starts) {
      if (t <= now || t >= to) continue;
      if (ev.rrule && ev.recurrenceId === null && (ev.exdates.includes(t) || moved.has(`${ev.uid}@${t}`))) continue;
      out.push({ id: `${ev.uid}@${new Date(t).toISOString()}`, title: ev.title || 'Meeting', start: t });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** "soon" in the two minutes before a start, "now" in the minute after; each once. */
export function dueReminders(events: Occurrence[], now: number, sent: string[]): Reminder[] {
  const done = new Set(sent);
  const out: Reminder[] = [];
  for (const e of events) {
    const kind = now >= e.start - SOON_MS && now < e.start ? 'soon' : now >= e.start && now < e.start + NOW_MS ? 'now' : null;
    if (!kind) continue;
    const key = `${e.id}/${kind}`;
    if (!done.has(key)) out.push({ key, kind, title: e.title });
  }
  return out;
}
