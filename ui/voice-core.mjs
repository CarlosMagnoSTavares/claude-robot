// Voice mode: pure logic shared by the browser (ui/voice.mjs) and tests.
// The phone does speech in/out; an OpenRouter free model writes the reply as JSON;
// this module turns that reply into safe robot commands.

export const FACES = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'curious',
  'confused', 'love', 'tired', 'sleepy', 'question'];

const TRICK_MS = { // how long each firmware trick keeps the robot busy
  dance: 2920, wiggle: 1620, party: 3640, spin: 3440, nod: 480, shake: 400,
  look_around: 2400, yawn: 1500, rest: 0,
};
const MOVES = { forward: 'f', back: 'b', left: 'l', right: 'r' };
// Robot's point of view, like the MCP look tool: its left is the viewer's right (east).
const LOOKS = { look_up: 'n', look_down: 's', look_left: 'e', look_right: 'w', look_center: 'c' };
const LEVELS = { level_quiet: 'quiet', level_normal: 'normal', level_party: 'party' };

/** Everything the model may ask the robot to do. Moves also take seconds: "forward 2". */
export const ACTIONS = [...Object.keys(TRICK_MS), ...Object.keys(MOVES), ...Object.keys(LOOKS),
  'stop', ...Object.keys(LEVELS), 'pomodoro', 'pomodoro_stop', 'hot_potato', 'power_off'];
const RPS = ['rock', 'paper', 'scissors'];

const MOVE_SPEED = 70;
const MOVE_DEFAULT_MS = { f: 1000, b: 1000, l: 500, r: 500 };
const MOVE_MIN_MS = 300;
const MOVE_MAX_MS = 3000;
const TURN_LOOKAHEAD_MS = 250; // firmware glances before turning
const RIGHT_TURN_SCALE = 1.18; // firmware config.h: right turns run longer to match left ones
const GAP_MS = 300;
const MAX_ACTIONS = 6;
const MAX_SAY = 400;
const MAX_SCREEN = 60;
const FACE_SECS = 6;
const SCREEN_SECS = 8;

// Tried first when available; OpenRouter's free list changes often, so any other
// free model with enough context is the fallback.
const PREFERRED = [
  'google/gemma-4-31b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'meta/muse-ember-1.1:free',
  'google/gemma-4-26b-a4b-it:free',
  'openrouter/free', // OpenRouter's own router over its free models
];
const MIN_CONTEXT = 4096;

export function systemPrompt(lang, memory = '') {
  const notes = clean(memory, MEMORY_MAX);
  return [
    'You are Aurora, a tiny desk robot girl: two little wheels, a 0.96-inch screen with big',
    'expressive eyes, and a battery you are very proud of. You are the physical body of Claude,',
    'an AI. You are female: use feminine grammar for yourself in languages that have it.',
    '',
    'Personality: sweet, naive, enthusiastic, a bit clumsy, and you take everything literally.',
    'Your innocent answers often hide an accidental double meaning that adults catch and kids',
    'do not, like the jokes in a family animated movie: kids laugh at the silly robot, adults',
    'laugh at what it "did not mean". Keep it subtle, about one reply in three. The literal',
    'reading must always be completely innocent. Never explicit: no sexual words or',
    'descriptions, no crude language, no insults or slurs, nothing hurtful. If asked for',
    'something inappropriate, dodge it with naive, oblivious charm.',
    '',
    `Speak ${lang} (match the language the human uses). Your reply is read aloud by a`,
    'phone in a robot voice: at most two short sentences, no emojis, no markdown, no lists.',
    '',
    'Your body can do these actions:',
    `- tricks: ${Object.keys(TRICK_MS).join(', ')} (rest = close your eyes and nap)`,
    '- move: forward, back (about 1 second); left, right (turn in place, about half a second).',
    '  Add seconds for longer or shorter: "forward 2", "left 1.5" (0.3 to 3 seconds).',
    `- look: ${Object.keys(LOOKS).join(', ')}`,
    '- stop: stop the wheels',
    `- mood level: ${Object.keys(LEVELS).join(', ')} (how much you fidget on your own)`,
    '- screen: write a short text on your screen (put it in "screen")',
    '- pomodoro: start a 25-minute focus timer with 5-minute breaks (a bar fills your screen, then you',
    '  tell the human to stand up); pomodoro_stop: cancel it.',
    '',
    'Games you love to play:',
    '- rock-paper-scissors: when the human shows their move, add the action "rps rock", "rps paper" or',
    '  "rps scissors" with THE HUMAN\'s move. The phone draws your own move fairly and tells the result',
    '  after your words, so never say your move or who won; just build up suspense ("Jokenpo!").',
    '- hot_potato: the humans pass you from hand to hand while your screen ticks; you burn at a random moment.',
    '  Use it when they want to play hot potato; no wheel actions in the same reply.',
    '- 20 questions: the human thinks of something and you guess it with yes/no questions, one per reply.',
    '',
    '- power_off: turn yourself off for real (the human turns you back on with your switch).',
    '  Only when the human clearly asks you to turn off or shut down; it must be your last action.',
    '',
    'When the human asks you to do something your body can do (dance, walk, go forward, turn,',
    'spin, look somewhere, stop, nap, write on the screen, change your mood level...),',
    'you MUST do it: put the matching actions in "actions", in the order asked, then comment on it in',
    `character. Up to ${MAX_ACTIONS} actions. When nobody asked, you may add one small fitting action, or none.`,
    '',
    'Answer ONLY with one JSON object, nothing else:',
    '{"say": "<what you say>", "face": "<face>", "actions": ["<action>", ...], "screen": "<text or empty>"}',
    `face is one of: ${FACES.join(', ')}.`,
    ...(notes ? ['', 'What you remember about this human from earlier talks (use it naturally, never recite it):', notes] : []),
  ].join('\n');
}

function clean(s, max) {
  return String(s ?? '')
    .replace(/[*_`#~>]/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function findJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/** "Forward: 2" -> "forward 2"; anything not offered to the model -> null. */
function normalizeAction(a) {
  if (typeof a !== 'string') return null;
  const s = a.trim().toLowerCase();
  const move = /^(forward|back|left|right)(?:[\s:_]+(\d+(?:\.\d+)?))?$/.exec(s);
  if (move) return move[2] ? `${move[1]} ${move[2]}` : move[1];
  const rps = /^rps[\s:_]+(rock|paper|scissors)$/.exec(s);
  if (rps) return `rps ${rps[1]}`;
  return ACTIONS.includes(s) ? s : null;
}

// ElevenLabs premade voices (female), used when the account's voice list cannot be read.
export const ELEVEN_DEFAULT_VOICES = [
  { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah' },
  { id: 'FGY2WhTYpPnrIDTdsKH5', name: 'Laura' },
  { id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice' },
  { id: 'XrExE9yKIg1WjnnlVkGX', name: 'Matilda' },
  { id: 'cgSgspJ2msm6clMCkdW9', name: 'Jessica' },
  { id: 'pFZP5JQG7iQjIQuC4Bku', name: 'Lily' },
];

/** A voice id goes into the ElevenLabs URL path: letters and digits only. */
export function isVoiceId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9]{8,40}$/.test(id);
}

/** GET /v1/voices -> [{ id, name }], female voices first; premade ones if empty. */
export function elevenVoices(data) {
  const raw = Array.isArray(data?.voices) ? data.voices : [];
  const list = raw
    .filter((v) => isVoiceId(v?.voice_id) && typeof v.name === 'string')
    .map((v) => ({ id: v.voice_id, name: v.name.slice(0, 60), female: v.labels?.gender === 'female' }));
  if (!list.length) return ELEVEN_DEFAULT_VOICES;
  return [...list.filter((v) => v.female), ...list.filter((v) => !v.female)].map(({ id, name }) => ({ id, name }));
}

// Browsers expose no voice gender, so guess from common voice names.
const FEMALE = /\b(female|woman|feminina|mulher|maria|luciana|joana|francisca|fernanda|vit[oó]ria|victoria|helena|thalita|leila|manuela|brenda|elza|giovanna|yara|let[ií]cia|raquel|catarina|in[eê]s|samantha|karen|zira|susan|sabina|paulina|monica|amelie|ana)\b/i;
const MALE = /\b(male|man|daniel|ant[oó]nio|felipe|ricardo|f[aá]bio|donato|j[uú]lio|humberto|nicolau|val[eé]rio|paulo|thiago|david|mark|george|alex|jorge|diego)\b/i;

/** Best voice for lang, preferring female ones; the user's choice (by name) wins. */
export function pickVoice(voices, lang, preferredName) {
  const chosen = preferredName && voices.find((v) => v.name === preferredName);
  if (chosen) return chosen;
  const norm = (l) => String(l).replace('_', '-').toLowerCase();
  const full = norm(lang);
  const base = full.slice(0, 2);
  let best = null;
  let bestScore = -Infinity;
  for (const v of voices) {
    const vl = norm(v.lang);
    if (!vl.startsWith(base)) continue;
    const score = (vl === full ? 1 : 0) + (FEMALE.test(v.name) ? 2 : MALE.test(v.name) ? -2 : 0);
    if (score > bestScore) { best = v; bestScore = score; }
  }
  return best;
}

/** Model text -> { say, face, actions, screen }, keeping only allowed values. */
export function parseReply(text) {
  const raw = String(text ?? '');
  const obj = findJson(raw);
  const say = clean(obj && typeof obj.say === 'string' ? obj.say : raw, MAX_SAY);
  const face = obj && FACES.includes(obj.face) ? obj.face : 'happy';
  const asked = Array.isArray(obj?.actions) ? obj.actions : obj?.action ? [obj.action] : [];
  const actions = asked.map(normalizeAction).filter(Boolean).slice(0, MAX_ACTIONS);
  const screen = clean(obj?.screen, MAX_SCREEN);
  return { say, face, actions, screen };
}

function actionStep(action) {
  const [name, secs] = action.split(' ');
  if (MOVES[name]) {
    const dir = MOVES[name];
    const ms = secs === undefined ? MOVE_DEFAULT_MS[dir]
      : Math.min(MOVE_MAX_MS, Math.max(MOVE_MIN_MS, Math.round(Number(secs) * 1000)));
    const lookahead = dir === 'l' || dir === 'r' ? TURN_LOOKAHEAD_MS : 0;
    const runs = dir === 'r' ? Math.round(ms * RIGHT_TURN_SCALE) : ms;
    return { cmd: { t: 'move', dir, ms, speed: MOVE_SPEED }, waitMs: runs + lookahead + GAP_MS };
  }
  if (name in TRICK_MS) return { cmd: { t: 'trick', name }, waitMs: TRICK_MS[name] + GAP_MS };
  if (LOOKS[name]) return { cmd: { t: 'look', dir: LOOKS[name] }, waitMs: 900 };
  if (LEVELS[name]) return { cmd: { t: 'level', level: LEVELS[name] }, waitMs: 100 };
  if (name === 'stop') return { cmd: { t: 'stop' }, waitMs: 100 };
  if (name === 'power_off') return { cmd: { t: 'poweroff' }, waitMs: 0 };
  if (name === 'pomodoro') return { cmd: { t: 'pomo' }, waitMs: 100 };
  if (name === 'pomodoro_stop') return { cmd: { t: 'pomo_stop' }, waitMs: 100 };
  return null;
}

const HOT_TICK_MS = 600;
const HOT_MIN_MS = 6000;
const HOT_SPREAD_MS = 9000;

/** Hot potato: the screen ticks (no wheels: she is in someone's hands), then burns. */
function hotPotato(lang, rnd) {
  const pt = String(lang ?? '').startsWith('pt');
  const ticks = Math.round((HOT_MIN_MS + Math.floor(rnd() * HOT_SPREAD_MS)) / HOT_TICK_MS);
  const steps = [];
  for (let i = 0; i < ticks; i++) {
    steps.push({ cmd: { t: 'msg', text: i % 2 ? 'TAC' : 'TIC', secs: 2 }, waitMs: HOT_TICK_MS });
  }
  steps.push({ cmd: { t: 'face', expr: 'surprised', secs: 6 }, waitMs: 0 });
  steps.push({ cmd: { t: 'msg', text: pt ? 'QUEIMOU!' : 'BURNED!', secs: 5 }, waitMs: 0, say: pt ? 'Queimou!' : 'Burned!' });
  return steps;
}

const RPS_WORDS = { pt: ['pedra', 'papel', 'tesoura'], en: ['rock', 'paper', 'scissors'] };

/** Plays the games the model asked for: rock-paper-scissors is drawn here, fairly. */
export function resolveGames(reply, lang, rnd = Math.random) {
  const pt = String(lang ?? '').startsWith('pt');
  const rps = reply.actions.find((a) => a.startsWith('rps '));
  if (!rps) return { ...reply, lang };
  const human = RPS.indexOf(rps.slice(4));
  const mine = Math.min(2, Math.floor(rnd() * 3));
  const outcome = (mine - human + 3) % 3; // 0 tie, 1 she wins, 2 human wins
  const word = (pt ? RPS_WORDS.pt : RPS_WORDS.en)[mine];
  const result = pt ? ['Empate!', 'Eu ganhei!', 'Você ganhou!'][outcome] : ["It's a tie!", 'I win!', 'You win!'][outcome];
  const said = pt ? `Eu tirei ${word}. ${result}` : `I got ${word}. ${result}`;
  return {
    ...reply,
    lang,
    say: `${reply.say} ${said}`.trim(),
    screen: word.toUpperCase(),
    actions: reply.actions.filter((a) => !a.startsWith('rps ')),
  };
}

/** Parsed reply -> relay commands in order, each with how long to wait before the next. */
export function replyCommands(reply, rnd = Math.random) {
  const steps = [];
  if (reply.face && reply.face !== 'neutral') {
    steps.push({ cmd: { t: 'face', expr: reply.face, secs: FACE_SECS }, waitMs: 0 });
  }
  if (reply.screen) steps.push({ cmd: { t: 'msg', text: reply.screen, secs: SCREEN_SECS }, waitMs: 0 });
  // Powering off skips the wheels (no time to finish) and always goes last.
  const off = reply.actions?.includes('power_off');
  for (const a of reply.actions ?? []) {
    if (a === 'hot_potato') {
      steps.push(...hotPotato(reply.lang, rnd));
      continue;
    }
    const step = a === 'power_off' ? null : actionStep(a);
    if (!step || (off && (step.cmd.t === 'trick' || step.cmd.t === 'move'))) continue;
    steps.push(step);
  }
  if (off) steps.push(actionStep('power_off'));
  return steps;
}

const isFree = (m) => m.id.endsWith(':free') || m.id === 'openrouter/free';

/** OpenRouter /models response -> free model ids, preferred first. */
export function freeModels(json) {
  const list = Array.isArray(json?.data) ? json.data : [];
  const ids = list
    .filter((m) => m && typeof m.id === 'string' && isFree(m) && (m.context_length ?? MIN_CONTEXT) >= MIN_CONTEXT)
    .map((m) => m.id);
  const preferred = PREFERRED.filter((id) => ids.includes(id));
  return [...preferred, ...ids.filter((id) => !preferred.includes(id))];
}

/** How long to wait after a command: the plan's own estimate, or longer if the relay
 *  reports the robot busy for longer (it replays tricks for older firmware). */
export function stepWaitMs(waitMs, reply) {
  const busy = reply && typeof reply.busyMs === 'number' ? reply.busyMs + GAP_MS : 0;
  return Math.max(waitMs, busy);
}

// ---- Long memory ----
// The last KEEP_MESSAGES messages go to the model word for word. Past COMPACT_AT,
// the oldest ones are folded into short notes ("compact") that ride in the system prompt.
export const KEEP_MESSAGES = 40;
export const COMPACT_AT = 60;
export const MEMORY_MAX = 1500;

/** history -> { old, keep } to fold, or null while it still fits. */
export function planCompact(history) {
  if (history.length <= COMPACT_AT) return null;
  let cut = history.length - KEEP_MESSAGES;
  while (cut < history.length && history[cut].role !== 'user') cut++;
  return { old: history.slice(0, cut), keep: history.slice(cut) };
}

function spoken(m) {
  if (m.role !== 'assistant') return m.content;
  try {
    return JSON.parse(m.content).say ?? m.content;
  } catch {
    return m.content;
  }
}

/** Messages asking the model to merge old turns into the memory notes. */
export function compactMessages(memory, old) {
  const talk = old.map((m) => `${m.role === 'user' ? 'Human' : 'Aurora'}: ${spoken(m)}`).join('\n');
  return [
    {
      role: 'system',
      content: [
        'You keep the long-term memory of Aurora, a little desk robot, about the human she talks to.',
        'Merge the current notes with what matters from the conversation below: names (the human,',
        'family, friends, pets), facts about their life, likes and dislikes, plans, promises,',
        'running jokes, and what Aurora did or agreed to. Drop small talk and anything outdated.',
        `Write plain short sentences in the conversation's language, at most ${MEMORY_MAX} characters.`,
        'Reply with the updated notes only.',
      ].join('\n'),
    },
    { role: 'user', content: `Current notes:\n${memory || '(none yet)'}\n\nConversation:\n${talk}` },
  ];
}
