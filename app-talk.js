/* Jarvis: speaking, answering, and the AI request. */
/* ---------------- mode and mic text ---------------- */

function updateModeLine() {
  var b = state.brain || 'off';
  el.modeLine.textContent = b === 'local' ? 'ai brain: on this computer, ' + (state.brainSize === 'tiny' ? 'tiny' : 'super small')
    : b === 'online' ? 'ai brain: online (free service)'
    : 'jobs only, ai brain is off';
  el.modeLine.classList.toggle('ai', b !== 'off');
}

function setMicLine(text, bad) {
  el.micLine.textContent = text;
  el.micLine.classList.toggle('bad', !!bad);
}

function micStartupLine() {
  var check = Speech.micCheck();
  if (check.ok) {
    setMicLine('Microphone: voice input is on. Press J or the talk button.', false);
  } else {
    setMicLine(check.reason, true);
  }
}

/* ---------------- speaking guard ---------------- */

function speakNow(text) {
  if (state.muted) { setOrb('idle'); return; }
  if (state.listenOn) {
    // Do not let the mic hear Jarvis.
    stopRecognition(true);
    state.waitingForVoice = true;
  }
  setOrb('speaking');
  Speech.speak(text, function () {
    if (state.waitingForVoice && state.listenOn) {
      state.waitingForVoice = false;
      setTimeout(function () { if (state.listenOn) startListenMode(); }, 350);
    }
    if (!state.busy) {
      setOrb(state.listenOn && state.mode === 'listen' ? 'listening' : 'idle');
    }
  });
}

Speech.onChange(function (s) {
  el.stopBtn.hidden = !s.speaking;
});

/* ---------------- answering ---------------- */

function applyResult(result, sourceText, fromVoice) {
  if (!result) return;

  if (result.action === 'wake') {
    addEntry('jarvis', result.text, { meta: result.meta || 'Wake phrase heard.' });
    speakNow(result.text);
    state.awaitingUntil = Date.now() + 12000;
    if (state.listenOn && state.mode !== 'listen') startListenMode();
    plainHeard(state.listenOn
      ? 'Awake. Say your next thing in the next 12 seconds.'
      : 'Ready. Press J to talk, or type below.');
    return;
  }

  if (result.action === 'stop') {
    Speech.stop();
    stopAllListening();
    setOrb('idle');
    addEntry('jarvis', 'Stopped.');
    plainHeard('Stopped. Press J to talk, or type below.');
    return;
  }

  if (result.action === 'cancelTimers') {
    var n = cancelAllTimers();
    var msg = n ? 'Cleared ' + n + (n === 1 ? ' timer.' : ' timers.') : 'There were no timers to clear.';
    addEntry('jarvis', msg);
    speakNow(msg);
    return;
  }

  if (result.timer) {
    addTimer(result.timer);
  }

  var entryOpts = { lines: result.lines, meta: result.meta, links: result.links };
  var entryText = result.text;
  var sayText = result.speech || result.text;

  /* A site: try the tab now, while the click or the key press still counts.
     When Chrome says no, show a button and say plainly that it did not open. */
  var urls = result.openAll ? result.openAll.slice() : (result.open ? [result.open] : []);
  if (urls.length) {
    var opened = [], blocked = [];
    urls.forEach(function (url) {
      if (openSite(url)) opened.push(labelOf(result, url));
      else blocked.push({ label: labelOf(result, url), url: url });
    });
    if (blocked.length) {
      var names = listOf(blocked.map(function (b) { return b.label; }));
      entryOpts.tap = blocked.map(function (b) { return { label: 'Open ' + b.label, url: b.url }; });
      entryText = (opened.length ? 'I opened ' + listOf(opened) + '. ' : '') +
        'Chrome did not let me open ' + names + '. Tap the button.';
      sayText = fromVoice
        ? 'Chrome will not let me open it from speech. Tap the button.'
        : 'Chrome blocked the new tab. Tap the button.';
    }
  }

  addEntry('jarvis', entryText, entryOpts);

  speakNow(sayText);
  if (!result.action) {
    if (entryOpts.tap) plainHeard(sayText);
    else plainHeard(state.listenOn ? 'Listening for jarvis.' : 'Ready. Press J to talk, or type below.');
  }
}

function labelOf(result, url) {
  var links = (result && result.links) || [];
  for (var i = 0; i < links.length; i++) {
    if (links[i].url === url) return links[i].label;
  }
  return 'the site';
}

function listOf(names) {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function openSite(url) {
  var win = null;
  try { win = window.open(url, '_blank'); } catch (e) { win = null; }
  if (win) { try { win.opener = null; } catch (e) { /* cross-origin is fine */ } }
  return !!win;
}

/* The brain choice, the download and the answers live in app-local.js and app-answers.js. */
function askAI(question) {
  if (window.JarvisChat && window.JarvisChat.ask) {
    window.JarvisChat.ask(question);
    return;
  }
  var line = 'The ai brain did not load. The jobs still work.';
  addEntry('jarvis', line, { meta: 'A page file did not load. Reload the page.', warn: true });
  speakNow(line);
  plainHeard('AI did not load. Jobs still work.');
}

function submit(text, fromVoice) {
  var q = String(text || '').replace(/\s+/g, ' ').trim();
  if (!q) return;

  addEntry('you', q);
  el.input.value = '';

  var wake = wakeParse(q);
  if (wake && wake.awake && !wake.rest) {
    applyResult({
      action: 'wake',
      text: 'Yes, I am awake.',
      speech: 'Yes, I am awake.',
      meta: 'Wake phrase. In listen mode I answer out loud, then take the next phrase you say.'
    }, q);
    return;
  }

  var result = Brain.handle(q, {
    notes: notesAPI(),
    now: function () { return new Date(); },
    aiOn: state.aiOn
  });

  if (result) {
    applyResult(result, q, fromVoice);
    return;
  }

  if (state.aiOn) {
    askAI(q);
  } else {
    if (state.listenOn && state.waitingForVoice) state.waitingForVoice = false;
    var line = 'Jobs only, AI brain is off. I did not understand that one. Say: what can you do.';
    addEntry('jarvis', line, { meta: 'Pick online or on this computer in the Brain menu to send this question to an AI.' });
    speakNow(line);
    plainHeard(state.listenOn ? 'Listening for jarvis.' : 'Type below, or press J to talk.');
  }
}

/* ---------------- speech recognition ---------------- */

function wakeParse(text) {
  var t = String(text || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  var i = t.indexOf(WAKE);
  var after = i === -1 ? t : t.slice(i + WAKE.length);
  after = after.replace(/^[\s,.:;!?-]+/, '');
  var awakeRe = /^(?:are\s+you\s+a?wake|you\s+(?:a)?wake)\b/;
  if (awakeRe.test(after) || (i === -1 && awakeRe.test(t))) {
    var rest = after.replace(awakeRe, '').replace(/^[\s,.:;!?-]+/, '');
    return { awake: true, rest: rest };
  }
  if (i === -1) return null;
  return { awake: false, rest: after };
}

function stopRecognition(silent) {
  state.stopping = true;
  if (state.rec) {
    if (silent) state.rec.abort();
    else state.rec.stop();
  }
  state.rec = null;
}

function startListenMode() {
  if (state.mode === 'listen' && state.rec) return;
  stopRecognition(true);
  state.mode = 'listen';
  state.stopping = false;
  state.rec = Speech.makeRecognizer({
    continuous: true,
    interim: true,
    onInterim: function (interim, finalText) {
      var shown = interim || finalText;
      if (!shown) return;
      el.heard.innerHTML = '';
      var b = document.createElement('b');
      b.textContent = 'Heard: ';
      el.heard.appendChild(b);
      el.heard.appendChild(document.createTextNode(shown));
    },
    onFinal: function (text) {
      handleVoice(text, true);
    },
    onError: function (code) {
      handleRecError(code);
    },
    onEnd: function () {
      var wasStopping = state.stopping;
      state.stopping = false;
      state.rec = null;
      if (state.mode === 'listen' && state.listenOn && !wasStopping) {
        setTimeout(function () {
          if (state.listenOn && state.mode === 'listen' && !state.busy) startListenMode();
        }, 300);
      }
    }
  });
  if (!state.rec) {
    setMicLine('This browser has no speech input. Type below instead.', true);
    return;
  }
  if (!state.rec.start()) {
    state.rec = null;
    setMicLine('Speech input did not start. Type below instead.', true);
    return;
  }
  setOrb('listening');
  plainHeard('Listening. Say: “Jarvis, are you awake”, then your question.');
}

function startPushMode() {
  stopRecognition(true);
  state.mode = 'push';
  state.stopping = false;
  state.rec = Speech.makeRecognizer({
    continuous: false,
    interim: true,
    onInterim: function (interim, finalText) {
      var shown = interim || finalText;
      if (!shown) return;
      el.heard.innerHTML = '';
      var b = document.createElement('b');
      b.textContent = 'Heard: ';
      el.heard.appendChild(b);
      el.heard.appendChild(document.createTextNode(shown));
    },
    onFinal: function (text) {
      handleVoice(text, false);
    },
    onError: function (code) {
      handleRecError(code);
      endPush();
    },
    onEnd: function () {
      state.rec = null;
      endPush();
    }
  });
  if (!state.rec) {
    setMicLine('This browser has no speech input. Type below instead.', true);
    return;
  }
  if (!state.rec.start()) {
    state.rec = null;
    setMicLine('Speech input did not start. Type below instead.', true);
    return;
  }
  el.talkBtn.classList.add('on', 'live');
  el.talkBtn.textContent = 'Listening…';
  setOrb('listening');
  plainHeard('Listening. Say what you need.');
}

function endPush() {
  el.talkBtn.classList.remove('on', 'live');
  el.talkBtn.textContent = 'Press to talk';
  if (state.mode === 'push') {
    state.mode = null;
    if (!state.busy && !Speech.isSpeaking()) setOrb('idle');
  }
}

function stopAllListening() {
  stopRecognition(true);
  state.mode = null;
  state.listenOn = false;
  el.listenToggle.checked = false;
  el.talkBtn.classList.remove('on', 'live');
  el.talkBtn.textContent = 'Press to talk';
  endPush();
}

function handleVoice(text, fromListenMode) {
  var said = String(text || '').trim();
  if (!said) return;

  if (fromListenMode) {
    if (state.awaitingUntil && Date.now() < state.awaitingUntil) {
      // The wake phrase just ran, so this phrase needs no wake word.
      state.awaitingUntil = 0;
      if (typeof voiceGate === 'function' && voiceGate(said)) return;
      submit(said, true);
      return;
    }

    var wake = wakeParse(said);
    if (!wake) {
      plainHeard('Heard “' + said + '”. No wake phrase, so I did nothing.');
      return;
    }

    if (typeof voiceGate === 'function' && voiceGate(said)) return;

    if (wake.awake) {
      plainHeard('Heard the wake phrase.');
      addEntry('jarvis', 'Yes, I am awake.', { meta: 'Wake phrase heard. Say your next thing.' });
      state.awaitingUntil = Date.now() + 12000;
      if (state.mode !== 'listen') startListenMode();
      speakNow('Yes, I am awake.');
      return;
    }

    if (!wake.rest) {
      plainHeard('Heard the wake word.');
      state.awaitingUntil = Date.now() + 12000;
      speakNow('Yes?');
      return;
    }
    said = wake.rest;
  }

  if (state.mode === 'push') {
    endPush();
  }
  submit(said, true);
}

function handleRecError(code) {
  var msg;
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    msg = 'The microphone is blocked. Allow it in the address bar, then try again. You can type below.';
    setMicLine('Microphone: blocked. Allow it in the address bar, or type below.', true);
    state.listenOn = false;
    el.listenToggle.checked = false;
    stopAllListening();
  } else if (code === 'network') {
    msg = 'Speech input needs the internet in Chrome. Type below.';
    setMicLine('Microphone: Chrome speech input cannot reach the network. Type below.', true);
  } else if (code === 'audio-capture') {
    msg = 'I could not find a microphone. Type below.';
    setMicLine('Microphone: no input device found. Type below.', true);
  } else if (code === 'no-speech') {
    msg = 'I did not hear anything. Try again, or type below.';
  } else if (code === 'aborted') {
    return;
  } else {
    msg = 'Speech input stopped (' + code + '). Type below.';
  }
  if (code !== 'no-speech') { state.listenOn = false; el.listenToggle.checked = false; }
  addEntry('sys', msg);
  plainHeard(msg);
  if (state.mode === 'listen') { state.mode = null; }
  if (!state.busy && !Speech.isSpeaking()) setOrb('idle');
}
