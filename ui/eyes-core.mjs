// Eyes follow your face: pure logic shared by ui/eyes.mjs and its tests.
// Input: the face centre in the camera image (0..1, not mirrored), or null.

const SIDE = 0.4; // outside the middle 20 % counts as left/right
const UP = 0.35;
const DOWN = 0.65;
const SETTLE_MS = 300; // a new direction must hold this long before it is sent
const MIN_GAP_MS = 500;
const REFRESH_MS = 2500; // the firmware holds a look for 3 s
const LOST_MS = 3000;

/** Where her eyes should look. The camera sees you like she does: image left = your right = her east. */
export function lookFor(x, y, mirror) {
  const left = mirror ? x > 1 - SIDE : x < SIDE;
  const right = mirror ? x < SIDE : x > 1 - SIDE;
  const v = y < UP ? 'n' : y > DOWN ? 's' : '';
  const h = left ? 'e' : right ? 'w' : '';
  return v + h || 'c';
}

export const START = { pending: null, since: 0, sent: null, sentAt: -Infinity, lostSince: null, gone: false };

/** One camera frame -> new state and the robot commands to send. */
export function track(state, face, now, mirror) {
  const cmds = [];
  if (!face) {
    const lostSince = state.lostSince ?? now;
    if (!state.gone && now - lostSince >= LOST_MS) {
      cmds.push({ t: 'face', expr: 'curious', secs: 6 });
      return { state: { ...state, lostSince, gone: true, sent: null, pending: null }, cmds };
    }
    return { state: { ...state, lostSince }, cmds };
  }
  let s = { ...state, lostSince: null };
  if (s.gone) {
    cmds.push({ t: 'face', expr: 'happy', secs: 3 });
    s = { ...s, gone: false };
  }
  const dir = lookFor(face.x, face.y, mirror);
  if (dir !== s.pending) s = { ...s, pending: dir, since: now };
  const settled = now - s.since >= SETTLE_MS;
  const due = dir !== s.sent || now - s.sentAt >= REFRESH_MS;
  if (settled && due && now - s.sentAt >= MIN_GAP_MS) {
    cmds.push({ t: 'look', dir });
    s = { ...s, sent: dir, sentAt: now };
  }
  return { state: s, cmds };
}
