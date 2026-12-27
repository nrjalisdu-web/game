# Saater Daak — Card Game

Saater Daak is a four-player partnership card game you can play online
with friends. No login, no account — just write your name and play.
The game is in English by default; tap **🌐 BN** in the top bar to
switch the whole game to Bangla, and back again any time.

**This game is created by GM Naimur Rahman**

## How to play

Four players; the two sitting opposite each other are a team. Everyone
first gets 5 cards and bids 7, 8, 9 or 10 tricks on those five alone.
The winning bidder secretly hides one card — that suit becomes trump.
Then 4 + 4 more cards are dealt (13 each) and the player after the
bidder leads. You must follow the led suit if you can. If you cannot,
a small "See the trump" button appears — revealing is your choice:
discard any other card and the trump stays hidden, or tap the button
to reveal it to everyone and then play a trump or any other card.
Nobody is forced to reveal or to play trump. Bidding 10 means playing solo
while your partner sits out — make it and you score 13. First team to
52 points wins the match. Full rules are inside the game (Rules button).

Modes:

- **Find a new game** — quick match into an open online room.
- **Friends room (link/code)** — create a room, share the invite link
  (a friend opening it sits in the exact slot you picked) or join with
  a room code. Empty slots have a + menu: seat a bot manually or share
  the link. Drag your name to change seats before the game starts.
- **Play solo vs computer** — easy / medium / hard bots
  (Rafiq, Sumon, Tania).
- **Four friends, one phone** — pass-and-play with a privacy curtain.

In online rooms there is a chat (replies, reactions, emoji) and
background music: paste a YouTube link and the song plays quietly on
everyone's phone; anyone can stop it on their own phone.

Online play needs no direct phone-to-phone (P2P) connection — messages
travel through public MQTT relay servers (three at once, so one being
down does not stop the game), which works on mobile networks/CGNAT.
Each player's hand is only ever sent to that player.

## Uploading to CrazyGames

1. Use `saater-daak-crazygames.zip` — `index.html` is at the root of
   the zip and every path is relative, so the game runs directly
   inside the CrazyGames iframe with no build step.
2. Go to the CrazyGames developer portal and create a new game
   (HTML5). Upload the zip file as the game files.
3. The CrazyGames SDK v3 is already integrated
   (`https://sdk.crazygames.com/crazygames-sdk-v3.js`): the game
   initialises the SDK and sends gameplay start/stop events. Outside
   CrazyGames the SDK calls are harmless no-ops, so the same build
   also works on any normal website.
4. Cover images: use `assets/og-image-en.png` (1200x630) as the cover,
   and `assets/icon-512-en.png` as the square icon/thumbnail. Bangla
   versions (`assets/og-image.png`, `assets/icon-512.png`) are included
   too.
5. Suggested listing text:
   - **Title:** Saater Daak
   - **Description:** A four-player partnership card game. Bid on your
     first 5 cards, hide the trump, and outsmart the other team —
     first to 52 points wins. Play online with friends by link, solo
     against the computer, or four friends on one phone.
   - **Controls:** Mouse / touch — drag a card onto the table to play
     it (or double-tap). Tap the bid buttons to bid.
6. Submit for review. The game adapts to any iframe size (mobile and
   desktop) with no scrollbars.

## Uploading to Vercel (your own site)

1. Unzip `saater-daak-vercel.zip` (`index.html` is at the root).
2. On vercel.com: **Add New -> Project**, then drag the unzipped
   folder in (or import it from GitHub).
3. Framework preset **Other**, build command left blank — just Deploy.
4. Vercel gives you a link (e.g. `saterdak.vercel.app`) to share.

No build, server or database is needed — everything is in this folder.

## Files

- `index.html` — the page (English by default)
- `css/style.css` — all styling, day/night themes, animations
- `js/i18n.js` — English/Bangla language system (all text, both languages)
- `js/crazygames.js` — CrazyGames SDK wrapper (safe no-op elsewhere)
- `js/engine.js` — game rules engine (pure logic, unit-tested)
- `js/ai.js` — bot decisions (easy/medium/hard)
- `js/online.js` — online rooms over MQTT relay, lobby, invite links
- `js/matchmaking.js` — MQTT transport + quick-match discovery
- `js/chat.js` — room chat store (replies, reactions)
- `js/music.js` — background music from a YouTube link, synced to the room
- `js/effects.js` — particles and sound effects
- `assets/` — logo, favicons and cover images (English `-en` + Bangla)
