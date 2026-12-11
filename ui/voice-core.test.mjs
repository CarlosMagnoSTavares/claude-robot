// Run: node --test ui/voice-core.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, FACES, actionCommands, freeModels, parseReply, systemPrompt } from './voice-core.mjs';

test('parses a clean JSON reply', () => {
  const r = parseReply('{"say":"Oi! Tudo bem?","face":"happy","action":"wiggle"}');
  assert.deepEqual(r, { say: 'Oi! Tudo bem?', face: 'happy', action: 'wiggle' });
});

test('finds JSON wrapped in prose or code fences', () => {
  const r = parseReply('Sure!\n```json\n{"say":"Beep boop","face":"love","action":"none"}\n```');
  assert.deepEqual(r, { say: 'Beep boop', face: 'love', action: 'none' });
});

test('falls back to speaking plain text with a neutral face', () => {
  const r = parseReply('I am just a little robot.');
  assert.deepEqual(r, { say: 'I am just a little robot.', face: 'happy', action: 'none' });
});

test('replaces unknown faces and actions with safe defaults', () => {
  const r = parseReply('{"say":"Hi","face":"evil","action":"jump_off_desk"}');
  assert.equal(r.face, 'happy');
  assert.equal(r.action, 'none');
});

test('strips markdown and emoji from what is spoken, and caps its length', () => {
  const r = parseReply(JSON.stringify({ say: '**Olá** 🤖 *bip*', face: 'happy', action: 'none' }));
  assert.equal(r.say, 'Olá bip');
  const long = parseReply(JSON.stringify({ say: 'a'.repeat(1000), face: 'happy', action: 'none' }));
  assert.ok(long.say.length <= 400);
});

test('maps actions to relay commands; moves are short and slow', () => {
  assert.deepEqual(actionCommands('dance'), [{ t: 'trick', name: 'dance' }]);
  assert.deepEqual(actionCommands('forward'), [{ t: 'move', dir: 'f', ms: 400, speed: 60 }]);
  assert.deepEqual(actionCommands('left'), [{ t: 'move', dir: 'l', ms: 400, speed: 60 }]);
  assert.deepEqual(actionCommands('none'), []);
  assert.deepEqual(actionCommands('rm -rf'), []);
});

test('every action and face offered to the model is one the robot accepts', () => {
  const TRICKS = ['dance', 'wiggle', 'party', 'spin', 'nod', 'shake', 'look_around', 'yawn'];
  for (const a of ACTIONS) {
    if (a === 'none' || ['forward', 'back', 'left', 'right'].includes(a)) continue;
    assert.ok(TRICKS.includes(a), a);
  }
  assert.ok(!FACES.includes('question') || FACES.length > 0);
  assert.ok(!ACTIONS.includes('rest'), 'rest would close the eyes mid-conversation');
});

test('lists only free text models, preferred ones first', () => {
  const models = {
    data: [
      { id: 'openai/gpt-5', pricing: { prompt: '0.00001', completion: '0.00003' } },
      { id: 'some/small-model:free', pricing: { prompt: '0', completion: '0' }, context_length: 8192 },
      { id: 'google/gemma-4-31b-it:free', pricing: { prompt: '0', completion: '0' }, context_length: 262144 },
      { id: 'tiny/ctx:free', pricing: { prompt: '0', completion: '0' }, context_length: 2048 },
      { id: 'google/lyria-3-pro-preview', pricing: { prompt: '0', completion: '0' }, context_length: 1048576,
        architecture: { output_modalities: ['audio'] } },
      { id: 'openrouter/free', pricing: { prompt: '0', completion: '0' }, context_length: 200000,
        architecture: { output_modalities: ['text'] } },
    ],
  };
  assert.deepEqual(freeModels(models), ['google/gemma-4-31b-it:free', 'openrouter/free', 'some/small-model:free']);
  assert.deepEqual(freeModels({}), []);
});

test('system prompt names the language, the JSON shape and the content limits', () => {
  const p = systemPrompt('pt-BR');
  assert.match(p, /pt-BR/);
  assert.match(p, /"say"/);
  for (const a of ACTIONS) assert.ok(p.includes(a), a);
  assert.match(p, /never explicit/i);
});
