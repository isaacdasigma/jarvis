/* Jarvis: the brain that runs on this computer. A module Web Worker, so the page stays alive. */
'use strict';

var CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
var MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
var MAX_TOKENS = 320;
var MAX_WORDS = 120;

var tf = null;
var gen = null;
var device = 'CPU';
var crit = null;
var busy = false;
var files = {};
var cut = false;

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

function gpuReady() {
  return new Promise(function (resolve) {
    if (!navigator.gpu) { resolve(null); return; }
    navigator.gpu.requestAdapter().then(function (a) {
      if (!a) { resolve(null); return; }
      resolve({ f16: a.features.has('shader-f16') });
    }, function () { resolve(null); });
  });
}

function build(dev, dtype) {
  var t0 = Date.now();
  return tf.pipeline('text-generation', MODEL, {
    device: dev,
    dtype: dtype,
    progress_callback: onProgress
  }).then(function (pipe) {
    gen = pipe;
    return Date.now() - t0;
  });
}

function start(forceCpu) {
  var t0 = Date.now();
  say({ type: 'status', text: 'Fetching the small model library…' });
  return import(CDN).then(function (lib) {
    tf = lib;
    var env = tf.env;
    env.allowLocalModels = false;
    env.useBrowserCache = true;
    if (env.backends && env.backends.onnx && env.backends.onnx.wasm) {
      env.backends.onnx.wasm.numThreads = 1;
    }
    return forceCpu ? null : gpuReady();
  }).then(function (gpu) {
    /* fp16 shaders are optional, so the 4-bit fp16 build only runs on a GPU that has them. */
    var dtype = gpu && gpu.f16 ? 'q4f16' : 'q4';
    device = gpu ? 'GPU' : 'CPU';
    say({ type: 'plan', device: device, dtype: dtype, mb: gpu && gpu.f16 ? 461 : 750 });
    return build(gpu ? 'webgpu' : 'wasm', dtype).catch(function (err) {
      if (!gpu) throw err;
      say({ type: 'fallback', text: 'The GPU path did not start. I am switching to the slower CPU path.' });
      device = 'CPU';
      say({ type: 'plan', device: 'CPU', dtype: 'q4', mb: 750 });
      return build('wasm', 'q4');
    });
  }).then(function (ms) {
    say({ type: 'ready', device: device, ms: ms, total: Date.now() - t0 });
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
        if (words(text) > MAX_WORDS + 12) {
          cut = true;
          try { crit.interrupt(); } catch (e) { /* ignore */ }
        }
      }
    });
  } catch (e) {
    crit = null;
    streamer = null;
  }

  var opts = { max_new_tokens: MAX_TOKENS, do_sample: false };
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
      say({ type: 'done', id: id, text: final, ms: Date.now() - started, cut: cut, tokens: MAX_TOKENS });
    }
    busy = false;
  }, function (err) {
    if (text && tidyAnswer(text)) {
      say({ type: 'done', id: id, text: tidyAnswer(text), ms: Date.now() - started, cut: true });
    } else {
      say({ type: 'error', id: id, message: String((err && err.message) || err) });
    }
    busy = false;
  });
}

self.onmessage = function (e) {
  var m = e.data || {};
  if (m.type === 'load') {
    start(!!m.forceCpu).catch(function (err) {
      say({ type: 'error', id: 0, fatal: true, message: String((err && err.message) || err) });
    });
  } else if (m.type === 'ask') {
    ask(m.id, m.messages);
  } else if (m.type === 'cancel') {
    try { if (crit && crit.interrupt) crit.interrupt(); } catch (err) { /* ignore */ }
  }
};
