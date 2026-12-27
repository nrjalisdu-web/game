/* সাতের ডাক — background music from a pasted YouTube link.
   Uses the YouTube IFrame API. The player lives (small) inside the
   music panel; closing the panel only fades it out (visibility), so
   the song keeps playing in the background while you play. Game sound
   effects are separate (effects.js) and unaffected. */
(function (global) {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- link parsing ---------- */
  var ID_RE = /^[A-Za-z0-9_-]{11}$/;
  function parseYouTubeId(input) {
    if (!input) return null;
    var s = String(input).trim();
    if (!s) return null;
    if (ID_RE.test(s)) return s; // bare video id
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    var url;
    try { url = new URL(s); } catch (e) { return null; }
    var host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
    var parts = url.pathname.split('/').filter(Boolean);
    var id = null;
    if (host === 'youtu.be') {
      id = parts[0] || null;
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (parts[0] === 'watch') id = url.searchParams.get('v');
      else if (parts[0] === 'shorts' || parts[0] === 'embed' ||
               parts[0] === 'live' || parts[0] === 'v') id = parts[1] || null;
    }
    return (id && ID_RE.test(id)) ? id : null;
  }

  /* ---------- state ---------- */
  var player = null;          // YT.Player once created
  var apiReady = false;       // iframe_api loaded
  var apiLoading = false;
  var pendingVideoId = null;  // start this once the player is ready
  var currentVideoId = null;
  var wantPlaying = false;    // user intent (survives panel close)
  var volume = 28;
  try {
    var v = parseInt(localStorage.getItem('sd-music-vol'), 10);
    if (!isNaN(v)) volume = Math.max(0, Math.min(100, v));
  } catch (e) {}

  function savedLink() {
    try { return localStorage.getItem('sd-music-link') || ''; } catch (e) { return ''; }
  }
  function save(key, val) { try { localStorage.setItem(key, val); } catch (e) {} }

  function setStatus(msg, isError) {
    var el = $('musicStatus');
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('music-error', !!isError);
  }
  function refreshUI() {
    var btn = $('musicToggleBtn');
    if (btn) btn.textContent = wantPlaying ? '⏸️ গান বন্ধ করো' : '▶️ প্লে করো';
    var top = $('musicBtn');
    if (top) {
      top.innerHTML = (wantPlaying ? '🎶' : '🎵') + '<span class="btn-label">গান</span>';
      top.classList.toggle('music-playing', wantPlaying);
      top.title = wantPlaying ? 'গান বাজছে — বন্ধ/বদলাতে চাপ দাও' : 'ব্যাকগ্রাউন্ডে গান বাজাও';
    }
    var wrap = $('ytPlayerWrap');
    if (wrap) wrap.classList.toggle('hidden', !currentVideoId && !pendingVideoId);
  }

  /* ---------- YouTube IFrame API ---------- */
  function loadApi() {
    if (apiReady || apiLoading) return;
    apiLoading = true;
    var prev = global.onYouTubeIframeAPIReady;
    global.onYouTubeIframeAPIReady = function () {
      apiReady = true; apiLoading = false;
      if (typeof prev === 'function') { try { prev(); } catch (e) {} }
      if (pendingVideoId) createPlayer(pendingVideoId);
    };
    var tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = function () {
      apiLoading = false;
      setStatus('YouTube লোড করা যায়নি — ইন্টারনেট সংযোগটা দেখে আবার চেষ্টা করো।', true);
    };
    document.head.appendChild(tag);
  }

  function createPlayer(videoId) {
    pendingVideoId = null;
    currentVideoId = videoId;
    refreshUI();
    player = new global.YT.Player('ytPlayer', {
      width: '100%', height: '100%', videoId: videoId,
      playerVars: {
        autoplay: 1, controls: 1, loop: 1, playlist: videoId,
        rel: 0, modestbranding: 1, playsinline: 1
      },
      events: {
        onReady: function (ev) {
          ev.target.setVolume(volume);
          if (wantPlaying) ev.target.playVideo();
          setStatus('🎵 গান বাজছে ব্যাকগ্রাউন্ডে — প্যানেল বন্ধ করলেও বাজতে থাকবে।');
        },
        onStateChange: function (ev) {
          // loop fallback (playlist loop usually handles it)
          if (ev.data === global.YT.PlayerState.ENDED && wantPlaying) {
            try { ev.target.seekTo(0); ev.target.playVideo(); } catch (e) {}
          }
        },
        onError: function (ev) {
          wantPlaying = false; refreshUI();
          var msgs = {
            2: 'লিংকটা ঠিক মনে হচ্ছে না — YouTube থেকে গানের লিংকটা আবার কপি করে দাও।',
            5: 'এই গানটা এই ব্রাউজারে বাজানো যাচ্ছে না, অন্য একটা লিংক দাও।',
            100: 'ভিডিওটা পাওয়া যায়নি — হয়তো মুছে ফেলা হয়েছে বা প্রাইভেট করা।',
            101: 'এই ভিডিওর মালিক অন্য সাইটে বাজানো বন্ধ রেখেছে — অন্য গানের লিংক দাও।',
            150: 'এই ভিডিওর মালিক অন্য সাইটে বাজানো বন্ধ রেখেছে — অন্য গানের লিংক দাও।'
          };
          setStatus(msgs[ev.data] || 'গানটা বাজানো যায়নি — অন্য একটা YouTube লিংক দিয়ে দেখো।', true);
        }
      }
    });
  }

  function startVideo(videoId) {
    wantPlaying = true;
    save('sd-music-on', 'on');
    refreshUI();
    if (player && currentVideoId === videoId) {
      try { player.setVolume(volume); player.playVideo(); } catch (e) {}
      setStatus('🎵 গান বাজছে ব্যাকগ্রাউন্ডে — প্যানেল বন্ধ করলেও বাজতে থাকবে।');
      return;
    }
    if (player && currentVideoId !== videoId) {
      currentVideoId = videoId;
      // loop continues via the ENDED handler (seek back + play)
      try { player.loadVideoById(videoId); } catch (e) {}
      try { player.setVolume(volume); } catch (e) {}
      setStatus('🎵 গান বাজছে ব্যাকগ্রাউন্ডে — প্যানেল বন্ধ করলেও বাজতে থাকবে।');
      return;
    }
    pendingVideoId = videoId;
    refreshUI();
    setStatus('গান লোড হচ্ছে…');
    if (apiReady) createPlayer(videoId); else loadApi();
  }

  function pauseMusic() {
    wantPlaying = false;
    save('sd-music-on', 'off');
    if (player) { try { player.pauseVideo(); } catch (e) {} }
    setStatus('গান বন্ধ আছে। আবার চালু করতে ▶️ প্লে চাপ দাও।');
    refreshUI();
  }

  function playFromInput() {
    var input = $('musicLinkInput');
    var link = input ? input.value.trim() : '';
    if (!link) {
      setStatus('আগে YouTube গানের লিংকটা পেস্ট করো।', true);
      if (input) input.focus();
      return;
    }
    var id = parseYouTubeId(link);
    if (!id) {
      setStatus('এটা ঠিক YouTube লিংক মনে হচ্ছে না। YouTube-এ গানটা খুলে Share → Copy link করে এখানে পেস্ট করো।', true);
      return;
    }
    save('sd-music-link', link);
    startVideo(id);
  }

  /* ---------- panel open/close ---------- */
  function openPanel() {
    var p = $('musicPanel');
    if (!p) return;
    p.classList.remove('music-closed');
    var input = $('musicLinkInput');
    if (input && !input.value) input.value = savedLink();
  }
  function closePanel() {
    var p = $('musicPanel');
    if (p) p.classList.add('music-closed');
  }
  function panelOpen() {
    var p = $('musicPanel');
    return !!p && !p.classList.contains('music-closed');
  }

  function init() {
    var topBtn = $('musicBtn');
    if (!topBtn) return;
    var input = $('musicLinkInput');
    var vol = $('musicVolume');
    if (input) input.value = savedLink();
    if (vol) {
      vol.value = volume;
      vol.addEventListener('input', function () {
        volume = parseInt(vol.value, 10) || 0;
        save('sd-music-vol', String(volume));
        if (player) { try { player.setVolume(volume); } catch (e) {} }
      });
    }
    topBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (panelOpen()) closePanel(); else openPanel();
    });
    $('musicCloseBtn').addEventListener('click', closePanel);
    $('musicToggleBtn').addEventListener('click', function () {
      if (wantPlaying) pauseMusic(); else playFromInput();
    });
    if (input) {
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); playFromInput(); }
      });
    }
    document.addEventListener('click', function (ev) {
      if (!panelOpen()) return;
      var p = $('musicPanel');
      if (p && !p.contains(ev.target) && ev.target !== topBtn) closePanel();
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && panelOpen()) closePanel();
    });
    refreshUI();

    /* Saved song from last time: browsers block autoplay with sound, so
       arm it to start on the first tap/click/keypress anywhere. */
    var link = savedLink();
    var wasOn = false;
    try { wasOn = localStorage.getItem('sd-music-on') === 'on'; } catch (e) {}
    var id = link ? parseYouTubeId(link) : null;
    if (id && wasOn) {
      setStatus('আগের গানটা মনে আছে — পর্দায় একবার ট্যাপ করলেই বাজতে শুরু করবে।');
      var arm = function () {
        document.removeEventListener('pointerdown', arm, true);
        document.removeEventListener('keydown', arm, true);
        if (!wantPlaying) startVideo(id);
      };
      document.addEventListener('pointerdown', arm, true);
      document.addEventListener('keydown', arm, true);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();

  global.SDMusic = {
    parseYouTubeId: parseYouTubeId,
    isPlaying: function () { return wantPlaying; },
    openPanel: openPanel, closePanel: closePanel
  };
})(window);
