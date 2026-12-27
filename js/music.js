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
  /* room sync: when in an online room, whoever plays a song broadcasts
     {videoId, playing} via online.js so it plays on everyone's phone.
     Anyone can still stop it on their own device only. */
  var roomHook = null;        // fn({videoId, playing}) set by online.js
  var applyingRemote = false; // applying someone else's song: don't rebroadcast
  var ownBroadcast = false;   // current room song was started by me
  var remoteBy = null;        // name of who started the room song
  var roomVideoId = null;     // current room song (for personal resume)
  var localStopped = false;   // I stopped the room song on my device only
  function notifyRoom(playing, videoId) {
    if (roomHook && !applyingRemote) {
      try { roomHook({ videoId: videoId || currentVideoId, playing: !!playing }); }
      catch (e) {}
    }
  }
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

  function startVideo(videoId, opts) {
    opts = opts || {};
    wantPlaying = true;
    localStopped = false;
    if (!opts.remote && !opts.silent) {
      ownBroadcast = true; remoteBy = null; roomVideoId = videoId;
      notifyRoom(true, videoId);
    }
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

  function pauseMusic(opts) {
    opts = opts || {};
    wantPlaying = false;
    if (!opts.remote && !opts.silent) {
      ownBroadcast = false; remoteBy = null; roomVideoId = null;
      notifyRoom(false, currentVideoId);
    }
    save('sd-music-on', 'off');
    if (player) { try { player.pauseVideo(); } catch (e) {} }
    setStatus(opts.status || 'গান বন্ধ আছে। আবার চালু করতে ▶️ প্লে চাপ দাও।');
    refreshUI();
  }

  /* Someone in the room played/stopped a song: mirror it here, quietly.
     Browsers may block sound before the first tap, so also arm a
     one-time tap-to-start. Never rebroadcasts. */
  function applyRemote(msg) {
    if (!msg) return;
    if (msg.playing) {
      var id = parseYouTubeId(msg.videoId || msg.link || '');
      if (!id) return;
      applyingRemote = true;
      try {
        remoteBy = String(msg.by || 'বন্ধু').slice(0, 20);
        ownBroadcast = false;
        roomVideoId = id;
        var input = $('musicLinkInput');
        if (input) input.value = 'https://youtu.be/' + id;
        startVideo(id, { remote: true });
        setStatus('🎵 ' + remoteBy + ' গান চালিয়েছে — সবার ফোনে ব্যাকগ্রাউন্ডে বাজছে। ' +
          'নিজের ফোনে বন্ধ করতে ⏸️ চাপ দাও।');
        if (global.SD && global.SD.toast) {
          global.SD.toast('🎵 ' + remoteBy + ' গান চালিয়েছে — তোমার ফোনেও বাজবে। ' +
            'না বাজলে পর্দায় একবার ট্যাপ করো।', 4200);
        }
        var arm = function () {
          document.removeEventListener('pointerdown', arm, true);
          if (wantPlaying && player) { try { player.playVideo(); } catch (e) {} }
        };
        document.addEventListener('pointerdown', arm, true);
      } finally { applyingRemote = false; }
    } else {
      applyingRemote = true;
      try {
        remoteBy = null; ownBroadcast = false; roomVideoId = null; localStopped = false;
        pauseMusic({ remote: true,
          status: 'রুমের গান বন্ধ করা হয়েছে। নিজে চালাতে চাইলে লিংক দিয়ে ▶️ প্লে চাপ দাও।' });
      } finally { applyingRemote = false; }
    }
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
      if (wantPlaying) {
        if (roomHook && remoteBy && !ownBroadcast) {
          // room song started by someone else: stop on my device only
          localStopped = true;
          pauseMusic({ silent: true,
            status: 'তোমার ফোনে গান বন্ধ করলে — বাকিদের ফোনে বাজতে থাকবে। ' +
              'আবার শুনতে ▶️ প্লে চাপ দাও।' });
        } else pauseMusic();
      } else if (localStopped && roomVideoId &&
                 !(($('musicLinkInput') || {}).value &&
                   parseYouTubeId($('musicLinkInput').value) &&
                   parseYouTubeId($('musicLinkInput').value) !== roomVideoId)) {
        startVideo(roomVideoId, { silent: true }); // resume room song locally
      } else playFromInput();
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
        if (!wantPlaying) startVideo(id, { silent: true }); // don't hijack the room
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
    openPanel: openPanel, closePanel: closePanel,
    // online.js: broadcast my play/stop to the room; apply others' here
    setRoomHook: function (fn) { roomHook = fn || null; },
    applyRemote: applyRemote,
    roomState: function () {
      return { videoId: roomVideoId, playing: !!(roomVideoId && (wantPlaying || localStopped)),
               by: remoteBy, own: ownBroadcast };
    }
  };
})(window);
