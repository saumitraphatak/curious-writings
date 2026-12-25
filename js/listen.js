var safeStore = window.safeStore || (window.safeStore = (function () { try { var s = window.localStorage; s.getItem('x'); return s; } catch (e) { var m = {}; return { getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; } })());
(function () {
  var SPEEDS = [0.85, 1, 1.15, 1.25, 1.5];
  var RATE_KEY = 'cw-audio-rate';

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function getSlug() {
    var path = window.location.pathname || '';
    var file = path.split('/').pop() || '';
    return file.replace(/\.html$/i, '');
  }

  function getSavedRate() {
    var r = parseFloat(safeStore.getItem(RATE_KEY));
    return SPEEDS.indexOf(r) !== -1 ? r : 1;
  }

  function inject() {
    var header = document.querySelector('.article-page-header');
    var body = document.querySelector('.article-body');
    if (!header || !body) return;

    var slug = getSlug();
    if (!slug) return;

    var isMarathi = (document.documentElement.lang || '').toLowerCase().indexOf('mr') === 0;
    var titleEl = header.querySelector('h1');
    var essayTitle = titleEl ? titleEl.textContent.trim() : 'Essay';
    var VOICE_KEY = 'cw-voice';
    var savedVoice = safeStore.getItem(VOICE_KEY);
    var voiceMode = (savedVoice === 'male' || savedVoice === 'female') ? savedVoice : 'author';
    var SRC = {
      female: { mp3: '../assets/audio/' + slug + '.mp3',        cue: '../assets/audio/' + slug + '.json' },
      male:   { mp3: '../assets/audio/male/' + slug + '.mp3',   cue: '../assets/audio/male/' + slug + '.json' },
      author: { mp3: '../assets/audio/author/' + slug + '.mp3', cue: '../assets/audio/author/' + slug + '.json' }
    };
    var posKey = 'cw-pos-' + slug;

    // Collect readable blocks in .article-body matching generate_audiobooks.py
    var blocks = Array.prototype.slice.call(
      body.querySelectorAll('p, h2, h3, blockquote, li')
    ).filter(function (el) {
      return el.textContent.trim().length > 0 && !el.closest('blockquote p');
    });

    // Build inline player UI
    var card = document.createElement('div');
    card.className = 'ls-player';
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'Audio essay player');
    card.innerHTML =
      '<div class="ls-top">' +
        '<button type="button" class="ls-play-btn" aria-label="Play audio essay">' +
          '<span class="ls-play-icon">▶</span>' +
        '</button>' +
        '<div class="ls-info">' +
          '<div class="ls-kicker">' + (isMarathi ? 'ऑडिओ निबंध · Marathi Narration' : 'Audio Essay · Neural Voice') + '</div>' +
          '<div class="ls-status">Ready to listen</div>' +
        '</div>' +
        '<div class="ls-actions">' +
          '<button type="button" class="ls-chip ls-skip-back" title="Back 15 seconds" aria-label="Back 15 seconds">↺ 15s</button>' +
          '<button type="button" class="ls-chip ls-skip-fwd" title="Forward 15 seconds" aria-label="Forward 15 seconds">15s ↻</button>' +
          '<button type="button" class="ls-chip ls-speed" title="Playback speed" aria-label="Change playback speed">1×</button>' +
        '</div>' +
      '</div>' +
      '<div class="ls-scrubber-row">' +
        '<span class="ls-time ls-cur">0:00</span>' +
        '<input type="range" class="ls-range" min="0" max="100" step="0.1" value="0" aria-label="Audio progress">' +
        '<span class="ls-time ls-dur">--:--</span>' +
      '</div>' +
      '<div class="ls-voices" role="group" aria-label="Narration voice">' +
        '<span class="ls-voices-label">Voice</span>' +
        '<button type="button" class="ls-voice-opt' + (voiceMode === 'female' ? ' active' : '') + '" data-voice="female">♀ Female</button>' +
        '<button type="button" class="ls-voice-opt' + (voiceMode === 'male' ? ' active' : '') + '" data-voice="male">♂ Male</button>' +
        '<button type="button" class="ls-voice-opt' + (voiceMode === 'author' ? ' active' : '') + '" data-voice="author">🎙 Saumitra-like</button>' +
      '</div>' +
      '<div class="ls-footer-row">' +
        '<label class="ls-follow-toggle">' +
          '<input type="checkbox" class="ls-follow-cb" checked>' +
          '<span>Highlight &amp; follow text</span>' +
        '</label>' +
        '<span class="ls-hint">Click ▶ beside any paragraph to jump there</span>' +
      '</div>';

    var divider = header.querySelector('.article-divider');
    if (divider) header.insertBefore(card, divider);
    else header.appendChild(card);

    // Build sticky mini-player
    var mini = document.createElement('div');
    mini.className = 'ls-mini';
    mini.hidden = true;
    mini.setAttribute('role', 'region');
    mini.setAttribute('aria-label', 'Mini audio player');
    mini.innerHTML =
      '<button type="button" class="ls-mini-play" aria-label="Play or pause">▶</button>' +
      '<button type="button" class="ls-mini-skip" data-delta="-15" aria-label="Back 15 seconds">↺15</button>' +
      '<div class="ls-mini-meta">' +
        '<div class="ls-mini-title"></div>' +
        '<div class="ls-mini-bar"><div class="ls-mini-fill"></div></div>' +
      '</div>' +
      '<span class="ls-mini-time">0:00</span>' +
      '<button type="button" class="ls-mini-skip" data-delta="15" aria-label="Forward 15 seconds">15↻</button>' +
      '<button type="button" class="ls-mini-speed" aria-label="Playback speed">1×</button>' +
      '<button type="button" class="ls-mini-close" aria-label="Close mini player">×</button>';
    mini.querySelector('.ls-mini-title').textContent = essayTitle;
    document.body.appendChild(mini);

    // DOM refs
    var playBtn = card.querySelector('.ls-play-btn');
    var playIcon = card.querySelector('.ls-play-icon');
    var statusEl = card.querySelector('.ls-status');
    var skipBackBtn = card.querySelector('.ls-skip-back');
    var skipFwdBtn = card.querySelector('.ls-skip-fwd');
    var speedBtn = card.querySelector('.ls-speed');
    var voiceOpts = card.querySelectorAll('.ls-voice-opt');
    var rangeEl = card.querySelector('.ls-range');
    var curEl = card.querySelector('.ls-cur');
    var durEl = card.querySelector('.ls-dur');
    var followCb = card.querySelector('.ls-follow-cb');

    var miniPlay = mini.querySelector('.ls-mini-play');
    var miniFill = mini.querySelector('.ls-mini-fill');
    var miniTime = mini.querySelector('.ls-mini-time');
    var miniSpeed = mini.querySelector('.ls-mini-speed');
    var miniClose = mini.querySelector('.ls-mini-close');

    // State
    var audio = new Audio();
    audio.preload = 'metadata';
    audio.src = SRC[voiceMode].mp3;

    var rate = getSavedRate();
    var cues = [];
    var activeParaIdx = -1;
    var hasStarted = false;
    var miniDismissed = false;
    var isScrubbing = false;
    var cardVisible = true;
    var usingFallback = false;

    function updateSpeedUI() {
      var label = rate + '×';
      speedBtn.textContent = label;
      miniSpeed.textContent = label;
      audio.playbackRate = rate;
    }
    updateSpeedUI();

    function cycleSpeed() {
      var idx = SPEEDS.indexOf(rate);
      rate = SPEEDS[(idx + 1) % SPEEDS.length];
      safeStore.setItem(RATE_KEY, String(rate));
      updateSpeedUI();
    }

    function setPlayingUI(playing) {
      playIcon.textContent = playing ? '⏸' : '▶';
      miniPlay.textContent = playing ? '⏸' : '▶';
      playBtn.setAttribute('aria-label', playing ? 'Pause audio essay' : 'Play audio essay');
      card.classList.toggle('is-playing', playing);
      if (playing) {
        statusEl.textContent = 'Playing';
      } else if (hasStarted && audio.currentTime > 0 && audio.currentTime < (audio.duration || Infinity)) {
        statusEl.textContent = 'Paused';
      }
      updateMiniVisibility();
    }

    function updateMiniVisibility() {
      if (!hasStarted || miniDismissed || cardVisible) {
        mini.hidden = true;
      } else {
        mini.hidden = false;
      }
    }

    function updateProgressUI() {
      var dur = audio.duration || 0;
      var cur = audio.currentTime || 0;
      if (!isScrubbing && dur > 0) {
        rangeEl.max = dur;
        rangeEl.value = cur;
        var pct = Math.min(100, Math.max(0, (cur / dur) * 100));
        rangeEl.style.setProperty('--ls-pct', pct + '%');
        miniFill.style.width = pct + '%';
      }
      curEl.textContent = formatTime(cur);
      miniTime.textContent = formatTime(cur);
      if (dur > 0) durEl.textContent = formatTime(dur);
    }

    function clearHighlight() {
      if (activeParaIdx >= 0 && blocks[activeParaIdx]) {
        blocks[activeParaIdx].classList.remove('ls-reading-para');
      }
      activeParaIdx = -1;
    }

    function updateHighlight(timeSec) {
      if (!followCb.checked || !cues.length) {
        clearHighlight();
        return;
      }
      var found = -1;
      for (var i = 0; i < cues.length; i++) {
        if (timeSec >= cues[i].start && timeSec < cues[i].end) {
          found = cues[i].index;
          break;
        }
      }
      if (found !== activeParaIdx) {
        if (activeParaIdx >= 0 && blocks[activeParaIdx]) {
          blocks[activeParaIdx].classList.remove('ls-reading-para');
        }
        activeParaIdx = found;
        if (activeParaIdx >= 0 && blocks[activeParaIdx]) {
          var el = blocks[activeParaIdx];
          el.classList.add('ls-reading-para');
          var rect = el.getBoundingClientRect();
          if (rect.top < 80 || rect.bottom > window.innerHeight - 90) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
      }
    }

    function setupMediaSession() {
      if (!('mediaSession' in navigator)) return;
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: essayTitle,
          artist: 'Saumitra Phatak',
          album: 'Curious Writings'
        });
        navigator.mediaSession.setActionHandler('play', function () { togglePlay(); });
        navigator.mediaSession.setActionHandler('pause', function () { togglePlay(); });
        navigator.mediaSession.setActionHandler('seekbackward', function (d) {
          seekBy(-(d && d.seekOffset ? d.seekOffset : 15));
        });
        navigator.mediaSession.setActionHandler('seekforward', function (d) {
          seekBy(d && d.seekOffset ? d.seekOffset : 15);
        });
        navigator.mediaSession.setActionHandler('seekto', function (d) {
          if (d && typeof d.seekTime === 'number') {
            audio.currentTime = d.seekTime;
            updateProgressUI();
          }
        });
      } catch (e) {}
    }

    function togglePlay() {
      if (usingFallback) {
        toggleFallbackSpeech();
        return;
      }
      if (audio.paused) {
        hasStarted = true;
        miniDismissed = false;
        audio.playbackRate = rate;
        var p = audio.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {
            statusEl.textContent = 'Tap play again to start audio';
          });
        }
        setupMediaSession();
      } else {
        audio.pause();
      }
    }

    function seekBy(delta) {
      if (usingFallback || !isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
      updateProgressUI();
      updateHighlight(audio.currentTime);
    }

    // Load cues JSON and attach paragraph jump buttons (re-runnable on voice switch)
    var jumpBtns = [];
    function loadCues(url) {
      cues = [];
      jumpBtns.forEach(function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
      jumpBtns = [];
      blocks.forEach(function (b) { b.classList.remove('ls-para-seekable'); });
      clearHighlight();
      fetch(url)
        .then(function (res) { return res.ok ? res.json() : null; })
        .then(function (data) {
          if (!data || !Array.isArray(data.cues)) return;
          cues = data.cues;
          if (data.duration && !isFinite(audio.duration)) {
            durEl.textContent = formatTime(data.duration);
          }
          cues.forEach(function (cue) {
            var blk = blocks[cue.index];
            if (!blk) return;
            blk.classList.add('ls-para-seekable');
            var jBtn = document.createElement('button');
            jBtn.type = 'button';
            jBtn.className = 'ls-para-jump';
            jBtn.title = 'Listen from here (' + formatTime(cue.start) + ')';
            jBtn.setAttribute('aria-label', 'Listen from this paragraph');
            jBtn.textContent = '▶';
            jBtn.addEventListener('click', function (e) {
              e.stopPropagation();
              if (usingFallback) return;
              hasStarted = true;
              miniDismissed = false;
              audio.currentTime = cue.start;
              audio.playbackRate = rate;
              audio.play();
              setupMediaSession();
            });
            blk.appendChild(jBtn);
            jumpBtns.push(jBtn);
          });
        })
        .catch(function () {});
    }
    loadCues(SRC[voiceMode].cue);

    // Audio events
    audio.addEventListener('loadedmetadata', function () {
      var saved = parseFloat(safeStore.getItem(posKey));
      if (isFinite(saved) && saved > 3 && saved < audio.duration - 5) {
        audio.currentTime = saved;
        statusEl.textContent = 'Resume from ' + formatTime(saved);
      }
      updateProgressUI();
    });

    audio.addEventListener('play', function () { setPlayingUI(true); });
    audio.addEventListener('pause', function () { setPlayingUI(false); });
    audio.addEventListener('timeupdate', function () {
      updateProgressUI();
      updateHighlight(audio.currentTime);
      if (audio.currentTime > 2) {
        safeStore.setItem(posKey, String(Math.floor(audio.currentTime)));
      }
    });
    audio.addEventListener('ended', function () {
      safeStore.removeItem(posKey);
      clearHighlight();
      setPlayingUI(false);
      statusEl.textContent = 'Finished · Listen again';
    });

    // Fallback to chunked Web Speech API if MP3 fails to load
    audio.addEventListener('error', function () {
      usingFallback = true;
      statusEl.textContent = voiceMode === 'author' ? 'Saumitra-like voice · fallback' : (voiceMode === 'male' ? 'Male voice · device' : 'Browser voice fallback');
      skipBackBtn.hidden = true;
      skipFwdBtn.hidden = true;
      card.querySelector('.ls-scrubber-row').hidden = true;
      card.querySelector('.ls-hint').textContent = (voiceMode === 'author' ? 'Saumitra-like voice unavailable' : (voiceMode === 'male' ? 'Studio male voice not generated yet' : 'Studio voice unavailable')) + ' — using device speech';
    });

    var speechActive = false;
    var speechIdx = 0;
    function toggleFallbackSpeech() {
      if (!('speechSynthesis' in window)) {
        statusEl.textContent = 'Audio not supported in this browser';
        return;
      }
      if (speechActive) {
        window.speechSynthesis.cancel();
        speechActive = false;
        clearHighlight();
        setPlayingUI(false);
        statusEl.textContent = 'Paused';
        return;
      }
      speechActive = true;
      hasStarted = true;
      setPlayingUI(true);
      speakNextChunk();
    }

    var MALE_RE = /david|james|guy|andrew|brian|christopher|eric|roger|mark|paul|george|daniel|alex|fred|\bmale\b|ravi|prabhat|madhur/i;
    var FEMALE_RE = /ava|jenny|aria|emma|michelle|samantha|allison|susan|karen|moira|tessa|zira|\bfemale\b|neerja|swara|heera|aarohi/i;
    function pickBestVoice() {
      var voices = window.speechSynthesis.getVoices() || [];
      var targetLang = isMarathi ? 'mr' : 'en';
      var matching = voices.filter(function (v) {
        return v.lang.toLowerCase().indexOf(targetLang) === 0;
      });
      if (!matching.length) matching = voices.slice();
      var genderRe = voiceMode === 'male' ? MALE_RE : FEMALE_RE;
      var gendered = matching.filter(function (v) { return genderRe.test(v.name); });
      var pool = gendered.length ? gendered : matching;
      var preferred = pool.filter(function (v) {
        return /natural|neural|google|premium|enhanced/i.test(v.name);
      });
      return preferred[0] || pool[0] || voices[0] || null;
    }

    function speakNextChunk() {
      if (!speechActive || speechIdx >= blocks.length) {
        speechActive = false;
        speechIdx = 0;
        clearHighlight();
        setPlayingUI(false);
        statusEl.textContent = 'Finished';
        return;
      }
      var blk = blocks[speechIdx];
      clearHighlight();
      if (followCb.checked) {
        activeParaIdx = speechIdx;
        blk.classList.add('ls-reading-para');
      }
      var utt = new SpeechSynthesisUtterance(blk.textContent.trim());
      var voice = pickBestVoice();
      if (voice) utt.voice = voice;
      utt.lang = isMarathi ? 'mr-IN' : 'en-US';
      utt.rate = rate;
      utt.onend = function () {
        if (!speechActive) return;
        speechIdx++;
        speakNextChunk();
      };
      utt.onerror = function () {
        speechActive = false;
        setPlayingUI(false);
      };
      window.speechSynthesis.speak(utt);
    }

    // Controls wiring
    playBtn.addEventListener('click', togglePlay);
    miniPlay.addEventListener('click', togglePlay);
    skipBackBtn.addEventListener('click', function () { seekBy(-15); });
    skipFwdBtn.addEventListener('click', function () { seekBy(15); });
    speedBtn.addEventListener('click', cycleSpeed);
    miniSpeed.addEventListener('click', cycleSpeed);

    function setVoice(mode) {
      if (mode === voiceMode) return;
      var wasPlaying = (!usingFallback && !audio.paused) || (usingFallback && speechActive);
      try { audio.pause(); } catch (e) {}
      if (usingFallback && 'speechSynthesis' in window) { window.speechSynthesis.cancel(); }
      speechActive = false; speechIdx = 0; usingFallback = false;
      clearHighlight();
      voiceMode = mode;
      safeStore.setItem(VOICE_KEY, mode);
      voiceOpts.forEach(function (o) { o.classList.toggle('active', o.getAttribute('data-voice') === mode); });
      skipBackBtn.hidden = false;
      skipFwdBtn.hidden = false;
      card.querySelector('.ls-scrubber-row').hidden = false;
      card.querySelector('.ls-hint').textContent = 'Click ▶ beside any paragraph to jump there';
      statusEl.textContent = 'Ready to listen';
      audio.src = SRC[mode].mp3;
      audio.playbackRate = rate;
      loadCues(SRC[mode].cue);
      updateProgressUI();
      if (wasPlaying) { hasStarted = true; miniDismissed = false; togglePlay(); }
    }
    voiceOpts.forEach(function (o) {
      o.addEventListener('click', function () { setVoice(o.getAttribute('data-voice')); });
    });

    mini.querySelectorAll('.ls-mini-skip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        seekBy(parseFloat(btn.getAttribute('data-delta')) || 0);
      });
    });

    miniClose.addEventListener('click', function () {
      miniDismissed = true;
      mini.hidden = true;
    });

    rangeEl.addEventListener('input', function () {
      isScrubbing = true;
      var val = parseFloat(rangeEl.value) || 0;
      curEl.textContent = formatTime(val);
      var max = parseFloat(rangeEl.max) || 100;
      rangeEl.style.setProperty('--ls-pct', Math.min(100, (val / max) * 100) + '%');
    });
    rangeEl.addEventListener('change', function () {
      var val = parseFloat(rangeEl.value) || 0;
      audio.currentTime = val;
      isScrubbing = false;
      updateHighlight(val);
    });

    followCb.addEventListener('change', function () {
      if (!followCb.checked) clearHighlight();
      else updateHighlight(audio.currentTime);
    });

    // Sticky mini-player visibility via IntersectionObserver
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        cardVisible = entries[0].isIntersecting;
        updateMiniVisibility();
      }, { threshold: 0.1 });
      io.observe(card);
    }

    window.addEventListener('beforeunload', function () {
      if (usingFallback && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', inject);
  } else {
    inject();
  }
})();
