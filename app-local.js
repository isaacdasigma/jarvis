/* Jarvis: the brain menu, the one-time download, and the worker that holds the model. */
(function () {
  'use strict';

  var ui = {
    sel: document.getElementById('brainSel'),
    box: document.getElementById('brainBox'),
    status: document.getElementById('brainStatus'),
    bar: document.getElementById('brainBar'),
    bytes: document.getElementById('brainBytes'),
    cancel: document.getElementById('brainCancel'),
    forget: document.getElementById('forgetChatBtn')
  };
  if (!ui.sel || !ui.box) return;

  var worker = null;
  var B = { ready: false, loading: false, device: '', fatal: '', queued: '', drop: null };
  var cpuOnly = false;
  try {
    var saved = JSON.parse(window.localStorage.getItem('jarvis.brain.v1') || '{}');
    cpuOnly = !!saved.cpuOnly;
  } catch (e) { cpuOnly = false; }

  function saveCpuOnly(v) {
    cpuOnly = v;
    try { window.localStorage.setItem('jarvis.brain.v1', JSON.stringify({ cpuOnly: v })); } catch (e) { /* ignore */ }
  }

  function statusText(t, warn) {
    ui.status.textContent = t;
    ui.box.classList.toggle('warn', !!warn);
  }

  function showBox(on) { ui.box.hidden = !on; }

  function mbText(n) { return Math.round(n / 1048576) + ' MB'; }

  function readyLine() {
    return 'The brain is ready. It uses the ' + (B.device === 'GPU' ? 'GPU (the fast path)' : 'CPU (the slower path)') +
      '. It works with no internet now.';
  }

  /* ---------------- the worker ---------------- */

  function killWorker() {
    if (worker) { try { worker.terminate(); } catch (e) { /* ignore */ } }
    worker = null;
  }

  function loadFailed(text) {
    B.loading = false;
    B.ready = false;
    B.fatal = text;
    killWorker();
    showBox(true);
    statusText(text, true);
    ui.bar.hidden = true;
    ui.bytes.textContent = '';
    ui.cancel.hidden = true;
  }

  function forward(m) {
    if (window.JarvisAsk && window.JarvisAsk.onMessage) window.JarvisAsk.onMessage(m);
  }

  function spawn() {
    killWorker();
    try {
      worker = new Worker('local-brain.js', { type: 'module' });
    } catch (e) {
      worker = null;
    }
    if (!worker) {
      loadFailed('This browser cannot start a worker for the brain. The jobs still work.');
      return;
    }
    worker.onmessage = onMsg;
    worker.onerror = function (ev) {
      if (B.ready) return;
      loadFailed('I could not load the brain. The first download needs the internet, so check the connection, then pick “on this computer” again. The jobs still work.');
      if (ev && ev.preventDefault) ev.preventDefault();
    };
    worker.postMessage({ type: 'load', forceCpu: cpuOnly });
  }

  function startLoad() {
    if (B.loading) return;
    if (!window.Worker) {
      loadFailed('This browser cannot run a brain in a worker. The jobs still work.');
      return;
    }
    B.loading = true;
    B.fatal = '';
    showBox(true);
    statusText('Starting the brain on this computer…');
    ui.bar.hidden = true;
    ui.bar.value = 0;
    ui.bytes.textContent = '';
    ui.cancel.hidden = false;
    ui.cancel.textContent = 'Cancel download';
    spawn();
  }

  function stopLocal(clear) {
    killWorker();
    B.loading = false;
    B.ready = false;
    if (clear) {
      B.fatal = '';
      showBox(false);
      ui.bar.hidden = true;
      ui.bytes.textContent = '';
      ui.cancel.hidden = true;
      statusText('');
    }
  }

  function onMsg(e) {
    var m = e.data || {};

    if (m.type === 'status') { statusText(m.text); return; }

    if (m.type === 'plan') {
      statusText('Downloading the brain: about ' + m.mb + ' MB, this once. After that it works with no internet.');
      ui.bar.hidden = false;
      ui.bar.value = 0;
      ui.cancel.hidden = false;
      ui.bytes.textContent = '0 MB';
      return;
    }

    if (m.type === 'progress') {
      var pct = m.total ? Math.min(100, Math.round((m.loaded / m.total) * 100)) : 0;
      ui.bar.value = pct;
      ui.bytes.textContent = mbText(m.loaded) + ' of ' + (m.total ? mbText(m.total) : '?') + ' (' + pct + '%)';
      return;
    }

    if (m.type === 'fallback') { statusText(m.text, true); return; }

    if (m.type === 'ready') {
      B.ready = true;
      B.loading = false;
      B.retrying = false;
      B.fatal = '';
      B.device = m.device || 'CPU';
      ui.bar.hidden = true;
      ui.bytes.textContent = '';
      ui.cancel.hidden = true;
      statusText(readyLine());
      if (window.addEntry) {
        addEntry('sys', 'The brain on this computer is ready in ' + (m.total / 1000).toFixed(1) + ' s and uses the ' +
          (B.device === 'GPU' ? 'GPU' : 'CPU') + '. It keeps working with no internet from now on.');
      }
      if (B.drop) { try { B.drop.remove(); } catch (e) { /* ignore */ } B.drop = null; }
      if (B.queued) {
        var q = B.queued;
        B.queued = '';
        if (window.JarvisChat) window.JarvisChat.ask(q);
      }
      return;
    }

    if (m.type === 'error' && (m.fatal || m.id === 0)) {
      loadFailed('I could not load the brain. The first download needs the internet, so check the connection, then pick “on this computer” again. The jobs still work.');
      return;
    }

    forward(m);
  }

  /* ---------------- the menu ---------------- */

  function setBrain(next) {
    if (next !== 'off' && next !== 'online' && next !== 'local') next = 'off';
    state.brain = next;
    state.aiOn = next !== 'off';
    ui.sel.value = next;
    updateModeLine();
    savePrefs();
    if (ui.forget) ui.forget.hidden = next === 'off';

    if (next === 'local') {
      showBox(true);
      if (B.ready) statusText(readyLine());
      else startLoad();
    } else if (next === 'online') {
      stopLocal(false);
      showBox(true);
      statusText('The online brain needs the internet for every answer. Only your question and the last 6 exchanges go to the free service.');
    } else {
      stopLocal(true);
    }
  }

  ui.sel.addEventListener('change', function () {
    var next = ui.sel.value;
    var before = state.brain;
    setBrain(next);
    if (next === 'local') {
      addEntry('sys', 'Brain: on this computer. It is a small model that runs in this page. The first download is large, then it works with no internet.');
    } else if (next === 'online') {
      addEntry('sys', 'Brain: online, a free public AI service. That needs the internet.');
    } else {
      addEntry('sys', 'Brain off. Jobs only, and nothing leaves this page.');
      if (before === 'local') addEntry('sys', 'The brain on this computer was unloaded to save memory. Pick it again to load it, which needs no internet.');
    }
  });

  if (ui.cancel) {
    ui.cancel.addEventListener('click', function () {
      var wasReady = B.ready;
      stopLocal(true);
      state.brain = 'off';
      state.aiOn = false;
      ui.sel.value = 'off';
      if (ui.forget) ui.forget.hidden = true;
      updateModeLine();
      savePrefs();
      if (wasReady) {
        addEntry('sys', 'The brain on this computer was unloaded. Pick it again to load it, which needs no internet.');
      } else {
        addEntry('sys', 'Download cancelled. I went back to jobs only. Pick “on this computer” again to try once more.', { warn: true });
      }
    });
  }

  /* ---------------- start ---------------- */

  window.JarvisLocal = {
    retryCpu: function (q, wrap) {
      if (B.retrying || B.device !== 'GPU') return;
      B.retrying = true;
      saveCpuOnly(true);
      killWorker();
      B.ready = false;
      B.loading = false;
      B.device = '';
      B.queued = q;
      B.drop = wrap || null;
      showBox(true);
      statusText('The GPU path gave no answer in 60 seconds. Switching to the CPU path now. It needs a second download of about 750 MB.');
      addEntry('sys', 'The GPU path is stuck on this graphics card, so I am using the slower CPU path instead. That needs one more download of about 750 MB, once.', { warn: true });
      startLoad();
    },
    ask: function (q) {
      if (B.ready) { if (window.JarvisChat) window.JarvisChat.askLocal(q); return true; }
      if (B.loading) { B.queued = q; return false; }
      return false;
    },
    send: function (msg) {
      if (!worker) return false;
      try { worker.postMessage(msg); return true; } catch (e) { return false; }
    },
    ready: function () { return B.ready; },
    loading: function () { return B.loading; },
    device: function () { return B.device; },
    fatal: function () { return B.fatal; }
  };

  ui.sel.value = state.brain;
  if (ui.forget) ui.forget.hidden = state.brain === 'off';
  if (state.brain === 'local') {
    showBox(true);
    startLoad();
  } else if (state.brain === 'online') {
    showBox(true);
    statusText('The online brain needs the internet for every answer. Only your question and the last 6 exchanges go to the free service.');
  }
})();
