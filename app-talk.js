/* Jarvis: speaking, answering, and the AI request. */
/* ---------------- mode and mic text ---------------- */

function updateModeLine() {
  el.modeLine.textContent = state.aiOn ? 'ai brain is on' : 'jobs only, ai brain is off';
  el.modeLine.classList.toggle('ai', state.aiOn);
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

function applyResult(result, sourceText) {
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
  addEntry('jarvis', result.text, entryOpts);

  if (result.openAll) {
    result.openAll.forEach(function (url) { openSite(url); });
  } else if (result.open) {
    openSite(result.open);
  }

  speakNow(result.speech || result.text);
  if (!result.action) plainHeard(state.listenOn ? 'Listening for jarvis.' : 'Ready. Press J to talk, or type below.');
}

function openSite(url) {
  var win = null;
  try { win = window.open(url, '_blank', 'noopener'); } catch (e) { win = null; }
  return !!win;
}

function askAI(question) {
  state.busy = true;
  setOrb('thinking');
  var who = addEntry('jarvis', 'Thinking with the AI brain…');
  plainHeard('Sending your question to a free public AI…');
  var settled = false;
  var guard = setTimeout(function () {
    if (settled) return;
    settled = true;
    state.busy = false;
    who.remove();
    var line = 'The ai brain is not answering right now. The jobs still work.';
    addEntry('jarvis', line, { meta: 'The request took too long. No answer was made up.', warn: true });
    speakNow(line);
    plainHeard('AI is not answering. Jobs still work.');
    setOrb(state.listenOn && state.mode === 'listen' ? 'listening' : 'idle');
  }, 21000);

  function done(result) {
    if (settled) return;
    settled = true;
    clearTimeout(guard);
    state.busy = false;
    who.remove();
    if (result && result.ok) {
      addEntry('jarvis', result.text, {
        meta: 'AI brain, ' + result.label + '. This part needs the internet.'
      });
      speakNow(result.text);
      plainHeard('Answered by ' + result.label + '. Press J to talk, or type below.');
    } else {
      var line = 'The ai brain is not answering right now. The jobs still work.';
      addEntry('jarvis', line, {
        meta: 'Tried ' + (result && result.tried && result.tried.length ? result.tried.join(', ') : 'the free services') + ' with no reply. No answer was made up.',
        warn: true
      });
      speakNow(line);
      plainHeard('AI is not answering. Jobs still work.');
    }
    if (!state.busy) {
      setOrb(state.listenOn && state.mode === 'listen' && !Speech.isSpeaking() ? 'listening' : 'idle');
    }
  }

  var chain;
  try {
    chain = AI.ask(question, function (ep) {
      plainHeard('Sending your question to ' + ep.label + '…');
    });
  } catch (e) {
    chain = Promise.reject(e);
  }
  if (!chain || typeof chain.then !== 'function') chain = Promise.reject(new Error('bad chain'));
  chain.then(done).catch(function () {
    done({ ok: false, tried: [] });
  });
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
    applyResult(result, q);
    return;
  }

  if (state.aiOn) {
    askAI(q);
  } else {
    if (state.listenOn && state.waitingForVoice) state.waitingForVoice = false;
    var line = 'Jobs only, AI brain is off. I did not understand that one. Say: what can you do.';
    addEntry('jarvis', line, { meta: 'Turn the AI brain switch on to send this question to a free public model.' });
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
