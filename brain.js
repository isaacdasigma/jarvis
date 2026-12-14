/* Jarvis: the numbers and the sums. No internet needed. */
'use strict';

/* The sites I can open. To add one site, add one line here: the words he may
   say, the name, and the address. Put the longer names first. */
var SITES = [
  { match: ['cursed arena llm', 'cursed arena ai', 'arena llm'], name: 'Cursed Arena LLM', url: 'https://isaacdasigma.github.io/cursed-arena-llm/' },
  { match: ['cursed arena', 'cursed arena game'], name: 'Cursed Arena', url: 'https://isaacdasigma.github.io/cursed-arena/' },
  { match: ['google mail', 'gmail', 'my email', 'my mail'], name: 'Gmail', url: 'https://mail.google.com/' },
  { match: ['online board games', 'board games', 'board game', 'boardhub', 'board hub', 'my games', 'games'], name: 'Online Board Games', url: 'https://isaacdasigma.github.io/online-board-games/' },
  { match: ['youtube', 'you tube'], name: 'YouTube', url: 'https://www.youtube.com/' },
  { match: ['google'], name: 'Google', url: 'https://www.google.com/' },
  { match: ['wikipedia', 'wiki'], name: 'Wikipedia', url: 'https://en.wikipedia.org/' },
  { match: ['github'], name: 'GitHub', url: 'https://github.com/' },
  { match: ['jarvis', 'your page', 'your site'], name: 'Jarvis', url: 'https://isaacdasigma.github.io/jarvis/' }
];

var GAMES = [
  { label: 'Online Board Games', url: 'https://isaacdasigma.github.io/online-board-games/' },
  { label: 'Cursed Arena', url: 'https://isaacdasigma.github.io/cursed-arena/' }
];

/* Find the site he named. Returns null when the words are not a site I know. */
function findSite(target) {
  var t = low(target);
  if (!t) return null;
  for (var i = 0; i < SITES.length; i++) {
    for (var k = 0; k < SITES[i].match.length; k++) {
      if (t === SITES[i].match[k] || t.indexOf(SITES[i].match[k]) !== -1) return SITES[i];
    }
  }
  return null;
}

/* “example.com” or “https://example.com/page” becomes a full address. */
function urlFromTarget(target) {
  var t = tidy(target).replace(/\s+/g, '');
  var m = t.match(/^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(\/[^\s]*)?$/i);
  if (!m) return null;
  return 'https://' + m[1].toLowerCase() + (m[2] || '/');
}

var JOB_LIST = [
  'the time and the date',
  'math: “what is 14 times 37”, “15% of 60”',
  'timers and reminders: “remind me in 10 minutes to …”',
  'notes: “remember that …”, “what did i say to remember”, “forget number 2”',
  'coin flip, dice roll, “pick one of a, b, c”',
  'spelling and counting: “spell banana”, “how many letters in extraordinary”',
  'open a site: “open youtube”, “open my games”, or a full web address',
  'the wake phrase: “jarvis, are you awake”',
  'the voice check: “only me” mode with a match score',
  'stop talking: “stop”, “quiet”, “shut up”',
  'the AI brain: online (free service) or on this computer'
];

function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function low(s) { return norm(s).toLowerCase(); }

function tidy(s) {
  return norm(s)
    .replace(/^[\s"'“”‘’]+/, '')
    .replace(/[\s"'“”‘’]+$/, '')
    .replace(/[.?!]+$/, '');
}

/* ---------------- math ---------------- */

function fmtNum(n) {
  if (!isFinite(n)) return null;
  if (Math.abs(n - Math.round(n)) < 1e-9) n = Math.round(n);
  var r = Math.round(n * 1e6) / 1e6;
  return r.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function evalExpr(src) {
  var tokens = [], i = 0;
  src = String(src);
  while (i < src.length) {
    var c = src.charAt(i);
    if (c === ' ' || c === '\t') { i++; continue; }
    if ((c >= '0' && c <= '9') || c === '.') {
      var j = i, dots = 0;
      while (j < src.length && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) {
        if (src[j] === '.') { dots++; if (dots > 1) return null; }
        j++;
      }
      var num = parseFloat(src.slice(i, j));
      if (!isFinite(num)) return null;
      tokens.push({ t: 'num', v: num });
      i = j;
      continue;
    }
    if ('+-*/^()'.indexOf(c) !== -1) { tokens.push({ t: c }); i++; continue; }
    return null;
  }
  if (!tokens.length) return null;

  var pos = 0;
  function peek() { return tokens[pos]; }

  function parseExpr() {
    var v = parseTerm();
    if (v === null) return null;
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      var op = tokens[pos++].t;
      var r = parseTerm();
      if (r === null) return null;
      v = op === '+' ? v + r : v - r;
    }
    return v;
  }
  function parseTerm() {
    var v = parseUnary();
    if (v === null) return null;
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      var op = tokens[pos++].t;
      var r = parseUnary();
      if (r === null) return null;
      if (op === '*') v = v * r;
      else { if (r === 0) return null; v = v / r; }
    }
    return v;
  }
  function parseUnary() {
    if (peek() && peek().t === '-') { pos++; var v = parseUnary(); return v === null ? null : -v; }
    if (peek() && peek().t === '+') { pos++; return parseUnary(); }
    return parsePower();
  }
  function parsePower() {
    var v = parsePrimary();
    if (v === null) return null;
    if (peek() && peek().t === '^') { pos++; var e = parseUnary(); if (e === null) return null; return Math.pow(v, e); }
    return v;
  }
  function parsePrimary() {
    var tk = peek();
    if (!tk) return null;
    if (tk.t === 'num') { pos++; return tk.v; }
    if (tk.t === '(') {
      pos++;
      var v = parseExpr();
      if (v === null) return null;
      if (!peek() || peek().t !== ')') return null;
      pos++;
      return v;
    }
    return null;
  }

  var out = parseExpr();
  if (out === null || pos !== tokens.length) return null;
  if (!isFinite(out)) return null;
  return out;
}

function wordsForSpeak(expr) {
  return expr
    .replace(/\*/g, ' times ')
    .replace(/\//g, ' divided by ')
    .replace(/\+/g, ' plus ')
    .replace(/-/g, ' minus ')
    .replace(/\^/g, ' to the power of ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tryMath(raw) {
  var t = low(raw);
  t = t.replace(/[?!]/g, ' ').replace(/[,]/g, '');
  t = t.replace(/^(please\s+)?(hey\s+jarvis\s+)?(so\s+)?/, '');
  t = t.replace(/^(what\s+(is|are)|whats|what's|how\s+much\s+(is|are)|calculate|compute|solve|work\s+out|the\s+answer\s+to|answer\s+to)\s+/, '');
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) return null;

  // square root
  var sr = t.match(/^(?:the\s+)?(?:square\s+root\s+of|sqrt\s+of)\s+(.+)$/);
  if (sr) {
    var base = evalExpr(sr[1].replace(/\s+/g, ''));
    if (base === null || base < 0) return null;
    var root = Math.sqrt(base);
    var rootStr = fmtNum(root);
    return { text: 'The square root of ' + fmtNum(base) + ' is ' + rootStr + '.', speech: 'The square root of ' + fmtNum(base) + ' is ' + rootStr + '.' };
  }

  // squared / cubed
  var pw = t.match(/^(?:what\s+is\s+)?(-?\d+(?:\.\d+)?)\s+(squared|cubed)$/);
  if (pw) {
    var baseNum = parseFloat(pw[1]);
    var power = pw[2] === 'squared' ? 2 : 3;
    var pv = fmtNum(Math.pow(baseNum, power));
    return { text: fmtNum(baseNum) + ' ' + pw[2] + ' = ' + pv, speech: fmtNum(baseNum) + ' ' + pw[2] + ' is ' + pv + '.' };
  }

  // percent of
  var pm = t.match(/^(\d+(?:\.\d+)?)\s*(?:%|percent|per\s*cent)\s*(?:of|off)\s+(.+)$/);
  if (pm) {
    var pInt = parseFloat(pm[1]);
    var pRest = evalExpr(
      pm[2].replace(/\bmultiplied\s+by\b/g, '*')
        .replace(/\btimes\b/g, '*')
        .replace(/\bplus\b/g, '+')
        .replace(/\bminus\b/g, '-')
        .replace(/\bdivided\s+by\b/g, '/')
        .replace(/\s+/g, '')
    );
    if (pRest === null) return null;
    var pVal = fmtNum((pInt / 100) * pRest);
    return { text: pInt + '% of ' + fmtNum(pRest) + ' is ' + pVal + '.', speech: pInt + ' percent of ' + fmtNum(pRest) + ' is ' + pVal + '.' };
  }

  // word operators
  var e = t
    .replace(/\bmultiplied\s+by\b/g, '*')
    .replace(/\btimes\b/g, '*')
    .replace(/\bplus\b/g, '+')
    .replace(/\bminus\b/g, '-')
    .replace(/\bsubtract\b/g, '-')
    .replace(/\badd\b/g, '+')
    .replace(/\bdivided\s+by\b/g, '/')
    .replace(/\bdivide\s+by\b/g, '/')
    .replace(/\bover\b/g, '/')
    .replace(/\bto\s+the\s+power\s+of\b/g, '^')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[xX](?=[0-9])/g, '*')
    .replace(/(\d)\s*[xX]\s*(?=\d)/g, '$1 * ')
    .replace(/[()]/g, function (m) { return m; })
    .replace(/\s+/g, '');

  if (!/[+\-*/^]/.test(e)) return null;
  if (!/^[0-9+\-*/^().]+$/.test(e)) return null;

  var val = evalExpr(e);
  if (val === null) return null;
  var shown = e.replace(/\*/g, ' × ').replace(/\//g, ' ÷ ').replace(/\+/g, ' + ').replace(/-/g, ' − ').replace(/\^/g, ' ^ ');
  var pretty = fmtNum(val);
  return {
    text: shown + ' = ' + pretty,
    speech: wordsForSpeak(e) + ' is ' + pretty.replace(/,/g, '') + '.'
  };
}
