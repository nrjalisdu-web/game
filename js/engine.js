/* Saater Daak — game engine. Pure logic, no DOM. Works in browser and Node. */
(function (global) {
  'use strict';
  var SUITS = ['S', 'H', 'D', 'C'];
  var SUIT_BN = { S: 'ইস্কাবন', H: 'হরতন', D: 'রুইতন', C: 'চিড়িতন' };
  var SUIT_EN = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
  /* Errors carry a code so the UI can show them in the player's language. */
  function fail(code, message) {
    var err = new Error(message); err.code = code; return err;
  }
  var SUIT_SYMBOL = { S: '♠', H: '♥', D: '♦', C: '♣' };

  function nextRandom(state) {
    // mulberry32, seeded so tests are reproducible
    state.seed = (state.seed + 0x6D2B79F5) >>> 0;
    var t = state.seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function buildDeck() {
    var deck = [];
    SUITS.forEach(function (s) {
      for (var r = 2; r <= 14; r++) deck.push({ suit: s, rank: r, id: s + r });
    });
    return deck;
  }
  function shuffle(state, deck) {
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(nextRandom(state) * (i + 1));
      var tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    return deck;
  }
  function sortHand(hand) {
    var order = { S: 0, H: 1, C: 2, D: 3 };
    hand.sort(function (a, b) {
      return order[a.suit] - order[b.suit] || b.rank - a.rank;
    });
    return hand;
  }
  function teamOf(seat) { return seat % 2; }
  function partnerOf(seat) { return (seat + 2) % 4; }

  function createMatch(players, seed) {
    return {
      players: players.map(function (p, i) {
        return { seat: i, name: p.name, type: p.type || 'human', connected: true };
      }),
      scores: [0, 0],
      dealer: Math.floor(Math.random() * 4),
      handNumber: 0,
      seed: (seed == null ? (Date.now() % 2147483647) : seed) >>> 0,
      phase: 'lobby', // bidding | trump | playing | trickEnd | handEnd | matchEnd
      hands: [[], [], [], []],
      bidOrder: [], bidIndex: 0, bids: [], currentBid: null, bidder: null, bid: null,
      hiddenCard: null, trumpSuit: null, trumpRevealed: false,
      turn: null, leader: null, currentTrick: [], lastTrick: null,
      tricksBySeat: [0, 0, 0, 0], tricksPlayed: 0,
      handResult: null, matchWinner: null, log: [], playedCards: []
    };
  }

  function activeSeats(state) {
    var seats = [0, 1, 2, 3];
    if (state.bid === 10 && state.bidder != null) {
      seats = seats.filter(function (s) { return s !== partnerOf(state.bidder); });
    }
    return seats;
  }
  function nextActive(state, seat) {
    var active = activeSeats(state);
    var s = seat;
    do { s = (s + 1) % 4; } while (active.indexOf(s) === -1);
    return s;
  }

  function startHand(state) {
    state.handNumber++;
    var deck = shuffle(state, buildDeck());
    state.hands = [[], [], [], []];
    // first 5 each, one by one from player after dealer
    for (var round = 0; round < 5; round++) {
      for (var k = 1; k <= 4; k++) {
        state.hands[(state.dealer + k) % 4].push(deck.pop());
      }
    }
    state.remainingDeck = deck; // 32 cards, dealt 4+4 after trump choice
    state.hands.forEach(sortHand);
    state.bidOrder = [1, 2, 3, 0].map(function (k) { return (state.dealer + k) % 4; });
    // dealer bids last
    state.bidOrder = [(state.dealer + 1) % 4, (state.dealer + 2) % 4,
                      (state.dealer + 3) % 4, state.dealer];
    state.bidIndex = 0;
    state.bids = [];
    state.currentBid = null;
    state.bidder = null; state.bid = null;
    state.hiddenCard = null; state.trumpSuit = null; state.trumpRevealed = false;
    state.currentTrick = []; state.lastTrick = null;
    state.tricksBySeat = [0, 0, 0, 0]; state.tricksPlayed = 0;
    state.handResult = null;
    state.playedCards = [];
    state.phase = 'bidding';
    state.turn = state.bidOrder[0];
    state.log = [];
    return state;
  }

  function dealerForced(state) {
    return state.phase === 'bidding' && state.turn === state.dealer && !state.currentBid;
  }
  function legalBids(state, seat) {
    if (state.phase !== 'bidding' || state.turn !== seat) return [];
    var min = state.currentBid ? state.currentBid.amount + 1 : 7;
    var out = [];
    for (var b = min; b <= 10; b++) out.push(b);
    if (!dealerForced(state)) out.push(0); // 0 = pass
    return out;
  }

  function applyBid(state, seat, amount) {
    if (state.phase !== 'bidding') throw fail('not_bidding', 'It is not bidding time');
    if (state.turn !== seat) throw fail('not_bid_turn', 'It is not your turn to bid');
    if (legalBids(state, seat).indexOf(amount) === -1) {
      throw dealerForced(state)
        ? fail('dealer_forced', 'Nobody bid — the dealer must bid last')
        : fail('bid_not_allowed', 'That bid is not allowed');
    }
    state.bids.push({ seat: seat, amount: amount });
    if (amount > 0) state.currentBid = { seat: seat, amount: amount };
    state.bidIndex++;
    if (state.bidIndex >= 4) {
      // someone must have bid: dealer was forced if nobody else did
      state.bidder = state.currentBid.seat;
      state.bid = state.currentBid.amount;
      state.phase = 'trump';
      state.turn = state.bidder;
    } else {
      state.turn = state.bidOrder[state.bidIndex];
    }
    return state;
  }

  function chooseTrump(state, seat, cardId) {
    if (state.phase !== 'trump' || state.bidder !== seat) {
      throw fail('not_trump_phase', 'It is not time to choose trump');
    }
    var hand = state.hands[seat];
    var idx = hand.findIndex(function (c) { return c.id === cardId; });
    if (idx === -1) throw fail('card_not_in_hand', 'That card is not in your hand');
    state.hiddenCard = hand.splice(idx, 1)[0];
    state.trumpSuit = state.hiddenCard.suit;
    state.trumpRevealed = false;
    // deal the rest 4 + 4
    for (var batch = 0; batch < 2; batch++) {
      for (var k = 1; k <= 4; k++) {
        var s = (state.dealer + k) % 4;
        for (var i = 0; i < 4; i++) state.hands[s].push(state.remainingDeck.pop());
      }
    }
    state.remainingDeck = [];
    state.hands.forEach(sortHand);
    state.phase = 'playing';
    state.leader = nextActive(state, state.bidder); // player after bidder leads
    state.turn = state.leader;
    state.currentTrick = [];
    return state;
  }

  function revealTrump(state, events) {
    if (state.trumpRevealed || !state.hiddenCard) return;
    state.trumpRevealed = true;
    var card = state.hiddenCard;
    state.hiddenCard = null;
    state.hands[state.bidder].push(card);
    sortHand(state.hands[state.bidder]);
    if (events) events.push({ type: 'reveal', card: card, suit: state.trumpSuit });
  }

  // Called whenever a player's turn begins in the playing phase.
  function ensureTurnReady(state, events) {
    if (state.phase !== 'playing') return;
    var seat = state.turn;
    // bidder out of cards (hidden never revealed) -> hidden card comes back
    if (seat === state.bidder && state.hands[seat].length === 0 && state.hiddenCard) {
      revealTrump(state, events);
      return;
    }
    if (state.currentTrick.length > 0 && !state.trumpRevealed && state.hiddenCard) {
      var led = state.currentTrick[0].card.suit;
      var canFollow = state.hands[seat].some(function (c) { return c.suit === led; });
      if (!canFollow) revealTrump(state, events);
    }
  }

  function legalCards(state, seat) {
    if (state.phase !== 'playing' || state.turn !== seat) return [];
    var hand = state.hands[seat];
    if (state.currentTrick.length === 0) return hand.slice();
    var led = state.currentTrick[0].card.suit;
    var follow = hand.filter(function (c) { return c.suit === led; });
    if (follow.length) return follow;
    // No card of the led suit: the player may play ANY card they like —
    // a trump (including the revealed hidden trump card, now back in hand)
    // or any other card. Trump is never forced.
    return hand.slice();
  }

  function trickWinner(state, trick) {
    var led = trick[0].card.suit;
    var best = trick[0];
    trick.forEach(function (play) {
      var c = play.card, b = best.card;
      var cTrump = state.trumpRevealed && c.suit === state.trumpSuit;
      var bTrump = state.trumpRevealed && b.suit === state.trumpSuit;
      if (cTrump && !bTrump) best = play;
      else if (cTrump === bTrump && c.suit === b.suit && c.rank > b.rank) best = play;
      else if (!cTrump && !bTrump && c.suit === led && b.suit !== led) best = play;
    });
    return best.seat;
  }

  function playCard(state, seat, cardId) {
    var events = [];
    if (state.phase !== 'playing') throw fail('not_playing', 'It is not playing time');
    if (state.turn !== seat) throw fail('not_play_turn', 'It is not your turn to play');
    ensureTurnReady(state, events);
    var legal = legalCards(state, seat);
    if (!legal.some(function (c) { return c.id === cardId; })) {
      throw fail('card_not_legal', 'That card cannot be played now');
    }
    var hand = state.hands[seat];
    var idx = hand.findIndex(function (c) { return c.id === cardId; });
    var card = hand.splice(idx, 1)[0];
    state.currentTrick.push({ seat: seat, card: card });
    state.playedCards.push({ seat: seat, card: card });
    events.push({ type: 'played', seat: seat, card: card });

    if (state.currentTrick.length === activeSeats(state).length) {
      var winner = trickWinner(state, state.currentTrick);
      state.tricksBySeat[winner]++;
      state.tricksPlayed++;
      state.lastTrick = { plays: state.currentTrick.slice(), winner: winner };
      events.push({ type: 'trickWon', seat: winner, plays: state.lastTrick.plays });
      state.phase = 'trickEnd';
      state.turn = null;
      state.pendingLeader = winner;
    } else {
      state.turn = nextActive(state, seat);
      ensureTurnReady(state, events);
    }
    return events;
  }

  function continueAfterTrick(state) {
    if (state.phase !== 'trickEnd') return [];
    state.currentTrick = [];
    if (state.tricksPlayed >= 13) return finishHand(state);
    state.phase = 'playing';
    state.leader = state.pendingLeader;
    state.turn = state.leader;
    var events = [];
    ensureTurnReady(state, events);
    return events;
  }

  // Pure scoring. tricksBySeat: tricks won by each seat.
  function scoreHand(bid, bidder, tricksBySeat) {
    var bidTeam = teamOf(bidder);
    var bidTricks = bid === 10
      ? tricksBySeat[bidder]
      : tricksBySeat[bidder] + tricksBySeat[partnerOf(bidder)];
    var defTricks = 13 - bidTricks;
    var made = bidTricks >= bid;
    var bidDelta = made ? (bid === 10 ? 13 : bidTricks) : -bid;
    var defDelta = defTricks >= 5 ? 5 : -5; // capped at +5
    var delta = [0, 0];
    delta[bidTeam] = bidDelta;
    delta[1 - bidTeam] = defDelta;
    return {
      bid: bid, bidder: bidder, bidTeam: bidTeam, bidTricks: bidTricks,
      defTricks: defTricks, made: made, delta: delta
    };
  }

  function finishHand(state) {
    var result = scoreHand(state.bid, state.bidder, state.tricksBySeat);
    state.scores[0] += result.delta[0];
    state.scores[1] += result.delta[1];
    state.handResult = result;
    var events = [{ type: 'handEnd', result: result }];
    var reached = state.scores.map(function (s) { return s >= 52; });
    if ((reached[0] || reached[1]) && state.scores[0] !== state.scores[1]) {
      state.matchWinner = state.scores[0] > state.scores[1] ? 0 : 1;
      state.phase = 'matchEnd';
      events.push({ type: 'matchEnd', winner: state.matchWinner });
    } else {
      state.phase = 'handEnd';
    }
    state.turn = null;
    return events;
  }

  function nextHand(state) {
    state.dealer = (state.dealer + 1) % 4;
    return startHand(state);
  }
  function resetMatch(state) {
    state.scores = [0, 0];
    state.handNumber = 0;
    state.matchWinner = null;
    state.dealer = Math.floor(Math.random() * 4);
    return startHand(state);
  }

  /* ---------- computer players ---------- */
  function suitCounts(hand) {
    var counts = { S: 0, H: 0, D: 0, C: 0 };
    hand.forEach(function (c) { counts[c.suit]++; });
    return counts;
  }
  function bestSuit(hand) {
    var counts = suitCounts(hand);
    var best = 'S';
    SUITS.forEach(function (s) {
      var strength = function (suit) {
        return hand.filter(function (c) { return c.suit === suit; })
          .reduce(function (sum, c) { return sum + c.rank; }, 0);
      };
      if (counts[s] > counts[best] ||
          (counts[s] === counts[best] && strength(s) > strength(best))) best = s;
    });
    return best;
  }
  // How high this hand (first five) is willing to bid; 0 = pass.
  function botWillingBid(hand) {
    var suit = bestSuit(hand);
    var inSuit = hand.filter(function (c) { return c.suit === suit; });
    var n = inSuit.length;
    var high = inSuit.filter(function (c) { return c.rank >= 12; }).length;
    var aces = hand.filter(function (c) { return c.rank === 14; }).length;
    var strength = n * 2 + high + aces * 0.7;
    var suitAce = inSuit.some(function (c) { return c.rank === 14; });
    if ((n === 5 && high >= 1) || (n === 4 && high >= 3 && suitAce)) return 10; // rare solo
    if (strength >= 8.5) return 9;
    if (strength >= 7) return 8;
    if (strength >= 5.5) return 7;
    return 0;
  }
  function botBid(state, seat) {
    var legal = legalBids(state, seat);
    var willing = botWillingBid(state.hands[seat]);
    var min = state.currentBid ? state.currentBid.amount + 1 : 7;
    if (willing >= min && legal.indexOf(Math.min(willing, 10)) !== -1) {
      // bid just enough to lead, unless willing is much higher
      return Math.max(min, Math.min(willing, min + 1));
    }
    if (dealerForced(state)) return 7;
    return 0;
  }
  function botTrumpCard(state, seat) {
    var hand = state.hands[seat];
    var suit = bestSuit(hand);
    var inSuit = hand.filter(function (c) { return c.suit === suit; })
      .sort(function (a, b) { return a.rank - b.rank; });
    return inSuit[0].id; // hide the lowest card of the long suit
  }
  function botPlayCard(state, seat) {
    ensureTurnReady(state, []);
    var legal = legalCards(state, seat).slice()
      .sort(function (a, b) { return a.rank - b.rank; });
    if (!legal.length) return null;
    var trick = state.currentTrick;
    if (trick.length === 0) {
      // lead: ace if held, else highest of longest suit, keep trumps back
      var aces = legal.filter(function (c) { return c.rank === 14; });
      if (aces.length) return aces[0].id;
      var nonTrump = legal.filter(function (c) {
        return !(state.trumpRevealed && c.suit === state.trumpSuit);
      });
      var pool = nonTrump.length ? nonTrump : legal;
      var suit = bestSuit(state.hands[seat]);
      var inSuit = pool.filter(function (c) { return c.suit === suit; });
      var leadPool = inSuit.length ? inSuit : pool;
      return leadPool[leadPool.length - 1].id;
    }
    var winnerSeat = trickWinner(state, trick);
    var partnerWinning = winnerSeat === partnerOf(seat) && state.bid !== 10;
    if (partnerWinning) return legal[0].id; // don't waste a high card
    // cheapest card that currently wins the trick
    for (var i = 0; i < legal.length; i++) {
      var trial = trick.concat([{ seat: seat, card: legal[i] }]);
      if (trickWinner(state, trial) === seat) return legal[i].id;
    }
    return legal[0].id; // can't win: throw the lowest
  }

  /* ---------- snapshot for one viewer (never leaks other hands) ---------- */
  function snapshot(state, viewerSeat) {
    var teamTricks = [state.tricksBySeat[0] + state.tricksBySeat[2],
                      state.tricksBySeat[1] + state.tricksBySeat[3]];
    return {
      phase: state.phase,
      players: state.players.map(function (p) {
        return { seat: p.seat, name: p.name, type: p.type, connected: p.connected,
                 cardCount: state.hands[p.seat].length +
                   (state.hiddenCard && state.bidder === p.seat ? 1 : 0) };
      }),
      scores: state.scores.slice(),
      dealer: state.dealer,
      handNumber: state.handNumber,
      bids: state.bids.slice(),
      currentBid: state.currentBid,
      bidder: state.bidder, bid: state.bid,
      trumpRevealed: state.trumpRevealed,
      trumpSuit: state.trumpRevealed ? state.trumpSuit : null,
      hiddenTrump: !!state.hiddenCard,
      turn: state.turn, leader: state.leader,
      currentTrick: state.currentTrick.slice(),
      lastTrick: state.lastTrick,
      tricksBySeat: state.tricksBySeat.slice(),
      teamTricks: teamTricks,
      tricksPlayed: state.tricksPlayed,
      handResult: state.handResult,
      matchWinner: state.matchWinner,
      activeSeats: activeSeats(state),
      dealerForced: dealerForced(state),
      viewerSeat: viewerSeat,
      yourHand: viewerSeat == null ? [] : state.hands[viewerSeat].slice(),
      yourLegalBids: viewerSeat == null ? [] : legalBids(state, viewerSeat),
      yourLegalCards: viewerSeat == null ? []
        : legalCards(state, viewerSeat).map(function (c) { return c.id; })
    };
  }

  var api = {
    SUITS: SUITS, SUIT_BN: SUIT_BN, SUIT_EN: SUIT_EN, SUIT_SYMBOL: SUIT_SYMBOL,
    createMatch: createMatch, startHand: startHand, nextHand: nextHand,
    resetMatch: resetMatch, legalBids: legalBids, applyBid: applyBid,
    chooseTrump: chooseTrump, legalCards: legalCards, playCard: playCard,
    continueAfterTrick: continueAfterTrick, ensureTurnReady: ensureTurnReady,
    scoreHand: scoreHand, activeSeats: activeSeats, teamOf: teamOf,
    partnerOf: partnerOf, dealerForced: dealerForced, snapshot: snapshot,
    botBid: botBid, botTrumpCard: botTrumpCard, botPlayCard: botPlayCard,
    botWillingBid: botWillingBid, trickWinner: trickWinner
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.SaaterDaak = api;
})(typeof window !== 'undefined' ? window : globalThis);
