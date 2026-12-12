import { describe, expect, it } from 'vitest';
import { checkCalendarUrl, dueReminders, upcoming } from '../src/calendar';

const ics = (...events: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...events, 'END:VCALENDAR'].join('\r\n');
const ev = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;

describe('checkCalendarUrl', () => {
  it('accepts https links from Outlook and Google calendars', () => {
    expect(checkCalendarUrl('https://outlook.office365.com/owa/calendar/abc/def/calendar.ics')).toBe(true);
    expect(checkCalendarUrl('https://outlook.live.com/owa/calendar/x/reachcalendar.ics')).toBe(true);
    expect(checkCalendarUrl('https://calendar.google.com/calendar/ical/x%40gmail.com/private-1/basic.ics')).toBe(true);
  });

  it('rejects other hosts, schemes and tricks', () => {
    for (const bad of [
      'http://outlook.office365.com/a.ics',
      'https://evil.com/a.ics',
      'https://outlook.office365.com.evil.com/a.ics',
      'https://user@evil.com/outlook.office365.com',
      'https://outlook.office365.com:8443/a.ics',
      'javascript:alert(1)',
      'data:text/calendar,x',
      '//outlook.office365.com/a.ics',
      'not a url',
      'https://outlook.office365.com/' + 'a'.repeat(2000),
    ]) {
      expect(checkCalendarUrl(bad), bad).toBe(false);
    }
  });
});

describe('upcoming', () => {
  const now = at('2026-12-14T12:00:00Z');

  it('reads UTC and TZID start times, skipping all-day and cancelled events', () => {
    const text = ics(
      ev('UID:1', 'SUMMARY:Daily', 'DTSTART:20261214T130000Z'),
      ev('UID:2', 'SUMMARY:Local', 'DTSTART;TZID=E. South America Standard Time:20261214T110000'),
      ev('UID:3', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261214'),
      ev('UID:4', 'SUMMARY:Gone', 'STATUS:CANCELLED', 'DTSTART:20261214T140000Z'),
      ev('UID:5', 'SUMMARY:Past', 'DTSTART:20261214T100000Z'),
    );
    expect(upcoming(text, now, 24 * HOUR)).toEqual([
      { id: '1@2026-12-14T13:00:00.000Z', title: 'Daily', start: at('2026-12-14T13:00:00Z') },
      { id: '2@2026-12-14T14:00:00.000Z', title: 'Local', start: at('2026-12-14T14:00:00Z') },
    ]);
  });

  it('unfolds long lines and unescapes text', () => {
    const text = ics(ev('UID:9', 'SUMMARY:Plan\\, review', ' and ship', 'DTSTART:20261214T150000Z'));
    expect(upcoming(text, now, 24 * HOUR)[0].title).toBe('Plan, reviewand ship');
  });

  it('expands weekly and daily recurrences, honoring EXDATE, UNTIL and moved instances', () => {
    const text = ics(
      ev('UID:w', 'SUMMARY:Standup', 'DTSTART;TZID=America/Sao_Paulo:20260105T090000',
        'RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR', 'EXDATE;TZID=America/Sao_Paulo:20261216T090000'),
      ev('UID:w', 'SUMMARY:Standup (moved)', 'RECURRENCE-ID;TZID=America/Sao_Paulo:20261218T090000',
        'DTSTART;TZID=America/Sao_Paulo:20261218T100000'),
      ev('UID:d', 'SUMMARY:Lunch', 'DTSTART:20261201T150000Z', 'RRULE:FREQ=DAILY;UNTIL=20261215T000000Z'),
    );
    const got = upcoming(text, now, 5 * 24 * HOUR).map((e) => [e.title, new Date(e.start).toISOString()]);
    expect(got).toEqual([
      ['Lunch', '2026-12-14T15:00:00.000Z'],
      ['Standup (moved)', '2026-12-18T13:00:00.000Z'],
    ]);
  });

  it('stops a COUNT recurrence after its last occurrence', () => {
    const text = ics(ev('UID:c', 'SUMMARY:Course', 'DTSTART:20261210T180000Z', 'RRULE:FREQ=DAILY;COUNT=5'));
    expect(upcoming(text, now, 7 * 24 * HOUR).map((e) => new Date(e.start).getUTCDate())).toEqual([14]);
  });
});

describe('dueReminders', () => {
  const events = [{ id: 'a', title: 'Sync', start: at('2026-12-14T13:00:00Z') }];

  it('warns two minutes before and once more at the start, each only once', () => {
    expect(dueReminders(events, at('2026-12-14T12:57:00Z'), [])).toEqual([]);
    expect(dueReminders(events, at('2026-12-14T12:58:10Z'), [])).toEqual([{ key: 'a/soon', kind: 'soon', title: 'Sync' }]);
    expect(dueReminders(events, at('2026-12-14T12:58:50Z'), ['a/soon'])).toEqual([]);
    expect(dueReminders(events, at('2026-12-14T13:00:20Z'), ['a/soon'])).toEqual([{ key: 'a/now', kind: 'now', title: 'Sync' }]);
    expect(dueReminders(events, at('2026-12-14T13:05:00Z'), [])).toEqual([]); // too late: say nothing
  });
});
