import assert from 'node:assert/strict';
import { test } from 'node:test';
import { testSignal } from './robot-hook.mjs';

const pre = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
const post = (command, stdout, stderr = '') => ({
  hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr },
});

test('spots test commands before they run', () => {
  for (const c of ['npx vitest run', 'rtk vitest run', 'pytest -q', 'npm test', 'npm run test -- x', 'cargo test',
    'go test ./...', 'node --test ui/*.test.mjs', 'cd relay && npx vitest run 2>&1 | tail', 'rtk playwright test']) {
    assert.equal(testSignal(pre(c)), 'start', c);
  }
  for (const c of ['git status', 'npm install', 'ls test/', 'cat vitest.config.ts', 'echo testing']) {
    assert.equal(testSignal(pre(c)), null, c);
  }
});

test('reads pass or fail from the output, locally', () => {
  assert.equal(testSignal(post('npx vitest run', '      Tests  81 passed (81)')), 'pass');
  assert.equal(testSignal(post('npx vitest run', ' Tests  1 failed | 80 passed (81)')), 'fail');
  assert.equal(testSignal(post('node --test x', '# pass 20\n# fail 0')), 'pass');
  assert.equal(testSignal(post('node --test x', '# pass 19\n# fail 1')), 'fail');
  assert.equal(testSignal(post('pytest', '=== 3 failed, 10 passed in 1.2s ===')), 'fail');
  assert.equal(testSignal(post('pytest', '=== 10 passed in 1.2s ===')), 'pass');
  assert.equal(testSignal(post('cargo test', 'test result: ok. 4 passed; 0 failed')), 'pass');
  assert.equal(testSignal(post('npm test', '', 'Error: Cannot find module')), 'fail');
  assert.equal(testSignal(post('npm test', 'nothing useful')), null);
  assert.equal(testSignal(post('git log', '3 failed attempts')), null, 'not a test command');
  assert.equal(testSignal({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: {} }), null);
});

test('tells what kind of tool Claude is about to use (name only)', async () => {
  const { toolKind } = await import('./robot-hook.mjs');
  const pre = (tool_name) => ({ hook_event_name: 'PreToolUse', tool_name, tool_input: { secret: 'x' } });
  assert.equal(toolKind(pre('Read')), 'read');
  assert.equal(toolKind(pre('Grep')), 'read');
  assert.equal(toolKind(pre('Edit')), 'edit');
  assert.equal(toolKind(pre('Write')), 'edit');
  assert.equal(toolKind(pre('Bash')), 'run');
  assert.equal(toolKind(pre('PowerShell')), 'run');
  assert.equal(toolKind(pre('WebSearch')), 'web');
  assert.equal(toolKind(pre('mcp__claude-in-chrome__navigate')), 'web');
  assert.equal(toolKind(pre('mcp__robot__do_trick')), null, 'driving the robot itself: no glance');
  assert.equal(toolKind({ ...pre('Read'), hook_event_name: 'PostToolUse' }), null);
});
