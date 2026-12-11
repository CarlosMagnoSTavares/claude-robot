// Voice mode: pure logic shared by the browser (ui/voice.mjs) and tests.
// The phone does speech in/out; an OpenRouter free model writes the reply as JSON;
// this module turns that reply into safe robot commands.

export const FACES = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'curious',
  'confused', 'love', 'tired', 'sleepy', 'question'];

// No "rest" (closes the eyes) and no long moves: it lives on a desk.
export const ACTIONS = ['none', 'dance', 'wiggle', 'party', 'spin', 'nod', 'shake',
  'look_around', 'yawn', 'forward', 'back', 'left', 'right'];

const MOVES = { forward: 'f', back: 'b', left: 'l', right: 'r' };
const MOVE_MS = 400;
const MOVE_SPEED = 60;
const MAX_SAY = 400;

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

export function systemPrompt(lang) {
  return [
    'You are a tiny desk robot: two little wheels, a 0.96-inch screen with big expressive eyes,',
    'and a battery you are very proud of. You are the physical body of Claude, an AI.',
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
    'Answer ONLY with one JSON object, nothing else:',
    '{"say": "<what you say>", "face": "<face>", "action": "<action>"}',
    `face is one of: ${FACES.join(', ')}.`,
    `action is one of: ${ACTIONS.join(', ')}.`,
    'Pick the face and action that fit your reply; "none" is fine and common. Moves are tiny.',
  ].join('\n');
}

function cleanSay(s) {
  return String(s)
    .replace(/[*_`#~>]/g, '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SAY);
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

/** Model text -> { say, face, action }, always with allowed face/action values. */
export function parseReply(text) {
  const raw = String(text ?? '');
  const obj = findJson(raw);
  const say = cleanSay(obj && typeof obj.say === 'string' ? obj.say : raw);
  const face = obj && FACES.includes(obj.face) ? obj.face : 'happy';
  const action = obj && ACTIONS.includes(obj.action) ? obj.action : 'none';
  return { say, face, action };
}

/** Action name -> relay commands (empty for none or anything unknown). */
export function actionCommands(action) {
  if (MOVES[action]) return [{ t: 'move', dir: MOVES[action], ms: MOVE_MS, speed: MOVE_SPEED }];
  if (action !== 'none' && ACTIONS.includes(action)) return [{ t: 'trick', name: action }];
  return [];
}

// Only explicitly free models: some zero-priced ids are billed per image/audio instead.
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
