// MorepesokCoffee-Admin — 6 Masa QR Kod Üretici, İndirme ve Yazdırma Modülü
(function (global) {
  'use strict';

  const BASE_KEY = 'morepesok_qr_base_url';

  function getSavedBaseUrl(fallbackFromConfig) {
    try {
      const saved = localStorage.getItem(BASE_KEY);
      if (saved && saved.trim()) return saved.trim();
    } catch (_) {}
    if (fallbackFromConfig && fallbackFromConfig.trim()) return fallbackFromConfig.trim();
    // Varsayılan yerel/göreli şablon
    return window.location.origin + '/siparis.html';
  }

  function saveBaseUrl(url) {
    try { localStorage.setItem(BASE_KEY, String(url || '').trim()); } catch (_) {}
  }

  function buildTableUrl(baseUrl, tableNumber) {
    const clean = String(baseUrl || '').trim().replace(/\/+$/, '');
    const sep = clean.includes('?') ? '&' : '?';
    return clean + sep + 'masa=' + encodeURIComponent(tableNumber);
  }

  function generateSvg(targetUrl) {
    if (typeof global.qrcode !== 'function') {
      return '<div style="font-size:12px;color:#7C6555;padding:12px;">QR kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin.</div>';
    }
    const qr = global.qrcode(0, 'M');
    qr.addData(targetUrl);
    qr.make();
    return qr.createSvgTag({ cellSize: 5, margin: 2, scalable: true });
  }

  function downloadPng(targetUrl, tableNumber) {
    if (typeof global.qrcode !== 'function') {
      global.AdminCore.showToast('QR kütüphanesi yüklenemedi.');
      return;
    }
    const qr = global.qrcode(0, 'M');
    qr.addData(targetUrl);
    qr.make();
    const count = qr.getModuleCount();
    const cell = 14;
    const pad = 48;
    const qrSize = count * cell;
    const canvas = document.createElement('canvas');
    canvas.width = qrSize + pad * 2;
    canvas.height = qrSize + pad * 2 + 120;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#FAF6F0';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = '#2A1D15';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, canvas.width - 24, canvas.height - 24);

    ctx.fillStyle = '#2A1D15';
    ctx.font = 'bold 34px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('MorepesokCoffee', canvas.width / 2, 62);

    ctx.fillStyle = '#8C5E3C';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('MASA ' + tableNumber, canvas.width / 2, 98);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(pad - 12, 114, qrSize + 24, qrSize + 24);

    ctx.fillStyle = '#2A1D15';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(pad + c * cell, 126 + r * cell, cell, cell);
        }
      }
    }

    ctx.fillStyle = '#624C3E';
    ctx.font = '18px sans-serif';
    ctx.fillText('Sipariş için QR kodu okutun', canvas.width / 2, canvas.height - 28);

    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'MorepesokCoffee-Masa-' + tableNumber + '-QR.png';
    a.click();
    global.AdminCore.showToast('Masa ' + tableNumber + ' QR kodu indirildi.');
  }

  function printAll() {
    document.body.classList.remove('print-single');
    window.print();
  }

  function printSingle(tableNumber) {
    document.querySelectorAll('.qr-card').forEach(c => {
      c.classList.toggle('print-target', Number(c.dataset.table) === Number(tableNumber));
    });
    document.body.classList.add('print-single');
    window.print();
    setTimeout(() => document.body.classList.remove('print-single'), 400);
  }

  global.AdminQR = {
    getSavedBaseUrl,
    saveBaseUrl,
    buildTableUrl,
    generateSvg,
    downloadPng,
    printAll,
    printSingle
  };
})(window);
