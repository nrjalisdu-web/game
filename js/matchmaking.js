/* Saater Daak — MQTT-over-WSS relay transport + quick-match discovery.
   No direct peer-to-peer connection is ever made: every message travels
   browser -> public MQTT broker -> browser, so mobile networks / CGNAT
   cannot block joining a room (the old PeerJS/WebRTC transport failed
   exactly there).

   The bus connects to ALL public brokers at once and publishes to each;
   incoming duplicates (same envelope id / same payload) are dropped.
   That way host and guest always meet even if one broker is unreachable
   from one side. */
(function (global) {
  'use strict';
  var TOPIC_PREFIX = 'saaterdaak/v2/rooms/';
  var BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
    // port 443: passes networks that block the uncommon broker ports,
    // so host and guest are far more likely to share a live broker
    'wss://mqtt.eclipseprojects.io:443/mqtt'
  ];
  var MAX_AGE_MS = 180000; // host may be in Messenger: announcement stays valid 3 min

  function randomId(prefix) {
    var s = '';
    var buf = new Uint32Array(4);
    if (global.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
    else for (var i = 0; i < 4; i++) buf[i] = Math.random() * 1e9;
    for (var j = 0; j < 4; j++) s += buf[j].toString(36);
    return (prefix || 'sd-') + s;
  }

  /* ----- duplicate filter (unit-tested) ----- */
  function createDeduper(windowMs) {
    var seen = {};
    var limit = windowMs || 20000;
    return function isDuplicate(key, now) {
      now = now || Date.now();
      if (seen[key] && now - seen[key] < limit) return true;
      seen[key] = now;
      // opportunistic cleanup so the map cannot grow forever
      var keys = Object.keys(seen);
      if (keys.length > 400) {
        keys.forEach(function (k) { if (now - seen[k] >= limit) delete seen[k]; });
      }
      return false;
    };
  }

  /* ----- pure selection logic (unit-tested) ----- */
  function parseAnnouncement(topic, payloadText) {
    try {
      if (!payloadText) return null; // cleared retained message
      var a = JSON.parse(payloadText);
      if (!a || typeof a.code !== 'string' || !a.code) return null;
      if (topic !== TOPIC_PREFIX + a.code) return null;
      return {
        code: a.code,
        host: String(a.host || ''),
        free: Number(a.free) || 0,
        created: Number(a.created) || 0,
        ts: Number(a.ts) || 0
      };
    } catch (e) { return null; }
  }
  // Candidate rooms, best first: oldest announcement with a free seat wins,
  // so waiting rooms fill up before new ones are created.
  function candidateRooms(announcements, now, excludeCodes) {
    var exclude = {};
    (excludeCodes || []).forEach(function (c) { exclude[c] = true; });
    return announcements.filter(function (a) {
      return a && a.free > 0 && !exclude[a.code] &&
        now - a.ts <= MAX_AGE_MS && a.ts <= now + 5000;
    }).sort(function (x, y) { return x.created - y.created; });
  }
  function pickRoom(announcements, now, excludeCodes) {
    var list = candidateRooms(announcements, now, excludeCodes);
    return list.length ? list[0] : null;
  }

  /* ----- multi-broker MQTT bus -----
     opts: { clientId, will: {topic, payload}, onBrokerConnect(bus) }
     Resolves as soon as ONE broker connects; the rest join in the
     background (onBrokerConnect fires for each, incl. reconnects, so the
     caller can re-publish retained presence/announcements). Rejects only
     if no broker connects within the timeout. */
  function connectBus(opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      if (typeof global.mqtt === 'undefined') {
        reject(new Error('mqtt-lib-missing'));
        return;
      }
      var clientId = opts.clientId || randomId('sd-');
      var dedupe = createDeduper(20000);
      var subs = {};           // topic -> true
      var handlers = [];       // message handlers (topic, payloadText)
      var clients = [];
      var resolved = false;
      var closed = false;

      var bus = {
        clientId: clientId,
        connectedCount: function () {
          return clients.filter(function (c) { return c.connected; }).length;
        },
        subscribe: function (topic) {
          subs[topic] = true;
          clients.forEach(function (c) {
            if (c.connected) { try { c.subscribe(topic, { qos: 1 }); } catch (e) {} }
          });
        },
        publish: function (topic, payload, pubOpts) {
          var text = typeof payload === 'string' ? payload : JSON.stringify(payload);
          var o = { qos: 1, retain: !!(pubOpts && pubOpts.retain) };
          var sent = 0;
          clients.forEach(function (c) {
            if (c.connected) { try { c.publish(topic, text, o); sent++; } catch (e) {} }
          });
          return sent;
        },
        onMessage: function (fn) { handlers.push(fn); },
        // nudge disconnected broker clients to reconnect right now
        // (called when the tab/app comes back to the foreground)
        kick: function () {
          clients.forEach(function (c) {
            if (!c.connected) { try { c.reconnect(); } catch (e) {} }
          });
        },
        // hard restart every broker connection (fresh clientIds).
        // Heals the stuck state where retained presence is visible
        // but the live path to the host is dead: subscriptions are
        // replayed and onBrokerConnect fires again on each broker.
        restart: function () {
          if (closed) return;
          var old = clients;
          clients = [];
          old.forEach(function (c) { try { c.end(true); } catch (e) {} });
          BROKERS.forEach(function (url, i) { makeClient(url, i); });
        },
        close: function () {
          closed = true;
          clients.forEach(function (c) { try { c.end(true); } catch (e) {} });
          clients = [];
        }
      };

      function deliver(topic, payloadText) {
        // envelope id when present, else exact payload — either way the
        // same message arriving via 3 brokers is handled once
        var key = topic + '|' + payloadText;
        try {
          var parsed = JSON.parse(payloadText);
          if (parsed && parsed.mid) key = 'mid|' + parsed.mid;
        } catch (e) {}
        if (dedupe(key)) return;
        handlers.slice().forEach(function (fn) {
          try { fn(topic, payloadText); } catch (e) {}
        });
      }

      var timer = setTimeout(function () {
        if (!resolved) {
          closed = true;
          clients.forEach(function (c) { try { c.end(true); } catch (e) {} });
          reject(new Error('mqtt-unreachable'));
        }
      }, opts.timeoutMs || 9000);

      function makeClient(url, i) {
        var client;
        try {
          var connectOpts = {
            // Unique per broker AND per connection attempt. The logical
            // sender id travels inside every envelope, not in the MQTT
            // clientId. A stable clientId + persistent session caused
            // takeover ping-pong (same guest id alive in two tabs /
            // webviews) and stale broker sessions swallowing messages,
            // which left joiners stuck on "host is away" forever.
            // Recovery does not need broker queueing: hello/ping retry
            // and the host re-broadcasts state on return.
            clientId: clientId + '-' + i + '-' +
              Math.random().toString(36).slice(2, 8),
            connectTimeout: 7000,
            reconnectPeriod: 3000,
            clean: true,
            // long keepalive: background tabs get their timers throttled
            // to ~1/min, so a 30s keepalive made brokers drop the host
            // (firing the will) just for switching to Messenger
            keepalive: 120
          };
          if (opts.will) {
            connectOpts.will = {
              topic: opts.will.topic, payload: opts.will.payload || '',
              retain: true, qos: 1
            };
          }
          client = global.mqtt.connect(url, connectOpts);
        } catch (e) { return; }
        clients.push(client);
        client.on('connect', function () {
          if (closed) { try { client.end(true); } catch (e) {} return; }
          Object.keys(subs).forEach(function (topic) {
            try { client.subscribe(topic, { qos: 1 }); } catch (e) {}
          });
          if (!resolved) { resolved = true; clearTimeout(timer); resolve(bus); }
          if (opts.onBrokerConnect) {
            try { opts.onBrokerConnect(bus); } catch (e) {}
          }
        });
        client.on('message', function (topic, payload) {
          deliver(topic, payload.toString());
        });
        client.on('error', function () { /* reconnectPeriod retries */ });
      }
      BROKERS.forEach(function (url, i) { makeClient(url, i); });
      if (!clients.length) { clearTimeout(timer); reject(new Error('mqtt-unreachable')); }
    });
  }

  // Search: collect announcements briefly, return ordered candidates.
  function searchRooms(waitMs, excludeCodes) {
    return connectBus({ timeoutMs: 8000 }).then(function (bus) {
      return new Promise(function (resolve) {
        var found = {};
        var done = false;
        function finish() {
          if (done) return; done = true;
          bus.close();
          resolve(candidateRooms(Object.values(found), Date.now(), excludeCodes));
        }
        bus.onMessage(function (topic, text) {
          var a = parseAnnouncement(topic, text);
          if (a) {
            if (!found[a.code] || a.ts > found[a.code].ts) found[a.code] = a;
          } else if (topic.indexOf(TOPIC_PREFIX) === 0) {
            delete found[topic.slice(TOPIC_PREFIX.length)];
          }
        });
        bus.subscribe(TOPIC_PREFIX + '+');
        setTimeout(finish, waitMs || 2800);
      });
    });
  }

  // Announce a public room (host side). Returns a handle with update/stop.
  // Shares the host's room bus when one is passed, so announcements and
  // gameplay ride the same broker connections.
  function announceRoom(code, hostName, getFreeSeats, sharedBus) {
    var topic = TOPIC_PREFIX + code;
    var created = Date.now();
    var handle = { bus: null, ownBus: false, stopped: false, timer: null,
      update: function () {}, stop: function () {} };
    function start(bus) {
      if (handle.stopped) { if (handle.ownBus) bus.close(); return; }
      handle.bus = bus;
      function publish() {
        if (handle.stopped) return;
        var free = getFreeSeats();
        if (free <= 0) { // full: withdraw announcement
          bus.publish(topic, '', { retain: true });
          return;
        }
        bus.publish(topic, JSON.stringify({
          code: code, host: hostName, free: free,
          created: created, ts: Date.now()
        }), { retain: true });
      }
      handle.update = publish;
      publish();
      handle.timer = setInterval(publish, 10000); // heartbeat
    }
    if (sharedBus) {
      start(sharedBus);
    } else {
      handle.ownBus = true;
      connectBus({
        will: { topic: topic, payload: '' },
        onBrokerConnect: function () { handle.update(); }
      }).then(start)
        .catch(function () { /* discovery unavailable; room still works by link */ });
    }
    handle.stop = function () {
      handle.stopped = true;
      if (handle.timer) clearInterval(handle.timer);
      if (handle.bus) {
        handle.bus.publish(topic, '', { retain: true });
        if (handle.ownBus) {
          var bus = handle.bus;
          setTimeout(function () { bus.close(); }, 250);
        }
      }
    };
    return handle;
  }

  var api = {
    TOPIC_PREFIX: TOPIC_PREFIX, BROKERS: BROKERS, MAX_AGE_MS: MAX_AGE_MS,
    randomId: randomId, createDeduper: createDeduper,
    parseAnnouncement: parseAnnouncement, candidateRooms: candidateRooms,
    pickRoom: pickRoom, searchRooms: searchRooms, announceRoom: announceRoom,
    connectBus: connectBus
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaakMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
