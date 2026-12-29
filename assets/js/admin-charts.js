// MorepesokCoffee-Admin — Okunaklı Saf SVG Dashboard Grafikleri
(function (global) {
  'use strict';

  function toLocalDateKey(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function renderHourlyChart(container, orders, targetDateStr) {
    if (!container) return;
    const hours = Array.from({ length: 15 }, (_, i) => i + 8); // 08:00 - 22:00
    const counts = new Array(hours.length).fill(0);
    const dayKey = targetDateStr || toLocalDateKey(new Date());

    orders.forEach(o => {
      if (!o.created_at || o.status === 'iptal') return;
      const d = new Date(o.created_at);
      if (toLocalDateKey(d) !== dayKey) return;
      const h = d.getHours();
      const idx = hours.indexOf(h);
      if (idx >= 0) counts[idx] += 1;
    });

    const maxVal = Math.max(1, ...counts);
    const W = 640;
    const H = 220;
    const padL = 28;
    const padR = 14;
    const padT = 18;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const slotW = innerW / hours.length;
    const barW = slotW * 0.58;

    const bars = hours.map((h, i) => {
      const val = counts[i];
      const bh = val > 0 ? Math.max(8, (val / maxVal) * innerH) : 3;
      const x = padL + i * slotW + (slotW - barW) / 2;
      const y = padT + innerH - bh;
      const fill = val > 0 ? '#8C5E3C' : '#E5DAC8';
      return `
        <g>
          <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${fill}">
            <title>${String(h).padStart(2, '0')}:00 — ${val} sipariş</title>
          </rect>
          ${val > 0 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#2A1D15">${val}</text>` : ''}
          <text x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10.5" fill="#7C6555">${String(h).padStart(2, '0')}</text>
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%; height:auto; display:block;" role="img" aria-label="Saatlik Sipariş Dağılımı">
        <line x1="${padL}" y1="${padT + innerH}" x2="${W - padR}" y2="${padT + innerH}" stroke="rgba(36,24,17,0.16)" stroke-width="1"/>
        ${bars}
      </svg>
    `;
  }

  function renderStatusBars(container, orders) {
    if (!container) return;
    const defs = [
      { key: 'yeni', label: 'Yeni Sipariş', color: '#C2410C' },
      { key: 'alindi', label: 'Alındı', color: '#1D5E8F' },
      { key: 'hazirlaniyor', label: 'Hazırlanıyor', color: '#A16207' },
      { key: 'hazirlandi', label: 'Hazırlandı', color: '#1F7A4D' },
      { key: 'tamamlandi', label: 'Tamamlandı', color: '#5A4B40' },
      { key: 'iptal', label: 'İptal', color: '#9E2E26' }
    ];
    const total = Math.max(1, orders.length);
    container.innerHTML = defs.map(d => {
      const c = orders.filter(o => o.status === d.key).length;
      const pct = Math.round((c / total) * 100);
      return `
        <div class="bar-row">
          <span style="font-weight:600;color:var(--espresso);">${d.label}</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:${d.color};"></div></div>
          <strong style="text-align:right;">${c}</strong>
        </div>
      `;
    }).join('');
  }

  global.AdminCharts = { renderHourlyChart, renderStatusBars, toLocalDateKey };
})(window);
