// MorepesokCoffee-Admin — Supabase Auth & API İstemci Yardımcıları
(function (global) {
  'use strict';

  let sbPromise = null;

  async function loadAdminConfig() {
    const local = global.MOREPESOK_ADMIN_CONFIG || {};
    let url = (local.SUPABASE_URL || '').trim();
    let anonKey = (local.SUPABASE_ANON_KEY || '').trim();
    let orderBaseUrl = (local.ORDER_BASE_URL || '').trim();

    if ((!url || !anonKey) && /^https?:$/.test(global.location.protocol)) {
      try {
        const res = await fetch('/api/config', { cache: 'no-store' });
        if (res.ok) {
          const remote = await res.json();
          if (remote.supabaseUrl && remote.supabaseAnonKey) {
            url = String(remote.supabaseUrl).trim();
            anonKey = String(remote.supabaseAnonKey).trim();
          }
          if (remote.orderBaseUrl && !orderBaseUrl) {
            orderBaseUrl = String(remote.orderBaseUrl).trim();
          }
        }
      } catch (_) {}
    }

    return {
      url,
      anonKey,
      orderBaseUrl,
      configured: Boolean(url && anonKey && !url.includes('YOUR_'))
    };
  }

  function getAdminSupabase() {
    if (sbPromise) return sbPromise;
    sbPromise = (async () => {
      const cfg = await loadAdminConfig();
      if (!cfg.configured) return { client: null, configured: false, config: cfg };
      if (!global.supabase || typeof global.supabase.createClient !== 'function') {
        return { client: null, configured: false, error: 'Supabase SDK yüklenemedi.', config: cfg };
      }
      const client = global.supabase.createClient(cfg.url, cfg.anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
        realtime: { params: { eventsPerSecond: 10 } }
      });
      return { client, configured: true, config: cfg };
    })();
    return sbPromise;
  }

  function formatTRY(value) {
    const num = Number(value) || 0;
    const f = num % 1 === 0
      ? num.toLocaleString('tr-TR', { maximumFractionDigits: 0 })
      : num.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return f + ' ₺';
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, duration = 3200) {
    let el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), duration);
  }

  global.AdminCore = {
    getAdminSupabase,
    formatTRY,
    escapeHtml,
    showToast
  };
})(window);
