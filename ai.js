/* Jarvis: the optional AI brain. Free public endpoints, no key, no account. */
window.JarvisAI = (function () {
  'use strict';

  var PER_CALL_MS = 8000;
  var TOTAL_MS = 16000;
  var MAX_QUESTION = 600;
  var MAX_WORDS = 120;
  var MAX_HISTORY = 12;

  var SYSTEM = 'You are Jarvis, a helper in a web page on a small computer. Answer in short, plain English: ' +
    'three sentences or fewer, under 80 words, unless asked to explain more. Say plainly when you do not know. ' +
    'Do not invent facts, links or numbers. Do not use lists unless asked.';

  function words(s) {
    var t = String(s || '').trim();
    return t ? t.split(/\s+/).length : 0;
  }

  function capWords(raw) {
    var t = clean(raw);
    if (words(t) <= MAX_WORDS) return t;
    var parts = t.split(/(?<=[.!?])\s+/);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      if (words(out + ' ' + parts[i]) > MAX_WORDS) break;
      out += (out ? ' ' : '') + parts[i];
    }
    if (!out) out = t.split(/\s+/).slice(0, MAX_WORDS).join(' ') + '…';
    return out.trim();
  }

  /* One plain text prompt for the free GET service: it takes no message list. */
  function promptFor(question, history) {
    var lines = [SYSTEM];
    if (history && history.length) {
      lines.push('Earlier talk:');
      history.slice(-MAX_HISTORY).forEach(function (m) {
        lines.push((m.role === 'user' ? 'He: ' : 'You: ') + m.content);
      });
    }
    lines.push('He: ' + question);
    lines.push('You:');
    return lines.join('\n');
  }

  function messagesFor(question, history) {
    var out = [{ role: 'system', content: SYSTEM }];
    (history || []).slice(-MAX_HISTORY).forEach(function (m) {
      if (m && m.role && m.content) out.push({ role: m.role, content: String(m.content).slice(0, 400) });
    });
    out.push({ role: 'user', content: question });
    return out;
  }

  // Only the question and the last 6 exchanges are sent. No name, no notes, nothing else from storage.
  var ENDPOINTS = [
    {
      name: 'pollinations',
      label: 'Pollinations',
      kind: 'get',
      build: function (q) {
        return 'https://text.pollinations.ai/' + encodeURIComponent(q) + '?seed=' + Math.floor(Math.random() * 1e6);
      }
    },
    {
      name: 'freeapillm',
      label: 'FreeAPILLM',
      kind: 'post',
      url: 'https://api.freeapillm.com/v1/chat/completions'
    },
    {
      name: 'apiaifree',
      label: 'APIAIFree',
      kind: 'post',
      url: 'https://api.apiaifree.com/v1/chat/completions'
    }
  ];

  function withTimeout(ms) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, ms);
    return {
      signal: ctrl ? ctrl.signal : undefined,
      clear: function () { clearTimeout(timer); }
    };
  }

  function looksLikeError(text) {
    if (!text) return true;
    var t = text.trim();
    if (t.length < 2) return true;
    if (/^\{[\s\S]*"error"[\s\S]*\}$/.test(t)) return true;
    if (/free limit reached|rate limit|retry after|unauthorized|payment required/i.test(t) && t.length < 260) return true;
    if (/^\s*(error|sorry,? but)\b/i.test(t) && t.length < 120) return true;
    return false;
  }

  function clean(text) {
    return String(text || '')
      .replace(/\r/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function callOne(ep, question, history, ms) {
    var t = withTimeout(ms);
    var url, init;

    if (ep.kind === 'get') {
      url = ep.build(promptFor(question, history));
      init = { method: 'GET', mode: 'cors', cache: 'no-store', signal: t.signal };
    } else {
      url = ep.url;
      init = {
        method: 'POST',
        mode: 'cors',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'free-ai',
          messages: messagesFor(question, history),
          max_tokens: 300,
          temperature: 0.6
        }),
        signal: t.signal
      };
    }

    return fetch(url, init).then(function (res) {
      if (!res.ok) throw new Error('http ' + res.status);
      return res.text();
    }).then(function (body) {
      t.clear();
      var text = body;
      if (ep.kind === 'post') {
        var data;
        try { data = JSON.parse(body); } catch (e) { throw new Error('bad json'); }
        if (!data || !data.choices || !data.choices[0] || !data.choices[0].message) throw new Error('no answer');
        text = data.choices[0].message.content;
      }
      text = clean(text);
      if (looksLikeError(text)) throw new Error('bad answer');
      return capWords(text);
    }).catch(function (err) {
      t.clear();
      throw err;
    });
  }

  /**
   * Ask the free endpoints in order. Resolves to:
   * { ok: true, text, source, label, tried }
   * { ok: false, tried, reason }
   */
  function ask(question, onStage, history) {
    var q = String(question || '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION);
    var started = Date.now();
    var tried = [];

    if (!q) return Promise.resolve({ ok: false, tried: tried, reason: 'empty question' });
    if (typeof fetch !== 'function') {
      return Promise.resolve({ ok: false, tried: tried, reason: 'this browser has no fetch' });
    }

    function attempt(i) {
      if (i >= ENDPOINTS.length) {
        return Promise.resolve({ ok: false, tried: tried, reason: 'no endpoint answered' });
      }
      var left = TOTAL_MS - (Date.now() - started);
      if (left < 1200) {
        return Promise.resolve({ ok: false, tried: tried, reason: 'ran out of time' });
      }
      var ep = ENDPOINTS[i];
      var budget = Math.min(PER_CALL_MS, left);
      tried.push(ep.label);
      if (onStage) { try { onStage(ep, i); } catch (e) { /* ignore */ } }
      return callOne(ep, q, history, budget).then(function (text) {
        return { ok: true, text: text, source: ep.name, label: ep.label, tried: tried };
      }).catch(function () {
        return attempt(i + 1);
      });
    }

    return attempt(0);
  }

  return { ask: ask, endpoints: ENDPOINTS, system: SYSTEM };
})();
