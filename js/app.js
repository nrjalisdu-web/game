/* Saater Daak — UI rendering, local modes (vs computer / pass-and-play),
   theme, sound, chat sidebar UI. Online networking lives in online.js. */
(function () {
  'use strict';
  var E = window.SaaterDaak, AI = window.SaaterDaakAI,
      Fx = window.SaaterDaakFx, Chat = window.SaaterDaakChat;
  var $ = function (id) { return document.getElementById(id); };
  var I = window.SDI18n, t = I.t;
  function bn(n) { return I.num(n); } // digits follow the language
  function dispName(name) { return I.localizeName(name); }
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
    $('soundBtn').title = Fx.isSoundOn() ? t('soundOnTitle') : t('soundOffTitle');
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
  $('langBtn').addEventListener('click', function () { I.toggle(); });
  $('homeBtn').addEventListener('click', function () {
    if (window.SDCrazy) window.SDCrazy.gameplayStop();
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
    if (n) { var loc = dispName(n); if (loc !== n) { n = loc; nameInput.value = n; } }
    if (!n) {
      n = t('autoName', { n: Math.floor(100 + Math.random() * 900) });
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
  /* Card animation timing: clear sweeps, a touch faster than before
     so the game feels alive but every card is still easy to follow. */
  var ANIM = { cardFlyMs: 620, collectDelayMs: 750, collectMs: 650,
               trickPauseMs: 2100 };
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
      .map(function (p) { return dispName(p.name); }).join(' + ');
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
    if (window.SDCrazy) {
      if (snap.phase === 'matchEnd') window.SDCrazy.gameplayStop();
      else window.SDCrazy.gameplayStart();
    }
    var viewer = snap.viewerSeat == null ? 0 : snap.viewerSeat;
    soundForSnap(snap, viewer, opts);
    /* scoreboard: compact team badges (blue / red) with tricks, bid and
       points — no long names here, so nothing is cut off on mobile.
       Names live at the seats, with a matching team-colour dot. */
    var trumpLabel = snap.trumpRevealed
      ? t('trumpIs', { suit: '<span class="trump-suit' +
          (isRed(snap.trumpSuit) ? ' red' : '') + '">' +
          E.SUIT_SYMBOL[snap.trumpSuit] + '</span> ' + I.suitName(snap.trumpSuit) })
      : (snap.hiddenTrump ? t('trumpHidden') : t('trumpNotSet'));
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
          '<span class="stat">' + t('tricks') + ' <b>' + bn(snap.teamTricks[team]) + '</b></span>' +
          '<span class="stat bid-stat">' + t('bid') + ' <b>' +
          (bidAmt != null ? bn(bidAmt) : '—') + '</b></span>' +
          '<span class="stat">' + t('points') + ' <b>' + bn(snap.scores[team]) + '</b></span>' +
          '</span></div>';
      }).join('') +
      '<div class="score-chip info"><span class="hand-label">' +
      t('hand', { n: bn(snap.handNumber) }) +
      '</span><span class="trump-badge">' + trumpLabel +
      '</span></div>';

    /* seats */
    var sittingOut = (snap.bid === 10 && snap.bidder != null)
      ? E.partnerOf(snap.bidder) : -1;
    snap.players.forEach(function (p) {
      var pos = relPos(p.seat, viewer);
      var el = $('seat' + pos.charAt(0).toUpperCase() + pos.slice(1));
      var badges = '';
      if (snap.dealer === p.seat) badges += '<span class="badge dealer">' + t('dealerBadge') + '</span>';
      if (snap.bidder === p.seat && snap.bid) badges += '<span class="badge bidder">' + t('bidBadge', { n: bn(snap.bid) }) + '</span>';
      if (p.seat === sittingOut) badges += '<span class="badge sitting">' + t('sittingOut') + '</span>';
      if (p.connected === false) badges += '<span class="badge off">' + t('offline') + '</span>';
      var bidNote = '';
      var myBid = snap.bids.filter(function (b) { return b.seat === p.seat; })[0];
      if (snap.phase === 'bidding' && myBid) {
        bidNote = myBid.amount ? t('bidMade', { n: bn(myBid.amount) }) : t('pass');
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
          '">' + t('seatBot') + '</button></div>';
      }
      el.innerHTML =
        '<span class="name-plate' + (snap.turn === p.seat ? ' turn' : '') + '">' +
        '<span class="team-dot ' + (E.teamOf(p.seat) === 0 ? 'blue' : 'red') + '"></span>' +
        esc(dispName(p.name)) + badges +
        '<span class="sub">' + t('tricksN', { n: bn(snap.tricksBySeat[p.seat]) }) +
        (bidNote ? ' · ' + bidNote : '') + '</span></span>' + fan + replace;
    });
    document.querySelectorAll('[data-replace]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        act({ kind: 'replaceBot', seat: Number(btn.dataset.replace) });
      });
    });

    /* center */
    var center = '';
    if ((snap.phase === 'playing' || snap.phase === 'trickEnd') &&
        !snap.trumpRevealed && snap.hiddenTrump) {
      center += '<div class="hidden-trump" title="' + t('hiddenTrumpTitle') + '">?</div>';
    }
    var trickPlays = snap.phase === 'trickEnd' && snap.lastTrick
      ? snap.lastTrick.plays : snap.currentTrick;
    var winnerSeat = snap.phase === 'trickEnd' && snap.lastTrick ? snap.lastTrick.winner : -1;
    if (seenPlayHand !== snap.handNumber) { seenPlayIds = {}; seenPlayHand = snap.handNumber; }
    trickPlays.forEach(function (play, i) {
      var isNew = !seenPlayIds[play.card.id];
      seenPlayIds[play.card.id] = true;
      /* Own card already swept up from the hand; don't sweep it twice. */
      if (play.seat === viewer && Date.now() - lastOwnFlyAt < 1100) isNew = false;
      var cls = 'played-card' + (play.seat === winnerSeat ? ' winner' : '') +
        (isNew ? ' just-played' : '') +
        (winnerSeat >= 0 ? ' collecting collect-to-' + relPos(winnerSeat, viewer) : '');
      center += '<div class="' + cls + '" data-pos="' + relPos(play.seat, viewer) +
        '" style="--collect-delay:' + (ANIM.collectDelayMs + i * 70) + 'ms">' +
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
      return t('trickWon', { name: esc(dispName(snap.players[snap.lastTrick.winner].name)) });
    }
    if (snap.turn == null) return '';
    if (snap.turn === viewer) return '';
    var name = esc(dispName(snap.players[snap.turn].name));
    if (snap.phase === 'bidding') return t('thinkingBid', { name: name });
    if (snap.phase === 'trump') return t('hidingTrump', { name: name });
    if (snap.phase === 'playing') return t('turnOf', { name: name });
    return '';
  }

  function renderActionBar(snap, viewer, opts) {
    var bar = $('actionBar');
    if (snap.phase === 'bidding') {
      if (snap.turn === viewer && snap.yourLegalBids.length) {
        var forced = snap.dealerForced;
        bar.innerHTML = '<span class="bid-prompt">' +
          t(forced ? 'forcedBid' : 'bidPrompt') + '</span>' +
          '<span class="bid-row">' +
          snap.yourLegalBids.map(function (b) {
            return b === 0
              ? '<button class="bid-btn pass" data-bid="0">' + t('pass') + '</button>'
              : '<button class="bid-btn" data-bid="' + b + '">' + bn(b) + '</button>';
          }).join('') + '</span>';
        bar.querySelectorAll('[data-bid]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            Fx.sounds.bid();
            act({ kind: 'bid', amount: Number(btn.dataset.bid) });
          });
        });
      } else {
        bar.innerHTML = '<span>' + t('biddingNow') +
          (snap.currentBid
            ? t('highestBid', { n: bn(snap.currentBid.amount),
                name: esc(dispName(snap.players[snap.currentBid.seat].name)) })
            : t('noBidsYet')) + '</span>';
      }
      return;
    }
    if (snap.phase === 'trump') {
      bar.innerHTML = snap.bidder === viewer
        ? '<span>' + t('chooseTrump') + '</span>'
        : '<span>' + t('hidingTrump',
            { name: esc(dispName(snap.players[snap.bidder].name)) }) + '</span>';
      return;
    }
    if (snap.phase === 'playing') {
      if (snap.turn === viewer && snap.yourCanSeeTrump && !opts.hideHand) {
        /* Cannot follow suit: the trump does NOT open by itself.
           Discard any card and it stays hidden — or tap this small
           button to see the trump, then play trump or anything else. */
        bar.innerHTML = '<span class="cant-follow">' + t('cantFollow') + '</span>' +
          '<button class="see-trump-btn" id="seeTrumpBtn">' + t('seeTrump') + '</button>';
        $('seeTrumpBtn').addEventListener('click', function () {
          act({ kind: 'seeTrump' });
        });
      } else {
        bar.innerHTML = snap.turn === viewer
          ? '<span>' + t('yourTurnDrag') + '</span>'
          : '<span>' + t('trickOf', { n: bn(snap.tricksPlayed + 1), total: bn(13) }) + '</span>';
      }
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
        '" aria-label="' + I.suitName(card.suit) + ' ' + rankLabel(card.rank) + '">' +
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


  /* ----- drag-to-play: pull the card anywhere on screen, drop it on
     the table (or flick it up) and it settles into the trick. A short
     or sideways drag springs smoothly back into the hand. ----- */
  function shouldPlaySwipe(dy, velocityY, droppedOnTable) {
    return dy < -48 || (dy < -18 && velocityY < -0.45) ||
      (!!droppedOnTable && dy < -24);
  }
  var suppressClickUntil = 0;
  function wireCardGesture(btn, ctx) {
    var id = btn.dataset.card;
    function reject() {
      btn.classList.remove('shake');
      void btn.offsetWidth;
      btn.classList.add('shake');
      setTimeout(function () { btn.classList.remove('shake'); }, 460);
      toast(t(ctx.myTurn ? 'mustFollow' : 'notYourTurn'));
    }
    function play() {
      Fx.sounds.card();
      act({ kind: 'play', cardId: id });
    }
    /* Sweep from wherever the finger left the card to its place in the
       trick (bottom slot), a little faster than the old slow fly. */
    function flyAndPlay(fromDx, fromDy) {
      if (btn.dataset.flying) return;
      btn.dataset.flying = '1';
      var rect = btn.getBoundingClientRect();
      var originX = rect.left + rect.width / 2 - (fromDx || 0);
      var originY = rect.top + rect.height / 2 - (fromDy || 0);
      var table = $('centerArea').getBoundingClientRect();
      var dx = (table.left + table.width / 2) - originX;
      var dy = (table.top + table.height * 0.65) - originY;
      btn.classList.remove('dragging', 'snapback');
      btn.classList.add('flying');
      btn.style.transform = 'translate(' + dx + 'px,' + dy +
        'px) scale(1.02) rotate(-3deg)';
      lastOwnFlyAt = Date.now();
      setTimeout(play, 400);
    }
    function snapBack(thenReject) {
      btn.classList.remove('dragging');
      btn.classList.add('snapback');
      btn.style.transform = '';
      setTimeout(function () { btn.classList.remove('snapback'); }, 420);
      if (thenReject) setTimeout(reject, 240);
    }
    btn.addEventListener('dblclick', function (ev) {
      ev.preventDefault();
      if (ctx.selectingTrump) return;
      if (ctx.myTurn && ctx.isLegal) flyAndPlay(0, 0); else reject();
    });
    btn.addEventListener('click', function (ev) {
      if (Date.now() < suppressClickUntil) return;
      if (ctx.selectingTrump) {
        Fx.sounds.reveal();
        act({ kind: 'trump', cardId: id });
      } else if (ev.detail === 0 && ctx.myTurn && ctx.isLegal) {
        play(); // keyboard Enter/Space accessibility
      }
      // plain tap/click does NOT play: drag to the table (or double-tap)
    });
    var drag = null;
    btn.addEventListener('pointerdown', function (ev) {
      if (ctx.selectingTrump || btn.dataset.flying) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      btn.classList.remove('deal-in', 'snapback', 'shake');
      drag = { x: ev.clientX, y: ev.clientY, lastX: ev.clientX,
               lastY: ev.clientY, lastT: performance.now(), vx: 0, vy: 0,
               dx: 0, dy: 0, moved: false, rect: btn.getBoundingClientRect() };
      try { btn.setPointerCapture(ev.pointerId); } catch (e) {}
      btn.classList.add('dragging');
      ev.preventDefault();
    });
    btn.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var now = performance.now();
      var dt = Math.max(1, now - drag.lastT);
      drag.vx = (ev.clientX - drag.lastX) / dt;
      drag.vy = (ev.clientY - drag.lastY) / dt;
      drag.lastX = ev.clientX; drag.lastY = ev.clientY; drag.lastT = now;
      /* follow the finger anywhere, but keep the card on screen */
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (drag.rect.width > 0 && drag.rect.height > 0) {
        dx = Math.max(6 - drag.rect.left,
               Math.min(window.innerWidth - 6 - drag.rect.right, dx));
        dy = Math.max(6 - drag.rect.top,
               Math.min(window.innerHeight - 6 - drag.rect.bottom, dy));
      }
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      drag.dx = dx; drag.dy = dy;
      var tilt = Math.max(-11, Math.min(11, dx / 22 + drag.vx * 6));
      btn.style.transform = 'translate(' + dx + 'px,' + dy +
        'px) scale(1.09) rotate(' + tilt + 'deg)';
    });
    function endDrag(ev, cancelled) {
      if (!drag) return;
      var dx = drag.dx, dy = drag.dy, vy = drag.vy, moved = drag.moved;
      var centreX = drag.rect.left + drag.rect.width / 2 + dx;
      var centreY = drag.rect.top + drag.rect.height / 2 + dy;
      drag = null;
      if (moved) suppressClickUntil = Date.now() + 350;
      var table = $('centerArea').getBoundingClientRect();
      var onTable = centreX >= table.left && centreX <= table.right &&
                    centreY >= table.top && centreY <= table.bottom;
      if (!cancelled && shouldPlaySwipe(dy, vy, onTable)) {
        if (ctx.myTurn && ctx.isLegal) { flyAndPlay(dx, dy); return; }
        snapBack(true);
        return;
      }
      snapBack(false);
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
      title = t('matchWon', { team: teamNames(snap, snap.matchWinner) });
      body = '<p>' + t('finalScore') + esc(teamNames(snap, 0)) + ': <strong>' + bn(snap.scores[0]) +
        '</strong> · ' + esc(teamNames(snap, 1)) + ': <strong>' + bn(snap.scores[1]) + '</strong></p>';
      if (opts.viewerTeam === snap.matchWinner) { Fx.confetti(); Fx.sounds.win(); }
      else if (opts.viewerTeam != null) Fx.sounds.lose();
    } else {
      title = t(r.made ? 'bidMadeTitle' : 'bidFailedTitle');
      if (opts.viewerTeam != null && r) {
        if (r.delta[opts.viewerTeam] > 0) Fx.sounds.win(); else Fx.sounds.lose();
      }
    }
    if (r) {
      var bidderName = dispName(snap.players[r.bidder].name);
      body += '<table class="result-table">' +
        '<tr><td>' + t('bidBy', { name: esc(bidderName) }) + '</td><td>' + bn(r.bid) + '</td></tr>' +
        '<tr><td>' + t('bidderTeamTook') + '</td><td>' + t('tricksCount', { n: bn(r.bidTricks) }) + '</td></tr>' +
        '<tr><td>' + t('defendersTook') + '</td><td>' + t('tricksCount', { n: bn(r.defTricks) }) + '</td></tr>' +
        [0, 1].map(function (team) {
          var d = r.delta[team];
          return '<tr><td>' + esc(teamNames(snap, team)) + '</td><td class="' +
            (d >= 0 ? 'pos' : 'neg') + '">' + (d > 0 ? '+' : '') + bn(d) +
            ' → ' + t('total', { n: bn(snap.scores[team]) }) + '</td></tr>';
        }).join('') + '</table>';
    }
    $('resultTitle').textContent = title;
    $('resultBody').innerHTML = body;
    var btns = $('resultButtons');
    if (opts.canAdvance) {
      btns.innerHTML = snap.phase === 'matchEnd'
        ? '<button class="btn primary big" id="againBtn">' + t('playAgain') + '</button>' +
          '<button class="btn big" id="resultHomeBtn">' + t('home') + '</button>'
        : '<button class="btn primary big" id="nextHandBtn">' + t('nextHand') + '</button>';
      var nb = $('nextHandBtn'), ab = $('againBtn'), hb = $('resultHomeBtn');
      if (nb) nb.addEventListener('click', function () { hideResult(); act({ kind: 'nextHand' }); });
      if (ab) ab.addEventListener('click', function () { hideResult(); act({ kind: 'playAgain' }); });
      if (hb) hb.addEventListener('click', function () { $('homeBtn').click(); });
    } else {
      btns.innerHTML = '<p class="hint">' +
        t(snap.phase === 'matchEnd' ? 'hostRestartWait' : 'hostNextWait') + '</p>';
    }
    $('resultOverlay').classList.remove('hidden');
  }

  /* Trump reveal moment: the hidden trump card grows big in the middle of
     the screen, slowly, so everyone clearly sees which suit opened,
     then it fades away and play continues. Fires from the shared
     'reveal' event, so online every player's screen shows it. */
  var trumpRevealTimer = null;
  function showTrumpReveal(ev) {
    var box = $('trumpReveal');
    if (!box) return;
    var card = ev.card || { suit: ev.suit, rank: 14 };
    box.innerHTML = '<div class="trump-reveal-inner">' + cardFace(card) +
      '<div class="trump-reveal-caption">' +
      t('trumpRevealed', { suit: E.SUIT_SYMBOL[ev.suit] + ' ' + I.suitName(ev.suit) }) +
      '</div></div>';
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
      var botSeat = cfg.isBotSeat ? cfg.isBotSeat(seat)
        : state.players[seat].type === 'bot';
      if (!botSeat) { cfg.onHumanTurn && cfg.onHumanTurn(seat); return; }
      timer = setTimeout(function () { botAct(state, seat); },
        cfg.botDelay || botThinkDelay(state.phase));
    }
    function botAct(state, seat) {
      if (stopped || cfg.getState() !== state || state.turn !== seat) return;
      // the human may have come back while the bot was "thinking"
      if (cfg.isBotSeat && !cfg.isBotSeat(seat)) { poke(); return; }
      try {
        var diff = cfg.difficultyForSeat ? cfg.difficultyForSeat(seat) : 'medium';
        if (state.phase === 'playing' && AI.wantsSeeTrump(state, seat, diff)) {
          /* The bot chooses to see the trump, like a human would.
             Reveal first (everyone sees the big trump card), pause so
             the animation can play, then the bot plays its card —
             trump or anything else, never forced. */
          var revealEvents = E.seeTrump(state, seat);
          cfg.onUpdate(revealEvents);
          timer = setTimeout(function () {
            if (stopped || cfg.getState() !== state || state.turn !== seat) return;
            try {
              var ev = E.playCard(state, seat, AI.play(state, seat, diff));
              cfg.onUpdate(ev);
            } catch (err) { console.error(err); }
            poke();
          }, 1700);
          return;
        }
        var events = [];
        if (state.phase === 'bidding') E.applyBid(state, seat, AI.bid(state, seat, diff));
        else if (state.phase === 'trump') E.chooseTrump(state, seat, AI.trumpCard(state, seat, diff));
        else if (state.phase === 'playing') {
          events = E.playCard(state, seat, AI.play(state, seat, diff));
        }
        cfg.onUpdate(events);
      } catch (err) { console.error(err); }
      poke();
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
        var turnName = dispName(state.players[state.turn].name);
        $('curtainTitle').textContent = t('givePhone', { name: turnName });
        $('curtainText').textContent = t('curtainText', { name: turnName });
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
      else if (action.kind === 'seeTrump') events = E.seeTrump(state, state.turn);
      else if (action.kind === 'nextHand') { E.nextHand(state); local.curtainKey = ''; }
      else if (action.kind === 'playAgain') { E.resetMatch(state); local.curtainKey = ''; }
    } catch (err) { toast(err.code ? t('err_' + err.code) : err.message); return; }
    renderLocal(events);
    local.driver.poke();
  }
  $('startSoloBtn').addEventListener('click', function () {
    var botNames = I.botNames().slice(0, 3);
    startLocal('solo', [myName()].concat(botNames), soloDifficulty);
  });
  $('startPassBtn').addEventListener('click', function () {
    var names = [0, 1, 2, 3].map(function (i) {
      return $('passName' + i).value.trim() || t('playerN', { n: bn(i + 1) });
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
    // Phone back button closes the chat instead of leaving the page.
    // One history entry is kept and reused so repeated open/close
    // never confuses the back count.
    if (!chatHistoryPushed) {
      try {
        history.pushState({ sdChat: true }, '');
        chatHistoryPushed = true;
      } catch (e) { chatHistoryPushed = false; }
    }
    // Auto-keyboard would cover the screen on mobile: focus on desktop only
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
    // Close at once; the history entry stays and is reused next open
    // (a phone back press then removes it).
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
    b.textContent = unread > 99 ? bn(99) + '+' : bn(unread);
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
      if (msg.system) {
        var sysText = msg.sysKey
          ? t(msg.sysKey, { name: dispName(msg.sysName || '') }) : msg.text;
        return '<div class="chat-system">' + esc(sysText) + '</div>';
      }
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
        '<div class="who">' + esc(dispName(msg.name)) + '</div>' +
        '<div class="chat-bubble">' + quote + esc(msg.text) + '</div>' +
        '<div class="chat-meta"><span class="time">' + timeLabel(msg.ts) + '</span>' + chips +
        '<button class="chat-act" data-reply="' + esc(msg.id) + '">' + t('reply') + '</button>' +
        '<button class="chat-act" data-reactpick="' + esc(msg.id) + '">' + t('react') + '</button></div>' +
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
    /* show it on my screen at once; online the host then broadcasts the
       authoritative map, which setReactions applies idempotently */
    chatReaction(msgId, emoji, myChatId);
    if (chatSendFn) chatSendFn('reaction', { msgId: msgId, emoji: emoji });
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
  function chatSetReactions(msgId, reactions) {
    if (Chat.setReactions(chatStore, msgId, reactions)) renderChat();
  }

  /* language switch: repaint everything dynamic in the new language */
  I.onChange(function () {
    refreshSoundBtn();
    lastResultKey = '';
    renderChat();
    if (window.SDMusic && window.SDMusic.refreshUI) window.SDMusic.refreshUI();
    if (local && currentScreen === 'game') renderLocal([]);
    else if (window.SDOnline) window.SDOnline.rerender();
  });

  var lastWindowWidth = window.innerWidth;
  window.addEventListener('resize', function () {
    if (Math.abs(window.innerWidth - lastWindowWidth) < 2) return;
    lastWindowWidth = window.innerWidth;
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
      setReactions: chatSetReactions,
      setVisible: setChatVisible,
      setSendFn: function (fn) { chatSendFn = fn; }
    }
  };
})();
