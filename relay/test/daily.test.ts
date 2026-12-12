import { describe, expect, it } from 'vitest';
import { diaryText, localClock, toolEvent, weatherText } from '../src/daily';

describe('localClock', () => {
  it('gives the date and minutes in the robot time zone', () => {
    expect(localClock('America/Sao_Paulo', Date.parse('2026-12-14T11:05:00Z'))).toEqual({ date: '2026-12-14', minutes: 8 * 60 + 5 });
    expect(localClock('America/Sao_Paulo', Date.parse('2026-12-15T02:00:00Z'))?.date).toBe('2026-12-14');
    expect(localClock('Not/AZone', 0)).toBeNull();
  });
});

describe('weatherText', () => {
  const day = (code: number, rain: number, min = 21.4, max = 29.6) => ({
    daily: { weather_code: [code], precipitation_probability_max: [rain], temperature_2m_min: [min], temperature_2m_max: [max] },
  });

  it('sunny: happy face, short text', () => {
    expect(weatherText(day(0, 5))).toEqual({ face: 'happy', text: 'Sol 21-30C' });
  });

  it('rain: sad face and the umbrella advice', () => {
    expect(weatherText(day(61, 80))).toEqual({ face: 'sad', text: 'Chuva 80% 21-30C Leva guarda-chuva!' });
    expect(weatherText(day(3, 70))).toEqual({ face: 'sad', text: 'Nublado 70% 21-30C Leva guarda-chuva!' });
  });

  it('storm: surprised; junk: null', () => {
    expect(weatherText(day(95, 90))?.face).toBe('surprised');
    expect(weatherText({})).toBeNull();
    expect(weatherText({ daily: { weather_code: ['x'] } })).toBeNull();
  });
});

describe('diaryText', () => {
  it('sums up the day in three short lines', () => {
    expect(diaryText({ date: 'd', pomos: 3, testsOk: 14, testsFail: 2, tasks: 5, arrivedAt: '09:12' })).toBe(
      'Hoje: 3 pomodoros, 14 testes ok, 2 falhas, 5 tarefas. Chegou 09:12',
    );
    expect(diaryText({ date: 'd', pomos: 1, testsOk: 0, testsFail: 0, tasks: 1, arrivedAt: '' })).toBe(
      'Hoje: 1 pomodoro, 1 tarefa.',
    );
  });

  it('says nothing about an empty day', () => {
    expect(diaryText({ date: 'd', pomos: 0, testsOk: 0, testsFail: 0, tasks: 0, arrivedAt: '' })).toBeNull();
  });
});

describe('toolEvent', () => {
  it('maps tool kinds to robot glances, ignoring anything else', () => {
    expect(toolEvent('read')).toBe('tool_read');
    expect(toolEvent('web')).toBe('tool_web');
    expect(toolEvent('rm')).toBeNull();
    expect(toolEvent(undefined)).toBeNull();
  });
});
