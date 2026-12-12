// Eyes follow me: webcam -> MediaPipe face detector (runs locally) -> robot "look" commands.
import { START, track } from './eyes-core.mjs';

// Pinned: the CSP of /eyes allows exactly this CDN and the model bucket.
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
const FRAME_MS = 200;
const TOKEN_KEY = 'robotToken';
const MIRROR_KEY = 'robotEyesMirror';

const $ = (id) => document.getElementById(id);
let detector = null;
let stream = null;
let timer = 0;
let state = START;

function setState(text) {
  $('state').textContent = text;
}

function send(cmd) {
  return fetch('/api/cmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '') },
    body: JSON.stringify(cmd),
  }).catch(() => null);
}

async function loadDetector() {
  if (detector) return detector;
  setState('loading face detector...');
  const { FaceDetector, FilesetResolver } = await import(`${MP}/vision_bundle.mjs`);
  const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
  detector = await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: MODEL },
    runningMode: 'VIDEO',
    minDetectionConfidence: 0.6,
  });
  return detector;
}

/** Biggest face's centre, 0..1 in the camera image, or null. */
function biggestFace(result, video) {
  let best = null;
  for (const d of result.detections ?? []) {
    const b = d.boundingBox;
    if (b && (!best || b.width * b.height > best.width * best.height)) best = b;
  }
  if (!best || !video.videoWidth) return null;
  return {
    x: (best.originX + best.width / 2) / video.videoWidth,
    y: (best.originY + best.height / 2) / video.videoHeight,
  };
}

function frame() {
  const video = $('video');
  if (!detector || video.readyState < 2) return;
  const face = biggestFace(detector.detectForVideo(video, performance.now()), video);
  const step = track(state, face, performance.now(), $('mirror').checked);
  state = step.state;
  for (const cmd of step.cmds) send(cmd);
  setState(face ? `tracking · looking ${state.sent ?? '...'}` : 'no face');
}

async function start() {
  if (!localStorage.getItem(TOKEN_KEY)) {
    setState('open the control page once and save your token first');
    return;
  }
  try {
    await loadDetector();
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
    $('video').srcObject = stream;
    await $('video').play();
    state = START;
    clearInterval(timer);
    timer = setInterval(frame, FRAME_MS);
    setState('looking for you...');
  } catch (e) {
    setState('could not start: ' + (e && e.message ? e.message : 'camera or detector unavailable'));
  }
}

function stopTracking() {
  clearInterval(timer);
  timer = 0;
  if (stream) for (const t of stream.getTracks()) t.stop();
  stream = null;
  $('video').srcObject = null;
  send({ t: 'look', dir: 'c' });
  setState('stopped');
}

$('mirror').checked = localStorage.getItem(MIRROR_KEY) === '1';
$('mirror').addEventListener('change', () => localStorage.setItem(MIRROR_KEY, $('mirror').checked ? '1' : '0'));
$('start').addEventListener('click', start);
$('stop').addEventListener('click', stopTracking);
document.addEventListener('visibilitychange', () => { if (document.hidden && timer) stopTracking(); });
