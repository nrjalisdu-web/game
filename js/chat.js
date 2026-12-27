/* সাতের ডাক — room chat store: messages, quoted replies, emoji reactions.
   Transport-agnostic (PeerJS relay in online.js); pure logic unit-tested. */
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
  function buildMessage(senderId, name, text, replyToMsg, system) {
    return {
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
    msg.text = sanitizeText(msg.text);
    msg.name = String(msg.name || '').slice(0, 20);
    if (!msg.reactions || typeof msg.reactions !== 'object') msg.reactions = {};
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
    emoji = String(emoji).slice(0, 8);
    if (!msg.reactions[emoji]) msg.reactions[emoji] = [];
    var list = msg.reactions[emoji];
    var i = list.indexOf(senderId);
    if (i === -1) list.push(senderId); else list.splice(i, 1);
    if (!list.length) delete msg.reactions[emoji];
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
    addMessage: addMessage, applyReaction: applyReaction,
    reactionSummary: reactionSummary, sanitizeText: sanitizeText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaakChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
