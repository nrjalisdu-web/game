/* সাতের ডাক — online rooms: PeerJS (WebRTC) host-authoritative gameplay,
   MQTT quick-match discovery, lobby seats, chat relay.
   The host browser runs the engine and sends each guest ONLY their own hand. */
(function () {
  'use strict';
  var E = window.SaaterDaak, Match = window.SaaterDaakMatch,
      Chat = window.SaaterDaakChat, SD = window.SD;
  var $ = SD.$, bn = SD.bn, esc = SD.esc;
  var PEER_PREFIX = 'saaterdaak-v1-';
  var CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  var BOT_NAMES = ['বট রফিক', 'বট সুমন', 'বট তানিয়া', 'বট মিতা'];

  var net = null;
  var searching = false;

  function makeCode() {
    var code = '';
    var buf = new Uint32Array(8);
    (window.crypto || {}).getRandomValues
      ? crypto.getRandomValues(buf)
      : buf.forEach(function (_, i) { buf[i] = Math.random() * 1e9; });
    for (var i = 0; i < 8; i++) code += CODE_ALPHABET[buf[i] % CODE_ALPHABET.length];
    return code;
  }
  function peerOptions() {
    return { debug: 0, config: { iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' }
    ] } };
  }
  function emptySeats() {
    return [0, 1, 2, 3].map(function () {
      return { name: '', kind: 'empty', peerId: null, host: false, connected: false };
    });
  }
  function freeSeatCount(seats) {
    return seats.filter(function (s) { return s.kind === 'empty'; }).length;
  }
  function humanCount(seats) {
    return seats.filter(function (s) { return s.kind === 'human'; }).length;
  }
  function lobbyCountText(seats) {
    var humans = humanCount(seats), empty = freeSeatCount(seats);
    if (empty === 0) return bn(humans) + ' জন খেলোয়াড় এসেছে — সব স্লট ভরে গেছে 🎉';
    return bn(humans) + ' জন খেলোয়াড় এসেছে — বাকি ' + bn(empty) +
      'টি স্লটে বট বসবে 🤖';
  }

  function cleanup() {
    if (!net) return;
    if (net.driver) net.driver.stop();
    if (net.announcer) net.announcer.stop();
    if (net.countdownTimer) clearInterval(net.countdownTimer);
    try { net.peer && net.peer.destroy(); } catch (e) {}
    net = null;
    SD.chat.setVisible(false);
    SD.chat.setSendFn(null);
  }
  function leaveRoom(goHome) {
    cleanup();
    if (goHome) SD.showScreen('home');
  }
  window.addEventListener('beforeunload', function () {
    if (net && net.announcer) net.announcer.stop();
  });

  /* ================= HOST ================= */
  function createRoom(isPublic) {
    return new Promise(function (resolve, reject) {
      if (typeof window.Peer === 'undefined') {
        reject(new Error('অনলাইন লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।'));
        return;
      }
      SD.stopLocal();
      cleanup();
      var name = SD.myName();
      var attempts = 0;
      function attempt() {
        attempts++;
        var code = makeCode();
        var peer = new Peer(PEER_PREFIX + code, peerOptions());
        var settled = false;
        var timer = setTimeout(function () {
          if (!settled) { settled = true; try { peer.destroy(); } catch (e) {}
            reject(new Error('রুম তৈরি হতে দেরি হচ্ছে। আবার চেষ্টা করো।')); }
        }, 15000);
        peer.on('open', function () {
          if (settled) return;
          settled = true; clearTimeout(timer);
          net = {
            role: 'host', peer: peer, code: code, isPublic: !!isPublic,
            seats: emptySeats(), conns: {}, engine: null, driver: null,
            started: false, mySeat: 0, chatStore: Chat.createStore(),
            announcer: null, countdown: null, countdownTimer: null
          };
          net.seats[0] = { name: name, kind: 'human', peerId: 'host', host: true, connected: true };
          peer.on('connection', onGuestConnection);
          peer.on('disconnected', function () { try { peer.reconnect(); } catch (e) {} });
          SD.chat.reset('host');
          SD.chat.setSendFn(hostChatSend);
          SD.chat.setVisible(true);
          SD.setActionHandler(hostAction);
          $('hostControls').classList.remove('hidden');
          showLobby();
          systemChat(name + ' রুম তৈরি করেছে 🎉');
          if (isPublic) {
            net.announcer = Match.announceRoom(code, name, function () {
              return net && !net.started ? freeSeatCount(net.seats) : 0;
            });
          }
          resolve(code);
        });
        peer.on('error', function (err) {
          if (settled) return;
          if (err.type === 'unavailable-id' && attempts < 5) {
            try { peer.destroy(); } catch (e) {}
            attempt();
          } else {
            settled = true; clearTimeout(timer);
            reject(new Error('রুম তৈরি করা যায়নি (' + err.type + ')। ইন্টারনেট দেখে আবার চেষ্টা করো।'));
          }
        });
      }
      attempt();
    });
  }

  function onGuestConnection(conn) {
    conn.on('open', function () {
      conn.on('data', function (msg) { onGuestMessage(conn, msg); });
      conn.on('close', function () { onGuestLeave(conn); });
      conn.on('error', function () { onGuestLeave(conn); });
    });
  }
  function seatOfPeer(peerId) {
    return net.seats.findIndex(function (s) { return s.peerId === peerId; });
  }
  function onGuestMessage(conn, msg) {
    if (!net || net.role !== 'host' || !msg || !msg.t) return;
    if (msg.t === 'hello') {
      var name = String(msg.name || 'খেলোয়াড়').slice(0, 20);
      // reclaim a disconnected seat with the same name (refresh/rejoin)
      var seat = net.seats.findIndex(function (s) {
        return s.kind === 'human' && !s.connected && s.name === name && !s.host;
      });
      if (seat === -1 && !net.started) {
        seat = net.seats.findIndex(function (s) { return s.kind === 'empty'; });
      }
      if (seat === -1) {
        conn.send({ t: 'full' });
        setTimeout(function () { try { conn.close(); } catch (e) {} }, 300);
        return;
      }
      net.seats[seat] = { name: name, kind: 'human', peerId: conn.peer, host: false, connected: true };
      net.conns[conn.peer] = conn;
      if (net.engine) net.engine.players[seat].connected = true;
      conn.send({ t: 'welcome', yourId: conn.peer, code: net.code,
                  chatHistory: net.chatStore.messages });
      systemChat(name + ' রুমে যোগ দিল 👋');
      broadcastLobby();
      if (net.started) sendStateTo(conn, seat, []);
      maybeAutoStart();
      return;
    }
    var seatIdx = seatOfPeer(conn.peer);
    if (seatIdx === -1) return;
    if (msg.t === 'seat') {
      if (net.started) return;
      var target = msg.seat;
      if (target >= 0 && target < 4 && net.seats[target].kind === 'empty') {
        net.seats[target] = net.seats[seatIdx];
        net.seats[seatIdx] = { name: '', kind: 'empty', peerId: null, host: false, connected: false };
        broadcastLobby();
      }
    } else if (msg.t === 'action') {
      applyGameAction(seatIdx, msg.action);
    } else if (msg.t === 'chat') {
      relayChat(conn.peer, net.seats[seatIdx].name, msg.text, msg.replyToId);
    } else if (msg.t === 'reaction') {
      relayReaction(conn.peer, msg.msgId, msg.emoji);
    }
  }
  function onGuestLeave(conn) {
    if (!net || net.role !== 'host') return;
    var seat = seatOfPeer(conn.peer);
    delete net.conns[conn.peer];
    if (seat === -1) return;
    var name = net.seats[seat].name;
    if (!net.started) {
      net.seats[seat] = { name: '', kind: 'empty', peerId: null, host: false, connected: false };
      systemChat(name + ' রুম ছেড়ে গেল');
      cancelCountdown();
      broadcastLobby();
    } else {
      net.seats[seat].connected = false;
      if (net.engine) net.engine.players[seat].connected = false;
      systemChat(name + '-এর সংযোগ ছিন্ন হয়ে গেছে 😟');
      SD.toast(name + '-এর সংযোগ ছিন্ন। সে ফিরে আসতে পারে, অথবা কম্পিউটার বসিয়ে দাও।', 5000);
      broadcastState([]);
    }
    if (net.announcer) net.announcer.update();
  }

  function publicSeats() {
    return net.seats.map(function (s) {
      return { name: s.name, kind: s.kind, host: s.host, connected: s.connected };
    });
  }
  function broadcastLobby() {
    if (!net || net.role !== 'host') return;
    Object.keys(net.conns).forEach(function (peerId) {
      var conn = net.conns[peerId];
      if (conn.open) conn.send({ t: 'lobby', code: net.code, seats: publicSeats(),
        yourSeat: seatOfPeer(peerId), isPublic: net.isPublic, countdown: net.countdown });
    });
    renderLobby(net.seats, net.mySeat, true);
    if (net.announcer) net.announcer.update();
  }
  function maybeAutoStart() {
    if (!net || !net.isPublic || net.started) return;
    if (humanCount(net.seats) === 4 && !net.countdownTimer) {
      net.countdown = 5;
      broadcastLobby();
      net.countdownTimer = setInterval(function () {
        if (!net || net.started) { cancelCountdown(); return; }
        net.countdown--;
        if (net.countdown <= 0) {
          cancelCountdown();
          startOnlineGame();
        } else broadcastLobby();
      }, 1000);
    }
  }
  function cancelCountdown() {
    if (net && net.countdownTimer) clearInterval(net.countdownTimer);
    if (net) { net.countdownTimer = null; net.countdown = null; }
  }

  function startOnlineGame() {
    if (!net || net.role !== 'host' || net.started) return;
    cancelCountdown();
    var botNames = [];
    net.seats.forEach(function (s, i) {
      if (s.kind === 'empty') {
        net.seats[i] = { name: BOT_NAMES[i], kind: 'bot', peerId: null, host: false, connected: true };
        botNames.push(BOT_NAMES[i]);
      }
    });
    net.started = true;
    if (net.announcer) { net.announcer.stop(); net.announcer = null; }
    var players = net.seats.map(function (s) {
      return { name: s.name, type: s.kind === 'bot' ? 'bot' : 'human' };
    });
    net.engine = E.createMatch(players);
    net.engine.players.forEach(function (p, i) { p.connected = net.seats[i].connected; });
    E.startHand(net.engine);
    net.driver = SD.createDriver({
      getState: function () { return net && net.engine; },
      difficultyForSeat: function () { return SD.getHostDifficulty(); },
      onUpdate: function (events) { broadcastState(events); },
      onHumanTurn: function () {}
    });
    if (botNames.length) {
      systemChat('খালি স্লটে বট বসেছে: ' + botNames.join(', ') + ' 🤖');
    }
    systemChat('খেলা শুরু হলো! সবাইকে শুভকামনা 🍀');
    SD.showScreen('game');
    broadcastState([]);
    net.driver.poke();
  }

  function applyGameAction(seat, action) {
    if (!net || !net.engine || !action) return;
    var state = net.engine, events = [];
    try {
      if (action.kind === 'bid') {
        if (state.turn !== seat) throw new Error('এখন তোমার ডাকের পালা নয়');
        E.applyBid(state, seat, action.amount);
      } else if (action.kind === 'trump') {
        if (state.bidder !== seat) throw new Error('রং ঠিক করার পালা তোমার নয়');
        E.chooseTrump(state, seat, action.cardId);
      } else if (action.kind === 'play') {
        if (state.turn !== seat) throw new Error('এখন তোমার চালের পালা নয়');
        events = E.playCard(state, seat, action.cardId);
      } else if (action.kind === 'nextHand' || action.kind === 'playAgain') {
        if (seat !== net.mySeat) throw new Error('শুধু হোস্ট পরের হাত শুরু করতে পারবে');
        if (action.kind === 'nextHand') E.nextHand(state); else E.resetMatch(state);
      } else if (action.kind === 'replaceBot') {
        if (seat !== net.mySeat) return;
        var target = action.seat;
        if (net.seats[target] && !net.seats[target].connected) {
          net.seats[target].kind = 'bot';
          net.seats[target].name = BOT_NAMES[target];
          net.engine.players[target].type = 'bot';
          net.engine.players[target].name = BOT_NAMES[target];
          net.engine.players[target].connected = true;
          systemChat(BOT_NAMES[target] + ' ওই স্লটে বসে গেল 🤖');
        }
      } else return;
    } catch (err) {
      if (seat === net.mySeat) SD.toast(err.message);
      else {
        var conn = net.conns[net.seats[seat].peerId];
        if (conn && conn.open) conn.send({ t: 'error', message: err.message });
      }
      return;
    }
    broadcastState(events);
    if (net.driver) net.driver.poke();
  }
  function hostAction(action) {
    if (net && net.role === 'host') applyGameAction(net.mySeat, action);
  }
  function sendStateTo(conn, seat, events) {
    if (conn.open) conn.send({ t: 'state', snap: E.snapshot(net.engine, seat), events: events });
  }
  function broadcastState(events) {
    if (!net || net.role !== 'host' || !net.engine) return;
    Object.keys(net.conns).forEach(function (peerId) {
      sendStateTo(net.conns[peerId], seatOfPeer(peerId), events);
    });
    var snap = E.snapshot(net.engine, net.mySeat);
    SD.render(snap, { isHost: true, canAdvance: true, viewerTeam: E.teamOf(net.mySeat) });
    SD.handleEvents(events, snap);
  }

  /* ---------- chat relay (host authoritative) ---------- */
  function systemChat(text) {
    if (!net || net.role !== 'host') return;
    var msg = Chat.buildMessage('system', '', text, null, true);
    Chat.addMessage(net.chatStore, msg);
    SD.chat.incoming(msg);
    broadcastChat(msg);
  }
  function broadcastChat(msg) {
    Object.keys(net.conns).forEach(function (peerId) {
      var conn = net.conns[peerId];
      if (conn.open) conn.send({ t: 'chatMsg', msg: msg });
    });
  }
  function relayChat(senderId, name, text, replyToId) {
    var replyTo = replyToId ? net.chatStore.byId[replyToId] : null;
    var msg = Chat.buildMessage(senderId, name, text, replyTo, false);
    if (!msg.text) return;
    Chat.addMessage(net.chatStore, msg);
    SD.chat.incoming(msg);
    broadcastChat(msg);
  }
  function relayReaction(senderId, msgId, emoji) {
    if (!Chat.applyReaction(net.chatStore, msgId, emoji, senderId)) return;
    SD.chat.reaction(msgId, emoji, senderId);
    Object.keys(net.conns).forEach(function (peerId) {
      var conn = net.conns[peerId];
      if (conn.open) conn.send({ t: 'reaction', msgId: msgId, emoji: emoji, senderId: senderId });
    });
  }
  function hostChatSend(kind, payload) {
    if (!net || net.role !== 'host') return;
    if (kind === 'chat') {
      relayChat('host', net.seats[net.mySeat].name, payload.text,
        payload.replyTo ? payload.replyTo.id : null);
    } else if (kind === 'reaction') {
      relayReaction('host', payload.msgId, payload.emoji);
    }
  }

  /* ================= GUEST ================= */
  function joinRoom(code) {
    return new Promise(function (resolve, reject) {
      if (typeof window.Peer === 'undefined') {
        reject(new Error('অনলাইন লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।'));
        return;
      }
      code = String(code || '').trim().toUpperCase();
      if (!code) { reject(new Error('রুম কোডটা লেখো।')); return; }
      SD.stopLocal();
      cleanup();
      var name = SD.myName();
      var peer = new Peer(peerOptions());
      var settled = false;
      var timer = setTimeout(function () {
        if (!settled) { settled = true; try { peer.destroy(); } catch (e) {}
          reject(new Error('রুমে ঢোকা যাচ্ছে না — হোস্ট হয়তো অফলাইন। কোডটা ঠিক আছে কিনা দেখো।')); }
      }, 14000);
      peer.on('open', function () {
        var conn = peer.connect(PEER_PREFIX + code, { reliable: true });
        net = { role: 'guest', peer: peer, code: code, conn: conn, mySeat: null,
                seats: emptySeats(), started: false, lastSnap: null };
        conn.on('open', function () {
          conn.send({ t: 'hello', name: name });
        });
        conn.on('data', function (msg) {
          if (!msg || !msg.t) return;
          if (msg.t === 'welcome') {
            if (!settled) { settled = true; clearTimeout(timer); resolve(code); }
            SD.chat.reset(msg.yourId);
            (msg.chatHistory || []).forEach(function (m) { SD.chat.incoming(m); });
            SD.chat.setSendFn(guestChatSend);
            SD.chat.setVisible(true);
            SD.setActionHandler(guestAction);
            $('hostControls').classList.add('hidden');
            showLobby();
            $('lobbyStatus').textContent = 'রুমে ঢুকে গেছ! পছন্দের স্লটে বসো, হোস্ট খেলা শুরু করলেই শুরু হবে।';
          } else if (msg.t === 'full') {
            if (!settled) { settled = true; clearTimeout(timer);
              cleanup(); reject(new Error('রুমটা ভরে গেছে অথবা খেলা শুরু হয়ে গেছে।')); }
          } else if (msg.t === 'lobby') {
            net.seats = msg.seats; net.mySeat = msg.yourSeat;
            net.isPublic = msg.isPublic; net.countdown = msg.countdown;
            if (!net.started) renderLobby(msg.seats, msg.yourSeat, false);
          } else if (msg.t === 'state') {
            net.started = true;
            net.lastSnap = msg.snap;
            net.mySeat = msg.snap.viewerSeat;
            SD.showScreen('game');
            SD.render(msg.snap, { canAdvance: false,
              viewerTeam: E.teamOf(msg.snap.viewerSeat) });
            SD.handleEvents(msg.events, msg.snap);
          } else if (msg.t === 'chatMsg') {
            SD.chat.incoming(msg.msg);
          } else if (msg.t === 'reaction') {
            SD.chat.reaction(msg.msgId, msg.emoji, msg.senderId);
          } else if (msg.t === 'error') {
            SD.toast(msg.message);
          }
        });
        conn.on('close', function () {
          if (!settled) {
            settled = true; clearTimeout(timer);
            cleanup();
            reject(new Error('রুমে ঢোকা যাচ্ছে না — হোস্ট হয়তো অফলাইন।'));
            return;
          }
          var wasStarted = net && net.started;
          cleanup();
          SD.showScreen('home');
          SD.toast(wasStarted
            ? 'হোস্ট রুম ছেড়ে গেছে, খেলা শেষ। নতুন গেম খুঁজে আবার খেলো।'
            : 'হোস্ট রুম বন্ধ করে দিয়েছে।', 5200);
        });
        conn.on('error', function () {});
      });
      peer.on('error', function (err) {
        if (settled) return;
        settled = true; clearTimeout(timer);
        try { peer.destroy(); } catch (e) {}
        if (err.type === 'peer-unavailable') {
          reject(new Error('এই কোডের রুম পাওয়া যায়নি — হোস্ট হয়তো অফলাইন, অথবা কোড ভুল।'));
        } else {
          reject(new Error('সংযোগে সমস্যা হয়েছে (' + err.type + ')। আবার চেষ্টা করো।'));
        }
      });
    });
  }
  function guestAction(action) {
    if (net && net.role === 'guest' && net.conn.open) {
      net.conn.send({ t: 'action', action: action });
    }
  }
  function guestChatSend(kind, payload) {
    if (!net || net.role !== 'guest' || !net.conn.open) return;
    if (kind === 'chat') {
      net.conn.send({ t: 'chat', text: payload.text,
        replyToId: payload.replyTo ? payload.replyTo.id : null });
    } else if (kind === 'reaction') {
      net.conn.send({ t: 'reaction', msgId: payload.msgId, emoji: payload.emoji });
    }
  }

  /* ================= LOBBY UI ================= */
  var POS = ['bottom', 'right', 'top', 'left'];
  function showLobby() {
    $('lobbyCode').textContent = net.code;
    SD.showScreen('lobby');
    if (net.role === 'host') renderLobby(net.seats, net.mySeat, true);
  }
  function renderLobby(seats, mySeat, isHost) {
    var viewer = mySeat == null ? 0 : mySeat;
    $('lobbyTable').innerHTML = seats.map(function (s, seat) {
      var pos = POS[(seat - viewer + 4) % 4];
      var team = E.teamOf(seat);
      var label, sub;
      if (s.kind === 'empty') { label = '🤖 বট বসবে'; sub = 'চাপ দিয়ে নিজে বসো'; }
      else if (s.kind === 'bot') { label = '🤖 ' + esc(s.name); sub = 'বট'; }
      else {
        label = (s.host ? '👑 ' : '') + esc(s.name) + (seat === mySeat ? ' (তুমি)' : '');
        sub = s.connected === false ? 'সংযোগ নেই' : (s.host ? 'হোস্ট' : 'খেলোয়াড়');
      }
      var clickable = s.kind === 'empty';
      return '<button type="button" class="lobby-seat' +
        (s.kind !== 'empty' ? ' filled' : '') + (seat === mySeat ? ' me' : '') +
        (clickable ? ' clickable' : '') + '" data-pos="' + pos + '" data-seat="' + seat + '">' +
        label + '<small>' + sub + '</small>' +
        '<span class="team-tag t' + team + '">' + (team === 0 ? 'নীল দল' : 'লাল দল') + '</span></button>';
    }).join('');
    $('lobbyTable').querySelectorAll('.lobby-seat.clickable').forEach(function (el) {
      el.addEventListener('click', function () {
        var target = Number(el.dataset.seat);
        if (!net) return;
        if (net.role === 'host') {
          if (net.seats[target].kind === 'empty' && !net.started) {
            net.seats[target] = net.seats[net.mySeat];
            net.seats[net.mySeat] = { name: '', kind: 'empty', peerId: null, host: false, connected: false };
            net.mySeat = target;
            broadcastLobby();
          }
        } else if (net.conn.open) {
          net.conn.send({ t: 'seat', seat: target });
        }
      });
    });
    $('lobbyCount').textContent = lobbyCountText(seats);
    var humans = humanCount(seats), empty = freeSeatCount(seats);
    if (net && net.countdown) {
      $('lobbyStatus').textContent =
        'চারজন হয়ে গেছে! ' + bn(net.countdown) + ' সেকেন্ডে খেলা শুরু হচ্ছে…';
    } else if (isHost) {
      $('lobbyStatus').textContent = net && net.isPublic
        ? 'খেলোয়াড় খোঁজা হচ্ছে… অন্যরা “নতুন গেম খুঁজুন” চাপলেই এখানে এসে বসবে। ' +
          (empty > 0
            ? 'অপেক্ষা না করে এখনই “খেলা শুরু করো” চাপলেও হবে — খালি স্লটে বট বসে যাবে।'
            : 'চারজন হয়ে গেছে, খেলা নিজে নিজেই শুরু হবে।')
        : 'বন্ধুদের লিংক বা কোড পাঠিয়ে দাও। ' +
          (empty > 0
            ? 'সবাই না এলেও এখনই “খেলা শুরু করো” চাপলেই হবে — খালি স্লটে বট বসে যাবে।'
            : 'সবাই বসে গেছে, “খেলা শুরু করো” চাপ দাও।');
    } else {
      $('lobbyStatus').textContent =
        'পছন্দের স্লটে বসো। হোস্ট খেলা শুরু করলেই শুরু হবে' +
        (empty > 0 ? ' — খালি স্লটে বট বসবে, চারজনের জন্য অপেক্ষা করতে হবে না।' : '।');
    }
  }
  $('startOnlineBtn').addEventListener('click', startOnlineGame);
  $('copyLinkBtn').addEventListener('click', function () {
    if (!net) return;
    var link = location.origin + location.pathname + '?room=' + net.code;
    function done() { SD.toast('লিংক কপি হয়ে গেছে! বন্ধুদের পাঠিয়ে দাও 🔗'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(done, function () { fallbackCopy(link); done(); });
    } else { fallbackCopy(link); done(); }
  });
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ================= QUICK MATCH ================= */
  function setQuickSearching(on, text) {
    searching = on;
    $('quickMatchBtn').disabled = on;
    $('quickCancelRow').style.display = on ? 'flex' : 'none';
    if (text != null) $('quickStatus').textContent = text;
  }
  $('quickCancelBtn').addEventListener('click', function () {
    setQuickSearching(false, 'খোঁজা বাতিল করা হয়েছে।');
  });
  $('quickMatchBtn').addEventListener('click', function () {
    SD.myName();
    setQuickSearching(true, 'খেলোয়াড় খোঁজা হচ্ছে… 🔍');
    var tried = [];
    function tryCandidates(candidates) {
      if (!searching) return Promise.reject(new Error('cancelled'));
      if (!candidates.length) {
        setQuickSearching(true, 'খোলা রুম পাওয়া যায়নি — তোমার জন্য নতুন রুম তৈরি হচ্ছে…');
        return createRoom(true).then(function () { setQuickSearching(false, ''); });
      }
      var room = candidates[0];
      tried.push(room.code);
      setQuickSearching(true, 'রুম পাওয়া গেছে! ঢোকা হচ্ছে…');
      return joinRoom(room.code).then(function () {
        setQuickSearching(false, '');
      }).catch(function () {
        if (!searching) throw new Error('cancelled');
        // room filled / host gone: look again, excluding what we tried
        return Match.searchRooms(2200, tried).then(tryCandidates);
      });
    }
    Match.searchRooms(2800, [])
      .then(tryCandidates)
      .catch(function (err) {
        if (err && err.message === 'cancelled') return;
        // MQTT unreachable: still create a room (announcement retries in
        // background); link/code sharing keeps working.
        setQuickSearching(true, 'অটো-খোঁজার সার্ভারে পৌঁছানো যাচ্ছে না — তবু তোমার রুম তৈরি করে দিচ্ছি, লিংক পাঠিয়ে বন্ধুদের ডাকতে পারবে।');
        createRoom(true).then(function () {
          setQuickSearching(false, '');
          SD.toast('অটো-খোঁজা এখন কাজ করছে না, কিন্তু এই রুমের লিংক পাঠালে বন্ধুরা ঢুকতে পারবে।', 5600);
        }).catch(function (e2) {
          setQuickSearching(false, e2.message);
        });
      });
  });

  /* ================= private room buttons ================= */
  $('createRoomBtn').addEventListener('click', function () {
    $('onlineStatus').textContent = 'রুম তৈরি হচ্ছে…';
    createRoom(false).then(function () {
      $('onlineStatus').textContent = '';
    }).catch(function (err) { $('onlineStatus').textContent = err.message; });
  });
  $('joinRoomBtn').addEventListener('click', function () {
    $('onlineStatus').textContent = 'রুমে ঢোকা হচ্ছে…';
    joinRoom($('roomCodeInput').value).then(function () {
      $('onlineStatus').textContent = '';
    }).catch(function (err) { $('onlineStatus').textContent = err.message; });
  });

  /* join link: ?room=CODE */
  var params = new URLSearchParams(location.search);
  var roomParam = params.get('room');
  if (roomParam) {
    $('roomCodeInput').value = roomParam.toUpperCase();
    $('onlinePanel').classList.remove('hidden');
    $('onlineStatus').textContent =
      'বন্ধুর রুমের লিংক পেয়েছ! নামটা ঠিক করে “রুমে জয়েন করো” চাপ দাও।';
    setTimeout(function () {
      var op = $('onlinePanel'); if (op.scrollIntoView) op.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 350);
  }

  window.SDOnline = {
    leaveRoom: leaveRoom,
    rerender: function () {
      if (!net) return;
      if (net.role === 'guest' && net.lastSnap) {
        SD.render(net.lastSnap, { canAdvance: false,
          viewerTeam: E.teamOf(net.lastSnap.viewerSeat) });
      } else if (net.role === 'host' && net.engine) {
        broadcastState([]);
      }
    }
  };
})();
