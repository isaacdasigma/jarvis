/* Jarvis: the brain menu, the model download, and the worker that holds one model. */
(function () {
  'use strict';

  var ui = {
    sel: document.getElementById('brainSel'),
    box: document.getElementById('brainBox'),
    status: document.getElementById('brainStatus'),
    bar: document.getElementById('brainBar'),
    bytes: document.getElementById('brainBytes'),
    load: document.getElementById('brainLoad'),
    cancel: document.getElementById('brainCancel'),
    free: document.getElementById('brainFree'),
    hint: document.getElementById('brainHint'),
    forget: document.getElementById('forgetChatBtn')
  };
  if (!ui.sel || !ui.box) return;

  /* The real sizes of the 4-bit ONNX files. Nothing else big comes with them. */
  var MODELS = {
    small: { name: 'super small', id: 'HuggingFaceTB/SmolLM2-360M-Instruct', mb: 390 },
    tiny: { name: 'tiny', id: 'HuggingFaceTB/SmolLM2-135M-Instruct', mb: 180 }
  };

  var HINT_FREE = 'If the page gets slow, press “Free memory”. That frees the memory the brain holds, and the jobs keep working. ' +
    'The next answer needs the download again, unless the browser kept the file in its cache.';

  var worker = null;
  var B = { state: 'idle', key: '', fatal: '', queued: '', total: 0, got: 0 };

  function model(key) { return MODELS[key] || MODELS.small; }
  function mbText(n) { return Math.round(n / 1048576) + ' MB'; }
  function showBox(on) { ui.box.hidden = !on; }

  function statusText(t, warn) {
    ui.status.textContent = t;
    ui.box.classList.toggle('warn', !!warn);
  }

  function hint(on, text) {
    if (!ui.hint) return;
    ui.hint.hidden = !on;
    if (text) ui.hint.textContent = text;
  }

  function buttons(load, cancel, free) {
    if (ui.load) ui.load.hidden = !load;
    ui.cancel.hidden = !cancel;
    if (ui.free) ui.free.hidden = !free;
  }

  function barOn(on) {
    ui.bar.hidden = !on;
    ui.bar.value = 0;
    ui.bytes.textContent = on ? '0 MB' : '';
  }

  function confirmText(key) {
    var m = model(key);
    var t = 'The ' + m.name + ' brain needs about ' + m.mb + ' MB for the first download. A small laptop may struggle with it, ' +
      'so keep this tab alone while it loads. Press “Load it” to start.';
    try {
      var gb = navigator.deviceMemory;
      if (gb && gb <= 4 && key === 'small') {
        t += ' This browser reports about ' + gb + ' GB of memory, so the tiny brain is the safer pick.';
      }
    } catch (e) { /* ignore */ }
    return t;
  }

  function readyLine() {
    return 'The ' + model(B.key).name + ' brain is ready. It runs on the CPU and answers with no internet.';
  }

  /* Stop the worker for good, after asking it to drop the tensors. The page then holds no model. */
  function stopWorker() {
    var w = worker;
    worker = null;
    B.state = 'idle';
    B.key = '';
    B.queued = '';
    if (!w) return;
    w.onmessage = null;
    w.onerror = null;
    try { w.postMessage({ type: 'unload' }); } catch (e) { /* ignore */ }
    setTimeout(function () { try { w.terminate(); } catch (e) { /* ignore */ } }, 400);
  }

  function loadFailed(text) {
    stopWorker();
    B.state = 'failed';
    B.fatal = text;
    showBox(true);
    statusText(text, true);
    barOn(false);
    buttons(true, false, false);
    if (ui.load) ui.load.textContent = 'Try again';
    hint(false);
  }

  function spawn(key) {
    try { worker = new Worker('local-brain.js', { type: 'module' }); } catch (e) { worker = null; }
    if (!worker) { loadFailed('This browser cannot start a worker for the brain. The jobs still work.'); return; }
    worker.onmessage = onMsg;
    worker.onerror = function (ev) {
      if (B.state === 'ready') return;
      if (ev && ev.preventDefault) ev.preventDefault();
      loadFailed('I could not load the brain. The first download needs the internet, so check the connection, then press “Try again”. The jobs still work.');
    };
    worker.postMessage({ type: 'load', id: model(key).id });
  }

  function startLoad() {
    var key = B.key || state.brainSize;
    if (!window.Worker) { loadFailed('This browser cannot run a brain in a worker. The jobs still work.'); return; }
    stopWorker();
    B.key = key;
    B.state = 'loading';
    B.fatal = '';
    B.got = 0;
    showBox(true);
    barOn(true);
    buttons(false, true, false);
    ui.cancel.textContent = 'Cancel download';
    hint(true, HINT_FREE);
    statusText('Downloading the ' + model(key).name + ' brain: ' + model(key).mb + ' MB, this once. Keep this tab open.', true);
    spawn(key);
  }

  function onMsg(e) {
    var m = e.data || {};

    if (m.type === 'status') { statusText(m.text, true); return; }

    if (m.type === 'progress') {
      B.got = m.loaded || 0;
      var pct = m.total ? Math.min(100, Math.round((m.loaded / m.total) * 100)) : 0;
      ui.bar.value = pct;
      ui.bytes.textContent = mbText(B.got) + ' of ' + (m.total ? mbText(m.total) : '?') + ' (' + pct + '%)';
      statusText('Downloading the ' + model(B.key).name + ' brain: ' +
        (m.total ? mbText(m.total) : 'about ' + model(B.key).mb + ' MB') + ', this once. Keep this tab open.', true);
      return;
    }

    if (m.type === 'ready') {
      B.state = 'ready';
      B.fatal = '';
      B.total = m.total || 0;
      B.got = 0;
      barOn(false);
      buttons(false, false, true);
      statusText(readyLine(), false);
      hint(true, HINT_FREE);
      if (window.addEntry) {
        addEntry('sys', 'The ' + model(B.key).name + ' brain on this computer is ready in ' +
          (B.total / 1000).toFixed(1) + ' s. It keeps working with no internet from now on.');
      }
      if (B.queued) {
        var q = B.queued;
        B.queued = '';
        if (window.JarvisChat) window.JarvisChat.ask(q);
      }
      return;
    }

    if (m.type === 'error' && (m.fatal || m.id === 0)) {
      loadFailed('I could not load the brain. The first download needs the internet, so check the connection, then press “Try again”. The jobs still work.');
      return;
    }

    if (window.JarvisAsk && window.JarvisAsk.onMessage) window.JarvisAsk.onMessage(m);
  }

  function showConfirm(key) {
    B.key = key;
    B.state = 'confirm';
    B.fatal = '';
    showBox(true);
    statusText(confirmText(key), true);
    barOn(false);
    buttons(true, true, false);
    if (ui.load) ui.load.textContent = 'Load it';
    ui.cancel.textContent = 'Cancel';
    hint(true, 'Nothing downloads until you press “Load it”.');
  }

  function showReady() {
    showBox(true);
    statusText(readyLine(), false);
    barOn(false);
    buttons(false, false, true);
    hint(true, HINT_FREE);
  }

  function setBrain(value) {
    var next = value === 'local-small' || value === 'local-tiny' ? 'local' : value;
    if (next !== 'off' && next !== 'online' && next !== 'local') next = 'off';
    var key = value === 'local-tiny' ? 'tiny' : value === 'local-small' ? 'small' : state.brainSize;

    state.brain = next;
    state.aiOn = next !== 'off';
    if (next === 'local') state.brainSize = key;
    ui.sel.value = next === 'local' ? 'local-' + state.brainSize : next;
    updateModeLine();
    savePrefs();
    if (ui.forget) ui.forget.hidden = next === 'off';

    if (next === 'local') {
      if (B.state === 'ready' && B.key === state.brainSize) { showReady(); return; }
      if (B.state === 'loading' && B.key === state.brainSize) return;
      /* One model at a time: drop the old one before the new one is chosen. */
      stopWorker();
      showConfirm(state.brainSize);
      return;
    }

    stopWorker();
    if (next === 'online') {
      showBox(true);
      statusText('The online brain needs the internet for every answer. Only your question and the last 6 exchanges go to the free service.', false);
      barOn(false);
      buttons(false, false, false);
      hint(false);
      return;
    }
    showBox(false);
    statusText('');
    barOn(false);
    buttons(false, false, false);
    hint(false);
  }

  ui.sel.addEventListener('change', function () {
    var value = ui.sel.value;
    var before = state.brain;
    setBrain(value);
    if (value === 'local-small' || value === 'local-tiny') {
      addEntry('sys', 'Brain: on this computer, ' + model(state.brainSize).name + '. It is a small model that runs in this page. ' +
        'Nothing downloads until you press “Load it”.');
    } else if (value === 'online') {
      addEntry('sys', 'Brain: online, a free public AI service. That needs the internet.');
    } else {
      addEntry('sys', 'Brain off. Jobs only, and nothing leaves this page.');
      if (before === 'local') addEntry('sys', 'The brain on this computer was unloaded, so its memory is free again.');
    }
  });

  if (ui.load) {
    ui.load.addEventListener('click', function () {
      if (B.state === 'confirm' || B.state === 'failed') startLoad();
    });
  }

  ui.cancel.addEventListener('click', function () {
    var got = B.got;
    var was = B.state === 'ready' ? model(B.key).name : '';
    stopWorker();
    B.state = 'idle';
    B.fatal = '';
    state.brain = 'off';
    state.aiOn = false;
    ui.sel.value = 'off';
    if (ui.forget) ui.forget.hidden = true;
    updateModeLine();
    savePrefs();
    showBox(true);
    barOn(false);
    buttons(false, false, false);
    hint(false);
    if (got) {
      statusText('Download stopped at ' + mbText(got) + '. Nothing is loaded now, so only the jobs work. Pick a brain in the menu to try again.', false);
      addEntry('sys', 'Download stopped at ' + mbText(got) + '. Nothing is loaded, so the memory is free. Pick a brain in the menu when you want one.', { warn: true });
    } else if (was) {
      statusText('The ' + was + ' brain was unloaded. Only the jobs work now.', false);
      addEntry('sys', 'The ' + was + ' brain was unloaded, so its memory is free again.');
    } else {
      statusText('Cancelled. Nothing was downloaded, and only the jobs work.', false);
      addEntry('sys', 'Cancelled. Nothing was downloaded. The jobs still work.');
    }
  });

  if (ui.free) {
    ui.free.addEventListener('click', function () {
      var was = B.state === 'ready' ? model(B.key).name : '';
      stopWorker();
      B.state = 'idle';
      B.fatal = '';
      state.brain = 'off';
      state.aiOn = false;
      ui.sel.value = 'off';
      if (ui.forget) ui.forget.hidden = true;
      updateModeLine();
      savePrefs();
      showBox(true);
      barOn(false);
      buttons(false, false, false);
      statusText('Memory freed. The ' + was + ' brain is gone from this page, so only the jobs work now. ' +
        'The next answer needs the download again, unless the browser kept the file in its cache.', false);
      hint(true, HINT_FREE);
      addEntry('sys', 'Freed the memory the ' + was + ' brain used. The jobs still work. Pick a brain in the menu when you want one again; ' +
        'the browser may have kept the file, so it may not need the download.');
    });
  }

  /* ---------------- the door the page uses ---------------- */

  window.JarvisLocal = {
    ready: function () { return B.state === 'ready'; },
    loading: function () { return B.state === 'loading'; },
    name: function () { return B.state === 'ready' ? model(B.key).name : ''; },
    why: function () {
      if (B.fatal) return B.fatal;
      if (B.state === 'confirm') {
        return 'The ' + model(B.key).name + ' brain is not loaded yet. Press “Load it” under the settings to download it, or pick another brain.';
      }
      if (B.state === 'failed') return 'The brain on this computer did not load. Press “Try again” under the settings.';
      return 'The brain on this computer is not loaded. Pick it in the Brain menu.';
    },
    ask: function (q) {
      if (B.state === 'ready') { if (window.JarvisChat) window.JarvisChat.askLocal(q); return true; }
      if (B.state === 'loading') { B.queued = q; return false; }
      return false;
    },
    send: function (msg) {
      if (!worker) return false;
      try { worker.postMessage(msg); return true; } catch (e) { return false; }
    }
  };

  /* ---------------- start ---------------- */

  ui.sel.value = state.brain === 'local' ? 'local-' + state.brainSize : state.brain;
  if (ui.forget) ui.forget.hidden = state.brain === 'off';
  if (state.brain === 'local') {
    showConfirm(state.brainSize);
  } else if (state.brain === 'online') {
    showBox(true);
    statusText('The online brain needs the internet for every answer. Only your question and the last 6 exchanges go to the free service.', false);
  }
})();
