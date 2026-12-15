// Voice mode for the online page: phone mic -> speech recognition -> OpenRouter
// free model -> robot face/trick via /api/cmd + robot-voice speech on the phone.
// The OpenRouter key stays in this browser and is sent only to openrouter.ai.
// Optional ElevenLabs key: a natural voice, sent only to api.elevenlabs.io.
import {
  compactMessages, elevenVoices, freeModels, isVoiceId, parseReply, pickVoice, planCompact, replyCommands,
  resolveGames, stepWaitMs, systemPrompt,
} from './voice-core.mjs';

const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'robotToken';
const OR_KEY = 'openrouterKey';
const OR_MODEL = 'openrouterModel';
const VOICE = 'robotVoice';
const OR_API = 'https://openrouter.ai/api/v1';
const EL_KEY = 'elevenlabsKey';
const EL_VOICE = 'elevenlabsVoice';
const EL_API = 'https://api.elevenlabs.io/v1';
const EL_MODEL = 'eleven_multilingual_v2'; // speaks Portuguese and English naturally
const HISTORY_KEY = 'robotVoiceHistory'; // this phone only, like the key
const MEMORY_KEY = 'robotVoiceMemory';
const HELD_POLL_MS = 2000;
const PICKED_UP_NOTE = '[Event, not speech: someone just picked you up off the desk and is holding you in the air. React in character, short.]';
const MAX_TRIES = 4;

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const lang = navigator.language || 'en-US';

let active = false;
let busy = false;
let rec = null;
let models = [];
let audio = null;
let playing = null; // ElevenLabs audio now playing
let elWarned = false;
const history = loadHistory();
let memory = localStorage.getItem(MEMORY_KEY) || '';
let compacting = false;

function loadHistory() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(saved)
      ? saved.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      : [];
  } catch {
    return [];
  }
}

function saveMemory() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
  localStorage.setItem(MEMORY_KEY, memory);
}

// Folds the oldest turns into short notes in the background, so she remembers what matters.
async function compactMemory() {
  const plan = planCompact(history);
  if (!plan || compacting) return;
  compacting = true;
  try {
    const notes = await callModel(compactMessages(memory, plan.old), 500);
    memory = notes.trim();
    history.splice(0, plan.old.length); // only appended to meanwhile
    saveMemory();
  } catch {
    // keep everything; the next turn tries again
  }
  compacting = false;
}

function robot(cmd) {
  return fetch('/api/cmd', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || ''),
    },
    body: JSON.stringify(cmd),
  }).catch(() => null);
}

function setState(text) { $('voiceState').textContent = text; }

function log(who, text) {
  const line = document.createElement('div');
  line.className = 'voice-line ' + who;
  line.textContent = (who === 'me' ? 'You: ' : who === 'bot' ? 'Aurora: ' : '') + text;
  $('voiceLog').prepend(line);
  while ($('voiceLog').childElementCount > 30) $('voiceLog').lastChild.remove();
}

// ---- Robot voice: a few beeps, then high-pitched speech ----
function beeps() {
  if (!audio) return Promise.resolve();
  const t0 = audio.currentTime;
  for (let i = 0; i < 3; i++) {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.value = 600 + Math.random() * 900;
    gain.gain.value = 0.04;
    osc.connect(gain).connect(audio.destination);
    osc.start(t0 + i * 0.09);
    osc.stop(t0 + i * 0.09 + 0.06);
  }
  return new Promise((r) => setTimeout(r, 300));
}

function currentVoice() {
  return pickVoice(speechSynthesis.getVoices(), lang, localStorage.getItem(VOICE));
}

// Voices load asynchronously; list this language's voices, female guess first.
function fillVoices() {
  const base = lang.slice(0, 2).toLowerCase();
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(base));
  const sel = $('orVoice');
  sel.replaceChildren();
  const auto = document.createElement('option');
  auto.value = '';
  const guess = currentVoice();
  auto.textContent = 'Voice: auto' + (guess ? ' (' + guess.name + ')' : '');
  sel.append(auto);
  for (const v of voices) {
    const o = document.createElement('option');
    o.value = v.name;
    o.textContent = 'Voice: ' + v.name;
    sel.append(o);
  }
  sel.value = voices.some((v) => v.name === localStorage.getItem(VOICE)) ? localStorage.getItem(VOICE) : '';
}

// Her mouth exists only in voice mode. The firmware forgets it after 2 min (talk: 15 s),
// so it is refreshed while voice is on and a closed page never leaves it behind.
const MOUTH_REFRESH_MS = 60000;
const TALK_REFRESH_MS = 10000;
let mouthTimer = 0;
let talkTimer = 0;
function mouth(mode) {
  clearInterval(talkTimer);
  talkTimer = 0;
  if (mode === 'talk') talkTimer = setInterval(() => robot({ t: 'mouth', mode: 'talk' }), TALK_REFRESH_MS);
  robot({ t: 'mouth', mode });
}

async function speak(text) {
  if (!text) return;
  await beeps();
  if (active) mouth('talk');
  try {
    await say(text);
  } finally {
    if (active) mouth('on');
  }
}

function ensureAudio() {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
}

async function say(text) {
  if (localStorage.getItem(EL_KEY)) {
    try {
      await sayEleven(text);
      return;
    } catch (e) {
      if (!elWarned) log('err', e.message + ' Using the browser voice.');
      elWarned = true;
    }
  }
  await sayBrowser(text);
}

async function sayEleven(text) {
  const chosen = localStorage.getItem(EL_VOICE) || '';
  const voice = isVoiceId(chosen) ? chosen : $('elVoice').value;
  if (!isVoiceId(voice)) throw new Error('No ElevenLabs voice.');
  const res = await fetch(EL_API + '/text-to-speech/' + voice + '?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': localStorage.getItem(EL_KEY) || '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: EL_MODEL }),
  }).catch(() => null);
  if (!res) throw new Error('ElevenLabs unreachable.');
  if (res.status === 401) throw new Error('ElevenLabs rejected the key (or no credits left).');
  if (!res.ok) throw new Error('ElevenLabs error ' + res.status + '.');
  ensureAudio();
  const buffer = await audio.decodeAudioData(await res.arrayBuffer());
  await new Promise((resolve) => {
    const src = audio.createBufferSource();
    src.buffer = buffer;
    src.connect(audio.destination);
    const guard = setTimeout(resolve, buffer.duration * 1000 + 2000);
    src.onended = () => { clearTimeout(guard); resolve(); };
    playing = src;
    src.start();
  });
  playing = null;
}

function stopEleven() {
  if (playing) playing.stop();
  playing = null;
}

// The ElevenLabs picker shows only with a saved key: the account's voices, or premade ones.
async function fillElevenVoices() {
  const key = localStorage.getItem(EL_KEY);
  const sel = $('elVoice');
  sel.classList.toggle('hidden', !key);
  $('orVoice').classList.toggle('hidden', !!key);
  if (!key) return;
  let data = null;
  try {
    const res = await fetch(EL_API + '/voices', { headers: { 'xi-api-key': key } });
    if (res.ok) data = await res.json();
  } catch {
    // premade voices below
  }
  sel.replaceChildren();
  for (const v of elevenVoices(data)) {
    const o = document.createElement('option');
    o.value = v.id;
    o.textContent = 'ElevenLabs voice: ' + v.name;
    sel.append(o);
  }
  const saved = localStorage.getItem(EL_VOICE);
  if ([...sel.options].some((o) => o.value === saved)) sel.value = saved;
}

function saveElevenKey() {
  const key = $('elKey').value.trim();
  if (!key) return;
  localStorage.setItem(EL_KEY, key);
  elWarned = false;
  $('elKey').value = '';
  $('elKey').placeholder = 'ElevenLabs key saved in this browser';
  fillElevenVoices();
}

function sayBrowser(text) {
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const v = currentVoice();
    if (v) u.voice = v;
    u.pitch = 1.9;
    u.rate = 1.12;
    // Some mobile browsers never fire onend: never hang the conversation on it.
    const guard = setTimeout(resolve, 3000 + text.length * 110);
    u.onend = u.onerror = () => { clearTimeout(guard); resolve(); };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

// ---- OpenRouter ----
async function loadModels() {
  try {
    const res = await fetch(OR_API + '/models');
    models = freeModels(await res.json());
  } catch {
    models = [];
  }
  const sel = $('orModel');
  sel.replaceChildren();
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = models.length ? 'Auto (best free model)' : 'Auto (could not list models)';
  sel.append(auto);
  for (const id of models) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = id;
    sel.append(o);
  }
  sel.value = models.includes(localStorage.getItem(OR_MODEL)) ? localStorage.getItem(OR_MODEL) : '';
}

function candidates() {
  const chosen = $('orModel').value;
  const list = chosen ? [chosen, ...models.filter((m) => m !== chosen)] : models;
  return list.slice(0, MAX_TRIES);
}

function askModel(text) {
  return callModel([{ role: 'system', content: systemPrompt(lang, memory) }, ...history, { role: 'user', content: text }], 220);
}

async function callModel(messages, maxTokens) {
  const key = localStorage.getItem(OR_KEY) || '';
  const tries = candidates();
  if (!tries.length) throw new Error('No free OpenRouter model available right now.');
  for (const model of tries) {
    let res;
    try {
      res = await fetch(OR_API + '/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + key,
          'Content-Type': 'application/json',
          'HTTP-Referer': location.origin,
          'X-Title': 'Claude Robot',
        },
        body: JSON.stringify({ model, messages, temperature: 0.9, max_tokens: maxTokens }),
      });
    } catch {
      continue;
    }
    if (res.status === 401) throw new Error('OpenRouter rejected the key.');
    if (!res.ok) continue; // rate limited (429) or model gone: try the next free model
    const data = await res.json().catch(() => null);
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === 'string' && content.trim()) return content;
  }
  throw new Error('Free models are busy. Try again in a moment.');
}

// Runs the reply's commands one after another, each after the previous motion ends.
// A newer reply cancels the rest of an older sequence.
let sequence = 0;
async function perform(steps) {
  const mine = ++sequence;
  for (const { cmd, waitMs, say } of steps) {
    if (mine !== sequence) return;
    if (say) speak(say);
    const res = await robot(cmd);
    const reply = res && res.ok ? await res.json().catch(() => null) : null;
    const wait = stepWaitMs(waitMs, reply);
    if (wait) await new Promise((r) => setTimeout(r, wait));
  }
}

// ---- Conversation loop ----
async function handle(text, isEvent = false) {
  busy = true;
  log(isEvent ? 'evt' : 'me', isEvent ? '(picked up!)' : text);
  setState('Thinking...');
  robot({ t: 'event', e: 'working' });
  try {
    const reply = resolveGames(parseReply(await askModel(text)), lang);
    history.push({ role: 'user', content: text }, { role: 'assistant', content: JSON.stringify(reply) });
    saveMemory();
    compactMemory();
    await robot({ t: 'event', e: 'idle' });
    const acting = perform(replyCommands(reply)); // moves while it talks
    log('bot', reply.say + (reply.actions.length ? '  [' + reply.actions.join(', ') + ']' : ''));
    setState('Speaking...');
    await speak(reply.say);
    await acting; // listen again only after the robot finished moving
  } catch (e) {
    robot({ t: 'event', e: 'idle' });
    robot({ t: 'face', expr: 'confused', secs: 3 });
    log('err', e.message);
    if (/key/.test(e.message)) stop();
  }
  busy = false;
  if (active) listen();
}

function listen() {
  if (!active || busy) return;
  let heard = '';
  rec = new Recognition();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.onresult = (ev) => {
    const r = ev.results[ev.results.length - 1];
    heard = r[0].transcript.trim();
    setState((r.isFinal ? '' : '... ') + heard);
  };
  rec.onerror = (ev) => {
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      log('err', 'Microphone blocked. Allow it for this site and try again.');
      stop();
    }
  };
  rec.onend = () => {
    rec = null;
    if (!active) return;
    if (heard) handle(heard);
    else listen(); // silence: keep listening
  };
  setState('Listening... talk to the robot');
  rec.start();
}

// Being picked up (MPU-6050 on the robot) starts a turn on its own.
let heldTimer = 0;
let wasHeld = false;
async function watchHeld() {
  try {
    const res = await fetch('/api/status', {
      headers: { Authorization: 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '') },
    });
    const held = (await res.json()).held === true;
    if (held && !wasHeld && active && !busy) {
      if (rec) rec.abort();
      handle(PICKED_UP_NOTE, true);
    }
    wasHeld = held;
  } catch {
    // status is best effort
  }
}

function start() {
  const key = $('orKey').value.trim() || localStorage.getItem(OR_KEY) || '';
  if (!key) { log('err', 'Paste your OpenRouter key first.'); return; }
  localStorage.setItem(OR_KEY, key);
  $('orKey').value = '';
  $('orKey').placeholder = 'Key saved in this browser';
  saveElevenKey();
  // Audio and speech must be unlocked inside the click on mobile browsers.
  ensureAudio();
  speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  active = true;
  $('voiceBtn').textContent = 'Stop voice';
  robot({ t: 'face', expr: 'happy', secs: 2 });
  mouth('on');
  clearInterval(mouthTimer);
  mouthTimer = setInterval(() => { if (!talkTimer) robot({ t: 'mouth', mode: 'on' }); }, MOUTH_REFRESH_MS);
  clearInterval(heldTimer);
  heldTimer = setInterval(watchHeld, HELD_POLL_MS);
  listen();
}

function stop() {
  active = false;
  sequence++; // cancels any queued robot actions
  clearInterval(heldTimer);
  clearInterval(mouthTimer);
  mouth('off');
  if (rec) rec.abort();
  speechSynthesis.cancel();
  stopEleven();
  $('voiceBtn').textContent = 'Start voice';
  setState('Voice off');
}

function init() {
  $('voiceCard').classList.remove('hidden');
  if (!Recognition || !window.speechSynthesis) {
    setState('This browser cannot do speech. Use Chrome (Android/desktop) or Safari (iPhone).');
    $('voiceBtn').disabled = true;
    return;
  }
  if (localStorage.getItem(OR_KEY)) $('orKey').placeholder = 'Key saved in this browser';
  $('orModel').addEventListener('change', () => localStorage.setItem(OR_MODEL, $('orModel').value));
  $('voiceBtn').addEventListener('click', () => (active ? stop() : start()));
  if (localStorage.getItem(EL_KEY)) $('elKey').placeholder = 'ElevenLabs key saved in this browser';
  $('forgetKey').addEventListener('click', () => {
    localStorage.removeItem(OR_KEY);
    localStorage.removeItem(EL_KEY);
    $('orKey').placeholder = 'OpenRouter API key (sk-or-...)';
    $('elKey').placeholder = 'ElevenLabs API key (optional: natural voice)';
    stop();
    fillElevenVoices();
  });
  $('elKey').addEventListener('change', saveElevenKey);
  $('elVoice').addEventListener('change', () => {
    localStorage.setItem(EL_VOICE, $('elVoice').value);
    ensureAudio(); // inside the tap, so the preview can play on phones
    if (!active) speak(lang.startsWith('pt') ? 'Oi, eu sou a Aurora!' : "Hi, I'm Aurora!");
  });
  fillElevenVoices();
  $('forgetMemory').addEventListener('click', () => {
    history.length = 0;
    memory = '';
    saveMemory();
    log('evt', '(memory cleared)');
  });
  speechSynthesis.addEventListener('voiceschanged', fillVoices);
  fillVoices();
  $('orVoice').addEventListener('change', () => {
    localStorage.setItem(VOICE, $('orVoice').value);
    if (!active) speak(lang.startsWith('pt') ? 'Oi, eu sou a Aurora!' : "Hi, I'm Aurora!");
  });
  loadModels();
  setState('Voice off');
}

if (document.body.dataset.mode === 'relay') init();
