/* Jarvis: the optional AI brain. Free public endpoints, no key, no account. */
window.JarvisAI = (function () {
  'use strict';

  var PER_CALL_MS = 8000;
  var TOTAL_MS = 16000;
  var MAX_QUESTION = 600;

  // Only the question is sent. No name, no notes, nothing from storage.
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

  function callOne(ep, question, ms) {
    var t = withTimeout(ms);
    var url, init;

    if (ep.kind === 'get') {
      url = ep.build(question);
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
          messages: [{ role: 'user', content: question }],
          max_tokens: 260,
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
      return text;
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
  function ask(question, onStage) {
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
      return callOne(ep, q, budget).then(function (text) {
        return { ok: true, text: text, source: ep.name, label: ep.label, tried: tried };
      }).catch(function () {
        return attempt(i + 1);
      });
    }

    return attempt(0);
  }

  return { ask: ask, endpoints: ENDPOINTS };
})();
