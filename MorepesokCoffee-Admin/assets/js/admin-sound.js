// MorepesokCoffee-Admin — Yeni Sipariş Bildirim Sesi Motoru
(function (global) {
  'use strict';

  const KEY = 'morepesok_admin_sound_enabled';
  let ctx = null;

  function isEnabled() {
    try {
      const v = localStorage.getItem(KEY);
      return v === null ? true : v === 'true';
    } catch (_) {
      return true;
    }
  }

  function setEnabled(val) {
    try { localStorage.setItem(KEY, String(Boolean(val))); } catch (_) {}
  }

  function unlock() {
    try {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      if (!Ctx) return false;
      if (!ctx) ctx = new Ctx();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return true;
    } catch (_) {
      return false;
    }
  }

  function playNewOrderBell() {
    if (!isEnabled()) return false;
    try {
      if (!unlock() || !ctx || ctx.state === 'suspended') return false;
      const now = ctx.currentTime;
      // Belirgin kafe servis zili melodisi (çift ding)
      const notes = [
        { f: 880, t: 0, d: 0.42 },
        { f: 1174.66, t: 0.16, d: 0.55 },
        { f: 880, t: 0.48, d: 0.42 },
        { f: 1174.66, t: 0.64, d: 0.62 }
      ];
      notes.forEach(n => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(n.f, now + n.t);
        gain.gain.setValueAtTime(0.0001, now + n.t);
        gain.gain.exponentialRampToValueAtTime(0.22, now + n.t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.t);
        osc.stop(now + n.t + n.d + 0.02);
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  ['click', 'keydown', 'touchstart'].forEach(ev => {
    global.addEventListener(ev, unlock, { once: true, passive: true });
  });

  global.AdminSound = { isEnabled, setEnabled, unlock, playNewOrderBell };
})(window);
