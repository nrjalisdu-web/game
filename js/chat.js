/* Saater Daak — room chat store: messages, quoted replies, emoji reactions.
   Transport-agnostic (MQTT relay in online.js); pure logic unit-tested. */
(function (global) {
  'use strict';
  var counter = 0;
  function makeId(senderId) {
    return senderId + '-' + Date.now().toString(36) + '-' + (++counter).toString(36) +
      Math.random().toString(36).slice(2, 6);
  }
  function createStore() {
    return { messages: [], byId: {} };
  }
  function sanitizeText(text) {
    return String(text == null ? '' : text).trim().slice(0, 500);
  }
  function buildMessage(senderId, name, text, replyToMsg, system, sysKey, sysName) {
    return {
      /* system messages carry a language key so every player reads
         them in their own language; text is the English fallback */
      sysKey: sysKey || null,
      sysName: sysName ? String(sysName).slice(0, 20) : null,
      id: makeId(senderId),
      senderId: senderId,
      name: String(name || '').slice(0, 20),
      text: sanitizeText(text),
      ts: Date.now(),
      system: !!system,
      replyTo: replyToMsg ? {
        id: replyToMsg.id,
        name: replyToMsg.name,
        text: String(replyToMsg.text || '').slice(0, 120)
      } : null,
      reactions: {}
    };
  }
  // Returns true if the message was new (dedupe by id).
  function addMessage(store, msg) {
    if (!msg || !msg.id || store.byId[msg.id]) return false;
    if (!msg.system && !sanitizeText(msg.text)) return false;
    // Store a copy, never the caller's object: the host's authoritative
    // store and its UI store must not share one message (a reaction
    // applied to both used to toggle itself back off and disappear).
    msg = Object.assign({}, msg, {
      sysKey: typeof msg.sysKey === 'string' ? msg.sysKey.slice(0, 40) : null,
      sysName: msg.sysName ? String(msg.sysName).slice(0, 20) : null,
      text: sanitizeText(msg.text),
      name: String(msg.name || '').slice(0, 20),
      replyTo: msg.replyTo ? Object.assign({}, msg.replyTo) : null
    });
    // Deep-copy reactions: the host keeps an authoritative store AND a UI
    // store; sharing one object made a reaction toggle itself back off.
    var reactions = {};
    if (msg.reactions && typeof msg.reactions === 'object') {
      Object.keys(msg.reactions).forEach(function (emoji) {
        if (Array.isArray(msg.reactions[emoji])) {
          reactions[emoji] = msg.reactions[emoji].slice();
        }
      });
    }
    msg.reactions = reactions;
    store.messages.push(msg);
    store.byId[msg.id] = msg;
    if (store.messages.length > 300) {
      var removed = store.messages.splice(0, store.messages.length - 300);
      removed.forEach(function (m) { delete store.byId[m.id]; });
    }
    return true;
  }
  // Toggle one sender's reaction. Returns the updated reactions map or null.
  function applyReaction(store, msgId, emoji, senderId) {
    var msg = store.byId[msgId];
    if (!msg || !emoji || !senderId) return null;
    emoji = String(emoji).slice(0, 16);
    if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
    var list = msg.reactions[emoji];
    var i = list.indexOf(senderId);
    if (i === -1) list.push(senderId); else list.splice(i, 1);
    if (!list.length) delete msg.reactions[emoji];
    return msg.reactions;
  }
  // Set the authoritative reactions map (host broadcast). Idempotent:
  // receiving it twice, or after an optimistic local toggle, is safe.
  function setReactions(store, msgId, reactions) {
    var msg = store.byId[msgId];
    if (!msg || !reactions || typeof reactions !== 'object') return null;
    var clean = {};
    Object.keys(reactions).forEach(function (emoji) {
      var list = reactions[emoji];
      if (!Array.isArray(list)) return;
      var senders = list.map(String).filter(function (id, i) {
        return id && list.indexOf(id) === i;
      });
      if (senders.length) clean[String(emoji).slice(0, 16)] = senders;
    });
    msg.reactions = clean;
    return msg.reactions;
  }
  function reactionSummary(msg) {
    return Object.keys(msg.reactions || {}).map(function (emoji) {
      return { emoji: emoji, count: msg.reactions[emoji].length,
               senders: msg.reactions[emoji].slice() };
    });
  }

  var api = {
    createStore: createStore, buildMessage: buildMessage,
    addMessage: addMessage, applyReaction: applyReaction, setReactions: setReactions,
    reactionSummary: reactionSummary, sanitizeText: sanitizeText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaakChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
