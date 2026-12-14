/* Jarvis: open a site, coin, dice, pick, spell, count, small talk. */

/* “open youtube”, “go to wikipedia”, “take me to gmail”, “open example.com”.
   This runs before every other job, so a model never sees these words. */
function handleOpen(raw, t) {
  var openM = t.match(/^(?:jarvis[, ]+)?(?:please\s+)?(open|launch|go\s+to|take\s+me\s+to|bring\s+me\s+to|start)\s+(?:up\s+)?(?:the\s+)?(.+?)[.?!]*$/);
  if (!openM) return null;
  var verb = openM[1].replace(/\s+/g, ' ');
  var targetLow = tidy(openM[2]).toLowerCase();
  if (!targetLow) return null;

  /* “start a timer” and the like are jobs, not sites. */
  if (verb === 'start' && !findSite(targetLow) && !urlFromTarget(targetLow)) return null;

  if (/^(?:my\s+)?games?$/.test(targetLow)) {
    return {
      text: 'Opening your games.',
      speech: 'Opening your games.',
      links: GAMES,
      open: GAMES[0].url,
      openAll: GAMES.map(function (g) { return g.url; })
    };
  }

  var site = findSite(targetLow);
  if (site) {
    return {
      text: 'Opening ' + site.name + '.',
      speech: 'Opening ' + site.name + '.',
      links: [{ label: site.name, url: site.url }],
      open: site.url
    };
  }

  var url = urlFromTarget(targetLow);
  if (url) {
    var shown = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    return {
      text: 'Opening ' + shown + '.',
      speech: 'Opening ' + shown + '.',
      links: [{ label: shown, url: url }],
      open: url
    };
  }

  var names = SITES.map(function (s) { return s.name; });
  var list = names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  return {
    text: 'I can open ' + list + ', or a web address you say. Say: open youtube.',
    speech: 'I can open youtube, google, gmail, wikipedia, github, your board games, cursed arena and jarvis.',
    meta: 'Those are the sites I know.'
  };
}

function handleDo(raw, t, ctx) {

  /* coin */
  if (/(?:flip|toss)\s+(?:a|the)\s+coin|coin\s*flip|heads or tails|flip a coin/.test(t)) {
    var side = Math.random() < 0.5 ? 'Heads' : 'Tails';
    return { text: side + '.', speech: side + '.' };
  }

  /* dice */
  if (/\broll\b/.test(t) && /\b(dice|die|d\d+)\b/.test(t) || /^\s*roll\s+(?:a|an|the)?\s*(?:\d+)?\s*(?:dice|die)\s*[?.!]*$/.test(t)) {
    var sidesM = t.match(/\bd(\d{1,3})\b/);
    var sides = sidesM ? parseInt(sidesM[1], 10) : 6;
    var countM = t.match(/\b(\d+|one|two|three|four|five|six)\s+(?:dice|die)\b/);
    var words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    var count = 1;
    if (countM) count = words[countM[1]] || parseInt(countM[1], 10) || 1;
    if (sidesM && !countM) count = 1;
    count = Math.max(1, Math.min(10, count));
    if (!sidesM) sides = sides || 6;
    sides = Math.max(2, Math.min(1000, sides));
    var rolls = [];
    for (var ri = 0; ri < count; ri++) rolls.push(1 + Math.floor(Math.random() * sides));
    if (count === 1) {
      return { text: 'You rolled ' + rolls[0] + ' on a d' + sides + '.', speech: 'You rolled ' + rolls[0] + '.' };
    }
    var total = rolls.reduce(function (a, b) { return a + b; }, 0);
    return {
      text: 'You rolled ' + rolls.join(', ') + ' on ' + count + ' d' + sides + ' dice. Total: ' + total + '.',
      speech: 'You rolled ' + rolls.join(', ') + '. Total ' + total + '.'
    };
  }

  /* pick one */
  var pickM = t.match(/^(?:jarvis[, ]+)?(?:please\s+)?(?:pick|choose|select)\b(.*)$/);
  if (pickM) {
    var rangeM = t.match(/(?:a |one )?number\s+(?:between|from)\s+(-?\d+)\s+(?:and|to)\s+(-?\d+)/);
    if (rangeM) {
      var lo = parseInt(rangeM[1], 10), hi = parseInt(rangeM[2], 10);
      if (lo > hi) { var tmp = lo; lo = hi; hi = tmp; }
      var pickNum = lo + Math.floor(Math.random() * (hi - lo + 1));
      return { text: 'I pick ' + pickNum + '.', speech: 'I pick ' + pickNum + '.' };
    }
    var opts = splitOptions(pickM[1]);
    if (opts.length < 2) {
      return {
        text: 'Give me at least two choices. Say: pick one of pizza, pasta, curry.',
        speech: 'Give me at least two choices. Say: pick one of pizza, pasta, curry.'
      };
    }
    var chosen = opts[Math.floor(Math.random() * opts.length)];
    return { text: 'I pick ' + chosen + '.', speech: 'I pick ' + chosen + '.' };
  }
  var pickAlt = t.match(/^(?:random(?:ly)?\s+)?(?:pick|choose)\s+(?:one\s+)?(?:of|from|between)\s+(.+)$/);
  if (pickAlt) {
    var opts2 = splitOptions(pickAlt[1]);
    if (opts2.length >= 2) {
      var chosen2 = opts2[Math.floor(Math.random() * opts2.length)];
      return { text: 'I pick ' + chosen2 + '.', speech: 'I pick ' + chosen2 + '.' };
    }
  }

  /* counting words */
  var wordCountM = t.match(/how many words (?:are )?(?:in|does)\s+(?:the (?:sentence|phrase)\s+)?["“']?(.+?)["”']?[?.!]*$/);
  if (wordCountM) {
    var sentence = tidy(wordCountM[1]);
    var wcount = sentence.split(/\s+/).filter(Boolean).length;
    return {
      text: '“' + sentence + '” has ' + wcount + (wcount === 1 ? ' word.' : ' words.'),
      speech: 'That has ' + wcount + (wcount === 1 ? ' word.' : ' words.')
    };
  }

  /* spelling and letters */
  var spellM = t.match(/^(?:jarvis[, ]+)?(?:please\s+)?spell(?:\s+out)?\s+(?:the\s+word\s+|my\s+name\s+)?["“']?(.+?)["”']?[.?!]*$/);
  if (spellM) {
    var word = tidy(spellM[1]).replace(/[^a-zA-Z ]/g, '');
    if (!word) return { text: 'Which word should I spell?', speech: 'Which word should I spell?' };
    var letters = word.replace(/ /g, '').toUpperCase();
    var shown = letters.split('').join('-');
    var nLet = letters.length;
    return {
      text: word + ': ' + shown + ' (' + nLet + (nLet === 1 ? ' letter)' : ' letters)'),
      lines: [word.charAt(0).toUpperCase() + word.slice(1) + ':', shown.split('-').join(' '), nLet + (nLet === 1 ? ' letter.' : ' letters.')],
      speech: word + '. ' + nLet + (nLet === 1 ? ' letter.' : ' letters.')
    };
  }
  var lettersM = t.match(/how many (?:letters|characters)(?: are)?(?: there)?(?: in| does)?\s+(?:the\s+word\s+|the\s+name\s+|the\s+phrase\s+|the\s+sentence\s+)?["“']?(.+?)["”']?(?: have)?[?.!]*$/);
  if (lettersM) {
    var target = tidy(lettersM[1]).replace(/[.?!]+$/, '');
    if (/^(?:my|your)\s+name$/.test(target.toLowerCase())) {
      return { text: 'I do not know your name. Say: how many letters in Isaac.', speech: 'I do not know your name. Say: how many letters in Isaac.' };
    }
    if (target) {
      var onlyLetters = target.replace(/[^a-zA-Z]/g, '');
      var spaces = target.trim().split(/\s+/).length > 1;
      if (spaces) {
        var totalChars = onlyLetters.length;
        return {
          text: '“' + target + '” has ' + totalChars + ' letters (not counting the spaces).',
          speech: 'That has ' + totalChars + ' letters, not counting the spaces.'
        };
      }
      var n2b = onlyLetters.length;
      return {
        text: '“' + target + '” has ' + n2b + (n2b === 1 ? ' letter.' : ' letters.'),
        speech: target + ' has ' + n2b + (n2b === 1 ? ' letter.' : ' letters.')
      };
    }
  }

  /* math */
  var math = tryMath(raw);
  if (math) {
    return { text: math.text, speech: math.speech, meta: 'Worked out on this page. No internet.' };
  }

  /* small talk that stays honest */
  if (/^(?:hi|hello|hey|yo|good morning|good afternoon|good evening|hey jarvis|jarvis|are you there)\b[!.?]*$/.test(t)) {
    return {
      text: 'Hello. I am ready. Say: what can you do, to see my jobs.',
      speech: 'Hello. I am ready.',
      meta: ctx.aiOn ? 'AI brain is on.' : 'Jobs only, AI brain is off.'
    };
  }
  if (/^(?:thanks|thank you|cheers|nice one|good job)\b[!.?]*$/.test(t)) {
    return { text: 'You are welcome.', speech: 'You are welcome.' };
  }
  if (/who are you|what are you|what is your name|introduce yourself/.test(t)) {
    return {
      text: 'I am Jarvis: a page in your browser. The jobs work with no internet. The AI brain is a switch you can turn on.',
      speech: 'I am Jarvis, a page in your browser. The jobs work with no internet.',
      meta: ctx.aiOn ? 'AI brain is on.' : 'Jobs only, AI brain is off.'
    };
  }

  return null;
}

window.JarvisBrain = { handle: handle, JOB_LIST: JOB_LIST, fmtDate: fmtDate, fmtClock: fmtClock, humanDuration: humanDuration };
