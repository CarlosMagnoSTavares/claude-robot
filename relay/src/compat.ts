// Stand-in for robots still running firmware older than the turn calibration
// (firmware/claude_robot/motion_rules.h). That firmware turns left ~1.3x faster
// than right, so its own tricks drift until the robot faces away. Until it is
// reflashed, the relay replays turning tricks as calibrated moves and keeps the
// firmware's own wheel fidgets off (level quiet), running small ones itself.
import type { Cmd, Level, TrickName } from './commands';

export const RIGHT_TURN_SCALE = 1.3; // measured on a drawn clock at 70%
export const LEGACY_SPEED = 70; // below ~45% PWM short pulses barely start the motors
const GLANCE_MS = 250; // the firmware glances toward a turn before turning
const GAP_MS = 80;

export type Step = { cmd: Cmd; waitMs: number };
export type Plan = { steps: Step[]; busyMs: number };

/** Firmware with the calibration reports `imu` in its status; older firmware does not. */
export function isLegacy(status: Record<string, unknown>): boolean {
  return 'uptime_s' in status && !('imu' in status);
}

const turn = (dir: 'l' | 'r', ms: number, speed = LEGACY_SPEED): Step => {
  const runs = dir === 'r' ? Math.round(ms * RIGHT_TURN_SCALE) : ms;
  return { cmd: { t: 'move', dir, ms: runs, speed }, waitMs: GLANCE_MS + runs + GAP_MS };
};
const face = (expr: 'happy' | 'curious' | 'love', secs: number): Step => ({ cmd: { t: 'face', expr, secs }, waitMs: 0 });
const swings = (ms: number, times: number) => Array.from({ length: times }, () => [turn('l', ms), turn('r', ms)]).flat();

const TRICKS: Partial<Record<TrickName, Step[]>> = {
  wiggle: [face('happy', 3), ...swings(100, 3)],
  shake: [face('curious', 2), ...swings(100, 2)],
  dance: [face('happy', 4), ...swings(170, 2), ...swings(150, 1)],
  party: [face('love', 6), ...swings(180, 2), ...swings(420, 1), ...swings(150, 1)],
  spin: [face('happy', 4), turn('l', 1000), turn('r', 1000)],
};

const plan = (steps: Step[]): Plan => ({ steps, busyMs: steps.reduce((t, s) => t + s.waitMs, 0) });

/** How a legacy robot should run this command, or null to send it unchanged. */
export function legacyPlan(cmd: Cmd): Plan | null {
  if (cmd.t === 'move' && cmd.dir === 'r') return plan([turn('r', cmd.ms, cmd.speed)]);
  if (cmd.t === 'trick' && TRICKS[cmd.name]) return plan(TRICKS[cmd.name]!);
  return null;
}

/** A small wheel fidget the relay runs for a legacy robot (rand in [0, 1)). */
export function pickIdle(level: Level, rand: number): TrickName {
  const options: TrickName[] = level === 'party' ? ['dance', 'wiggle', 'party'] : ['wiggle', 'shake', 'nod'];
  return options[Math.floor(rand * options.length)];
}

/** Seconds until the next relay-run fidget. */
export function idleDelayMs(level: Level, rand: number): number {
  const [lo, hi] = level === 'party' ? [20_000, 40_000] : [45_000, 90_000];
  return lo + Math.floor(rand * (hi - lo));
}
