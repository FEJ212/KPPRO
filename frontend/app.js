/**
 * Dřevěnka s.r.o. - Skladový systém (Napojení na živé REST API / PostgreSQL)
 *
 * Veškerá doménová logika, transakce, validace a audit log běží na třívrstvém
 * backendu (Node.js + TypeScript + PostgreSQL). Frontend slouží výhradně jako
 * responzivní prezentační vrstva komunikující přes /api/*.
 */

const state = {
  warehouses: [],
  categories: [],
  products: [],
  customers: [],
  orders: [],
  movements: [],
  lowStock: [],
  monthlyRevenue: null,
  currentView: 'dashboard',
  warehouseFilter: 'HK',
  reportMonth: '2026-10',
  orderDraftItems: [],
};

// ==========================================
// 1. API KLIENT & POMOCNÉ FUNKCE
// ==========================================

async function apiRequest(path, options = {}) {
  const res = await fetch(`/api${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const msg =
      (data && (data.message || data.error)) ||
      `Chyba serveru (HTTP ${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCzk(value) {
  return `${Math.round(Number(value || 0)).toLocaleString('cs-CZ')} Kč`;
}

function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('cs-CZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getWarehouseByCode(code) {
  return state.warehouses.find((w) => w.code === code) || null;
}

function getWarehouseById(id) {
  return state.warehouses.find((w) => w.id === Number(id)) || null;
}

function getProductStockQty(product, warehouseCode) {
  if (!product || !Array.isArray(product.stocks)) return 0;
  if (warehouseCode === 'ALL') {
    return product.stocks.reduce((sum, s) => sum + Number(s.quantity || 0), 0);
  }
  const entry = product.stocks.find((s) => s.warehouseCode === warehouseCode);
  return entry ? Number(entry.quantity || 0) : 0;
}

function getProductStockByWhId(product, warehouseId) {
  if (!product || !Array.isArray(product.stocks)) return 0;
  const entry = product.stocks.find((s) => s.warehouseId === Number(warehouseId));
  return entry ? Number(entry.quantity || 0) : 0;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'danger' ? 'toast-danger' : type === 'success' ? 'toast-success' : ''}`;
  const icon = type === 'danger' ? '⛔' : type === 'success' ? '✅' : 'ℹ️';
  toast.innerHTML = `<span>${icon}</span><span>${esc(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(30px)';
    toast.style.transition = '0.25s ease';
    setTimeout(() => toast.remove(), 260);
  }, 4200);
}

// ==========================================
// 2. NAČÍTÁNÍ ŽIVÝCH DAT Z BACKENDU
// ==========================================

async function loadAllData() {
  const statusDot = document.getElementById('api-status-dot');
  const statusText = document.getElementById('api-status-text');

  try {
    const lowStockWarehouse = state.warehouseFilter === 'TR' ? 'TR' : 'HK';
    const [
      health,
      warehouses,
      categories,
      products,
      customers,
      orders,
      movements,
      lowStock,
      monthlyRevenue,
    ] = await Promise.all([
      apiRequest('/health'),
      apiRequest('/warehouses'),
      apiRequest('/categories'),
      apiRequest('/products'),
      apiRequest('/customers'),
      apiRequest('/orders'),
      apiRequest('/movements?limit=250'),
      apiRequest(`/reports/low-stock?warehouse=${encodeURIComponent(lowStockWarehouse)}`),
      apiRequest(`/reports/monthly-revenue?month=${encodeURIComponent(state.reportMonth)}`),
    ]);

    state.warehouses = warehouses;
    state.categories = categories;
    state.products = products;
    state.customers = customers;
    state.orders = orders;
    state.movements = movements;
    state.lowStock = lowStock;
    state.monthlyRevenue = monthlyRevenue;

    if (statusDot) statusDot.style.backgroundColor = health.status === 'ok' ? '#10b981' : '#ef4444';
    if (statusText) {
      statusText.textContent =
        health.database === 'connected' ? 'PostgreSQL připojeno' : 'DB nedostupná';
    }

    ensureOrderDraftInitialized();
    renderAll();
  } catch (error) {
    if (statusDot) statusDot.style.backgroundColor = '#ef4444';
    if (statusText) statusText.textContent = 'Chyba spojení s API';
    showToast(`Nepodařilo se načíst data ze serveru: ${error.message}`, 'danger');
  }
}

async function reloadMonthlyRevenue() {
  try {
    state.monthlyRevenue = await apiRequest(
      `/reports/monthly-revenue?month=${encodeURIComponent(state.reportMonth)}`
    );
    renderReports();
  } catch (error) {
    showToast(`Chyba načtení obratu: ${error.message}`, 'danger');
  }
}

function ensureOrderDraftInitialized() {
  if (state.orderDraftItems.length === 0 && state.products.length > 0 && state.warehouses.length > 0) {
    const hk = getWarehouseByCode('HK') || state.warehouses[0];
    state.orderDraftItems = [
      {
        productId: state.products[0].id,
        warehouseId: hk.id,
        quantity: 1,
      },
    ];
  }
}

// ==========================================
// 3. RENDEROVÁNÍ VŠECH ZOBRAZENÍ
// ==========================================

function renderAll() {
  updateWarehouseLabel();
  renderDashboard();
  renderProducts();
  renderOrdersView();
  renderTransfersView();
  renderMovements();
  renderReports();
}

function updateWarehouseLabel() {
  const label = document.getElementById('current-warehouse-label');
  if (!label) return;
  if (state.warehouseFilter === 'ALL') {
    label.textContent = 'Všechny sklady (HK + TR)';
  } else {
    const wh = getWarehouseByCode(state.warehouseFilter);
    label.textContent = wh ? `${wh.code} – ${wh.name}` : state.warehouseFilter;
  }
}

function renderDashboard() {
  const burnCount = state.lowStock.length;
  const activeOrders = state.orders.filter(
    (o) => o.status === 'CONFIRMED' || o.status === 'PAID'
  );

  let hkTotal = 0;
  let trTotal = 0;
  let filteredQty = 0;
  let sellingVal = 0;
  let purchaseVal = 0;

  for (const p of state.products) {
    const hk = getProductStockQty(p, 'HK');
    const tr = getProductStockQty(p, 'TR');
    hkTotal += hk;
    trTotal += tr;

    const qty = getProductStockQty(p, state.warehouseFilter);
    filteredQty += qty;
    sellingVal += qty * p.sellingPrice;
    purchaseVal += qty * p.purchasePrice;
  }

  document.getElementById('counter-burn').textContent = String(burnCount);
  document.getElementById('kpi-burn-count').textContent = String(burnCount);
  document.getElementById('kpi-total-stock').textContent = String(filteredQty);
  document.getElementById('kpi-stock-breakdown').innerHTML =
    `HK: <strong>${hkTotal}</strong> ks &nbsp;|&nbsp; Garáž TR: <strong>${trTotal}</strong> ks`;
  document.getElementById('kpi-active-orders').textContent = String(activeOrders.length);
  document.getElementById('counter-orders').textContent = String(activeOrders.length);
  document.getElementById('kpi-stock-value').textContent = formatCzk(sellingVal);
  document.getElementById('kpi-stock-purchase').textContent =
    `Nákupní hodnota: ${formatCzk(purchaseVal)}`;

  // Tabulka „Co hoří“
  const burnTbody = document.getElementById('burn-tbody');
  if (state.lowStock.length === 0) {
    burnTbody.innerHTML =
      '<tr><td colspan="6" class="empty-cell">🎉 Skvělé! Žádný produkt na vybraném skladu není pod minimálním limitem.</td></tr>';
  } else {
    burnTbody.innerHTML = state.lowStock
      .map((item) => {
        const canTransfer = item.suggestedAction === 'TRANSFER_FROM_OTHER_WAREHOUSE';
        const transferQty = Math.min(item.deficit, item.otherWarehousesQuantity);
        const actionBtn = canTransfer
          ? `<button class="btn btn-secondary btn-sm" data-quick-transfer="${item.productId}" data-target-wh="${item.warehouseId}" data-qty="${transferQty}">
               🔄 Převést ${transferQty} ks
             </button>`
          : `<button class="btn btn-primary btn-sm" data-open-stock-modal="${item.productId}" data-mode="RECEIPT">
               + Naskladnit od dodavatele
             </button>`;

        return `
          <tr class="row-danger">
            <td class="code-cell">${esc(item.productCode)}</td>
            <td><strong>${esc(item.productName)}</strong></td>
            <td class="num-cell">
              <span class="tag tag-danger">${item.warehouseQuantity} / ${item.minStockLevel} ks</span>
              <small style="color: var(--text-muted); margin-left: 6px;">(${esc(item.warehouseCode)})</small>
            </td>
            <td class="num-cell">${item.otherWarehousesQuantity} ks</td>
            <td class="num-cell">−${item.deficit} ks</td>
            <td>${actionBtn}</td>
          </tr>
        `;
      })
      .join('');
  }

  // Tabulka objednávek k expedici
  const dashOrdersTbody = document.getElementById('dashboard-orders-tbody');
  if (activeOrders.length === 0) {
    dashOrdersTbody.innerHTML =
      '<tr><td colspan="6" class="empty-cell">Žádné objednávky nečekají na expedici.</td></tr>';
  } else {
    dashOrdersTbody.innerHTML = activeOrders
      .map((order) => renderOrderRow(order, true))
      .join('');
  }
}

function renderProducts() {
  // Naplnění filtru kategorií
  const catFilter = document.getElementById('category-filter');
  const prevCatVal = catFilter.value || 'ALL';
  catFilter.innerHTML =
    '<option value="ALL">Všechny kategorie (M:N)</option>' +
    state.categories
      .map((c) => `<option value="${c.id}">${esc(c.name)}</option>`)
      .join('');
  catFilter.value = prevCatVal;

  const search = (document.getElementById('product-search').value || '').trim().toLowerCase();
  const selectedCatId = catFilter.value;

  const filtered = state.products.filter((p) => {
    const matchesSearch =
      !search ||
      p.code.toLowerCase().includes(search) ||
      p.name.toLowerCase().includes(search);
    const matchesCat =
      selectedCatId === 'ALL' ||
      p.categories.some((c) => String(c.id) === selectedCatId);
    return matchesSearch && matchesCat;
  });

  const tbody = document.getElementById('products-tbody');
  if (filtered.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="9" class="empty-cell">Žádné produkty neodpovídají filtru.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered
    .map((p) => {
      const hkQty = getProductStockQty(p, 'HK');
      const trQty = getProductStockQty(p, 'TR');
      const isBurning = hkQty < p.minStockLevel;
      const catTags =
        p.categories.length > 0
          ? p.categories.map((c) => `<span class="tag-category">${esc(c.name)}</span>`).join('')
          : '<span style="color: var(--text-dim);">—</span>';

      return `
        <tr class="${isBurning ? 'row-danger' : ''}">
          <td class="code-cell">${esc(p.code)}</td>
          <td>
            <strong>${esc(p.name)}</strong>
            ${p.description ? `<div style="font-size:0.76rem;color:var(--text-muted);">${esc(p.description)}</div>` : ''}
          </td>
          <td>${catTags}</td>
          <td class="num-cell">
            ${isBurning ? `<span class="tag tag-danger">${hkQty} ks</span>` : `${hkQty} ks`}
          </td>
          <td class="num-cell">${trQty} ks</td>
          <td class="num-cell"><strong>${p.totalQuantity} ks</strong></td>
          <td class="num-cell">${p.minStockLevel} ks</td>
          <td class="num-cell">
            <span style="color:var(--text-muted);">${formatCzk(p.purchasePrice)}</span> /
            <strong>${formatCzk(p.sellingPrice)}</strong>
          </td>
          <td>
            <div class="action-group">
              <button class="btn btn-secondary btn-sm" data-open-stock-modal="${p.id}" data-mode="RECEIPT" title="Příjem nebo inventura">
                ± Sklad
              </button>
              <button class="btn btn-secondary btn-sm" data-edit-product="${p.id}" title="Upravit název, cenu, kategorie nebo limit">
                ✎ Upravit
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderOrdersView() {
  // Zákazníci v selectu
  const customerSelect = document.getElementById('order-customer');
  const prevCustomer = customerSelect.value;
  customerSelect.innerHTML =
    state.customers
      .map((c) => `<option value="${c.id}">${esc(c.name)} (${esc(c.email)})</option>`)
      .join('') + '<option value="NEW">+ Přidat nového zákazníka</option>';

  if (prevCustomer && (prevCustomer === 'NEW' || state.customers.some((c) => String(c.id) === prevCustomer))) {
    customerSelect.value = prevCustomer;
  } else if (state.customers.length > 0) {
    customerSelect.value = String(state.customers[0].id);
  }
  toggleNewCustomerBox();

  renderOrderDraftItems();

  // Seznam objednávek
  const statusFilter = document.getElementById('orders-status-filter').value;
  const visibleOrders =
    statusFilter === 'ALL'
      ? state.orders
      : state.orders.filter((o) => o.status === statusFilter);

  const tbody = document.getElementById('all-orders-tbody');
  if (visibleOrders.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty-cell">Žádné objednávky v tomto stavu.</td></tr>';
  } else {
    tbody.innerHTML = visibleOrders.map((o) => renderOrderRow(o, false)).join('');
  }
}

function renderOrderRow(order, compact) {
  const statusBadgeMap = {
    CONFIRMED: '<span class="tag tag-warning">Potvrzeno</span>',
    PAID: '<span class="tag tag-neutral">Zaplaceno</span>',
    DISPATCHED: '<span class="tag tag-success">Vyexpedováno</span>',
    CANCELLED: '<span class="tag tag-danger">Stornováno</span>',
  };

  const itemsHtml = order.items
    .map(
      (item) => `
      <div class="order-item-line">
        <span class="tag tag-neutral">${esc(item.warehouseCode || '?')}</span>
        <span>${item.quantity}× ${esc(item.productName || item.productCode || `#${item.productId}`)}</span>
        <small style="color: var(--text-muted);">(${formatCzk(item.unitPrice)}/ks)</small>
      </div>`
    )
    .join('');

  const actions = [];
  if (order.status === 'CONFIRMED') {
    actions.push(
      `<button class="btn btn-secondary btn-sm" data-order-status="${order.id}" data-next-status="PAID">💳 Zaplaceno</button>`
    );
  }
  if (order.status === 'CONFIRMED' || order.status === 'PAID') {
    actions.push(
      `<button class="btn btn-success btn-sm" data-order-status="${order.id}" data-next-status="DISPATCHED">📦 Expedovat</button>`
    );
    actions.push(
      `<button class="btn btn-danger btn-sm" data-cancel-order="${order.id}">✕ Storno</button>`
    );
  }
  if (actions.length === 0) {
    actions.push('<span style="color: var(--text-dim); font-size: 0.78rem;">Uzavřeno</span>');
  }

  return `
    <tr>
      <td>
        <div class="code-cell">${esc(order.orderNumber)}</div>
        ${compact ? '' : `<small style="color: var(--text-muted);">${formatDateTime(order.createdAt)}</small>`}
      </td>
      <td>
        <strong>${esc(order.customerName || `Zákazník #${order.customerId}`)}</strong>
        ${!compact && order.customerEmail ? `<div style="font-size:0.75rem;color:var(--text-muted);">${esc(order.customerEmail)}</div>` : ''}
      </td>
      <td>${itemsHtml}</td>
      <td class="num-cell"><strong>${formatCzk(order.totalPrice)}</strong></td>
      <td>${statusBadgeMap[order.status] || esc(order.status)}</td>
      <td><div class="action-group">${actions.join('')}</div></td>
    </tr>
  `;
}

function renderOrderDraftItems() {
  const listEl = document.getElementById('simulated-items-list');
  if (state.products.length === 0 || state.warehouses.length === 0) {
    listEl.innerHTML = '<p style="color:var(--text-muted);font-size:0.85rem;">Žádné produkty k objednání.</p>';
    return;
  }

  listEl.innerHTML = state.orderDraftItems
    .map((item, idx) => {
      const product = state.products.find((p) => p.id === Number(item.productId)) || state.products[0];
      const prodOptions = state.products
        .map(
          (p) =>
            `<option value="${p.id}" ${p.id === product.id ? 'selected' : ''}>${esc(p.code)} – ${esc(p.name)} (${formatCzk(p.sellingPrice)})</option>`
        )
        .join('');

      const whOptions = state.warehouses
        .map((w) => {
          const avail = getProductStockByWhId(product, w.id);
          return `<option value="${w.id}" ${w.id === Number(item.warehouseId) ? 'selected' : ''}>${esc(w.code)} (${avail} ks)</option>`;
        })
        .join('');

      return `
        <div class="simulated-item-row" data-draft-index="${idx}">
          <select class="item-product-select" data-draft-field="productId" data-idx="${idx}">
            ${prodOptions}
          </select>
          <select class="item-warehouse-select" data-draft-field="warehouseId" data-idx="${idx}">
            ${whOptions}
          </select>
          <input type="number" class="item-qty-input" data-draft-field="quantity" data-idx="${idx}" min="1" value="${item.quantity}">
          <button type="button" class="btn-remove" data-remove-draft="${idx}" title="Odebrat položku">&times;</button>
        </div>
      `;
    })
    .join('');

  updateOrderValidationPreview();
}

function updateOrderValidationPreview() {
  const box = document.getElementById('stock-check-result');
  const totalEl = document.getElementById('simulated-total-price');

  if (state.orderDraftItems.length === 0) {
    totalEl.textContent = formatCzk(0);
    box.innerHTML = `
      <div class="status-indicator rejected">
        <span class="status-icon">!</span>
        <div>
          <strong>Prázdná objednávka</strong>
          <p>Přidejte alespoň jednu položku.</p>
        </div>
      </div>`;
    return;
  }

  let total = 0;
  const requiredByKey = new Map();

  for (const item of state.orderDraftItems) {
    const product = state.products.find((p) => p.id === Number(item.productId));
    if (!product) continue;
    const qty = Math.max(0, Number(item.quantity || 0));
    total += product.sellingPrice * qty;

    const key = `${product.id}:${item.warehouseId}`;
    const prev = requiredByKey.get(key) || { product, warehouseId: Number(item.warehouseId), qty: 0 };
    prev.qty += qty;
    requiredByKey.set(key, prev);
  }

  totalEl.textContent = formatCzk(total);

  const shortages = [];
  for (const entry of requiredByKey.values()) {
    const available = getProductStockByWhId(entry.product, entry.warehouseId);
    const wh = getWarehouseById(entry.warehouseId);
    if (entry.qty > available) {
      shortages.push(
        `${entry.product.code} na skladu ${wh ? wh.code : entry.warehouseId}: požadováno ${entry.qty} ks, skladem jen ${available} ks`
      );
    }
  }

  if (shortages.length > 0) {
    box.innerHTML = `
      <div class="status-indicator rejected">
        <span class="status-icon">✕</span>
        <div>
          <strong>Nedostatek zásob (backend objednávku odmítne – HTTP 409)</strong>
          <p>${shortages.map(esc).join('<br>')}</p>
        </div>
      </div>`;
  } else {
    box.innerHTML = `
      <div class="status-indicator ready">
        <span class="status-icon">✓</span>
        <div>
          <strong>Zásoby na zvolených skladech jsou dostupné</strong>
          <p>Po potvrzení se kusy okamžitě odečtou v atomické DB transakci.</p>
        </div>
      </div>`;
  }
}

function renderTransfersView() {
  const fromSel = document.getElementById('transfer-from');
  const toSel = document.getElementById('transfer-to');
  const prodSel = document.getElementById('transfer-product');

  const prevFrom = fromSel.value;
  const prevTo = toSel.value;
  const prevProd = prodSel.value;

  const whOpts = state.warehouses
    .map((w) => `<option value="${w.id}">${esc(w.code)} – ${esc(w.name)}</option>`)
    .join('');
  fromSel.innerHTML = whOpts;
  toSel.innerHTML = whOpts;

  const tr = getWarehouseByCode('TR');
  const hk = getWarehouseByCode('HK');
  fromSel.value =
    prevFrom && state.warehouses.some((w) => String(w.id) === prevFrom)
      ? prevFrom
      : String((tr || state.warehouses[0])?.id || '');
  toSel.value =
    prevTo && state.warehouses.some((w) => String(w.id) === prevTo)
      ? prevTo
      : String((hk || state.warehouses[1] || state.warehouses[0])?.id || '');

  prodSel.innerHTML = state.products
    .map((p) => `<option value="${p.id}">${esc(p.code)} – ${esc(p.name)}</option>`)
    .join('');
  if (prevProd && state.products.some((p) => String(p.id) === prevProd)) {
    prodSel.value = prevProd;
  }

  updateTransferAvailableInfo();

  // Spárování převodek podle transferGroupId
  const groups = new Map();
  for (const m of state.movements) {
    if (m.type !== 'TRANSFER_OUT' && m.type !== 'TRANSFER_IN') continue;
    const key = m.transferGroupId || `single-${m.id}`;
    const entry = groups.get(key) || { out: null, in: null, createdAt: m.createdAt };
    if (m.type === 'TRANSFER_OUT') entry.out = m;
    if (m.type === 'TRANSFER_IN') entry.in = m;
    groups.set(key, entry);
  }

  const tbody = document.getElementById('transfers-tbody');
  const list = Array.from(groups.values());
  if (list.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="5" class="empty-cell">Zatím nebyly provedeny žádné meziskladové převodky.</td></tr>';
  } else {
    tbody.innerHTML = list
      .map((g) => {
        const ref = g.out || g.in;
        const fromCode = g.out?.warehouseCode || '?';
        const toCode = g.in?.warehouseCode || '?';
        return `
          <tr>
            <td style="white-space:nowrap;">${formatDateTime(ref.createdAt)}</td>
            <td><span class="code-cell">${esc(ref.productCode)}</span> ${esc(ref.productName)}</td>
            <td class="num-cell"><strong>${ref.quantity} ks</strong></td>
            <td><span class="tag tag-neutral">${esc(fromCode)} → ${esc(toCode)}</span></td>
            <td>${esc(ref.note || '—')}</td>
          </tr>
        `;
      })
      .join('');
  }
}

function updateTransferAvailableInfo() {
  const fromWhId = Number(document.getElementById('transfer-from').value);
  const prodId = Number(document.getElementById('transfer-product').value);
  const product = state.products.find((p) => p.id === prodId);
  const available = getProductStockByWhId(product, fromWhId);
  const wh = getWarehouseById(fromWhId);

  document.getElementById('transfer-stock-available-info').innerHTML =
    `K dispozici na skladu <strong>${esc(wh ? wh.code : '?')}</strong>: <strong>${available} ks</strong>`;
}

function renderMovements() {
  const typeFilter = document.getElementById('movement-type-filter').value;
  const visible = state.movements.filter((m) => {
    const matchType = typeFilter === 'ALL' || m.type === typeFilter;
    const matchWh = state.warehouseFilter === 'ALL' || m.warehouseCode === state.warehouseFilter;
    return matchType && matchWh;
  });

  const typeLabel = {
    INCOMING_RECEIPT: '<span class="tag tag-success">Příjemka</span>',
    OUTGOING_ORDER: '<span class="tag tag-warning">Objednávka</span>',
    ORDER_CANCEL_RETURN: '<span class="tag tag-neutral">Storno návrat</span>',
    TRANSFER_IN: '<span class="tag tag-success">Převodka IN</span>',
    TRANSFER_OUT: '<span class="tag tag-warning">Převodka OUT</span>',
    INVENTORY_SURPLUS: '<span class="tag tag-success">Inventura +</span>',
    INVENTORY_SHORTAGE: '<span class="tag tag-danger">Inventura −</span>',
  };

  const tbody = document.getElementById('movements-tbody');
  if (visible.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="7" class="empty-cell">Žádné skladové pohyby pro vybraný filtr.</td></tr>';
    return;
  }

  tbody.innerHTML = visible
    .map((m) => {
      const sign = m.direction === 'IN' ? '+' : '−';
      const dirClass = m.direction === 'IN' ? 'tag-success' : 'tag-danger';
      const refBadge = m.referenceOrderId
        ? `<span class="tag tag-neutral">Obj. #${m.referenceOrderId}</span> `
        : '';
      return `
        <tr>
          <td style="white-space:nowrap;">${formatDateTime(m.createdAt)}</td>
          <td>${typeLabel[m.type] || esc(m.type)}</td>
          <td><span class="code-cell">${esc(m.productCode)}</span> ${esc(m.productName)}</td>
          <td><span class="tag tag-neutral">${esc(m.warehouseCode)}</span></td>
          <td class="num-cell"><span class="tag ${dirClass}">${sign}${m.quantity} ks</span></td>
          <td class="num-cell"><strong>${m.balanceAfter} ks</strong></td>
          <td>${refBadge}${esc(m.note || '—')}</td>
        </tr>
      `;
    })
    .join('');
}

function renderReports() {
  const summaryBar = document.getElementById('report-summary-bar');
  const container = document.getElementById('category-reports-container');
  const report = state.monthlyRevenue;

  if (!report) {
    summaryBar.innerHTML = '<span>Načítání reportu...</span>';
    container.innerHTML = '';
    return;
  }

  summaryBar.innerHTML = `
    <div>
      Čistý obrat za <strong>${esc(report.month)}</strong>:
      <strong>${formatCzk(report.totalNetRevenue)}</strong>
      &nbsp;(${report.totalOrders} nestornovaných objednávek)
    </div>
    <small style="color: var(--text-muted);">${esc(report.note)}</small>
  `;

  const maxRev = Math.max(1, ...report.categories.map((c) => c.revenue));

  container.innerHTML = report.categories
    .map((cat) => {
      const pct = Math.round((cat.revenue / maxRev) * 100);
      return `
        <div class="category-report-card">
          <div class="cat-header">
            <h3>${esc(cat.categoryName)}</h3>
            <span class="tag tag-neutral">${cat.unitsSold} ks</span>
          </div>
          <div class="cat-stats">
            <span>Objednávek: ${cat.orderCount}</span>
            <strong>${formatCzk(cat.revenue)}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${pct}%;"></div>
          </div>
        </div>
      `;
    })
    .join('');
}

// ==========================================
// 4. INTERAKCE, FORMULÁŘE A MODÁLY
// ==========================================

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });
  document.querySelectorAll('.view-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `view-${viewName}`);
  });

  const titles = {
    dashboard: ['Přehled skladu & co hoří', 'Živý přehled zásob, kritického zboží a objednávek z PostgreSQL'],
    stock: ['Zásoby a produkty', 'Správa SKU variant, M:N kategorií, ceníku, příjmů a inventur'],
    orders: ['Objednávky e-shopu', 'Multi-warehouse objednávky s okamžitým odpisem, fixní cenou a stornem'],
    transfers: ['Převodky mezi sklady', 'Atomické přesuny mezi garáží Třebechovice a hlavním skladem HK'],
    movements: ['Pohyby (Audit log)', 'Kompletní historie každé změny stavu zásob bez záporných hodnot'],
    reports: ['Měsíční obraty podle kategorií', 'Přehled tržeb z neměnných historických cen'],
  };
  const [title, subtitle] = titles[viewName] || ['Dřevěnka s.r.o.', ''];
  document.getElementById('page-title').textContent = title;
  document.getElementById('page-subtitle').textContent = subtitle;

  // Zavření mobilního menu
  document.getElementById('sidebar').classList.remove('open');
}

function toggleNewCustomerBox() {
  const sel = document.getElementById('order-customer');
  const box = document.getElementById('new-customer-box');
  box.style.display = sel.value === 'NEW' ? 'flex' : 'none';
}

function openProductModal(productToEdit = null) {
  const modal = document.getElementById('product-modal');
  const title = document.getElementById('modal-product-title');
  const editIdInput = document.getElementById('prod-edit-id');
  const codeInput = document.getElementById('prod-code');
  const nameInput = document.getElementById('prod-name');
  const descInput = document.getElementById('prod-description');
  const buyInput = document.getElementById('prod-price-purchase');
  const sellInput = document.getElementById('prod-price-sale');
  const minInput = document.getElementById('prod-min-limit');
  const initialStocksRow = document.getElementById('prod-initial-stocks-row');
  const catBox = document.getElementById('prod-categories-checkboxes');

  const selectedCatIds = new Set(
    productToEdit ? productToEdit.categories.map((c) => c.id) : []
  );

  catBox.innerHTML = state.categories
    .map(
      (c) => `
      <label class="checkbox-label">
        <input type="checkbox" name="prod-cat" value="${c.id}" ${selectedCatIds.has(c.id) ? 'checked' : ''}>
        <span>${esc(c.name)}</span>
      </label>`
    )
    .join('');

  if (productToEdit) {
    title.textContent = `Upravit produkt ${productToEdit.code}`;
    editIdInput.value = String(productToEdit.id);
    codeInput.value = productToEdit.code;
    codeInput.disabled = true;
    nameInput.value = productToEdit.name;
    descInput.value = productToEdit.description || '';
    buyInput.value = String(productToEdit.purchasePrice);
    sellInput.value = String(productToEdit.sellingPrice);
    minInput.value = String(productToEdit.minStockLevel);
    initialStocksRow.style.display = 'none';
  } else {
    title.textContent = 'Nový produkt (SKU)';
    editIdInput.value = '';
    codeInput.value = '';
    codeInput.disabled = false;
    nameInput.value = '';
    descInput.value = '';
    buyInput.value = '100';
    sellInput.value = '250';
    minInput.value = '5';
    document.getElementById('prod-stock-hk').value = '0';
    document.getElementById('prod-stock-tr').value = '0';
    initialStocksRow.style.display = 'grid';
  }

  modal.classList.add('open');
}

function openStockActionModal(productId, mode = 'RECEIPT') {
  const product = state.products.find((p) => p.id === Number(productId));
  if (!product) return;

  document.getElementById('stock-action-product-id').value = String(product.id);
  document.getElementById('modal-stock-title').textContent = `Skladová operace — ${product.code}`;
  document.getElementById('stock-action-product-label').innerHTML =
    `<strong>${esc(product.name)}</strong> &nbsp;|&nbsp; HK: <strong>${getProductStockQty(product, 'HK')} ks</strong>, TR: <strong>${getProductStockQty(product, 'TR')} ks</strong>`;
  document.getElementById('stock-action-mode').value = mode;
  document.getElementById('stock-action-quantity').value = '5';
  document.getElementById('stock-action-note').value =
    mode === 'RECEIPT' ? 'Příjem zboží od dodavatele' : '';

  const whSel = document.getElementById('stock-action-warehouse');
  whSel.innerHTML = state.warehouses
    .map((w) => `<option value="${w.id}">${esc(w.code)} – ${esc(w.name)}</option>`)
    .join('');

  document.getElementById('stock-action-modal').classList.add('open');
}

function bindEvents() {
  // Navigace
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });
  document.querySelectorAll('[data-go-view]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.goView));
  });
  document.getElementById('btn-quick-order').addEventListener('click', () => switchView('orders'));
  document.getElementById('mobile-toggle').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  // Obnovení dat z API
  document.getElementById('btn-refresh-data').addEventListener('click', async () => {
    await loadAllData();
    showToast('Data byla aktualizována z databáze.', 'success');
  });

  // Globální filtr skladu
  document.getElementById('warehouse-filter').addEventListener('change', async (e) => {
    state.warehouseFilter = e.target.value;
    await loadAllData();
  });

  // Filtry produktů, objednávek, pohybů a měsíce
  document.getElementById('product-search').addEventListener('input', renderProducts);
  document.getElementById('category-filter').addEventListener('change', renderProducts);
  document.getElementById('orders-status-filter').addEventListener('change', renderOrdersView);
  document.getElementById('movement-type-filter').addEventListener('change', renderMovements);
  document.getElementById('report-month-picker').addEventListener('change', async (e) => {
    if (e.target.value) {
      state.reportMonth = e.target.value;
      await reloadMonthlyRevenue();
    }
  });

  // Nový zákazník inline
  document.getElementById('order-customer').addEventListener('change', toggleNewCustomerBox);
  document.getElementById('btn-save-new-customer').addEventListener('click', async () => {
    const name = document.getElementById('new-cust-name').value.trim();
    const email = document.getElementById('new-cust-email').value.trim();
    const phone = document.getElementById('new-cust-phone').value.trim();
    if (!name || !email) {
      showToast('Zadejte jméno a platný e-mail zákazníka.', 'danger');
      return;
    }
    try {
      const created = await apiRequest('/customers', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone: phone || null }),
      });
      state.customers.unshift(created);
      document.getElementById('new-cust-name').value = '';
      document.getElementById('new-cust-email').value = '';
      document.getElementById('new-cust-phone').value = '';
      renderOrdersView();
      document.getElementById('order-customer').value = String(created.id);
      toggleNewCustomerBox();
      showToast(`Zákazník ${created.name} byl uložen.`, 'success');
    } catch (error) {
      showToast(error.message, 'danger');
    }
  });

  // Přidání a úprava položek nové objednávky
  document.getElementById('btn-add-order-item').addEventListener('click', () => {
    if (state.products.length === 0 || state.warehouses.length === 0) return;
    const hk = getWarehouseByCode('HK') || state.warehouses[0];
    state.orderDraftItems.push({
      productId: state.products[0].id,
      warehouseId: hk.id,
      quantity: 1,
    });
    renderOrderDraftItems();
  });

  document.getElementById('simulated-items-list').addEventListener('change', (e) => {
    const field = e.target.dataset.draftField;
    if (!field) return;
    const idx = Number(e.target.dataset.idx);
    if (!state.orderDraftItems[idx]) return;
    state.orderDraftItems[idx][field] = Number(e.target.value);
    if (field === 'productId') {
      renderOrderDraftItems();
    } else {
      updateOrderValidationPreview();
    }
  });

  document.getElementById('simulated-items-list').addEventListener('input', (e) => {
    if (e.target.dataset.draftField === 'quantity') {
      const idx = Number(e.target.dataset.idx);
      if (state.orderDraftItems[idx]) {
        state.orderDraftItems[idx].quantity = Number(e.target.value);
        updateOrderValidationPreview();
      }
    }
  });

  document.getElementById('simulated-items-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-draft]');
    if (!btn) return;
    const idx = Number(btn.dataset.removeDraft);
    state.orderDraftItems.splice(idx, 1);
    renderOrderDraftItems();
  });

  // Odeslání nové objednávky (POST /api/orders)
  document.getElementById('order-simulator-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const customerVal = document.getElementById('order-customer').value;
    if (!customerVal || customerVal === 'NEW') {
      showToast('Nejdříve uložte nebo vyberte zákazníka.', 'danger');
      return;
    }
    if (state.orderDraftItems.length === 0) {
      showToast('Objednávka musí mít alespoň jednu položku.', 'danger');
      return;
    }

    const payload = {
      customerId: Number(customerVal),
      note: document.getElementById('order-note').value.trim() || undefined,
      items: state.orderDraftItems.map((i) => ({
        productId: Number(i.productId),
        warehouseId: Number(i.warehouseId),
        quantity: Number(i.quantity),
      })),
    };

    try {
      const created = await apiRequest('/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      document.getElementById('order-note').value = '';
      showToast(
        `Objednávka ${created.orderNumber} (${formatCzk(created.totalPrice)}) vytvořena a zásoby ihned odečteny.`,
        'success'
      );
      await loadAllData();
    } catch (error) {
      showToast(error.message, 'danger');
    }
  });

  // Převodka formulář
  document.getElementById('transfer-from').addEventListener('change', () => {
    const fromSel = document.getElementById('transfer-from');
    const toSel = document.getElementById('transfer-to');
    if (fromSel.value === toSel.value && state.warehouses.length > 1) {
      const other = state.warehouses.find((w) => String(w.id) !== fromSel.value);
      if (other) toSel.value = String(other.id);
    }
    updateTransferAvailableInfo();
  });
  document.getElementById('transfer-product').addEventListener('change', updateTransferAvailableInfo);

  document.getElementById('transfer-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      productId: Number(document.getElementById('transfer-product').value),
      fromWarehouseId: Number(document.getElementById('transfer-from').value),
      toWarehouseId: Number(document.getElementById('transfer-to').value),
      quantity: Number(document.getElementById('transfer-quantity').value),
      note: document.getElementById('transfer-note').value.trim() || undefined,
    };

    try {
      await apiRequest('/stock/transfer', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      document.getElementById('transfer-note').value = '';
      showToast(`Převodka ${payload.quantity} ks byla úspěšně zaúčtována.`, 'success');
      await loadAllData();
    } catch (error) {
      showToast(error.message, 'danger');
    }
  });

  // Hromadná převodka chybějících z garáže TR do HK
  document.getElementById('btn-quick-transfer-all').addEventListener('click', async () => {
    const tr = getWarehouseByCode('TR');
    const hk = getWarehouseByCode('HK');
    if (!tr || !hk) return;

    const candidates = state.lowStock.filter(
      (i) => i.warehouseId === hk.id && i.otherWarehousesQuantity > 0
    );
    if (candidates.length === 0) {
      showToast('Žádnou kritickou položku nelze doplnit převodkou z garáže.', 'info');
      return;
    }

    let transferredCount = 0;
    try {
      for (const item of candidates) {
        const qty = Math.min(item.deficit, item.otherWarehousesQuantity);
        if (qty <= 0) continue;
        await apiRequest('/stock/transfer', {
          method: 'POST',
          body: JSON.stringify({
            productId: item.productId,
            fromWarehouseId: tr.id,
            toWarehouseId: hk.id,
            quantity: qty,
            note: 'Rychlé doplnění kritické zásoby z dashboardu',
          }),
        });
        transferredCount++;
      }
      showToast(`Provedeno ${transferredCount} převodek z garáže TR do HK.`, 'success');
      await loadAllData();
    } catch (error) {
      showToast(error.message, 'danger');
      await loadAllData();
    }
  });

  // Delegované kliky na akce v tabulkách (objednávky, produkty, rychlé převodky)
  document.body.addEventListener('click', async (e) => {
    const statusBtn = e.target.closest('[data-order-status]');
    if (statusBtn) {
      const orderId = Number(statusBtn.dataset.orderStatus);
      const nextStatus = statusBtn.dataset.nextStatus;
      try {
        const updated = await apiRequest(`/orders/${orderId}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        showToast(`Objednávka ${updated.orderNumber} převedena do stavu ${updated.status}.`, 'success');
        await loadAllData();
      } catch (error) {
        showToast(error.message, 'danger');
      }
      return;
    }

    const cancelBtn = e.target.closest('[data-cancel-order]');
    if (cancelBtn) {
      const orderId = Number(cancelBtn.dataset.cancelOrder);
      if (!window.confirm('Opravdu chcete stornovat objednávku? Všechny kusy se vrátí zpět na původní sklady.')) {
        return;
      }
      try {
        const cancelled = await apiRequest(`/orders/${orderId}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ note: 'Storno objednávky z administrace' }),
        });
        showToast(`Objednávka ${cancelled.orderNumber} stornována a zásoby vráceny na sklady.`, 'success');
        await loadAllData();
      } catch (error) {
        showToast(error.message, 'danger');
      }
      return;
    }

    const quickTransferBtn = e.target.closest('[data-quick-transfer]');
    if (quickTransferBtn) {
      const productId = Number(quickTransferBtn.dataset.quickTransfer);
      const toWarehouseId = Number(quickTransferBtn.dataset.targetWh);
      const qty = Number(quickTransferBtn.dataset.qty);
      const fromWh = state.warehouses.find((w) => w.id !== toWarehouseId);
      if (!fromWh) return;
      try {
        await apiRequest('/stock/transfer', {
          method: 'POST',
          body: JSON.stringify({
            productId,
            fromWarehouseId: fromWh.id,
            toWarehouseId,
            quantity: qty,
            note: 'Rychlá převodka ze sekce Co hoří',
          }),
        });
        showToast(`Převodka ${qty} ks úspěšně dokončena.`, 'success');
        await loadAllData();
      } catch (error) {
        showToast(error.message, 'danger');
      }
      return;
    }

    const openStockBtn = e.target.closest('[data-open-stock-modal]');
    if (openStockBtn) {
      openStockActionModal(openStockBtn.dataset.openStockModal, openStockBtn.dataset.mode || 'RECEIPT');
      return;
    }

    const editProdBtn = e.target.closest('[data-edit-product]');
    if (editProdBtn) {
      const product = state.products.find((p) => p.id === Number(editProdBtn.dataset.editProduct));
      if (product) openProductModal(product);
    }
  });

  // Modál produktu (přidání / úprava)
  document.getElementById('btn-add-product-modal').addEventListener('click', () => openProductModal(null));
  const closeProdModal = () => document.getElementById('product-modal').classList.remove('open');
  document.getElementById('modal-product-close').addEventListener('click', closeProdModal);
  document.getElementById('modal-product-cancel').addEventListener('click', closeProdModal);

  document.getElementById('product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editId = document.getElementById('prod-edit-id').value;
    const categoryIds = Array.from(
      document.querySelectorAll('input[name="prod-cat"]:checked')
    ).map((el) => Number(el.value));

    const payload = {
      name: document.getElementById('prod-name').value.trim(),
      description: document.getElementById('prod-description').value.trim() || null,
      purchasePrice: Number(document.getElementById('prod-price-purchase').value),
      sellingPrice: Number(document.getElementById('prod-price-sale').value),
      minStockLevel: Number(document.getElementById('prod-min-limit').value),
      categoryIds,
    };

    try {
      if (editId) {
        const updated = await apiRequest(`/products/${editId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(
          `Produkt ${updated.code} byl upraven (historické ceny v minulých objednávkách zůstaly nedotčeny).`,
          'success'
        );
      } else {
        const created = await apiRequest('/products', {
          method: 'POST',
          body: JSON.stringify({
            code: document.getElementById('prod-code').value.trim(),
            ...payload,
          }),
        });

        const initHk = Number(document.getElementById('prod-stock-hk').value || 0);
        const initTr = Number(document.getElementById('prod-stock-tr').value || 0);
        const hk = getWarehouseByCode('HK');
        const tr = getWarehouseByCode('TR');

        if (initHk > 0 && hk) {
          await apiRequest('/stock/receipt', {
            method: 'POST',
            body: JSON.stringify({
              productId: created.id,
              warehouseId: hk.id,
              quantity: initHk,
              note: 'Počáteční naskladnění při založení produktu',
            }),
          });
        }
        if (initTr > 0 && tr) {
          await apiRequest('/stock/receipt', {
            method: 'POST',
            body: JSON.stringify({
              productId: created.id,
              warehouseId: tr.id,
              quantity: initTr,
              note: 'Počáteční naskladnění při založení produktu (garáž)',
            }),
          });
        }

        showToast(`Produkt ${created.code} byl vytvořen.`, 'success');
      }

      closeProdModal();
      await loadAllData();
    } catch (error) {
      showToast(error.message, 'danger');
    }
  });

  // Modál skladové operace (příjem / inventura)
  const closeStockModal = () => document.getElementById('stock-action-modal').classList.remove('open');
  document.getElementById('modal-stock-close').addEventListener('click', closeStockModal);
  document.getElementById('modal-stock-cancel').addEventListener('click', closeStockModal);

  document.getElementById('stock-action-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = document.getElementById('stock-action-mode').value;
    const productId = Number(document.getElementById('stock-action-product-id').value);
    const warehouseId = Number(document.getElementById('stock-action-warehouse').value);
    const quantity = Number(document.getElementById('stock-action-quantity').value);
    const note = document.getElementById('stock-action-note').value.trim();

    try {
      if (mode === 'RECEIPT') {
        await apiRequest('/stock/receipt', {
          method: 'POST',
          body: JSON.stringify({ productId, warehouseId, quantity, note }),
        });
        showToast(`Naskladněno +${quantity} ks.`, 'success');
      } else {
        await apiRequest('/stock/inventory', {
          method: 'POST',
          body: JSON.stringify({
            productId,
            warehouseId,
            adjustmentType: mode,
            quantity,
            note,
          }),
        });
        showToast(
          `Inventurní ${mode === 'SURPLUS' ? 'přebytek' : 'manko'} (${quantity} ks) byl zaúčtován.`,
          'success'
        );
      }

      closeStockModal();
      await loadAllData();
    } catch (error) {
      showToast(error.message, 'danger');
    }
  });
}

// ==========================================
// 5. START APLIKACE
// ==========================================

document.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  void loadAllData();
});
