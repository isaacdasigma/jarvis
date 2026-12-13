/* Jarvis: a rough voiceprint. Pitch, pitch range, speaking rate, loudness and spectral shape. */
window.JarvisVoice = (function () {
  'use strict';

  var PRINT_KEY = 'jarvis.voice.v1';
  var CFG_KEY = 'jarvis.voiceprefs.v1';
  var FRAME_MS = 64;
  var BANDS = [120, 250, 500, 900, 1600, 2600, 4000, 6000];

  var stream = null, ctx = null, src = null, analyser = null, timer = null;
  var frameBuf = [];
  var timeBuf = null, freqBuf = null;
  var sr = 48000;

  function log2(v) { return Math.log(v) / Math.LN2; }
  function mean(a) { if (!a.length) return 0; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function median(a) {
    if (!a.length) return 0;
    var b = a.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(b.length / 2);
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  }
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    var pos = (sorted.length - 1) * q;
    var lo = Math.floor(pos), hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  /* ---------------- storage ---------------- */

  function load() {
    try {
      var s = window.localStorage.getItem(PRINT_KEY);
      if (!s) return null;
      var p = JSON.parse(s);
      return p && p.v === 1 && p.pitch > 0 ? p : null;
    } catch (e) { return null; }
  }

  function save(p) {
    try { window.localStorage.setItem(PRINT_KEY, JSON.stringify(p)); return true; } catch (e) { return false; }
  }

  function clear() {
    try { window.localStorage.removeItem(PRINT_KEY); } catch (e) { /* ignore */ }
  }

  function loadPrefs() {
    try {
      var s = window.localStorage.getItem(CFG_KEY);
      var p = s ? JSON.parse(s) : null;
      return p && typeof p === 'object' ? p : {};
    } catch (e) { return {}; }
  }

  function savePrefs(p) {
    try { window.localStorage.setItem(CFG_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
  }

  /* ---------------- audio ---------------- */

  function ensureAudio() {
    if (analyser && ctx && ctx.state !== 'closed') return Promise.resolve(analyser);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return Promise.reject(new Error('no-media'));
    }
    return navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
    }).then(function (s) {
      stream = s;
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) throw new Error('no-audio');
      ctx = new Ctx();
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
      sr = ctx.sampleRate || 48000;
      src = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.4;
      src.connect(analyser);
      timeBuf = new Float32Array(analyser.fftSize);
      freqBuf = new Float32Array(analyser.frequencyBinCount);
      return analyser;
    });
  }

  function pitchOf(buf, rate) {
    // Downsample by 4, then look for the best lag between 65 Hz and 400 Hz.
    var step = 4;
    var n = Math.floor(buf.length / step);
    var ds = new Float32Array(n);
    var sum = 0, i;
    for (i = 0; i < n; i++) {
      ds[i] = buf[i * step];
      sum += ds[i] * ds[i];
    }
    var rms = Math.sqrt(sum / n);
    if (rms < 0.005) return { pitch: 0, rms: rms };

    var dsRate = rate / step;
    var minLag = Math.max(4, Math.floor(dsRate / 400));
    var maxLag = Math.min(n - 8, Math.floor(dsRate / 65));
    var best = 0, bestVal = 0, lag, k, s;
    for (lag = minLag; lag <= maxLag; lag++) {
      s = 0;
      for (k = 0; k + lag < n; k++) s += ds[k] * ds[k + lag];
      s = s / (n - lag);
      if (s > bestVal) { bestVal = s; best = lag; }
    }
    var conf = bestVal / (rms * rms + 1e-9);
    if (best > 0 && conf > 0.3) return { pitch: dsRate / best, rms: rms, conf: conf };
    return { pitch: 0, rms: rms, conf: conf };
  }

  function bandsOf(freq, rate, binCount) {
    var hzPerBin = rate / 2 / binCount;
    var out = [], b, i, i0, i1, sum, c;
    for (b = 0; b < BANDS.length; b++) {
      var lo = BANDS[b];
      var hi = b + 1 < BANDS.length ? BANDS[b + 1] : 8000;
      i0 = Math.max(1, Math.floor(lo / hzPerBin));
      i1 = Math.min(binCount - 1, Math.ceil(hi / hzPerBin));
      sum = 0; c = 0;
      for (i = i0; i <= i1; i++) { sum += Math.pow(10, freq[i] / 20); c++; }
      out.push(c ? sum / c : 0);
    }
    var mag = 0;
    for (b = 0; b < out.length; b++) mag += out[b] * out[b];
    mag = Math.sqrt(mag) || 1;
    for (b = 0; b < out.length; b++) out[b] = out[b] / mag;
    return out;
  }

  function sampleOnce() {
    if (!analyser) return null;
    analyser.getFloatTimeDomainData(timeBuf);
    analyser.getFloatFrequencyData(freqBuf);
    var p = pitchOf(timeBuf, sr);
    var f = { t: Date.now(), rms: p.rms, pitch: p.pitch, bands: bandsOf(freqBuf, sr, analyser.frequencyBinCount) };
    frameBuf.push(f);
    var cut = Date.now() - 7000;
    while (frameBuf.length && frameBuf[0].t < cut) frameBuf.shift();
    if (frameBuf.length > 170) frameBuf.splice(0, frameBuf.length - 170);
    return f;
  }

  /* ---------------- features ---------------- */

  function features(list, spanSec) {
    if (!list || list.length < 6) return null;
    var voiced = list.filter(function (f) { return f.pitch > 0; });
    var loud = list.filter(function (f) { return f.rms > 0.004; });
    if (voiced.length < 4 || loud.length < 4) return null;

    var pitches = voiced.map(function (f) { return f.pitch; }).sort(function (a, b) { return a - b; });
    var pMed = quantile(pitches, 0.5);
    var p10 = quantile(pitches, 0.1);
    var p90 = quantile(pitches, 0.9);
    if (!(pMed > 0)) return null;
    var range = Math.max(0, Math.min(24, 12 * log2(p90 / Math.max(1, p10))));

    var louds = loud.map(function (f) { return f.rms; }).sort(function (a, b) { return a - b; });
    var loudMed = quantile(louds, 0.5);

    var series = list.map(function (f) { return f.rms; });
    var maxRms = 0;
    for (var i = 0; i < series.length; i++) if (series[i] > maxRms) maxRms = series[i];
    var peaks = 0, lastT = 0;
    for (var j = 1; j < series.length - 1; j++) {
      if (series[j] > series[j - 1] && series[j] >= series[j + 1] && series[j] > maxRms * 0.25) {
        if (!lastT || list[j].t - lastT > 130) { peaks++; lastT = list[j].t; }
      }
    }
    var span = spanSec || ((list[list.length - 1].t - list[0].t) / 1000);
    var rate = span > 0.4 ? Math.min(12, peaks / span) : 0;

    var bands = [];
    for (var b = 0; b < BANDS.length; b++) { bands.push(mean(list.map(function (f) { return f.bands[b]; }))); }
    var mag = 0;
    for (b = 0; b < bands.length; b++) mag += bands[b] * bands[b];
    mag = Math.sqrt(mag) || 1;
    for (b = 0; b < bands.length; b++) bands[b] = bands[b] / mag;

    return { pitch: pMed, range: range, rate: rate, loud: loudMed, bands: bands, frames: list.length, voiced: voiced.length };
  }

  function build(samples) {
    var ok = samples.filter(Boolean);
    if (!ok.length) return null;
    var pitches = ok.map(function (s) { return s.pitch; }).sort(function (a, b) { return a - b; });
    var bands = [];
    for (var b = 0; b < BANDS.length; b++) {
      bands.push(mean(ok.map(function (s) { return s.bands[b]; })));
    }
    var mag = 0;
    for (b = 0; b < bands.length; b++) mag += bands[b] * bands[b];
    mag = Math.sqrt(mag) || 1;
    for (b = 0; b < bands.length; b++) bands[b] = bands[b] / mag;
    return {
      v: 1,
      n: ok.length,
      pitch: median(pitches),
      range: mean(ok.map(function (s) { return s.range; })),
      rate: mean(ok.map(function (s) { return s.rate; })),
      loud: mean(ok.map(function (s) { return s.loud; })),
      bands: bands,
      at: Date.now()
    };
  }

  function score(print, f) {
    if (!print || !f || !print.pitch || !f.pitch) return null;
    var pitchScore = Math.exp(-Math.abs(log2(f.pitch / print.pitch)) * 1.6);
    var rangeScore = Math.exp(-Math.abs(f.range - print.range) / 5);
    var rateScore = Math.exp(-Math.abs(f.rate - print.rate) / 1.8);
    var loudScore = Math.exp(-Math.abs(Math.log(f.loud / Math.max(1e-5, print.loud))) * 1.1);
    var dot = 0, a = 0, b = 0;
    for (var i = 0; i < BANDS.length; i++) {
      dot += print.bands[i] * f.bands[i];
      a += print.bands[i] * print.bands[i];
      b += f.bands[i] * f.bands[i];
    }
    var cos = dot / (Math.sqrt(a * b) || 1);
    var spec = Math.max(0, Math.min(1, (cos - 0.55) / 0.45));
    var total = 100 * (0.3 * pitchScore + 0.12 * rangeScore + 0.1 * rateScore + 0.1 * loudScore + 0.38 * spec);
    if (!isFinite(total)) return null;
    return Math.round(Math.max(0, Math.min(100, total)));
  }

  /* ---------------- capture ---------------- */

  function record(ms, onTick) {
    return ensureAudio().then(function () {
      return new Promise(function (resolve, reject) {
        var started = Date.now();
        var collected = [];
        var iv = setInterval(function () {
          var f = sampleOnce();
          if (f) collected.push(f);
          var ended = Date.now() - started >= ms;
          if (onTick) { try { onTick(Math.min(1, (Date.now() - started) / ms)); } catch (e) { /* ignore */ } }
          if (ended) {
            clearInterval(iv);
            var feat = features(collected, ms / 1000);
            if (feat) resolve(feat);
            else reject(new Error('no voice heard'));
          }
        }, FRAME_MS);
      });
    });
  }

  function startMonitor() {
    if (timer) return Promise.resolve(true);
    return ensureAudio().then(function () {
      if (!timer) timer = setInterval(sampleOnce, FRAME_MS);
      return true;
    });
  }

  function stopMonitor() {
    if (timer) { clearInterval(timer); timer = null; }
    return true;
  }

  function stopAudio() {
    stopMonitor();
    if (src) { try { src.disconnect(); } catch (e) { /* ignore */ } src = null; }
    if (stream) {
      try { stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* ignore */ }
      stream = null;
    }
    if (ctx) { try { ctx.close(); } catch (e) { /* ignore */ } ctx = null; }
    analyser = null;
    frameBuf = [];
  }

  function recent(sec) {
    var cut = Date.now() - sec * 1000;
    return frameBuf.filter(function (f) { return f.t >= cut; });
  }

  return {
    KEY: PRINT_KEY,
    get: load,
    save: save,
    clear: clear,
    has: function () { return !!load(); },
    prefs: loadPrefs,
    savePrefs: savePrefs,
    record: record,
    build: build,
    features: features,
    score: score,
    startMonitor: startMonitor,
    stopMonitor: stopMonitor,
    stopAudio: stopAudio,
    isMonitoring: function () { return !!timer; },
    recent: recent,
    supported: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext))
  };
})();
