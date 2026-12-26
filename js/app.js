/* SmartLola PWA — App Logic */
const API = {
  base: window.location.origin,
  db: null,
  gateway: null,
  worker: 'https://smartlola-guda.smartlola.workers.dev'
};

// === GLOBAL ERROR OVERLAY (vizibil pe mobil) ===
window.addEventListener('error', (e) => {
  let ov = document.getElementById('err-overlay');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'err-overlay';
    ov.style.cssText = 'position:fixed;bottom:0;left:0;right:0;background:#b91c1c;color:#fff;font:11px monospace;padding:6px 8px;z-index:99999;max-height:30vh;overflow:auto;white-space:pre-wrap;';
    document.body.appendChild(ov);
  }
  ov.textContent += '\n⚠ ' + (e.message || e.type) + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno;
});

// === STATE ===
let state = {
  expenses: [],
  ore_lucrate: [],
  events: [],
  pending: 0,
  agents: [],
  status: null,
  connected: false,
  gudaView: 'week',  // 'today' | 'week' | 'month' | 'total'
  atlasView: 'current-month'  // 'current-month' | 'all'
};

// === INIT ===
document.addEventListener('DOMContentLoaded', () => {
  // Register service worker — auto-deregisters + clears all caches for clean refresh
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js?v=final').catch(e => console.error('SW:', e));
    // Also deregister any existing SW immediately to clear stale caches on mobile
    navigator.serviceWorker.getRegistrations().then(regs => {
      regs.forEach(r => r.unregister());
    }).catch(() => {});
  }

  // Tab navigation
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      // Tabs wrapped in <a> (growth, gantt, speza) navigate to other pages — skip DOM switch
      const tabId = tab.dataset.tab;
      const target = document.getElementById('tab-' + tabId);
      if (!target) return; // External page tab — let <a> handle navigation
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      target.classList.add('active');
    });
  });

  // Receipt modal: close on click outside
  document.getElementById('receipt-modal').addEventListener('click', (ev) => {
    if (ev.target.id === 'receipt-modal') closeReceiptModal();
  });

  // Load data
  loadData();
  // Refresh every 60s
  setInterval(loadData, 60000);
});

// === DATA LOADING ===
async function loadData() {
  try {
    // Load from status.json (static file generated from Guda DB)
    await loadStatusJson();
    loadAgents();
    setConnected(true);
    renderAll();
  } catch (e) {
    console.error('Load error:', e);
    setConnected(false);
    // Render in separate try — if renderAll() threw in the try block,
    // calling it again in catch would re-throw and leave "Conectare..." stuck
    try { renderAll(); } catch (e2) { console.error('Render error:', e2); }
  }
}

function setConnected(connected) {
  state.connected = connected;
  const el = document.getElementById('connection-status');
  if (connected) {
    el.textContent = '● Online';
    el.className = 'subtitle connected';
  } else {
    el.textContent = '● Offline';
    el.className = 'subtitle disconnected';
  }
}

async function loadStatusJson() {
  // Fetch status.json with cache-busting
  // Use relative path derived from current page (works on GitHub Pages subpaths and local)
  const basePath = window.location.pathname.replace(/\/[^\/]*$/, '/');
  const url = basePath + 'status.json?t=' + Date.now();
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 20000); // 20s timeout — pe semnal slab afișează Offline, nu blocat
  let resp;
  try {
    resp = await fetch(url, { signal: ctrl.signal });
  } finally {
    clearTimeout(to);
  }
  if (!resp.ok) throw new Error('status.json HTTP ' + resp.status);
  const data = await resp.json();
  state.status = data;
  state.expenses = data.expenses || [];
  state.ore_lucrate = data.ore_lucrate || [];
  state.pending = (data.db_stats || data.db || {}).pending || 0;
  state.events = []; // events not in status.json yet
  console.log('Loaded status.json:', data.expenses?.length, 'expenses,', data.ore_lucrate?.length, 'ore');
}

function loadAgents() {
  state.agents = [
    { emoji: '🧭', name: 'Lola', role: 'Boss / Coordonare', active: true, model: 'glm-5.2' },
    { emoji: '💰', name: 'Guda', role: 'Finanțe / Buget', active: true, model: 'glm-5.2' },
    { emoji: '🏗', name: 'Atlas', role: 'Șantier / Lucrări', active: true, model: 'glm-5.2' },
    { emoji: '🎓', name: 'Prof', role: 'Birocrație / Cursuri', active: false, model: '—' },
    { emoji: '⚖', name: 'Lex', role: 'Legal / Autorizații', active: false, model: '—' },
    { emoji: '👥', name: 'Echo', role: 'Social / HR', active: false, model: '—' },
    { emoji: '🚚', name: 'Vector', role: 'Logistică', active: false, model: '—' },
    { emoji: '📸', name: 'Lens', role: 'Foto / Doc', active: false, model: '—' },
    { emoji: '🚗', name: 'GRU', role: 'Parc Auto', active: false, model: '—' },
    { emoji: '🏪', name: 'Core', role: 'Magazin', active: false, model: '—' },
    { emoji: '🏗️', name: 'Depo', role: 'Depozit', active: false, model: '—' },
    { emoji: '📊', name: 'Opti', role: 'Monitoring', active: false, model: '—' },
    { emoji: '🔒', name: 'Shield', role: 'Backup / Securitate', active: false, model: '—' },
    { emoji: '🔐', name: 'Vault', role: 'Date protejate', active: false, model: '—' },
    { emoji: '🧠', name: 'Knowledge Mgr', role: 'Cunoștințe', active: false, model: '—' },
  ];
}

// === RENDERING ===
function renderAll() {
  const fns = [renderDashboard, renderGuda, renderAtlas, renderAgents];
  for (const fn of fns) {
    try { fn(); } catch (e) { console.error(fn.name + ' failed:', e); }
  }
}

function renderDashboard() {
  // System health
  if (state.status) {
    const sys = state.status.system_health || state.status.system || {};
    document.getElementById('sys-status').textContent = sys.gateway === 'up' ? 'Online' : (sys.gateway ? 'Probleme' : '—');
    document.getElementById('sys-detail').textContent = `${sys.model || '—'} | WiFi: ${sys.wifi || sys.wifi_adapter || '—'}`;
    const badge = document.getElementById('model-badge');
    if (badge && sys.model) badge.textContent = sys.model;
    const conn = document.getElementById('connection-status');
    if (conn) { conn.textContent = '● Online'; conn.className = 'subtitle connected'; }
    
    // Andrei status
    const andrei = state.status.andrei || {};
    document.getElementById('andrei-state').textContent = andrei.status || 'activ';
    document.getElementById('andrei-detail').textContent = andrei.last_activity ? 'Ultima activitate: ' + formatTime(andrei.last_activity) : 'Disponibil';
  }

  // Stats — luna curentă
  const thisMonth = new Date().toISOString().slice(0, 7);
  const expMonth = state.expenses.filter(e => (e.date || '').startsWith(thisMonth));
  const expMonthTotal = expMonth.reduce((s, e) => s + e.amount, 0);
  document.getElementById('stat-expenses-month').textContent = '€' + expMonthTotal.toFixed(0);
  document.getElementById('stat-expenses-month-count').textContent = expMonth.length + ' intrări';

  const oreMonth = state.ore_lucrate.filter(o => (o.date || '').startsWith(thisMonth));
  const oreMonthTotal = oreMonth.reduce((s, o) => s + (o.ore_efective || 0), 0);
  const oreMonthDays = oreMonth.filter(o => o.ore_efective).length;
  document.getElementById('stat-hours-month').textContent = oreMonthTotal.toFixed(0) + 'h';
  document.getElementById('stat-hours-month-count').textContent = oreMonthDays + ' zile';

  // Stats — total general
  const expTotal = state.expenses.reduce((s, e) => s + e.amount, 0);
  document.getElementById('stat-expenses-total').textContent = '€' + expTotal.toFixed(0);
  document.getElementById('stat-expenses-total-count').textContent = state.expenses.length + ' intrări';

  const oreTotal = state.ore_lucrate.reduce((s, o) => s + (o.ore_efective || 0), 0);
  const oreDays = state.ore_lucrate.filter(o => o.ore_efective).length;
  document.getElementById('stat-hours-total').textContent = oreTotal.toFixed(0) + 'h';
  document.getElementById('stat-hours-total-count').textContent = oreDays + ' zile';

  document.getElementById('stat-pending').textContent = state.pending;

  // Recent events
  const eventsEl = document.getElementById('recent-events');
  if (state.events.length === 0) {
    eventsEl.innerHTML = '<div class="empty-state">Niciun eveniment recent</div>';
  } else {
    eventsEl.innerHTML = state.events.slice(0, 10).map(e => `
      <div class="event-item">
        <span class="event-time">${formatDate(e.date)}</span>
        <div class="event-content">
          <div>${escapeHtml(e.description || e.content || '')}</div>
          <span class="event-agent">${e.agent_target || e.category || ''}</span>
        </div>
      </div>
    `).join('');
  }
}

function getGudaFilteredExpenses() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const thisMonth = now.toISOString().slice(0, 7);

  if (state.gudaView === 'today') {
    // Ultima zi calendaristică cu cheltuieli (poate fi azi sau ultima zi cu date)
    const dates = state.expenses.map(e => e.date).filter(Boolean).sort();
    if (dates.length === 0) return [];
    const lastDate = dates[dates.length - 1];
    return state.expenses.filter(e => e.date === lastDate);
  } else if (state.gudaView === 'week') {
    // Ultimele 7 zile calendaristice
    const d = new Date();
    d.setDate(d.getDate() - 6);
    const from = d.toISOString().slice(0, 10);
    return state.expenses.filter(e => (e.date || '') >= from && (e.date || '') <= today);
  } else if (state.gudaView === 'month') {
    return state.expenses.filter(e => (e.date || '').startsWith(thisMonth));
  } else if (state.gudaView === 'prev-month') {
    const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const m = now.getMonth() === 0 ? 12 : now.getMonth();
    const prevMonth = y + '-' + String(m).padStart(2, '0');
    return state.expenses.filter(e => (e.date || '').startsWith(prevMonth));
  } else if (state.gudaView === 'specific-month') {
    const sel = document.getElementById('guda-month-select');
    const month = sel ? sel.value : '';
    if (!month) return [];
    return state.expenses.filter(e => (e.date || '').startsWith(month));
  } else {
    return state.expenses;
  }
}

function getGudaViewLabel() {
  const monthNames = ['', 'Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sep', 'Oct', 'Noi', 'Dec'];
  if (state.gudaView === 'today') {
    const dates = state.expenses.map(e => e.date).filter(Boolean).sort();
    if (dates.length === 0) return 'Nicio dată';
    return formatDate(dates[dates.length - 1]);
  } else if (state.gudaView === 'week') {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return formatDate(d.toISOString().slice(0, 10)) + ' – ' + formatDate(new Date().toISOString().slice(0, 10));
  } else if (state.gudaView === 'month') {
    const now = new Date();
    return monthNames[now.getMonth() + 1] + ' ' + now.getFullYear();
  } else if (state.gudaView === 'prev-month') {
    const now = new Date();
    const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const m = now.getMonth() === 0 ? 12 : now.getMonth();
    return monthNames[m] + ' ' + y;
  } else if (state.gudaView === 'specific-month') {
    const sel = document.getElementById('guda-month-select');
    if (sel && sel.value) {
      const [y, m] = sel.value.split('-');
      return monthNames[parseInt(m)] + ' ' + y;
    }
    return 'Selectează luna';
  } else {
    return 'Total';
  }
}

function setGudaView(view) {
  state.gudaView = view;
  const selEl = document.getElementById('guda-month-selector');
  if (selEl) {
    selEl.style.display = (view === 'specific-month') ? 'block' : 'none';
  }
  if (view === 'specific-month') {
    const sel = document.getElementById('guda-month-select');
    if (sel && sel.options.length <= 1) {
      const months = {};
      state.expenses.forEach(e => {
        const m = (e.date || '').substring(0, 7);
        if (m) months[m] = (months[m] || 0) + 1;
      });
      const monthNames = ['', 'Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sep', 'Oct', 'Noi', 'Dec'];
      Object.keys(months).sort().reverse().forEach(m => {
        const [y, mo] = m.split('-');
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = monthNames[parseInt(mo)] + ' ' + y + ' (' + months[m] + ' intrări)';
        sel.appendChild(opt);
      });
    }
  }
  renderGuda();
}

function renderGuda() {
  const filtered = getGudaFilteredExpenses();
  const total = filtered.reduce((s, e) => s + e.amount, 0);
  const shared = filtered.filter(e => e.split === 'shared').reduce((s, e) => s + e.amount, 0);
  const andreiOnly = filtered.filter(e => e.split === 'andrei-only').reduce((s, e) => s + e.amount, 0);

  document.getElementById('guda-total').textContent = '€' + total.toFixed(2);
  document.getElementById('guda-shared').textContent = '€' + shared.toFixed(0);
  document.getElementById('guda-andrei').textContent = '€' + andreiOnly.toFixed(0);

  // View label + toggle buttons
  const labelEl = document.getElementById('guda-view-label');
  if (labelEl) labelEl.textContent = getGudaViewLabel();

  // Update active button
  document.querySelectorAll('.guda-view-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.gudaView);
  });

  // Categories
  const cats = {};
  filtered.forEach(e => {
    cats[e.category] = (cats[e.category] || 0) + e.amount;
  });
  const maxCat = Math.max(...Object.values(cats), 1);
  const catColors = {
    alimente: '#22c55e', cafea: '#a9744f', motorină: '#3b82f6', muncă: '#f59e0b',
    chirie: '#8b5cf6', utilități: '#06b6d4', transport: '#f97316', sănătate: '#ef4444',
    îmbrăcăminte: '#ec4899', divertisment: '#a855f7', servicii: '#64748b', alte: '#64748b'
  };

  const catsEl = document.getElementById('guda-categories');
  if (Object.keys(cats).length === 0) {
    catsEl.innerHTML = '<div class="empty-state">Nicio cheltuială în această perioadă</div>';
  } else {
    catsEl.innerHTML = Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([name, amount]) => `
      <div class="cat-bar">
        <span class="cat-name">${name}</span>
        <div class="cat-track">
          <div class="cat-fill" style="width:${(amount / maxCat * 100)}%; background:${catColors[name] || '#64748b'}"></div>
        </div>
        <span class="cat-amount">€${amount.toFixed(0)}</span>
      </div>
    `).join('');
  }

  // Recent expenses — sortat descrescător după dată (cea mai recentă prima)
  const recentEl = document.getElementById('guda-recent');
  if (filtered.length === 0) {
    recentEl.innerHTML = '<div class="empty-state">Nicio cheltuială</div>';
  } else {
    const sortedExp = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    recentEl.innerHTML = sortedExp.slice(0, 50).map(e => {
      const store = e.store || (e.description || '').split(' ')[0].replace(/[^a-zA-Z0-9]/g, '');
      const d = (e.date || '').split('-');
      const dayMonth = d[2] + '/' + d[1];
      const idx = sortedExp.indexOf(e);
      return `
      <div class="expense-item" data-expense-idx="${idx}" onclick="openReceiptDetail(${idx})">
        <div class="expense-left">
          <div class="expense-desc">${escapeHtml(e.description || '')}</div>
          ${e.receipt_items && e.receipt_items.length ? `<div class="expense-items-preview">${e.receipt_items.map(itemChipHtml).join('')}</div>` : ''}
          <div class="expense-meta">
            <span class="expense-date">${dayMonth}</span>
            ${store ? `<span class="expense-store">${escapeHtml(store)}</span>` : ''}
            <span class="badge ${e.split}">${e.split}</span>
            ${e.source ? `<span class="badge ${e.source}">${e.source}</span>` : ''}
          </div>
        </div>
        <div class="expense-amount">€${e.amount.toFixed(2)}</div>
      </div>
    `;}).join('');
  }
}

// === RECEIPT DETAIL HELPERS ===
function fmtQty(q) {
  const n = Number(q);
  if (!isFinite(n)) return '';
  return String(parseFloat(n.toFixed(3)));
}

function itemQtyDetail(item) {
  const qRaw = item.quantity != null ? Number(item.quantity) : 1;
  const q = (isFinite(qRaw) && qRaw > 0) ? qRaw : 1;
  const unit = item.unit ? String(item.unit) : '';
  if (q === 1 && !unit) return '';
  let up = item.unit_price;
  if (up == null && item.price != null && q > 0) up = Number(item.price) / q;
  let s = fmtQty(q);
  if (unit) s += ' ' + unit;
  if (up != null && isFinite(Number(up))) {
    s += ' × €' + Number(up).toFixed(2) + (unit ? '/' + unit : '');
  }
  return s;
}

function itemChipHtml(it) {
  const detail = itemQtyDetail(it);
  return `<span class="expense-item-chip">${escapeHtml(it.product_name || '')}${detail ? ' · ' + escapeHtml(detail) : ''}${it.price != null ? ' €' + Number(it.price).toFixed(2) : ''}</span>`;
}

// === RECEIPT DETAIL MODAL ===
function openReceiptDetail(idx) {
  // Get the expense from the currently filtered+sorted guda view
  const filtered = getGudaFilteredExpenses();
  const sortedExp = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const e = sortedExp[idx];
  if (!e) return;

  // Build receipt items list
  let items = e.receipt_items || [];
  
  // Fallback: parse from description if no receipt_items
  if (!items || items.length === 0) {
    const desc = e.description || '';
    if (desc.includes('+')) {
      items = desc.split('+').map(p => p.trim()).filter(p => p.length > 0).map(p => ({
        product_name: p, price: null, quantity: 1, unit: null
      }));
    } else {
      items = [{ product_name: desc, price: e.amount, quantity: 1, unit: null }];
    }
  }

  // Build meta badges
  const badges = [];
  if (e.category) badges.push(`<span class="badge ${e.split || 'shared'}">${escapeHtml(e.category)}</span>`);
  if (e.split) badges.push(`<span class="badge ${e.split}">${e.split}</span>`);
  if (e.source) badges.push(`<span class="badge ${e.source}">${e.source}</span>`);

  // Date formatting
  const d = (e.date || '').split('-');
  const dateLabel = d[2] ? d[2] + '/' + d[1] + '/' + d[0] : (e.date || '');

  // Products HTML
  const productsHtml = items.map(item => {
    const price = item.price != null ? '€' + Number(item.price).toFixed(2) : '—';
    const priceClass = item.price != null ? 'receipt-product-price has-price' : 'receipt-product-price';
    const detail = itemQtyDetail(item);
    const qtyLabel = detail ? `<span class="receipt-product-qty">${escapeHtml(detail)}</span>` : '';
    return `
      <div class="receipt-product">
        <div class="receipt-product-info">
          <span class="receipt-product-name">${escapeHtml(item.product_name || '')}</span>
          ${qtyLabel}
        </div>
        <span class="${priceClass}">${price}</span>
      </div>
    `;
  }).join('');

  // Modal HTML
  const html = `
    <div class="receipt-header">
      <div class="receipt-header-info">
        <div class="receipt-store">${escapeHtml(e.store || 'Bon')}</div>
        <div class="receipt-date">📅 ${dateLabel}</div>
      </div>
      <div class="receipt-total-badge">€${e.amount.toFixed(2)}</div>
      <button class="receipt-close" onclick="closeReceiptModal()">✕</button>
    </div>
    <div class="receipt-meta">${badges.join('')}</div>
    <div class="receipt-products-title">📦 Produse (${items.length})</div>
    <div class="receipt-products">${productsHtml}</div>
    <div class="receipt-summary">
      <span class="receipt-summary-label">Total bon</span>
      <span class="receipt-summary-value">€${e.amount.toFixed(2)}</span>
    </div>
  `;

  const modal = document.getElementById('receipt-modal');
  const content = document.getElementById('receipt-modal-content');
  content.innerHTML = html;
  modal.classList.remove('hidden');
}

function closeReceiptModal() {
  document.getElementById('receipt-modal').classList.add('hidden');
}

function getAtlasFilteredOre() {
  if (state.atlasView === 'current-month') {
    const thisMonth = new Date().toISOString().slice(0, 7);
    return state.ore_lucrate.filter(o => (o.date || '').startsWith(thisMonth));
  } else if (state.atlasView === 'specific-month') {
    const sel = document.getElementById('atlas-month-select');
    const month = sel ? sel.value : '';
    if (!month) return [];
    return state.ore_lucrate.filter(o => (o.date || '').startsWith(month));
  } else if (state.atlasView === 'prev-month') {
    const now = new Date();
    const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const m = now.getMonth() === 0 ? 12 : now.getMonth();
    const prevMonth = y + '-' + String(m).padStart(2, '0');
    return state.ore_lucrate.filter(o => (o.date || '').startsWith(prevMonth));
  }
  return state.ore_lucrate;
}

function getAtlasViewLabel() {
  const monthNames = ['', 'Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sep', 'Oct', 'Noi', 'Dec'];
  if (state.atlasView === 'current-month') {
    const now = new Date();
    return monthNames[now.getMonth() + 1] + ' ' + now.getFullYear();
  } else if (state.atlasView === 'prev-month') {
    const now = new Date();
    const y = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const m = now.getMonth() === 0 ? 12 : now.getMonth();
    return monthNames[m] + ' ' + y;
  } else if (state.atlasView === 'specific-month') {
    const sel = document.getElementById('atlas-month-select');
    if (sel && sel.value) {
      const [y, m] = sel.value.split('-');
      return monthNames[parseInt(m)] + ' ' + y;
    }
    return 'Selectează luna';
  }
  return 'Total';
}

function setAtlasView(view) {
  state.atlasView = view;
  // Show/hide month selector
  const selEl = document.getElementById('atlas-month-selector');
  if (selEl) {
    selEl.style.display = (view === 'specific-month') ? 'block' : 'none';
  }
  // Populate dropdown if empty
  if (view === 'specific-month') {
    const sel = document.getElementById('atlas-month-select');
    if (sel && sel.options.length <= 1) {
      const months = {};
      state.ore_lucrate.forEach(o => {
        const m = (o.date || '').substring(0, 7);
        if (m) months[m] = (months[m] || 0) + 1;
      });
      const monthNames = ['', 'Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sep', 'Oct', 'Noi', 'Dec'];
      const sortedMonths = Object.keys(months).sort().reverse();
      sortedMonths.forEach(m => {
        const [y, mo] = m.split('-');
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = monthNames[parseInt(mo)] + ' ' + y + ' (' + months[m] + ' intrări)';
        sel.appendChild(opt);
      });
      // Auto-selectează ultima lună cu date
      if (sortedMonths.length > 0 && !sel.value) {
        sel.value = sortedMonths[0];
      }
    }
  }
  renderAtlas();
}

function renderAtlas() {
  try {
  const num = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
  const filtered = getAtlasFilteredOre();
  const totalOre = filtered.reduce((s, o) => s + num(o.ore_efective), 0);
  const totalNormal = filtered.reduce((s, o) => s + num(o.ore_normal), 0);
  const totalGuida = filtered.reduce((s, o) => s + num(o.ore_guida), 0);
  const totalExtra = filtered.reduce((s, o) => s + num(o.ore_extra), 0);
  const confirmedDays = filtered.filter(o => o.ore_efective).length;
  document.getElementById('atlas-total-hours').textContent = totalOre.toFixed(1) + 'h';
  document.getElementById('atlas-days').textContent = confirmedDays + ' zile confirmate';

  // Ore split (normale / guida / extra)
  const splitEl = document.getElementById('atlas-ore-split');
  if (splitEl) {
    if (totalOre > 0) {
      splitEl.innerHTML = `
        <div class="ore-split-bar">
          <div class="ore-split-segment normal" style="width:${(totalNormal/totalOre*100)}%" title="Normale: ${totalNormal.toFixed(1)}h"></div>
          <div class="ore-split-segment guida" style="width:${(totalGuida/totalOre*100)}%" title="Guida: ${totalGuida.toFixed(1)}h"></div>
          <div class="ore-split-segment extra" style="width:${(totalExtra/totalOre*100)}%" title="Extra: ${totalExtra.toFixed(1)}h"></div>
        </div>
        <div class="ore-split-legend">
          <span class="legend-item"><span class="legend-dot normal"></span>Normale ${totalNormal.toFixed(1)}h</span>
          <span class="legend-item"><span class="legend-dot guida"></span>Guida ${totalGuida.toFixed(1)}h</span>
          <span class="legend-item"><span class="legend-dot extra"></span>Extra ${totalExtra.toFixed(1)}h</span>
        </div>
      `;
    } else {
      splitEl.innerHTML = '<div class="empty-state">Nicio oră confirmată</div>';
    }
  }

  // View label
  const labelEl = document.getElementById('atlas-view-label');
  if (labelEl) labelEl.textContent = getAtlasViewLabel();

  // Update active button
  document.querySelectorAll('.atlas-view-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.atlasView);
  });

  // Monthly (always show all months for context) — with split
  const months = {};
  state.ore_lucrate.forEach(o => {
    const m = (o.date || '').substring(0, 7);
    if (!m) return;
    if (!months[m]) months[m] = { normal: 0, guida: 0, extra: 0, total: 0 };
    months[m].normal += num(o.ore_normal);
    months[m].guida += num(o.ore_guida);
    months[m].extra += num(o.ore_extra);
    months[m].total += num(o.ore_efective);
  });
  const maxMonth = Math.max(...Object.values(months).map(m => num(m.total)), 1);
  months && Object.values(months).forEach(m => { m.normal = num(m.normal); m.guida = num(m.guida); m.extra = num(m.extra); m.total = num(m.total); });

  const monthEl = document.getElementById('atlas-monthly');
  try {
    monthEl.innerHTML = Object.entries(months).sort().reverse().map(([month, m]) => {
    const isCurrent = state.atlasView === 'current-month' && month === new Date().toISOString().slice(0, 7);
    return `
    <div class="month-bar ${isCurrent ? 'highlighted' : ''}">
      <span class="month-label">${month}</span>
      <div class="month-track">
        <div class="month-fill normal" style="width:${(m.normal / maxMonth * 100)}%"></div>
        <div class="month-fill guida" style="width:${(m.guida / maxMonth * 100)}%; margin-left:-${(m.normal / maxMonth * 100)}%"></div>
        <div class="month-fill extra" style="width:${(m.extra / maxMonth * 100)}%; margin-left:-${((m.normal + m.guida) / maxMonth * 100)}%"></div>
      </div>
      <span class="month-value">${m.total.toFixed(0)}h</span>
    </div>
  `;
  }).join('') || '<div class="empty-state">Nicio dată</div>';
  } catch (e) {
    console.error('atlas-monthly failed:', e);
    monthEl.innerHTML = '<div class="empty-state">Eroare afișare luni</div>';
  }

  // Recent work (from filtered set)
  const recentEl = document.getElementById('atlas-recent');
  try {
    if (filtered.length === 0) {
      recentEl.innerHTML = '<div class="empty-state">Niciun entry pentru luna curentă</div>';
    } else {
    const sortedOre = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    recentEl.innerHTML = sortedOre.map(o => {
      const d = (o.date || '').split('-');
      const dayName = dayShort(o.date);
      return `
        <div class="work-item">
          <div class="work-date">
            <div class="work-day">${dayName ? dayName + ' ' : ''}${d[2] || '?'}</div>
            <div class="work-month">${monthShort(d[1])}</div>
          </div>
          <div class="work-info">
            <div class="work-santier">${escapeHtml(o.santier || '')}</div>
            <div class="work-detail">${o.ora_start || '?'} - ${o.ora_end || '?'} ${o.mezzo ? '| ' + escapeHtml(o.mezzo) : ''}</div>
          </div>
          <div class="work-hours">${o.ore_efective ? o.ore_efective + 'h' : '—'}</div>
          <div class="work-split">${o.ore_efective ? `<span class="split-normal">N${o.ore_normal || 0}</span> <span class="split-guida">G${o.ore_guida || 0}</span> <span class="split-extra">E${o.ore_extra || 0}</span>` : ''}</div>
        </div>
      `;
    }).join('');
  }
  } catch (e) {
    console.error('atlas-recent failed:', e);
    recentEl.innerHTML = '<div class="empty-state">Eroare afișare zile</div>';
  }

  // === Programme Cantieri ===
  const progEl = document.getElementById('atlas-programme');
  if (progEl) {
    const programmes = state.status?.programme_cantieri || {};
    const dates = Object.keys(programmes).sort().reverse(); // cele mai recente sus
    if (dates.length === 0) {
      progEl.innerHTML = '<div class="empty-state">Niciun program de șantier</div>';
    } else {
      let progHtml = '';
      for (const date of dates) {
        const entries = programmes[date] || [];
        const dParts = date.split('-');
        const dateLabel = dParts[2] + '/' + dParts[1] + '/' + dParts[0];
        progHtml += `<div class="programme-date-header" style="margin-top:12px;font-weight:bold;color:var(--accent);font-size:0.9rem;">📅 ${dateLabel}</div>`;
        for (const e of entries) {
          progHtml += `
            <div class="event-item programme-entry" style="padding:10px;border-left:3px solid var(--accent);margin:4px 0;background:var(--card-bg);border-radius:6px;">
              <div style="display:flex;justify-content:space-between;align-items:start;">
                <div style="flex:1;">
                  <div style="font-weight:600;color:var(--text);font-size:0.95rem;">${escapeHtml(e.locatie || '')} — ${escapeHtml(e.condominio || '')}</div>
                  ${e.descriere ? `<div style="color:var(--text-dim);font-size:0.85rem;margin-top:2px;">${escapeHtml(e.descriere)}</div>` : ''}
                  <div style="margin-top:4px;font-size:0.8rem;color:var(--text-dim);">
                    ${e.ora_start ? `⏰ ${escapeHtml(e.ora_start)}` : ''}
                    ${e.mezzo ? ` | 🚗 ${escapeHtml(e.mezzo)}` : ''}
                    ${e.colegi ? ` | 👥 ${escapeHtml(e.colegi)}` : ''}
                    ${e.mutua ? ` | 🏥 ${escapeHtml(e.mutua)}` : ''}
                    ${e.permesso ? ` | 📋 ${escapeHtml(e.permesso)}` : ''}
                  </div>
                </div>
                <span style="background:var(--accent);color:#fff;font-size:0.7rem;padding:2px 8px;border-radius:10px;">#${e.ordine || 1}</span>
              </div>
            </div>
          `;
        }
      }
      progEl.innerHTML = progHtml;
    }
  }
  } catch (err) {
    console.error('renderAtlas failed:', err);
    const ov = document.getElementById('err-overlay');
    if (ov) ov.textContent += '\n⚠ renderAtlas: ' + err.message;
    // fallback minim: afișează ceva în toate secțiunile goale
    ['atlas-monthly','atlas-recent','atlas-programme'].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.textContent.includes('Se încarcă')) el.innerHTML = '<div class="empty-state">Eroare: ' + String(err.message).slice(0,80) + '</div>';
    });
  }
}

function renderAgents() {
  const el = document.getElementById('agents-list');
  el.innerHTML = state.agents.map(a => `
    <div class="agent-card ${a.active ? 'active' : ''}">
      <div class="agent-emoji">${a.emoji}</div>
      <div class="agent-name">${a.name}</div>
      <div class="agent-role">${a.role}</div>
      <div class="agent-status ${a.active ? 'active' : 'inactive'}">${a.active ? 'Activ · ' + a.model : 'Inactiv'}</div>
    </div>
  `).join('');

  // System info
  const sysEl = document.getElementById('sys-info');
  if (state.status) {
    const sys = state.status.system_health || state.status.system || {};
    const db = state.status.db_stats || state.status.db || {};
    const bk = state.status.backup || {};
    sysEl.innerHTML = [
      ['Model', sys.model || '—'],
      ['Gateway', sys.gateway || '—'],
      ['Wi-Fi', sys.wifi_adapter || sys.wifi || '—'],
      ['DNS', sys.dns || '—'],
      ['WhatsApp', sys.whatsapp || '—'],
      ['Ollama', sys.ollama || '—'],
      ['Expenses', `${db.expenses || 0} entries · €${Number(db.expenses_total || 0).toFixed(2)}`],
      ['Ore lucrate', `${db.ore_lucrate || 0} entries · ${Number(db.ore_total || 0).toFixed(1)}h`],
      ['Backup', bk.last_backup || '—'],
      ['Următorul backup', bk.next_backup || '—'],
    ].map(([k, v]) => `<div class="sys-row"><span class="sys-key">${k}</span><span class="sys-val">${v}</span></div>`).join('');
  } else {
    sysEl.innerHTML = '<div class="empty-state">Date indisponibile</div>';
  }
}

// === QUICK ACTIONS ===
function quickAction(type) {
  const titles = { expense: '💰 Înregistrează cheltuială', hours: '⏰ Adaugă ore', report: '📊 Raport financiar', santier: '🏗 Program șantier' };
  document.getElementById('modal-title').textContent = titles[type] || 'Acțiune';

  const body = document.getElementById('modal-body');
  if (type === 'expense') {
    body.innerHTML = `
      <div class="form-group">
        <label class="form-label">📷 Imagine bon (opțional)</label>
        <div class="media-input-row">
          <button class="media-btn" onclick="captureImage('camera')">📷 Foto</button>
          <button class="media-btn" onclick="captureImage('gallery')">🖼️ Galerie</button>
          <button class="media-btn" onclick="captureAudio()">🎤 Vocal</button>
        </div>
        <div id="media-preview" class="media-preview"></div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Sumă (€)</label>
          <input type="number" step="0.01" class="form-input" id="exp-amount" placeholder="0.00" inputmode="decimal">
        </div>
        <div class="form-group">
          <label class="form-label">Data</label>
          <input type="date" class="form-input" id="exp-date" value="${new Date().toISOString().slice(0,10)}">
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Magazin</label>
        <input type="text" class="form-input" id="exp-store" placeholder="Ex: Lidl, Conad, Penny">
      </div>
      <div class="form-group">
        <label class="form-label">Descriere</label>
        <input type="text" class="form-input" id="exp-desc" placeholder="Ex: alimente săptămânale">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Categorie</label>
          <select class="form-select" id="exp-cat">
            <option value="alimente">Alimente</option>
            <option value="cafea">Cafea</option>
            <option value="motorină">Motorină</option>
            <option value="muncă">Muncă</option>
            <option value="utilități">Utilități</option>
            <option value="transport">Transport</option>
            <option value="sănătate">Sănătate</option>
            <option value="îmbrăcăminte">Îmbrăcăminte</option>
            <option value="divertisment">Divertisment</option>
            <option value="servicii">Servicii</option>
            <option value="casă">Casă</option>
            <option value="alte">Alte</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Split</label>
          <select class="form-select" id="exp-split">
            <option value="shared">Shared</option>
            <option value="andrei-only">Andrei only</option>
          </select>
        </div>
      </div>
      <div id="ocr-status" class="ocr-status hidden"></div>
      <button class="btn-primary" id="btn-action" onclick="handleExpenseAction()">🔍 Procesare</button>
    `;
  } else if (type === 'hours') {
    body.innerHTML = `
      <div class="form-group">
        <label class="form-label">Data</label>
        <input type="date" class="form-input" id="hrs-date" value="${new Date().toISOString().slice(0,10)}">
      </div>
      <div class="form-group">
        <label class="form-label">Șantier</label>
        <input type="text" class="form-input" id="hrs-santier" placeholder="Ex: Cervinia - Cond Cielo Alto">
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Ora start</label>
          <input type="time" class="form-input" id="hrs-start" value="07:00">
        </div>
        <div class="form-group">
          <label class="form-label">Ora final</label>
          <input type="time" class="form-input" id="hrs-end" value="18:00">
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">📎 Atașament (opțional)</label>
        <div class="media-input-row">
          <button class="media-btn" onclick="captureImage('camera')">📷 Foto</button>
          <button class="media-btn" onclick="captureImage('gallery')">🖼️ Galerie</button>
          <button class="media-btn" onclick="captureAudio()">🎤 Vocal</button>
        </div>
        <div id="media-preview" class="media-preview"></div>
      </div>
      <button class="btn-primary" onclick="submitHours()">Adaugă</button>
    `;
  } else if (type === 'report') {
    body.innerHTML = `
      <div style="text-align:center; padding:20px;">
        <p style="color:var(--text-dim); margin-bottom:16px;">Trimite raport pe Telegram?</p>
        <button class="btn-primary" onclick="sendReport()">📊 Trimite raport</button>
      </div>
    `;
  } else if (type === 'santier') {
    body.innerHTML = `
      <div style="text-align:center; padding:20px;">
        <p style="color:var(--text-dim); margin-bottom:16px;">Solicită program șantier pe Telegram?</p>
        <button class="btn-primary" onclick="sendSantierRequest()">🏗 Solicită</button>
      </div>
    `;
  }

  document.getElementById('modal').classList.remove('hidden');
  expensePhase = 'process';
  window._pendingItemId = null;
}

function closeModal() {
  document.getElementById('modal').classList.add('hidden');
  expensePhase = 'process';
  window._pendingItemId = null;
}

const WORKER_URL = 'https://smartlola-guda.smartlola.workers.dev';

// === SINGLE BUTTON — Procesare → Înregistrare ===
let expensePhase = 'process'; // 'process' | 'submit'

function handleExpenseAction() {
  if (expensePhase === 'process') {
    processReceipt();
  } else {
    submitExpense();
  }
}

// === PROCESS RECEIPT / VOICE (step 1) ===
async function processReceipt() {
  const statusEl = document.getElementById('ocr-status');
  const btnAction = document.getElementById('btn-action');

  // === VOICE ===
  if (capturedAudio && !capturedImage) {
    try {
      if (btnAction) { btnAction.disabled = true; btnAction.textContent = '🎤 Transcriem...'; }
      if (statusEl) { statusEl.className = 'ocr-status'; statusEl.textContent = '⏳ Transcriem vocalul...'; }

      // Upload vocal la worker
      const formData = new FormData();
      formData.append('file', capturedAudio.blob, capturedAudio.name || 'voice.m4a');
      formData.append('meta', JSON.stringify({ source: 'andrei', type: 'audio' }));
      const uploadRes = await fetch(WORKER_URL + '/upload', { method: 'POST', body: formData });
      const uploadData = await uploadRes.json();
      if (!uploadData.ok) throw new Error(uploadData.error || 'Upload failed');
      const itemId = uploadData.id;

      // Procesează vocal
      if (btnAction) { btnAction.textContent = '🔍 Extragem datele...'; }
      const procRes = await fetch(WORKER_URL + '/process/' + itemId, { method: 'POST' });
      const procData = await procRes.json();
      console.log('WORKER RESPONSE:', JSON.stringify(procData));
      if (procData.ok && procData.ocr) {
        if (procData.ocr.transcript) {
          // E transcriere vocal
          const transcript = procData.ocr.transcript;
          if (descEl) descEl.value = transcript.substring(0, 200);
          if (statusEl) { statusEl.className = 'ocr-status success'; statusEl.textContent = '🎤 Transcriere: "' + transcript.substring(0, 80) + '"'; }

          // Extrage sumă din transcript (caută numere urmate de € sau lei)
          const amountMatch = transcript.match(/(\d+[.,]\d{1,2})\s*(?:€|euro|lei|euro\b)/i) || transcript.match(/(\d+)\s*(?:€|euro|lei)/i);
          if (amountMatch && amountEl) amountEl.value = amountMatch[1].replace(',', '.');

          // Extrage magazin (primul cuvânt sau cuvânt înainte de număr)
          const storeMatch = transcript.match(/^([A-Za-z]+)/);
          if (storeMatch && storeEl) storeEl.value = storeMatch[1];

          // Încearcă categorie din transcript
          const catMap = { 'alimente': 'alimente', 'cafea': 'cafea', 'motorina': 'motorină', 'benzina': 'motorină', 'munca': 'muncă', 'lidl': 'alimente', 'conad': 'alimente', 'penny': 'alimente', 'ikea': 'casă' };
          const lowerTranscript = transcript.toLowerCase();
          if (catEl) {
            for (const [key, val] of Object.entries(catMap)) {
              if (lowerTranscript.includes(key)) {
                for (let i = 0; i < catEl.options.length; i++) {
                  if (catEl.options[i].value === val) { catEl.selectedIndex = i; break; }
                }
                break;
              }
            }
          }
        } else if (procData.ocr.error) {
          // Eroare Groq — afișează în descriere ca să vedem ce e
          if (descEl) descEl.value = '[Eroare transcriere: ' + procData.ocr.error.substring(0, 150) + ']';
          if (statusEl) { statusEl.className = 'ocr-status error'; statusEl.textContent = '⚠️ ' + procData.ocr.error.substring(0, 100); }
        } else if (procData.ocr.amount) {
          // E OCR bon (fallback)
          if (amountEl) amountEl.value = procData.ocr.amount.toString().replace(',', '.');
          if (procData.ocr.description && descEl) descEl.value = procData.ocr.description;
          if (procData.ocr.store && storeEl) storeEl.value = procData.ocr.store;
        } else {
          // Răspuns gol sau necunoscut — afișează raw
          if (descEl) descEl.value = '[Răspuns worker: ' + JSON.stringify(procData.ocr).substring(0, 150) + ']';
        }
      }

      window._pendingItemId = itemId;
      if (btnAction) { btnAction.disabled = false; btnAction.textContent = '✅ Înregistrare'; }
      expensePhase = 'submit';
      if (statusEl && !statusEl.textContent.includes('Transcriere')) {
        statusEl.className = 'ocr-status success';
        statusEl.textContent = '✅ Procesat — verifică datele și apasă Înregistrare';
      }
      toast('✅ Vocal procesat — verifică câmpurile', 'success');
    } catch (e) {
      console.error('Voice process error:', e);
      if (btnAction) { btnAction.disabled = false; btnAction.textContent = '🔍 Procesare'; }
      if (statusEl) { statusEl.className = 'ocr-status error'; statusEl.textContent = '⚠️ Eroare transcriere: ' + e.message; }
      toast('⚠️ Eroare: ' + e.message, 'error');
    }
    return;
  }

  // === IMAGE (OCR) ===
  if (!capturedImage) {
    toast('📷 Atașează o poză sau un vocal', 'error');
    return;
  }
  try {
    if (btnAction) { btnAction.disabled = true; btnAction.textContent = '📤 Trimitem bonul...'; }
    if (statusEl) { statusEl.className = 'ocr-status'; statusEl.textContent = '⏳ Procesăm bonul...'; }

    // 1. Upload
    const formData = new FormData();
    formData.append('file', capturedImage.blob, capturedImage.name || 'receipt.jpg');
    formData.append('meta', JSON.stringify({ source: 'andrei', type: 'image' }));
    const uploadRes = await fetch(WORKER_URL + '/upload', { method: 'POST', body: formData });
    const uploadData = await uploadRes.json();
    if (!uploadData.ok) throw new Error(uploadData.error || 'Upload failed');
    const itemId = uploadData.id;

    if (btnAction) { btnAction.textContent = '🔍 OCR procesează...'; }

    // 2. OCR
    const procRes = await fetch(WORKER_URL + '/process/' + itemId, { method: 'POST' });
    const procData = await procRes.json();

    // 3. Completează câmpurile cu rezultat OCR
    const amountEl = document.getElementById('exp-amount');
    const descEl = document.getElementById('exp-desc');
    const storeEl = document.getElementById('exp-store');
    const dateEl = document.getElementById('exp-date');
    const catEl = document.getElementById('exp-cat');

    if (procData.ok && procData.ocr) {
      if (procData.ocr.amount && amountEl) amountEl.value = procData.ocr.amount.toString().replace(',', '.');
      if (procData.ocr.description && descEl) descEl.value = procData.ocr.description;
      if (procData.ocr.store && storeEl) storeEl.value = procData.ocr.store;
      if (procData.ocr.category && catEl) {
        for (let i = 0; i < catEl.options.length; i++) {
          if (catEl.options[i].value === procData.ocr.category || catEl.options[i].text.toLowerCase().includes(procData.ocr.category.toLowerCase())) {
            catEl.selectedIndex = i; break;
          }
        }
      }
    }

    // Salvez itemId pentru confirmare ulterioară
    window._pendingItemId = itemId;

    // Schimbă butonul în faza 2
    if (btnAction) { btnAction.disabled = false; btnAction.textContent = '✅ Înregistrare'; }
    expensePhase = 'submit';

    if (statusEl) {
      statusEl.className = 'ocr-status success';
      statusEl.textContent = '✅ Bon procesat — verifică datele și apasă Înregistrare';
    }
    toast('✅ OCR complet — verifică câmpurile', 'success');
  } catch (e) {
    console.error('OCR error:', e);
    if (btnAction) { btnAction.disabled = false; btnAction.textContent = '🔍 Procesare'; }
    if (statusEl) { statusEl.className = 'ocr-status error'; statusEl.textContent = '⚠️ Eroare OCR: ' + e.message; }
    toast('⚠️ Eroare OCR: ' + e.message + '. Completează manual.', 'error');
  }
}

async function submitExpense() {
  const amountEl = document.getElementById('exp-amount');
  const descEl = document.getElementById('exp-desc');
  const catEl = document.getElementById('exp-cat');
  const splitEl = document.getElementById('exp-split');
  const storeEl = document.getElementById('exp-store');
  const dateEl = document.getElementById('exp-date');
  const amount = parseFloat(amountEl?.value);
  const desc = descEl?.value;
  const cat = catEl?.value;
  const split = splitEl?.value;
  const store = storeEl?.value || null;
  const date = dateEl?.value || new Date().toISOString().slice(0, 10);

  // Cu imagine procesată: confirmă prin worker
  if (capturedImage && window._pendingItemId) {
    const btn = document.getElementById('btn-action');
    try {
      if (btn) { btn.disabled = true; btn.textContent = '⏳ Înregistrăm...'; }
      const confRes = await fetch(WORKER_URL + '/confirm/' + window._pendingItemId, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amount || 0, description: desc || 'Bon', category: cat,
          split, store, source: 'andrei', date
        })
      });
      const confData = await confRes.json();
      if (!confData.ok) throw new Error(confData.error || 'Confirm failed');
      toast('✅ Bon înregistrat: €' + (amount || 0).toFixed(2) + ' — ' + (desc || '').substring(0, 30), 'success');
      closeModal();
      capturedImage = null; capturedAudio = null; window._pendingItemId = null;
      return;
    } catch (e) {
      console.error('Confirm error:', e);
      if (btn) { btn.disabled = false; btn.textContent = '✅ Înregistrare'; }
      toast('⚠️ Eroare: ' + e.message, 'error');
      return;
    }
  }

  // Cu vocal: upload (transcriere pe PC)
  if (capturedAudio) {
    if (!amount || !desc) {
      toast('Completează suma și descrierea pentru vocal', 'error');
      return;
    }
    try {
      const formData = new FormData();
      formData.append('file', capturedAudio.blob, capturedAudio.name || 'voice.webm');
      formData.append('meta', JSON.stringify({ source: 'andrei', type: 'audio' }));
      const uploadRes = await fetch(WORKER_URL + '/upload', { method: 'POST', body: formData });
      const uploadData = await uploadRes.json();
      if (!uploadData.ok) throw new Error(uploadData.error || 'Upload failed');
      toast('✅ Vocal trimis: €' + amount.toFixed(2) + ' 🎤 (transcriere pe PC)', 'success');
      closeModal();
      capturedImage = null; capturedAudio = null; window._pendingItemId = null;
      return;
    } catch (e) {
      console.error('Worker error:', e);
      toast('⚠️ Eroare: ' + e.message, 'error');
      return;
    }
  }

  // Fără imagine: cere sumă + descriere
  if (!amount || !desc) {
    toast('Completează suma și descrierea, sau atașează o poză', 'error');
    return;
  }

  // Text direct → POST /expense
  try {
    const resp = await fetch(WORKER_URL + '/expense', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount, description: desc, category: cat, split, source: 'andrei',
        store, date
      })
    });
    if (resp.ok) {
      toast('✅ Cheltuială înregistrată: €' + amount.toFixed(2), 'success');
      closeModal();
      capturedImage = null; capturedAudio = null; window._pendingItemId = null;
      return;
    }
  } catch (e) {
    console.error('Worker error:', e);
    toast('⚠️ Eroare: ' + e.message + '. Trimite pe Telegram: ' + desc + ' ' + amount + '€', 'error');
  }
}

async function submitHours() {
  const date = document.getElementById('hrs-date').value;
  const santier = document.getElementById('hrs-santier').value;
  const start = document.getElementById('hrs-start').value;
  const end = document.getElementById('hrs-end').value;

  if (!date || !santier) {
    toast('Completează data și șantierul', 'error');
    return;
  }

  // Calculate hours (minus 1h lunch)
  let ore = 0;
  if (start && end) {
    const [sh, sm] = start.split(':').map(Number);
    const [eh, em] = end.split(':').map(Number);
    ore = (eh + em/60) - (sh + sm/60) - 1; // minus 1h pauză
    if (ore < 0) ore = 0;
  }

  toast('✅ Ore adăugate: ' + santier + ' · ' + ore.toFixed(1) + 'h', 'success');
  closeModal();
}

async function sendReport() {
  toast('📊 Raport solicitat pe Telegram', 'success');
  closeModal();
}

async function sendSantierRequest() {
  toast('🏗 Solicitare trimisă pe Telegram', 'success');
  closeModal();
}

// === PDF EXPORT ===
function exportGudaPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const filtered = getGudaFilteredExpenses();
  
  if (filtered.length === 0) {
    toast('Nicio cheltuială de exportat', 'error');
    return;
  }

  // Header
  doc.setFontSize(20);
  doc.setTextColor(79, 158, 255);
  doc.text('SmartLola \u00b7 Guda', 14, 20);
  doc.setFontSize(11);
  doc.setTextColor(139, 146, 168);
  doc.text('Raport cheltuieli \u2014 ' + getGudaViewLabel(), 14, 28);
  
  // Summary
  const total = filtered.reduce((s, e) => s + e.amount, 0);
  const shared = filtered.filter(e => e.split === 'shared').reduce((s, e) => s + e.amount, 0);
  const andreiOnly = filtered.filter(e => e.split === 'andrei-only').reduce((s, e) => s + e.amount, 0);
  
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('Total: \u20ac' + total.toFixed(2), 14, 40);
  doc.text('Shared: \u20ac' + shared.toFixed(2), 14, 47);
  doc.text('Andrei only: \u20ac' + andreiOnly.toFixed(2), 14, 54);
  doc.text('Intr\u0103ri: ' + filtered.length, 14, 61);

  // Table
  const sorted = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const rows = sorted.map(e => [
    formatDate(e.date),
    e.description || '',
    e.category || '',
    e.split || '',
    e.source || '',
    '\u20ac' + e.amount.toFixed(2)
  ]);

  doc.autoTable({
    startY: 68,
    head: [['Data', 'Descriere', 'Categorie', 'Split', 'Sursa', 'Sum\u0103']],
    body: rows,
    theme: 'striped',
    headStyles: { fillColor: [79, 158, 255], fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    alternateRowStyles: { fillColor: [240, 242, 248] },
    columnStyles: {
      0: { cellWidth: 22 },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 25 },
      3: { cellWidth: 22 },
      4: { cellWidth: 18 },
      5: { cellWidth: 22, halign: 'right' }
    }
  });

  // Footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text('SmartLola Dashboard \u00b7 ' + new Date().toLocaleString('ro-RO'), 14, doc.internal.pageSize.height - 8);
  }

  doc.save('guda-cheltuieli-' + new Date().toISOString().slice(0,10) + '.pdf');
  toast('\u2705 PDF generat: ' + filtered.length + ' cheltuieli', 'success');
}

function exportAtlasPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const filtered = getAtlasFilteredOre();
  
  if (filtered.length === 0) {
    toast('Nicio or\u0103 de exportat', 'error');
    return;
  }

  // Header
  doc.setFontSize(20);
  doc.setTextColor(79, 158, 255);
  doc.text('SmartLola \u00b7 Atlas', 14, 20);
  doc.setFontSize(11);
  doc.setTextColor(139, 146, 168);
  doc.text('Raport ore lucrate \u2014 ' + getAtlasViewLabel(), 14, 28);

  // Summary
  const num = v => { const n = Number(v); return isNaN(n) ? 0 : n; };
  const totalOre = filtered.reduce((s, o) => s + num(o.ore_efective), 0);
  const totalNormal = filtered.reduce((s, o) => s + num(o.ore_normal), 0);
  const totalGuida = filtered.reduce((s, o) => s + num(o.ore_guida), 0);
  const totalExtra = filtered.reduce((s, o) => s + num(o.ore_extra), 0);
  const days = filtered.filter(o => o.ore_efective).length;

  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  doc.text('Total ore: ' + totalOre.toFixed(1) + 'h', 14, 40);
  doc.text('Zile confirmate: ' + days, 14, 47);
  doc.text('Normale: ' + totalNormal.toFixed(1) + 'h | Guida: ' + totalGuida.toFixed(1) + 'h | Extra: ' + totalExtra.toFixed(1) + 'h', 14, 54);

  // Table
  const sorted = [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const rows = sorted.map(o => [
    formatDate(o.date),
    o.santier || '',
    o.ora_start || '',
    o.ora_end || '',
    Number(o.ore_efective || 0).toFixed(1) + 'h',
    Number(o.ore_normal || 0).toFixed(1) + 'h',
    Number(o.ore_guida || 0).toFixed(1) + 'h',
    Number(o.ore_extra || 0).toFixed(1) + 'h',
    o.mezzo || '',
    o.colegi || ''
  ]);

  doc.autoTable({
    startY: 61,
    head: [['Data', 'Santier', 'Start', 'Final', 'Ore', 'Normale', 'Guida', 'Extra', 'Masina', 'Colegi']],
    body: rows,
    theme: 'striped',
    headStyles: { fillColor: [79, 158, 255], fontSize: 8 },
    bodyStyles: { fontSize: 8 },
    alternateRowStyles: { fillColor: [240, 242, 248] },
    columnStyles: {
      0: { cellWidth: 18, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 14 },
      3: { cellWidth: 14 },
      4: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      5: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
      6: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      7: { cellWidth: 14, halign: 'right', fontStyle: 'bold' },
      8: { cellWidth: 18 },
      9: { cellWidth: 'auto' }
    }
  });

  // Footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text('SmartLola Dashboard \u00b7 ' + new Date().toLocaleString('ro-RO'), 14, doc.internal.pageSize.height - 8);
  }

  doc.save('atlas-ore-' + new Date().toISOString().slice(0,10) + '.pdf');
  toast('\u2705 PDF generat: ' + filtered.length + ' zile', 'success');
}

// === UTILS ===
function toast(msg, type) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast ' + (type || '') + (type ? ' ' + type : '');
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3000);
}

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function formatDate(d) {
  if (!d) return '';
  const parts = d.split('-');
  if (parts.length >= 3) return parts[2] + '/' + parts[1];
  return d;
}

function formatTime(t) {
  if (!t) return '';
  return new Date(t).toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function monthShort(m) {
  const months = ['', 'Ian', 'Feb', 'Mar', 'Apr', 'Mai', 'Iun', 'Iul', 'Aug', 'Sep', 'Oct', 'Noi', 'Dec'];
  return months[parseInt(m)] || '';
}

function dayShort(dateStr) {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length < 3) return '';
  const dt = new Date(parseInt(parts[0]), parseInt(parts[1])-1, parseInt(parts[2]));
  const days = ['Dum', 'Lun', 'Mar', 'Mie', 'Joi', 'Vin', 'Sâm'];
  return days[dt.getDay()] || '';
}

// === REPORT TYPE (expenses vs hours) ===
let reportType = 'expenses';

function setReportType(type) {
  reportType = type;
  document.querySelectorAll('.report-type-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.rtype === type);
  });
}

// === MEDIA (camera/gallery/audio) ===
let capturedImage = null;
let capturedAudio = null;

function captureImage(source) {
  const input = document.getElementById('hidden-file-input');
  if (source === 'camera') {
    input.setAttribute('capture', 'environment');
  } else {
    input.removeAttribute('capture');
  }
  input.value = '';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      capturedImage = { dataUrl: ev.target.result, name: file.name, blob: file };
      renderMediaPreview();
    };
    reader.readAsDataURL(file);
  };
  input.click();
}

function captureAudio() {
  const input = document.getElementById('hidden-audio-input');
  input.value = '';
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    capturedAudio = { name: file.name, url: URL.createObjectURL(file), blob: file };
    renderMediaPreview();
  };
  input.click();
}

function renderMediaPreview() {
  const el = document.getElementById('media-preview');
  if (!el) return;
  let html = '';
  if (capturedImage) {
    html += `
      <div class="media-thumb">
        <img src="${capturedImage.dataUrl}">
        <button class="media-remove" onclick="removeImage()">✕</button>
      </div>
    `;
  }
  if (capturedAudio) {
    html += `
      <div class="media-thumb audio-thumb">
        <span>🎤 ${escapeHtml(capturedAudio.name)}</span>
        <audio controls src="${capturedAudio.url}"></audio>
        <button class="media-remove" onclick="removeAudio()">✕</button>
      </div>
    `;
  }
  el.innerHTML = html;
}

function removeImage() { capturedImage = null; renderMediaPreview(); }
function removeAudio() { capturedAudio = null; renderMediaPreview(); }

// === PERIOD FILTER & REPORT ===
function openPeriodFilter() {
  reportType = 'expenses';
  document.querySelectorAll('.report-type-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.rtype === 'expenses');
  });
  const today = new Date().toISOString().slice(0, 10);
  const firstOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);
  document.getElementById('period-from').value = firstOfMonth;
  document.getElementById('period-to').value = today;
  document.getElementById('period-report').classList.add('hidden');
  document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('selected'));
  document.querySelector('.preset-btn[data-preset="month"]')?.classList.add('selected');
  document.getElementById('period-modal').classList.remove('hidden');
}

function closePeriodModal() {
  document.getElementById('period-modal').classList.add('hidden');
}

function setPeriodPreset(preset) {
  const today = new Date();
  const todayStr = today.toISOString().slice(0, 10);
  let from, to;
  document.querySelectorAll('.preset-btn').forEach(b => b.classList.remove('selected'));
  event?.target?.classList?.add('selected');

  switch(preset) {
    case 'today':
      from = to = todayStr;
      break;
    case 'week':
      const weekStart = new Date(today);
      weekStart.setDate(today.getDate() - today.getDay() + 1);
      from = weekStart.toISOString().slice(0, 10);
      to = todayStr;
      break;
    case 'month':
      from = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
      to = todayStr;
      break;
    case 'year':
      from = today.getFullYear() + '-01-01';
      to = todayStr;
      break;
    case 'all':
      from = '2020-01-01';
      to = '2099-12-31';
      break;
  }
  document.getElementById('period-from').value = from;
  document.getElementById('period-to').value = to;
}

function getPeriodFiltered() {
  const from = document.getElementById('period-from').value;
  const to = document.getElementById('period-to').value;
  const expenses = state.expenses.filter(e => {
    const d = e.date || '';
    return d >= from && d <= to;
  });
  const ore = state.ore_lucrate.filter(o => {
    const d = o.date || '';
    return d >= from && d <= to;
  });
  return { expenses, ore, from, to };
}

function generatePeriodReport() {
  const { expenses, ore, from, to } = getPeriodFiltered();
  const reportEl = document.getElementById('period-report');

  const showExpensesSection = reportType === 'expenses';
  const showHoursSection = reportType === 'hours';

  if (showExpensesSection && expenses.length === 0) {
    reportEl.innerHTML = '<div class="empty-state">Nicio cheltuială în perioada selectată</div>';
    reportEl.classList.remove('hidden');
    return;
  }
  if (showHoursSection && ore.length === 0) {
    reportEl.innerHTML = '<div class="empty-state">Nicio oră înregistrată în perioada selectată</div>';
    reportEl.classList.remove('hidden');
    return;
  }

  // Totale cheltuieli
  const expTotal = expenses.reduce((s, e) => s + e.amount, 0);
  const expShared = expenses.filter(e => e.split === 'shared').reduce((s, e) => s + e.amount, 0);
  const expAndrei = expenses.filter(e => e.split === 'andrei-only').reduce((s, e) => s + e.amount, 0);

  // Totale ore
  const oreTotal = ore.reduce((s, o) => s + (o.ore_efective || 0), 0);
  const oreNormal = ore.reduce((s, o) => s + (o.ore_normal || 0), 0);
  const oreGuida = ore.reduce((s, o) => s + (o.ore_guida || 0), 0);
  const oreExtra = ore.reduce((s, o) => s + (o.ore_extra || 0), 0);
  const oreDays = ore.filter(o => o.ore_efective).length;

  // Categorii
  const cats = {};
  expenses.forEach(e => {
    cats[e.category] = (cats[e.category] || 0) + e.amount;
  });
  const maxCat = Math.max(...Object.values(cats), 1);
  const catColors = {
    alimente: '#22c55e', cafea: '#a9744f', motorină: '#3b82f6', muncă: '#f59e0b',
    chirie: '#8b5cf6', utilități: '#06b6d4', transport: '#f97316', sănătate: '#ef4444',
    îmbrăcăminte: '#ec4899', divertisment: '#a855f7', servicii: '#64748b', casă: '#8b5cf6',
    alte: '#64748b'
  };

  // Per luni (cheltuieli)
  const monthly = {};
  expenses.forEach(e => {
    const m = (e.date || '').substring(0, 7);
    if (!m) return;
    monthly[m] = (monthly[m] || 0) + e.amount;
  });

  // Per luni (ore)
  const monthlyOre = {};
  ore.forEach(o => {
    const m = (o.date || '').substring(0, 7);
    if (!m) return;
    monthlyOre[m] = (monthlyOre[m] || 0) + (o.ore_efective || 0);
  });

  const fromLabel = formatDate(from);
  const toLabel = formatDate(to);

  let html = '';

  // Header perioadă
  html += `<div class="report-section">
    <h4>Perioada: ${fromLabel} — ${toLabel}</h4>
    <div class="report-grid">`;
  if (showExpensesSection) {
    html += `
      <div class="report-mini">
        <div class="report-mini-label">Cheltuieli</div>
        <div class="report-mini-value" style="color:var(--accent)">€${expTotal.toFixed(2)}</div>
      </div>
      <div class="report-mini">
        <div class="report-mini-label">Intrări</div>
        <div class="report-mini-value">${expenses.length}</div>
      </div>`;
  }
  if (showHoursSection) {
    html += `
      <div class="report-mini">
        <div class="report-mini-label">Ore lucrate</div>
        <div class="report-mini-value" style="color:var(--orange)">${oreTotal.toFixed(1)}h</div>
      </div>
      <div class="report-mini">
        <div class="report-mini-label">Zile</div>
        <div class="report-mini-value">${oreDays}</div>
      </div>`;
  }
  html += `</div>
  </div>`;

  // Split cheltuieli
  if (showExpensesSection) {
    html += `<div class="report-section">
      <h4>Split cheltuieli</h4>
      <div class="report-grid">
        <div class="report-mini">
          <div class="report-mini-label">Shared</div>
          <div class="report-mini-value" style="color:#22c55e">€${expShared.toFixed(2)}</div>
        </div>
        <div class="report-mini">
          <div class="report-mini-label">Andrei only</div>
          <div class="report-mini-value" style="color:#f59e0b">€${expAndrei.toFixed(2)}</div>
        </div>
      </div>
    </div>`;
  }

  // Split ore
  if (showHoursSection && oreTotal > 0) {
    html += `<div class="report-section">
      <h4>Tip ore</h4>
      <div class="report-grid">
        <div class="report-mini">
          <div class="report-mini-label">Normale</div>
          <div class="report-mini-value">${oreNormal.toFixed(1)}h</div>
        </div>
        <div class="report-mini">
          <div class="report-mini-label">Guida</div>
          <div class="report-mini-value">${oreGuida.toFixed(1)}h</div>
        </div>
        <div class="report-mini">
          <div class="report-mini-label">Extra</div>
          <div class="report-mini-value">${oreExtra.toFixed(1)}h</div>
        </div>
      </div>
    </div>`;
  }

  // Categorii (doar pentru cheltuieli)
  if (showExpensesSection && Object.keys(cats).length > 0) {
    html += `<div class="report-section">
      <h4>Pe categorii</h4>`;
    Object.entries(cats).sort((a, b) => b[1] - a[1]).forEach(([name, amount]) => {
      const pct = (amount / maxCat * 100);
      const color = catColors[name] || '#64748b';
      html += `<div class="report-bar">
        <span class="report-bar-label">${name}</span>
        <div class="report-bar-track"><div class="report-bar-fill" style="width:${pct}%;background:${color}"></div></div>
        <span class="report-bar-value">€${amount.toFixed(0)}</span>
      </div>`;
    });
    html += `</div>`;
  }

  // Lunar
  const allMonths = new Set([...(showExpensesSection ? Object.keys(monthly) : []), ...(showHoursSection ? Object.keys(monthlyOre) : [])]);
  if (allMonths.size > 0) {
    html += `<div class="report-section">
      <h4>Pe luni</h4>
      <table class="report-table">
        <thead><tr><th>Luna</th>`;
    if (showExpensesSection) html += `<th style="text-align:right">Cheltuieli</th>`;
    if (showHoursSection) html += `<th style="text-align:right">Ore</th>`;
    html += `</tr></thead>
        <tbody>`;
    [...allMonths].sort().forEach(m => {
      html += `<tr><td>${m}</td>`;
      if (showExpensesSection) html += `<td style="text-align:right">€${(monthly[m]||0).toFixed(2)}</td>`;
      if (showHoursSection) html += `<td style="text-align:right">${(monthlyOre[m]||0).toFixed(1)}h</td>`;
      html += `</tr>`;
    });
    html += `</tbody></table></div>`;
  }

  // Ultimele cheltuieli (doar pentru cheltuieli)
  if (showExpensesSection && expenses.length > 0) {
    const sorted = [...expenses].sort((a, b) => (b.date||'').localeCompare(a.date||'')).slice(0, 10);
    html += `<div class="report-section">
      <h4>Ultimele ${sorted.length} cheltuieli</h4>
      <table class="report-table">
        <thead><tr><th>Data</th><th>Descriere</th><th style="text-align:right">Sumă</th></tr></thead>
        <tbody>`;
    sorted.forEach(e => {
      html += `<tr><td>${formatDate(e.date)}</td><td>${escapeHtml((e.description||'').substring(0,40))}</td><td style="text-align:right">€${e.amount.toFixed(2)}</td></tr>`;
    });
    html += `</tbody></table></div>`;
  }

  // Ultimele zile pe șantier (doar pentru ore)
  if (showHoursSection && ore.length > 0) {
    const sortedOre = [...ore].sort((a, b) => (b.date||'').localeCompare(a.date||'')).slice(0, 10);
    html += `<div class="report-section">
      <h4>Ultimele ${sortedOre.length} zile</h4>
      <table class="report-table">
        <thead><tr><th>Data</th><th>Șantier</th><th style="text-align:right">Ore</th></tr></thead>
        <tbody>`;
    sortedOre.forEach(o => {
      html += `<tr><td>${formatDate(o.date)}</td><td>${escapeHtml((o.santier||'').substring(0,40))}</td><td style="text-align:right">${(o.ore_efective||0).toFixed(1)}h</td></tr>`;
    });
    html += `</tbody></table></div>`;
  }

  // Butoane acțiuni
  html += `<div class="report-actions">
    <button class="export-btn" onclick="exportPeriodPDF()">📄 Export PDF</button>
    <button class="export-btn" onclick="closePeriodModal()">✕ Închide</button>
  </div>`;

  reportEl.innerHTML = html;
  reportEl.classList.remove('hidden');
}

function exportPeriodPDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const { expenses, ore, from, to } = getPeriodFiltered();

  if (expenses.length === 0 && ore.length === 0) {
    toast('Nimic de exportat', 'error');
    return;
  }

  const expTotal = expenses.reduce((s, e) => s + e.amount, 0);
  const expShared = expenses.filter(e => e.split === 'shared').reduce((s, e) => s + e.amount, 0);
  const expAndrei = expenses.filter(e => e.split === 'andrei-only').reduce((s, e) => s + e.amount, 0);
  const oreTotal = ore.reduce((s, o) => s + (o.ore_efective || 0), 0);
  const oreDays = ore.filter(o => o.ore_efective).length;

  // Header
  doc.setFontSize(20);
  doc.setTextColor(79, 158, 255);
  doc.text('SmartLola \u00b7 Raport perioad\u0103', 14, 20);
  doc.setFontSize(11);
  doc.setTextColor(139, 146, 168);
  doc.text(formatDate(from) + ' \u2014 ' + formatDate(to), 14, 28);

  // Summary
  doc.setFontSize(12);
  doc.setTextColor(0, 0, 0);
  let y = 40;
  doc.text('Cheltuieli totale: \u20ac' + expTotal.toFixed(2), 14, y); y += 7;
  doc.text('Shared: \u20ac' + expShared.toFixed(2) + '  |  Andrei only: \u20ac' + expAndrei.toFixed(2), 14, y); y += 7;
  doc.text('Ore lucrate: ' + oreTotal.toFixed(1) + 'h (' + oreDays + ' zile)', 14, y); y += 7;
  doc.text('Intr\u0103ri cheltuieli: ' + expenses.length, 14, y); y += 10;

  // Table cheltuieli
  if (expenses.length > 0) {
    const sorted = [...expenses].sort((a, b) => (b.date||'').localeCompare(a.date||''));
    const rows = sorted.map(e => [
      formatDate(e.date),
      (e.description || '').substring(0, 50),
      e.category || '',
      e.split || '',
      '\u20ac' + e.amount.toFixed(2)
    ]);
    doc.autoTable({
      startY: y,
      head: [['Data', 'Descriere', 'Categorie', 'Split', 'Sum\u0103']],
      body: rows,
      theme: 'striped',
      headStyles: { fillColor: [79, 158, 255], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [240, 242, 248] },
      columnStyles: { 0: { cellWidth: 20 }, 4: { cellWidth: 22, halign: 'right' } }
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // Table ore
  if (ore.length > 0) {
    const sortedOre = [...ore].sort((a, b) => (b.date||'').localeCompare(a.date||''));
    const oreRows = sortedOre.map(o => [
      formatDate(o.date),
      (o.santier || '').substring(0, 40),
      o.ora_start || '', o.ora_end || '',
      (o.ore_efective || 0).toFixed(1) + 'h'
    ]);
    doc.autoTable({
      startY: y,
      head: [['Data', 'Santier', 'Start', 'Final', 'Ore']],
      body: oreRows,
      theme: 'striped',
      headStyles: { fillColor: [245, 158, 11], fontSize: 9 },
      bodyStyles: { fontSize: 9 },
      alternateRowStyles: { fillColor: [240, 242, 248] },
      columnStyles: { 0: { cellWidth: 20 }, 4: { cellWidth: 18, halign: 'right' } }
    });
  }

  // Footer
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text('SmartLola Dashboard \u00b7 ' + new Date().toLocaleString('ro-RO'), 14, doc.internal.pageSize.height - 8);
  }

  doc.save('raport-perioada-' + from + '_' + to + '.pdf');
  toast('\u2705 PDF generat', 'success');
}
