/* Saater Daak — online rooms over MQTT-over-WSS relay (no direct P2P, so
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
  var I = window.SDI18n, t = I.t;
  function dispName(name) { return I.localizeName(name); }
  function botName(seat) { return I.botNames()[seat]; }
  var ROOM_PREFIX = 'saaterdaak/v2/';
  function topics(code) {
    var base = ROOM_PREFIX + code + '/';
    return { base: base, up: base + 'up', all: base + 'all',
             presence: base + 'presence',
             to: function (clientId) { return base + 'to/' + clientId; } };
  }
  var CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  /* Background rules: switching to Messenger must never kill a room.
     A silent human seat is quietly played by a bot after AUTOBOT_MS
     (same name, nothing shown); when they return the bot stops and
     they continue from the same hand. Joiners wait for an away host
     for JOIN_WAIT_MS instead of being told the room is dismissed. */
  var AUTOBOT_MS = 45000;
  var LOBBY_SEAT_KEEP_MS = 600000;
  var JOIN_WAIT_MS = 600000;
  var hiddenSince = null;
  function hostHiddenLong() {
    return hiddenSince != null && Date.now() - hiddenSince > AUTOBOT_MS;
  }
  function storageGet(store, key) {
    try { return window[store].getItem(key); } catch (e) { return null; }
  }
  function storageSet(store, key, val) {
    try {
      if (val == null) window[store].removeItem(key);
      else window[store].setItem(key, val);
    } catch (e) {}
  }
  /* bot names follow the language: Rafiq/Sumon/Tania/Mita <-> Bangla */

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
    if (empty === 0) return t('lobbyCountFull', { n: bn(humans) });
    return t('lobbyCount', { n: bn(humans), empty: bn(empty) });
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
  var onlineStatusKey = null;

  function cleanup() {
    if (!net) return;
    var old = net;
    if (old.role === 'host') {
      storageSet('sessionStorage', 'sd-host-room', null);
      storageSet('localStorage', 'sd-host-room', null);
    }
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
    if (window.SDMusic) window.SDMusic.setRoomHook(null);
  }
  function leaveRoom(goHome) {
    cleanup();
    if (goHome) SD.showScreen('home');
  }
  /* Reload / tab-kill is NOT leaving: the room must survive it. The
     host marks presence "away" and saves the room so a reload restores
     it with the same code; guests keep their seat (a bot quietly plays
     it after 45s) and reclaim it when they reopen the link. Only the
     explicit leave/home action (cleanup) dismisses a room. */
  window.addEventListener('beforeunload', function () {
    if (!net || !net.bus) return;
    try {
      if (net.role === 'host') {
        saveHostRoom();
        publishPresence(true);
      }
    } catch (e) {}
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { hiddenSince = Date.now(); return; }
    onForeground();
  });
  window.addEventListener('focus', onForeground);
  window.addEventListener('online', onForeground);
  window.addEventListener('pageshow', onForeground);
  function onForeground() {
    var wasHiddenLong = hostHiddenLong();
    hiddenSince = null;
    if (!net || !net.bus) return;
    if (net.bus.kick) net.bus.kick();
    if (net.role === 'host') {
      // guests' pings may have been lost while we were away: grace
      // period so nobody is auto-botted just because the host was out
      var floor = Date.now() - 10000;
      net.seats.forEach(function (s) {
        if (s.kind === 'human' && !s.host && s.lastSeen < floor) s.lastSeen = floor;
      });
      publishPresence();
      if (net.started && net.engine) broadcastState([]);
      else broadcastLobby();
      if (net.driver) net.driver.poke();
      if (net.announcer) net.announcer.update();
    } else {
      sendUp({ t: 'ping' });
      if (!net.welcomed && net._hello) net._hello();
    }
    void wasHiddenLong;
  }

  /* ---------- room music sync ----------
     Whoever plays a YouTube song, it plays on everyone's phone.
     Host stores the current song and relays it to all; guests send
     their play/stop up to the host. Each device can stop locally. */
  function validVideoId(id) {
    return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }
  function wireMusicHook() {
    if (!window.SDMusic) return;
    window.SDMusic.setRoomHook(function (state) {
      if (!net) return;
      var videoId = validVideoId(state && state.videoId);
      if (state && state.playing && !videoId) return;
      if (net.role === 'host') {
        net.music = state.playing
          ? { videoId: videoId, playing: true, by: net.seats[net.mySeat].name, byId: net.myId }
          : null;
        broadcastAll({ t: 'music', music: net.music ||
          { videoId: videoId, playing: false, by: net.seats[net.mySeat].name, byId: net.myId } });
      } else {
        sendUp({ t: 'music', videoId: videoId, playing: !!state.playing });
      }
    });
  }
  function relayMusic(fromId, seatIdx, msg) {
    var videoId = validVideoId(msg.videoId);
    if (msg.playing && !videoId) return;
    var by = net.seats[seatIdx] ? net.seats[seatIdx].name : t('friend');
    net.music = msg.playing
      ? { videoId: videoId, playing: true, by: by, byId: fromId } : null;
    broadcastAll({ t: 'music', music: net.music ||
      { videoId: videoId, playing: false, by: by, byId: fromId } });
    if (fromId !== net.myId && window.SDMusic) {
      window.SDMusic.applyRemote(net.music ||
        { videoId: videoId, playing: false, by: by });
    }
  }

  /* ================= HOST ================= */
  function publishPresence(away) {
    if (!net || net.role !== 'host' || !net.bus) return;
    net.bus.publish(net.topics.presence, JSON.stringify({
      hostId: net.myId, name: net.seats[net.mySeat].name,
      started: !!net.started, away: !!away, ts: Date.now()
    }), { retain: true });
  }
  /* Every heartbeat also re-subscribes: if a broker dropped the
     host's subscription while the tab/app was in the background,
     this heals it within seconds instead of guests waiting forever
     in front of a retained "host away" presence. */
  function hostHeartbeat() {
    if (!net || net.role !== 'host' || !net.bus) return;
    net.bus.subscribe(net.topics.up);
    net.bus.subscribe(net.topics.all);
    publishPresence();
    saveHostRoom();
  }
  /* Welcome goes to the guest's private topic AND the shared topic
     (it carries no hand): if either subscription path is broken on
     the one broker both sides share, the other still lands. */
  function sendWelcome(fromId) {
    var msg = { t: 'welcome', yourId: fromId, code: net.code,
                chatHistory: net.chatStore.messages, music: net.music };
    sendTo(fromId, msg);
    broadcastAll(msg);
  }
  /* Persist the host room (engine included — it is plain JSON) so a
     reload / tab-kill restores the same room, code and game. */
  var lastSaveAt = 0;
  function saveHostRoom() {
    if (!net || net.role !== 'host') return;
    var now = Date.now();
    if (now - lastSaveAt < 800) return;
    lastSaveAt = now;
    try {
      var savedRoom = JSON.stringify({
        code: net.code, myId: net.myId, isPublic: net.isPublic,
        seats: net.seats, mySeat: net.mySeat, started: net.started,
        atTable: net.atTable, engine: net.engine, music: net.music,
        chat: net.chatStore ? net.chatStore.messages : [], ts: now
      });
      storageSet('sessionStorage', 'sd-host-room', savedRoom);
      // localStorage too: if Android kills the app process while the
      // host is in Messenger, sessionStorage dies with it and the room
      // looked alive (retained presence) but nobody could ever join.
      storageSet('localStorage', 'sd-host-room', savedRoom);
    } catch (e) {}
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
        // last will = "host away" presence, NOT a cleared room: if the
        // host's connection drops in the background, joiners see the
        // host is away and wait instead of "room dismissed"
        will: { topic: tp.presence, payload: JSON.stringify({
          hostId: myId, name: name, started: false, away: true, ts: 0 }) },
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
            driver: null, started: false, atTable: false, mySeat: 0,
            chatStore: Chat.createStore(), announcer: null, music: null,
            countdown: null, countdownTimer: null,
            heartbeatTimer: null, watchdogTimer: null
          };
          net.seats[0] = { name: name, kind: 'human', clientId: myId,
                           host: true, connected: true, lastSeen: Date.now() };
          bus.onMessage(function (topic, text) {
            if (!net || net.bus !== bus ||
                (topic !== tp.up && topic !== tp.all)) return;
            var msg = parseMsg(text);
            if (!msg || msg.from === myId) return; // ignore own messages
            onGuestMessage(msg.from, msg);
          });
          bus.subscribe(tp.up);
          bus.subscribe(tp.all); // second hello path (dedupe by mid)
          publishPresence();
          net.heartbeatTimer = setInterval(hostHeartbeat, 5000);
          net.watchdogTimer = setInterval(hostWatchdog, 3000);
          SD.chat.reset(myId);
          SD.chat.setSendFn(hostChatSend);
          wireMusicHook();
          SD.chat.setVisible(true);
          SD.setActionHandler(hostAction);
          $('hostControls').classList.remove('hidden');
          showLobby();
          systemChat('sys_roomCreated', name);
          if (isPublic) {
            net.announcer = Match.announceRoom(code, name, function () {
              return net && !net.started ? freeSeatCount(net.seats) : 0;
            }, bus);
          }
          return code;
        });
      }).catch(function (err) {
        if (err && err.message === 'mqtt-lib-missing') {
          throw new Error(t('libMissing'));
        }
        throw new Error(t('relayUnreachable'));
      });
    }
    return attempt();
  }
  /* Guests ping every few seconds. Silence = background tab / lost
     network, never an instant kick: in a started game a bot quietly
     takes over the seat after AUTOBOT_MS (same name, nothing shown);
     in the lobby the seat is kept for LOBBY_SEAT_KEEP_MS. */
  function hostWatchdog() {
    if (!net || net.role !== 'host') return;
    var now = Date.now();
    var changed = false;
    net.seats.forEach(function (s, seat) {
      if (s.kind !== 'human' || s.host || !s.clientId) return;
      var silent = now - (s.lastSeen || 0);
      if (net.started) {
        if (silent > AUTOBOT_MS && !s.autoBot) {
          s.autoBot = true;
          s.connected = false;
          if (net.engine) net.engine.players[seat].connected = true; // invisible
          changed = true;
        }
      } else if (silent > LOBBY_SEAT_KEEP_MS && s.connected) {
        onGuestLeave(s.clientId);
      } else if (silent > 20000 && s.connected) {
        s.connected = false; // lobby shows offline, seat kept
        changed = true;
      }
    });
    if (changed) {
      if (net.started && net.engine) { broadcastState([]); if (net.driver) net.driver.poke(); }
      else broadcastLobby();
    }
    // host away a long time on their own turn: bot plays the host seat
    if (net.started && net.driver && hostHiddenLong()) net.driver.poke();
  }
  function seatReturned(seat) {
    var s = net.seats[seat];
    if (!s) return;
    var wasAuto = !!s.autoBot;
    s.autoBot = false;
    s.connected = true;
    s.lastSeen = Date.now();
    if (net.engine) net.engine.players[seat].connected = true;
    if (wasAuto && net.driver) net.driver.poke(); // bot stops at once
  }

  function seatOfClient(clientId) {
    return net.seats.findIndex(function (s) { return s.clientId === clientId; });
  }
  function onGuestMessage(fromId, msg) {
    if (!net || net.role !== 'host' || !msg || !msg.t || !fromId) return;
    if (msg.t === 'hello') {
      var name = String(msg.name || t('player')).slice(0, 20);
      var existing = seatOfClient(fromId);
      if (existing !== -1) { // duplicate hello (retry / reconnect / return)
        seatReturned(existing);
        sendWelcome(fromId);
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
      var reclaiming = net.seats[seat].kind === 'human';
      net.seats[seat] = { name: name, kind: 'human', clientId: fromId,
                          host: false, connected: true, lastSeen: Date.now() };
      if (net.engine) {
        net.engine.players[seat].connected = true;
        if (reclaiming) net.engine.players[seat].name = name;
      }
      if (reclaiming && net.driver) net.driver.poke(); // bot stops
      sendWelcome(fromId);
      systemChat('sys_joined', name);
      broadcastLobby();
      if (net.started) sendStateTo(fromId, seat, []);
      maybeAutoStart();
      return;
    }
    var seatIdx = seatOfClient(fromId);
    if (seatIdx === -1) return;
    net.seats[seatIdx].lastSeen = Date.now();
    if (msg.t === 'ping') {
      if (!net.seats[seatIdx].connected || net.seats[seatIdx].autoBot) {
        seatReturned(seatIdx); // back: bot stops, hand is theirs again
        if (net.started) { broadcastState([]); sendStateTo(fromId, seatIdx, []); }
        else broadcastLobby();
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
    } else if (msg.t === 'setbot' || msg.t === 'clearbot') {
      // Only the host seats/removes bots (locally); guests cannot.
      return;
    } else if (msg.t === 'action') {
      applyGameAction(seatIdx, msg.action);
    } else if (msg.t === 'chat') {
      relayChat(fromId, net.seats[seatIdx].name, msg.text, msg.replyToId, msg.replyTo);
    } else if (msg.t === 'reaction') {
      relayReaction(fromId, msg.msgId, msg.emoji);
    } else if (msg.t === 'music') {
      relayMusic(fromId, seatIdx, msg);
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
      systemChat('sys_left', name);
      cancelCountdown();
      broadcastLobby();
    } else {
      /* Quiet: no toast, no chat, no offline badge. The seat keeps
         their name; after AUTOBOT_MS of silence a bot plays it
         invisibly, and they reclaim it by reopening the same link. */
      net.seats[seat].connected = false;
      net.seats[seat].lastSeen = Date.now();
      if (net.engine) net.engine.players[seat].connected = true;
      broadcastState([]);
    }
    if (net.announcer) net.announcer.update();
  }

  function setBotSeat(seat, on) {
    if (!net || net.role !== 'host' || net.started) return;
    if (!(seat >= 0 && seat < 4)) return;
    if (on && net.seats[seat].kind === 'empty') {
      net.seats[seat] = { name: botName(seat), kind: 'bot', clientId: null,
                          host: false, connected: true, lastSeen: 0 };
      systemChat('sys_botSeated', botName(seat));
      broadcastLobby();
      maybeAutoStart();
    } else if (!on && net.seats[seat].kind === 'bot') {
      var nm = net.seats[seat].name;
      net.seats[seat] = { name: '', kind: 'empty', clientId: null,
                          host: false, connected: false, lastSeen: 0 };
      systemChat('sys_botRemoved', nm);
      broadcastLobby();
    }
  }
  function publicSeats() {
    return net.seats.map(function (s) {
      return { name: s.name, kind: s.kind, host: s.host,
               connected: s.connected || !!s.autoBot || !!net.started };
    });
  }
  function broadcastLobby() {
    if (!net || net.role !== 'host') return;
    saveHostRoom();
    net.seats.forEach(function (s, seat) {
      if (s.kind === 'human' && !s.host && s.clientId) {
        sendTo(s.clientId, { t: 'lobby', code: net.code, seats: publicSeats(),
          yourSeat: seat, isPublic: net.isPublic, countdown: net.countdown,
          atTable: !!net.atTable });
      }
    });
    // shared-topic copy (no hands in a lobby): a guest whose private
    // topic path is broken still sees the seats and their own seat
    var seatByClient = {};
    net.seats.forEach(function (s, seat) {
      if (s.kind === 'human' && s.clientId) seatByClient[s.clientId] = seat;
    });
    broadcastAll({ t: 'lobbyAll', code: net.code, seats: publicSeats(),
      seatByClient: seatByClient, isPublic: net.isPublic,
      countdown: net.countdown, atTable: !!net.atTable });
    if (net.atTable && !net.started) renderWaiting(net.seats, net.mySeat, true);
    else renderLobby(net.seats, net.mySeat, true);
    if (net.announcer) net.announcer.update();
  }
  function maybeAutoStart() {
    // No auto-start and no auto bots: the host enters the table, seats
    // bots manually / invites friends there, then deals when full.
    cancelCountdown();
  }
  function cancelCountdown() {
    if (net && net.countdownTimer) clearInterval(net.countdownTimer);
    if (net) { net.countdownTimer = null; net.countdown = null; }
  }

  // "Start game" in the lobby: the host enters the table right away,
  // even with empty slots. Empty slots keep their (+) menu on the table
  // (share invite link / seat a bot manually) until the cards are dealt.
  function enterTable() {
    if (!net || net.role !== 'host' || net.started) return false;
    net.atTable = true;
    broadcastLobby(); // guests follow onto the table; host renders waiting
    return true;
  }
  function emptySlotIndexes() {
    var idx = [];
    net.seats.forEach(function (s, i) { if (s.kind === 'empty') idx.push(i); });
    return idx;
  }
  function emptySlotMessage(emptyIdx) {
    return t('emptySlotsMsg', { list: emptyIdx.map(function (i) {
      return t('slotNo', { n: bn(i + 1) }); }).join(', ') });
  }
  // Deal the cards from the table: only when all four slots are filled.
  // Bots are seated ONLY manually via the (+) menu. Never auto-fill.
  function startOnlineGame() {
    if (!net || net.role !== 'host' || net.started) return false;
    if (!net.atTable) return enterTable();
    var emptyIdx = emptySlotIndexes();
    if (emptyIdx.length) {
      var msg = emptySlotMessage(emptyIdx);
      SD.toast(msg, 6500);
      renderWaiting(net.seats, net.mySeat, true, msg);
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
      isBotSeat: function (seat) {
        if (!net || !net.engine) return false;
        if (net.engine.players[seat].type === 'bot') return true;
        if (net.seats[seat] && net.seats[seat].autoBot) return true;
        // host in another app >45s on their own turn: bot covers them
        return seat === net.mySeat && hostHiddenLong();
      },
      difficultyForSeat: function () { return SD.getHostDifficulty(); },
      onUpdate: function (events) { broadcastState(events); },
      onHumanTurn: function () {}
    });
    systemChat('sys_gameStarted', '');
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
        if (state.turn !== seat) { var e1 = new Error('Not your bid turn'); e1.code = 'not_bid_turn'; throw e1; }
        E.applyBid(state, seat, action.amount);
      } else if (action.kind === 'trump') {
        if (state.bidder !== seat) { var e2 = new Error('Not your trump turn'); e2.code = 'not_trump_turn'; throw e2; }
        E.chooseTrump(state, seat, action.cardId);
      } else if (action.kind === 'play') {
        if (state.turn !== seat) { var e3 = new Error('Not your turn'); e3.code = 'not_play_turn'; throw e3; }
        events = E.playCard(state, seat, action.cardId);
      } else if (action.kind === 'seeTrump') {
        /* Only the player whose turn it is, and only when they cannot
           follow suit — the engine enforces both. The reveal event is
           broadcast so every screen shows the big trump card. */
        if (state.turn !== seat) { var e5 = new Error('Not your turn'); e5.code = 'not_play_turn'; throw e5; }
        events = E.seeTrump(state, seat);
      } else if (action.kind === 'nextHand' || action.kind === 'playAgain') {
        if (seat !== net.mySeat) { var e4 = new Error('Host only'); e4.code = 'host_only'; throw e4; }
        if (action.kind === 'nextHand') E.nextHand(state); else E.resetMatch(state);
      } else if (action.kind === 'replaceBot') {
        if (seat !== net.mySeat) return;
        var target = action.seat;
        if (net.seats[target] && !net.seats[target].connected) {
          net.seats[target].kind = 'bot';
          net.seats[target].name = botName(target);
          net.engine.players[target].type = 'bot';
          net.engine.players[target].name = botName(target);
          net.engine.players[target].connected = true;
          systemChat('sys_botSeated', botName(target));
        }
      } else return;
    } catch (err) {
      if (seat === net.mySeat) SD.toast(err.code ? t('err_' + err.code) : err.message);
      else {
        if (net.seats[seat].clientId) {
          sendTo(net.seats[seat].clientId,
            { t: 'error', message: err.message, code: err.code || null });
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
    saveHostRoom();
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
  function systemChat(key, name) {
    if (!net || net.role !== 'host') return;
    var text = t(key, { name: dispName(name || '') });
    var msg = Chat.buildMessage('system', '', text, null, true, key, name || '');
    Chat.addMessage(net.chatStore, msg);
    SD.chat.incoming(msg);
    broadcastChat(msg);
  }
  function broadcastChat(msg) {
    broadcastAll({ t: 'chatMsg', msg: msg });
  }
  function relayChat(senderId, name, text, replyToId, replyToObj) {
    var replyTo = (replyToId && net.chatStore.byId[replyToId]) ||
      (replyToObj && replyToObj.id ? replyToObj : null);
    var msg = Chat.buildMessage(senderId, name, text, replyTo, false);
    if (!msg.text) return;
    Chat.addMessage(net.chatStore, msg);
    SD.chat.incoming(msg);
    broadcastChat(msg);
  }
  function relayReaction(senderId, msgId, emoji) {
    var reactions = Chat.applyReaction(net.chatStore, msgId, emoji, senderId);
    if (!reactions) return;
    /* Broadcast the authoritative map and SET it everywhere (never
       toggle): the sender already showed it optimistically, and a
       toggle here used to erase the reaction on the host's screen. */
    SD.chat.setReactions(msgId, reactions);
    broadcastAll({ t: 'reaction', msgId: msgId, emoji: emoji,
                   senderId: senderId, reactions: reactions });
  }
  function hostChatSend(kind, payload) {
    if (!net || net.role !== 'host') return;
    if (kind === 'chat') {
      relayChat(net.myId, net.seats[net.mySeat].name, payload.text,
        payload.replyTo ? payload.replyTo.id : null, payload.replyTo);
    } else if (kind === 'reaction') {
      relayReaction(net.myId, payload.msgId, payload.emoji);
    }
  }

  /* ================= GUEST ================= */
  function joinRoom(code, preferredSeat, opts) {
    opts = opts || {};
    code = String(code || '').trim().toUpperCase();
    if (!code) return Promise.reject(new Error(t('roomCodeRequired')));
    SD.stopLocal();
    cleanup();
    var name = SD.myName();
    var tp = topics(code);
    /* stable identity: reopening the same invite link reclaims the
       same seat (and hand) instead of joining as a stranger */
    var myId = storageGet('localStorage', 'sd-guest-id');
    if (!myId) {
      myId = Match.randomId('sd-');
      storageSet('localStorage', 'sd-guest-id', myId);
    }
    return Match.connectBus({ clientId: myId,
      onBrokerConnect: function () {
        if (net && net.role === 'guest' && net.myId === myId) {
          sendUp({ t: 'ping' });
          if (!net.welcomed && net._hello) net._hello();
        }
      } }).then(function (bus) {
      return new Promise(function (resolve, reject) {
        net = { role: 'guest', bus: bus, myId: myId, code: code, topics: tp,
                mySeat: null, seats: emptySeats(), started: false, atTable: false,
                lastSnap: null, hostSeen: false, hostAway: false, lastHostMsg: 0,
                preferredSeat: preferredSeat == null ? null : preferredSeat,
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
          SD.toast(t(wasStarted ? 'hostLeftGame' : 'hostClosedRoom'), 5200);
        }
        bus.onMessage(function (topic, text) {
          if (!net || net.bus !== bus) return;
          if (topic === tp.presence) {
            if (!text) { // cleared presence: treat as away, never dismiss
              net.hostAway = true;
              return;
            }
            try {
              var pr = JSON.parse(text);
              if (pr && pr.hostId) {
                var wasAway = net.hostAway;
                net.hostSeen = true; // room exists, however old the beat
                net.hostAway = !!pr.away ||
                  Date.now() - (pr.ts || 0) > 30000;
                if (!pr.away && pr.ts) net.lastHostMsg = Date.now();
                if (wasAway && !net.hostAway && settled) {
                  SD.toast(t('hostBackToast'), 3000);
                }
              }
            } catch (e) {}
            return;
          }
          var msg = parseMsg(text);
          if (!msg || msg.from === myId) return; // ignore own messages
          net.lastHostMsg = Date.now();
          net.hostSeen = true;
          net.hostAway = false;
          if (msg.t === 'hostbye') {
            if (settled) hostGone();
            else fail(t('joinFailedHostClosed'));
          } else if (msg.t === 'welcome') {
            if (msg.yourId && msg.yourId !== myId) return; // for another guest
            if (net.welcomed) return; // duplicate hello answer
            net.welcomed = true;
            if (!settled) { settled = true; resolve(code); }
            if (net.helloTimer) { clearInterval(net.helloTimer); net.helloTimer = null; }
            SD.chat.reset(myId);
            (msg.chatHistory || []).forEach(function (m) { SD.chat.incoming(m); });
            SD.chat.setSendFn(guestChatSend);
            wireMusicHook();
            if (msg.music && msg.music.playing && window.SDMusic) {
              window.SDMusic.applyRemote(msg.music);
            }
            SD.chat.setVisible(true);
            SD.setActionHandler(guestAction);
            $('hostControls').classList.add('hidden');
            showLobby();
            $('lobbyStatus').textContent = t('joinedWait');
          } else if (msg.t === 'full') {
            if (!settled) fail(t('roomFull'));
          } else if (msg.t === 'lobbyAll') {
            if (!net.welcomed || !msg.seatByClient ||
                msg.seatByClient[myId] == null) return;
            net.seats = msg.seats; net.mySeat = msg.seatByClient[myId];
            net.isPublic = msg.isPublic; net.countdown = msg.countdown;
            net.atTable = !!msg.atTable;
            if (!net.started) {
              if (net.atTable) renderWaiting(msg.seats, net.mySeat, false);
              else renderLobby(msg.seats, net.mySeat, false);
            }
          } else if (msg.t === 'lobby') {
            net.seats = msg.seats; net.mySeat = msg.yourSeat;
            net.isPublic = msg.isPublic; net.countdown = msg.countdown;
            net.atTable = !!msg.atTable;
            if (!net.started) {
              if (net.atTable) renderWaiting(msg.seats, msg.yourSeat, false);
              else renderLobby(msg.seats, msg.yourSeat, false);
            }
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
            if (msg.reactions) SD.chat.setReactions(msg.msgId, msg.reactions);
            else SD.chat.reaction(msg.msgId, msg.emoji, msg.senderId);
          } else if (msg.t === 'music') {
            if (msg.music && msg.music.byId !== myId && window.SDMusic) {
              window.SDMusic.applyRemote(msg.music);
            }
          } else if (msg.t === 'error') {
            SD.toast(msg.code ? t('err_' + msg.code) : msg.message);
          }
        });
        bus.subscribe(tp.to(myId));
        bus.subscribe(tp.all);
        bus.subscribe(tp.presence);
        // hello until welcomed (host may be on a slower broker).
        // Sent on BOTH topics with the same envelope id: the host
        // dedupes, and a broken subscription on one path cannot
        // leave the guest stuck outside a live room.
        function hello() {
          var msg = envelope(net, { t: 'hello', name: name,
            seat: preferredSeat == null ? null : preferredSeat });
          bus.publish(tp.up, msg);
          bus.publish(tp.all, msg);
        }
        net._hello = hello;
        hello();
        net.helloTimer = setInterval(hello, 2000);
        net.pingTimer = setInterval(function () { sendUp({ t: 'ping' }); }, 4000);
        var awayToastShown = false;
        var lastRestartAt = 0;
        net.watchdogTimer = setInterval(function () {
          if (!net || net.bus !== bus) return;
          var now = Date.now();
          var waitLimit = opts.waitMs || JOIN_WAIT_MS;
          if (!settled) {
            if (!net.hostSeen && now - joinedAt > 15000) {
              fail(t('roomNotFound')); // no presence at all: wrong code
            } else if (net.hostSeen && now - joinedAt > waitLimit) {
              fail(t('hostNoResponse'));
            } else if (net.hostSeen && now - joinedAt > 6000) {
              // Fresh presence but no welcome = live host, broken path:
              // say so honestly and hard-restart the broker connections
              // every 20s (fresh clientIds, subscriptions replayed,
              // hello re-sent) until the join lands. Stale/away
              // presence = host really is in Messenger: wait patiently.
              var el = $('onlineStatus');
              if (el) el.textContent = t(net.hostAway
                ? 'hostAwayWaiting' : 'hostConnecting');
              if (now - lastRestartAt > 20000 && bus.restart) {
                lastRestartAt = now;
                bus.restart();
              }
            }
          } else if (net.hostSeen && now - net.lastHostMsg > 30000 &&
                     !awayToastShown) {
            awayToastShown = true; // room stays open, just tell them
            SD.toast(t('hostAwayToast'), 5200);
          } else if (now - net.lastHostMsg <= 30000) {
            awayToastShown = false;
          }
        }, 1000);
      });
    }).catch(function (err) {
      if (err && err.message === 'mqtt-lib-missing') {
        throw new Error(t('libMissing'));
      }
      if (err && err.message === 'mqtt-unreachable') {
        throw new Error(t('relayUnreachable'));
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
               replyToId: payload.replyTo ? payload.replyTo.id : null,
               replyTo: payload.replyTo || null });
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
    var text = t(seat == null ? 'inviteText' : 'inviteTextSeat');
    function copied() { SD.toast(t('inviteCopied')); }
    if (navigator.share) {
      navigator.share({ title: t('gameName'), text: text, url: link })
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
          '" aria-label="' + t('inviteToSlot') + '" title="' + t('inviteToSlot') + '">＋</button>';
        label = t('emptySlot'); sub = t('tapPlus');
      } else if (s.kind === 'bot') {
        label = esc(botName(seat)); sub = t('botSeatedSub');
        inner = isHost
          ? '<button type="button" class="bot-remove" data-clearbot="' + seat +
            '" aria-label="' + t('removeBot') + '" title="' + t('removeBotTitle') + '">✕</button>'
          : '';
      }
      else {
        label = (s.host ? '👑 ' : '') + esc(dispName(s.name)) + (seat === mySeat ? ' ' + t('you') : '');
        sub = s.connected === false ? t('offline') : (s.host ? t('host') : t('player'));
        if (seat === mySeat) inner = '<span class="drag-hint">' + t('dragSeat') + '</span>';
      }
      var clickable = s.kind === 'empty';
      return '<div class="lobby-seat' +
        (s.kind === 'empty' ? ' empty-seat' : ' filled') + (seat === mySeat ? ' me' : '') +
        (clickable ? ' clickable' : '') + '" data-pos="' + pos + '" data-seat="' + seat + '">' +
        inner + label + '<small>' + sub + '</small>' +
        '<span class="team-tag t' + team + '">' + t(team === 0 ? 'blueTeam' : 'redTeam') + '</span></div>';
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
        if (!net || net.started || net.role !== 'host') return;
        setBotSeat(seat, false);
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
    if (isHost) {
      $('lobbyStatus').textContent = t('lobbyStatusHost');
    } else {
      $('lobbyStatus').textContent = t('lobbyStatusGuest');
    }
  }



  /* Waiting table: host pressed "Start game" and is inside the table
     even with empty slots. Empty slots keep (+) share/bot menu until
     the host deals; guests wait here too and see who has arrived. */
  function renderWaiting(seats, mySeat, isHost, statusMsg) {
    var viewer = mySeat == null ? 0 : mySeat;
    SD.showScreen('game');
    var empty = freeSeatCount(seats);
    $('scoreboard').innerHTML =
      '<div class="score-chip info">' + t('roomCodeChip', { code: '<strong>' + esc(net.code) + '</strong>' }) + '</div>' +
      '<div class="score-chip info">' + esc(lobbyCountText(seats)) + '</div>';
    seats.forEach(function (s, seat) {
      var pos = POS[(seat - viewer + 4) % 4];
      var el = $('seat' + pos.charAt(0).toUpperCase() + pos.slice(1));
      var team = E.teamOf(seat);
      var inner = '', label, sub;
      if (s.kind === 'empty') {
        inner = '<button type="button" class="plus-btn" data-invite="' + seat +
          '" aria-label="' + t('inviteOrBot') + '" title="' + t('inviteOrBot') + '">＋</button>';
        label = t('emptySlot'); sub = t('tapPlus');
      } else if (s.kind === 'bot') {
        label = esc(botName(seat)); sub = t('botSeatedSub');
        inner = isHost
          ? '<button type="button" class="bot-remove" data-clearbot="' + seat +
            '" aria-label="' + t('removeBot') + '" title="' + t('removeBotTitle') + '">✕</button>'
          : '';
      } else {
        label = (s.host ? '👑 ' : '') + esc(dispName(s.name)) + (seat === mySeat ? ' ' + t('you') : '');
        sub = s.connected === false ? t('offline') : (s.host ? t('host') : t('player'));
        if (seat === mySeat) inner = '<span class="drag-hint">' + t('dragSeat') + '</span>';
      }
      el.innerHTML = '<div class="wait-seat' +
        (s.kind === 'empty' ? ' empty-seat' : ' filled') +
        (seat === mySeat ? ' me' : '') + '" data-seat="' + seat + '">' +
        inner + '<span class="wait-name">' + label + '</span>' +
        '<small>' + sub + '</small>' +
        '<span class="team-tag t' + team + '">' + t(team === 0 ? 'blueTeam' : 'redTeam') + '</span></div>';
    });
    var diff = SD.getHostDifficulty();
    var center = '<div class="wait-center">' +
      '<div class="wait-title">' + t('seatedAtTable') + '</div>' +
      '<p class="wait-note">' + (empty > 0
        ? t(isHost ? 'waitingEmptyHost' : 'waitingEmptyGuest', { n: bn(empty) })
        : t('allSlotsFull')) + '</p>';
    if (isHost) {
      center += '<div class="diff-row wait-diff" id="waitDiffRow">' +
        [['easy', t('easy')], ['medium', t('medium')], ['hard', t('hard')]].map(function (d) {
          return '<button type="button" class="diff-btn' + (diff === d[0] ? ' selected' : '') +
            '" data-diff="' + d[0] + '">' + d[1] + '</button>';
        }).join('') + '</div>' +
        '<button type="button" id="dealBtn" class="btn primary big">' + t('dealStart') + '</button>';
    } else {
      center += '<p class="wait-note">' + t('hostWillDeal') + '</p>';
    }
    center += '<button type="button" id="waitShareBtn" class="btn small">' + t('shareJoinLink') + '</button></div>';
    $('centerArea').innerHTML = center;
    $('actionBar').innerHTML = '<span class="wait-status">' +
      esc(statusMsg || (isHost
        ? (empty > 0 ? emptySlotMessage(emptySlotIndexes()) : t('allHereDeal'))
        : t('waitingAtTable'))) + '</span>';
    $('handArea').innerHTML = '';
    // wire controls
    document.querySelectorAll('#gameScreen [data-invite]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        showSlotMenu(Number(btn.dataset.invite));
      });
    });
    document.querySelectorAll('#gameScreen [data-clearbot]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        if (!net || net.started || net.role !== 'host') return;
        setBotSeat(Number(btn.dataset.clearbot), false);
      });
    });
    var dealBtn = $('dealBtn');
    if (dealBtn) dealBtn.addEventListener('click', startOnlineGame);
    var shareBtn = $('waitShareBtn');
    if (shareBtn) shareBtn.addEventListener('click', function () { shareInvite(null); });
    var diffRow = $('waitDiffRow');
    if (diffRow) diffRow.addEventListener('click', function (ev) {
      var btn = ev.target.closest('.diff-btn');
      if (!btn) return;
      SD.setHostDifficulty(btn.dataset.diff);
      diffRow.querySelectorAll('.diff-btn').forEach(function (b) {
        b.classList.toggle('selected', b === btn);
      });
    });
    wireWaitDrag(mySeat);
  }
  function wireWaitDrag(mySeat) {
    var me = document.querySelector('#gameScreen .wait-seat.me');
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
      me.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(1.06)';
      var target = waitEmptySeatAt(ev.clientX, ev.clientY);
      document.querySelectorAll('#gameScreen .wait-seat').forEach(function (el) {
        el.classList.toggle('drop-target', !!target && el === target);
      });
    });
    function endDrag(ev, cancelled) {
      if (!drag) return;
      var moved = drag.moved;
      drag = null;
      me.classList.remove('dragging');
      me.style.transform = '';
      document.querySelectorAll('#gameScreen .drop-target').forEach(function (el) {
        el.classList.remove('drop-target');
      });
      if (!cancelled && moved) {
        var target = waitEmptySeatAt(ev.clientX, ev.clientY);
        if (target) requestSeatMove(Number(target.dataset.seat));
      }
    }
    me.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    me.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
  }
  function waitEmptySeatAt(x, y) {
    var found = null;
    document.querySelectorAll('#gameScreen .wait-seat.empty-seat').forEach(function (el) {
      var r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) found = el;
    });
    return found;
  }

  /* (+) menu: Set a bot, or share invite link for that slot */
  var slotMenuSeat = null;
  function showSlotMenu(seat) {
    slotMenuSeat = seat;
    var isHost = !!(net && net.role === 'host');
    $('slotMenuTitle').textContent = t(isHost ? 'slotTitleHost' : 'slotTitleGuest');
    $('slotBotBtn').classList.toggle('hidden', !isHost);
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
    if (seat == null || !net || net.started || net.role !== 'host') return;
    setBotSeat(seat, true);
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
  $('startOnlineBtn').addEventListener('click', enterTable);
  $('copyLinkBtn').addEventListener('click', function () { shareInvite(null); });
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  /* ================= QUICK MATCH ================= */
  var quickStatusKey = null;
  function setQuickSearching(on, text, key) {
    searching = on;
    $('quickMatchBtn').disabled = on;
    $('quickCancelRow').style.display = on ? 'flex' : 'none';
    if (key !== undefined) quickStatusKey = key;
    if (text != null) $('quickStatus').textContent = text;
  }
  function setQuickKey(on, key) { setQuickSearching(on, key ? t(key) : '', key); }
  $('quickCancelBtn').addEventListener('click', function () {
    setQuickKey(false, 'quickCancelled');
  });
  $('quickMatchBtn').addEventListener('click', function () {
    SD.myName();
    setQuickKey(true, 'searchingPlayers');
    var tried = [];
    function tryCandidates(candidates) {
      if (!searching) return Promise.reject(new Error('cancelled'));
      if (!candidates.length) {
        setQuickKey(true, 'noRoomCreating');
        return createRoom(true).then(function () { setQuickKey(false, null); });
      }
      var room = candidates[0];
      tried.push(room.code);
      setQuickKey(true, 'roomFoundJoining');
      return joinRoom(room.code, null, { waitMs: 20000 }).then(function () {
        setQuickKey(false, null);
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
        setQuickKey(true, 'matchServerDown');
        createRoom(true).then(function () {
          setQuickKey(false, null);
          SD.toast(t('matchDownToast'), 5600);
        }).catch(function (e2) {
          setQuickSearching(false, e2.message);
        });
      });
  });

  /* ================= private room buttons ================= */
  $('createRoomBtn').addEventListener('click', function () {
    onlineStatusKey = 'creatingRoom'; $('onlineStatus').textContent = t('creatingRoom');
    createRoom(false).then(function () {
      $('onlineStatus').textContent = '';
    }).catch(function (err) { $('onlineStatus').textContent = err.message; });
  });
  $('joinRoomBtn').addEventListener('click', function () {
    onlineStatusKey = 'joiningRoom'; $('onlineStatus').textContent = t('joiningRoom');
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
    onlineStatusKey = pendingInviteSeat != null ? 'inviteReceivedSeat' : 'inviteReceived';
    $('onlineStatus').textContent = t(onlineStatusKey);

  }

  /* Reload / tab-kill restore: same code, same seats, same game.
     Guests who were waiting (hello retrying) join as soon as the
     restored host is back; absent players' seats are bot-covered
     after AUTOBOT_MS and reclaimable via the same link. */
  function resumeHostRoom(saved) {
    var tp = topics(saved.code);
    var name = saved.seats[saved.mySeat].name;
    return Match.connectBus({
      clientId: saved.myId,
      will: { topic: tp.presence, payload: JSON.stringify({
        hostId: saved.myId, name: name, started: !!saved.started,
        away: true, ts: 0 }) },
      onBrokerConnect: function () {
        if (net && net.role === 'host' && net.code === saved.code) {
          publishPresence();
          if (net.announcer) net.announcer.update();
        }
      }
    }).then(function (bus) {
      SD.stopLocal();
      net = {
        role: 'host', bus: bus, myId: saved.myId, code: saved.code,
        topics: tp, isPublic: !!saved.isPublic, seats: saved.seats,
        engine: saved.engine || null, driver: null,
        started: !!saved.started, atTable: !!saved.atTable,
        mySeat: saved.mySeat, chatStore: Chat.createStore(),
        announcer: null, music: saved.music || null,
        countdown: null, countdownTimer: null,
        heartbeatTimer: null, watchdogTimer: null
      };
      var now = Date.now();
      net.seats.forEach(function (s2, seat) {
        if (s2.host) { s2.connected = true; s2.lastSeen = now; }
        else if (s2.kind === 'human') {
          s2.connected = false; s2.autoBot = false; s2.lastSeen = now;
        }
        if (net.engine) net.engine.players[seat].connected = true;
      });
      (saved.chat || []).forEach(function (m) {
        Chat.addMessage(net.chatStore, m);
      });
      bus.onMessage(function (topic, text) {
        if (!net || net.bus !== bus ||
            (topic !== tp.up && topic !== tp.all)) return;
        var msg = parseMsg(text);
        if (!msg || msg.from === saved.myId) return;
        onGuestMessage(msg.from, msg);
      });
      bus.subscribe(tp.up);
      bus.subscribe(tp.all); // second hello path (dedupe by mid)
      publishPresence();
      net.heartbeatTimer = setInterval(hostHeartbeat, 5000);
      net.watchdogTimer = setInterval(hostWatchdog, 3000);
      SD.chat.reset(saved.myId);
      (saved.chat || []).forEach(function (m) { SD.chat.incoming(m); });
      SD.chat.setSendFn(hostChatSend);
      wireMusicHook();
      SD.chat.setVisible(true);
      SD.setActionHandler(hostAction);
      $('hostControls').classList.remove('hidden');
      if (net.started && net.engine) {
        net.driver = SD.createDriver({
          getState: function () { return net && net.engine; },
          isBotSeat: function (seat) {
            if (!net || !net.engine) return false;
            if (net.engine.players[seat].type === 'bot') return true;
            if (net.seats[seat] && net.seats[seat].autoBot) return true;
            return seat === net.mySeat && hostHiddenLong();
          },
          difficultyForSeat: function () { return SD.getHostDifficulty(); },
          onUpdate: function (events) { broadcastState(events); },
          onHumanTurn: function () {}
        });
        SD.showScreen('game');
        broadcastState([]);
        net.driver.poke();
      } else if (net.atTable) {
        broadcastLobby();
      } else {
        showLobby();
        broadcastLobby();
      }
      if (net.isPublic && !net.started) {
        net.announcer = Match.announceRoom(saved.code, name, function () {
          return net && !net.started ? freeSeatCount(net.seats) : 0;
        }, bus);
      }
      SD.toast(t('roomRestored'), 5200);
      saveHostRoom();
    }).catch(function () { /* stay on home; saved room kept for retry */ });
  }
  (function maybeResume() {
    if (roomParam) return; // joining someone else's room via link
    var raw = storageGet('sessionStorage', 'sd-host-room') ||
              storageGet('localStorage', 'sd-host-room');
    if (!raw) return;
    try {
      var saved = JSON.parse(raw);
      if (saved && saved.code && saved.myId && saved.seats &&
          Date.now() - (saved.ts || 0) < 1800000) {
        resumeHostRoom(saved);
      } else {
        storageSet('sessionStorage', 'sd-host-room', null);
        storageSet('localStorage', 'sd-host-room', null);
      }
    } catch (e) {}
  })();

  window.SDOnline = {
    inviteLink: inviteLink, parseInviteParams: parseInviteParams, pickSeat: pickSeat,
    leaveRoom: leaveRoom, startOnlineGame: startOnlineGame, enterTable: enterTable,
    _hostWatchdog: hostWatchdog, _onForeground: onForeground,
    AUTOBOT_MS: AUTOBOT_MS, JOIN_WAIT_MS: JOIN_WAIT_MS,
    _net: function () { return net; },
    rerender: function () {
      if (quickStatusKey) $('quickStatus').textContent = t(quickStatusKey);
      if (onlineStatusKey && $('onlineStatus').textContent) {
        $('onlineStatus').textContent = t(onlineStatusKey);
      }
      if (!net) return;
      if (!net.started && !net.atTable) {
        renderLobby(net.seats, net.mySeat, net.role === 'host');
      } else if (!net.started && net.atTable) {
        renderWaiting(net.seats, net.mySeat, net.role === 'host');
      } else if (net.role === 'guest' && net.lastSnap) {
        SD.render(net.lastSnap, { canAdvance: false,
          viewerTeam: E.teamOf(net.lastSnap.viewerSeat) });
      } else if (net.role === 'host' && net.engine) {
        broadcastState([]);
      }
    }
  };
})();
