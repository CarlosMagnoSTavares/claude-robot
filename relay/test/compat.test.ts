import { describe, expect, it } from 'vitest';
import { isLegacy, legacyPlan, pickIdle, LEGACY_SPEED } from '../src/compat';

const netTurn = (steps: { cmd: any }[]) =>
  steps.reduce((sum, { cmd }) => sum + (cmd.t !== 'move' ? 0 : cmd.dir === 'l' ? cmd.ms : cmd.dir === 'r' ? -cmd.ms / 1.3 : 0), 0);

describe('legacy firmware detection', () => {
  it('is legacy only when the robot reported a status without the new fields', () => {
    expect(isLegacy({})).toBe(false);
    expect(isLegacy({ uptime_s: 5, level: 'quiet' })).toBe(true);
    expect(isLegacy({ uptime_s: 5, imu: false })).toBe(false);
  });
});

describe('legacy plan', () => {
  it('stretches right turns by the calibrated factor', () => {
    const plan = legacyPlan({ t: 'move', dir: 'r', ms: 1000, speed: 70 })!;
    expect(plan.steps).toEqual([{ cmd: { t: 'move', dir: 'r', ms: 1300, speed: 70 }, waitMs: expect.any(Number) }]);
    expect(legacyPlan({ t: 'move', dir: 'l', ms: 1000, speed: 70 })).toBeNull();
    expect(legacyPlan({ t: 'move', dir: 'f', ms: 1000, speed: 70 })).toBeNull();
  });

  it('replays turning tricks as calibrated moves that end where they started', () => {
    for (const name of ['dance', 'wiggle', 'party', 'spin', 'shake'] as const) {
      const plan = legacyPlan({ t: 'trick', name })!;
      const moves = plan.steps.filter((s) => s.cmd.t === 'move');
      expect(moves.length, name).toBeGreaterThan(1);
      expect(moves.every((s) => (s.cmd as any).speed === LEGACY_SPEED), name).toBe(true);
      expect(Math.abs(netTurn(plan.steps)), name).toBeLessThan(1);
      expect(plan.busyMs, name).toBe(plan.steps.reduce((t, s) => t + s.waitMs, 0));
    }
  });

  it('leaves tricks without turns to the firmware', () => {
    for (const name of ['nod', 'look_around', 'yawn', 'rest'] as const) expect(legacyPlan({ t: 'trick', name })).toBeNull();
  });
});

describe('idle pick', () => {
  it('picks small tricks, livelier at party level', () => {
    expect(['wiggle', 'shake', 'nod']).toContain(pickIdle('normal', 0.99));
    expect(['dance', 'wiggle', 'party']).toContain(pickIdle('party', 0.99));
  });
});
