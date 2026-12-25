var safeStore = window.safeStore || (window.safeStore = (function () { try { var s = window.localStorage; s.getItem('x'); return s; } catch (e) { var m = {}; return { getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem: function (k, v) { m[k] = String(v); }, removeItem: function (k) { delete m[k]; } }; } })());
(function () {
  var SPEEDS = [0.85, 1, 1.15, 1.25, 1.5];
  var RATE_KEY = 'cw-audio-rate';
  var STATE_KEY = 'cw-book-audio';

  function formatTime(sec) {
    if (!isFinite(sec) || sec < 0) return '0:00';
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }

  function formatTotal(sec) {
    if (!isFinite(sec) || sec <= 0) return '';
    var mins = Math.round(sec / 60);
    var h = Math.floor(mins / 60);
    var m = mins % 60;
    return h > 0 ? h + 'h ' + m + 'm' : m + 'm';
  }

  function getSavedRate() {
    var r = parseFloat(safeStore.getItem(RATE_KEY));
    return SPEEDS.indexOf(r) !== -1 ? r : 1;
  }

  function init() {
    var btn = document.getElementById('bookListenBtn');
    var container = document.getElementById('bookAudioPlayer');
    if (!btn || !container) return;

    var loaded = false;
    var audio = new Audio();
    audio.preload = 'metadata';

    var manifest = null;
    var currentIdx = 0;
    var rate = getSavedRate();
    var isScrubbing = false;
    var savedVoice = safeStore.getItem('cw-voice');
    var voiceMode = (savedVoice === 'male' || savedVoice === 'female') ? savedVoice : 'author';
    var manifestCache = {};
    var voiceAvailable = { male: null, author: null };
    var audioWired = false;
    var MANIFEST_URL = {
      female: 'assets/audio/book/manifest.json',
      male:   'assets/audio/book/male/manifest.json',
      author: 'assets/audio/book/author/manifest.json'
    };

    btn.addEventListener('click', function () {
      var willShow = container.hidden;
      container.hidden = !willShow;
      btn.setAttribute('aria-expanded', willShow ? 'true' : 'false');
      if (willShow && !loaded) {
        loaded = true;
        loadManifest();
      }
    });

    var FALLBACK_MANIFEST = {
      bookTitle: 'The Distance Between Two Homes',
      author: 'Saumitra S. Phatak',
      voice: 'en-US-AvaMultilingualNeural',
      totalDuration: 3790.4,
      chapters: [
        { index: 1, slug: '01-author-s-note', title: "Author's Note", src: 'assets/audio/book/01-author-s-note.mp3', duration: 105.5 },
        { index: 2, slug: '02-wuhuu-landed-in-usa', title: '1. Wuhuu, Landed in USA!', src: 'assets/audio/book/02-wuhuu-landed-in-usa.mp3', duration: 346.2 },
        { index: 3, slug: '03-back-to-survival-mode', title: '2. Back to Survival Mode', src: 'assets/audio/book/03-back-to-survival-mode.mp3', duration: 253.2 },
        { index: 4, slug: '04-too-much-of-myself', title: '3. Too Much of Myself', src: 'assets/audio/book/04-too-much-of-myself.mp3', duration: 285.5 },
        { index: 5, slug: '05-a-better-tomorrow-booked', title: '4. A Better Tomorrow, Booked', src: 'assets/audio/book/05-a-better-tomorrow-booked.mp3', duration: 213.2 },
        { index: 6, slug: '06-coherence-broken-again', title: '5. Coherence: Broken Again', src: 'assets/audio/book/06-coherence-broken-again.mp3', duration: 258.7 },
        { index: 7, slug: '07-the-atom-appeared', title: '6. The Atom Appeared!', src: 'assets/audio/book/07-the-atom-appeared.mp3', duration: 314.2 },
        { index: 8, slug: '08-which-one-is-home', title: '7. Which One Is Home?', src: 'assets/audio/book/08-which-one-is-home.mp3', duration: 281.4 },
        { index: 9, slug: '09-when-my-parents-entered-my-world', title: '8. When My Parents Entered My World', src: 'assets/audio/book/09-when-my-parents-entered-my-world.mp3', duration: 255.5 },
        { index: 10, slug: '10-who-says-achievements-need-to-be-big', title: '9. Who Says Achievements Need to Be Big?', src: 'assets/audio/book/10-who-says-achievements-need-to-be-big.mp3', duration: 287.8 },
        { index: 11, slug: '11-life-according-to-quantum-physics', title: 'Life, According to Quantum Physics', src: 'assets/audio/book/11-life-according-to-quantum-physics.mp3', duration: 264.2 },
        { index: 12, slug: '12-the-lab-stays-we-don-t', title: "10. The Lab Stays. We Don't.", src: 'assets/audio/book/12-the-lab-stays-we-don-t.mp3', duration: 213.6 },
        { index: 13, slug: '13-boston-finally-a-job', title: '11. Boston! Finally, a Job', src: 'assets/audio/book/13-boston-finally-a-job.mp3', duration: 260.4 },
        { index: 14, slug: '14-change-is-the-only-constant', title: '12. Change Is the Only Constant', src: 'assets/audio/book/14-change-is-the-only-constant.mp3', duration: 248.3 },
        { index: 15, slug: '15-epilogue-the-latest-version', title: 'Epilogue: The Latest Version', src: 'assets/audio/book/15-epilogue-the-latest-version.mp3', duration: 162.8 },
        { index: 16, slug: '16-about-the-author', title: 'About the Author', src: 'assets/audio/book/16-about-the-author.mp3', duration: 39.9 }
      ]
    };

    function getManifest(mode) {
      if (manifestCache[mode]) return Promise.resolve(manifestCache[mode]);
      return fetch(MANIFEST_URL[mode]).then(function (r) {
        if (!r.ok) throw new Error('no manifest');
        return r.json();
      }).then(function (d) { manifestCache[mode] = d; return d; });
    }
    function loadManifest() {
      container.innerHTML = '<div class="bk-loading">Loading audiobook chapters…</div>';
      getManifest(voiceMode)
        .catch(function () {
          if (voiceMode !== 'female') { voiceMode = 'female'; safeStore.setItem('cw-voice', 'female'); }
          return getManifest('female').catch(function () { return FALLBACK_MANIFEST; });
        })
        .then(function (data) {
          manifest = data;
          renderPlayer();
          restoreState();
        });
    }
    function markVoiceDisabled(mode) {
      var m = container.querySelector('.ls-voice-opt[data-voice="' + mode + '"]');
      if (m) { m.disabled = true; m.title = (mode === 'author' ? 'Saumitra-like voice' : 'Studio male voice') + ' coming soon'; }
    }
    function checkVoiceAvailability(mode) {
      if (!container.querySelector('.ls-voice-opt[data-voice="' + mode + '"]')) return;
      if (voiceAvailable[mode] === true) return;
      if (voiceAvailable[mode] === false) { markVoiceDisabled(mode); return; }
      getManifest(mode)
        .then(function () { voiceAvailable[mode] = true; })
        .catch(function () { voiceAvailable[mode] = false; markVoiceDisabled(mode); });
    }
    function switchVoice(mode) {
      if (mode === voiceMode) return;
      if (mode !== 'female' && voiceAvailable[mode] === false) return;
      var opts = container.querySelectorAll('.ls-voice-opt');
      opts.forEach(function (o) { o.disabled = true; });
      getManifest(mode).then(function (data) {
        var idx = Math.min(currentIdx, data.chapters.length - 1);
        var t = audio.currentTime || 0;
        var wasPlaying = !audio.paused;
        voiceMode = mode;
        safeStore.setItem('cw-voice', mode);
        manifest = data;
        renderPlayer();
        loadChapter(idx, t, wasPlaying);
      }).catch(function () {
        if (mode !== 'female') voiceAvailable[mode] = false;
        opts.forEach(function (o) { o.disabled = false; });
        if (mode !== 'female') markVoiceDisabled(mode);
      });
    }

    function renderPlayer() {
      var totalText = formatTotal(manifest.totalDuration);
      container.innerHTML =
        '<div class="bk-header">' +
          '<button type="button" class="ls-play-btn bk-play-btn" aria-label="Play audiobook">' +
            '<span class="bk-play-icon">▶</span>' +
          '</button>' +
          '<div class="bk-now">' +
            '<div class="ls-kicker">Audiobook · ' + manifest.chapters.length + ' chapters' + (totalText ? ' · ' + totalText : '') + '</div>' +
            '<div class="bk-chapter-title"></div>' +
          '</div>' +
          '<div class="ls-actions">' +
            '<button type="button" class="ls-chip bk-prev" title="Previous chapter" aria-label="Previous chapter">⏮</button>' +
            '<button type="button" class="ls-chip bk-back" title="Back 15s" aria-label="Back 15 seconds">↺ 15s</button>' +
            '<button type="button" class="ls-chip bk-fwd" title="Forward 15s" aria-label="Forward 15 seconds">15s ↻</button>' +
            '<button type="button" class="ls-chip bk-next" title="Next chapter" aria-label="Next chapter">⏭</button>' +
            '<button type="button" class="ls-chip bk-speed" title="Playback speed" aria-label="Playback speed">' + rate + '×</button>' +
          '</div>' +
        '</div>' +
        '<div class="ls-scrubber-row">' +
          '<span class="ls-time bk-cur">0:00</span>' +
          '<input type="range" class="ls-range bk-range" min="0" max="100" step="0.1" value="0" aria-label="Chapter progress">' +
          '<span class="ls-time bk-dur">0:00</span>' +
        '</div>' +
        '<div class="ls-voices" role="group" aria-label="Narration voice">' +
          '<span class="ls-voices-label">Voice</span>' +
          '<button type="button" class="ls-voice-opt' + (voiceMode === 'female' ? ' active' : '') + '" data-voice="female">♀ Female</button>' +
          '<button type="button" class="ls-voice-opt' + (voiceMode === 'male' ? ' active' : '') + '" data-voice="male">♂ Male</button>' +
          '<button type="button" class="ls-voice-opt' + (voiceMode === 'author' ? ' active' : '') + '" data-voice="author">🎙 Saumitra-like</button>' +
        '</div>' +
        '<div class="bk-chapters" role="list" aria-label="Audiobook chapters"></div>';

      var listEl = container.querySelector('.bk-chapters');
      manifest.chapters.forEach(function (ch, idx) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'bk-ch-item';
        row.setAttribute('role', 'listitem');
        row.innerHTML =
          '<span class="bk-ch-name"></span>' +
          '<span class="bk-ch-dur">' + formatTime(ch.duration) + '</span>';
        row.querySelector('.bk-ch-name').textContent = ch.title;
        row.addEventListener('click', function () {
          loadChapter(idx, 0, true);
        });
        listEl.appendChild(row);
      });

      wireEvents();
      checkVoiceAvailability('male');
      checkVoiceAvailability('author');
    }

    function wireEvents() {
      var playBtn = container.querySelector('.bk-play-btn');
      var playIcon = container.querySelector('.bk-play-icon');
      var prevBtn = container.querySelector('.bk-prev');
      var nextBtn = container.querySelector('.bk-next');
      var backBtn = container.querySelector('.bk-back');
      var fwdBtn = container.querySelector('.bk-fwd');
      var speedBtn = container.querySelector('.bk-speed');
      var rangeEl = container.querySelector('.bk-range');
      var curEl = container.querySelector('.bk-cur');
      var durEl = container.querySelector('.bk-dur');

      playBtn.addEventListener('click', togglePlay);
      prevBtn.addEventListener('click', function () {
        if (audio.currentTime > 4) {
          audio.currentTime = 0;
        } else if (currentIdx > 0) {
          loadChapter(currentIdx - 1, 0, !audio.paused);
        }
      });
      nextBtn.addEventListener('click', function () {
        if (currentIdx + 1 < manifest.chapters.length) {
          loadChapter(currentIdx + 1, 0, !audio.paused);
        }
      });
      backBtn.addEventListener('click', function () { seekBy(-15); });
      fwdBtn.addEventListener('click', function () { seekBy(15); });
      speedBtn.addEventListener('click', function () {
        var idx = SPEEDS.indexOf(rate);
        rate = SPEEDS[(idx + 1) % SPEEDS.length];
        safeStore.setItem(RATE_KEY, String(rate));
        speedBtn.textContent = rate + '×';
        audio.playbackRate = rate;
      });

      container.querySelectorAll('.ls-voice-opt').forEach(function (o) {
        o.addEventListener('click', function () { switchVoice(o.getAttribute('data-voice')); });
      });

      rangeEl.addEventListener('input', function () {
        isScrubbing = true;
        var val = parseFloat(rangeEl.value) || 0;
        curEl.textContent = formatTime(val);
        var max = parseFloat(rangeEl.max) || 100;
        rangeEl.style.setProperty('--ls-pct', Math.min(100, (val / max) * 100) + '%');
      });
      rangeEl.addEventListener('change', function () {
        audio.currentTime = parseFloat(rangeEl.value) || 0;
        isScrubbing = false;
      });

      if (!audioWired) {
        audioWired = true;
        audio.addEventListener('play', function () {
          var pi = container.querySelector('.bk-play-icon'); if (pi) pi.textContent = '⏸';
          var pb = container.querySelector('.bk-play-btn'); if (pb) pb.setAttribute('aria-label', 'Pause audiobook');
          container.classList.add('is-playing');
        });
        audio.addEventListener('pause', function () {
          var pi = container.querySelector('.bk-play-icon'); if (pi) pi.textContent = '▶';
          var pb = container.querySelector('.bk-play-btn'); if (pb) pb.setAttribute('aria-label', 'Play audiobook');
          container.classList.remove('is-playing');
        });
        audio.addEventListener('loadedmetadata', function () {
          if (audio.duration > 0) {
            var de = container.querySelector('.bk-dur'); if (de) de.textContent = formatTime(audio.duration);
            var re = container.querySelector('.bk-range'); if (re) re.max = audio.duration;
          }
        });
        audio.addEventListener('timeupdate', function () {
          var ch = manifest.chapters[currentIdx];
          var dur = audio.duration || (ch && ch.duration) || 0;
          var cur = audio.currentTime || 0;
          var re = container.querySelector('.bk-range');
          var ce = container.querySelector('.bk-cur');
          var de = container.querySelector('.bk-dur');
          if (!isScrubbing && dur > 0 && re) {
            re.max = dur;
            re.value = cur;
            re.style.setProperty('--ls-pct', Math.min(100, (cur / dur) * 100) + '%');
          }
          if (ce) ce.textContent = formatTime(cur);
          if (dur > 0 && de) de.textContent = formatTime(dur);
          if (cur > 2) {
            safeStore.setItem(STATE_KEY, JSON.stringify({ idx: currentIdx, time: Math.floor(cur) }));
          }
        });
        audio.addEventListener('ended', function () {
          if (currentIdx + 1 < manifest.chapters.length) {
            loadChapter(currentIdx + 1, 0, true);
          } else {
            safeStore.removeItem(STATE_KEY);
          }
        });
      }
    }

    function togglePlay() {
      if (audio.paused) {
        audio.playbackRate = rate;
        audio.play();
        setupMediaSession();
      } else {
        audio.pause();
      }
    }

    function seekBy(delta) {
      if (!isFinite(audio.duration)) return;
      audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + delta));
    }

    function loadChapter(idx, startSec, autoplay) {
      currentIdx = idx;
      var ch = manifest.chapters[idx];
      if (!ch) return;

      container.querySelector('.bk-chapter-title').textContent = ch.title;
      container.querySelector('.bk-dur').textContent = formatTime(ch.duration);
      container.querySelector('.bk-cur').textContent = formatTime(startSec || 0);
      var rangeEl = container.querySelector('.bk-range');
      rangeEl.max = ch.duration || 100;
      rangeEl.value = startSec || 0;
      rangeEl.style.setProperty('--ls-pct', ch.duration ? ((startSec || 0) / ch.duration) * 100 + '%' : '0%');

      var rows = container.querySelectorAll('.bk-ch-item');
      rows.forEach(function (r, i) {
        r.classList.toggle('active', i === idx);
      });

      audio.src = ch.src;
      audio.playbackRate = rate;
      if (startSec > 0) {
        audio.addEventListener('loadedmetadata', function onMeta() {
          audio.removeEventListener('loadedmetadata', onMeta);
          audio.currentTime = Math.min(startSec, audio.duration || startSec);
        });
      }
      if (autoplay) {
        audio.play();
        setupMediaSession();
      }
    }

    function restoreState() {
      var saved = null;
      try { saved = JSON.parse(safeStore.getItem(STATE_KEY) || 'null'); } catch (e) {}
      if (saved && typeof saved.idx === 'number' && manifest.chapters[saved.idx]) {
        loadChapter(saved.idx, saved.time || 0, false);
      } else {
        loadChapter(0, 0, false);
      }
    }

    function setupMediaSession() {
      if (!('mediaSession' in navigator) || !manifest) return;
      var ch = manifest.chapters[currentIdx];
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: ch ? ch.title : manifest.bookTitle,
          artist: manifest.author,
          album: manifest.bookTitle,
          artwork: [
            { src: 'assets/book/the-distance-between-two-homes-cover.png', type: 'image/png' }
          ]
        });
        navigator.mediaSession.setActionHandler('play', togglePlay);
        navigator.mediaSession.setActionHandler('pause', togglePlay);
        navigator.mediaSession.setActionHandler('previoustrack', function () {
          if (currentIdx > 0) loadChapter(currentIdx - 1, 0, true);
        });
        navigator.mediaSession.setActionHandler('nexttrack', function () {
          if (currentIdx + 1 < manifest.chapters.length) loadChapter(currentIdx + 1, 0, true);
        });
        navigator.mediaSession.setActionHandler('seekbackward', function (d) {
          seekBy(-(d && d.seekOffset ? d.seekOffset : 15));
        });
        navigator.mediaSession.setActionHandler('seekforward', function (d) {
          seekBy(d && d.seekOffset ? d.seekOffset : 15);
        });
      } catch (e) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
