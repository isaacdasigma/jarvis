/* Jarvis: page setup, storage, the transcript, timers and notes. */
'use strict';

var Speech = window.JarvisSpeech;
var Brain = window.JarvisBrain;
var AI = window.JarvisAI;

var PREFS_KEY = 'jarvis.prefs.v1';
var NOTES_KEY = 'jarvis.notes.v1';
var WAKE = 'jarvis';

var el = {
  modeLine: document.getElementById('modeLine'),
  micLine: document.getElementById('micLine'),
  heard: document.getElementById('heard'),
  orb: document.getElementById('orb'),
  transcript: document.getElementById('transcript'),
  composer: document.getElementById('composer'),
  input: document.getElementById('input'),
  askBtn: document.getElementById('askBtn'),
  talkBtn: document.getElementById('talkBtn'),
  stopBtn: document.getElementById('stopBtn'),
  listenToggle: document.getElementById('listenToggle'),
  micTestBtn: document.getElementById('micTestBtn'),
  voiceSel: document.getElementById('voiceSel'),
  rate: document.getElementById('rate'),
  rateOut: document.getElementById('rateOut'),
  muteBtn: document.getElementById('muteBtn'),
  brainSel: document.getElementById('brainSel'),
  forgetChatBtn: document.getElementById('forgetChatBtn'),
  notesList: document.getElementById('noteList'),
  notesEmpty: document.getElementById('notesEmpty'),
  noteCount: document.getElementById('noteCount'),
  timerList: document.getElementById('timerList'),
  timersEmpty: document.getElementById('timersEmpty'),
  alerts: document.getElementById('alerts'),
  alertsEmpty: document.getElementById('alertsEmpty'),
  alertsPanel: document.getElementById('alertsPanel')
};

var state = {
  brain: 'off',
  brainSize: 'small',
  aiOn: false,
  muted: false,
  rate: 1,
  voiceName: '',
  listenOn: false,
  mode: null,
  rec: null,
  stopping: false,
  busy: false,
  timers: [],
  timerSeq: 0,
  titleFlip: null,
  audio: null,
  waitingForVoice: false
};

var notes = [];
var storageOk = true;

/* ---------------- storage ---------------- */

function readJSON(key, fallback) {
  try {
    var s = window.localStorage.getItem(key);
    if (!s) return fallback;
    return JSON.parse(s);
  } catch (e) {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    storageOk = false;
    return false;
  }
}

function loadNotes() {
  var raw = readJSON(NOTES_KEY, []);
  if (!Array.isArray(raw)) raw = [];
  notes = raw.filter(function (n) { return typeof n === 'string' && n.trim(); }).map(function (n) { return n.trim(); });
}

function saveNotes() {
  return writeJSON(NOTES_KEY, notes);
}

function notesAPI() {
  return {
    list: function () { return notes.slice(); },
    add: function (text) {
      var clean = String(text || '').trim();
      if (!clean) return false;
      notes.push(clean);
      var ok = saveNotes();
      renderNotes();
      return ok;
    },
    remove: function (i) {
      if (i < 0 || i >= notes.length) return null;
      var out = notes.splice(i, 1)[0];
      saveNotes();
      renderNotes();
      return out;
    },
    clear: function () {
      notes = [];
      saveNotes();
      renderNotes();
    }
  };
}

function loadPrefs() {
  var p = readJSON(PREFS_KEY, {});
  if (!p || typeof p !== 'object') p = {};
  if (typeof p.brain === 'string' && /^(off|online|local)$/.test(p.brain)) state.brain = p.brain;
  else if (typeof p.aiOn === 'boolean') state.brain = p.aiOn ? 'online' : 'off';
  if (p.brainSize === 'tiny' || p.brainSize === 'small') state.brainSize = p.brainSize;
  state.aiOn = state.brain !== 'off';
  if (typeof p.muted === 'boolean') state.muted = p.muted;
  if (typeof p.rate === 'number') state.rate = p.rate;
  if (typeof p.voiceName === 'string') state.voiceName = p.voiceName;
}

function savePrefs() {
  writeJSON(PREFS_KEY, {
    brain: state.brain,
    brainSize: state.brainSize,
    aiOn: state.aiOn,
    muted: state.muted,
    rate: state.rate,
    voiceName: state.voiceName
  });
}

/* ---------------- transcript ---------------- */

function trimTranscript() {
  while (el.transcript.children.length > 80) {
    el.transcript.removeChild(el.transcript.firstChild);
  }
}

function scrollDown() {
  el.transcript.scrollTop = el.transcript.scrollHeight;
}

function addEntry(role, text, opts) {
  opts = opts || {};
  var wrap = document.createElement('div');
  wrap.className = 'msg ' + role;

  var who = document.createElement('div');
  who.className = 'who';
  who.textContent = role === 'you' ? 'you' : role === 'jarvis' ? 'jarvis' : 'note';

  var bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (opts.lines && opts.lines.length) {
    var box = document.createElement('div');
    box.className = 'lines';
    opts.lines.forEach(function (line) {
      var d = document.createElement('div');
      d.textContent = line;
      box.appendChild(d);
    });
    bubble.appendChild(box);
  } else {
    var p = document.createElement('div');
    p.textContent = text || '';
    bubble.appendChild(p);
  }

  if (opts.meta) {
    var meta = document.createElement('span');
    meta.className = 'meta' + (opts.warn ? ' warn' : '');
    meta.textContent = opts.meta;
    bubble.appendChild(meta);
  }

  if (opts.links && opts.links.length) {
    var links = document.createElement('div');
    links.className = 'links';
    opts.links.forEach(function (l) {
      var a = document.createElement('a');
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = l.label;
      links.appendChild(a);
    });
    bubble.appendChild(links);
  }

  if (opts.tap && opts.tap.length) {
    var taps = document.createElement('div');
    taps.className = 'taprow';
    opts.tap.forEach(function (t) {
      var ta = document.createElement('a');
      ta.href = t.url;
      ta.target = '_blank';
      ta.rel = 'noopener noreferrer';
      ta.className = 'tapOpen';
      ta.textContent = t.label;
      taps.appendChild(ta);
    });
    bubble.appendChild(taps);
  }

  wrap.appendChild(who);
  wrap.appendChild(bubble);
  el.transcript.appendChild(wrap);
  trimTranscript();
  scrollDown();
  return wrap;
}

/* ---------------- orb and heard line ---------------- */

function setOrb(mode) {
  el.orb.setAttribute('data-state', mode);
}

function setHeard(html) {
  el.heard.innerHTML = html;
}

function plainHeard(text) {
  el.heard.textContent = text;
}

/* ---------------- audio for the ring ---------------- */

var audioCtx = null;

function primeAudio() {
  try {
    if (!audioCtx) {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
  } catch (e) { audioCtx = null; }
}

function beep(freq, at, dur) {
  if (!audioCtx) return;
  try {
    var osc = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.22, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  } catch (e) { /* ignore */ }
}

function ring() {
  primeAudio();
  if (!audioCtx) return;
  var now = audioCtx.currentTime;
  for (var i = 0; i < 3; i++) {
    beep(880, now + i * 0.6, 0.2);
    beep(660, now + i * 0.6 + 0.24, 0.2);
  }
}

/* ---------------- timers ---------------- */

function renderTimers() {
  el.timerList.innerHTML = '';
  if (!state.timers.length) {
    el.timersEmpty.hidden = false;
    return;
  }
  el.timersEmpty.hidden = true;
  state.timers.forEach(function (t) {
    var li = document.createElement('li');
    var label = document.createElement('span');
    label.textContent = t.label;
    var sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = t.remainingText;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Cancel';
    btn.addEventListener('click', function () { cancelTimer(t.id); });
    li.appendChild(label);
    li.appendChild(sub);
    li.appendChild(btn);
    el.timerList.appendChild(li);
  });
}

function tickTimers() {
  var now = Date.now();
  var changed = false;
  state.timers.forEach(function (t) {
    var left = t.due - now;
    var text = left <= 0 ? 'Ringing now' : Brain.humanDuration(left) + ' left';
    if (t.remainingText !== text) { t.remainingText = text; changed = true; }
  });
  if (changed) {
    var nodes = el.timerList.querySelectorAll('.sub');
    for (var i = 0; i < state.timers.length && i < nodes.length; i++) {
      nodes[i].textContent = state.timers[i].remainingText;
    }
  }
  var due = state.timers.filter(function (t) { return t.due <= now; });
  if (due.length) {
    due.forEach(function (t) {
      state.timers = state.timers.filter(function (x) { return x.id !== t.id; });
      fireTimer(t);
    });
    renderTimers();
  }
}

setInterval(tickTimers, 1000);
document.addEventListener('visibilitychange', function () {
  if (!document.hidden) tickTimers();
});

function addTimer(spec) {
  state.timerSeq += 1;
  var t = {
    id: 't' + state.timerSeq + '-' + Date.now(),
    due: Date.now() + spec.ms,
    label: spec.label,
    task: spec.task,
    kind: spec.kind,
    remainingText: ''
  };
  // A timed wake up, so a hidden tab still rings near the right time.
  t.wake = setTimeout(function () { tickTimers(); }, Math.max(0, spec.ms) + 60);
  state.timers.push(t);
  renderTimers();
  return t;
}

function cancelTimer(id) {
  var t = state.timers.filter(function (x) { return x.id === id; })[0];
  state.timers = state.timers.filter(function (x) { return x.id !== id; });
  if (t && t.wake) clearTimeout(t.wake);
  renderTimers();
  if (t) addEntry('sys', 'Cancelled: ' + t.label + '.');
}

function cancelAllTimers() {
  var n = state.timers.length;
  state.timers.forEach(function (t) { if (t.wake) clearTimeout(t.wake); });
  state.timers = [];
  renderTimers();
  return n;
}

function flashTitle(text) {
  var base = 'Jarvis';
  var on = false;
  if (state.titleFlip) clearInterval(state.titleFlip);
  state.titleFlip = setInterval(function () {
    document.title = on ? text : base;
    on = !on;
  }, 900);
  var stopIt = function () {
    clearInterval(state.titleFlip);
    state.titleFlip = null;
    document.title = base;
    document.removeEventListener('pointerdown', stopIt);
    document.removeEventListener('keydown', stopIt);
  };
  document.addEventListener('pointerdown', stopIt);
  document.addEventListener('keydown', stopIt);
}

function fireTimer(t) {
  ring();
  var title = t.kind === 'reminder' ? 'Reminder' : 'Timer done';
  var body = t.task || (t.kind === 'reminder' ? 'You asked me to remind you.' : 'Your timer is done.');

  var card = document.createElement('div');
  card.className = 'alert';
  var h = document.createElement('div');
  h.className = 'title';
  h.textContent = title;
  var b = document.createElement('div');
  b.className = 'body';
  b.textContent = body;
  var dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = 'Dismiss';
  dismiss.addEventListener('click', function () {
    card.remove();
    if (!el.alerts.children.length) el.alertsEmpty.hidden = false;
    el.alertsPanel.classList.remove('alarm');
  });
  card.appendChild(h);
  card.appendChild(b);
  card.appendChild(dismiss);
  el.alerts.appendChild(card);
  el.alertsEmpty.hidden = true;
  el.alertsPanel.classList.add('alarm');

  flashTitle(title);

  addEntry('jarvis', title + '. ' + body, { meta: 'Rang at ' + Brain.fmtClock(new Date()) + '.' });
  if (!state.muted) {
    Speech.speak((t.kind === 'reminder' ? 'Reminder. ' : 'Timer done. ') + body);
  }
}

/* ---------------- notes UI ---------------- */

function renderNotes() {
  el.notesList.innerHTML = '';
  el.noteCount.textContent = notes.length ? String(notes.length) : '';
  if (!notes.length) {
    el.notesEmpty.hidden = false;
    return;
  }
  el.notesEmpty.hidden = true;
  notes.forEach(function (n, i) {
    var li = document.createElement('li');
    var span = document.createElement('span');
    span.textContent = n;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Forget';
    btn.title = 'Forget note ' + (i + 1);
    btn.addEventListener('click', function () {
      var gone = notes.splice(i, 1)[0];
      saveNotes();
      renderNotes();
      addEntry('sys', 'Forgot note ' + (i + 1) + ': ' + gone);
    });
    li.appendChild(span);
    li.appendChild(btn);
    el.notesList.appendChild(li);
  });
}
