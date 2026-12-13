/* Jarvis: the controls, the voice picker, and the start up. */
/* ---------------- controls ---------------- */

function pressToTalk() {
  primeAudio();
  if (state.mode === 'push') {
    stopRecognition(false);
    endPush();
    setOrb('idle');
    return;
  }
  var check = Speech.micCheck();
  if (!check.ok) {
    setMicLine(check.reason, true);
    addEntry('sys', check.reason);
    plainHeard(check.reason);
    return;
  }
  if (state.listenOn) {
    el.listenToggle.checked = false;
    state.listenOn = false;
    stopRecognition(true);
  }
  Speech.stop();
  startPushMode();
}

el.composer.addEventListener('submit', function (e) {
  e.preventDefault();
  primeAudio();
  submit(el.input.value, false);
  el.input.focus();
});

el.talkBtn.addEventListener('click', pressToTalk);

el.stopBtn.addEventListener('click', function () {
  Speech.stop();
  setOrb(state.listenOn ? 'listening' : 'idle');
});

el.listenToggle.addEventListener('change', function () {
  primeAudio();
  if (el.listenToggle.checked) {
    state.listenOn = true;
    if (state.mode === 'push') { stopRecognition(true); endPush(); }
    addEntry('sys', 'Listen mode on. I act only when a sentence has “jarvis” in it.');
    startListenMode();
  } else {
    state.listenOn = false;
    stopRecognition(true);
    state.mode = null;
    setOrb('idle');
    plainHeard('Listen mode off. Press J to talk, or type below.');
    addEntry('sys', 'Listen mode off.');
  }
});

el.aiToggle.addEventListener('change', function () {
  state.aiOn = el.aiToggle.checked;
  updateModeLine();
  savePrefs();
  addEntry('sys', state.aiOn
    ? 'AI brain on. Questions that are not jobs go to a free public AI. That needs the internet.'
    : 'AI brain off. Jobs only, and nothing leaves this page.');
});

el.muteBtn.addEventListener('click', function () {
  state.muted = !state.muted;
  Speech.setMuted(state.muted);
  el.muteBtn.textContent = 'Mute: ' + (state.muted ? 'on' : 'off');
  el.muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
  savePrefs();
});

el.rate.addEventListener('input', function () {
  state.rate = parseFloat(el.rate.value) || 1;
  Speech.setRate(state.rate);
  el.rateOut.textContent = state.rate.toFixed(2).replace(/0$/, '') + '×';
  savePrefs();
});

el.voiceSel.addEventListener('change', function () {
  state.voiceName = el.voiceSel.value;
  Speech.setVoiceByName(state.voiceName);
  savePrefs();
  var v = el.voiceSel.options[el.voiceSel.selectedIndex];
  if (v) addEntry('sys', 'Voice set to ' + v.textContent + '.');
});

el.micTestBtn.addEventListener('click', function () {
  primeAudio();
  runMicTest();
});

function runMicTest() {
  var check = Speech.micCheck();
  if (!check.ok) {
    setMicLine(check.reason, true);
    addEntry('sys', 'Mic test: ' + check.reason);
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setMicLine('This browser cannot open the microphone. Type below.', true);
    addEntry('sys', 'Mic test: this browser cannot open the microphone.');
    return;
  }
  setMicLine('Mic test: waiting for permission…', false);
  navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    var ctx2 = new Ctx();
    var src = ctx2.createMediaStreamSource(stream);
    var analyser = ctx2.createAnalyser();
    analyser.fftSize = 1024;
    src.connect(analyser);
    var data = new Uint8Array(analyser.fftSize);
    var peak = 0;
    var start = Date.now();
    var iv = setInterval(function () {
      analyser.getByteTimeDomainData(data);
      for (var i = 0; i < data.length; i++) {
        var v = Math.abs(data[i] - 128);
        if (v > peak) peak = v;
      }
      if (Date.now() - start > 3000) {
        clearInterval(iv);
        try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
        try { ctx2.close(); } catch (e) { /* ignore */ }
        var heard = peak > 8;
        if (heard) {
          setMicLine('Microphone: works. I heard sound.', false);
          addEntry('sys', 'Mic test passed: ' + (Speech.sttSupported ? 'the mic works. Now try the talk button.' : 'the mic works, but this browser has no speech input.'));
        } else {
          setMicLine('Microphone: open, but I heard no sound. Check the input device.', true);
          addEntry('sys', 'Mic test: the mic opened but I heard no sound. Check the input device in Chrome settings.');
        }
      }
    }, 100);
  }).catch(function (err) {
    var name = err && err.name ? err.name : 'error';
    var reason = name === 'NotAllowedError' ? 'The microphone is blocked. Click the mic icon in the address bar and allow it.'
      : name === 'NotFoundError' ? 'No microphone was found on this computer.'
      : 'The microphone did not open (' + name + ').';
    setMicLine('Microphone: ' + reason, true);
    addEntry('sys', 'Mic test: ' + reason + ' You can type below.');
  });
}

document.addEventListener('keydown', function (e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  var tag = (document.activeElement && document.activeElement.tagName) || '';
  var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  if (!typing && (e.key === 'j' || e.key === 'J')) {
    e.preventDefault();
    pressToTalk();
  }
  if (e.key === 'Escape') {
    Speech.stop();
    if (state.mode) { stopAllListening(); setOrb('idle'); }
  }
});

document.addEventListener('pointerdown', primeAudio, { once: false });

/* ---------------- voice list ---------------- */

function fillVoices() {
  var list = Speech.getVoices();
  el.voiceSel.innerHTML = '';
  if (!list.length) {
    var o = document.createElement('option');
    o.value = '';
    o.textContent = 'Browser default';
    el.voiceSel.appendChild(o);
    return;
  }
  var english = [], other = [];
  list.forEach(function (v) { (/^en/i.test(v.lang || '') ? english : other).push(v); });
  english.concat(other).forEach(function (v) {
    var opt = document.createElement('option');
    opt.value = v.name;
    opt.textContent = v.name + ' (' + v.lang + ')';
    el.voiceSel.appendChild(opt);
  });
  var pick = state.voiceName;
  if (!pick) {
    var g = english.filter(function (v) { return /google us english/i.test(v.name); })[0];
    pick = g ? g.name : (el.voiceSel.options[0] ? el.voiceSel.options[0].value : '');
    state.voiceName = pick;
  }
  el.voiceSel.value = pick;
  Speech.setVoiceByName(pick);
}

/* ---------------- boot ---------------- */

function boot() {
  loadNotes();
  loadPrefs();

  Speech.setMuted(state.muted);
  Speech.setRate(state.rate);
  Speech.setVoiceByName(state.voiceName);
  el.muteBtn.textContent = 'Mute: ' + (state.muted ? 'on' : 'off');
  el.muteBtn.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
  el.rate.value = String(state.rate);
  el.rateOut.textContent = Number(state.rate).toFixed(2).replace(/0$/, '') + '×';

  el.aiToggle.checked = state.aiOn;
  updateModeLine();

  if (!storageOk) {
    addEntry('sys', 'This browser blocked page storage. Notes will work now, but they may not survive a reload.');
  }

  renderNotes();
  renderTimers();
  micStartupLine();
  fillVoices();
  setTimeout(fillVoices, 600);

  if (!Speech.ttsSupported) {
    addEntry('sys', 'This browser has no speech output. Every answer is written in the transcript.');
  }

  addEntry('jarvis', 'Jarvis is ready. The jobs work with no internet. Press J or the talk button to speak, or type below.', {
    meta: 'Jobs only, AI brain is off. The AI switch is in the settings row.'
  });

  el.input.focus();
}

boot();
