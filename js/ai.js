/* Saater Daak — AI decision engine: easy / medium / hard.
   Medium = engine's sensible bot. Easy makes mistakes. Hard counts cards,
   evaluates every legal play with a trick lookahead, and plays partner-aware. */
(function (global) {
  'use strict';
  var E = (typeof module !== 'undefined' && module.exports)
    ? require('./engine.js') : global.SaaterDaak;

  function rand(state) { // deterministic-ish, uses Math.random for variety
    return Math.random();
  }
  function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  /* ---------- bidding ---------- */
  function bid(state, seat, difficulty) {
    var legal = E.legalBids(state, seat);
    if (!legal.length) return 0;
    var medium = E.botBid(state, seat);
    if (difficulty === 'easy') {
      // loose: sometimes bids with a weak hand, sometimes passes a good one
      var r = rand(state);
      var bids = legal.filter(function (b) { return b > 0; });
      if (E.dealerForced(state)) return pick(bids.slice(0, 2));
      if (r < 0.12 && bids.length) return pick(bids.slice(0, Math.min(2, bids.length)));
      if (r < 0.32) return 0;
      return medium;
    }
    if (difficulty === 'hard') {
      var willing = E.botWillingBid(state.hands[seat]);
      var min = state.currentBid ? state.currentBid.amount + 1 : 7;
      // partner already leading the bid: don't outbid partner unless very strong
      if (state.currentBid && state.currentBid.seat === E.partnerOf(seat) && willing < 10) return 0;
      if (willing >= min) return Math.min(willing, Math.max(min, willing === 10 ? 10 : min));
      if (E.dealerForced(state)) return 7;
      return 0;
    }
    return medium;
  }

  function trumpCard(state, seat, difficulty) {
    if (difficulty === 'easy' && Math.random() < 0.4) {
      return pick(state.hands[seat]).id; // may pick a poor trump suit
    }
    return E.botTrumpCard(state, seat);
  }

  /* ---------- hard play: card counting + lookahead ---------- */
  function seenCards(state, seat) {
    var seen = {};
    state.playedCards.forEach(function (p) { seen[p.card.id] = true; });
    state.hands[seat].forEach(function (c) { seen[c.id] = true; });
    return seen;
  }
  function outstanding(state, seat, suit, minRank) {
    var seen = seenCards(state, seat);
    var n = 0;
    for (var r = minRank; r <= 14; r++) if (!seen[suit + r]) n++;
    return n;
  }
  function isTrump(state, card) {
    return state.trumpRevealed && card.suit === state.trumpSuit;
  }
  function cardValue(state, seat, card) {
    // how precious is keeping this card?
    var v = card.rank;
    if (isTrump(state, card)) v += 16;
    if (card.rank === 14) v += 6;
    if (card.rank === 13 && outstanding(state, seat, card.suit, 14) === 0) v += 5;
    return v;
  }

  function hardPlay(state, seat) {
    E.ensureTurnReady(state, []);
    var legal = E.legalCards(state, seat).slice();
    if (!legal.length) return null;
    var hand = state.hands[seat];
    var trick = state.currentTrick;
    var partner = E.partnerOf(seat);
    var solo = state.bid === 10;
    var myTeamBidder = state.bidder != null && E.teamOf(state.bidder) === E.teamOf(seat);
    var tricksLeft = 13 - state.tricksPlayed;

    function lowest(cards) {
      return cards.slice().sort(function (a, b) { return cardValue(state, seat, a) - cardValue(state, seat, b); })[0];
    }
    function highest(cards) {
      return cards.slice().sort(function (a, b) { return b.rank - a.rank; })[0];
    }

    if (trick.length === 0) {
      // --- leading ---
      var trumps = legal.filter(function (c) { return isTrump(state, c); });
      var oppTrumpsOut = state.trumpRevealed
        ? outstanding(state, seat, state.trumpSuit, 2) - 0 : 0;
      // bidder team, trump revealed, we hold trump strength: draw opponents' trumps
      if (myTeamBidder && state.trumpRevealed && trumps.length >= 2 && oppTrumpsOut > 0 &&
          tricksLeft > 3) {
        return highest(trumps).id;
      }
      // cash sure winners (ace, or king with ace gone) in side suits
      var sure = legal.filter(function (c) {
        return !isTrump(state, c) &&
          (c.rank === 14 || (c.rank === 13 && outstanding(state, seat, c.suit, 14) === 0));
      });
      if (sure.length) return highest(sure).id;
      // partner is bidder and trump hidden: lead low so partner can win cheap / reveal on own terms
      var side = legal.filter(function (c) { return !isTrump(state, c); });
      var pool = side.length ? side : legal;
      // lead from longest side suit, mid-low card
      var counts = {};
      hand.forEach(function (c) { counts[c.suit] = (counts[c.suit] || 0) + 1; });
      pool.sort(function (a, b) {
        return (counts[b.suit] - counts[a.suit]) || (a.rank - b.rank);
      });
      var longSuit = pool[0].suit;
      var inLong = pool.filter(function (c) { return c.suit === longSuit; });
      return (inLong.length > 2 ? inLong[1] : inLong[0]).id;
    }

    // --- following: score every legal card with a lookahead ---
    var winnerNow = E.trickWinner(state, trick);
    var partnerWinning = !solo && winnerNow === partner;
    var lastToPlay = trick.length === E.activeSeats(state).length - 1;
    var best = null, bestScore = -Infinity;
    legal.forEach(function (card) {
      var trial = trick.concat([{ seat: seat, card: card }]);
      var winsNow = E.trickWinner(state, trial) === seat;
      var score = 0;
      // cost of spending the card
      score -= cardValue(state, seat, card) * 0.55;
      if (partnerWinning) {
        // never waste a winner over partner; shed the most useless card,
        // prefer discarding from a short side suit
        score -= winsNow ? 60 : 0;
        var suitLen = hand.filter(function (c) { return c.suit === card.suit; }).length;
        if (!isTrump(state, card)) score += (4 - suitLen) * 2;
        if (card.rank <= 5) score += 4;
      } else if (winsNow) {
        score += 34;
        if (lastToPlay) score += 14;              // guaranteed trick
        else {
          // could a later opponent overtake? discount by outstanding higher cards
          var led = trick[0].card.suit;
          var dangerSuit = isTrump(state, card) ? state.trumpSuit : led;
          var higherOut = outstanding(state, seat, dangerSuit, card.rank + 1);
          if (!isTrump(state, card) && state.trumpRevealed) {
            higherOut += outstanding(state, seat, state.trumpSuit, 2) > 0 ? 2 : 0;
          }
          score -= higherOut * 5;
          if (card.rank === 14 && !isTrump(state, card) && !state.trumpRevealed) score -= 6;
        }
        // winning with trump when a side card could win is wasteful (handled by cost)
      } else {
        // can't / won't win: shed junk, keep trumps and winners
        if (isTrump(state, card)) score -= 26;
        if (card.rank >= 13) score -= 12;
        var len = hand.filter(function (c) { return c.suit === card.suit; }).length;
        if (!isTrump(state, card)) score += (4 - len) * 2; // void a suit to trump later
      }
      // endgame: tricks are precious, spend more freely
      if (tricksLeft <= 3 && winsNow && !partnerWinning) score += 12;
      if (score > bestScore) { bestScore = score; best = card; }
    });
    return best.id;
  }

  /* The bot's own choice to see the trump, exactly like a human's:
     only when it cannot follow suit. Partner winning -> (almost) never;
     opponent winning -> sometimes. Easy bots are sloppier about it. */
  function wantsSeeTrump(state, seat, difficulty, randValue) {
    if (!E.canSeeTrump(state, seat)) return false;
    var r = (typeof randValue === 'number') ? randValue : Math.random();
    if (difficulty === 'easy') {
      var winner = E.trickWinner(state, state.currentTrick);
      var partnerWinning = state.bid !== 10 && winner === E.partnerOf(seat);
      return r < (partnerWinning ? 0.15 : 0.45);
    }
    if (difficulty === 'hard') {
      // hard bots judge it well: use the engine heuristic as-is
      return E.botWantsSeeTrump(state, seat, r);
    }
    // medium: same heuristic, a little more hesitant
    return E.botWantsSeeTrump(state, seat, Math.min(0.999, r * 1.2));
  }

  function play(state, seat, difficulty) {
    E.ensureTurnReady(state, []);
    var legal = E.legalCards(state, seat);
    if (!legal.length) return null;
    if (difficulty === 'easy') {
      if (Math.random() < 0.45) return pick(legal).id; // near-random
      return E.botPlayCard(state, seat);
    }
    if (difficulty === 'hard') return hardPlay(state, seat);
    return E.botPlayCard(state, seat);
  }

  var api = { bid: bid, trumpCard: trumpCard, play: play, hardPlay: hardPlay,
              wantsSeeTrump: wantsSeeTrump };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaakAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
