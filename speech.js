/* Jarvis: mouth (speechSynthesis) and ears (SpeechRecognition). Plain script, no build. */
window.JarvisSpeech = (function () {
  'use strict';

  var MAX_SPEAK = 900;
  var CHUNK = 180;

  var synth = (typeof window !== 'undefined' && window.speechSynthesis) || null;
  var voices = [];
  var selectedName = '';
  var rate = 1;
  var muted = false;
  var speaking = false;
  var listeners = [];

  function emit() {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i]({ speaking: speaking }); } catch (e) { /* ignore */ }
    }
  }

  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  function refreshVoices() {
    if (!synth) { voices = []; return voices; }
    try { voices = synth.getVoices() || []; } catch (e) { voices = []; }
    return voices;
  }

  function getVoices() {
    if (!voices.length) refreshVoices();
    return voices;
  }

  function setVoiceByName(name) { selectedName = name || ''; }

  function pickVoice() {
    var list = getVoices();
    if (!list.length) return null;
    if (selectedName) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].name === selectedName) return list[i];
      }
    }
    // Prefer a local English voice, then any English voice, then the first one.
    var pref = null, english = null;
    for (var j = 0; j < list.length; j++) {
      var v = list[j];
      var lang = (v.lang || '').toLowerCase();
      if (lang.indexOf('en') !== 0) continue;
      if (!english) english = v;
      if (/google us english|google uk english|samantha|zira|aria/i.test(v.name)) { pref = v; break; }
    }
    return pref || english || list[0];
  }

  function setRate(r) {
    rate = Math.min(1.8, Math.max(0.5, Number(r) || 1));
  }

  function getRate() { return rate; }

  function setMuted(m) {
    muted = !!m;
    if (muted) stop();
  }

  function isMuted() { return muted; }

  function isSpeaking() { return speaking; }

  function chunkText(text, size) {
    var parts = String(text).match(/[^.!?;:,]+[.!?;:,]*\s*/g) || [String(text)];
    var out = [], cur = '';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if ((cur + p).length > size && cur) { out.push(cur.trim()); cur = p; }
      else { cur += p; }
    }
    if (cur.trim()) out.push(cur.trim());
    // Hard split anything still too long.
    var final = [];
    for (var k = 0; k < out.length; k++) {
      var s = out[k];
      while (s.length > size) { final.push(s.slice(0, size)); s = s.slice(size); }
      if (s) final.push(s);
    }
    return final;
  }

  function stop() {
    speaking = false;
    try { if (synth) synth.cancel(); } catch (e) { /* ignore */ }
    emit();
  }

  function speak(text, done) {
    if (!synth || muted) { if (done) done(); return; }
    var clean = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!clean) { if (done) done(); return; }

    try { synth.cancel(); } catch (e) { /* ignore */ }

    if (clean.length > MAX_SPEAK) {
      clean = clean.slice(0, MAX_SPEAK).replace(/\s+\S*$/, '') + '. The rest is on the screen.';
    }
    var chunks = chunkText(clean, CHUNK);
    var idx = 0;
    speaking = true;
    emit();

    // Watchdog: if the browser never fires onend, free the UI.
    var budget = Math.max(8000, Math.round((clean.length / 9) * 1000 / rate) + 6000);
    var watchdog = setTimeout(function () {
      if (speaking) { try { synth.cancel(); } catch (e) { /* ignore */ } finish(); }
    }, budget);

    function finish() {
      clearTimeout(watchdog);
      if (!speaking) return;
      speaking = false;
      emit();
      if (done) done();
    }

    function next() {
      if (!speaking) return;
      if (idx >= chunks.length) { finish(); return; }
      var u;
      try { u = new SpeechSynthesisUtterance(chunks[idx++]); } catch (e) { finish(); return; }
      u.rate = rate;
      u.pitch = 1;
      var v = pickVoice();
      if (v) { u.voice = v; u.lang = v.lang || 'en-US'; } else { u.lang = 'en-US'; }
      u.onend = next;
      u.onerror = finish;
      try { synth.speak(u); } catch (e) { finish(); return; }
      // Chrome sometimes never fires onend for the first utterance.
      if (synth.paused) { try { synth.resume(); } catch (e) { /* ignore */ } }
    }

    next();
  }

  if (synth) {
    try {
      refreshVoices();
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', refreshVoices);
      } else {
        synth.onvoiceschanged = refreshVoices;
      }
    } catch (e) { /* ignore */ }
  }

  // Keep Chrome from stalling long answers.
  setInterval(function () {
    if (!synth || !speaking) return;
    try { if (synth.paused) synth.resume(); } catch (e) { /* ignore */ }
  }, 4000);

  /* ---------------- microphone ---------------- */

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var secure = window.isSecureContext === true ||
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';

  function micCheck() {
    if (!SR) {
      return {
        ok: false,
        reason: 'This browser has no speech input. Type below instead. Chrome on a computer has voice input.'
      };
    }
    if (!secure) {
      return {
        ok: false,
        reason: 'Voice needs an https page. Type below instead.'
      };
    }
    return { ok: true, reason: 'Voice input is ready in this browser.' };
  }

  function makeRecognizer(handlers) {
    if (!SR) return null;
    var rec;
    try { rec = new SR(); } catch (e) { return null; }
    rec.lang = 'en-US';
    rec.interimResults = !!handlers.interim;
    rec.continuous = !!handlers.continuous;
    rec.maxAlternatives = 1;

    rec.onresult = function (ev) {
      var finalText = '';
      var interimText = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var res = ev.results[i];
        var txt = res[0] ? res[0].transcript : '';
        if (res.isFinal) finalText += txt;
        else interimText += txt;
      }
      if (handlers.onInterim && interimText) handlers.onInterim(interimText.trim(), finalText.trim());
      if (finalText.trim() && handlers.onFinal) handlers.onFinal(finalText.trim());
    };
    rec.onerror = function (ev) {
      if (handlers.onError) handlers.onError(ev && ev.error ? ev.error : 'unknown');
    };
    rec.onend = function () {
      if (handlers.onEnd) handlers.onEnd();
    };

    return {
      start: function () {
        try { rec.start(); return true; } catch (e) { return false; }
      },
      stop: function () {
        try { rec.stop(); } catch (e) { /* ignore */ }
      },
      abort: function () {
        try { rec.abort(); } catch (e) { /* ignore */ }
      }
    };
  }

  return {
    ttsSupported: !!synth,
    sttSupported: !!SR,
    micCheck: micCheck,
    makeRecognizer: makeRecognizer,
    refreshVoices: refreshVoices,
    getVoices: getVoices,
    setVoiceByName: setVoiceByName,
    setRate: setRate,
    getRate: getRate,
    setMuted: setMuted,
    isMuted: isMuted,
    isSpeaking: isSpeaking,
    speak: speak,
    stop: stop,
    onChange: onChange
  };
})();
