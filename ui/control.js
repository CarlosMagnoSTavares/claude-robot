'use strict';
(() => {
  const RELAY = document.body.dataset.mode === 'relay';
  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = 'robotToken';

  const TRICKS = ['dance', 'wiggle', 'party', 'spin', 'nod', 'shake', 'look_around', 'yawn', 'rest'];
  const FACES = ['neutral', 'happy', 'sad', 'angry', 'tired', 'surprised', 'curious',
    'confused', 'thinking', 'love', 'question', 'sleepy'];
  const LEVELS = ['quiet', 'normal', 'party'];

  const label = (s) => s.replace('_', ' ').replace(/^./, (c) => c.toUpperCase());

  let toastTimer = 0;
  function toast(text) {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  function headers() {
    const h = { 'Content-Type': 'application/json' };
    if (RELAY) h.Authorization = 'Bearer ' + (localStorage.getItem(TOKEN_KEY) || '');
    return h;
  }

  async function send(cmd, quiet) {
    try {
      const res = await fetch(RELAY ? '/api/cmd' : '/cmd', {
        method: 'POST', headers: headers(), body: JSON.stringify(cmd),
      });
      if (res.status === 401) { showLogin(); return null; }
      const data = await res.json();
      if (!data.ok && !quiet) toast(data.error || 'failed');
      return data;
    } catch (e) {
      if (!quiet) toast('no connection');
      return null;
    }
  }

  // ASCII only: the OLED font has no accents.
  // Same rules as relay/src/commands.ts toAscii.
  const PUNCT = { '‘': "'", '’': "'", '‚': "'", '“': '"', '”': '"', '„': '"',
    '–': '-', '—': '-', '−': '-', 'ß': 'ss', '«': '"', '»': '"' };
  function toAscii(s) {
    return s.replace(/\s+/g, ' ').normalize('NFKD').replace(/\p{M}/gu, '')
      .replace(/[‘’‚“”„–—−ß«»]/g, (c) => PUNCT[c])
      .replace(/[^\x20-\x7e]/g, '').replace(/ +/g, ' ').trim();
  }

  function wrap(text, width, maxLines) {
    const lines = [];
    let line = '';
    for (let word of text.split(' ')) {
      while (word.length > width) {
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!word) continue;
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ' ' + word;
      else { lines.push(line); line = word; }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      const cut = lines.slice(0, maxLines);
      cut[maxLines - 1] = cut[maxLines - 1].slice(0, width - 3) + '...';
      return cut;
    }
    return lines;
  }

  function messageCmd(raw) {
    const text = toAscii(raw);
    if (!text) return null;
    const big = wrap(text, 10, 3);
    if (big.length <= 2 && !text.split(' ').some((w) => w.length > 10)) {
      return { t: 'msg', lines: big, big: true, secs: 8 };
    }
    return { t: 'msg', lines: wrap(text, 21, 3), big: false, secs: 8 };
  }

  function fillGrid(id, items, toCmd) {
    const grid = $(id);
    for (const item of items) {
      const b = document.createElement('button');
      b.textContent = label(item);
      b.dataset.value = item;
      b.addEventListener('click', () => send(toCmd(item)).then(refreshSoon));
      grid.appendChild(b);
    }
  }

  // ---- Drive pad: hold to move, release to stop ----
  let holdTimer = 0;
  function startMove(dir) {
    const speed = Number($('speed').value);
    const go = () => send({ t: 'move', dir, ms: 3000, speed }, true);
    go();
    clearInterval(holdTimer);
    holdTimer = setInterval(go, 2500);
  }
  function stopMove() {
    if (!holdTimer) return;
    clearInterval(holdTimer);
    holdTimer = 0;
    send({ t: 'stop' }, true);
  }
  for (const b of document.querySelectorAll('.dir')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); startMove(b.dataset.dir); });
    b.addEventListener('pointerup', stopMove);
    b.addEventListener('pointercancel', stopMove);
    b.addEventListener('lostpointercapture', stopMove);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  // A release can be missed when the tab or window loses focus: never keep driving.
  window.addEventListener('blur', stopMove);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMove(); });
  $('speed').addEventListener('input', () => { $('speedVal').textContent = $('speed').value + '%'; });

  for (const b of document.querySelectorAll('[data-cmd]')) {
    b.addEventListener('click', () => send(JSON.parse(b.dataset.cmd)));
  }

  fillGrid('tricks', TRICKS, (name) => ({ t: 'trick', name }));
  fillGrid('faces', FACES, (expr) => ({ t: 'face', expr, secs: 0 }));
  fillGrid('levels', LEVELS, (level) => ({ t: 'level', level }));

  $('msgShow').addEventListener('click', () => {
    const cmd = messageCmd($('msgText').value);
    if (cmd) send(cmd);
  });
  $('attnOn').addEventListener('click', () => send({ t: 'attn', text: toAscii($('attnText').value).slice(0, 21) }));

  // ---- Wi-Fi networks ----
  async function loadNets() {
    const data = await send({ t: 'wifi_list' }, true);
    const ul = $('nets');
    ul.textContent = '';
    if (!data || !data.ok) return;
    for (const n of data.nets) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = n.ssid;
      if (n.ssid === data.current) {
        const tag = document.createElement('b');
        tag.textContent = 'connected';
        name.appendChild(tag);
      }
      const rm = document.createElement('button');
      rm.textContent = 'Remove';
      rm.addEventListener('click', async () => {
        const r = await send({ t: 'wifi_remove', ssid: n.ssid });
        if (r && r.ok) { toast('Removed'); loadNets(); }
      });
      li.append(name, rm);
      ul.appendChild(li);
    }
  }
  $('netAdd').addEventListener('click', async () => {
    const ssid = $('netSsid').value.trim();
    const pass = $('netPass').value;
    const r = await send({ t: 'wifi_add', ssid, pass });
    if (r && r.ok) { toast('Saved'); $('netPass').value = ''; $('netSsid').value = ''; loadNets(); }
  });
  $('reboot').addEventListener('click', () => send({ t: 'reboot' }).then(() => toast('Rebooting...')));

  // ---- Status ----
  async function refresh() {
    let st = null;
    if (RELAY) {
      try {
        const res = await fetch('/api/status', { headers: headers() });
        if (res.status === 401) { showLogin(); return; }
        st = await res.json();
      } catch (e) { st = null; }
    } else {
      st = await send({ t: 'status' }, true);
      if (st) st.online = true;
    }
    const el = $('status');
    if (!st || !st.online) {
      el.textContent = RELAY ? 'robot offline' : 'no connection';
      el.className = 'status off';
      return;
    }
    el.className = 'status on';
    const where = st.ssid ? `online · ${st.ssid} · ${st.rssi} dBm` : 'online · hotspot';
    const when = st.time ? ` · ${st.time} ${st.routine}` : '';
    const mins = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const pomo = st.pomo ? ` · ${st.pomo} ${mins(st.pomo_left || 0)}` : '';
    const here = st.here === undefined ? '' : st.here ? ' · you are here' : ' · nobody near';
    el.textContent = where + when + pomo + here + (st.held ? ' · picked up!' : '');
    for (const b of $('levels').children) b.classList.toggle('active', b.dataset.value === st.level);
  }
  let refreshTimer = 0;
  function refreshSoon() { clearTimeout(refreshTimer); refreshTimer = setTimeout(refresh, 400); }

  function showLogin() {
    $('login').classList.remove('hidden');
    $('app').classList.add('hidden');
  }
  $('saveToken').addEventListener('click', () => {
    localStorage.setItem(TOKEN_KEY, $('token').value.trim());
    $('token').value = '';
    $('login').classList.add('hidden');
    $('app').classList.remove('hidden');
    refresh();
    loadNets();
    showConnect();
    showOnlineCards();
  });

  // One-line Claude Code setup. Same quoting works in PowerShell, cmd and bash:
  // double quotes outside, single quotes inside, and no $ ! ` characters.
  function nodeRun(args) {
    const loader = "fetch('" + location.origin + "/connect.mjs').then(r=>r.text())" +
      ".then(s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64')))";
    return 'node -e "' + loader + '" -- ' + args;
  }
  function showConnect() {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    if (!RELAY || !/^[A-Za-z0-9_-]{20,}$/.test(token)) return;
    $('connect-cmd').textContent = nodeRun('--url ' + location.origin + ' --token ' + token);
    $('disconnect-cmd').textContent = nodeRun('--uninstall');
    $('connectCard').classList.remove('hidden');
  }
  $('copyConnect').addEventListener('click', () => {
    navigator.clipboard.writeText($('connect-cmd').textContent).then(
      () => { $('copyConnect').textContent = 'Copied!'; setTimeout(() => { $('copyConnect').textContent = 'Copy command'; }, 1500); },
      () => { window.getSelection().selectAllChildren($('connect-cmd')); });
  });

  // ---- Calendar (online page only). The link is a secret: sent once, never shown again. ----
  async function calendarApi(method, body) {
    try {
      const res = await fetch('/api/calendar', {
        method, headers: headers(), body: body ? JSON.stringify(body) : undefined,
      });
      return await res.json();
    } catch (e) {
      return null;
    }
  }
  function showCalendar(data) {
    const el = $('calState');
    if (!data) { el.textContent = 'no connection'; return; }
    if (!data.set) { el.textContent = data.error || 'No calendar yet.'; return; }
    if (data.error) { el.textContent = 'Saved, but: ' + data.error; return; }
    if (!data.next) { el.textContent = 'Saved. Nothing in the next 36 hours.'; return; }
    const at = new Date(data.next.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    el.textContent = 'Next: ' + data.next.title + ' · ' + at;
  }
  $('calSave').addEventListener('click', async () => {
    const url = $('calUrl').value.trim();
    if (!url) return;
    $('calState').textContent = 'Checking...';
    const data = await calendarApi('POST', { url });
    $('calUrl').value = '';
    showCalendar(data);
  });
  $('calRemove').addEventListener('click', async () => showCalendar(await calendarApi('DELETE')));
  function showOnlineCards() {
    if (!RELAY || !localStorage.getItem(TOKEN_KEY)) return;
    $('calendarCard').classList.remove('hidden');
    $('eyesCard').classList.remove('hidden');
    calendarApi('GET').then(showCalendar);
  }

  // Offline the robot has no clock: the phone's time starts its daily routine.
  if (!RELAY) send({ t: 'time', epoch: Math.floor(Date.now() / 1000) }, true);

  if (RELAY && !localStorage.getItem(TOKEN_KEY)) showLogin();
  showConnect();
  showOnlineCards();
  refresh();
  loadNets();
  setInterval(refresh, 3000);
})();
