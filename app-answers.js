/* Jarvis: the chat memory and the answers, on this computer or online. */
(function () {
  'use strict';

  var MEM_MAX = 6;       /* the online brain keeps 6 exchanges */
  var LOCAL_MEM = 3;     /* on this computer keeps 3, to keep the memory low */
  var Q_CLIP = 220;
  var A_CLIP = 300;
  var LOCAL_CLIP = 160;  /* a short input is lighter to read in */
  var STALL_MS = 90000;
  var TOTAL_MS = 240000;

  var SYS = (window.JarvisAI && window.JarvisAI.system) ||
    'You are Jarvis, a helper in a web page. Answer in short, plain English. Say plainly when you do not know.';

  var LOCAL_SYS = 'You are Jarvis. Answer in one or two short sentences, under 80 words. ' +
    'Say plainly when you do not know. Do not invent facts.';

  var mem = [];
  var askId = 0;
  var job = null;

  /* ---------------- the memory ---------------- */

  function clip(s, n) {
    var t = String(s || '').replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  }

  function memoryMessages(max, clipTo) {
    var list = max && mem.length > max ? mem.slice(mem.length - max) : mem;
    var qn = clipTo || Q_CLIP;
    var an = clipTo ? clipTo + 60 : A_CLIP;
    var out = [];
    list.forEach(function (e) {
      out.push({ role: 'user', content: clip(e.q, qn) });
      out.push({ role: 'assistant', content: clip(e.a, an) });
    });
    return out;
  }

  function remember(q, a) {
    mem.push({ q: clip(q, Q_CLIP), a: clip(a, A_CLIP) });
    if (mem.length > MEM_MAX) mem.splice(0, mem.length - MEM_MAX);
  }

  function addMeta(wrap, text, warn) {
    var b = wrap && wrap.querySelector ? wrap.querySelector('.bubble') : null;
    if (!b) return;
    var s = document.createElement('span');
    s.className = 'meta' + (warn ? ' warn' : '');
    s.textContent = text;
    b.appendChild(s);
  }

  /* ---------------- the end of an answer ---------------- */

  function clearTimers() {
    if (!job) return;
    clearTimeout(job.guard);
    clearTimeout(job.watch);
    clearInterval(job.stall);
  }

  function settle(speak, heard) {
    clearTimers();
    job = null;
    state.busy = false;
    if (speak) speakNow(speak);
    plainHeard(heard);
    setOrb(state.listenOn && state.mode === 'listen' && !Speech.isSpeaking() ? 'listening' : 'idle');
  }

  function failAsk(msg) {
    clearTimers();
    if (job && job.slot) job.slot.textContent = msg;
    if (job) addMeta(job.wrap, 'No answer was made up.', true);
    settle(msg, msg);
  }

  /* ---------------- on this computer ---------------- */

  function askLocal(q) {
    var L = window.JarvisLocal;
    if (!L || !L.ready()) return false;

    var id = ++askId;
    state.busy = true;
    setOrb('thinking');
    var wrap = addEntry('jarvis', 'Thinking on this computer…');
    var slot = wrap.querySelector('.bubble > div');
    plainHeard('Thinking on this computer. The page stays usable.');
    job = { id: id, q: q, wrap: wrap, slot: slot, text: '', started: Date.now(), last: Date.now(), painted: 0 };

    job.guard = setTimeout(function () {
      if (!job || job.id !== id) return;
      failAsk('The answer is taking too long on this computer. Try a shorter question.');
    }, TOTAL_MS);

    job.stall = setInterval(function () {
      if (!job || job.id !== id) return;
      if (Date.now() - job.last > STALL_MS) failAsk('This computer is slow to think of an answer. Try a shorter question.');
    }, 5000);

    /* The model runs on the CPU, so there is no GPU path to watch. */

    var messages = [{ role: 'system', content: LOCAL_SYS }]
      .concat(memoryMessages(LOCAL_MEM, LOCAL_CLIP))
      .concat([{ role: 'user', content: clip(q, 200) }]);
    if (!window.JarvisLocal.send({ type: 'ask', id: id, messages: messages })) {
      failAsk('The brain on this computer is not loaded. The jobs still work.');
      return false;
    }
    return true;
  }

  /* The worker answers through here. */
  function onMessage(m) {
    if (m.type === 'delta') {
      if (!job || job.id !== m.id) return;
      job.text = m.text || '';
      job.last = Date.now();
      if (job.watch) { clearTimeout(job.watch); job.watch = null; }
      var now = Date.now();
      if (now - job.painted > 130) {
        job.painted = now;
        job.slot.textContent = job.text;
        scrollDown();
      }
      return;
    }

    if (m.type === 'done') {
      if (!job || job.id !== m.id) return;
      var text = m.text || job.text || '';
      var secs = ((Date.now() - job.started) / 1000).toFixed(1);
      var name = (window.JarvisLocal && window.JarvisLocal.name && window.JarvisLocal.name()) || 'on this computer';
      job.slot.textContent = text;
      addMeta(job.wrap, 'answered on this computer, ' + name + ' (' + secs + ' s)' +
        (m.cut ? ' I stopped it at 80 words.' : ''));
      remember(job.q, text);
      settle(text, 'Answered on this computer.');
      return;
    }

    if (m.type === 'error' && job && job.id === m.id) {
      failAsk('The brain on this computer did not answer: ' + (m.message || 'unknown reason') + '. The jobs still work.');
    }
  }

  /* ---------------- online ---------------- */

  function askOnline(q) {
    var id = ++askId;
    state.busy = true;
    setOrb('thinking');
    var wrap = addEntry('jarvis', 'Thinking online…');
    var slot = wrap.querySelector('.bubble > div');
    plainHeard('Sending your question to a free public AI…');
    job = { id: id, q: q, wrap: wrap, slot: slot, text: '', started: Date.now(), last: Date.now(), painted: 0 };
    var settled = false;

    function done(result) {
      if (settled) return;
      settled = true;
      clearTimers();
      var secs = ((Date.now() - (job ? job.started : Date.now())) / 1000).toFixed(1);
      if (result && result.ok) {
        slot.textContent = result.text;
        addMeta(wrap, 'answered online (' + result.label + ', ' + secs + ' s)');
        remember(q, result.text);
        settle(result.text, 'Answered online by ' + result.label + '.');
        return;
      }
      slot.textContent = 'The online brain is not answering right now. The jobs still work.';
      addMeta(wrap, 'Tried ' + (result && result.tried && result.tried.length ? result.tried.join(', ') : 'the free services') +
        ' with no reply. No answer was made up.', true);
      settle('The online brain is not answering right now. The jobs still work.', 'Online AI is not answering. Jobs still work.');
    }

    job.guard = setTimeout(function () { done({ ok: false, tried: [] }); }, 21000);
    job.stall = setInterval(function () { /* nothing to watch online */ }, 5000);

    var chain;
    try {
      chain = AI.ask(q, function (ep) { plainHeard('Sending your question to ' + ep.label + '…'); }, memoryMessages());
    } catch (e) {
      chain = Promise.reject(e);
    }
    if (!chain || typeof chain.then !== 'function') chain = Promise.reject(new Error('bad chain'));
    chain.then(done).catch(function () { done({ ok: false, tried: [] }); });
  }

  /* ---------------- the door the page uses ---------------- */

  function ask(question) {
    var q = String(question || '').replace(/\s+/g, ' ').trim();
    if (!q) return;
    if (state.busy) {
      addEntry('jarvis', 'I am still working on the last answer. Give me a moment.', { meta: 'One question at a time.' });
      return;
    }
    if (state.brain === 'local') {
      var L = window.JarvisLocal;
      if (L && L.ready()) { askLocal(q); return; }
      if (L && L.loading()) {
        addEntry('jarvis', 'The brain is still downloading. I will answer that question as soon as it is ready.', {
          meta: 'Watch the line under the settings for the real byte count.'
        });
        plainHeard('Still downloading. I will answer when it is ready.');
        return;
      }
      var why = (L && L.why && L.why()) || 'The brain on this computer is not loaded. Pick it in the Brain menu.';
      addEntry('jarvis', why, { meta: 'No answer was made up.', warn: true });
      speakNow(why);
      plainHeard('The brain on this computer is not loaded.');
      return;
    }
    if (state.brain === 'online') { askOnline(q); return; }
    addEntry('jarvis', 'The AI brain is off. Pick online or on this computer in the Brain menu.', { meta: 'Jobs only.' });
  }

  window.JarvisAsk = { onMessage: onMessage };
  window.JarvisChat = { ask: ask, askLocal: askLocal, memory: function () { return memoryMessages(); } };

  var forget = document.getElementById('forgetChatBtn');
  if (forget) {
    forget.addEventListener('click', function () {
      mem = [];
      addEntry('sys', 'Chat memory cleared. I will not use the last exchanges again.');
    });
  }
})();
