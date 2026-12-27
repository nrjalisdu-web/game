/* সাতের ডাক — quick-match room discovery over public MQTT brokers.
   ONLY room announcements travel over MQTT (code, host name, free seats,
   timestamps). Cards/hands NEVER go over MQTT — gameplay is PeerJS direct. */
(function (global) {
  'use strict';
  var TOPIC_PREFIX = 'saaterdaak/v1/rooms/';
  var BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];
  var MAX_AGE_MS = 30000;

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

  /* ----- MQTT transport ----- */
  function connectMqtt(extraOpts) {
    return new Promise(function (resolve, reject) {
      if (typeof global.mqtt === 'undefined') {
        reject(new Error('mqtt-lib-missing'));
        return;
      }
      var idx = 0;
      function attempt() {
        if (idx >= BROKERS.length) { reject(new Error('mqtt-unreachable')); return; }
        var url = BROKERS[idx++];
        var settled = false;
        var client;
        try {
          client = global.mqtt.connect(url, Object.assign({
            clientId: 'sd-' + Math.random().toString(36).slice(2, 12),
            connectTimeout: 6000,
            reconnectPeriod: 0,
            clean: true
          }, extraOpts || {}));
        } catch (e) { attempt(); return; }
        var timer = setTimeout(function () {
          if (!settled) { settled = true; try { client.end(true); } catch (e) {} attempt(); }
        }, 7000);
        client.once('connect', function () {
          if (!settled) { settled = true; clearTimeout(timer); resolve(client); }
        });
        client.once('error', function () {
          if (!settled) { settled = true; clearTimeout(timer); try { client.end(true); } catch (e) {} attempt(); }
        });
      }
      attempt();
    });
  }

  // Search: collect announcements briefly, return ordered candidates.
  function searchRooms(waitMs, excludeCodes) {
    return connectMqtt().then(function (client) {
      return new Promise(function (resolve) {
        var found = {};
        var done = false;
        function finish() {
          if (done) return; done = true;
          try { client.end(true); } catch (e) {}
          resolve(candidateRooms(Object.values(found), Date.now(), excludeCodes));
        }
        client.subscribe(TOPIC_PREFIX + '+', { qos: 1 }, function (err) {
          if (err) finish();
        });
        client.on('message', function (topic, payload) {
          var a = parseAnnouncement(topic, payload.toString());
          if (a) found[a.code] = a;
          else {
            var code = topic.slice(TOPIC_PREFIX.length);
            delete found[code];
          }
        });
        client.on('error', finish);
        setTimeout(finish, waitMs || 2800);
      });
    });
  }

  // Announce a public room (host side). Returns a handle with update/stop.
  function announceRoom(code, hostName, getFreeSeats) {
    var topic = TOPIC_PREFIX + code;
    var created = Date.now();
    var handle = { client: null, stopped: false, timer: null,
      update: function () {}, stop: function () {} };
    // last-will clears the retained announcement if the host tab dies
    connectMqtt({ will: { topic: topic, payload: '', retain: true, qos: 1 },
                  reconnectPeriod: 5000 })
      .then(function (client) {
        if (handle.stopped) { try { client.end(true); } catch (e) {} return; }
        handle.client = client;
        function publish() {
          if (handle.stopped) return;
          var free = getFreeSeats();
          if (free <= 0) { // full: withdraw announcement
            client.publish(topic, '', { retain: true, qos: 1 });
            return;
          }
          client.publish(topic, JSON.stringify({
            code: code, host: hostName, free: free,
            created: created, ts: Date.now()
          }), { retain: true, qos: 1 });
        }
        handle.update = publish;
        publish();
        handle.timer = setInterval(publish, 10000); // heartbeat
        client.on('connect', publish); // re-announce after reconnect
      })
      .catch(function () { /* discovery unavailable; room still works by link */ });
    handle.stop = function () {
      handle.stopped = true;
      if (handle.timer) clearInterval(handle.timer);
      if (handle.client) {
        try {
          handle.client.publish(topic, '', { retain: true, qos: 1 }, function () {
            try { handle.client.end(true); } catch (e) {}
          });
        } catch (e) { try { handle.client.end(true); } catch (e2) {} }
      }
    };
    return handle;
  }

  var api = {
    TOPIC_PREFIX: TOPIC_PREFIX, BROKERS: BROKERS, MAX_AGE_MS: MAX_AGE_MS,
    parseAnnouncement: parseAnnouncement, candidateRooms: candidateRooms,
    pickRoom: pickRoom, searchRooms: searchRooms, announceRoom: announceRoom
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaakMatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
