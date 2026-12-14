/* Jarvis: the brain on this computer. One small model at a time, on the CPU, in a module Web Worker. */
'use strict';

var CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
var MAX_TOKENS = 160;
var MAX_WORDS = 80;

var tf = null;
var gen = null;
var modelId = '';
var busy = false;
var files = {};
var cut = false;
var crit = null;

function say(m) { self.postMessage(m); }

function totalBytes() {
  var loaded = 0, total = 0;
  for (var k in files) { loaded += files[k].loaded; total += files[k].total; }
  return { loaded: loaded, total: total };
}

function onProgress(p) {
  if (!p) return;
  if (p.status !== 'initiate' && p.status !== 'download' && p.status !== 'progress') return;
  var name = p.file || p.name || 'file';
  var rec = files[name] || (files[name] = { loaded: 0, total: 0 });
  if (typeof p.total === 'number' && p.total > 0) rec.total = p.total;
  if (typeof p.loaded === 'number' && p.loaded > 0) rec.loaded = p.loaded;
  var t = totalBytes();
  say({ type: 'progress', loaded: t.loaded, total: t.total });
}

/* Drop the tensors now. The page stops this worker right after, which gives the rest back. */
function drop() {
  var had = !!gen;
  if (gen) {
    try {
      if (typeof gen.dispose === 'function') gen.dispose();
      else if (gen.model && typeof gen.model.dispose === 'function') gen.model.dispose();
    } catch (e) { /* ignore */ }
  }
  gen = null;
  modelId = '';
  files = {};
  busy = false;
  crit = null;
  if (had) say({ type: 'unloaded' });
}

function load(id) {
  var t0 = Date.now();
  if (gen || modelId) drop();
  files = {};
  say({ type: 'status', text: 'Fetching the small model library…' });

  return import(CDN).then(function (lib) {
    tf = lib;
    var env = tf.env;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    /* One thread keeps the memory low. It is slower, but this is a small laptop. */
    if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
      env.backends.onnx.wasm.numThreads = 1;
    }
    return tf.pipeline('text-generation', id, {
      device: 'wasm',
      dtype: 'q4',
      progress_callback: onProgress
    });
  }).then(function (pipe) {
    gen = pipe;
    modelId = id;
    say({ type: 'ready', model: id, total: Date.now() - t0, bytes: totalBytes().total });
  }).catch(function (err) {
    drop();
    say({ type: 'error', id: 0, fatal: true, message: String((err && err.message) || err) });
  });
}

function words(s) {
  var t = String(s || '').trim();
  return t ? t.split(/\s+/).length : 0;
}

function tidyAnswer(raw) {
  var t = String(raw || '').replace(/<\|[^|]*\|>/g, '').replace(/^\s*(?:jarvis|assistant)\s*:\s*/i, '').trim();
  t = t.replace(/^["“]([\s\S]*)["”]$/, '$1').trim();
  if (words(t) > MAX_WORDS) {
    var parts = t.split(/(?<=[.!?])\s+/);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      if (words(out + ' ' + parts[i]) > MAX_WORDS) break;
      out += (out ? ' ' : '') + parts[i];
    }
    if (!out) out = t.split(/\s+/).slice(0, MAX_WORDS).join(' ') + '…';
    t = out.trim();
  }
  return t;
}

function ask(id, messages) {
  if (!gen) { say({ type: 'error', id: id, message: 'The model is not loaded.' }); return; }
  if (busy) { say({ type: 'error', id: id, message: 'I am still answering the last question.' }); return; }
  busy = true;
  cut = false;
  var text = '';
  var started = Date.now();

  var streamer = null;
  try {
    crit = new tf.InterruptableStoppingCriteria();
    streamer = new tf.TextStreamer(gen.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: function (piece) {
        text += piece;
        say({ type: 'delta', id: id, text: text });
        if (words(text) > MAX_WORDS + 8) {
          cut = true;
          try { crit.interrupt(); } catch (e) { /* ignore */ }
        }
      }
    });
  } catch (e) {
    crit = null;
    streamer = null;
  }

  var opts = { max_new_tokens: MAX_TOKENS, do_sample: false, repetition_penalty: 1.1 };
  if (streamer) opts.streamer = streamer;
  if (crit) opts.stopping_criteria = crit;

  gen(messages, opts).then(function (out) {
    if (!text) {
      var g = out && out[0] && out[0].generated_text;
      text = Array.isArray(g) ? ((g[g.length - 1] && g[g.length - 1].content) || '') : String(g || '');
    }
    var final = tidyAnswer(text);
    if (!final) {
      say({ type: 'error', id: id, message: 'The model gave an empty answer.' });
    } else {
      say({ type: 'done', id: id, text: final, ms: Date.now() - started, cut: cut, words: words(final) });
    }
    busy = false;
  }, function (err) {
    if (text && tidyAnswer(text)) {
      say({ type: 'done', id: id, text: tidyAnswer(text), ms: Date.now() - started, cut: true, words: words(text) });
    } else {
      say({ type: 'error', id: id, message: String((err && err.message) || err) });
    }
    busy = false;
  });
}

self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type === 'load') {
    load(String(m.id || ''));
  } else if (m.type === 'ask') {
    ask(m.id, m.messages);
  } else if (m.type === 'unload') {
    drop();
  } else if (m.type === 'cancel') {
    try { if (crit && crit.interrupt) crit.interrupt(); } catch (err) { /* ignore */ }
  }
};
