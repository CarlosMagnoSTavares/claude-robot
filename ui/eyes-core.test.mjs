import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lookFor, START, track } from './eyes-core.mjs';

test('face position in the camera image -> where her eyes look', () => {
  assert.equal(lookFor(0.5, 0.5, false), 'c');
  assert.equal(lookFor(0.2, 0.5, false), 'e', 'image left = your right = her east');
  assert.equal(lookFor(0.8, 0.5, false), 'w');
  assert.equal(lookFor(0.5, 0.2, false), 'n');
  assert.equal(lookFor(0.2, 0.8, false), 'se');
  assert.equal(lookFor(0.2, 0.5, true), 'w', 'mirror flips sides');
});

test('sends a look only after the face settles, and refreshes it before it fades', () => {
  let s = START;
  let r = track(s, { x: 0.2, y: 0.5 }, 0, false);
  assert.deepEqual(r.cmds, [], 'not settled yet');
  r = track(r.state, { x: 0.2, y: 0.5 }, 350, false);
  assert.deepEqual(r.cmds, [{ t: 'look', dir: 'e' }]);
  r = track(r.state, { x: 0.21, y: 0.5 }, 1000, false);
  assert.deepEqual(r.cmds, [], 'same place: no spam');
  r = track(r.state, { x: 0.21, y: 0.5 }, 2900, false);
  assert.deepEqual(r.cmds, [{ t: 'look', dir: 'e' }], 'refresh before the 3 s hold ends');
  s = r.state;
});

test('gets curious when you disappear and happy when you come back', () => {
  let r = track(START, { x: 0.5, y: 0.5 }, 0, false);
  r = track(r.state, { x: 0.5, y: 0.5 }, 400, false);
  r = track(r.state, null, 1000, false);
  assert.deepEqual(r.cmds, []);
  r = track(r.state, null, 4100, false);
  assert.deepEqual(r.cmds, [{ t: 'face', expr: 'curious', secs: 6 }]);
  r = track(r.state, null, 9000, false);
  assert.deepEqual(r.cmds, [], 'only once');
  r = track(r.state, { x: 0.5, y: 0.5 }, 9500, false);
  assert.deepEqual(r.cmds, [{ t: 'face', expr: 'happy', secs: 3 }]);
});
