/* Jarvis: the time, the date, timers, notes, and the dispatcher. */
/* ---------------- durations / timers ---------------- */

var UNIT_MS = { second: 1000, minute: 60000, hour: 3600000 };

function parseDuration(text) {
  var re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|minutes?|mins?|min|seconds?|secs?|sec)\b/g;
  var total = 0, matched = false, lastEnd = 0, m;
  while ((m = re.exec(text)) !== null) {
    var n = parseFloat(m[1]);
    var unit = m[2].toLowerCase();
    var base = unit.indexOf('hour') === 0 || unit === 'hr' || unit === 'hrs' ? UNIT_MS.hour
      : unit.indexOf('min') === 0 ? UNIT_MS.minute
      : UNIT_MS.second;
    total += n * base;
    matched = true;
    lastEnd = re.lastIndex;
  }
  if (!matched) return null;
  return { ms: Math.round(total), end: lastEnd };
}

function humanDuration(ms) {
  var s = Math.round(ms / 1000);
  var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  var parts = [];
  if (h) parts.push(h + (h === 1 ? ' hour' : ' hours'));
  if (m) parts.push(m + (m === 1 ? ' minute' : ' minutes'));
  if (sec) parts.push(sec + (sec === 1 ? ' second' : ' seconds'));
  return parts.join(' ') || '0 seconds';
}

/* ---------------- money / misc lists ---------------- */

function fmtClock(d) {
  var h = d.getHours(), m = d.getMinutes();
  var suffix = h >= 12 ? 'PM' : 'AM';
  var hh = h % 12; if (hh === 0) hh = 12;
  var mm = m < 10 ? '0' + m : String(m);
  return hh + ':' + mm + ' ' + suffix;
}

function fmtDate(d) {
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
}

function numberWordIndex(word) {
  var words = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  var i = words.indexOf(word);
  return i === -1 ? null : i;
}

function splitOptions(rest) {
  var cleaned = tidy(rest)
    .replace(/^(?:these|the following|my)\s+/, '')
    .replace(/^(?:one\s+of|from|of|between)\s+/, '')
    .replace(/^:\s*/, '');
  return cleaned
    .split(/\s*(?:,|\bor\b|\band\b|\/|\|)\s*/i)
    .map(function (s) { return tidy(s); })
    .filter(function (s) { return s.length > 0; });
}

/* ---------------- the matcher ---------------- */

function handle(input, ctx) {
  ctx = ctx || {};
  var raw = norm(input);
  var t = low(raw);
  if (!t) return null;
  /* Opening a site runs first. The other jobs and the AI brain never see it. */
  var open = handleOpen(raw, t);
  if (open) return open;
  var said = handleSay(raw, t, ctx);
  return said || handleDo(raw, t, ctx);
}

function handleSay(raw, t, ctx) {

  /* stop / quiet / shut up */
  if (/^(?:jarvis[, ]+)?(?:please\s+)?(?:stop|quiet|shut up|be quiet|silence|hush|pause|stop talking|stop it)\b[.!]*$/.test(t) ||
      /^(?:jarvis[, ]+)?(?:stop|shut up|be quiet)(?:\s+(?:talking|speaking|now))?[.!]*$/.test(t)) {
    return { text: 'Stopped.', speech: 'Stopped.', action: 'stop' };
  }

  /* timers: cancel */
  if (/(?:cancel|stop|clear|delete)\s+(?:all\s+)?(?:the\s+)?(?:timers?|reminders?|alarms?)/.test(t) ||
      /^(?:jarvis[, ]+)?(?:cancel|stop)\s+(?:the\s+)?(?:timer|reminder|alarm)$/.test(t)) {
    return { action: 'cancelTimers', text: 'Timers cleared. I cancelled every timer and reminder.', speech: 'Timers cleared.' };
  }

  /* what can you do */
  if (/what can you do|what do you do|your (?:real )?(?:jobs|skills|features)|help me|list your (?:jobs|skills|features)|^help$|what can i (?:ask|say)|how do i use you|commands/.test(t)) {
    var lines = JOB_LIST.slice();
    lines.unshift('I do these jobs with no internet:');
    return {
      text: 'I do these jobs with no internet, and nothing else.',
      lines: lines,
      speech: 'I do these jobs with no internet: the time and date, math, timers and reminders, notes, coin flip, dice and picking, spelling and counting, opening a site, and stopping. Say: what can you do, any time.',
      meta: ctx.aiOn ? 'The AI brain is on, so questions outside these jobs go to a free public model.' : 'Jobs only, AI brain is off.'
    };
  }

  /* date */
  if (/\b(?:what(?:'s| is)?\s+(?:the\s+)?(?:date|day)(?: today)?|what day is it(?: today)?|todays date|today'?s date|what is today|date today|which day is it)\b/.test(t)) {
    var now = ctx.now ? ctx.now() : new Date();
    var dateStr = fmtDate(now);
    return {
      text: 'Today is ' + dateStr + '.',
      speech: 'Today is ' + dateStr + '.',
      meta: 'From this computer’s clock.'
    };
  }

  /* time */
  if (/^(?:jarvis[, ]+)?(?:what(?:'s| is)?\s+(?:the\s+)?time(?: is it| now)?|what time is it|the time|time now|tell me the time|got the time|whats the time)\b[?.!]*$/.test(t) ||
      /^what(?:'s| is) the time\b/.test(t)) {
    var n2 = ctx.now ? ctx.now() : new Date();
    var clock = fmtClock(n2);
    return {
      text: 'It is ' + clock + ' on ' + fmtDate(n2) + '.',
      speech: 'It is ' + clock + '.',
      meta: 'From this computer’s clock.'
    };
  }

  /* notes: read */
  if (/what did i (?:say to )?remember|what have i remembered|read (?:me )?(?:my |the )?notes|what are my notes|show (?:me )?(?:my |the )?notes|list (?:my |the )?notes|my notes\b/.test(t)) {
    var notes = ctx.notes && ctx.notes.list ? ctx.notes.list() : [];
    if (!notes.length) {
      return { text: 'You have no notes yet. Say: remember that, and then the thing.', speech: 'You have no notes yet. Say: remember that, and then the thing.' };
    }
    var nlines = notes.map(function (s, i) { return (i + 1) + '. ' + s; });
    return {
      text: notes.length === 1 ? 'You have 1 note:' : 'You have ' + notes.length + ' notes:',
      lines: nlines,
      speech: notes.length === 1 ? 'You have one note. ' + notes[0] : 'You have ' + notes.length + ' notes. ' + notes.map(function (s, i) { return 'Number ' + (i + 1) + ': ' + s + '.'; }).join(' ')
    };
  }

  /* notes: forget */
  var forget = t.match(/forget\s+(?:note\s+)?(?:number\s+|no\.?\s*)?(\d+)\b/);
  if (forget) {
    var idx = parseInt(forget[1], 10) - 1;
    var removed = ctx.notes && ctx.notes.remove ? ctx.notes.remove(idx) : null;
    if (removed === null || removed === undefined) {
      var count = ctx.notes && ctx.notes.list ? ctx.notes.list().length : 0;
      return {
        text: count ? 'There is no note number ' + (idx + 1) + '. You have ' + count + '. Say: forget number 1.' : 'You have no notes to forget.',
        speech: count ? 'There is no note number ' + (idx + 1) + '. You have ' + count + '.' : 'You have no notes to forget.'
      };
    }
    return { text: 'Forgot note ' + (idx + 1) + ': ' + removed, speech: 'Forgot note ' + (idx + 1) + '.' };
  }
  var forgetWord = t.match(/forget\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\b/);
  if (forgetWord) {
    var wi = numberWordIndex(forgetWord[1]);
    var rem2 = ctx.notes && ctx.notes.remove ? ctx.notes.remove(wi) : null;
    if (rem2 === null || rem2 === undefined) {
      return { text: 'There is no note number ' + (wi + 1) + '.', speech: 'There is no note number ' + (wi + 1) + '.' };
    }
    return { text: 'Forgot note ' + (wi + 1) + ': ' + rem2, speech: 'Forgot note ' + (wi + 1) + '.' };
  }
  if (/forget (?:all|everything)|clear (?:all )?(?:my |the )?notes|delete (?:all )?(?:my |the )?notes/.test(t)) {
    ctx.notes && ctx.notes.clear && ctx.notes.clear();
    return { text: 'All notes cleared.', speech: 'All notes cleared.' };
  }

  /* notes: add */
  var remember = raw.match(/^(?:please\s+)?(?:jarvis[, ]+)?(?:remember|note down|note|save)(?:\s+this)?(?:\s+that|\s+:|,)?\s+(.+)$/i);
  if (remember && !/^(?:what|how|when|where|who|why)\b/i.test(remember[1])) {
    var body = tidy(remember[1]).replace(/^to\s+/i, '');
    if (!body) {
      return { text: 'Remember what? Say: remember that, and then the thing.', speech: 'Remember what? Say: remember that, and then the thing.' };
    }
    var saved = ctx.notes && ctx.notes.add ? ctx.notes.add(body) : false;
    return {
      text: saved === false ? 'I could not save that note. This browser blocked page storage.' : 'Noted: ' + body,
      speech: saved === false ? 'I could not save that note.' : 'Noted.',
      meta: saved === false ? 'Storage is blocked in this browser.' : 'Saved on this page. It stays after a reload.'
    };
  }

  /* reminders and timers */
  if (/\b(?:remind me|reminder|set (?:a |the )?timer|start (?:a |the )?timer|timer|countdown|alarm)\b/.test(t)) {
    var dur = parseDuration(t);
    if (!dur) {
      if (/^(?:jarvis[, ]+)?(?:set (?:a |the )?timer|start (?:a |the )?timer|timer|remind me)[?.!]*$/.test(t)) {
        return { text: 'How long? Say: remind me in 10 minutes to stretch.', speech: 'How long? Say: remind me in ten minutes to stretch.' };
      }
      return {
        text: 'I can only count forward from now. Say: remind me in 20 minutes to call mum. I cannot set a clock time like 7 PM.',
        speech: 'I can only count forward from now. Say: remind me in twenty minutes to call mum.'
      };
    }
    if (dur.ms < 1000) dur.ms = 1000;
    if (dur.ms > 24 * 3600 * 1000) {
      return { text: 'That is more than 24 hours. I stop counting past 24 hours.', speech: 'That is more than 24 hours. I stop counting past 24 hours.' };
    }
    var taskMatch = t.slice(dur.end).match(/\bto\s+(.+)$/);
    var task = taskMatch ? tidy(taskMatch[1]) : '';
    var isReminder = /\b(?:remind me|reminder)\b/.test(t);
    var what = task || (isReminder ? 'reminder' : 'timer');
    var label = isReminder
      ? (task ? 'Remind: ' + task : 'Reminder')
      : (task ? 'Timer: ' + task : 'Timer');
    return {
      timer: { ms: dur.ms, label: label, task: task, kind: isReminder ? 'reminder' : 'timer' },
      text: (isReminder ? 'Reminder set' : 'Timer set') + ' for ' + humanDuration(dur.ms) + (task ? ': ' + task : '') + '. It rings while this tab stays open.',
      speech: (isReminder ? 'Reminder set' : 'Timer set') + ' for ' + humanDuration(dur.ms) + (task ? ': ' + task : '') + '.'
    };
  }
  return null;
}
