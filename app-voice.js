/* Jarvis: the voice panel and the "only me" check. */
(function () {
  'use strict';

  var V = window.JarvisVoice;
  if (!V) return;

  var SAMPLE_MS = 5000;
  var SAMPLES = 3;

  var ui = {
    status: document.getElementById('voiceStatus'),
    anyone: document.getElementById('vmAnyone'),
    onlyme: document.getElementById('vmOnlyMe'),
    enroll: document.getElementById('enrollBtn'),
    forget: document.getElementById('forgetVoiceBtn'),
    rerecord: document.getElementById('rerecordBtn'),
    strict: document.getElementById('vstrict'),
    strictOut: document.getElementById('vstrictOut'),
    score: document.getElementById('vscore')
  };
  if (!ui.status) return;

  var prefs = V.prefs();
  var mode = prefs.mode === 'onlyme' ? 'onlyme' : 'anyone';
  var threshold = Math.min(95, Math.max(40, Number(prefs.threshold) || 70));
  var scores = [];
  var enrolling = false;

  function setStatus(text, warn) {
    ui.status.textContent = text;
    ui.status.classList.toggle('warn', !!warn);
  }

  function setLine(text) {
    if (window.plainHeard) plainHeard(text);
  }

  function renderScores() {
    if (!scores.length) { ui.score.textContent = 'Last checks: none yet.'; return; }
    ui.score.textContent = 'Last checks: ' + scores.map(function (s) {
      return s.value + (s.pass ? ' pass' : ' blocked');
    }).join(' \u00b7 ');
  }

  function addScore(value, pass) {
    scores.unshift({ value: value, pass: pass });
    if (scores.length > 5) scores.length = 5;
    renderScores();
  }

  function savePrintLine(p) {
    if (!p) return;
    setStatus('Voice saved from ' + p.n + ' samples. Pitch ' + Math.round(p.pitch) + ' Hz, range ' +
      p.range.toFixed(1) + ' semitones, ' + p.rate.toFixed(1) + ' syllables a second.');
  }

  function refreshButtons() {
    var has = V.has();
    ui.forget.hidden = !has;
    ui.rerecord.hidden = !has;
    ui.enroll.hidden = has;
    ui.anyone.setAttribute('aria-pressed', mode === 'anyone' ? 'true' : 'false');
    ui.onlyme.setAttribute('aria-pressed', mode === 'onlyme' ? 'true' : 'false');
    ui.strict.value = String(threshold);
    ui.strictOut.textContent = String(threshold);
  }

  function refreshStatus() {
    var p = V.get();
    if (p) savePrintLine(p);
    else setStatus('No voice saved. Enroll to use \u201conly me\u201d.');
  }

  function persist() {
    V.savePrefs({ mode: mode, threshold: threshold });
  }

  function micProblem() {
    var check = window.Speech && Speech.micCheck ? Speech.micCheck() : { ok: true };
    if (!check.ok) return check.reason;
    if (!V.supported) return 'This browser cannot open the microphone for a voiceprint. Type below instead.';
    return '';
  }

  function why(err) {
    var name = err && err.name ? err.name : (err && err.message ? err.message : 'error');
    if (name === 'NotAllowedError') return 'the microphone is blocked. Allow it in the address bar, then try again.';
    if (name === 'NotFoundError') return 'there is no microphone on this computer.';
    if (name === 'no voice heard') return 'I heard almost nothing. Move closer and try again.';
    if (name === 'no-media' || name === 'no-audio') return 'this browser cannot use the microphone for a voiceprint.';
    return 'the microphone did not work (' + name + ').';
  }

  function wait(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  function enroll() {
    if (enrolling) return;
    var problem = micProblem();
    if (problem) {
      setStatus(problem, true);
      setLine(problem);
      return;
    }
    enrolling = true;
    ui.enroll.textContent = 'Recording\u2026';
    ui.enroll.disabled = true;
    ui.rerecord.disabled = true;
    ui.forget.disabled = true;
    V.stopMonitor();

    var samples = [];
    var step = function (i) {
      if (i >= SAMPLES) return Promise.resolve();
      setStatus('Sample ' + (i + 1) + ' of ' + SAMPLES + ': get ready.');
      setLine('Recording sample ' + (i + 1) + ' of ' + SAMPLES + '. Say a few words, like: the quick brown fox jumps over the lazy dog.');
      return wait(1200).then(function () {
        return V.record(SAMPLE_MS, function (p) {
          setStatus('Sample ' + (i + 1) + ' of ' + SAMPLES + ': recording\u2026 ' + Math.round(p * 100) + '%');
        });
      }).then(function (feat) {
        samples.push(feat);
        return step(i + 1);
      });
    };

    return step(0).then(function () {
      var print = V.build(samples);
      if (!print) throw new Error('no voice heard');
      if (!V.save(print)) {
        setStatus('I measured your voice, but this browser blocked page storage, so it cannot be kept.', true);
        return;
      }
      savePrintLine(print);
      setLine('Voice saved from ' + print.n + ' samples. Turn on \u201conly me\u201d when you want the check.');
      if (window.addEntry) {
        addEntry('sys', 'Voiceprint saved from 3 samples: pitch ' + Math.round(print.pitch) + ' Hz, range ' +
          print.range.toFixed(1) + ' semitones, ' + print.rate.toFixed(1) + ' syllables a second.');
      }
    }).catch(function (err) {
      var reason = why(err);
      setStatus('I could not record: ' + reason, true);
      setLine('I could not record your voice: ' + reason);
    }).then(function () {
      enrolling = false;
      ui.enroll.textContent = 'Enroll my voice';
      ui.enroll.disabled = false;
      ui.rerecord.disabled = false;
      ui.forget.disabled = false;
      refreshButtons();
      if (mode === 'onlyme') startMonitorIfNeeded();
    });
  }

  function startMonitorIfNeeded() {
    if (mode !== 'onlyme' || !V.has()) { V.stopMonitor(); return; }
    if (!window.Speech || !Speech.micCheck().ok) return;
    V.startMonitor().catch(function () {
      setStatus('The voice check needs the mic, but the mic did not open. Type below instead.', true);
    });
  }

  function setMode(next) {
    mode = next;
    persist();
    refreshButtons();
    if (mode === 'onlyme') {
      if (!V.has()) {
        setStatus('No voice saved yet. Enroll first, or I cannot check your voice.', true);
      } else {
        startMonitorIfNeeded();
        setStatus('Voice check on. I compare each phrase with your saved voice.');
      }
    } else {
      V.stopMonitor();
      setStatus(V.has() ? 'Voice check off. Any voice can use the mic.' : 'No voice saved. Enroll to use \u201conly me\u201d.');
    }
  }

  ui.anyone.addEventListener('click', function () { setMode('anyone'); });
  ui.onlyme.addEventListener('click', function () { setMode('onlyme'); });

  ui.enroll.addEventListener('click', enroll);
  ui.rerecord.addEventListener('click', enroll);

  ui.forget.addEventListener('click', function () {
    V.clear();
    V.stopMonitor();
    scores = [];
    renderScores();
    if (mode === 'onlyme') mode = 'anyone';
    persist();
    refreshButtons();
    setStatus('Voice forgotten. Enroll again when you want \u201conly me\u201d.');
    if (window.addEntry) addEntry('sys', 'Voiceprint forgotten.');
  });

  ui.strict.addEventListener('input', function () {
    threshold = Math.min(95, Math.max(40, parseInt(ui.strict.value, 10) || 70));
    ui.strictOut.textContent = String(threshold);
    persist();
  });

  /* The listen loop asks this for every phrase it may act on. True means: do not act. */
  window.voiceGate = function (said) {
    if (mode !== 'onlyme') return false;
    var print = V.get();
    if (!print) return false;
    var frames = V.recent(3.6);
    var feat = V.features(frames, 3.6);
    if (!feat) {
      setStatus('Voice check: no voice in the last 3 seconds to compare.', true);
      setLine('I could not measure a voice there. I acted anyway.');
      return false;
    }
    var value = V.score(print, feat);
    if (value === null) return false;
    var pass = value >= threshold;
    addScore(value, pass);
    if (pass) {
      setStatus('Voice match ' + value + '% (needs ' + threshold + '%). Acted.', false);
      setLine('Voice match ' + value + '% of \u201c' + said + '\u201d. Acted.');
      return false;
    }
    setStatus('Voice match ' + value + '% (needs ' + threshold + '%). Blocked.', true);
    setLine('I heard \u201c' + said + '\u201d, but the voice match is ' + value + '%. I did not recognise the voice, so I did nothing.');
    return true;
  };

  /* Keep the analyser running only while the page is listening. */
  var listenToggle = document.getElementById('listenToggle');
  if (listenToggle) {
    listenToggle.addEventListener('change', function () {
      if (listenToggle.checked) startMonitorIfNeeded();
      else V.stopMonitor();
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) V.stopMonitor();
    else if (listenToggle && listenToggle.checked) startMonitorIfNeeded();
  });

  document.addEventListener('pointerdown', function () {
    if (mode === 'onlyme' && listenToggle && listenToggle.checked) startMonitorIfNeeded();
  });

  renderScores();
  refreshButtons();
  refreshStatus();
})();
