// Run: node --test ui/voice-core.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, FACES, freeModels, parseReply, pickVoice, replyCommands, systemPrompt } from './voice-core.mjs';

const RELAY_TRICKS = ['dance', 'wiggle', 'party', 'spin', 'nod', 'shake', 'look_around', 'yawn', 'rest'];
const RELAY_LOOKS = ['c', 'n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const RELAY_EXPRS = ['neutral', 'happy', 'sad', 'angry', 'tired', 'surprised', 'curious',
  'confused', 'thinking', 'love', 'question', 'sleepy'];

test('parses a clean JSON reply with an action list', () => {
  const r = parseReply('{"say":"Oi!","face":"happy","actions":["dance","forward 2"],"screen":""}');
  assert.deepEqual(r, { say: 'Oi!', face: 'happy', actions: ['dance', 'forward 2'], screen: '' });
});

test('finds JSON wrapped in prose or code fences', () => {
  const r = parseReply('Sure!\n```json\n{"say":"Beep boop","face":"love","actions":[]}\n```');
  assert.equal(r.say, 'Beep boop');
  assert.equal(r.face, 'love');
  assert.deepEqual(r.actions, []);
});

test('accepts the older single "action" field', () => {
  assert.deepEqual(parseReply('{"say":"ok","face":"happy","action":"spin"}').actions, ['spin']);
  assert.deepEqual(parseReply('{"say":"ok","face":"happy","action":"none"}').actions, []);
});

test('falls back to speaking plain text', () => {
  const r = parseReply('I am just a little robot.');
  assert.deepEqual(r, { say: 'I am just a little robot.', face: 'happy', actions: [], screen: '' });
});

test('drops unknown faces and actions, keeps order, caps the list', () => {
  const r = parseReply(JSON.stringify({
    say: 'Hi', face: 'evil',
    actions: ['jump_off_desk', 'DANCE', 'nod', 'rm -rf', 'left', 'right', 'stop', 'spin', 'wiggle', 'yawn'],
  }));
  assert.equal(r.face, 'happy');
  assert.deepEqual(r.actions, ['dance', 'nod', 'left', 'right', 'stop', 'spin']);
});

test('strips markdown and emoji from speech and screen, and caps their length', () => {
  const r = parseReply(JSON.stringify({ say: '**Olá** 🤖 *bip*', face: 'happy', actions: [], screen: '🔥 *Oi*' }));
  assert.equal(r.say, 'Olá bip');
  assert.equal(r.screen, 'Oi');
  const long = parseReply(JSON.stringify({ say: 'a'.repeat(1000), screen: 'b'.repeat(200) }));
  assert.ok(long.say.length <= 400);
  assert.ok(long.screen.length <= 60);
});

test('moves use the asked duration in seconds, clamped, at a gentle speed', () => {
  const cmds = (a) => replyCommands({ face: 'neutral', actions: [a], screen: '' }).map((s) => s.cmd);
  assert.deepEqual(cmds('forward 2'), [{ t: 'move', dir: 'f', ms: 2000, speed: 70 }]);
  assert.deepEqual(cmds('forward'), [{ t: 'move', dir: 'f', ms: 1000, speed: 70 }]);
  assert.deepEqual(cmds('back 0.1'), [{ t: 'move', dir: 'b', ms: 300, speed: 70 }]);
  assert.deepEqual(cmds('left'), [{ t: 'move', dir: 'l', ms: 500, speed: 70 }]);
  assert.deepEqual(cmds('right 9'), [{ t: 'move', dir: 'r', ms: 3000, speed: 70 }]);
});

test('maps every kind of action to a relay command', () => {
  const plan = replyCommands({
    face: 'love',
    screen: 'Oi!',
    actions: ['dance', 'look_left', 'look_up', 'stop', 'level_party', 'rest'],
  });
  assert.deepEqual(plan.map((s) => s.cmd), [
    { t: 'face', expr: 'love', secs: 6 },
    { t: 'msg', text: 'Oi!', secs: 8 },
    { t: 'trick', name: 'dance' },
    { t: 'look', dir: 'e' },
    { t: 'look', dir: 'n' },
    { t: 'stop' },
    { t: 'level', level: 'party' },
    { t: 'trick', name: 'rest' },
  ]);
});

test('waits for each motion to finish before the next one', () => {
  const plan = replyCommands({ face: 'neutral', screen: '', actions: ['dance', 'forward 2', 'nod'] });
  assert.ok(plan[0].waitMs >= 2900, 'dance lasts ~3 s (the routine twice)');
  assert.ok(plan[1].waitMs >= 2000, 'move lasts its duration');
  const right = replyCommands({ face: 'neutral', screen: '', actions: ['right 2'] })[0];
  assert.ok(right.waitMs >= 2900 && right.waitMs < 3100, 'right turns last 1.18x longer on the robot (RIGHT_TURN_SCALE)');
  assert.equal(plan.length, 3);
});

test('a neutral face sends no face command', () => {
  assert.deepEqual(replyCommands({ face: 'neutral', screen: '', actions: [] }), []);
});

test('everything offered to the model is accepted by the relay', () => {
  for (const f of FACES) assert.ok(RELAY_EXPRS.includes(f), f);
  for (const a of ACTIONS) {
    const plan = replyCommands({ face: 'neutral', screen: '', actions: [a] });
    if (a !== 'hot_potato') assert.equal(plan.length, 1, a); // the only multi-step game
    for (const { cmd } of plan) {
      if (cmd.t === 'trick') assert.ok(RELAY_TRICKS.includes(cmd.name), a);
      if (cmd.t === 'look') assert.ok(RELAY_LOOKS.includes(cmd.dir), a);
    }
  }
});

test('lists only free text models, preferred ones first', () => {
  const models = {
    data: [
      { id: 'openai/gpt-5', pricing: { prompt: '0.00001', completion: '0.00003' } },
      { id: 'some/small-model:free', pricing: { prompt: '0', completion: '0' }, context_length: 8192 },
      { id: 'google/gemma-4-31b-it:free', pricing: { prompt: '0', completion: '0' }, context_length: 262144 },
      { id: 'tiny/ctx:free', pricing: { prompt: '0', completion: '0' }, context_length: 2048 },
      { id: 'google/lyria-3-pro-preview', pricing: { prompt: '0', completion: '0' }, context_length: 1048576,
        architecture: { output_modalities: ['text', 'audio'] } },
      { id: 'openrouter/free', pricing: { prompt: '0', completion: '0' }, context_length: 200000 },
    ],
  };
  assert.deepEqual(freeModels(models), ['google/gemma-4-31b-it:free', 'openrouter/free', 'some/small-model:free']);
  assert.deepEqual(freeModels({}), []);
});

test('system prompt tells the model to obey requests and lists every action', () => {
  const p = systemPrompt('pt-BR');
  assert.match(p, /pt-BR/);
  assert.match(p, /"actions"/);
  assert.match(p, /must do it/i);
  for (const a of ACTIONS) assert.ok(p.includes(a), a);
  assert.match(p, /never explicit/i);
});

test('the robot is called Aurora and speaks as a girl', () => {
  const p = systemPrompt('pt-BR');
  assert.match(p, /Aurora/);
  assert.match(p, /female|girl/i);
});

test('picks a female voice in the right language when the browser has one', () => {
  const v = (name, lang) => ({ name, lang });
  const voices = [
    v('Google US English', 'en-US'),
    v('Microsoft Daniel - Portuguese (Brazil)', 'pt-BR'),
    v('Microsoft Maria - Portuguese (Brazil)', 'pt-BR'),
    v('Luciana', 'pt-BR'),
  ];
  assert.equal(pickVoice(voices, 'pt-BR').name, 'Microsoft Maria - Portuguese (Brazil)');
  assert.equal(pickVoice([v('Felipe', 'pt-BR'), v('Joana', 'pt-PT')], 'pt-BR').name, 'Joana');
  assert.equal(pickVoice([v('Felipe', 'pt-BR')], 'pt-BR').name, 'Felipe'); // better than nothing
  assert.equal(pickVoice([v('Samantha', 'en-US')], 'pt-BR'), null);
  assert.equal(pickVoice(voices, 'pt-BR', 'Luciana').name, 'Luciana'); // the user's choice wins
});

test('waits at least as long as the relay says the robot stays busy', async () => {
  const { stepWaitMs } = await import('./voice-core.mjs');
  assert.equal(stepWaitMs(1500, { ok: true }), 1500);
  assert.ok(stepWaitMs(500, { ok: true, busyMs: 2700 }) >= 2700, 'replayed tricks run longer');
  assert.equal(stepWaitMs(800, null), 800);
});

test('memory: keeps a long recent history and compacts the oldest part', async () => {
  const { planCompact, KEEP_MESSAGES, COMPACT_AT } = await import('./voice-core.mjs');
  const turns = (n) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  assert.ok(KEEP_MESSAGES >= 40, 'at least 20 exchanges kept word for word');
  assert.equal(planCompact(turns(COMPACT_AT)), null, 'nothing to compact yet');
  const plan = planCompact(turns(COMPACT_AT + 2));
  assert.equal(plan.keep.length, KEEP_MESSAGES);
  assert.equal(plan.old.length + plan.keep.length, COMPACT_AT + 2);
  assert.equal(plan.keep[0].role, 'user', 'kept history starts at a user turn');
});

test('memory: compaction asks to update the notes with the old turns', async () => {
  const { compactMessages } = await import('./voice-core.mjs');
  const msgs = compactMessages('Human is Carlos.', [{ role: 'user', content: 'I have a cat named Bolt' }]);
  assert.equal(msgs[0].role, 'system');
  const all = msgs.map((m) => m.content).join('\n');
  assert.match(all, /Human is Carlos\./);
  assert.match(all, /cat named Bolt/);
});

test('memory: notes go into the system prompt and are capped', async () => {
  const { systemPrompt, MEMORY_MAX } = await import('./voice-core.mjs');
  assert.doesNotMatch(systemPrompt('pt-BR', ''), /remember/i);
  const p = systemPrompt('pt-BR', 'Human is Carlos. Likes pizza.');
  assert.match(p, /Human is Carlos\. Likes pizza\./);
  assert.ok(systemPrompt('pt-BR', 'x'.repeat(MEMORY_MAX * 2)).length < systemPrompt('pt-BR', '').length + MEMORY_MAX + 200);
});

test('power_off turns the robot off, always as the last step', () => {
  const r = parseReply('{"say":"tchau","face":"sleepy","actions":["Power_Off","dance"]}');
  assert.deepEqual(r.actions, ['power_off', 'dance']);
  const plan = replyCommands(r);
  assert.deepEqual(plan.map((s) => s.cmd).slice(-1), [{ t: 'poweroff' }]);
  assert.ok(!plan.some((s) => s.cmd.t === 'trick'), 'nothing runs after power off');
  assert.match(systemPrompt('pt-BR'), /power_off/);
});

test('pomodoro actions start and stop the robot timer', () => {
  const r = parseReply('{"say":"bora","face":"happy","actions":["pomodoro","pomodoro_stop"]}');
  assert.deepEqual(replyCommands(r).map((s) => s.cmd), [{ t: 'face', expr: 'happy', secs: 6 }, { t: 'pomo' }, { t: 'pomo_stop' }]);
});

test('rock-paper-scissors: the phone draws her move fairly and adds the result', async () => {
  const { resolveGames } = await import('./voice-core.mjs');
  const reply = parseReply('{"say":"Jokenpo!","face":"happy","actions":["rps: Rock"]}');
  assert.deepEqual(reply.actions, ['rps rock']);
  const lose = resolveGames(reply, 'pt-BR', () => 0.5); // 0.5 -> paper beats rock
  assert.match(lose.say, /^Jokenpo! Eu tirei papel\. Eu ganhei!$/);
  assert.equal(lose.screen, 'PAPEL');
  assert.deepEqual(lose.actions, []);
  assert.match(resolveGames(reply, 'pt-BR', () => 0).say, /pedra\. Empate!/);
  assert.match(resolveGames(reply, 'en-US', () => 0.9).say, /I got scissors\. You win!/);
  assert.equal(resolveGames(parseReply('{"say":"oi","actions":["nod"]}'), 'pt-BR').say, 'oi', 'no game: unchanged');
});

test('hot potato ticks on the screen without wheels and burns at a random moment', async () => {
  const { resolveGames } = await import('./voice-core.mjs');
  const reply = resolveGames(parseReply('{"say":"Passa!","actions":["hot_potato"]}'), 'pt-BR', () => 0);
  const steps = replyCommands(reply, () => 0);
  assert.ok(steps.every((s) => s.cmd.t !== 'move' && s.cmd.t !== 'trick'), 'held in hands: no motion');
  const total = steps.reduce((ms, s) => ms + s.waitMs, 0);
  assert.ok(total >= 6000 && total <= 16000, `lasts 6-15 s, got ${total}`);
  assert.deepEqual(steps.at(-1).cmd, { t: 'msg', text: 'QUEIMOU!', secs: 5 });
  assert.equal(steps.at(-1).say, 'Queimou!');
});

test('the prompt explains the games and the pomodoro', () => {
  const p = systemPrompt('pt-BR');
  for (const w of ['rps', 'hot_potato', 'pomodoro', '20 questions']) assert.match(p, new RegExp(w));
});

test('ElevenLabs: lists the account voices, female ones first, dropping bad ids', async () => {
  const { elevenVoices } = await import('./voice-core.mjs');
  const list = elevenVoices({
    voices: [
      { voice_id: 'Male111111111111', name: 'Adam', labels: { gender: 'male' } },
      { voice_id: 'Fem2222222222222', name: 'Bella', labels: { gender: 'female' } },
      { voice_id: '../evil?x=1', name: 'Hacker', labels: { gender: 'female' } },
      { voice_id: 'Neu3333333333333', name: 'Robo' },
    ],
  });
  assert.deepEqual(list.map((v) => v.name), ['Bella', 'Adam', 'Robo']);
  assert.deepEqual(list[0], { id: 'Fem2222222222222', name: 'Bella' });
});

test('ElevenLabs: falls back to the premade voices when the list is missing', async () => {
  const { elevenVoices, ELEVEN_DEFAULT_VOICES } = await import('./voice-core.mjs');
  for (const bad of [null, {}, { voices: 'x' }, { voices: [] }]) assert.deepEqual(elevenVoices(bad), ELEVEN_DEFAULT_VOICES);
});

test('ElevenLabs: only plain voice ids reach the URL', async () => {
  const { isVoiceId, ELEVEN_DEFAULT_VOICES } = await import('./voice-core.mjs');
  for (const v of ELEVEN_DEFAULT_VOICES) assert.ok(isVoiceId(v.id), v.name);
  for (const bad of ['', '../x', 'a/b', 'abc?d', 'x'.repeat(60), null, 42]) assert.equal(isVoiceId(bad), false, String(bad));
});
