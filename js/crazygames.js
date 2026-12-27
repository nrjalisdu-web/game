/* Saater Daak — CrazyGames SDK integration.
   On CrazyGames the SDK reports gameplay start/stop; anywhere else
   (own site, local file, SDK blocked) every call is a safe no-op and
   the game runs exactly as before. */
(function (global) {
  'use strict';
  var sdk = null;        // window.CrazyGames.SDK once initialised
  var ready = false;
  var playing = false;   // gameplayStart sent, gameplayStop not yet

  function call(method) {
    if (!ready || !sdk || !sdk.game) return;
    try {
      if (typeof sdk.game[method] === 'function') sdk.game[method]();
    } catch (e) { /* SDK must never break the game */ }
  }

  function init() {
    var CG = global.CrazyGames;
    if (!CG || !CG.SDK || typeof CG.SDK.init !== 'function') return;
    try {
      var p = CG.SDK.init();
      var done = function () {
        sdk = CG.SDK;
        /* Only report events inside the CrazyGames environment; on a
           plain website the SDK stays silent. */
        ready = sdk.environment === 'crazygames';
        if (ready && playing) call('gameplayStart');
      };
      if (p && typeof p.then === 'function') p.then(done).catch(function () {});
      else done();
    } catch (e) { /* no SDK, no problem */ }
  }

  global.SDCrazy = {
    init: init,
    gameplayStart: function () {
      if (playing) return;
      playing = true;
      call('gameplayStart');
    },
    gameplayStop: function () {
      if (!playing) return;
      playing = false;
      call('gameplayStop');
    },
    happytime: function () { call('happytime'); },
    isPlaying: function () { return playing; },
    isReady: function () { return ready; }
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
