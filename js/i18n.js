/* Saater Daak — language system. Default English; the player can switch
   to Bangla (বাংলা) from the top bar. Every visible string lives here in
   both languages; static HTML uses data-i18n attributes, dynamic UI calls
   t(key, params). The choice is remembered in localStorage. */
(function (global) {
  'use strict';

  var STRINGS = {
    en: {
      gameName: 'Saater Daak',
      metaTitle: 'Saater Daak — Card Game',
      metaDesc: 'Play Saater Daak online with friends — share a link and they can join your room.',
      logoAlt: 'Saater Daak logo',
      rules: 'Rules', rulesTitle: 'How to play',
      music: 'Music', musicPlayTitle: 'Play background music',
      musicPlayingTitle: 'Music is playing — tap to stop or change',
      soundOnTitle: 'Turn sound off', soundOffTitle: 'Turn sound on',
      themeTitle: 'Day / night', home: 'Home',
      langBtn: '🌐 BN', langTitle: 'Switch language to Bangla',
      tagline: 'Bid on your first 5 cards, hide the trump,<br>first team to 52 points wins!',
      nameLabel: 'Your name <span class="hint-inline">(no login needed)</span>',
      namePlaceholder: 'e.g. Alex',
      quickMatch: '🔍 Find a new game',
      quickHint: 'Tap and you will join an open room online; if there is none, a new room is created for others to join.',
      quickCancel: 'Cancel search',
      modeOnlineTitle: 'Friends room (link/code)',
      modeOnlineSub: 'Create your own room and send the link, or join with a friend\'s code',
      modeSoloTitle: 'Play solo vs computer',
      modeSoloSub: 'Easy, medium or hard — pick your level',
      modePassTitle: 'Four friends, one phone',
      modePassSub: 'Take turns; a curtain hides each hand from the others',
      friendsRoom: 'Friends room',
      createRoom: 'Create a new room',
      orJoin: 'or join a friend\'s room',
      roomCode: 'Room code', roomCodePlaceholder: 'e.g. K7P2QX9M',
      joinRoom: 'Join room',
      soloTitle: 'Play solo vs computer',
      soloHint: 'Choose how strong the computer is:',
      easy: '😊 Easy', medium: '🙂 Medium', hard: '😤 Hard',
      startGame: 'Start game',
      passTitle: 'Write four names',
      passHint: 'Players opposite each other are a team — 1 & 3 vs 2 & 4.',
      playerN: 'Player {n}',
      credit: 'This game is created by GM Naimur Rahman',
      lobbyTitle: 'Who sits where?',
      lobbyHint: 'Use the ＋ on an empty slot to seat a bot, or send the link so a friend joins that exact slot. Drag your own name onto an empty slot to change seats — only before the game starts. Players opposite each other are a team.',
      roomCodeLabel: 'Room code:',
      copyJoinLink: '🔗 Copy join link',
      lobbyShareHint: 'Send this link to your friends. Opening it puts them straight into this room — no account needed.',
      botNote: '🤖 Bots never sit by themselves. Tap ＋ on an empty slot to seat a bot yourself, or share the link to invite a friend. The game can start once all four slots are full.',
      botLevel: 'Bot level:',
      chatTitle: '💬 Room chat', backToGame: '⬅️ Back to game',
      closeChat: 'Close chat', emojiTitle: 'Emoji',
      chatPlaceholder: 'Write a message…', send: 'Send',
      reply: '↩ Reply', react: '😀 React',
      curtainBtn: 'I\'m ready, show my cards',
      givePhone: 'Give the phone to {name}',
      curtainText: 'Everyone else, look away 🙈 — {name}, tap the button when you are ready.',
      rulesHeading: 'How to play',
      rulesHtml:
        '<p><strong>Players:</strong> Four players; the two sitting opposite each other form a team. A full 52-card deck, no jokers.</p>' +
        '<p><strong>Bidding:</strong> Everyone first gets 5 cards and bids on those five alone — 7, 8, 9 or 10 tricks. The more cards of one suit you hold, the stronger your bid. Bidding starts with the player after the dealer, and the dealer bids last. If nobody bids, the dealer must bid.</p>' +
        '<p><strong>Trump:</strong> The winning bidder secretly sets aside one of their five cards — that suit becomes trump, the strongest suit. Then 4 + 4 more cards are dealt, so everyone has 13.</p>' +
        '<p><strong>Play:</strong> The player after the bidder leads the first trick. If you hold a card of the led suit, you must play it. If you have no card of the led suit, a small “See the trump” button appears — seeing the trump is entirely your choice. You may simply play any other card and the trump stays hidden (for example when your partner is already winning the trick and you do not want to waste the trump). Or tap “See the trump”: the hidden card is revealed to everyone and that suit beats everything from then on — and even then you may play a trump card or any other card you like. Nobody is ever forced to reveal the trump or to play trump. Ace is highest, then King, Queen, Jack.</p>' +
        '<p><strong>Bid of 10:</strong> Bidding 10 means playing solo — your partner sits out while you face both opponents. Make 10 tricks and you score 13 points.</p>' +
        '<p><strong>Scoring:</strong> If the bid is made, the bidding team scores the number of tricks they took. The defenders score exactly 5 points if they take 5 or more tricks (even 7), and −5 if they take fewer than 5. If the bid fails, the bid amount is deducted.</p>' +
        '<p><strong>Winning:</strong> The first team to reach 52 points wins the match.</p>' +
        '<p class="credit-line">This game is created by GM Naimur Rahman</p>',
      gotIt: 'Got it',
      slotTitle: 'Empty slot',
      shareFriend: '🔗 Share link with a friend',
      playWithBot: '🤖 Play with a bot',
      cancel: 'Cancel',
      slotTitleHost: 'Empty slot — what would you like to do?',
      slotTitleGuest: 'Empty slot — invite a friend (the host seats bots)',
      musicHeading: '🎵 Background music',
      musicLinkLabel: 'Paste a YouTube song link',
      musicLinkPlaceholder: 'e.g. https://youtu.be/…',
      play: '▶️ Play', pause: '⏸️ Stop music',
      volume: '🔉 Volume',
      musicHint: 'The song loops quietly in the background, even with this panel closed. In an online room, when you play a song it plays on everyone\'s phone; anyone can stop it on their own phone. Game sound effects stay as they are.',
      trumpIs: 'Trump: {suit}', trumpHidden: 'Trump hidden 🤫',
      trumpNotSet: 'Trump not set yet',
      tricks: 'Tricks', bid: 'Bid', points: 'Points', hand: 'Hand {n}',
      dealerBadge: 'Dealing', bidBadge: 'Bid {n}',
      sittingOut: 'Sitting out', offline: 'Offline',
      bidMade: 'Bid {n}', pass: 'Pass', seatBot: '🤖 Seat a bot',
      tricksN: 'Tricks {n}', hiddenTrumpTitle: 'Hidden trump',
      trickWon: '{name} won the trick 🎉',
      thinkingBid: '{name} is thinking about a bid…',
      hidingTrump: '{name} is hiding the trump…',
      turnOf: '{name}\'s turn…',
      forcedBid: 'You must bid!',
      bidPrompt: 'Your bid:',
      biddingNow: 'Bidding… ', highestBid: 'Highest bid {n} — {name}',
      noBidsYet: 'No bids yet',
      chooseTrump: '🤫 Which card will you hide as trump? Tap that card',
      yourTurnDrag: 'Your turn — drag a card onto the table 👆',
      cantFollow: 'Can\'t follow — play any card, or',
      seeTrump: '👀 See the trump',
      trickOf: 'Trick {n} / {total}',
      mustFollow: 'You must play a card of the led suit',
      notYourTurn: 'Not your turn yet — please wait',
      matchWon: '🏆 {team} won the match!',
      finalScore: 'Final score — ',
      bidMadeTitle: '✅ Bid made!', bidFailedTitle: '❌ Bid failed!',
      bidBy: '{name} bid', bidderTeamTook: 'Bidder\'s team took',
      defendersTook: 'Defenders took', tricksCount: '{n} tricks',
      total: 'total {n}',
      playAgain: 'Play again', nextHand: 'Next hand ▶',
      hostRestartWait: 'When the host starts a new game, it will appear here.',
      hostNextWait: 'Play continues when the host starts the next hand…',
      trumpRevealed: '🤫 The trump is revealed! Trump is {suit}',
      autoName: 'Player {n}',
      lobbyCountFull: '{n} players are here — all slots are full 🎉',
      lobbyCount: '{n} players are here — {empty} slots are still empty. Tap ＋ to seat a bot or send a friend the link.',
      friend: 'Friend',
      sys_roomCreated: '{name} created the room 🎉',
      sys_joined: '{name} joined the room 👋',
      sys_left: '{name} left the room',
      sys_disconnected: '{name} lost connection 😟',
      sys_botSeated: '{name} sat in that slot 🤖',
      sys_botRemoved: '{name} left — the slot is empty again',
      sys_gameStarted: 'The game has started! Good luck everyone 🍀',
      disconnectedToast: '{name} lost connection. They may come back, or you can seat the computer.',
      emptySlotsMsg: 'Slots {list} are still empty. Tap ＋ on an empty slot and choose “Play with a bot”, or invite a friend with “Share link with a friend”. Cards are dealt once all four slots are full.',
      slotNo: 'no. {n}',
      libMissing: 'The online library did not load. Check your internet connection and try again.',
      relayUnreachable: 'Cannot reach the relay server. Check your internet connection and try again.',
      roomCodeRequired: 'Write the room code.',
      hostLeftGame: 'The host left the room, so the game is over. Find a new game to play again.',
      hostClosedRoom: 'The host closed the room.',
      joinFailedHostClosed: 'Cannot join the room — the host closed it.',
      joinedWait: 'You are in the room! When the host enters the table, you will move to the table too and can wait there.',
      roomFull: 'The room is full or the game has already started.',
      roomNotFound: 'No room found with this code — the host may be offline, or the code is wrong. Check the code and try again.',
      hostNoResponse: 'Cannot join the room — the host is not responding. Try again in a little while.',
      hostAwayWaiting: 'The host is away for a moment (maybe sending the code). Stay here — you will join automatically when they come back ⏳',
      hostConnecting: 'The host is online — connecting you to the room… ⏳',
      hostAwayToast: 'The host is away for a moment. The room stays open — waiting for them to come back ⏳',
      hostBackToast: 'The host is back! 🎉',
      roomRestored: 'Your room is restored — friends can still join with the same code 🎉',
      inviteText: 'Come play Saater Daak in my room! Just open this link:',
      inviteTextSeat: 'Come play Saater Daak in my room — a slot is saved for you! Open this link and you will sit in that slot:',
      inviteCopied: 'Invite link copied! Send it to your friend 🔗',
      inviteToSlot: 'Invite a friend to this slot',
      emptySlot: 'Empty slot', tapPlus: 'Tap ＋',
      botSeatedSub: 'Bot seated', removeBot: 'Remove bot',
      removeBotTitle: 'Remove the bot and free the slot',
      you: '(you)', host: 'Host', player: 'Player',
      dragSeat: '✋ Drag to change seat',
      blueTeam: 'Blue team', redTeam: 'Red team',
      lobbyStatusHost: 'Tap “Start game” and you will enter the table right away, even with empty slots. From the table you can tap ＋ on empty slots to seat bots or send friends the link; cards are dealt from the table once all four slots are full.',
      lobbyStatusGuest: 'Sit in a slot you like. When the host enters the table, you will move to the table too, where you can wait and see who has arrived.',
      roomCodeChip: 'Room code: {code}',
      inviteOrBot: 'Invite a friend to this slot or seat a bot',
      seatedAtTable: '🂡 You are at the table',
      waitingEmptyHost: '{n} more slots are empty. Tap ＋ on an empty slot to seat a bot or send a friend the link.',
      waitingEmptyGuest: '{n} more slots are empty. Tap ＋ on an empty slot to send a friend the link; the host seats bots.',
      allSlotsFull: 'All four slots are full 🎉',
      dealStart: '🂡 Deal cards / Start game',
      hostWillDeal: 'The game starts when the host deals the cards…',
      shareJoinLink: '🔗 Share join link',
      allHereDeal: 'Everyone is here — deal the cards!',
      waitingAtTable: 'Waiting at the table… you can see who has arrived.',
      quickCancelled: 'Search cancelled.',
      searchingPlayers: 'Searching for players… 🔍',
      noRoomCreating: 'No open room found — creating a new room for you…',
      roomFoundJoining: 'Room found! Joining…',
      matchServerDown: 'Cannot reach the auto-match server — creating your room anyway; you can send the link to invite friends.',
      matchDownToast: 'Auto-match is not working right now, but friends can still join with this room\'s link.',
      creatingRoom: 'Creating room…', joiningRoom: 'Joining room…',
      inviteReceivedSeat: 'You got a friend\'s room link! A slot is saved for you — set your name and tap “Join room” to sit in that slot.',
      inviteReceived: 'You got a friend\'s room link! Set your name and tap “Join room”.',
      err_not_bidding: 'It is not bidding time',
      err_not_bid_turn: 'It is not your turn to bid',
      err_dealer_forced: 'Nobody bid — the dealer must bid last',
      err_bid_not_allowed: 'That bid is not allowed',
      err_not_trump_phase: 'It is not time to choose trump',
      err_not_trump_turn: 'It is not your turn to choose trump',
      err_card_not_in_hand: 'That card is not in your hand',
      err_not_playing: 'It is not playing time',
      err_not_play_turn: 'It is not your turn to play',
      err_card_not_legal: 'That card cannot be played now',
      err_cannot_see_trump: 'You can only see the trump on your turn when you cannot follow suit',
      err_host_only: 'Only the host can start the next hand',
      ytLoadFail: 'YouTube could not load — check your internet connection and try again.',
      nowPlaying: '🎵 Playing in the background — it keeps playing with this panel closed.',
      ytErrLink: 'That link does not look right — copy the song link from YouTube again.',
      ytErrBrowser: 'This song cannot play in this browser; try another link.',
      ytErrNotFound: 'Video not found — it may have been deleted or made private.',
      ytErrEmbed: 'The owner has blocked playing this video on other sites — try another song link.',
      ytErrGeneric: 'The song could not play — try another YouTube link.',
      loadingSong: 'Loading song…',
      songOff: 'Music is off. Tap ▶️ Play to start it again.',
      remotePlaying: '🎵 {name} started a song — it is playing on everyone\'s phone. Tap ⏸️ to stop it on yours.',
      remoteToast: '🎵 {name} started a song — it will play on your phone too. If it does not, tap the screen once.',
      roomSongOff: 'The room song was stopped. Paste a link and tap ▶️ Play to start your own.',
      pasteLinkFirst: 'Paste a YouTube song link first.',
      badYtLink: 'That does not look like a YouTube link. Open the song on YouTube, tap Share → Copy link, and paste it here.',
      localStopped: 'You stopped the music on your phone — it keeps playing for everyone else. Tap ▶️ Play to listen again.',
      savedSong: 'Your last song is remembered — tap the screen once and it will start playing.',
      suit_S: 'Spades', suit_H: 'Hearts', suit_D: 'Diamonds', suit_C: 'Clubs'
    },
    bn: {
      gameName: 'সাতের ডাক',
      metaTitle: 'সাতের ডাক — তাস খেলা',
      metaDesc: 'বন্ধুদের সঙ্গে অনলাইনে সাতের ডাক তাস খেলা — লিংক শেয়ার করলেই জয়েন করে খেলা যাবে।',
      logoAlt: 'সাতের ডাক লোগো',
      rules: 'নিয়ম', rulesTitle: 'খেলার নিয়ম',
      music: 'গান', musicPlayTitle: 'ব্যাকগ্রাউন্ডে গান বাজাও',
      musicPlayingTitle: 'গান বাজছে — বন্ধ/বদলাতে চাপ দাও',
      soundOnTitle: 'শব্দ বন্ধ করো', soundOffTitle: 'শব্দ চালু করো',
      themeTitle: 'দিন / রাত', home: 'হোম',
      langBtn: '🌐 English', langTitle: 'ভাষা English করো',
      tagline: '৫টা তাস দেখে ডাক দাও, রং লুকিয়ে রাখো,<br>আগে ৫২ পয়েন্ট তুললেই জয়!',
      nameLabel: 'তোমার নাম লেখো <span class="hint-inline">(লগইন লাগবে না)</span>',
      namePlaceholder: 'যেমন: নাইমুর',
      quickMatch: '🔍 নতুন গেম খুঁজুন',
      quickHint: 'চাপ দিলেই অনলাইনে খোলা রুমে ঢুকে যাবে; রুম না থাকলে নতুন রুম তৈরি হয়ে যাবে, অন্যরা এসে যোগ দেবে।',
      quickCancel: 'খোঁজা বাতিল করো',
      modeOnlineTitle: 'বন্ধুদের রুম (লিংক/কোড)',
      modeOnlineSub: 'নিজের রুম বানিয়ে লিংক পাঠাও, বা বন্ধুর কোড দিয়ে ঢোকো',
      modeSoloTitle: 'একা কম্পিউটারের সঙ্গে',
      modeSoloSub: 'সহজ, মাঝারি বা কঠিন — পছন্দমতো লেভেলে খেলো',
      modePassTitle: 'চার বন্ধু এক ফোনে',
      modePassSub: 'পালা বদলে খেলো, পর্দা থাকবে যাতে কেউ অন্যের তাস না দেখে',
      friendsRoom: 'বন্ধুদের রুম',
      createRoom: 'নতুন রুম বানাও',
      orJoin: 'অথবা বন্ধুর রুমে ঢোকো',
      roomCode: 'রুম কোড', roomCodePlaceholder: 'যেমন: K7P2QX9M',
      joinRoom: 'রুমে জয়েন করো',
      soloTitle: 'একা কম্পিউটারের সঙ্গে',
      soloHint: 'কম্পিউটার কতটা শক্ত হবে বেছে নাও:',
      easy: '😊 সহজ', medium: '🙂 মাঝারি', hard: '😤 কঠিন',
      startGame: 'খেলা শুরু করো',
      passTitle: 'চারজনের নাম লেখো',
      passHint: 'মুখোমুখি দুজন এক দল — ১ ও ৩ নম্বর এক দল, ২ ও ৪ নম্বর আরেক দল।',
      playerN: 'খেলোয়াড় {n}',
      credit: 'This game is created by GM Naimur Rahman',
      lobbyTitle: 'রুমে কে কোথায় বসবে?',
      lobbyHint: 'খালি স্লটের ＋ বোতামে বট বসাতে পারবে, বা লিংক পাঠিয়ে বন্ধুকে ওই স্লটেই ডাকতে পারবে। নিজের নামটা টেনে (ড্র্যাগ করে) খালি স্লটে নিলেই সিট বদলে যাবে — শুধু খেলা শুরুর আগে। মুখোমুখি দুজন এক দল।',
      roomCodeLabel: 'রুম কোড:',
      copyJoinLink: '🔗 জয়েন লিংক কপি করো',
      lobbyShareHint: 'এই লিংকটা বন্ধুদের পাঠিয়ে দাও। লিংক খুললেই তারা এই রুমে ঢুকে যাবে, কোনো অ্যাকাউন্ট লাগবে না।',
      botNote: '🤖 বট নিজে নিজে বসবে না। খালি স্লটের ＋ চেপে নিজে বট বসাও, অথবা লিংক শেয়ার করে বন্ধুকে ডাকো। চারটা স্লট ভরলেই খেলা শুরু করা যাবে।',
      botLevel: 'বটের লেভেল:',
      chatTitle: '💬 রুমের চ্যাট', backToGame: '⬅️ খেলায় ফিরুন',
      closeChat: 'চ্যাট বন্ধ করুন', emojiTitle: 'ইমোজি',
      chatPlaceholder: 'মেসেজ লেখো…', send: 'পাঠাও',
      reply: '↩ উত্তর', react: '😀 রিঅ্যাক্ট',
      curtainBtn: 'আমি তৈরি, তাস দেখাও',
      givePhone: 'ফোনটা দাও {name}-কে',
      curtainText: 'অন্যরা চোখ সরাও 🙈 — {name} তৈরি হলে বোতামে চাপ দাও।',
      rulesHeading: 'খেলার নিয়ম',
      rulesHtml:
        '<p><strong>খেলোয়াড়:</strong> চারজন, মুখোমুখি দুজন করে এক দল। জোকার বাদে ৫২টা তাস।</p>' +
        '<p><strong>ডাক:</strong> প্রথমে সবাইকে ৫টা করে তাস দেওয়া হয়। ওই পাঁচটা দেখেই ডাক — ৭, ৮, ৯ বা ১০। যার হাতে একই রঙের তাস বেশি, তার ডাক জোরালো। ডাক শুরু হয় যে বেঁটেছে তার পরের জন থেকে, আর যে বেঁটেছে সে ডাকে সবার শেষে। কেউ ডাক না দিলে যে বেঁটেছে তাকেই শেষে ডাকতে হবে।</p>' +
        '<p><strong>রং:</strong> যে ডাক জিতবে, সে নিজের পাঁচটা তাস থেকে একটা তাস গোপনে লুকিয়ে রাখবে — ওই রঙটাই রং (সবচেয়ে শক্তিশালী)। তারপর আরও ৪+৪ করে তাস দেওয়া হয়, সবার হাতে মোট ১৩টা।</p>' +
        '<p><strong>খেলা:</strong> প্রথম চাল দেয় ডাকদারের পরের জন। চালের রঙের তাস থাকলে সেটাই ফেলতে হবে। যার কাছে চালের রং নেই, তার পাশে ছোট্ট “রং দেখো” বাটন আসবে — রং দেখা পুরোপুরি তার নিজের ইচ্ছা। সে চাইলে অন্য যেকোনো তাস ফেলে দিতে পারে, রং তখনো লুকানোই থাকবে (যেমন পার্টনারই পিঠ পাচ্ছে, রং নষ্ট করতে না চাইলে)। আবার চাইলে “রং দেখো” বাটনে চাপ দেবে — তখনই লুকানো রং সবার সামনে খুলে যাবে, তখন থেকে ওই রঙই সবচেয়ে বড়; আর রং দেখার পরেও সে রঙের তাসও ফেলতে পারে, আবার অন্য যেকোনো তাসও। কাউকে ফোর্স করে রং খোলানো বা রং চালানো হবে না। টেক্কা সবচেয়ে বড়, তারপর সাহেব, বিবি, গোলাম।</p>' +
        '<p><strong>১০-এর ডাক:</strong> ১০ ডাকলে পার্টনার বসে থাকে, ডাকদার একা খেলে দুই প্রতিপক্ষের বিরুদ্ধে। ১০টা পিঠ তুলতে পারলে ১৩ পয়েন্ট।</p>' +
        '<p><strong>পয়েন্ট:</strong> ডাক পূরণ হলে ডাকদারের দল পায় যত পিঠ তুলেছে তত পয়েন্ট। প্রতিপক্ষ ৫টা বা তার বেশি পিঠ তুললে পায় ঠিক ৫ পয়েন্ট (৭টা তুললেও ৫-ই), আর ৫টার কম তুললে −৫। ডাক ভাঙলে ডাকের সমান পয়েন্ট কাটা যায়।</p>' +
        '<p><strong>জয়:</strong> যে দল আগে ৫২ পয়েন্ট তুলবে, তারাই ম্যাচ জিতবে।</p>' +
        '<p class="credit-line">This game is created by GM Naimur Rahman</p>',
      gotIt: 'বুঝেছি',
      slotTitle: 'খালি স্লট',
      shareFriend: '🔗 বন্ধুকে লিংক শেয়ার করুন',
      playWithBot: '🤖 বট দিয়ে খেলুন',
      cancel: 'বাতিল',
      slotTitleHost: 'খালি স্লট — কী করবে?',
      slotTitleGuest: 'খালি স্লট — বন্ধুকে ডাকো (বট হোস্ট বসাবে)',
      musicHeading: '🎵 ব্যাকগ্রাউন্ডে গান',
      musicLinkLabel: 'YouTube গানের লিংক পেস্ট করো',
      musicLinkPlaceholder: 'যেমন: https://youtu.be/…',
      play: '▶️ প্লে করো', pause: '⏸️ গান বন্ধ করো',
      volume: '🔉 আওয়াজ',
      musicHint: 'গানটা আস্তে আস্তে লুপ হয়ে বাজতে থাকবে, প্যানেল বন্ধ করলেও। অনলাইন রুমে থাকলে তুমি গান চালালে রুমের সবার ফোনেই বাজবে; কেউ চাইলে নিজের ফোনে বন্ধ করতে পারবে। খেলার সাউন্ড ইফেক্ট আগের মতোই থাকবে।',
      trumpIs: 'রং: {suit}', trumpHidden: 'রং লুকানো 🤫',
      trumpNotSet: 'রং ঠিক হয়নি',
      tricks: 'পিঠ', bid: 'ডাক', points: 'পয়েন্ট', hand: 'হাত {n}',
      dealerBadge: 'বাঁটছে', bidBadge: 'ডাক {n}',
      sittingOut: 'বসে আছে', offline: 'সংযোগ নেই',
      bidMade: 'ডাক দিয়েছে {n}', pass: 'পাস', seatBot: '🤖 বট বসাও',
      tricksN: 'পিঠ {n}', hiddenTrumpTitle: 'লুকানো রং',
      trickWon: 'পিঠ পেল {name} 🎉',
      thinkingBid: '{name} ডাক ভাবছে…',
      hidingTrump: '{name} রং লুকাচ্ছে…',
      turnOf: '{name}-এর চাল…',
      forcedBid: 'ডাকতেই হবে!',
      bidPrompt: 'তোমার ডাক:',
      biddingNow: 'ডাক চলছে… ', highestBid: 'সর্বোচ্চ ডাক {n} — {name}',
      noBidsYet: 'এখনো কেউ ডাকেনি',
      chooseTrump: '🤫 কোন তাসটা লুকিয়ে রং করবে? ওই তাসে চাপ দাও',
      yourTurnDrag: 'তোমার চাল — কার্ডটা টেনে টেবিলে নিয়ে ছাড়ো 👆',
      cantFollow: 'চালের রং নেই — যেকোনো কার্ড ফেলো, অথবা',
      seeTrump: '👀 রং দেখো',
      trickOf: 'পিঠ {n} / {total}',
      mustFollow: 'চালের রঙের কার্ড ফেলতে হবে',
      notYourTurn: 'এখন তোমার চাল নয় — একটু অপেক্ষা করো',
      matchWon: '🏆 ম্যাচ জিতল {team}!',
      finalScore: 'শেষ স্কোর — ',
      bidMadeTitle: '✅ ডাক পূরণ হয়েছে!', bidFailedTitle: '❌ ডাক ভেঙে গেছে!',
      bidBy: '{name} ডেকেছিল', bidderTeamTook: 'ডাকদারের দল তুলেছে',
      defendersTook: 'প্রতিপক্ষ তুলেছে', tricksCount: '{n} পিঠ',
      total: 'মোট {n}',
      playAgain: 'আবার খেলো', nextHand: 'পরের হাত ▶',
      hostRestartWait: 'রুমের হোস্ট আবার খেলা শুরু করলে এখানে আসবে।',
      hostNextWait: 'হোস্ট পরের হাত শুরু করলেই খেলা চলবে…',
      trumpRevealed: '🤫 রং খুলে গেল! রং হলো {suit}',
      autoName: 'খেলোয়াড় {n}',
      lobbyCountFull: '{n} জন খেলোয়াড় এসেছে — সব স্লট ভরে গেছে 🎉',
      lobbyCount: '{n} জন খেলোয়াড় এসেছে — বাকি {empty}টি স্লট খালি। ＋ চেপে বট বসাও বা বন্ধুকে লিংক পাঠাও।',
      friend: 'বন্ধু',
      sys_roomCreated: '{name} রুম তৈরি করেছে 🎉',
      sys_joined: '{name} রুমে যোগ দিল 👋',
      sys_left: '{name} রুম ছেড়ে গেল',
      sys_disconnected: '{name}-এর সংযোগ ছিন্ন হয়ে গেছে 😟',
      sys_botSeated: '{name} ওই স্লটে বসে গেল 🤖',
      sys_botRemoved: '{name} সরে গেল, স্লটটা আবার খালি',
      sys_gameStarted: 'খেলা শুরু হলো! সবাইকে শুভকামনা 🍀',
      disconnectedToast: '{name}-এর সংযোগ ছিন্ন। সে ফিরে আসতে পারে, অথবা কম্পিউটার বসিয়ে দাও।',
      emptySlotsMsg: 'এখনো {list} স্লট খালি আছে। খালি স্লটের ＋ চেপে “বট দিয়ে খেলুন” বেছে বট বসাও, অথবা “বন্ধুকে লিংক শেয়ার করুন” দিয়ে বন্ধুকে ডাকো। চারটা স্লট ভরলেই তাস বাঁটা যাবে।',
      slotNo: '{n} নম্বর',
      libMissing: 'অনলাইন লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।',
      relayUnreachable: 'রিলে সার্ভারে পৌঁছানো যাচ্ছে না। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করো।',
      roomCodeRequired: 'রুম কোডটা লেখো।',
      hostLeftGame: 'হোস্ট রুম ছেড়ে গেছে, খেলা শেষ। নতুন গেম খুঁজে আবার খেলো।',
      hostClosedRoom: 'হোস্ট রুম বন্ধ করে দিয়েছে।',
      joinFailedHostClosed: 'রুমে ঢোকা যাচ্ছে না — হোস্ট রুম বন্ধ করে দিয়েছে।',
      joinedWait: 'রুমে ঢুকে গেছ! হোস্ট টেবিলে ঢুকলেই তুমিও টেবিলে চলে যাবে, সেখানে অপেক্ষা করতে পারবে।',
      roomFull: 'রুমটা ভরে গেছে অথবা খেলা শুরু হয়ে গেছে।',
      roomNotFound: 'এই কোডের রুম পাওয়া যায়নি — হোস্ট হয়তো অফলাইন, অথবা কোডটা ভুল। কোডটা আবার দেখে নাও।',
      hostNoResponse: 'রুমে ঢোকা যাচ্ছে না — হোস্ট সাড়া দিচ্ছে না। একটু পরে আবার চেষ্টা করো।',
      hostAwayWaiting: 'হোস্ট একটু বাইরে আছে (হয়তো কোড পাঠাচ্ছে)। এখানেই থাকো — ফিরলেই নিজে নিজে রুমে ঢুকে যাবে ⏳',
      hostConnecting: 'হোস্ট অনলাইনেই আছে — তোমাকে রুমে ঢোকানো হচ্ছে… ⏳',
      hostAwayToast: 'হোস্ট একটু বাইরে আছে। রুম খোলাই আছে — ফেরার অপেক্ষা করছি ⏳',
      hostBackToast: 'হোস্ট ফিরে এসেছে! 🎉',
      roomRestored: 'তোমার রুম ফিরে এসেছে — একই কোডে বন্ধুরা এখনো ঢুকতে পারবে 🎉',
      inviteText: 'সাতের ডাক খেলতে আমার রুমে এসো! এই লিংকে ঢুকলেই হবে:',
      inviteTextSeat: 'সাতের ডাক খেলতে আমার রুমে এসো — তোমার জন্য একটা স্লট রাখা আছে! এই লিংকে ঢুকলেই ওই স্লটে বসে যাবে:',
      inviteCopied: 'ইনভাইট লিংক কপি হয়ে গেছে! বন্ধুকে পাঠিয়ে দাও 🔗',
      inviteToSlot: 'বন্ধুকে এই স্লটে ডাকো',
      emptySlot: 'খালি স্লট', tapPlus: '＋ চাপ দাও',
      botSeatedSub: 'বট বসানো আছে', removeBot: 'বট সরাও',
      removeBotTitle: 'বট সরিয়ে স্লট খালি করো',
      you: '(তুমি)', host: 'হোস্ট', player: 'খেলোয়াড়',
      dragSeat: '✋ টেনে সিট বদলাও',
      blueTeam: 'নীল দল', redTeam: 'লাল দল',
      lobbyStatusHost: '“খেলা শুরু করো” চাপ দিলেই তুমি টেবিলের ভেতরে ঢুকে যাবে, স্লট খালি থাকলেও। টেবিলে বসেই খালি স্লটের ＋ চেপে বট বসাতে বা বন্ধুকে লিংক পাঠাতে পারবে; চারটা স্লট ভরলে টেবিল থেকেই তাস বাঁটবে।',
      lobbyStatusGuest: 'পছন্দের স্লটে বসো। হোস্ট টেবিলে ঢুকলেই তুমিও টেবিলে চলে যাবে, সেখানে বসে অপেক্ষা করতে পারবে আর কে এসেছে দেখতে পাবে।',
      roomCodeChip: 'রুম কোড: {code}',
      inviteOrBot: 'বন্ধুকে লিংক শেয়ার করুন / বট দিয়ে খেলুন',
      seatedAtTable: '🂡 টেবিলে বসেছ',
      waitingEmptyHost: 'আরও {n}টা স্লট খালি। খালি স্লটের ＋ চেপে বট বসাও বা বন্ধুকে লিংক পাঠাও।',
      waitingEmptyGuest: 'আরও {n}টা স্লট খালি। খালি স্লটের ＋ চেপে বন্ধুকে লিংক পাঠাতে পারো; বট হোস্ট বসাবে।',
      allSlotsFull: 'চারটা স্লটই ভরে গেছে 🎉',
      dealStart: '🂡 তাস বাঁটো / খেলা শুরু',
      hostWillDeal: 'হোস্ট তাস বাঁটলেই খেলা শুরু হবে…',
      shareJoinLink: '🔗 জয়েন লিংক শেয়ার করো',
      allHereDeal: 'সবাই এসে গেছে — তাস বাঁটো!',
      waitingAtTable: 'টেবিলে অপেক্ষা করছ… কে কে এসেছে দেখতে পাচ্ছ।',
      quickCancelled: 'খোঁজা বাতিল করা হয়েছে।',
      searchingPlayers: 'খেলোয়াড় খোঁজা হচ্ছে… 🔍',
      noRoomCreating: 'খোলা রুম পাওয়া যায়নি — তোমার জন্য নতুন রুম তৈরি হচ্ছে…',
      roomFoundJoining: 'রুম পাওয়া গেছে! ঢোকা হচ্ছে…',
      matchServerDown: 'অটো-খোঁজার সার্ভারে পৌঁছানো যাচ্ছে না — তবু তোমার রুম তৈরি করে দিচ্ছি, লিংক পাঠিয়ে বন্ধুদের ডাকতে পারবে।',
      matchDownToast: 'অটো-খোঁজা এখন কাজ করছে না, কিন্তু এই রুমের লিংক পাঠালে বন্ধুরা ঢুকতে পারবে।',
      creatingRoom: 'রুম তৈরি হচ্ছে…', joiningRoom: 'রুমে ঢোকা হচ্ছে…',
      inviteReceivedSeat: 'বন্ধুর রুমের লিংক পেয়েছ! তোমার জন্য একটা স্লট রাখা আছে — নামটা ঠিক করে “রুমে জয়েন করো” চাপ দিলেই ওই স্লটে বসে যাবে।',
      inviteReceived: 'বন্ধুর রুমের লিংক পেয়েছ! নামটা ঠিক করে “রুমে জয়েন করো” চাপ দাও।',
      err_not_bidding: 'এখন ডাকের সময় নয়',
      err_not_bid_turn: 'এখন তোমার ডাকের পালা নয়',
      err_dealer_forced: 'কেউ ডাকেনি — যে বেঁটেছে তাকে শেষে ডাকতেই হবে',
      err_bid_not_allowed: 'এই ডাক দেওয়া যাবে না',
      err_not_trump_phase: 'রং ঠিক করার পালা নয়',
      err_not_trump_turn: 'রং ঠিক করার পালা তোমার নয়',
      err_card_not_in_hand: 'ওই তাস তোমার হাতে নেই',
      err_not_playing: 'এখন খেলার সময় নয়',
      err_not_play_turn: 'এখন তোমার চালের পালা নয়',
      err_card_not_legal: 'এই তাসটা এখন ফেলা যাবে না',
      err_cannot_see_trump: 'নিজের চালে চালের রং না থাকলেই শুধু রং দেখা যাবে',
      err_host_only: 'শুধু হোস্ট পরের হাত শুরু করতে পারবে',
      ytLoadFail: 'YouTube লোড করা যায়নি — ইন্টারনেট সংযোগটা দেখে আবার চেষ্টা করো।',
      nowPlaying: '🎵 গান বাজছে ব্যাকগ্রাউন্ডে — প্যানেল বন্ধ করলেও বাজতে থাকবে।',
      ytErrLink: 'লিংকটা ঠিক মনে হচ্ছে না — YouTube থেকে গানের লিংকটা আবার কপি করে দাও।',
      ytErrBrowser: 'এই গানটা এই ব্রাউজারে বাজানো যাচ্ছে না, অন্য একটা লিংক দাও।',
      ytErrNotFound: 'ভিডিওটা পাওয়া যায়নি — হয়তো মুছে ফেলা হয়েছে বা প্রাইভেট করা।',
      ytErrEmbed: 'এই ভিডিওর মালিক অন্য সাইটে বাজানো বন্ধ রেখেছে — অন্য গানের লিংক দাও।',
      ytErrGeneric: 'গানটা বাজানো যায়নি — অন্য একটা YouTube লিংক দিয়ে দেখো।',
      loadingSong: 'গান লোড হচ্ছে…',
      songOff: 'গান বন্ধ আছে। আবার চালু করতে ▶️ প্লে চাপ দাও।',
      remotePlaying: '🎵 {name} গান চালিয়েছে — সবার ফোনে ব্যাকগ্রাউন্ডে বাজছে। নিজের ফোনে বন্ধ করতে ⏸️ চাপ দাও।',
      remoteToast: '🎵 {name} গান চালিয়েছে — তোমার ফোনেও বাজবে। না বাজলে পর্দায় একবার ট্যাপ করো।',
      roomSongOff: 'রুমের গান বন্ধ করা হয়েছে। নিজে চালাতে চাইলে লিংক দিয়ে ▶️ প্লে চাপ দাও।',
      pasteLinkFirst: 'আগে YouTube গানের লিংকটা পেস্ট করো।',
      badYtLink: 'এটা ঠিক YouTube লিংক মনে হচ্ছে না। YouTube-এ গানটা খুলে Share → Copy link করে এখানে পেস্ট করো।',
      localStopped: 'তোমার ফোনে গান বন্ধ করলে — বাকিদের ফোনে বাজতে থাকবে। আবার শুনতে ▶️ প্লে চাপ দাও।',
      savedSong: 'আগের গানটা মনে আছে — পর্দায় একবার ট্যাপ করলেই বাজতে শুরু করবে।',
      suit_S: 'ইস্কাবন', suit_H: 'হরতন', suit_D: 'রুইতন', suit_C: 'চিড়িতন'
    }
  };

  var BOT_NAMES = {
    en: ['Rafiq', 'Sumon', 'Tania', 'Mita'],
    bn: ['রফিক', 'সুমন', 'তানিয়া', 'মিতা']
  };
  var BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

  var lang = 'en';
  try {
    var saved = localStorage.getItem('sd-lang');
    if (saved === 'bn' || saved === 'en') lang = saved;
  } catch (e) {}

  var listeners = [];

  function t(key, params) {
    var s = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split('{' + k + '}').join(String(params[k]));
      });
    }
    return s;
  }
  function num(n) {
    var s = String(n);
    if (lang === 'bn') {
      s = s.replace(/[0-9]/g, function (d) { return BN_DIGITS[+d]; });
    }
    return s.replace('-', '−');
  }
  function botNames() { return BOT_NAMES[lang].slice(); }
  function suitName(suit) { return t('suit_' + suit); }

  /* Display name in the current language: bot names and auto-generated
     "Player N" names follow the language; real player names stay as typed. */
  function localizeName(name) {
    var s = String(name == null ? '' : name);
    for (var i = 0; i < 4; i++) {
      if (s === BOT_NAMES.en[i] || s === BOT_NAMES.bn[i]) return BOT_NAMES[lang][i];
    }
    var m = s.match(/^(?:Player|খেলোয়াড়) ([0-9০-৯]+)$/);
    if (m) {
      var digits = m[1].replace(/[০-৯]/g, function (d) {
        return String(BN_DIGITS.indexOf(d));
      });
      return t('autoName', { n: num(digits) });
    }
    return s;
  }

  function applyStatic() {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('lang', lang === 'bn' ? 'bn' : 'en');
    document.title = t('metaTitle');
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'),
                         { n: num(el.getAttribute('data-i18n-n') || '') });
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      el.innerHTML = t(el.getAttribute('data-i18n-html'));
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    document.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
    document.querySelectorAll('[data-i18n-value]').forEach(function (el) {
      /* default values (e.g. Player 1..4) follow the language until typed in */
      if (!el.dataset.i18nTouched) {
        el.value = t(el.getAttribute('data-i18n-value'),
                     { n: num(el.getAttribute('data-i18n-n') || '') });
      }
      if (!el.dataset.i18nWired) {
        el.dataset.i18nWired = '1';
        el.addEventListener('input', function () { el.dataset.i18nTouched = '1'; });
      }
    });
    /* logo artwork carries the game name, so it swaps with the language */
    var suffix = lang === 'bn' ? '' : '-en';
    document.querySelectorAll('[data-logo]').forEach(function (img) {
      img.src = img.getAttribute('data-logo').replace('{lang}', suffix);
      img.alt = t('logoAlt');
    });
    document.querySelectorAll('[data-favicon]').forEach(function (link) {
      link.href = link.getAttribute('data-favicon').replace('{lang}', suffix);
    });
    var meta = document.querySelector('meta[name="description"]');
    if (meta) meta.setAttribute('content', t('metaDesc'));
    ['og:title', 'twitter:title'].forEach(function (prop) {
      var el = document.querySelector('meta[property="' + prop + '"],meta[name="' + prop + '"]');
      if (el) el.setAttribute('content', t('metaTitle'));
    });
    ['og:description', 'twitter:description'].forEach(function (prop) {
      var el = document.querySelector('meta[property="' + prop + '"],meta[name="' + prop + '"]');
      if (el) el.setAttribute('content', t('metaDesc'));
    });
    ['og:image', 'twitter:image'].forEach(function (prop) {
      var el = document.querySelector('meta[property="' + prop + '"],meta[name="' + prop + '"]');
      if (el) el.setAttribute('content', 'assets/og-image' + suffix + '.png');
    });
    var btn = document.getElementById('langBtn');
    if (btn) { btn.textContent = t('langBtn'); btn.title = t('langTitle'); }
  }

  function setLang(next) {
    if (next !== 'en' && next !== 'bn') return;
    lang = next;
    try { localStorage.setItem('sd-lang', lang); } catch (e) {}
    applyStatic();
    listeners.forEach(function (fn) { try { fn(lang); } catch (e) {} });
  }
  function onChange(fn) { listeners.push(fn); }

  global.SDI18n = {
    t: t, num: num, botNames: botNames, suitName: suitName,
    localizeName: localizeName, applyStatic: applyStatic,
    setLang: setLang, onChange: onChange,
    getLang: function () { return lang; },
    toggle: function () { setLang(lang === 'en' ? 'bn' : 'en'); },
    strings: STRINGS
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', applyStatic);
    } else applyStatic();
  }
})(typeof window !== 'undefined' ? window : globalThis);
