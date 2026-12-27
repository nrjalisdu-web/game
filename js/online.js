/* সাতের ডাক — online rooms over MQTT-over-WSS relay (no direct P2P, so
   mobile networks/CGNAT cannot block joining). Host-authoritative: the
   host browser runs the engine, guests send actions, the host broadcasts
   state. Each guest's snapshot (with only their own hand) goes to that
   guest's private topic saaterdaak/v2/<code>/to/<clientId>; chat and
   reactions go to .../all; guests talk to the host on .../up; the host's
   retained presence + heartbeat lives on .../presence. Every envelope
   carries {mid, from} and a client ignores its own messages. */
(function () {
  'use strict';
  var E = window.SaaterDaak, Match = window.SaaterDaakMatch,
      Chat = window.SaaterDaakChat, SD = window.SD;
  var $ = SD.$, bn = SD.bn, esc = SD.esc;
  var ROOM_PREFIX = 'saaterdaak/v2/';
  function topics(code) {
    var base = ROOM_PREFIX + code + '/';
    return { base: base, up: base + 'up', all: base + 'all',
             presence: base + 'presence',
             to: function (clientId) { return base + 'to/' + clientId; } };
  }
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
  var seq = 0;
  function envelope(netObj, msg) {
    msg.mid = netObj.myId + ':' + (++seq) + ':' + Date.now();
    msg.from = netObj.myId;
    return msg;
  }
  function sendTo(clientId, msg) {
    if (net && net.bus) net.bus.publish(net.topics.to(clientId), envelope(net, msg));
  }
  function broadcastAll(msg) {
    if (net && net.bus) net.bus.publish(net.topics.all, envelope(net, msg));
  }
  function sendUp(msg) {
    if (net && net.bus) net.bus.publish(net.topics.up, envelope(net, msg));
  }
  function parseMsg(text) {
    try { var m = JSON.parse(text); return (m && m.t) ? m : null; }
    catch (e) { return null; }
  }
  function emptySeats() {
    return [0, 1, 2, 3].map(function () {
      return { name: '', kind: 'empty', clientId: null, host: false, connected: false, lastSeen: 0 };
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
      'টি স্লট খালি। ＋ চেপে বট বসাও বা বন্ধুকে লিংক পাঠাও।';
  }

  /* invite link helpers (pure; also used by tests) */
  function inviteLink(origin, pathname, code, seat) {
    var link = origin + pathname + '?room=' + encodeURIComponent(code);
    if (seat != null && seat >= 0 && seat < 4) link += '&seat=' + seat;
    return link;
  }
  function parseInviteParams(search) {
    var params = new URLSearchParams(search || '');
    var room = params.get('room');
    var seatRaw = params.get('seat');
    var seat = seatRaw == null ? null : Number(seatRaw);
    if (!(seat >= 0 && seat < 4) || Math.floor(seat) !== seat) seat = null;
    return { room: room ? room.toUpperCase() : null, seat: seat };
  }
  // preferred (invited) seat if empty or holding a bot (bot steps aside),
  // else first empty seat, else a bot seat; -1 if none
  function pickSeat(seats, preferred, started) {
    if (started) return -1;
    if (preferred != null && preferred >= 0 && preferred < 4 && seats[preferred] &&
        (seats[preferred].kind === 'empty' || seats[preferred].kind === 'bot')) return preferred;
    var empty = seats.findIndex(function (x) { return x.kind === 'empty'; });
    if (empty !== -1) return empty;
    return seats.findIndex(function (x) { return x.kind === 'bot'; });
  }
  var pendingInviteSeat = null;

  function cleanup() {
    if (!net) return;
    var old = net;
    if (old.driver) old.driver.stop();
    if (old.announcer) old.announcer.stop();
    if (old.countdownTimer) clearInterval(old.countdownTimer);
    [old.heartbeatTimer, old.pingTimer, old.watchdogTimer, old.helloTimer]
      .forEach(function (t) { if (t) clearInterval(t); });
    if (old.bus) {
      try {
        if (old.role === 'host') {
          old.bus.publish(old.topics.all,
            envelope(old, { t: 'hostbye' }));
          old.bus.publish(old.topics.presence, '', { retain: true });
        } else {
          old.bus.publish(old.topics.up, envelope(old, { t: 'bye' }));
        }
      } catch (e) {}
      var bus = old.bus;
      setTimeout(function () { bus.close(); }, 300);
    }
    net = null;
    SD.chat.setVisible(false);
    SD.chat.setSendFn(null);
  }
  function leaveRoom(goHome) {
    cleanup();
    if (goHome) SD.showScreen('home');
  }
  window.addEventListener('beforeunload', function () {
    if (!net || !net.bus) return;
    try {
      if (net.role === 'host') {
        net.bus.publish(net.topics.all, envelope(net, { t: 'hostbye' }));
        net.bus.publish(net.topics.presence, '', { retain: true });
        if (net.announcer) net.announcer.stop();
      } else {
        net.bus.publish(net.topics.up, envelope(net, { t: 'bye' }));
      }
    } catch (e) {}
  });

  /* ================= HOST ================= */
  function publishPresence() {
    if (!net || net.role !== 'host' || !net.bus) return;
    net.bus.publish(net.topics.presence, JSON.stringify({
      hostId: net.myId, name: net.seats[net.mySeat].name,
      started: !!net.started, ts: Date.now()
    }), { retain: true });
  }
  function createRoom(isPublic) {
    SD.stopLocal();
    cleanup();
    var name = SD.myName();
    var attempts = 0;
    function attempt() {
      attempts++;
      var code = makeCode();
      var tp = topics(code);
      var myId = Match.randomId('sd-');
      var collision = false;
      var busRef = null;
      return Match.connectBus({
        clientId: myId,
        will: { topic: tp.presence, payload: '' },
        onBrokerConnect: function () {
          // re-assert presence on every (re)connect, incl. late brokers
          if (net && net.bus === busRef) publishPresence();
          if (net && net.announcer) net.announcer.update();
        }
      }).then(function (bus) {
        busRef = bus;
        // Is another live host already using this code? Retained presence
        // with a fresh heartbeat means yes — pick a different code.
        return new Promise(function (resolve) {
          var done = false;
          bus.onMessage(function (topic, text) {
            if (topic !== tp.presence || done) return;
            try {
              var pr = JSON.parse(text);
              if (pr && pr.hostId && pr.hostId !== myId &&
                  Date.now() - (pr.ts || 0) < 20000) collision = true;
            } catch (e) {}
          });
          bus.subscribe(tp.presence);
          setTimeout(function () { done = true; resolve(); }, 900);
        }).then(function () {
          if (collision && attempts < 5) { bus.close(); return attempt(); }
          net = {
            role: 'host', bus: bus, myId: myId, code: code, topics: tp,
            isPublic: !!isPublic, seats: emptySeats(), engine: null,
            driver: null, started: false, mySeat: 0,
            chatStore: Chat.createStore(), announcer: null,
            countdown: null, countdownTimer: null,
            heartbeatTimer: null, watchdogTimer: null
          };
          net.seats[0] = { name: name, kind: 'human', clientId: myId,
                           host: true, connected: true, lastSeen: Date.now() };
          bus.onMessage(function (topic, text) {
            if (!net || net.bus !== bus || topic !== tp.up) return;
            var msg = parseMsg(text);
            if (!msg || msg.from === myId) return; // ignore own messages
            onGuestMessage(msg.from, msg);
          });
          bus.subscribe(tp.up);
          publishPresence();
          net.heartbeatTimer = setInterval(publishPresence, 5000);
          net.watchdogTimer = setInterval(hostWatchdog, 3000);
          SD.chat.reset(myId);
          SD.chat.setSendFn(hostChatSend);
          SD.chat.setVisible(true);
          SD.setActionHandler(hostAction);
          $('hostControls').classList.remove('hidden');
          showLobby();
          systemChat(name + ' রুম তৈরি করেছে 🎉');
          if (isPublic) {
            net.announcer = Match.announceRoom(code, name, function () {
              return net && !net.started ? freeSeatCount(net.seats) : 0;
            }, bus);
          }
          return code;
        });
      }).catch(function (err) {
        if (err && err.message === 'mqtt-lib-missing') {
          throw new Error('অনলাইন লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।');
        }
        throw new Error('রিলে সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।');
      });
    }
    return attempt();
  }
  // Guests ping every few seconds; silence means they left / lost network.
  function hostWatchdog() {
    if (!net || net.role !== 'host') return;
    var now = Date.now();
    net.seats.forEach(function (s) {
      if (s.kind === 'human' && !s.host && s.connected && s.clientId &&
          now - (s.lastSeen || 0) > 14000) {
        onGuestLeave(s.clientId);
      }
    });
  }

  function seatOfClient(clientId) {
    return net.seats.findIndex(function (s) { return s.clientId === clientId; });
  }
  function onGuestMessage(fromId, msg) {
    if (!net || net.role !== 'host' || !msg || !msg.t || !fromId) return;
    if (msg.t === 'hello') {
      var name = String(msg.name || 'খেলোয়াড়').slice(0, 20);
      var existing = seatOfClient(fromId);
      if (existing !== -1) { // duplicate hello (retry / reconnect)
        net.seats[existing].connected = true;
        net.seats[existing].lastSeen = Date.now();
        if (net.engine) net.engine.players[existing].connected = true;
        sendTo(fromId, { t: 'welcome', yourId: fromId, code: net.code,
                         chatHistory: net.chatStore.messages });
        broadcastLobby();
        if (net.started) sendStateTo(fromId, existing, []);
        return;
      }
      // reclaim a disconnected seat with the same name (refresh/rejoin)
      var seat = net.seats.findIndex(function (s) {
        return s.kind === 'human' && !s.connected && s.name === name && !s.host;
      });
      if (seat === -1 && !net.started) {
        seat = pickSeat(net.seats, msg.seat, net.started);
      }
      if (seat === -1) { sendTo(fromId, { t: 'full' }); return; }
      net.seats[seat] = { name: name, kind: 'human', clientId: fromId,
                          host: false, connected: true, lastSeen: Date.now() };
      if (net.engine) net.engine.players[seat].connected = true;
      sendTo(fromId, { t: 'welcome', yourId: fromId, code: net.code,
                       chatHistory: net.chatStore.messages });
      systemChat(name + ' রুমে যোগ দিল 👋');
      broadcastLobby();
      if (net.started) sendStateTo(fromId, seat, []);
      maybeAutoStart();
      return;
    }
    var seatIdx = seatOfClient(fromId);
    if (seatIdx === -1) return;
    net.seats[seatIdx].lastSeen = Date.now();
    if (msg.t === 'ping') {
      if (!net.seats[seatIdx].connected) {
        net.seats[seatIdx].connected = true;
        if (net.engine) net.engine.players[seatIdx].connected = true;
        broadcastLobby();
        if (net.started) broadcastState([]);
      }
    } else if (msg.t === 'bye') {
      onGuestLeave(fromId);
    } else if (msg.t === 'seat') {
      if (net.started) return;
      var target = msg.seat;
      if (target >= 0 && target < 4 && net.seats[target].kind === 'empty') {
        net.seats[target] = net.seats[seatIdx];
        net.seats[seatIdx] = { name: '', kind: 'empty', clientId: null,
                               host: false, connected: false, lastSeen: 0 };
        broadcastLobby();
      }
    } else if (msg.t === 'setbot') {
      setBotSeat(msg.seat, true);
    } else if (msg.t === 'clearbot') {
      setBotSeat(msg.seat, false);
    } else if (msg.t === 'action') {
      applyGameAction(seatIdx, msg.action);
    } else if (msg.t === 'chat') {
      relayChat(fromId, net.seats[seatIdx].name, msg.text, msg.replyToId);
    } else if (msg.t === 'reaction') {
      relayReaction(fromId, msg.msgId, msg.emoji);
    }
  }
  function onGuestLeave(clientId) {
    if (!net || net.role !== 'host') return;
    var seat = seatOfClient(clientId);
    if (seat === -1) return;
    var name = net.seats[seat].name;
    if (!net.started) {
      net.seats[seat] = { name: '', kind: 'empty', clientId: null,
                          host: false, connected: false, lastSeen: 0 };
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

  function setBotSeat(seat, on) {
    if (!net || net.role !== 'host' || net.started) return;
    if (!(seat >= 0 && seat < 4)) return;
    if (on && net.seats[seat].kind === 'empty') {
      net.seats[seat] = { name: BOT_NAMES[seat], kind: 'bot', clientId: null,
                          host: false, connected: true, lastSeen: 0 };
      systemChat(BOT_NAMES[seat] + ' ওই স্লটে বসে গেল 🤖');
      broadcastLobby();
      maybeAutoStart();
    } else if (!on && net.seats[seat].kind === 'bot') {
      var nm = net.seats[seat].name;
      net.seats[seat] = { name: '', kind: 'empty', clientId: null,
                          host: false, connected: false, lastSeen: 0 };
      systemChat(nm + ' সরে গেল, স্লটটা আবার খালি');
      broadcastLobby();
    }
  }
  function publicSeats() {
    return net.seats.map(function (s) {
      return { name: s.name, kind: s.kind, host: s.host, connected: s.connected };
    });
  }
  function broadcastLobby() {
    if (!net || net.role !== 'host') return;
    net.seats.forEach(function (s, seat) {
      if (s.kind === 'human' && !s.host && s.clientId) {
        sendTo(s.clientId, { t: 'lobby', code: net.code, seats: publicSeats(),
          yourSeat: seat, isPublic: net.isPublic, countdown: net.countdown });
      }
    });
    renderLobby(net.seats, net.mySeat, true);
    if (net.announcer) net.announcer.update();
  }
  function maybeAutoStart() {
    if (!net || !net.isPublic || net.started) return;
    if (freeSeatCount(net.seats) === 0 && !net.countdownTimer) {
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
    if (!net || net.role !== 'host' || net.started) return false;
    // Bots are seated ONLY manually via the (+) menu. Never auto-fill:
    // if any slot is empty, tell the host exactly which ones and stop.
    var emptyIdx = [];
    net.seats.forEach(function (s, i) { if (s.kind === 'empty') emptyIdx.push(i); });
    if (emptyIdx.length) {
      var msg = 'এখনো ' + emptyIdx.map(function (i) { return bn(i + 1) + ' নম্বর'; }).join(', ') +
        ' স্লট খালি আছে। খালি স্লটের ＋ চেপে “বট দিয়ে খেলুন” বেছে বট বসাও, ' +
        'অথবা “বন্ধুকে লিংক শেয়ার করুন” দিয়ে বন্ধুকে ডাকো। চারটা স্লট ভরলেই খেলা শুরু হবে।';
      $('lobbyStatus').textContent = msg;
      SD.toast(msg, 6500);
      renderLobby(net.seats, net.mySeat, true);
      $('lobbyStatus').textContent = msg;
      return false;
    }
    cancelCountdown();
    net.started = true;
    publishPresence();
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
    systemChat('খেলা শুরু হলো! সবাইকে শুভকামনা 🍀');
    SD.showScreen('game');
    broadcastState([]);
    net.driver.poke();
    return true;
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
        if (net.seats[seat].clientId) {
          sendTo(net.seats[seat].clientId, { t: 'error', message: err.message });
        }
      }
      return;
    }
    broadcastState(events);
    if (net.driver) net.driver.poke();
  }
  function hostAction(action) {
    if (net && net.role === 'host') applyGameAction(net.mySeat, action);
  }
  function sendStateTo(clientId, seat, events) {
    // directed topic: a guest only ever receives their own hand
    sendTo(clientId, { t: 'state', snap: E.snapshot(net.engine, seat), events: events });
  }
  function broadcastState(events) {
    if (!net || net.role !== 'host' || !net.engine) return;
    net.seats.forEach(function (s, seat) {
      if (s.kind === 'human' && !s.host && s.clientId) {
        sendStateTo(s.clientId, seat, events);
      }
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
    broadcastAll({ t: 'chatMsg', msg: msg });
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
    broadcastAll({ t: 'reaction', msgId: msgId, emoji: emoji, senderId: senderId });
  }
  function hostChatSend(kind, payload) {
    if (!net || net.role !== 'host') return;
    if (kind === 'chat') {
      relayChat(net.myId, net.seats[net.mySeat].name, payload.text,
        payload.replyTo ? payload.replyTo.id : null);
    } else if (kind === 'reaction') {
      relayReaction(net.myId, payload.msgId, payload.emoji);
    }
  }

  /* ================= GUEST ================= */
  function joinRoom(code, preferredSeat) {
    code = String(code || '').trim().toUpperCase();
    if (!code) return Promise.reject(new Error('রুম কোডটা লেখো।'));
    SD.stopLocal();
    cleanup();
    var name = SD.myName();
    var tp = topics(code);
    var myId = Match.randomId('sd-');
    return Match.connectBus({ clientId: myId }).then(function (bus) {
      return new Promise(function (resolve, reject) {
        net = { role: 'guest', bus: bus, myId: myId, code: code, topics: tp,
                mySeat: null, seats: emptySeats(), started: false,
                lastSnap: null, hostSeen: false, lastHostMsg: 0,
                helloTimer: null, pingTimer: null, watchdogTimer: null };
        var settled = false;
        var joinedAt = Date.now();
        function fail(message) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(message));
        }
        function hostGone() {
          var wasStarted = net && net.started;
          cleanup();
          SD.showScreen('home');
          SD.toast(wasStarted
            ? 'হোস্ট রুম ছেড়ে গেছে, খেলা শেষ। নতুন গেম খুঁজে আবার খেলো।'
            : 'হোস্ট রুম বন্ধ করে দিয়েছে।', 5200);
        }
        bus.onMessage(function (topic, text) {
          if (!net || net.bus !== bus) return;
          if (topic === tp.presence) {
            if (!text) { // retained presence cleared: host left / died
              if (settled && net.hostSeen) hostGone();
              return;
            }
            try {
              var pr = JSON.parse(text);
              if (pr && pr.hostId && Date.now() - (pr.ts || 0) < 20000) {
                net.hostSeen = true;
                net.lastHostMsg = Date.now();
              }
            } catch (e) {}
            return;
          }
          var msg = parseMsg(text);
          if (!msg || msg.from === myId) return; // ignore own messages
          net.lastHostMsg = Date.now();
          net.hostSeen = true;
          if (msg.t === 'hostbye') {
            if (settled) hostGone();
            else fail('রুমে ঢোকা যাচ্ছে না — হোস্ট রুম বন্ধ করে দিয়েছে।');
          } else if (msg.t === 'welcome') {
            if (net.welcomed) return; // duplicate hello answer
            net.welcomed = true;
            if (!settled) { settled = true; resolve(code); }
            if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
            SD.chat.reset(myId);
            (msg.chatHistory || []).forEach(function (m) { SD.chat.incoming(m); });
            SD.chat.setSendFn(guestChatSend);
            SD.chat.setVisible(true);
            SD.setActionHandler(guestAction);
            $('hostControls').classList.add('hidden');
            showLobby();
            $('lobbyStatus').textContent = 'রুমে ঢুকে গেছ! পছন্দের স্লটে বসো, হোস্ট খেলা শুরু করলেই শুরু হবে।';
          } else if (msg.t === 'full') {
            if (!settled) fail('রুমটা ভরে গেছে অথবা খেলা শুরু হয়ে গেছে।');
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
        bus.subscribe(tp.to(myId));
        bus.subscribe(tp.all);
        bus.subscribe(tp.presence);
        // hello until welcomed (host may be on a slower broker)
        function hello() { sendUp({ t: 'hello', name: name, seat: preferredSeat == null ? null : preferredSeat }); }
        hello();
        net.helloTimer = setInterval(hello, 2000);
        net.pingTimer = setInterval(function () { sendUp({ t: 'ping' }); }, 4000);
        net.watchdogTimer = setInterval(function () {
          if (!net || net.bus !== bus) return;
          var now = Date.now();
          if (!settled) {
            if (!net.hostSeen && now - joinedAt > 7000) {
              fail('এই কোডের রুম পাওয়া যায়নি — হোস্ট হয়তো অফলাইন, অথবা কোডটা ভুল। কোডটা আবার দেখে নাও।');
            } else if (now - joinedAt > 16000) {
              fail('রুমে ঢোকা যাচ্ছে না — হোস্ট সাড়া দিচ্ছে না। একটু পরে আবার চেষ্টা করো।');
            }
          } else if (net.hostSeen && now - net.lastHostMsg > 25000) {
            hostGone();
          }
        }, 1000);
      });
    }).catch(function (err) {
      if (err && err.message === 'mqtt-lib-missing') {
        throw new Error('অনলাইন লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।');
      }
      if (err && err.message === 'mqtt-unreachable') {
        throw new Error('রিলে সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।');
      }
      throw err;
    });
  }
  function guestAction(action) {
    if (net && net.role === 'guest') sendUp({ t: 'action', action: action });
  }
  function guestChatSend(kind, payload) {
    if (!net || net.role !== 'guest') return;
    if (kind === 'chat') {
      sendUp({ t: 'chat', text: payload.text,
               replyToId: payload.replyTo ? payload.replyTo.id : null });
    } else if (kind === 'reaction') {
      sendUp({ t: 'reaction', msgId: payload.msgId, emoji: payload.emoji });
    }
  }

  /* ================= LOBBY UI ================= */
  var POS = ['bottom', 'right', 'top', 'left'];
  function showLobby() {
    $('lobbyCode').textContent = net.code;
    SD.showScreen('lobby');
    if (net.role === 'host') renderLobby(net.seats, net.mySeat, true);
  }
  function requestSeatMove(target) {
    if (!net || net.started) return;
    if (net.role === 'host') {
      if (net.seats[target] && net.seats[target].kind === 'empty') {
        net.seats[target] = net.seats[net.mySeat];
        net.seats[net.mySeat] = { name: '', kind: 'empty', clientId: null, host: false, connected: false, lastSeen: 0 };
        net.mySeat = target;
        broadcastLobby();
      }
    } else {
      sendUp({ t: 'seat', seat: target });
    }
  }
  function shareInvite(seat) {
    if (!net) return;
    var link = inviteLink(location.origin, location.pathname, net.code, seat);
    var text = seat == null
      ? 'সাতের ডাক খেলতে আমার রুমে এসো! এই লিংকে ঢুকলেই হবে:'
      : 'সাতের ডাক খেলতে আমার রুমে এসো — তোমার জন্য একটা স্লট রাখা আছে! এই লিংকে ঢুকলেই ওই স্লটে বসে যাবে:';
    function copied() { SD.toast('ইনভাইট লিংক কপি হয়ে গেছে! বন্ধুকে পাঠিয়ে দাও 🔗'); }
    if (navigator.share) {
      navigator.share({ title: 'সাতের ডাক', text: text, url: link })
        .catch(function () { /* user cancelled share sheet */ });
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(copied, function () { fallbackCopy(link); copied(); });
    } else { fallbackCopy(link); copied(); }
  }
  function renderLobby(seats, mySeat, isHost) {
    var viewer = mySeat == null ? 0 : mySeat;
    $('lobbyTable').innerHTML = seats.map(function (s, seat) {
      var pos = POS[(seat - viewer + 4) % 4];
      var team = E.teamOf(seat);
      var label, sub, inner = '';
      if (s.kind === 'empty') {
        inner = '<button type="button" class="plus-btn" data-invite="' + seat +
          '" aria-label="বন্ধুকে এই স্লটে ডাকো" title="বন্ধুকে এই স্লটে ডাকো">＋</button>';
        label = 'খালি স্লট'; sub = '＋ চাপ দাও';
      } else if (s.kind === 'bot') {
        label = '🤖 ' + esc(s.name); sub = 'বট বসানো আছে';
        inner = '<button type="button" class="bot-remove" data-clearbot="' + seat +
          '" aria-label="বট সরাও" title="বট সরিয়ে স্লট খালি করো">✕</button>';
      }
      else {
        label = (s.host ? '👑 ' : '') + esc(s.name) + (seat === mySeat ? ' (তুমি)' : '');
        sub = s.connected === false ? 'সংযোগ নেই' : (s.host ? 'হোস্ট' : 'খেলোয়াড়');
        if (seat === mySeat) inner = '<span class="drag-hint">✋ টেনে সিট বদলাও</span>';
      }
      var clickable = s.kind === 'empty';
      return '<div class="lobby-seat' +
        (s.kind === 'empty' ? ' empty-seat' : ' filled') + (seat === mySeat ? ' me' : '') +
        (clickable ? ' clickable' : '') + '" data-pos="' + pos + '" data-seat="' + seat + '">' +
        inner + label + '<small>' + sub + '</small>' +
        '<span class="team-tag t' + team + '">' + (team === 0 ? 'নীল দল' : 'লাল দল') + '</span></div>';
    }).join('');
    // plus buttons (empty slots): menu with Set a bot / share link
    $('lobbyTable').querySelectorAll('[data-invite]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        showSlotMenu(Number(btn.dataset.invite));
      });
    });
    // remove a pre-seated bot
    $('lobbyTable').querySelectorAll('[data-clearbot]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var seat = Number(btn.dataset.clearbot);
        if (!net || net.started) return;
        if (net.role === 'host') setBotSeat(seat, false);
        else sendUp({ t: 'clearbot', seat: seat });
      });
    });
    // click an empty slot to sit there yourself
    $('lobbyTable').querySelectorAll('.lobby-seat.clickable').forEach(function (el) {
      el.addEventListener('click', function (ev) {
        if (ev.target.closest && ev.target.closest('[data-invite]')) return;
        requestSeatMove(Number(el.dataset.seat));
      });
    });
    wireSeatDrag(mySeat);
    $('lobbyCount').textContent = lobbyCountText(seats);
    var humans = humanCount(seats), empty = freeSeatCount(seats);
    if (net && net.countdown) {
      $('lobbyStatus').textContent =
        'চারটা স্লট ভরে গেছে! ' + bn(net.countdown) + ' সেকেন্ডে খেলা শুরু হচ্ছে…';
    } else if (isHost) {
      $('lobbyStatus').textContent = net && net.isPublic
        ? 'খেলোয়াড় খোঁজা হচ্ছে… অন্যরা “নতুন গেম খুঁজুন” চাপলেই এখানে এসে বসবে। ' +
          (empty > 0
            ? 'বট নিজে বসবে না — খালি স্লটের ＋ চেপে বট বসাও বা লিংক শেয়ার করে বন্ধু ডাকো।'
            : 'চারটা স্লট ভরে গেছে, খেলা নিজে নিজেই শুরু হবে।')
        : 'বন্ধুদের লিংক বা কোড পাঠিয়ে দাও। ' +
          (empty > 0
            ? 'বট নিজে বসবে না — খালি স্লটের ＋ চেপে “বট দিয়ে খেলুন” বেছে বট বসাও, অথবা লিংক শেয়ার করে বন্ধু ডাকো।'
            : 'চারটা স্লট ভরে গেছে, “খেলা শুরু করো” চাপ দাও।');
    } else {
      $('lobbyStatus').textContent =
        'পছন্দের স্লটে বসো। হোস্ট খেলা শুরু করলেই শুরু হবে' +
        (empty > 0 ? ' — খালি স্লটে ＋ চেপে বট বসানো বা বন্ধুকে লিংক পাঠানো যাবে।' : '।');
    }
  }


  /* (+) menu: Set a bot, or share invite link for that slot */
  var slotMenuSeat = null;
  function showSlotMenu(seat) {
    slotMenuSeat = seat;
    $('slotMenuTitle').textContent = 'খালি স্লট — কী করবে?';
    $('slotMenu').classList.remove('hidden');
  }
  function hideSlotMenu() { $('slotMenu').classList.add('hidden'); slotMenuSeat = null; }
  $('slotCancelBtn').addEventListener('click', hideSlotMenu);
  $('slotMenu').addEventListener('click', function (ev) {
    if (ev.target === $('slotMenu')) hideSlotMenu();
  });
  $('slotBotBtn').addEventListener('click', function () {
    var seat = slotMenuSeat;
    hideSlotMenu();
    if (seat == null || !net || net.started) return;
    if (net.role === 'host') setBotSeat(seat, true);
    else sendUp({ t: 'setbot', seat: seat });
  });
  $('slotShareBtn').addEventListener('click', function () {
    var seat = slotMenuSeat;
    hideSlotMenu();
    if (seat != null) shareInvite(seat);
  });
  /* drag own name card onto an empty slot (mouse + touch, pre-game only) */
  function wireSeatDrag(mySeat) {
    var me = $('lobbyTable').querySelector('.lobby-seat.me');
    if (!me || mySeat == null || (net && net.started)) return;
    var drag = null;
    me.addEventListener('pointerdown', function (ev) {
      drag = { x: ev.clientX, y: ev.clientY, moved: false };
      try { me.setPointerCapture(ev.pointerId); } catch (e) {}
    });
    me.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) drag.moved = true;
      if (!drag.moved) return;
      me.classList.add('dragging');
      me.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px)) scale(1.06)';
      var target = emptySeatAt(ev.clientX, ev.clientY);
      $('lobbyTable').querySelectorAll('.lobby-seat').forEach(function (el) {
        el.classList.toggle('drop-target', !!target && el === target);
      });
    });
    function endDrag(ev, cancelled) {
      if (!drag) return;
      var moved = drag.moved;
      drag = null;
      me.classList.remove('dragging');
      me.style.transform = '';
      $('lobbyTable').querySelectorAll('.drop-target').forEach(function (el) {
        el.classList.remove('drop-target');
      });
      if (!cancelled && moved) {
        var target = emptySeatAt(ev.clientX, ev.clientY);
        if (target) requestSeatMove(Number(target.dataset.seat));
      }
    }
    me.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    me.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
  }
  function emptySeatAt(x, y) {
    var found = null;
    $('lobbyTable').querySelectorAll('.lobby-seat.empty-seat').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) found = el;
    });
    return found;
  }
  $('startOnlineBtn').addEventListener('click', startOnlineGame);
  $('copyLinkBtn').addEventListener('click', function () { shareInvite(null); });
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
    joinRoom($('roomCodeInput').value, pendingInviteSeat).then(function () {
      $('onlineStatus').textContent = '';
    }).catch(function (err) { $('onlineStatus').textContent = err.message; });
  });

  /* join link: ?room=CODE (optionally &seat=N for a reserved slot) */
  var invite = parseInviteParams(location.search);
  var roomParam = invite.room;
  pendingInviteSeat = invite.seat;
  if (roomParam) {
    $('roomCodeInput').value = roomParam;
    $('onlinePanel').classList.remove('hidden');
    $('onlineStatus').textContent = pendingInviteSeat != null
      ? 'বন্ধুর রুমের লিংক পেয়েছ! তোমার জন্য একটা স্লট রাখা আছে — নামটা ঠিক করে “রুমে জয়েন করো” চাপ দিলেই ওই স্লটে বসে যাবে।'
      : 'বন্ধুর রুমের লিংক পেয়েছ! নামটা ঠিক করে “রুমে জয়েন করো” চাপ দাও।';

  }

  window.SDOnline = {
    inviteLink: inviteLink, parseInviteParams: parseInviteParams, pickSeat: pickSeat,
    leaveRoom: leaveRoom, startOnlineGame: startOnlineGame,
    _net: function () { return net; },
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
