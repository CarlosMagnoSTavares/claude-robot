// Pure helpers for the robot's day: local clock, morning weather, evening diary,
// and the glances that mirror what Claude is doing.
import type { Expr, RobotEvent } from './commands';

export type Diary = { date: string; pomos: number; testsOk: number; testsFail: number; tasks: number; arrivedAt: string };
export const emptyDiary = (date: string): Diary => ({ date, pomos: 0, testsOk: 0, testsFail: 0, tasks: 0, arrivedAt: '' });

const clocks = new Map<string, Intl.DateTimeFormat>();

/** Local date (YYYY-MM-DD) and minutes since midnight in an IANA zone; null if the zone is unknown. */
export function localClock(zone: string, now: number): { date: string; minutes: number } | null {
  let f = clocks.get(zone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      });
    } catch {
      return null;
    }
    clocks.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

// WMO weather codes (Open-Meteo), Portuguese, ASCII for the screen.
function describe(code: number): string {
  if (code === 0) return 'Sol';
  if (code <= 2) return 'Poucas nuvens';
  if (code === 3) return 'Nublado';
  if (code === 45 || code === 48) return 'Neblina';
  if (code >= 51 && code <= 57) return 'Garoa';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Chuva';
  if (code >= 71 && code <= 77) return 'Neve';
  if (code >= 95) return 'Tempestade';
  return 'Tempo';
}

const RAIN_PCT = 50;

/** Open-Meteo daily forecast -> what she shows in the morning. */
export function weatherText(json: unknown): { face: Expr; text: string } | null {
  const d = (json as { daily?: Record<string, unknown[]> })?.daily;
  const code = Number(d?.weather_code?.[0]);
  const rain = Number(d?.precipitation_probability_max?.[0] ?? 0);
  const min = Number(d?.temperature_2m_min?.[0]);
  const max = Number(d?.temperature_2m_max?.[0]);
  if (![code, rain, min, max].every(Number.isFinite)) return null;
  const temps = `${Math.round(min)}-${Math.round(max)}C`;
  const wet = rain >= RAIN_PCT || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const face: Expr = code >= 95 ? 'surprised' : wet ? 'sad' : code <= 1 ? 'happy' : 'neutral';
  const text = wet ? `${describe(code)} ${rain}% ${temps} Leva guarda-chuva!` : `${describe(code)} ${temps}`;
  return { face, text };
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The evening summary, or null for a day with nothing to tell. */
export function diaryText(d: Diary): string | null {
  const parts = [
    d.pomos ? plural(d.pomos, 'pomodoro', 'pomodoros') : '',
    d.testsOk ? `${d.testsOk} testes ok` : '',
    d.testsFail ? plural(d.testsFail, 'falha', 'falhas') : '',
    d.tasks ? plural(d.tasks, 'tarefa', 'tarefas') : '',
  ].filter(Boolean);
  if (!parts.length) return d.arrivedAt ? `Hoje voce chegou ${d.arrivedAt}` : null;
  return `Hoje: ${parts.join(', ')}.` + (d.arrivedAt ? ` Chegou ${d.arrivedAt}` : '');
}

const TOOL_EVENTS: Record<string, RobotEvent> = { read: 'tool_read', edit: 'tool_edit', run: 'tool_run', web: 'tool_web' };

export function toolEvent(kind: unknown): RobotEvent | null {
  return typeof kind === 'string' && Object.hasOwn(TOOL_EVENTS, kind) ? TOOL_EVENTS[kind] : null;
}
