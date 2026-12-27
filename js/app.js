/* সাতের ডাক — UI rendering, local modes (vs computer / pass-and-play),
   theme, sound, chat sidebar UI. Online networking lives in online.js. */
(function () {
  'use strict';
  var E = window.SaaterDaak, AI = window.SaaterDaakAI,
      Fx = window.SaaterDaakFx, Chat = window.SaaterDaakChat;
  var $ = function (id) { return document.getElementById(id); };
  var BN_DIGITS = ['০','১','২','৩','৪','৫','৬','৭','৮','৯'];
  function bn(n) {
    return String(n).replace(/[0-9]/g, function (d) { return BN_DIGITS[+d]; })
      .replace('-', '−');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var RANK_LABEL = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J' };
  function rankLabel(r) { return RANK_LABEL[r] || String(r); }
  function isRed(suit) { return suit === 'H' || suit === 'D'; }

  var toastTimer = null;
  function toast(msg, ms) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, ms || 3200);
  }

  /* ---------- screens / theme / sound ---------- */
  var currentScreen = 'home';
  function showScreen(name) {
    currentScreen = name;
    ['home', 'lobby', 'game'].forEach(function (s) {
      $(s + 'Screen').classList.toggle('hidden', s !== name);
    });
    $('homeBtn').classList.toggle('hidden', name === 'home');
    document.body.classList.toggle('playing', name === 'game');
    if (name !== 'game') hideResult();
    // chat button stays on the side in lobby + game, always
    setChatVisible(name !== 'home');
  }
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('themeBtn').textContent = theme === 'day' ? '☀️' : '🌙';
    try { localStorage.setItem('sd-theme', theme); } catch (e) {}
  }
  $('themeBtn').addEventListener('click', function () {
    var now = document.documentElement.getAttribute('data-theme');
    applyTheme(now === 'day' ? 'night' : 'day');
  });
  applyTheme(document.documentElement.getAttribute('data-theme') || 'night');
  function refreshSoundBtn() {
    $('soundBtn').textContent = Fx.isSoundOn() ? '🔊' : '🔇';
    $('soundBtn').title = Fx.isSoundOn() ? 'শব্দ বন্ধ করো' : 'শব্দ চালু করো';
  }
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest && ev.target.closest('button');
    if (!btn || btn.id === 'soundBtn' || btn.classList.contains('hand-card') ||
        btn.classList.contains('bid-btn')) return;
    Fx.sounds.click();
  });
  $('soundBtn').addEventListener('click', function () {
    Fx.setSound(!Fx.isSoundOn()); refreshSoundBtn();
    if (Fx.isSoundOn()) Fx.sounds.click();
  });
  refreshSoundBtn();
  $('rulesBtn').addEventListener('click', function () { $('rulesOverlay').classList.remove('hidden'); });
  $('closeRulesBtn').addEventListener('click', function () { $('rulesOverlay').classList.add('hidden'); });
  $('homeBtn').addEventListener('click', function () {
    if (window.SDOnline) window.SDOnline.leaveRoom(true);
    stopLocal();
    setChatVisible(false);
    showScreen('home');
  });

  /* ---------- name (no login; just remember last name) ---------- */
  var nameInput = $('playerName');
  try { nameInput.value = localStorage.getItem('sd-name') || ''; } catch (e) {}
  nameInput.addEventListener('input', function () {
    try { localStorage.setItem('sd-name', nameInput.value.trim()); } catch (e) {}
  });
  function myName() {
    var n = nameInput.value.trim();
    if (!n) {
      n = 'খেলোয়াড় ' + Math.floor(100 + Math.random() * 900);
      nameInput.value = n;
      try { localStorage.setItem('sd-name', n); } catch (e) {}
    }
    return n.slice(0, 20);
  }

  /* ---------- difficulty pickers ---------- */
  var soloDifficulty = 'medium', hostDifficulty = 'medium';
  function wireDiffRow(rowId, setter) {
    var row = $(rowId);
    row.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.diff-btn');
      if (!btn) return;
      row.querySelectorAll('.diff-btn').forEach(function (b) { b.classList.remove('selected'); });
      btn.classList.add('selected');
      setter(btn.dataset.diff);
    });
  }
  wireDiffRow('soloDiffRow', function (d) { soloDifficulty = d; });
  wireDiffRow('hostDiffRow', function (d) { hostDifficulty = d; });

  /* ---------- home panels ---------- */
  function togglePanel(id) {
    ['onlinePanel', 'soloPanel', 'passPanel'].forEach(function (p) {
      $(p).classList.toggle('hidden', p !== id || !$(p).classList.contains('hidden'));
    });
    var el = $(id);
    if (!el.classList.contains('hidden')) if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  $('modeOnline').addEventListener('click', function () { togglePanel('onlinePanel'); });
  $('modeSolo').addEventListener('click', function () { togglePanel('soloPanel'); });
  $('modePass').addEventListener('click', function () { togglePanel('passPanel'); });

  /* ---------- card DOM ---------- */
  function cardFace(card) {
    var label = rankLabel(card.rank), sym = E.SUIT_SYMBOL[card.suit];
    return '<div class="card-face' + (isRed(card.suit) ? ' red' : '') + '">' +
      '<div class="corner">' + label + '<small>' + sym + '</small></div>' +
      '<div class="pip">' + sym + '</div>' +
      '<div class="corner br">' + label + '<small>' + sym + '</small></div></div>';
  }
  var POS = ['bottom', 'right', 'top', 'left'];
  /* Card animation timing: slow, clear sweeps (see style.css). */
  var ANIM = { cardFlyMs: 850, collectDelayMs: 1000, collectMs: 900,
               trickPauseMs: 3000 };
  var seenPlayIds = {}, seenPlayHand = -1, lastCenterKey = '', lastOwnFlyAt = 0;
  var dealtHandNo = -1, dealtHandLen = 0;
  function relPos(seat, viewer) { return POS[(seat - viewer + 4) % 4]; }

  /* ---------- snapshot rendering ---------- */
  var actionHandler = null;
  function setActionHandler(fn) { actionHandler = fn; }
  function act(action) { if (actionHandler) actionHandler(action); }

  var lastResultKey = '';
  function hideResult() { $('resultOverlay').classList.add('hidden'); lastResultKey = ''; }

  function teamNames(snap, team) {
    return snap.players.filter(function (p) { return E.teamOf(p.seat) === team; })
      .map(function (p) { return p.name; }).join(' + ');
  }

  var prevSnapKey = null;
  function soundForSnap(snap, viewer, opts) {
    var prev = prevSnapKey;
    var cur = {
      hand: snap.handNumber, phase: snap.phase, turn: snap.turn,
      bids: snap.bids.length, viewer: viewer,
      lastBidSeat: snap.bids.length ? snap.bids[snap.bids.length - 1].seat : -1,
      lastBidAmt: snap.bids.length ? snap.bids[snap.bids.length - 1].amount : -1
    };
    prevSnapKey = cur;
    if (opts.hideHand) return;
    if (!prev || prev.hand !== cur.hand) {
      if (cur.phase === 'bidding') { Fx.sounds.shuffle(); setTimeout(Fx.sounds.deal, 750); }
      return;
    }
    if (cur.bids > prev.bids && cur.lastBidSeat !== viewer) {
      if (cur.lastBidAmt === 0) Fx.sounds.pass(); else Fx.sounds.bid();
    }
    if (prev.phase === 'trump' && cur.phase === 'playing') Fx.sounds.deal();
    var myTurn = (cur.phase === 'bidding' || cur.phase === 'playing') && cur.turn === viewer;
    var wasMyTurn = (prev.phase === 'bidding' || prev.phase === 'playing') &&
      prev.turn === viewer && prev.viewer === viewer;
    if (myTurn && !wasMyTurn && prev.phase !== 'handEnd') Fx.sounds.turn();
  }
  function render(snap, opts) {
    opts = opts || {};
    var viewer = snap.viewerSeat == null ? 0 : snap.viewerSeat;
    soundForSnap(snap, viewer, opts);
    /* scoreboard: compact team badges (blue / red) with tricks, bid and
       points — no long names here, so nothing is cut off on mobile.
       Names live at the seats, with a matching team-colour dot. */
    var info = 'হাত ' + bn(snap.handNumber);
    $('scoreboard').innerHTML =
      [0, 1].map(function (team) {
        var bidAmt = null;
        if (snap.bid && E.teamOf(snap.bidder) === team) bidAmt = snap.bid;
        else if (!snap.bid && snap.currentBid &&
                 E.teamOf(snap.currentBid.seat) === team) bidAmt = snap.currentBid.amount;
        return '<div class="score-chip t' + team + '" title="' +
          esc(teamNames(snap, team)) + '">' +
          '<span class="team-badge ' + (team === 0 ? 'blue' : 'red') + '">' +
          (team === 0 ? '♠' : '♥') + '</span>' +
          '<span class="score-stats">' +
          '<span class="stat">পিঠ <b>' + bn(snap.teamTricks[team]) + '</b></span>' +
          (bidAmt != null
            ? '<span class="stat bid-stat">ডাক <b>' + bn(bidAmt) + '</b></span>' : '') +
          '<span class="stat">পয়েন্ট <b>' + bn(snap.scores[team]) + '</b></span>' +
          '</span></div>';
      }).join('') +
      '<div class="score-chip info">' + info + '</div>';

    /* seats */
    var sittingOut = (snap.bid === 10 && snap.bidder != null)
      ? E.partnerOf(snap.bidder) : -1;
    snap.players.forEach(function (p) {
      var pos = relPos(p.seat, viewer);
      var el = $('seat' + pos.charAt(0).toUpperCase() + pos.slice(1));
      var badges = '';
      if (snap.dealer === p.seat) badges += '<span class="badge dealer">বাঁটছে</span>';
      if (snap.bidder === p.seat && snap.bid) badges += '<span class="badge bidder">ডাক ' + bn(snap.bid) + '</span>';
      if (p.seat === sittingOut) badges += '<span class="badge sitting">বসে আছে</span>';
      if (p.connected === false) badges += '<span class="badge off">সংযোগ নেই</span>';
      var bidNote = '';
      var myBid = snap.bids.filter(function (b) { return b.seat === p.seat; })[0];
      if (snap.phase === 'bidding' && myBid) {
        bidNote = myBid.amount ? 'ডাক দিয়েছে ' + bn(myBid.amount) : 'পাস';
      }
      var fan = '';
      if (pos !== 'bottom' && snap.phase !== 'bidding') {
        fan = '<div class="mini-fan">' +
          Array.from({ length: Math.min(p.cardCount, 13) }).map(function () {
            return '<span class="back"></span>';
          }).join('') + '</div>';
      } else if (pos !== 'bottom') {
        fan = '<div class="mini-fan">' +
          Array.from({ length: p.cardCount }).map(function () {
            return '<span class="back"></span>';
          }).join('') + '</div>';
      }
      var replace = '';
      if (opts.isHost && p.connected === false && p.type === 'human' &&
          snap.phase !== 'matchEnd') {
        replace = '<div><button class="btn small replace-btn" data-replace="' + p.seat +
          '">🤖 বট বসাও</button></div>';
      }
      el.innerHTML =
        '<span class="name-plate' + (snap.turn === p.seat ? ' turn' : '') + '">' +
        '<span class="team-dot ' + (E.teamOf(p.seat) === 0 ? 'blue' : 'red') + '"></span>' +
        esc(p.name) + badges +
        '<span class="sub">পিঠ ' + bn(snap.tricksBySeat[p.seat]) +
        (bidNote ? ' · ' + bidNote : '') + '</span></span>' + fan + replace;
    });
    document.querySelectorAll('[data-replace]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        act({ kind: 'replaceBot', seat: Number(btn.dataset.replace) });
      });
    });

    /* center */
    var center = '';
    if (snap.phase === 'playing' || snap.phase === 'trickEnd') {
      if (snap.trumpRevealed) {
        center += '<div class="trump-info">রং: ' + E.SUIT_SYMBOL[snap.trumpSuit] + ' ' +
          E.SUIT_BN[snap.trumpSuit] + '</div>';
      } else if (snap.hiddenTrump) {
        center += '<div class="trump-info">রং এখনো লুকানো 🤫</div>' +
          '<div class="hidden-trump" title="লুকানো রং">?</div>';
      }
    }
    var trickPlays = snap.phase === 'trickEnd' && snap.lastTrick
      ? snap.lastTrick.plays : snap.currentTrick;
    var winnerSeat = snap.phase === 'trickEnd' && snap.lastTrick ? snap.lastTrick.winner : -1;
    if (seenPlayHand !== snap.handNumber) { seenPlayIds = {}; seenPlayHand = snap.handNumber; }
    trickPlays.forEach(function (play, i) {
      var isNew = !seenPlayIds[play.card.id];
      seenPlayIds[play.card.id] = true;
      /* Own card already swept up from the hand; don't sweep it twice. */
      if (play.seat === viewer && Date.now() - lastOwnFlyAt < 1600) isNew = false;
      var cls = 'played-card' + (play.seat === winnerSeat ? ' winner' : '') +
        (isNew ? ' just-played' : '') +
        (winnerSeat >= 0 ? ' collecting collect-to-' + relPos(winnerSeat, viewer) : '');
      center += '<div class="' + cls + '" data-pos="' + relPos(play.seat, viewer) +
        '" style="--collect-delay:' + (ANIM.collectDelayMs + i * 90) + 'ms">' +
        cardFace(play.card) + '</div>';
    });
    var banner = turnBanner(snap, viewer);
    if (banner) center += '<div class="turn-banner">' + banner + '</div>';
    /* Only rebuild the center when it actually changed, so running
       sweep/collect animations are not restarted by re-renders. */
    var centerKey = snap.handNumber + '|' + snap.phase + '|' + viewer + '|' +
      trickPlays.map(function (x) { return x.seat + ':' + x.card.id; }).join(',') +
      '|' + winnerSeat + '|' + (snap.trumpRevealed ? snap.trumpSuit : '') +
      '|' + banner;
    if (centerKey !== lastCenterKey) {
      lastCenterKey = centerKey;
      $('centerArea').innerHTML = center;
    }

    /* action bar */
    renderActionBar(snap, viewer, opts);
    /* hand */
    renderHand(snap, viewer, opts);
    /* result overlay */
    renderResult(snap, opts);
  }

  function turnBanner(snap, viewer) {
    if (snap.phase === 'trickEnd' && snap.lastTrick) {
      return 'পিঠ পেল ' + esc(snap.players[snap.lastTrick.winner].name) + ' 🎉';
    }
    if (snap.turn == null) return '';
    if (snap.turn === viewer) return '';
    var name = esc(snap.players[snap.turn].name);
    if (snap.phase === 'bidding') return name + ' ডাক ভাবছে…';
    if (snap.phase === 'trump') return name + ' রং লুকাচ্ছে…';
    if (snap.phase === 'playing') return name + '-এর চাল…';
    return '';
  }

  function renderActionBar(snap, viewer, opts) {
    var bar = $('actionBar');
    if (snap.phase === 'bidding') {
      if (snap.turn === viewer && snap.yourLegalBids.length) {
        var forced = snap.dealerForced;
        bar.innerHTML = '<span>' + (forced
          ? 'কেউ ডাকেনি — তোমাকেই ডাকতে হবে! কত ডাকবে?'
          : 'তোমার ৫টা তাস দেখে ডাক দাও:') + '</span>' +
          snap.yourLegalBids.map(function (b) {
            return b === 0
              ? '<button class="bid-btn pass" data-bid="0">পাস</button>'
              : '<button class="bid-btn" data-bid="' + b + '">' + bn(b) + '</button>';
          }).join('');
        bar.querySelectorAll('[data-bid]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            Fx.sounds.bid();
            act({ kind: 'bid', amount: Number(btn.dataset.bid) });
          });
        });
      } else {
        bar.innerHTML = '<span>ডাক চলছে… ' +
          (snap.currentBid
            ? 'সর্বোচ্চ ডাক ' + bn(snap.currentBid.amount) + ' — ' +
              esc(snap.players[snap.currentBid.seat].name)
            : 'এখনো কেউ ডাকেনি') + '</span>';
      }
      return;
    }
    if (snap.phase === 'trump') {
      bar.innerHTML = snap.bidder === viewer
        ? '<span>🤫 কোন তাসটা লুকিয়ে রং করবে? ওই তাসে চাপ দাও</span>'
        : '<span>' + esc(snap.players[snap.bidder].name) + ' রং লুকাচ্ছে…</span>';
      return;
    }
    if (snap.phase === 'playing') {
      bar.innerHTML = snap.turn === viewer
        ? '<span>তোমার চাল — কার্ডটা উপরে সোয়াইপ করো 👆</span>'
        : '<span>পিঠ ' + bn(snap.tricksPlayed + 1) + ' / ' + bn(13) + '</span>';
      return;
    }
    bar.innerHTML = '';
  }

  function renderHand(snap, viewer, opts) {
    var area = $('handArea');
    if (opts.hideHand) { area.innerHTML = ''; return; }
    var hand = snap.yourHand || [];
    if (!hand.length) { area.innerHTML = ''; return; }
    var legal = {};
    (snap.yourLegalCards || []).forEach(function (id) { legal[id] = true; });
    var selectingTrump = snap.phase === 'trump' && snap.bidder === viewer;
    var myTurn = snap.phase === 'playing' && snap.turn === viewer;
    /* Deal animation only when cards are dealt (new hand, or 5 -> 13),
       never when a card is played and the hand shrinks. */
    var dealing = hand.length > 0 &&
      (snap.handNumber !== dealtHandNo || hand.length > dealtHandLen);
    if (dealing) { dealtHandNo = snap.handNumber; dealtHandLen = hand.length; }
    else if (snap.handNumber === dealtHandNo) dealtHandLen = Math.max(dealtHandLen, hand.length);
    var dealIdx = 0;
    function cardBtn(card) {
      var cls = 'hand-card' + (dealing ? ' deal-in' : '');
      var dealStyle = dealing
        ? ' style="--deal-delay:' + ((dealIdx++) * 55) + 'ms"' : '';
      if (selectingTrump) cls += ' selectable';
      else if (myTurn) cls += legal[card.id] ? ' legal' : ' illegal';
      return '<button class="' + cls + '"' + dealStyle + ' data-card="' + card.id +
        '" aria-label="' + E.SUIT_BN[card.suit] + ' ' + rankLabel(card.rank) + '">' +
        cardFace(card) + '</button>';
    }
    var twoRows = window.innerWidth < 680 && hand.length > 7;
    if (twoRows) {
      var half = Math.ceil(hand.length / 2);
      area.innerHTML =
        '<div class="hand-row">' + hand.slice(0, half).map(cardBtn).join('') + '</div>' +
        '<div class="hand-row">' + hand.slice(half).map(cardBtn).join('') + '</div>';
    } else {
      area.innerHTML = '<div class="hand-row">' + hand.map(cardBtn).join('') + '</div>';
    }
    area.querySelectorAll('[data-card]').forEach(function (btn) {
      wireCardGesture(btn, {
        selectingTrump: selectingTrump, myTurn: myTurn,
        isLegal: !!legal[btn.dataset.card]
      });
    });
  }


  /* ----- swipe-up to play (pointer drag; double-tap fallback) ----- */
  function shouldPlaySwipe(dy, velocityY) {
    return dy < -45 || (dy < -18 && velocityY < -0.45);
  }
  var suppressClickUntil = 0;
  function wireCardGesture(btn, ctx) {
    var id = btn.dataset.card;
    function reject() {
      btn.classList.remove('shake');
      void btn.offsetWidth;
      btn.classList.add('shake');
      setTimeout(function () { btn.classList.remove('shake'); }, 460);
      toast(ctx.myTurn
        ? 'চালের রঙের কার্ড ফেলতে হবে'
        : 'এখন তোমার চাল নয় — একটু অপেক্ষা করো');
    }
    function play() {
      Fx.sounds.card();
      act({ kind: 'play', cardId: id });
    }
    function flyAndPlay() {
      if (btn.dataset.flying) return; // already sweeping to the table
      btn.dataset.flying = '1';
      var cardRect = btn.getBoundingClientRect();
      var center = $('centerArea').getBoundingClientRect();
      var dx = (center.left + center.width / 2) - (cardRect.left + cardRect.width / 2);
      var dy = (center.top + center.height * 0.66) - (cardRect.top + cardRect.height / 2);
      btn.classList.remove('dragging');
      btn.classList.add('flying');
      btn.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.04) rotate(-3deg)';
      lastOwnFlyAt = Date.now();
      setTimeout(play, 720); // card sweeps slowly to the table (.8s fly)
    }
    btn.addEventListener('dblclick', function (ev) {
      ev.preventDefault();
      if (ctx.selectingTrump) return;
      if (ctx.myTurn && ctx.isLegal) flyAndPlay(); else reject();
    });
    btn.addEventListener('click', function (ev) {
      if (Date.now() < suppressClickUntil) return;
      if (ctx.selectingTrump) {
        Fx.sounds.reveal();
        act({ kind: 'trump', cardId: id });
      } else if (ev.detail === 0 && ctx.myTurn && ctx.isLegal) {
        play(); // keyboard Enter/Space accessibility
      }
      // plain tap/click does NOT play: swipe up (or double-tap) does
    });
    var drag = null;
    btn.addEventListener('pointerdown', function (ev) {
      if (ctx.selectingTrump) return;
      drag = { x: ev.clientX, y: ev.clientY, lastY: ev.clientY,
               lastT: performance.now(), vy: 0, moved: false };
      try { btn.setPointerCapture(ev.pointerId); } catch (e) {}
      btn.classList.add('dragging');
    });
    btn.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var now = performance.now();
      var dt = Math.max(1, now - drag.lastT);
      drag.vy = (ev.clientY - drag.lastY) / dt;
      drag.lastY = ev.clientY; drag.lastT = now;
      var dx = ev.clientX - drag.x;
      var dy = Math.min(24, ev.clientY - drag.y);
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      btn.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.09) rotate(' +
        (dx / 22) + 'deg)';
      drag.dy = dy;
    });
    function endDrag(ev, cancelled) {
      if (!drag) return;
      var dy = drag.dy || 0, vy = drag.vy, moved = drag.moved;
      drag = null;
      btn.classList.remove('dragging');
      if (moved) suppressClickUntil = Date.now() + 350;
      if (!cancelled && shouldPlaySwipe(dy, vy)) {
        if (ctx.myTurn && ctx.isLegal) { flyAndPlay(); return; }
        btn.style.transform = '';
        reject();
        return;
      }
      btn.classList.add('snapback');
      btn.style.transform = '';
      setTimeout(function () { btn.classList.remove('snapback'); }, 300);
    }
    btn.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    btn.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
  }

  function renderResult(snap, opts) {
    if (snap.phase !== 'handEnd' && snap.phase !== 'matchEnd') { hideResult(); return; }
    var key = snap.phase + '-' + snap.handNumber + '-' + snap.scores.join(',');
    if (key === lastResultKey) return;
    lastResultKey = key;
    var r = snap.handResult;
    var title, body = '';
    if (snap.phase === 'matchEnd') {
      title = '🏆 ম্যাচ জিতল ' + teamNames(snap, snap.matchWinner) + '!';
      body = '<p>শেষ স্কোর — ' + esc(teamNames(snap, 0)) + ': <strong>' + bn(snap.scores[0]) +
        '</strong> · ' + esc(teamNames(snap, 1)) + ': <strong>' + bn(snap.scores[1]) + '</strong></p>';
      if (opts.viewerTeam === snap.matchWinner) { Fx.confetti(); Fx.sounds.win(); }
      else if (opts.viewerTeam != null) Fx.sounds.lose();
    } else {
      title = r.made ? '✅ ডাক পূরণ হয়েছে!' : '❌ ডাক ভেঙে গেছে!';
      if (opts.viewerTeam != null && r) {
        if (r.delta[opts.viewerTeam] > 0) Fx.sounds.win(); else Fx.sounds.lose();
      }
    }
    if (r) {
      var bidderName = snap.players[r.bidder].name;
      body += '<table class="result-table">' +
        '<tr><td>' + esc(bidderName) + ' ডেকেছিল</td><td>' + bn(r.bid) + '</td></tr>' +
        '<tr><td>ডাকদারের দল তুলেছে</td><td>' + bn(r.bidTricks) + ' পিঠ</td></tr>' +
        '<tr><td>প্রতিপক্ষ তুলেছে</td><td>' + bn(r.defTricks) + ' পিঠ</td></tr>' +
        [0, 1].map(function (team) {
          var d = r.delta[team];
          return '<tr><td>' + esc(teamNames(snap, team)) + '</td><td class="' +
            (d >= 0 ? 'pos' : 'neg') + '">' + (d > 0 ? '+' : '') + bn(d) +
            ' → মোট ' + bn(snap.scores[team]) + '</td></tr>';
        }).join('') + '</table>';
    }
    $('resultTitle').textContent = title;
    $('resultBody').innerHTML = body;
    var btns = $('resultButtons');
    if (opts.canAdvance) {
      btns.innerHTML = snap.phase === 'matchEnd'
        ? '<button class="btn primary big" id="againBtn">আবার খেলো</button>' +
          '<button class="btn big" id="resultHomeBtn">হোম</button>'
        : '<button class="btn primary big" id="nextHandBtn">পরের হাত ▶</button>';
      var nb = $('nextHandBtn'), ab = $('againBtn'), hb = $('resultHomeBtn');
      if (nb) nb.addEventListener('click', function () { hideResult(); act({ kind: 'nextHand' }); });
      if (ab) ab.addEventListener('click', function () { hideResult(); act({ kind: 'playAgain' }); });
      if (hb) hb.addEventListener('click', function () { $('homeBtn').click(); });
    } else {
      btns.innerHTML = '<p class="hint">' +
        (snap.phase === 'matchEnd' ? 'রুমের হোস্ট আবার খেলা শুরু করলে এখানে আসবে।'
                                   : 'হোস্ট পরের হাত শুরু করলেই খেলা চলবে…') + '</p>';
    }
    $('resultOverlay').classList.remove('hidden');
  }

  /* রং খোলার মুহূর্ত: the hidden trump card grows big in the middle of
     the screen, slowly, so everyone clearly sees which suit opened,
     then it fades away and play continues. Fires from the shared
     'reveal' event, so online every player's screen shows it. */
  var trumpRevealTimer = null;
  function showTrumpReveal(ev) {
    var box = $('trumpReveal');
    if (!box) return;
    var card = ev.card || { suit: ev.suit, rank: 14 };
    box.innerHTML = '<div class="trump-reveal-inner">' + cardFace(card) +
      '<div class="trump-reveal-caption">🤫 রং খুলে গেল! রং হলো ' +
      E.SUIT_SYMBOL[ev.suit] + ' ' + E.SUIT_BN[ev.suit] + '</div></div>';
    box.classList.remove('hidden');
    box.classList.remove('show');
    void box.offsetWidth; // restart the animation
    box.classList.add('show');
    clearTimeout(trumpRevealTimer);
    trumpRevealTimer = setTimeout(function () {
      box.classList.add('hidden');
      box.classList.remove('show');
    }, 2450);
  }

  function handleEvents(events, snap) {
    (events || []).forEach(function (ev) {
      if (ev.type === 'reveal') {
        Fx.sounds.reveal();
        showTrumpReveal(ev);
        Fx.burstAt($('centerArea'));
      } else if (ev.type === 'trickWon') {
        Fx.sounds.trick();
      } else if (ev.type === 'played') {
        Fx.sounds.card();
      }
    });
  }

  /* bot "thinking" pause: slow and human-like, with smooth animation */
  function botThinkDelay(phase, rand) {
    var r = (typeof rand === 'number') ? rand : Math.random();
    if (phase === 'bidding') return Math.round(1400 + r * 800);   // 1400–2200ms
    if (phase === 'trump') return Math.round(1300 + r * 700);     // 1300–2000ms
    return Math.round(1400 + r * 800);                            // playing: 1400–2200ms
  }

  /* ---------- engine driver (bots + trick pause) ---------- */
  function createDriver(cfg) {
    var timer = null, stopped = false;
    function poke() {
      if (stopped) return;
      clearTimeout(timer);
      var state = cfg.getState();
      if (!state) return;
      if (state.phase === 'trickEnd') {
        timer = setTimeout(function () {
          var events = E.continueAfterTrick(state);
          cfg.onUpdate(events);
          poke();
        }, ANIM.trickPauseMs); // last card lands, then trick sweeps to winner
        return;
      }
      if (state.phase === 'handEnd' || state.phase === 'matchEnd') return;
      var seat = state.turn;
      if (seat == null) return;
      if (state.players[seat].type !== 'bot') { cfg.onHumanTurn && cfg.onHumanTurn(seat); return; }
      timer = setTimeout(function () {
        try {
          var events = [];
          var diff = cfg.difficultyForSeat ? cfg.difficultyForSeat(seat) : 'medium';
          if (state.phase === 'bidding') E.applyBid(state, seat, AI.bid(state, seat, diff));
          else if (state.phase === 'trump') E.chooseTrump(state, seat, AI.trumpCard(state, seat, diff));
          else if (state.phase === 'playing') {
            events = E.playCard(state, seat, AI.play(state, seat, diff));
          }
          cfg.onUpdate(events);
        } catch (err) { console.error(err); }
        poke();
      }, cfg.botDelay || botThinkDelay(state.phase));
    }
    return {
      poke: poke,
      stop: function () { stopped = true; clearTimeout(timer); }
    };
  }

  /* ---------- local modes ---------- */
  var local = null; // {mode, state, driver, viewerSeat, curtainKey, difficulty}
  function stopLocal() {
    if (local && local.driver) local.driver.stop();
    local = null;
    $('curtain').classList.add('hidden');
  }
  function startLocal(mode, names, difficulty) {
    stopLocal();
    if (window.SDOnline) window.SDOnline.leaveRoom(false);
    setChatVisible(false);
    var players = names.map(function (name, i) {
      return { name: name, type: mode === 'solo' && i !== 0 ? 'bot' : 'human' };
    });
    var state = E.createMatch(players);
    E.startHand(state);
    local = { mode: mode, state: state, viewerSeat: 0, curtainKey: '', difficulty: difficulty || 'medium' };
    local.driver = createDriver({
      getState: function () { return local && local.state; },
      difficultyForSeat: function () { return local.difficulty; },
      onUpdate: function (events) { renderLocal(events); },
      onHumanTurn: function () { renderLocal([]); }
    });
    setActionHandler(localAction);
    showScreen('game');
    renderLocal([]);
    local.driver.poke();
  }
  function renderLocal(events) {
    if (!local) return;
    var state = local.state;
    if (local.mode === 'pass' && state.turn != null &&
        state.players[state.turn].type === 'human' &&
        (state.phase === 'bidding' || state.phase === 'trump' || state.phase === 'playing')) {
      var key = state.handNumber + ':' + state.phase + ':' + state.turn + ':' +
        state.bids.length + ':' + state.tricksPlayed + ':' + state.currentTrick.length;
      if (key !== local.curtainKey) {
        local.pendingCurtainKey = key;
        local.viewerSeat = state.turn;
        var snap0 = E.snapshot(state, local.viewerSeat);
        render(snap0, { hideHand: true, canAdvance: true, viewerTeam: E.teamOf(local.viewerSeat) });
        $('curtainTitle').textContent = 'ফোনটা দাও ' + state.players[state.turn].name + '-কে';
        $('curtainText').textContent = 'অন্যরা চোখ সরাও 🙈 — ' +
          state.players[state.turn].name + ' তৈরি হলে বোতামে চাপ দাও।';
        $('curtain').classList.remove('hidden');
        handleEvents(events, snap0);
        return;
      }
    }
    if (local.mode === 'solo') local.viewerSeat = 0;
    var snap = E.snapshot(state, local.viewerSeat);
    render(snap, { canAdvance: true, viewerTeam: E.teamOf(local.viewerSeat) });
    handleEvents(events, snap);
  }
  $('curtainBtn').addEventListener('click', function () {
    if (!local) return;
    local.curtainKey = local.pendingCurtainKey;
    $('curtain').classList.add('hidden');
    renderLocal([]);
  });
  function localAction(action) {
    if (!local) return;
    var state = local.state, events = [];
    try {
      if (action.kind === 'bid') E.applyBid(state, state.turn, action.amount);
      else if (action.kind === 'trump') E.chooseTrump(state, state.bidder, action.cardId);
      else if (action.kind === 'play') events = E.playCard(state, state.turn, action.cardId);
      else if (action.kind === 'nextHand') { E.nextHand(state); local.curtainKey = ''; }
      else if (action.kind === 'playAgain') { E.resetMatch(state); local.curtainKey = ''; }
    } catch (err) { toast(err.message); return; }
    renderLocal(events);
    local.driver.poke();
  }
  $('startSoloBtn').addEventListener('click', function () {
    var botNames = ['রফিক', 'সুমন', 'তানিয়া'];
    startLocal('solo', [myName()].concat(botNames), soloDifficulty);
  });
  $('startPassBtn').addEventListener('click', function () {
    var names = [0, 1, 2, 3].map(function (i) {
      return $('passName' + i).value.trim() || ('খেলোয়াড় ' + bn(i + 1));
    });
    startLocal('pass', names, 'medium');
  });

  /* ---------- chat sidebar UI ---------- */
  var chatStore = Chat.createStore();
  var chatOpen = false, unread = 0, myChatId = 'me', replyTarget = null;
  var chatSendFn = null; // set by online.js: fn(kind, payload)
  var EMOJIS = ['😀','😂','🤣','😍','😎','🤔','😴','🥳','😭','😡','👍','👎','👏','🙏','🔥','❤️',
                '💯','🎉','🏆','🂡','♠️','♥️','♦️','♣️','🤫','😏','🥲','🫡','💪','🍀','☕','🌙'];
  var REACTIONS = ['❤️','😂','👍','🔥','😮','😢'];
  $('emojiPicker').innerHTML = EMOJIS.map(function (e) {
    return '<button type="button">' + e + '</button>';
  }).join('');
  $('emojiPicker').addEventListener('click', function (ev) {
    if (ev.target.tagName !== 'BUTTON') return;
    var input = $('chatInput');
    input.value += ev.target.textContent;
    input.focus();
  });
  $('emojiBtn').addEventListener('click', function () {
    $('emojiPicker').classList.toggle('hidden');
  });
  function setChatVisible(visible) {
    $('chatFab').classList.toggle('hidden', !visible);
    if (!visible) closeChat();
  }
  var chatHistoryPushed = false;
  function openChat() {
    if (chatOpen) return;
    chatOpen = true; unread = 0; refreshBadge();
    $('chatPanel').classList.remove('hidden');
    $('chatBackdrop').classList.remove('hidden');
    scrollChat();
    // ফোনের ব্যাক বাটন চাপলে পেজ থেকে বের না হয়ে চ্যাটটাই বন্ধ হবে।
    // একটাই history entry রাখা হয় ও পুনঃব্যবহার হয়, যাতে বারবার
    // খোলা-বন্ধে back-এর হিসাব গুলিয়ে না যায়।
    if (!chatHistoryPushed) {
      try {
        history.pushState({ sdChat: true }, '');
        chatHistoryPushed = true;
      } catch (e) { chatHistoryPushed = false; }
    }
    // মোবাইলে নিজে থেকে কিবোর্ড উঠলে পর্দা ঢেকে যায়, তাই শুধু ডেস্কটপে ফোকাস
    if (window.matchMedia && window.matchMedia('(pointer:fine)').matches) {
      setTimeout(function () { $('chatInput').focus(); }, 250);
    }
  }
  function hideChatPanel() {
    chatOpen = false;
    $('chatPanel').classList.add('hidden');
    $('chatBackdrop').classList.add('hidden');
    $('emojiPicker').classList.add('hidden');
    if (document.activeElement && document.activeElement.blur) {
      document.activeElement.blur();
    }
  }
  function closeChat() {
    // সঙ্গে সঙ্গে বন্ধ; history entry-টা থেকে যায়, পরের বার খুললে
    // সেটাই আবার কাজে লাগে (ফোনের ব্যাক চাপলে তখন সেটা সরে যায়)।
    hideChatPanel();
  }
  window.addEventListener('popstate', function () {
    chatHistoryPushed = false;
    if (chatOpen) hideChatPanel();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && chatOpen) closeChat();
  });
  $('chatFab').addEventListener('click', openChat);
  $('chatCloseBtn').addEventListener('click', closeChat);
  $('chatBackBtn').addEventListener('click', closeChat);
  $('chatBackdrop').addEventListener('click', closeChat);
  function refreshBadge() {
    var b = $('chatBadge');
    b.textContent = unread > 99 ? '৯৯+' : bn(unread);
    b.classList.toggle('hidden', unread === 0);
    $('chatFab').classList.toggle('has-unread', unread > 0 && !chatOpen);
  }
  function scrollChat() {
    var box = $('chatMessages');
    box.scrollTop = box.scrollHeight;
  }
  function timeLabel(ts) {
    var d = new Date(ts);
    var h = d.getHours(), m = ('0' + d.getMinutes()).slice(-2);
    var suffix = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return bn(h) + ':' + bn(m) + ' ' + suffix;
  }
  function renderChat() {
    var box = $('chatMessages');
    box.innerHTML = chatStore.messages.map(function (msg) {
      if (msg.system) return '<div class="chat-system">' + esc(msg.text) + '</div>';
      var me = msg.senderId === myChatId;
      var quote = msg.replyTo
        ? '<div class="chat-quote"><strong>' + esc(msg.replyTo.name) + ':</strong> ' +
          esc(msg.replyTo.text) + '</div>' : '';
      var chips = Chat.reactionSummary(msg).map(function (r) {
        var mine = r.senders.indexOf(myChatId) !== -1;
        return '<button class="reaction-chip' + (mine ? ' mine' : '') +
          '" data-react="' + esc(msg.id) + '" data-emoji="' + esc(r.emoji) + '">' +
          esc(r.emoji) + ' ' + bn(r.count) + '</button>';
      }).join('');
      return '<div class="chat-msg' + (me ? ' me' : '') + '" data-msg="' + esc(msg.id) + '">' +
        '<div class="who">' + esc(msg.name) + '</div>' +
        '<div class="chat-bubble">' + quote + esc(msg.text) + '</div>' +
        '<div class="chat-meta"><span class="time">' + timeLabel(msg.ts) + '</span>' + chips +
        '<button class="chat-act" data-reply="' + esc(msg.id) + '">↩ উত্তর</button>' +
        '<button class="chat-act" data-reactpick="' + esc(msg.id) + '">😀 রিঅ্যাক্ট</button></div>' +
        '<div class="react-slot"></div></div>';
    }).join('');
    box.querySelectorAll('[data-reply]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        replyTarget = chatStore.byId[btn.dataset.reply];
        showReplyBar();
        $('chatInput').focus();
      });
    });
    box.querySelectorAll('[data-react]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        sendReaction(btn.dataset.react, btn.dataset.emoji);
      });
    });
    box.querySelectorAll('[data-reactpick]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var slot = btn.closest('.chat-msg').querySelector('.react-slot');
        if (slot.innerHTML) { slot.innerHTML = ''; return; }
        slot.innerHTML = '<div class="react-picker">' + REACTIONS.map(function (e) {
          return '<button type="button">' + e + '</button>';
        }).join('') + '</div>';
        slot.querySelectorAll('button').forEach(function (b) {
          b.addEventListener('click', function () {
            sendReaction(btn.dataset.reactpick, b.textContent);
          });
        });
      });
    });
    scrollChat();
  }
  function showReplyBar() {
    var bar = $('chatReplyBar');
    if (!replyTarget) { bar.classList.add('hidden'); bar.innerHTML = ''; return; }
    bar.classList.remove('hidden');
    bar.innerHTML = '<span>↩ <strong>' + esc(replyTarget.name) + ':</strong> ' +
      esc(replyTarget.text.slice(0, 60)) + '</span>' +
      '<button class="icon-btn" id="cancelReplyBtn">✕</button>';
    $('cancelReplyBtn').addEventListener('click', function () {
      replyTarget = null; showReplyBar();
    });
  }
  function sendChat() {
    var input = $('chatInput');
    var text = Chat.sanitizeText(input.value);
    if (!text) return;
    if (chatSendFn) {
      chatSendFn('chat', { text: text, replyTo: replyTarget });
    } else {
      // local modes (solo / pass-and-play): show it right here
      var who = (local && local.state && local.state.players[local.viewerSeat])
        ? local.state.players[local.viewerSeat].name : myName();
      chatIncoming(Chat.buildMessage(myChatId, who, text, replyTarget, false));
    }
    input.value = '';
    replyTarget = null; showReplyBar();
    $('emojiPicker').classList.add('hidden');
  }
  function sendReaction(msgId, emoji) {
    if (chatSendFn) chatSendFn('reaction', { msgId: msgId, emoji: emoji });
    else chatReaction(msgId, emoji, myChatId);
  }
  $('chatSendBtn').addEventListener('click', sendChat);
  $('chatInput').addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') sendChat();
  });
  function chatReset(myId) {
    chatStore = Chat.createStore();
    myChatId = myId || 'me';
    unread = 0; replyTarget = null;
    refreshBadge(); showReplyBar(); renderChat();
  }
  function chatIncoming(msg) {
    if (Chat.addMessage(chatStore, msg)) {
      renderChat();
      if (msg.senderId !== myChatId && !msg.system) {
        Fx.sounds.chat();
        if (!chatOpen) { unread++; refreshBadge(); }
      }
    }
  }
  function chatReaction(msgId, emoji, senderId) {
    if (Chat.applyReaction(chatStore, msgId, emoji, senderId)) renderChat();
  }

  window.addEventListener('resize', function () {
    if (local && currentScreen === 'game') renderLocal([]);
    else if (window.SDOnline) window.SDOnline.rerender();
  });

  /* shared API for online.js */
  window.SDGesture = { shouldPlaySwipe: shouldPlaySwipe };
  window.SDBotDelay = botThinkDelay;
  window.SDAnim = ANIM;
  window.SD = {
    $, bn, esc, toast, showScreen, myName, render, handleEvents, showTrumpReveal,
    setActionHandler, createDriver, stopLocal,
    getHostDifficulty: function () { return hostDifficulty; },
    setHostDifficulty: function (d) {
      hostDifficulty = d;
      $('hostDiffRow').querySelectorAll('.diff-btn').forEach(function (b) {
        b.classList.toggle('selected', b.dataset.diff === d);
      });
    },
    chat: {
      reset: chatReset, incoming: chatIncoming, reaction: chatReaction,
      setVisible: setChatVisible,
      setSendFn: function (fn) { chatSendFn = fn; }
    }
  };
})();
