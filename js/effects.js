/* Saater Daak — canvas particle effects + Web Audio sounds. */
(function (global) {
  'use strict';
  var canvas, ctx, particles = [], rafId = null;
  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'fxCanvas';
    canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:90';
    document.body.appendChild(canvas);
    try { ctx = canvas.getContext('2d'); } catch (e) { ctx = null; }
    if (!ctx) { canvas = null; return; }
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    if (!canvas) return;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  function loop() {
    rafId = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    particles = particles.filter(function (p) { return p.life > 0; });
    particles.forEach(function (p) {
      p.life -= 0.016;
      p.x += p.vx; p.y += p.vy; p.vy += p.gravity; p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.62);
      ctx.restore();
    });
    if (particles.length) rafId = requestAnimationFrame(loop);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  function spawn(x, y, count, colors, spread, power) {
    ensureCanvas();
    if (!ctx) return;
    for (var i = 0; i < count; i++) {
      var angle = Math.random() * Math.PI * 2;
      var speed = (Math.random() * 0.7 + 0.3) * power;
      particles.push({
        x: x, y: y,
        vx: Math.cos(angle) * speed * spread,
        vy: Math.sin(angle) * speed - power * 0.35,
        gravity: 0.14, rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.3,
        size: 5 + Math.random() * 7,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 0.9 + Math.random() * 0.9
      });
    }
    if (!rafId) rafId = requestAnimationFrame(loop);
  }
  function burstAt(el, colors) {
    if (!el) return;
    var r = el.getBoundingClientRect();
    spawn(r.left + r.width / 2, r.top + r.height / 2, 26,
      colors || ['#ffd54d', '#4ade80', '#f8fafc', '#f87171'], 1, 4.2);
  }
  function confetti() {
    ensureCanvas();
    var colors = ['#ffd54d', '#4ade80', '#38bdf8', '#f472b6', '#f8fafc', '#fb923c'];
    for (var i = 0; i < 5; i++) {
      (function (i) {
        setTimeout(function () {
          spawn(window.innerWidth * (0.15 + i * 0.18), window.innerHeight * 0.25,
            42, colors, 1.15, 6);
        }, i * 160);
      })(i);
    }
  }

  /* ----- sound (Web Audio, synthesized, no files) -----
     AudioContext is created/resumed on the first user gesture so the
     browser autoplay policy never blocks game sounds. */
  var audioCtx = null, master = null, noiseBuf = null, soundOn = true;
  try { soundOn = localStorage.getItem('sd-sound') !== 'off'; } catch (e) {}
  function ensureAudio() {
    try {
      if (!audioCtx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        audioCtx = new AC();
        master = audioCtx.createGain();
        master.gain.value = 0.9;
        var comp = null;
        try {
          comp = audioCtx.createDynamicsCompressor();
          master.connect(comp); comp.connect(audioCtx.destination);
        } catch (e) { master.connect(audioCtx.destination); }
        var len = audioCtx.sampleRate;
        noiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
        var data = noiseBuf.getChannelData(0);
        for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      }
      if (audioCtx.state === 'suspended') audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }
  function unlockAudio() { if (soundOn) ensureAudio(); }
  ['pointerdown', 'touchstart', 'keydown', 'click'].forEach(function (ev) {
    document.addEventListener(ev, unlockAudio, { capture: true, passive: true });
  });
  function tone(freq, dur, type, gain, when, slideTo) {
    if (!soundOn || !ensureAudio()) return;
    try {
      var t = audioCtx.currentTime + (when || 0);
      var osc = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain || 0.15, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(master);
      osc.start(t); osc.stop(t + dur + 0.05);
    } catch (e) {}
  }
  /* filtered-noise sweep = card swoosh / page flip */
  function noise(dur, gain, when, freqFrom, freqTo, q) {
    if (!soundOn || !ensureAudio()) return;
    try {
      var t = audioCtx.currentTime + (when || 0);
      var src = audioCtx.createBufferSource();
      src.buffer = noiseBuf; src.loop = true;
      src.playbackRate.value = 0.9 + Math.random() * 0.2;
      var filter = audioCtx.createBiquadFilter();
      filter.type = 'bandpass'; filter.Q.value = q || 0.9;
      filter.frequency.setValueAtTime(freqFrom, t);
      filter.frequency.exponentialRampToValueAtTime(freqTo, t + dur);
      var g = audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter); filter.connect(g); g.connect(master);
      src.start(t); src.stop(t + dur + 0.05);
    } catch (e) {}
  }
  var sounds = {
    card: function () { /* page-flip swoosh + soft slap */
      noise(0.22, 0.5, 0, 500, 2600, 0.8);
      noise(0.07, 0.25, 0.13, 1800, 700, 1.2);
    },
    deal: function () { for (var i = 0; i < 5; i++) noise(0.09, 0.32, i * 0.09, 900, 2400, 1); },
    shuffle: function () { /* riffle */
      for (var i = 0; i < 14; i++) noise(0.045, 0.28, i * 0.045, 1400, 3200, 1.4);
      noise(0.3, 0.3, 0.65, 600, 2200, 0.8);
    },
    bid: function () { tone(660, 0.1, 'sine', 0.22); tone(990, 0.16, 'sine', 0.22, 0.09); },
    pass: function () { tone(440, 0.12, 'sine', 0.16, 0, 330); },
    reveal: function () {
      tone(392, 0.16, 'triangle', 0.25); tone(587, 0.16, 'triangle', 0.25, 0.1);
      tone(784, 0.34, 'sine', 0.3, 0.2); noise(0.35, 0.2, 0, 400, 3000, 0.7);
    },
    trick: function () { tone(880, 0.12, 'triangle', 0.22); tone(1175, 0.2, 'sine', 0.2, 0.08); },
    win: function () { [523, 659, 784, 1047, 1319].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.26, i * 0.13); }); },
    lose: function () { [392, 349, 311, 262].forEach(function (f, i) { tone(f, 0.3, 'triangle', 0.22, i * 0.16); }); },
    chat: function () { tone(740, 0.09, 'sine', 0.2, 0, 1180); },
    click: function () { tone(620, 0.06, 'triangle', 0.18); noise(0.04, 0.12, 0, 2000, 3000, 1.5); },
    turn: function () { tone(784, 0.11, 'sine', 0.2); tone(1047, 0.16, 'sine', 0.2, 0.11); }
  };
  function setSound(on) {
    soundOn = on;
    try { localStorage.setItem('sd-sound', on ? 'on' : 'off'); } catch (e) {}
    if (on) ensureAudio();
  }

  global.SaaterDaakFx = {
    burstAt: burstAt, confetti: confetti, sounds: sounds,
    setSound: setSound, isSoundOn: function () { return soundOn; },
    unlock: unlockAudio,
    audioState: function () { return audioCtx ? audioCtx.state : 'none'; }
  };
})(window);
