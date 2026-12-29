// MorepesokCoffee-Admin — Ana Yönetici Paneli Uygulaması
(function () {
  'use strict';

  const Core = window.AdminCore;
  const Sound = window.AdminSound;
  const Charts = window.AdminCharts;
  const QR = window.AdminQR;

  const STATUS_LIST = [
    { key: 'yeni', label: 'Yeni Sipariş', next: 'alindi', nextLabel: 'Siparişi Al' },
    { key: 'alindi', label: 'Sipariş Alındı', next: 'hazirlaniyor', nextLabel: 'Hazırlanıyor' },
    { key: 'hazirlaniyor', label: 'Hazırlanıyor', next: 'hazirlandi', nextLabel: 'Hazırlandı' },
    { key: 'hazirlandi', label: 'Hazırlandı', next: 'tamamlandi', nextLabel: 'Tamamlandı' },
    { key: 'tamamlandi', label: 'Tamamlandı', next: null, nextLabel: null },
    { key: 'iptal', label: 'İptal Edildi', next: null, nextLabel: null }
  ];
  const STATUS_MAP = Object.fromEntries(STATUS_LIST.map(s => [s.key, s]));
  const ACTIVE_STATUSES = ['yeni', 'alindi', 'hazirlaniyor', 'hazirlandi'];

  const state = {
    sb: null,
    configured: false,
    config: null,
    user: null,
    view: 'dashboard',
    orders: [],
    orderItemsByOrder: new Map(),
    categories: [],
    menuItems: [],
    reviews: [],
    storeSettings: { is_open: true, closed_message: 'İşletmemiz şu anda kapalıdır. Açılış saatlerimizde tekrar bekleriz.' },
    orderFilterStatus: 'all',
    orderFilterTable: 'all',
    orderFilterDate: '',
    orderSearch: '',
    reportDate: Charts.toLocalDateKey(new Date()),
    menuFilterCat: 'all',
    realtimeChannel: null,
    editingItemId: null
  };

  // DOM refs
  const authScreen = document.getElementById('authScreen');
  const appShell = document.getElementById('appShell');
  const authSetupAlert = document.getElementById('authSetupAlert');
  const authErrorAlert = document.getElementById('authErrorAlert');
  const loginForm = document.getElementById('loginForm');
  const loginEmail = document.getElementById('loginEmail');
  const loginPassword = document.getElementById('loginPassword');
  const loginBtn = document.getElementById('loginBtn');
  const adminUserPill = document.getElementById('adminUserPill');
  const logoutBtn = document.getElementById('logoutBtn');
  const sidebar = document.getElementById('sidebar');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const menuHamburger = document.getElementById('menuHamburger');
  const topbarTitle = document.getElementById('topbarTitle');
  const realtimeChip = document.getElementById('realtimeChip');
  const soundBtn = document.getElementById('soundBtn');
  const newOrderNavBadge = document.getElementById('newOrderNavBadge');

  // Menu Modal DOM
  const menuModalBackdrop = document.getElementById('menuModalBackdrop');
  const menuModalTitle = document.getElementById('menuModalTitle');
  const menuItemForm = document.getElementById('menuItemForm');
  const mName = document.getElementById('mName');
  const mCategory = document.getElementById('mCategory');
  const mPrice = document.getElementById('mPrice');
  const mTag = document.getElementById('mTag');
  const mDesc = document.getElementById('mDesc');
  const mImageUrl = document.getElementById('mImageUrl');
  const mImageFile = document.getElementById('mImageFile');
  const mAvailable = document.getElementById('mAvailable');
  const mSort = document.getElementById('mSort');
  const mSaveBtn = document.getElementById('mSaveBtn');

  function formatDateTimeTr(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('tr-TR', {
        day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) { return '—'; }
  }

  function isToday(iso) {
    if (!iso) return false;
    return Charts.toLocalDateKey(new Date(iso)) === Charts.toLocalDateKey(new Date());
  }

  function orderDateKey(iso) {
    if (!iso) return '';
    return Charts.toLocalDateKey(new Date(iso));
  }

  function formatTimeOnly(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    } catch (_) { return '—'; }
  }

  function renderStarsHtml(rating) {
    const r = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
    let html = '';
    for (let i = 1; i <= 5; i++) {
      html += i <= r ? '<span>★</span>' : '<span class="star-empty">★</span>';
    }
    return html;
  }

  function updateSoundBtn() {
    const on = Sound.isEnabled();
    soundBtn.className = on ? 'btn btn-success btn-sm' : 'btn btn-secondary btn-sm';
    soundBtn.textContent = on ? 'Ses Açık' : 'Ses Kapalı';
  }

  function setRealtimeStatus(live, text) {
    realtimeChip.classList.toggle('offline', !live);
    realtimeChip.innerHTML = `<span class="dot ${live ? 'pulse' : ''}"></span><span>${Core.escapeHtml(text || (live ? 'Canlı Bağlı' : 'Yeniden Bağlanıyor'))}</span>`;
  }

  function switchView(viewName) {
    state.view = viewName;
    document.querySelectorAll('.nav-btn[data-view]').forEach(b => {
      b.classList.toggle('active', b.dataset.view === viewName);
    });
    document.querySelectorAll('.view').forEach(v => {
      v.classList.toggle('active', v.id === 'view-' + viewName);
    });
    const titles = {
      dashboard: 'Dashboard',
      orders: 'Siparişler',
      tables: 'Masa Yönetimi',
      reports: 'Günlük Satış Raporu',
      reviews: 'Değerlendirmeler',
      menu: 'Menü Yönetimi',
      qr: 'QR Kodlar'
    };
    topbarTitle.textContent = titles[viewName] || 'Yönetim';
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('open');
    if (viewName === 'qr') renderQrGrid();
    if (viewName === 'reports') renderReports();
    if (viewName === 'reviews') renderReviews();
  }

  // ---- DATA FETCH ----
  async function loadAllData() {
    if (!state.sb) return;
    const [ordRes, itemRes, catRes, prodRes, revRes, setRes] = await Promise.all([
      state.sb.from('orders').select('*').order('created_at', { ascending: false }).limit(1000),
      state.sb.from('order_items').select('*').order('created_at', { ascending: true }).limit(5000),
      state.sb.from('menu_categories').select('*').order('sort_order', { ascending: true }),
      state.sb.from('menu_items').select('*').order('sort_order', { ascending: true }),
      state.sb.from('order_reviews').select('*').order('created_at', { ascending: false }).limit(500),
      state.sb.from('store_settings').select('*').eq('id', 1).maybeSingle()
    ]);

    if (ordRes.error) console.error('Orders load error:', ordRes.error);
    if (itemRes.error) console.error('Order items load error:', itemRes.error);
    if (catRes.error) console.error('Categories load error:', catRes.error);
    if (prodRes.error) console.error('Menu items load error:', prodRes.error);
    // order_reviews ve store_settings tabloları henüz çalıştırılmadıysa mevcut paneli bozmaz
    if (revRes.error) console.warn('Reviews table info:', revRes.error.message);
    if (setRes.error) console.warn('Store settings info:', setRes.error.message);

    state.orders = Array.isArray(ordRes.data) ? ordRes.data : [];
    state.orderItemsByOrder = new Map();
    (Array.isArray(itemRes.data) ? itemRes.data : []).forEach(it => {
      if (!state.orderItemsByOrder.has(it.order_id)) state.orderItemsByOrder.set(it.order_id, []);
      state.orderItemsByOrder.get(it.order_id).push(it);
    });
    state.categories = Array.isArray(catRes.data) ? catRes.data : [];
    state.menuItems = Array.isArray(prodRes.data) ? prodRes.data : [];
    state.reviews = Array.isArray(revRes.data) ? revRes.data : [];
    if (setRes.data) {
      state.storeSettings = {
        is_open: Boolean(setRes.data.is_open),
        closed_message: setRes.data.closed_message || 'İşletmemiz şu anda kapalıdır. Açılış saatlerimizde tekrar bekleriz.'
      };
    }

    renderAll();
  }

  async function refreshSingleOrderItems(orderId) {
    if (!state.sb || !orderId) return;
    const { data } = await state.sb
      .from('order_items')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });
    if (Array.isArray(data)) {
      state.orderItemsByOrder.set(orderId, data);
    }
  }

  // ---- RENDER ALL ----
  function renderAll() {
    const newCount = state.orders.filter(o => o.status === 'yeni').length;
    newOrderNavBadge.textContent = String(newCount);
    newOrderNavBadge.classList.toggle('hidden', newCount === 0);

    renderStoreStatus();
    renderDashboard();
    renderOrders();
    renderTables();
    renderReports();
    renderReviews();
    renderMenuManagement();
    if (state.view === 'qr') renderQrGrid();
  }

  function renderStoreStatus() {
    const isOpen = Boolean(state.storeSettings.is_open);
    const toggleBtn = document.getElementById('storeStatusToggle');
    const toggleLabel = document.getElementById('storeStatusToggleLabel');
    const card = document.getElementById('storeControlCard');
    const pill = document.getElementById('storeStatusPill');
    const actionBtn = document.getElementById('storeControlActionBtn');
    const msgInput = document.getElementById('storeClosedMessageInput');

    if (toggleBtn && toggleLabel) {
      toggleBtn.classList.toggle('is-open', isOpen);
      toggleBtn.classList.toggle('is-closed', !isOpen);
      toggleLabel.textContent = isOpen ? 'İşletme Açık' : 'İşletme Kapalı';
    }
    if (card) {
      card.classList.toggle('is-open', isOpen);
      card.classList.toggle('is-closed', !isOpen);
    }
    if (pill) {
      pill.className = 'status-pill ' + (isOpen ? 'st-hazirlandi' : 'st-iptal');
      pill.textContent = isOpen ? 'Açık — Sipariş Alınıyor' : 'Kapalı — Yeni Sipariş Durduruldu';
    }
    if (actionBtn) {
      actionBtn.className = isOpen ? 'btn btn-danger btn-sm' : 'btn btn-success btn-sm';
      actionBtn.textContent = isOpen ? 'İşletmeyi Kapat' : 'İşletmeyi Aç';
    }
    if (msgInput && document.activeElement !== msgInput) {
      msgInput.value = state.storeSettings.closed_message || '';
    }
  }

  function renderDashboard() {
    const todayOrders = state.orders.filter(o => isToday(o.created_at));
    const completedToday = todayOrders.filter(o => o.status === 'tamamlandi');
    const validToday = todayOrders.filter(o => o.status !== 'iptal');
    const pendingCount = state.orders.filter(o => o.status === 'yeni' || o.status === 'alindi').length;
    const prepCount = state.orders.filter(o => o.status === 'hazirlaniyor').length;
    const readyCount = state.orders.filter(o => o.status === 'hazirlandi').length;
    const dailyRevenue = completedToday.reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
    const activeTablesSet = new Set(
      state.orders.filter(o => ACTIVE_STATUSES.includes(o.status)).map(o => o.table_number)
    );

    document.getElementById('kpiDailyOrders').textContent = String(todayOrders.length);
    document.getElementById('kpiPending').textContent = String(pendingCount);
    document.getElementById('kpiPreparing').textContent = String(prepCount + readyCount);
    document.getElementById('kpiPreparingSub').textContent = prepCount + ' hazırlanıyor • ' + readyCount + ' hazır';
    document.getElementById('kpiCompleted').textContent = String(completedToday.length);
    document.getElementById('kpiRevenue').textContent = Core.formatTRY(dailyRevenue);
    document.getElementById('kpiActiveTables').textContent = activeTablesSet.size + ' / 6';

    const ratingSub = document.getElementById('kpiRatingSub');
    if (ratingSub) {
      if (state.reviews.length > 0) {
        const avg = state.reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / state.reviews.length;
        ratingSub.textContent = 'Ort. puan: ★ ' + avg.toFixed(1) + ' (' + state.reviews.length + ')';
      } else {
        ratingSub.textContent = 'Ort. puan: Henüz yorum yok';
      }
    }

    Charts.renderHourlyChart(document.getElementById('hourlyChart'), state.orders);
    Charts.renderStatusBars(document.getElementById('statusChart'), todayOrders);

    // En çok satan ürünler (bugün)
    const counts = new Map();
    validToday.forEach(o => {
      const items = state.orderItemsByOrder.get(o.id) || [];
      items.forEach(it => {
        counts.set(it.item_name, (counts.get(it.item_name) || 0) + Number(it.quantity || 0));
      });
    });
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const topEl = document.getElementById('topItemsList');
    topEl.innerHTML = top.length === 0
      ? '<div style="font-size:0.86rem;color:var(--walnut-muted);">Bugün henüz sipariş yok.</div>'
      : top.map(([name, qty]) => `
          <div class="top-item-row">
            <span>${Core.escapeHtml(name)}</span>
            <strong>${qty} adet</strong>
          </div>
        `).join('');

    // Son 6 sipariş özeti
    const recentEl = document.getElementById('recentOrdersWrap');
    const recent = state.orders.slice(0, 6);
    recentEl.innerHTML = recent.length === 0
      ? '<div class="empty-box">Henüz sipariş bulunmuyor. QR kodlarınızdan gelen siparişler anlık olarak burada görünür.</div>'
      : `<div class="orders-grid">${recent.map(o => buildOrderCardHtml(o)).join('')}</div>`;
  }

  function buildOrderCardHtml(order) {
    const st = STATUS_MAP[order.status] || STATUS_MAP.yeni;
    const items = state.orderItemsByOrder.get(order.id) || [];
    const optionsHtml = STATUS_LIST.map(s =>
      `<option value="${s.key}" ${order.status === s.key ? 'selected' : ''}>${s.label}</option>`
    ).join('');

    return `
      <article class="order-card ${order.status === 'yeni' ? 'is-new' : ''}" data-order-id="${Core.escapeHtml(order.id)}">
        <div class="order-head">
          <div>
            <div class="order-no">${Core.escapeHtml(order.order_number)}</div>
            <div class="order-meta">${formatDateTimeTr(order.created_at)}</div>
          </div>
          <span class="status-pill st-${Core.escapeHtml(order.status)}">${Core.escapeHtml(st.label)}</span>
        </div>

        <div class="order-tags">
          <span class="mini-tag">Masa ${Core.escapeHtml(order.table_number)}</span>
          <span class="mini-tag">${Core.escapeHtml(order.guest_count)} Kişi</span>
          ${order.status === 'yeni' ? '<span class="mini-tag" style="background:var(--st-yeni);color:#fff;border-color:transparent;">YENİ</span>' : ''}
        </div>

        <div class="order-items-box">
          ${items.length === 0
            ? '<div style="font-size:0.8rem;color:var(--walnut-muted);">Ürün kalemleri yükleniyor...</div>'
            : items.map(it => `
                <div class="order-item-line">
                  <span><strong>${Core.escapeHtml(it.quantity)}×</strong> ${Core.escapeHtml(it.item_name)}</span>
                  <span>${Core.formatTRY(it.line_total)}</span>
                </div>
              `).join('')}
        </div>

        ${order.note ? `<div class="order-note-box"><strong>Not:</strong> ${Core.escapeHtml(order.note)}</div>` : ''}

        <div class="order-foot">
          <span class="order-total">${Core.formatTRY(order.total_amount)}</span>
        </div>

        <div class="order-controls">
          <select class="select" data-status-select="${Core.escapeHtml(order.id)}" aria-label="Sipariş durumu">
            ${optionsHtml}
          </select>
          ${st.next
            ? `<button type="button" class="btn btn-primary btn-sm" data-quick-status="${st.next}" data-order-id="${Core.escapeHtml(order.id)}">→ ${Core.escapeHtml(st.nextLabel)}</button>`
            : ''}
        </div>
      </article>
    `;
  }

  function renderOrders() {
    const q = state.orderSearch.trim().toLowerCase();
    const list = state.orders.filter(o => {
      if (state.orderFilterStatus !== 'all' && o.status !== state.orderFilterStatus) return false;
      if (state.orderFilterTable !== 'all' && String(o.table_number) !== String(state.orderFilterTable)) return false;
      if (state.orderFilterDate && orderDateKey(o.created_at) !== state.orderFilterDate) return false;
      if (q) {
        const items = state.orderItemsByOrder.get(o.id) || [];
        const hay = [o.order_number, 'masa ' + o.table_number, o.note || '', ...items.map(i => i.item_name)].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const summaryEl = document.getElementById('orderHistorySummary');
    if (summaryEl) {
      const dateText = state.orderFilterDate ? ('Tarih: ' + state.orderFilterDate.split('-').reverse().join('.')) : 'Tüm tarihler';
      summaryEl.textContent = dateText + ' • ' + list.length + ' sipariş listeleniyor (iptal edilenler dahil, hiçbir kayıt silinmez).';
    }

    const el = document.getElementById('ordersGrid');
    el.innerHTML = list.length === 0
      ? '<div class="empty-box" style="grid-column:1/-1;">Filtreye uygun sipariş bulunamadı.</div>'
      : list.map(o => buildOrderCardHtml(o)).join('');
  }

  function renderReports() {
    const dateInput = document.getElementById('reportDateInput');
    if (!dateInput) return;
    if (!dateInput.value) dateInput.value = state.reportDate;
    const dayKey = state.reportDate;

    const dayOrders = state.orders.filter(o => orderDateKey(o.created_at) === dayKey);
    const completed = dayOrders.filter(o => o.status === 'tamamlandi');
    const cancelled = dayOrders.filter(o => o.status === 'iptal');
    const active = dayOrders.filter(o => ACTIVE_STATUSES.includes(o.status));

    const realizedRevenue = completed.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const cancelledAmount = cancelled.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const pendingAmount = active.reduce((s, o) => s + Number(o.total_amount || 0), 0);
    const avgOrder = completed.length > 0 ? realizedRevenue / completed.length : 0;

    document.getElementById('repTotalOrders').textContent = String(dayOrders.length);
    document.getElementById('repActiveSub').textContent = active.length + ' devam eden sipariş';
    document.getElementById('repCompleted').textContent = String(completed.length);
    document.getElementById('repCancelled').textContent = String(cancelled.length);
    document.getElementById('repCancelledAmtSub').textContent = Core.formatTRY(cancelledAmount) + ' (satış dışı)';
    document.getElementById('repRevenue').textContent = Core.formatTRY(realizedRevenue);
    document.getElementById('repPendingAmt').textContent = Core.formatTRY(pendingAmount);
    document.getElementById('repAvgOrder').textContent = Core.formatTRY(avgOrder);

    Charts.renderHourlyChart(document.getElementById('repHourlyChart'), state.orders, dayKey);
    Charts.renderStatusBars(document.getElementById('repStatusChart'), dayOrders);

    // En çok satan ürünler (yalnızca tamamlanan & devam eden; iptaller hariç)
    const counts = new Map();
    dayOrders.filter(o => o.status !== 'iptal').forEach(o => {
      (state.orderItemsByOrder.get(o.id) || []).forEach(it => {
        counts.set(it.item_name, (counts.get(it.item_name) || 0) + Number(it.quantity || 0));
      });
    });
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 8);
    document.getElementById('repTopItems').innerHTML = top.length === 0
      ? '<div style="font-size:0.86rem;color:var(--walnut-muted);">Bu tarihte satış verisi yok.</div>'
      : top.map(([name, qty]) => `<div class="top-item-row"><span>${Core.escapeHtml(name)}</span><strong>${qty} adet</strong></div>`).join('');

    const tbody = document.getElementById('repTableBody');
    tbody.innerHTML = dayOrders.length === 0
      ? '<tr><td colspan="5" style="text-align:center;padding:28px;color:var(--walnut-muted);">Seçili tarihte sipariş kaydı bulunmuyor.</td></tr>'
      : dayOrders.map(o => {
          const st = STATUS_MAP[o.status] || STATUS_MAP.yeni;
          const isCancelled = o.status === 'iptal';
          return `
            <tr class="${isCancelled ? 'is-closed' : ''}">
              <td><strong>${Core.escapeHtml(o.order_number)}</strong></td>
              <td>${formatTimeOnly(o.created_at)}</td>
              <td>Masa ${Core.escapeHtml(o.table_number)}</td>
              <td><span class="status-pill st-${Core.escapeHtml(o.status)}">${Core.escapeHtml(st.label)}</span></td>
              <td style="${isCancelled ? 'text-decoration:line-through;color:var(--walnut-muted);' : 'font-weight:700;'}">${Core.formatTRY(o.total_amount)}</td>
            </tr>
          `;
        }).join('');
  }

  function renderReviews() {
    const avgEl = document.getElementById('revAvgScore');
    const starsEl = document.getElementById('revAvgStars');
    const totalEl = document.getElementById('revTotalCount');
    const distEl = document.getElementById('revDistribution');
    const listEl = document.getElementById('reviewsList');
    if (!avgEl || !listEl) return;

    const total = state.reviews.length;
    const avg = total > 0 ? state.reviews.reduce((s, r) => s + Number(r.rating || 0), 0) / total : 0;

    avgEl.textContent = total > 0 ? avg.toFixed(1) : '0.0';
    starsEl.innerHTML = renderStarsHtml(Math.round(avg));
    totalEl.textContent = total + ' değerlendirme';

    distEl.innerHTML = [5, 4, 3, 2, 1].map(star => {
      const c = state.reviews.filter(r => Number(r.rating) === star).length;
      const pct = total > 0 ? Math.round((c / total) * 100) : 0;
      return `
        <div class="bar-row">
          <span style="font-weight:600;">${star} ★</span>
          <div class="bar-track"><div class="bar-fill" style="width:${pct}%; background:#D9A043;"></div></div>
          <strong style="text-align:right;">${c}</strong>
        </div>
      `;
    }).join('');

    listEl.innerHTML = total === 0
      ? '<div class="empty-box" style="grid-column:1/-1;">Henüz müşteri değerlendirmesi bulunmuyor. Tamamlanan siparişlerden gelen puan ve yorumlar burada görünür.</div>'
      : state.reviews.map(r => `
          <article class="review-card">
            <div class="review-head">
              <div>
                <div class="stars-display" aria-label="${Core.escapeHtml(r.rating)} yıldız">${renderStarsHtml(r.rating)}</div>
                <div style="font-size:0.78rem;color:var(--walnut-muted);margin-top:4px;">
                  <strong>${Core.escapeHtml(r.order_number)}</strong> • Masa ${Core.escapeHtml(r.table_number)}
                </div>
              </div>
              <span class="mini-tag">${formatDateTimeTr(r.created_at)}</span>
            </div>
            <p class="review-comment ${r.comment ? '' : 'empty'}">${r.comment ? Core.escapeHtml(r.comment) : 'Yorum bırakılmadı.'}</p>
          </article>
        `).join('');
  }

  function renderTables() {
    const grid = document.getElementById('tablesAdminGrid');
    const priority = { yeni: 4, hazirlandi: 3, hazirlaniyor: 2, alindi: 1 };

    grid.innerHTML = [1, 2, 3, 4, 5, 6].map(num => {
      const activeOrders = state.orders.filter(o => o.table_number === num && ACTIVE_STATUSES.includes(o.status));
      const totalAmount = activeOrders.reduce((s, o) => s + Number(o.total_amount || 0), 0);
      const totalGuests = activeOrders.reduce((s, o) => s + Number(o.guest_count || 0), 0);

      let cardClass = 't-free';
      let badgeHtml = '<span class="status-pill st-tamamlandi">Boş</span>';
      if (activeOrders.length > 0) {
        const topOrder = [...activeOrders].sort((a, b) => (priority[b.status] || 0) - (priority[a.status] || 0))[0];
        cardClass = 't-' + topOrder.status;
        const st = STATUS_MAP[topOrder.status] || STATUS_MAP.yeni;
        badgeHtml = `<span class="status-pill st-${Core.escapeHtml(topOrder.status)}">${Core.escapeHtml(st.label)}</span>`;
      }

      return `
        <article class="table-card ${cardClass}">
          <div class="table-card-head">
            <div class="table-card-num">Masa ${num}</div>
            ${badgeHtml}
          </div>
          <div class="table-stats">
            <div class="t-stat"><span>Aktif Sipariş</span><strong>${activeOrders.length}</strong></div>
            <div class="t-stat"><span>Kişi Sayısı</span><strong>${totalGuests || '—'}</strong></div>
          </div>
          <div class="t-stat" style="display:flex;justify-content:space-between;align-items:center;">
            <span>Toplam Tutar</span>
            <strong style="font-family:var(--font-display);font-size:1.35rem;">${Core.formatTRY(totalAmount)}</strong>
          </div>
          <div class="table-orders-list">
            ${activeOrders.length === 0
              ? '<div style="font-size:0.8rem;color:var(--walnut-muted);text-align:center;padding:8px;">Aktif sipariş yok</div>'
              : activeOrders.map(o => {
                  const st = STATUS_MAP[o.status] || STATUS_MAP.yeni;
                  return `
                    <div class="mini-order">
                      <div>
                        <strong>${Core.escapeHtml(o.order_number)}</strong>
                        <div style="font-size:0.74rem;color:var(--walnut-muted);">${Core.escapeHtml(st.label)} • ${Core.formatTRY(o.total_amount)}</div>
                      </div>
                      ${st.next
                        ? `<button type="button" class="btn btn-secondary btn-sm" data-quick-status="${st.next}" data-order-id="${Core.escapeHtml(o.id)}">→</button>`
                        : ''}
                    </div>
                  `;
                }).join('')}
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-filter-table="${num}">Masa Siparişlerini Gör</button>
        </article>
      `;
    }).join('');
  }

  function renderMenuManagement() {
    const catSelect = document.getElementById('menuCatFilter');
    const prev = state.menuFilterCat;
    catSelect.innerHTML = `<option value="all">Tüm Kategoriler</option>` +
      state.categories.map(c => `<option value="${Core.escapeHtml(c.id)}" ${prev === c.id ? 'selected' : ''}>${Core.escapeHtml(c.title)}</option>`).join('');

    const catNameMap = new Map(state.categories.map(c => [c.id, c.title]));
    const rows = state.menuItems.filter(i => state.menuFilterCat === 'all' || i.category_id === state.menuFilterCat);
    const tbody = document.getElementById('menuTableBody');

    tbody.innerHTML = rows.length === 0
      ? '<tr><td colspan="5" style="text-align:center;padding:30px;color:var(--walnut-muted);">Bu kategoride ürün bulunmuyor.</td></tr>'
      : rows.map(item => `
          <tr class="${item.is_available ? '' : 'is-closed'}">
            <td>
              <div class="menu-prod-cell">
                <div class="menu-thumb">
                  ${item.image_url ? `<img src="${Core.escapeHtml(item.image_url)}" alt="" />` : Core.escapeHtml((item.name || 'M')[0].toUpperCase())}
                </div>
                <div>
                  <strong>${Core.escapeHtml(item.name)}</strong>
                  ${item.tag ? `<span class="mini-tag" style="margin-left:6px;">${Core.escapeHtml(item.tag)}</span>` : ''}
                  <div style="font-size:0.78rem;color:var(--walnut-muted);max-width:340px;">${Core.escapeHtml(item.description || '')}</div>
                </div>
              </div>
            </td>
            <td>${Core.escapeHtml(catNameMap.get(item.category_id) || item.category_id)}</td>
            <td><strong style="font-family:var(--font-display);font-size:1.2rem;">${Core.formatTRY(item.price)}</strong></td>
            <td>
              <span class="status-pill ${item.is_available ? 'st-hazirlandi' : 'st-iptal'}">
                ${item.is_available ? 'Satışta' : 'Satışa Kapalı'}
              </span>
            </td>
            <td>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-secondary btn-sm" data-edit-item="${Core.escapeHtml(item.id)}">Düzenle</button>
                <button type="button" class="btn ${item.is_available ? 'btn-secondary' : 'btn-success'} btn-sm" data-toggle-item="${Core.escapeHtml(item.id)}" data-next-avail="${!item.is_available}">
                  ${item.is_available ? 'Kapat' : 'Aç'}
                </button>
                <button type="button" class="btn btn-danger btn-sm" data-delete-item="${Core.escapeHtml(item.id)}" data-item-name="${Core.escapeHtml(item.name)}">Sil</button>
              </div>
            </td>
          </tr>
        `).join('');
  }

  function renderQrGrid() {
    const input = document.getElementById('qrBaseUrlInput');
    const baseUrl = (input.value || QR.getSavedBaseUrl(state.config && state.config.orderBaseUrl)).trim();
    if (!input.value) input.value = baseUrl;

    const grid = document.getElementById('qrGrid');
    grid.innerHTML = [1, 2, 3, 4, 5, 6].map(num => {
      const targetUrl = QR.buildTableUrl(baseUrl, num);
      return `
        <article class="qr-card" data-table="${num}">
          <div class="qr-brand-mini">Morepesok<em>Coffee</em></div>
          <div class="qr-table-label">Masa ${num}</div>
          <div class="qr-box">${QR.generateSvg(targetUrl)}</div>
          <div style="font-size:0.84rem;font-weight:600;color:var(--espresso);">Sipariş için QR kodu okutun</div>
          <div class="qr-url">${Core.escapeHtml(targetUrl)}</div>
          <div class="qr-actions">
            <a href="${Core.escapeHtml(targetUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">Test Aç</a>
            <button type="button" class="btn btn-secondary btn-sm" data-copy-qr="${Core.escapeHtml(targetUrl)}">Kopyala</button>
            <button type="button" class="btn btn-secondary btn-sm" data-download-qr="${num}" data-qr-url="${Core.escapeHtml(targetUrl)}">PNG İndir</button>
            <button type="button" class="btn btn-primary btn-sm" data-print-qr="${num}">Yazdır</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- ORDER STATUS UPDATE ----
  async function updateOrderStatus(orderId, newStatus) {
    if (!state.sb || !orderId || !newStatus) return;
    const { error } = await state.sb.rpc('update_order_status', {
      p_order_id: orderId,
      p_status: newStatus
    });
    if (error) {
      Core.showToast('Durum güncellenemedi: ' + error.message);
      return;
    }
    const local = state.orders.find(o => o.id === orderId);
    if (local) {
      local.status = newStatus;
      local.updated_at = new Date().toISOString();
    }
    renderAll();
    const st = STATUS_MAP[newStatus];
    Core.showToast('Sipariş durumu güncellendi: ' + (st ? st.label : newStatus));
  }

  // ---- MENU CRUD MODAL ----
  function openMenuModal(item) {
    state.editingItemId = item ? item.id : null;
    menuModalTitle.textContent = item ? 'Ürünü Düzenle' : 'Yeni Ürün Ekle';
    mCategory.innerHTML = state.categories.map(c =>
      `<option value="${Core.escapeHtml(c.id)}">${Core.escapeHtml(c.title)}</option>`
    ).join('');
    mName.value = item ? item.name : '';
    mCategory.value = item ? item.category_id : (state.categories[0] ? state.categories[0].id : '');
    mPrice.value = item ? String(item.price) : '';
    mTag.value = item && item.tag ? item.tag : '';
    mDesc.value = item ? (item.description || '') : '';
    mImageUrl.value = item && item.image_url ? item.image_url : '';
    mImageFile.value = '';
    mAvailable.checked = item ? Boolean(item.is_available) : true;
    mSort.value = item ? String(item.sort_order || 0) : '0';
    menuModalBackdrop.classList.add('open');
  }

  function closeMenuModal() {
    menuModalBackdrop.classList.remove('open');
    state.editingItemId = null;
  }

  async function saveMenuItem(e) {
    e.preventDefault();
    if (!state.sb) return;
    const price = parseFloat(String(mPrice.value).replace(',', '.'));
    if (!mName.value.trim() || isNaN(price) || price < 0) {
      Core.showToast('Lütfen geçerli bir ürün adı ve fiyat girin.');
      return;
    }

    mSaveBtn.disabled = true;
    mSaveBtn.textContent = 'Kaydediliyor...';
    try {
      let imageUrl = mImageUrl.value.trim() || null;

      // İsteğe bağlı fotoğraf dosyası yükleme (Supabase Storage: menu-images)
      const file = mImageFile.files && mImageFile.files[0];
      if (file) {
        if (file.size > 4 * 1024 * 1024) {
          throw new Error('Fotoğraf boyutu en fazla 4 MB olabilir.');
        }
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const filePath = 'items/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
        const { error: upErr } = await state.sb.storage.from('menu-images').upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });
        if (upErr) throw new Error('Fotoğraf yüklenemedi: ' + upErr.message);
        const { data: pubData } = state.sb.storage.from('menu-images').getPublicUrl(filePath);
        imageUrl = pubData.publicUrl;
      }

      const payload = {
        name: mName.value.trim(),
        category_id: mCategory.value,
        price: Math.round(price * 100) / 100,
        tag: mTag.value.trim() || null,
        description: mDesc.value.trim(),
        image_url: imageUrl,
        is_available: Boolean(mAvailable.checked),
        sort_order: parseInt(mSort.value, 10) || 0
      };

      const res = state.editingItemId
        ? await state.sb.from('menu_items').update(payload).eq('id', state.editingItemId)
        : await state.sb.from('menu_items').insert(payload);

      if (res.error) throw new Error(res.error.message);

      Core.showToast(state.editingItemId ? 'Ürün güncellendi.' : 'Yeni ürün eklendi.');
      closeMenuModal();
      await loadAllData();
    } catch (err) {
      Core.showToast(err.message || 'Ürün kaydedilemedi.');
    } finally {
      mSaveBtn.disabled = false;
      mSaveBtn.textContent = 'Kaydet';
    }
  }

  // ---- REALTIME SUBSCRIPTION ----
  function startRealtime() {
    if (!state.sb) return;
    if (state.realtimeChannel) state.sb.removeChannel(state.realtimeChannel);

    state.realtimeChannel = state.sb
      .channel('admin-live-automation')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'orders' }, async (payload) => {
        const ord = payload.new;
        if (!state.orders.some(o => o.id === ord.id)) {
          state.orders.unshift(ord);
        }
        // Yeni sipariş kalemlerinin yazılmasını kısa bekle ve çek
        setTimeout(async () => {
          await refreshSingleOrderItems(ord.id);
          renderAll();
        }, 350);
        renderAll();
        Sound.playNewOrderBell();
        Core.showToast('Yeni sipariş geldi! Masa ' + ord.table_number + ' (' + ord.order_number + ')', 5000);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'orders' }, (payload) => {
        const upd = payload.new;
        const idx = state.orders.findIndex(o => o.id === upd.id);
        if (idx >= 0) state.orders[idx] = upd;
        else state.orders.unshift(upd);
        renderAll();
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'orders' }, (payload) => {
        state.orders = state.orders.filter(o => o.id !== payload.old.id);
        renderAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, async (payload) => {
        const oid = (payload.new && payload.new.order_id) || (payload.old && payload.old.order_id);
        if (oid) {
          await refreshSingleOrderItems(oid);
          renderAll();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menu_items' }, () => loadAllData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, (payload) => {
        if (payload.new) {
          state.storeSettings = {
            is_open: Boolean(payload.new.is_open),
            closed_message: payload.new.closed_message || state.storeSettings.closed_message
          };
          renderStoreStatus();
        }
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'order_reviews' }, (payload) => {
        if (payload.new && !state.reviews.some(r => r.id === payload.new.id)) {
          state.reviews.unshift(payload.new);
          renderAll();
          Core.showToast('Yeni değerlendirme: ' + payload.new.rating + ' ★ (' + payload.new.order_number + ')', 4200);
        }
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'order_reviews' }, (payload) => {
        if (payload.old) {
          state.reviews = state.reviews.filter(r => r.id !== payload.old.id);
          renderAll();
        }
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setRealtimeStatus(true, 'Canlı Bağlı');
        else setRealtimeStatus(false, 'Bağlanıyor...');
      });
  }

  // ---- AUTH GATE ----
  async function verifyAdminAndEnter(session) {
    if (!session || !session.user) {
      authScreen.style.display = 'grid';
      appShell.style.display = 'none';
      return false;
    }

    const { data: isAdmin, error } = await state.sb.rpc('is_admin');
    if (error || !isAdmin) {
      await state.sb.auth.signOut();
      authErrorAlert.textContent = 'Bu hesabın yönetici yetkisi bulunmuyor. Lütfen Supabase admin_users tablosunda hesabınızı etkinleştirin.';
      authErrorAlert.classList.add('visible');
      authScreen.style.display = 'grid';
      appShell.style.display = 'none';
      return false;
    }

    state.user = session.user;
    adminUserPill.textContent = session.user.email || 'Yönetici';
    authErrorAlert.classList.remove('visible');
    authScreen.style.display = 'none';
    appShell.style.display = 'grid';
    updateSoundBtn();
    await loadAllData();
    startRealtime();
    return true;
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    authErrorAlert.classList.remove('visible');
    if (!state.configured || !state.sb) {
      authErrorAlert.textContent = 'Önce SUPABASE_URL ve SUPABASE_ANON_KEY ayarlarını yapılandırın.';
      authErrorAlert.classList.add('visible');
      return;
    }
    Sound.unlock();
    loginBtn.disabled = true;
    loginBtn.textContent = 'Giriş Yapılıyor...';
    try {
      const { data, error } = await state.sb.auth.signInWithPassword({
        email: loginEmail.value.trim(),
        password: loginPassword.value
      });
      if (error) throw new Error('E-posta veya şifre hatalı.');
      await verifyAdminAndEnter(data.session);
    } catch (err) {
      authErrorAlert.textContent = err.message || 'Giriş yapılamadı.';
      authErrorAlert.classList.add('visible');
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Yönetici Girişi Yap';
    }
  });

  logoutBtn.addEventListener('click', async () => {
    if (state.sb) {
      if (state.realtimeChannel) state.sb.removeChannel(state.realtimeChannel);
      await state.sb.auth.signOut();
    }
    state.user = null;
    loginPassword.value = '';
    authScreen.style.display = 'grid';
    appShell.style.display = 'none';
  });

  // ---- GLOBAL EVENT DELEGATION ----
  document.querySelectorAll('.nav-btn[data-view]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  menuHamburger.addEventListener('click', () => {
    sidebar.classList.add('open');
    sidebarBackdrop.classList.add('open');
  });
  sidebarBackdrop.addEventListener('click', () => {
    sidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('open');
  });

  soundBtn.addEventListener('click', () => {
    const next = !Sound.isEnabled();
    Sound.setEnabled(next);
    updateSoundBtn();
    if (next) {
      Sound.unlock();
      Sound.playNewOrderBell();
      Core.showToast('Yeni sipariş bildirim sesi açıldı.');
    } else {
      Core.showToast('Bildirim sesi kapatıldı.');
    }
  });

  document.getElementById('refreshBtn').addEventListener('click', async () => {
    await loadAllData();
    Core.showToast('Veriler yenilendi.');
  });

  // Order status filters
  document.getElementById('orderStatusChips').addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    state.orderFilterStatus = chip.dataset.status;
    document.querySelectorAll('#orderStatusChips .chip').forEach(c => c.classList.toggle('active', c === chip));
    renderOrders();
  });
  document.getElementById('orderTableFilter').addEventListener('change', e => {
    state.orderFilterTable = e.target.value;
    renderOrders();
  });
  document.getElementById('orderSearchInput').addEventListener('input', e => {
    state.orderSearch = e.target.value;
    renderOrders();
  });
  document.getElementById('orderDateFilter').addEventListener('change', e => {
    state.orderFilterDate = e.target.value || '';
    renderOrders();
  });
  document.getElementById('orderDateTodayBtn').addEventListener('click', () => {
    const today = Charts.toLocalDateKey(new Date());
    state.orderFilterDate = today;
    document.getElementById('orderDateFilter').value = today;
    renderOrders();
  });
  document.getElementById('orderDateClearBtn').addEventListener('click', () => {
    state.orderFilterDate = '';
    document.getElementById('orderDateFilter').value = '';
    renderOrders();
  });

  // Daily Sales Report date controls
  const reportDateInput = document.getElementById('reportDateInput');
  reportDateInput.value = state.reportDate;
  reportDateInput.addEventListener('change', e => {
    state.reportDate = e.target.value || Charts.toLocalDateKey(new Date());
    renderReports();
  });
  document.getElementById('reportTodayBtn').addEventListener('click', () => {
    state.reportDate = Charts.toLocalDateKey(new Date());
    reportDateInput.value = state.reportDate;
    renderReports();
  });

  // Store Open/Closed controls
  async function updateStoreStatus(nextOpen, customMsg) {
    if (!state.sb) return;
    const msgVal = customMsg != null ? customMsg : document.getElementById('storeClosedMessageInput').value.trim();
    const { data, error } = await state.sb.rpc('set_store_status', {
      p_is_open: Boolean(nextOpen),
      p_closed_message: msgVal || null
    });
    if (error) {
      Core.showToast('İşletme durumu güncellenemedi: ' + error.message, 4500);
      return;
    }
    state.storeSettings = {
      is_open: Boolean(data ? data.is_open : nextOpen),
      closed_message: (data && data.closed_message) || msgVal || state.storeSettings.closed_message
    };
    renderStoreStatus();
    Core.showToast(state.storeSettings.is_open ? 'İşletme açıldı! Sipariş alımı aktif.' : 'İşletme kapatıldı. Yeni siparişler durduruldu.');
  }

  document.getElementById('storeStatusToggle').addEventListener('click', () => {
    updateStoreStatus(!state.storeSettings.is_open);
  });
  document.getElementById('storeControlActionBtn').addEventListener('click', () => {
    updateStoreStatus(!state.storeSettings.is_open);
  });
  document.getElementById('storeMessageForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    await updateStoreStatus(state.storeSettings.is_open, document.getElementById('storeClosedMessageInput').value.trim());
  });

  // Status changes & table jumps (delegated across entire app)
  document.addEventListener('change', e => {
    const sel = e.target.closest('[data-status-select]');
    if (sel) updateOrderStatus(sel.dataset.statusSelect, sel.value);
  });

  document.addEventListener('click', async e => {
    const quick = e.target.closest('[data-quick-status]');
    if (quick) {
      updateOrderStatus(quick.dataset.orderId, quick.dataset.quickStatus);
      return;
    }

    const filterTable = e.target.closest('[data-filter-table]');
    if (filterTable) {
      state.orderFilterTable = filterTable.dataset.filterTable;
      state.orderFilterStatus = 'all';
      document.getElementById('orderTableFilter').value = state.orderFilterTable;
      document.querySelectorAll('#orderStatusChips .chip').forEach(c => c.classList.toggle('active', c.dataset.status === 'all'));
      switchView('orders');
      renderOrders();
      return;
    }

    const editBtn = e.target.closest('[data-edit-item]');
    if (editBtn) {
      const item = state.menuItems.find(i => i.id === editBtn.dataset.editItem);
      if (item) openMenuModal(item);
      return;
    }

    const toggleBtn = e.target.closest('[data-toggle-item]');
    if (toggleBtn) {
      const avail = toggleBtn.dataset.nextAvail === 'true';
      const { error } = await state.sb.from('menu_items').update({ is_available: avail }).eq('id', toggleBtn.dataset.toggleItem);
      if (error) Core.showToast('Güncellenemedi: ' + error.message);
      else {
        Core.showToast(avail ? 'Ürün satışa açıldı.' : 'Ürün satışa kapatıldı.');
        await loadAllData();
      }
      return;
    }

    const delBtn = e.target.closest('[data-delete-item]');
    if (delBtn) {
      if (!confirm('"' + delBtn.dataset.itemName + '" ürününü silmek istediğinize emin misiniz?')) return;
      const { error } = await state.sb.from('menu_items').delete().eq('id', delBtn.dataset.deleteItem);
      if (error) Core.showToast('Silinemedi: ' + error.message);
      else {
        Core.showToast('Ürün silindi.');
        await loadAllData();
      }
      return;
    }

    const copyQr = e.target.closest('[data-copy-qr]');
    if (copyQr) {
      try {
        await navigator.clipboard.writeText(copyQr.dataset.copyQr);
        Core.showToast('QR bağlantısı kopyalandı.');
      } catch (_) {
        Core.showToast('Kopyalama yapılamadı.');
      }
      return;
    }

    const dlQr = e.target.closest('[data-download-qr]');
    if (dlQr) {
      QR.downloadPng(dlQr.dataset.qrUrl, Number(dlQr.dataset.downloadQr));
      return;
    }

    const printQr = e.target.closest('[data-print-qr]');
    if (printQr) {
      QR.printSingle(Number(printQr.dataset.printQr));
    }
  });

  // Menu Management controls
  document.getElementById('menuCatFilter').addEventListener('change', e => {
    state.menuFilterCat = e.target.value;
    renderMenuManagement();
  });
  document.getElementById('addMenuItemBtn').addEventListener('click', () => openMenuModal(null));
  document.getElementById('menuModalClose').addEventListener('click', closeMenuModal);
  document.getElementById('menuModalCancel').addEventListener('click', closeMenuModal);
  menuModalBackdrop.addEventListener('click', e => { if (e.target === menuModalBackdrop) closeMenuModal(); });
  menuItemForm.addEventListener('submit', saveMenuItem);

  // QR controls
  document.getElementById('qrGenerateBtn').addEventListener('click', () => {
    const val = document.getElementById('qrBaseUrlInput').value.trim();
    if (!val) return;
    QR.saveBaseUrl(val);
    renderQrGrid();
    Core.showToast('QR kodlar güncellendi.');
  });
  document.getElementById('qrPrintAllBtn').addEventListener('click', () => QR.printAll());

  // Init
  async function init() {
    const res = await Core.getAdminSupabase();
    state.sb = res.client;
    state.configured = res.configured;
    state.config = res.config;

    if (!res.configured || !res.client) {
      authSetupAlert.classList.add('visible');
      return;
    }

    const { data } = await state.sb.auth.getSession();
    await verifyAdminAndEnter(data.session);
  }

  init();
})();
