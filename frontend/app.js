/**
 * Dřevěnka s.r.o. - Skladový systém (Frontend Wireframe Logic)
 * 
 * Tento kód simuluje aplikační a datovou vrstvu přímo v prohlížeči,
 * aby si klient (Petr Doležal) a vyučující mohli plně proklikat
 * byznys logiku:
 * - Ověření okamžité rezervace vs. odmítnutí při nedostatku zásob
 * - Fyzický výdej při expedici a zápis do audit logu (StockMovement)
 * - Meziskladové převodky (Garáž Třebechovice -> Sklad HK)
 * - Hlášení „Co hoří“ (položky pod minimem)
 * - Obrat po kategoriích (M:N vazba)
 */

// ==========================================
// 1. VÝCHOZÍ SYNTETICKÁ DATA (SEED DATA)
// ==========================================

const DEFAULT_CATEGORIES = [
  { id: 1, name: "Pro batolata", slug: "pro-batolata" },
  { id: 2, name: "Dárky do 500 Kč", slug: "darky-do-500" },
  { id: 3, name: "Motorické hračky", slug: "motoricke-hracky" },
  { id: 4, name: "Dřevěné stavebnice", slug: "stavebnice" },
  { id: 5, name: "Tradiční řemeslo", slug: "tradicni-remeslo" },
  { id: 6, name: "Dárky nad 1000 Kč", slug: "darky-nad-1000" }
];

const DEFAULT_PRODUCTS = [
  {
    id: 1,
    code: "HRC-001",
    name: "Dřevěná káča barevná",
    description: "Ručně soustružená tradiční káča z bukového dřeva, malovaná nezávadnými barvami.",
    categoryIds: [1, 2, 5], // M:N vazba
    purchasePrice: 45,
    sellingPrice: 120,
    minLimit: 15,
    stocks: {
      HK: { physical: 8, reserved: 2 }, // 8 - 2 = 6 disponibilních (HOŘÍ! Min je 15)
      TR: { physical: 35, reserved: 0 }  // V garáži je 35 ks k dispozici
    }
  },
  {
    id: 2,
    code: "HRC-002",
    name: "Tahací kačenka na provázku",
    description: "Klasická dětská hračka s klapajícími křidélky při jízdě.",
    categoryIds: [1, 3],
    purchasePrice: 95,
    sellingPrice: 240,
    minLimit: 10,
    stocks: {
      HK: { physical: 14, reserved: 0 },
      TR: { physical: 0, reserved: 0 }
    }
  },
  {
    id: 3,
    code: "HRC-003",
    name: "Stavebnice Kostky 100 ks (přírodní)",
    description: "Sada hladce broušených kostek různých tvarů v bavlněném pytli.",
    categoryIds: [2, 3, 4],
    purchasePrice: 190,
    sellingPrice: 450,
    minLimit: 10,
    stocks: {
      HK: { physical: 4, reserved: 0 }, // HOŘÍ! Min je 10
      TR: { physical: 16, reserved: 0 }  // V garáži 16 ks
    }
  },
  {
    id: 4,
    code: "HRC-004",
    name: "Houpací kůň Šemík (masiv)",
    description: "Luxusní velký kůň z masivního jasanu s koženým sedlem.",
    categoryIds: [5, 6],
    purchasePrice: 850,
    sellingPrice: 1950,
    minLimit: 3,
    stocks: {
      HK: { physical: 2, reserved: 1 }, // 2 - 1 = 1 ks volný
      TR: { physical: 4, reserved: 0 }
    }
  },
  {
    id: 5,
    code: "HRC-005",
    name: "Dřevěná vláčkodráha Basic (40 dílů)",
    description: "Koleje, most, mašinka se dvěma magnetickými vagónky.",
    categoryIds: [2, 3, 4],
    purchasePrice: 210,
    sellingPrice: 490,
    minLimit: 10,
    stocks: {
      HK: { physical: 18, reserved: 3 },
      TR: { physical: 25, reserved: 0 }
    }
  },
  {
    id: 6,
    code: "HRC-006",
    name: "Vkládací domeček s tvary",
    description: "Didaktická hračka pro rozvoj jemné motoriky a poznávání geometrie.",
    categoryIds: [1, 3],
    purchasePrice: 130,
    sellingPrice: 320,
    minLimit: 8,
    stocks: {
      HK: { physical: 11, reserved: 0 },
      TR: { physical: 6, reserved: 0 }
    }
  }
];

const DEFAULT_ORDERS = [
  {
    id: "ORD-2026-101",
    customerName: "Jana Králová",
    customerEmail: "jana.kralova@seznam.cz",
    warehouse: "HK",
    status: "CONFIRMED", // CONFIRMED = rezervováno, DISPATCHED = vyexpedováno
    createdAt: "2026-10-23 09:15",
    items: [
      { productId: 1, quantity: 2, unitPrice: 120 },
      { productId: 4, quantity: 1, unitPrice: 1950 }
    ],
    totalPrice: 2190
  },
  {
    id: "ORD-2026-102",
    customerName: "Mateřská škola Pastelka",
    customerEmail: "reditelka@mspastelka.cz",
    warehouse: "HK",
    status: "CONFIRMED",
    createdAt: "2026-10-23 11:30",
    items: [
      { productId: 5, quantity: 3, unitPrice: 490 }
    ],
    totalPrice: 1470
  },
  {
    id: "ORD-2026-098",
    customerName: "Tomáš Dvořák",
    customerEmail: "tomas.dvorak@gmail.com",
    warehouse: "HK",
    status: "DISPATCHED",
    createdAt: "2026-10-22 14:20",
    items: [
      { productId: 2, quantity: 2, unitPrice: 240 }
    ],
    totalPrice: 480
  }
];

const DEFAULT_MOVEMENTS = [
  {
    id: "MOV-001",
    date: "2026-10-20 08:30",
    type: "INCOMING_RECEIPT",
    productCode: "HRC-001",
    productName: "Dřevěná káča barevná",
    warehouse: "TR",
    quantity: 40,
    balanceAfter: 40,
    note: "Příjem z truhlářství Mistr Dub, dodací list #442"
  },
  {
    id: "MOV-002",
    date: "2026-10-21 10:00",
    type: "TRANSFER_OUT",
    productCode: "HRC-001",
    productName: "Dřevěná káča barevná",
    warehouse: "TR",
    quantity: -5,
    balanceAfter: 35,
    note: "Převoz do HK (zásobování)"
  },
  {
    id: "MOV-003",
    date: "2026-10-21 11:15",
    type: "TRANSFER_IN",
    productCode: "HRC-001",
    productName: "Dřevěná káča barevná",
    warehouse: "HK",
    quantity: 5,
    balanceAfter: 10,
    note: "Příjem z garáže TR"
  },
  {
    id: "MOV-004",
    date: "2026-10-22 15:45",
    type: "OUTGOING_ORDER",
    productCode: "HRC-002",
    productName: "Tahací kačenka na provázku",
    warehouse: "HK",
    quantity: -2,
    balanceAfter: 14,
    note: "Expedice objednávky ORD-2026-098"
  }
];

const DEFAULT_TRANSFERS = [
  {
    id: "TRF-001",
    date: "2026-10-21 10:30",
    productName: "Dřevěná káča barevná",
    quantity: 5,
    from: "Garáž Třebechovice",
    to: "Sklad Hradec Králové",
    note: "Doplnění prodeje",
    by: "Petr Doležal"
  }
];

// ==========================================
// 2. STATE MANAGEMENT (Uložení a načtení)
// ==========================================

class AppState {
  constructor() {
    this.loadState();
  }

  loadState() {
    const saved = localStorage.getItem("drevenka_stock_state_v1");
    if (saved) {
      try {
        const data = JSON.parse(saved);
        this.categories = data.categories || DEFAULT_CATEGORIES;
        this.products = data.products || DEFAULT_PRODUCTS;
        this.orders = data.orders || DEFAULT_ORDERS;
        this.movements = data.movements || DEFAULT_MOVEMENTS;
        this.transfers = data.transfers || DEFAULT_TRANSFERS;
        return;
      } catch (e) {
        console.error("Chyba při načítání stavu, načítám výchozí data", e);
      }
    }
    this.resetToDefaults();
  }

  saveState() {
    localStorage.setItem("drevenka_stock_state_v1", JSON.stringify({
      categories: this.categories,
      products: this.products,
      orders: this.orders,
      movements: this.movements,
      transfers: this.transfers
    }));
  }

  resetToDefaults() {
    this.categories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));
    this.products = JSON.parse(JSON.stringify(DEFAULT_PRODUCTS));
    this.orders = JSON.parse(JSON.stringify(DEFAULT_ORDERS));
    this.movements = JSON.parse(JSON.stringify(DEFAULT_MOVEMENTS));
    this.transfers = JSON.parse(JSON.stringify(DEFAULT_TRANSFERS));
    this.saveState();
  }

  // Pomocné výpočty
  getAvailable(product, warehouse = "HK") {
    const s = product.stocks[warehouse] || { physical: 0, reserved: 0 };
    return Math.max(0, s.physical - s.reserved);
  }

  getTotalStock(product) {
    const hk = product.stocks.HK || { physical: 0, reserved: 0 };
    const tr = product.stocks.TR || { physical: 0, reserved: 0 };
    return {
      physical: hk.physical + tr.physical,
      reserved: hk.reserved + tr.reserved,
      available: (hk.physical - hk.reserved) + (tr.physical - tr.reserved)
    };
  }
}

const state = new AppState();
let selectedWarehouseFilter = "HK"; // ALL | HK | TR

// ==========================================
// 3. UI KONTROLER A RENDERERY
// ==========================================

document.addEventListener("DOMContentLoaded", () => {
  initNavigation();
  initWarehouseSelector();
  initSimulator();
  initTransfers();
  initProductModal();
  initResetButton();
  renderAll();
});

function initNavigation() {
  const navButtons = document.querySelectorAll(".nav-item");
  const views = document.querySelectorAll(".view-panel");
  const titles = {
    dashboard: { title: "Přehled skladu & co hoří", subtitle: "Rychlý náhled zásob, kritického zboží a rozpracovaných objednávek" },
    stock: { title: "Skladové karty a produkty", subtitle: "Kompletní ceník, fyzický a disponibilní stav na jednotlivých skladech" },
    orders: { title: "Objednávky e-shopu & simulátor", subtitle: "Ověření dostupnosti před potvrzením a fyzická expedice zásob" },
    transfers: { title: "Meziskladové přesuny (Převodky)", subtitle: "Přesuny zboží mezi garáží v Třebechovicích a hlavním skladem v HK" },
    movements: { title: "Auditní záznam pohybů (StockMovement)", subtitle: "Nezměnitelná historie každého příjmu, výdeje a převodky" },
    reports: { title: "Měsíční obraty po kategoriích", subtitle: "Přehled tržeb za expedované objednávky podle jednotlivých kategorií" }
  };

  navButtons.forEach(btn => {
    btn.addEventListener("click", () => {
      const targetView = btn.dataset.view;
      switchView(targetView);
    });
  });

  // Delegace tlačítek s data-go-view
  document.addEventListener("click", (e) => {
    const goViewBtn = e.target.closest("[data-go-view]");
    if (goViewBtn) {
      switchView(goViewBtn.dataset.goView);
    }
  });

  // Mobilní menu toggle
  const mobileToggle = document.getElementById("mobile-toggle");
  const sidebar = document.getElementById("sidebar");
  if (mobileToggle && sidebar) {
    mobileToggle.addEventListener("click", () => {
      sidebar.classList.toggle("open");
    });
  }

  // Tlačítko "+ Simulovat objednávku" v horní liště
  const btnQuickOrder = document.getElementById("btn-quick-order");
  if (btnQuickOrder) {
    btnQuickOrder.addEventListener("click", () => {
      switchView("orders");
      const simulatorBox = document.querySelector(".simulator-panel");
      if (simulatorBox) {
        simulatorBox.scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  function switchView(viewName) {
    navButtons.forEach(b => b.classList.toggle("active", b.dataset.view === viewName));
    views.forEach(v => v.classList.toggle("active", v.id === `view-${viewName}`));

    if (titles[viewName]) {
      document.getElementById("page-title").textContent = titles[viewName].title;
      document.getElementById("page-subtitle").textContent = titles[viewName].subtitle;
    }

    if (window.innerWidth <= 900 && sidebar) {
      sidebar.classList.remove("open");
    }

    renderAll();
  }
}

function initWarehouseSelector() {
  const select = document.getElementById("warehouse-filter");
  const badgeLabel = document.getElementById("current-warehouse-label");

  select.addEventListener("change", (e) => {
    selectedWarehouseFilter = e.target.value;
    if (selectedWarehouseFilter === "ALL") {
      badgeLabel.textContent = "Všechny sklady";
    } else if (selectedWarehouseFilter === "HK") {
      badgeLabel.textContent = "HK – Hlavní sklad";
    } else {
      badgeLabel.textContent = "TR – Garáž Třebechovice";
    }
    renderAll();
  });
}

function initResetButton() {
  const btn = document.getElementById("btn-reset-data");
  btn.addEventListener("click", () => {
    if (confirm("Opravdu chcete obnovit ukázková data Dřevěnky do výchozího stavu?")) {
      state.resetToDefaults();
      showToast("Data byla obnovena do výchozího stavu.", "success");
      renderAll();
    }
  });
}

// ==========================================
// 4. RENDEROVÁNÍ ZOBRAZENÍ
// ==========================================

function renderAll() {
  renderKPIs();
  renderBurnSection();
  renderStockTable();
  renderOrders();
  renderTransfers();
  renderMovements();
  renderReports();
  updateCategoryDropdowns();
}

function renderKPIs() {
  const isAll = selectedWarehouseFilter === "ALL";
  let burningCount = 0;
  let totalPhysical = 0;
  let totalReserved = 0;
  let totalSaleValue = 0;
  let totalPurchaseValue = 0;

  state.products.forEach(p => {
    const hk = p.stocks.HK || { physical: 0, reserved: 0 };
    const tr = p.stocks.TR || { physical: 0, reserved: 0 };

    let phys = 0;
    let res = 0;

    if (isAll) {
      phys = hk.physical + tr.physical;
      res = hk.reserved + tr.reserved;
    } else if (selectedWarehouseFilter === "HK") {
      phys = hk.physical;
      res = hk.reserved;
    } else {
      phys = tr.physical;
      res = tr.reserved;
    }

    totalPhysical += phys;
    totalReserved += res;
    totalSaleValue += phys * p.sellingPrice;
    totalPurchaseValue += phys * p.purchasePrice;

    // Kritická položka: pokud na HK zásoba klesne pod minLimit
    if (hk.physical < p.minLimit) {
      burningCount++;
    }
  });

  const activeOrdersCount = state.orders.filter(o => o.status === "CONFIRMED").length;

  document.getElementById("kpi-burn-count").textContent = burningCount;
  document.getElementById("counter-burn").textContent = burningCount;
  document.getElementById("kpi-total-stock").textContent = `${totalPhysical} ks`;
  document.getElementById("kpi-reserved-stock").textContent = totalReserved;
  document.getElementById("kpi-active-orders").textContent = activeOrdersCount;
  document.getElementById("counter-orders").textContent = activeOrdersCount;
  document.getElementById("kpi-stock-value").textContent = `${totalSaleValue.toLocaleString("cs-CZ")} Kč`;
  document.getElementById("kpi-stock-purchase").textContent = `Nákupní hodnota: ${totalPurchaseValue.toLocaleString("cs-CZ")} Kč`;
}

function renderBurnSection() {
  const tbody = document.getElementById("burn-tbody");
  tbody.innerHTML = "";

  // Hledáme položky pod limitem na HK
  const burningProducts = state.products.filter(p => p.stocks.HK.physical < p.minLimit);

  if (burningProducts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: var(--success); padding: 24px;">✓ Žádné položky nejsou pod minimální zásobou. Všechny sklady jsou saturovány!</td></tr>`;
    return;
  }

  burningProducts.forEach(p => {
    const diff = p.minLimit - p.stocks.HK.physical;
    const trAvailable = Math.max(0, p.stocks.TR.physical - p.stocks.TR.reserved);
    const canTransferFromTR = trAvailable > 0;

    const tr = document.createElement("tr");
    tr.className = "row-danger";
    tr.innerHTML = `
      <td class="code-cell">${p.code}</td>
      <td><strong>${p.name}</strong></td>
      <td>
        <span style="color: var(--danger); font-weight: 700;">${p.stocks.HK.physical} ks</span> 
        <span style="color: var(--text-dim);">/ min ${p.minLimit} ks</span>
        <br><small style="color: var(--text-dim);">(Chybí: <strong>${diff} ks</strong>)</small>
      </td>
      <td>
        ${p.stocks.TR.physical > 0 
          ? `<strong style="color: var(--accent-amber-light);">${p.stocks.TR.physical} ks</strong> skladem` 
          : `<span style="color: var(--text-dim);">0 ks v garáži</span>`}
      </td>
      <td><span class="tag tag-danger">🔥 Chybí ${diff} ks</span></td>
      <td>
        ${canTransferFromTR ? `
          <button class="btn btn-secondary btn-sm" onclick="quickTransfer('${p.id}', ${Math.min(diff, trAvailable)})">
            🚚 Převézt ${Math.min(diff, trAvailable)} ks z garáže
          </button>
        ` : `
          <span class="tag tag-neutral">Nutno objednat u truhláře</span>
        `}
      </td>
    `;
    tbody.appendChild(tr);
  });

  // Tlačítko pro hromadný přesun
  const btnTransferAll = document.getElementById("btn-quick-transfer-all");
  btnTransferAll.onclick = () => {
    let transferredCount = 0;
    burningProducts.forEach(p => {
      const diff = p.minLimit - p.stocks.HK.physical;
      const trAvailable = Math.max(0, p.stocks.TR.physical - p.stocks.TR.reserved);
      const toMove = Math.min(diff, trAvailable);
      if (toMove > 0) {
        executeTransfer(p.id, "TR", "HK", toMove, "Automatická saturační převodka pro Co hoří");
        transferredCount++;
      }
    });

    if (transferredCount > 0) {
      showToast(`Úspěšně provedeny převodky pro ${transferredCount} produktů z garáže do HK!`, "success");
      renderAll();
    } else {
      showToast("V garáži není dostatek volných zásob pro automatický převoz.", "danger");
    }
  };
}

window.quickTransfer = function(productId, amount) {
  const p = state.products.find(x => x.id == productId);
  if (!p) return;
  executeTransfer(p.id, "TR", "HK", amount, `Rychlý převoz pro pokrytí minimální zásoby v HK`);
  showToast(`Převezeno ${amount} ks „${p.name}“ z Garáže do HK!`, "success");
  renderAll();
};

function renderStockTable() {
  const tbody = document.getElementById("products-tbody");
  tbody.innerHTML = "";

  const searchVal = document.getElementById("product-search")?.value.toLowerCase() || "";
  const catVal = document.getElementById("category-filter")?.value || "ALL";

  const filtered = state.products.filter(p => {
    const matchSearch = p.name.toLowerCase().includes(searchVal) || p.code.toLowerCase().includes(searchVal);
    const matchCat = catVal === "ALL" || p.categoryIds.includes(parseInt(catVal));
    return matchSearch && matchCat;
  });

  filtered.forEach(p => {
    const hk = p.stocks.HK;
    const tr = p.stocks.TR;
    const hkAvail = Math.max(0, hk.physical - hk.reserved);
    const isUnderMin = hk.physical < p.minLimit;

    // Kategorie tagy
    const catTags = p.categoryIds.map(cid => {
      const cat = state.categories.find(c => c.id === cid);
      return cat ? `<span class="tag-category">${cat.name}</span>` : "";
    }).join("");

    const trRow = document.createElement("tr");
    if (isUnderMin) trRow.classList.add("row-danger");

    trRow.innerHTML = `
      <td class="code-cell">${p.code}</td>
      <td>
        <strong>${p.name}</strong>
        <div style="font-size: 0.75rem; color: var(--text-dim); max-width: 280px;">${p.description}</div>
      </td>
      <td>${catTags}</td>
      <td>
        <strong>${hk.physical} ks</strong>
        ${hk.reserved > 0 ? `<br><small style="color: var(--accent-amber);">(${hk.reserved} rez.)</small>` : ""}
      </td>
      <td><strong>${tr.physical} ks</strong></td>
      <td>
        <span class="num-cell" style="color: ${hkAvail === 0 ? 'var(--danger)' : hkAvail < 5 ? 'var(--accent-amber)' : 'var(--success)'}; font-size: 0.95rem;">
          ${hkAvail} ks
        </span>
      </td>
      <td>${p.minLimit} ks ${isUnderMin ? '<span class="tag tag-danger" style="margin-left: 4px;">Hoří</span>' : ''}</td>
      <td class="num-cell">${p.purchasePrice} Kč / <strong style="color: #fff;">${p.sellingPrice} Kč</strong></td>
      <td>
        <button class="btn btn-secondary btn-sm" onclick="openTransferModalFor('${p.id}')">
          🔄 Převést
        </button>
      </td>
    `;
    tbody.appendChild(trRow);
  });
}

// Vyhledávání a filtry produktů
document.getElementById("product-search")?.addEventListener("input", renderStockTable);
document.getElementById("category-filter")?.addEventListener("change", renderStockTable);

function renderOrders() {
  const dashTbody = document.getElementById("dashboard-orders-tbody");
  const allTbody = document.getElementById("all-orders-tbody");
  dashTbody.innerHTML = "";
  allTbody.innerHTML = "";

  state.orders.forEach(order => {
    const itemsDesc = order.items.map(it => {
      const pr = state.products.find(p => p.id === it.productId);
      return `${it.quantity}x ${pr ? pr.name : 'Zboží'}`;
    }).join(", ");

    const isConfirmed = order.status === "CONFIRMED";
    const statusTag = isConfirmed 
      ? `<span class="tag tag-warning">Rezervováno (Čeká)</span>` 
      : `<span class="tag tag-success">Vyexpedováno</span>`;

    const actionBtn = isConfirmed ? `
      <button class="btn btn-primary btn-sm" onclick="dispatchOrder('${order.id}')">
        📦 Expedovat
      </button>
      <button class="btn btn-text danger-text" onclick="cancelOrder('${order.id}')" style="margin-left: 6px;">
        Storno
      </button>
    ` : `<span style="color: var(--text-dim); font-size: 0.8rem;">Vyskladněno</span>`;

    const rowHtml = `
      <td class="code-cell">${order.id}</td>
      <td>
        <strong>${order.customerName}</strong>
        <br><small style="color: var(--text-dim);">${order.customerEmail}</small>
      </td>
      <td style="font-size: 0.82rem;">${itemsDesc}</td>
      <td class="num-cell" style="color: var(--accent-amber-light);">${order.totalPrice.toLocaleString("cs-CZ")} Kč</td>
      <td><span class="tag tag-neutral">${order.warehouse === 'HK' ? 'Sklad HK' : 'Garáž TR'}</span></td>
      <td>${statusTag}</td>
      <td>${actionBtn}</td>
    `;

    // Do dashboardu jen potvrzené čekající
    if (isConfirmed) {
      const trDash = document.createElement("tr");
      trDash.innerHTML = rowHtml;
      dashTbody.appendChild(trDash);
    }

    const trAll = document.createElement("tr");
    trAll.innerHTML = rowHtml;
    allTbody.appendChild(trAll);
  });

  if (dashTbody.children.length === 0) {
    dashTbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--text-muted); padding: 20px;">Všechny objednávky byly vyexpedovány. Žádná nečeká na skladě!</td></tr>`;
  }
}

// Expedice objednávky (Fyzické odepsání + auditní záznam)
window.dispatchOrder = function(orderId) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order || order.status !== "CONFIRMED") return;

  // Fyzicky odepíšeme zásoby a snížíme rezervace
  order.items.forEach(it => {
    const prod = state.products.find(p => p.id === it.productId);
    if (prod && prod.stocks[order.warehouse]) {
      const st = prod.stocks[order.warehouse];
      st.physical -= it.quantity;
      st.reserved -= it.quantity;

      // Zápis do Audit Logu (StockMovement)
      state.movements.unshift({
        id: `MOV-${Date.now().toString().slice(-4)}`,
        date: new Date().toISOString().replace("T", " ").substring(0, 16),
        type: "OUTGOING_ORDER",
        productCode: prod.code,
        productName: prod.name,
        warehouse: order.warehouse,
        quantity: -it.quantity,
        balanceAfter: st.physical,
        note: `Expedice objednávky ${order.id} zákazníkovi (${order.customerName})`
      });
    }
  });

  order.status = "DISPATCHED";
  state.saveState();
  showToast(`Objednávka ${order.id} byla vyexpedována a zboží fyzicky odepsáno ze skladu.`, "success");
  renderAll();
};

// Storno objednávky (Uvolnění rezervace bez pohybu fyzických zásob)
window.cancelOrder = function(orderId) {
  const order = state.orders.find(o => o.id === orderId);
  if (!order || order.status !== "CONFIRMED") return;

  if (confirm(`Opravdu chcete stornovat objednávku ${order.id}? Rezervované zásoby budou vráceny k dispozici.`)) {
    order.items.forEach(it => {
      const prod = state.products.find(p => p.id === it.productId);
      if (prod && prod.stocks[order.warehouse]) {
        prod.stocks[order.warehouse].reserved -= it.quantity;
      }
    });

    order.status = "CANCELLED";
    state.saveState();
    showToast(`Objednávka ${order.id} byla stornována a rezervace uvolněna.`, "danger");
    renderAll();
  }
};

// ==========================================
// 5. SIMULÁTOR OBJEDNÁVKY Z E-SHOPU
// (Klíčové místo, kde se návrh láme!)
// ==========================================

let simulatedItems = [
  { productId: 1, quantity: 2 } // Výchozí položka: 2x Káča
];

function initSimulator() {
  const itemsContainer = document.getElementById("simulated-items-list");
  const btnAddItem = document.getElementById("btn-add-order-item");
  const form = document.getElementById("order-simulator-form");
  const warehouseSelect = document.getElementById("order-warehouse");

  btnAddItem.addEventListener("click", () => {
    // Přidáme další dostupný produkt
    const availableProd = state.products.find(p => !simulatedItems.some(it => it.productId === p.id)) || state.products[0];
    simulatedItems.push({ productId: availableProd.id, quantity: 1 });
    renderSimulatorItems();
  });

  warehouseSelect.addEventListener("change", () => {
    validateSimulatorStock();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    submitSimulatedOrder();
  });

  renderSimulatorItems();
}

function renderSimulatorItems() {
  const container = document.getElementById("simulated-items-list");
  container.innerHTML = "";

  simulatedItems.forEach((item, index) => {
    const row = document.createElement("div");
    row.className = "simulated-item-row";

    const options = state.products.map(p => `
      <option value="${p.id}" ${p.id === item.productId ? 'selected' : ''}>
        ${p.code} - ${p.name} (${p.sellingPrice} Kč)
      </option>
    `).join("");

    row.innerHTML = `
      <select onchange="updateSimulatedItem(${index}, 'product', this.value)">
        ${options}
      </select>
      <input type="number" min="1" max="99" value="${item.quantity}" oninput="updateSimulatedItem(${index}, 'qty', this.value)">
      ${simulatedItems.length > 1 ? `<button type="button" class="btn-remove" onclick="removeSimulatedItem(${index})">&times;</button>` : ''}
    `;
    container.appendChild(row);
  });

  validateSimulatorStock();
}

window.updateSimulatedItem = function(index, field, value) {
  if (field === "product") {
    simulatedItems[index].productId = parseInt(value);
  } else if (field === "qty") {
    simulatedItems[index].quantity = Math.max(1, parseInt(value) || 1);
  }
  validateSimulatorStock();
};

window.removeSimulatedItem = function(index) {
  simulatedItems.splice(index, 1);
  renderSimulatorItems();
};

function validateSimulatorStock() {
  const warehouse = document.getElementById("order-warehouse").value;
  const statusBox = document.getElementById("stock-check-result");
  const submitBtn = document.getElementById("btn-submit-order");
  const totalSummary = document.getElementById("simulated-total-price");

  let isAllAvailable = true;
  let rejectionReasons = [];
  let totalPrice = 0;

  simulatedItems.forEach(item => {
    const prod = state.products.find(p => p.id === item.productId);
    if (!prod) return;

    totalPrice += prod.sellingPrice * item.quantity;
    const stock = prod.stocks[warehouse] || { physical: 0, reserved: 0 };
    const available = Math.max(0, stock.physical - stock.reserved);

    if (item.quantity > available) {
      isAllAvailable = false;
      const otherWarehouse = warehouse === "HK" ? "TR" : "HK";
      const otherStock = prod.stocks[otherWarehouse] || { physical: 0, reserved: 0 };
      const otherAvailable = Math.max(0, otherStock.physical - otherStock.reserved);

      let suggestion = "";
      if (otherAvailable >= item.quantity) {
        suggestion = `(V ${otherWarehouse === 'TR' ? 'garáži Třebechovice' : 'skladě HK'} je však ${otherAvailable} ks – lze převézt).`;
      } else {
        suggestion = `(Ani na druhém skladě není dostatek).`;
      }

      rejectionReasons.push(`
        <strong>${prod.name}</strong>: Žádáno <strong>${item.quantity} ks</strong>, ale na skladě ${warehouse} je volných pouze <strong>${available} ks</strong> ${suggestion}
      `);
    }
  });

  totalSummary.textContent = `${totalPrice.toLocaleString("cs-CZ")} Kč`;

  if (isAllAvailable) {
    statusBox.innerHTML = `
      <div class="status-indicator ready">
        <span class="status-icon">✓</span>
        <div>
          <strong>Zásoby jsou dostatečné</strong>
          <p>Všechny požadované položky jsou na vybraném skladě (${warehouse === 'HK' ? 'HK' : 'Garáž TR'}) k dispozici k okamžité rezervaci.</p>
        </div>
      </div>
    `;
    submitBtn.disabled = false;
    submitBtn.classList.remove("btn-danger");
    submitBtn.classList.add("btn-primary");
    submitBtn.textContent = "🛒 Potvrdit objednávku (Vytvořit rezervaci)";
  } else {
    statusBox.innerHTML = `
      <div class="status-indicator rejected">
        <span class="status-icon">✕</span>
        <div>
          <strong>OBJEDNÁVKU NELZE VYTVOŘIT – NEDOSTATEK ZÁSOB!</strong>
          <p style="margin-top: 4px;">Systém striktně odmítá objednávku podle zadání klienta:</p>
          <ul style="margin-left: 18px; margin-top: 4px; font-size: 0.8rem;">
            ${rejectionReasons.map(r => `<li>${r}</li>`).join("")}
          </ul>
        </div>
      </div>
    `;
    submitBtn.disabled = true;
    submitBtn.classList.remove("btn-primary");
    submitBtn.classList.add("btn-danger");
    submitBtn.textContent = "⛔ Nelze potvrdit (Nedostatek zásob)";
  }
}

function submitSimulatedOrder() {
  const warehouse = document.getElementById("order-warehouse").value;
  const customerSelect = document.getElementById("order-customer");
  const customerName = customerSelect.options[customerSelect.selectedIndex].text.split(" (")[0];
  const customerEmail = customerSelect.options[customerSelect.selectedIndex].text.split("(")[1]?.replace(")", "") || "klient@eshop.cz";

  let totalPrice = 0;
  const items = simulatedItems.map(it => {
    const prod = state.products.find(p => p.id === it.productId);
    totalPrice += prod.sellingPrice * it.quantity;

    // VYTVOŘENÍ REZERVACE:
    // Zvýšíme reserved_quantity na daném skladě
    prod.stocks[warehouse].reserved += it.quantity;

    return {
      productId: it.productId,
      quantity: it.quantity,
      unitPrice: prod.sellingPrice // Fixace ceny v okamžiku prodeje!
    };
  });

  const orderNum = `ORD-2026-${Math.floor(100 + Math.random() * 900)}`;
  const newOrder = {
    id: orderNum,
    customerName,
    customerEmail,
    warehouse,
    status: "CONFIRMED",
    createdAt: new Date().toISOString().replace("T", " ").substring(0, 16),
    items,
    totalPrice
  };

  state.orders.unshift(newOrder);
  state.saveState();

  showToast(`Objednávka ${orderNum} byla úspěšně zapsána a zásoby zarezervovány!`, "success");
  
  // Reset položek simulátoru na výchozí
  simulatedItems = [{ productId: 1, quantity: 1 }];
  renderSimulatorItems();
  renderAll();
}

// ==========================================
// 6. MEZISKLADOVÉ PŘEVODKY
// ==========================================

function initTransfers() {
  const form = document.getElementById("transfer-form");
  const fromSelect = document.getElementById("transfer-from");
  const toSelect = document.getElementById("transfer-to");
  const productSelect = document.getElementById("transfer-product");
  const qtyInput = document.getElementById("transfer-quantity");

  function updateTransferAvailable() {
    const from = fromSelect.value;
    const prodId = parseInt(productSelect.value);
    const prod = state.products.find(p => p.id === prodId);
    const infoPill = document.getElementById("transfer-stock-available-info");

    if (prod && prod.stocks[from]) {
      const avail = Math.max(0, prod.stocks[from].physical - prod.stocks[from].reserved);
      infoPill.innerHTML = `K dispozici na zdrojovém skladě (${from}): <strong>${avail} ks</strong> (Fyzicky: ${prod.stocks[from].physical} ks, Rezervováno: ${prod.stocks[from].reserved} ks)`;
      qtyInput.max = avail;
    }
  }

  fromSelect.addEventListener("change", () => {
    if (fromSelect.value === toSelect.value) {
      toSelect.value = fromSelect.value === "HK" ? "TR" : "HK";
    }
    updateTransferAvailable();
  });

  toSelect.addEventListener("change", () => {
    if (toSelect.value === fromSelect.value) {
      fromSelect.value = toSelect.value === "HK" ? "TR" : "HK";
    }
    updateTransferAvailable();
  });

  productSelect.addEventListener("change", updateTransferAvailable);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const from = fromSelect.value;
    const to = toSelect.value;
    const prodId = parseInt(productSelect.value);
    const qty = parseInt(qtyInput.value);
    const note = document.getElementById("transfer-note").value || "Běžný meziskladový přesun";

    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    const avail = Math.max(0, prod.stocks[from].physical - prod.stocks[from].reserved);
    if (qty > avail) {
      showToast(`Chyba: Na zdrojovém skladě je k dispozici pouze ${avail} ks! Nelze převést víc než je skladem.`, "danger");
      return;
    }

    executeTransfer(prodId, from, to, qty, note);
    showToast(`Úspěšně převedeno ${qty} ks produktu ${prod.name} z ${from} do ${to}.`, "success");
    renderAll();
    updateTransferAvailable();
  });
}

function executeTransfer(productId, fromWarehouse, toWarehouse, quantity, note) {
  const prod = state.products.find(p => p.id == productId);
  if (!prod) return;

  // Odepsání ze zdroje
  prod.stocks[fromWarehouse].physical -= quantity;
  // Připsání na cíl
  prod.stocks[toWarehouse].physical += quantity;

  const now = new Date().toISOString().replace("T", " ").substring(0, 16);

  // Zápis 1: TRANSFER_OUT
  state.movements.unshift({
    id: `MOV-${Date.now().toString().slice(-4)}A`,
    date: now,
    type: "TRANSFER_OUT",
    productCode: prod.code,
    productName: prod.name,
    warehouse: fromWarehouse,
    quantity: -quantity,
    balanceAfter: prod.stocks[fromWarehouse].physical,
    note: `Převodka na ${toWarehouse}: ${note}`
  });

  // Zápis 2: TRANSFER_IN
  state.movements.unshift({
    id: `MOV-${Date.now().toString().slice(-4)}B`,
    date: now,
    type: "TRANSFER_IN",
    productCode: prod.code,
    productName: prod.name,
    warehouse: toWarehouse,
    quantity: quantity,
    balanceAfter: prod.stocks[toWarehouse].physical,
    note: `Příjem z převodky z ${fromWarehouse}: ${note}`
  });

  // Záznam do tabulky převodek
  state.transfers.unshift({
    id: `TRF-${Date.now().toString().slice(-4)}`,
    date: now,
    productName: prod.name,
    quantity,
    from: fromWarehouse === "HK" ? "Sklad Hradec Králové" : "Garáž Třebechovice",
    to: toWarehouse === "HK" ? "Sklad Hradec Králové" : "Garáž Třebechovice",
    note,
    by: "Petr Doležal"
  });

  state.saveState();
}

function renderTransfers() {
  const tbody = document.getElementById("transfers-tbody");
  tbody.innerHTML = "";

  state.transfers.forEach(trf => {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${trf.date}</td>
      <td><strong>${trf.productName}</strong></td>
      <td class="num-cell" style="color: var(--accent-amber-light);">${trf.quantity} ks</td>
      <td><span class="tag tag-neutral">${trf.from} ➔ ${trf.to}</span></td>
      <td style="font-size: 0.8rem; color: var(--text-muted);">${trf.note}</td>
      <td><small>${trf.by}</small></td>
    `;
    tbody.appendChild(tr);
  });
}

window.openTransferModalFor = function(productId) {
  // Přepneme na záložku převodek a předvybereme produkt
  const navBtn = document.querySelector('[data-view="transfers"]');
  if (navBtn) navBtn.click();

  const prodSelect = document.getElementById("transfer-product");
  if (prodSelect) {
    prodSelect.value = productId;
    prodSelect.dispatchEvent(new Event("change"));
  }
};

// ==========================================
// 7. AUDIT LOG (POHYBY ZÁSOB)
// ==========================================

function renderMovements() {
  const tbody = document.getElementById("movements-tbody");
  tbody.innerHTML = "";

  const typeFilter = document.getElementById("movement-type-filter")?.value || "ALL";

  const filtered = state.movements.filter(m => {
    return typeFilter === "ALL" || m.type === typeFilter;
  });

  filtered.forEach(m => {
    const isPositive = m.quantity > 0;
    let typeTag = "";

    switch(m.type) {
      case "INCOMING_RECEIPT":
        typeTag = `<span class="tag tag-success">Příjemka</span>`;
        break;
      case "OUTGOING_ORDER":
        typeTag = `<span class="tag tag-warning">Výdejka e-shop</span>`;
        break;
      case "TRANSFER_OUT":
        typeTag = `<span class="tag tag-neutral">Převod (Výdej)</span>`;
        break;
      case "TRANSFER_IN":
        typeTag = `<span class="tag tag-neutral">Převod (Příjem)</span>`;
        break;
      case "INVENTORY_ADJUSTMENT":
        typeTag = `<span class="tag tag-danger">Inventura</span>`;
        break;
      default:
        typeTag = `<span class="tag tag-neutral">${m.type}</span>`;
    }

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="font-size: 0.8rem; color: var(--text-dim);">${m.date}</td>
      <td>${typeTag}</td>
      <td>
        <span class="code-cell">${m.productCode}</span> 
        <strong>${m.productName}</strong>
      </td>
      <td><span class="tag tag-neutral">${m.warehouse === 'HK' ? 'Sklad HK' : 'Garáž TR'}</span></td>
      <td class="num-cell" style="color: ${isPositive ? 'var(--success)' : 'var(--danger)'}; font-weight: 700;">
        ${isPositive ? '+' : ''}${m.quantity} ks
      </td>
      <td class="num-cell">${m.balanceAfter} ks</td>
      <td style="font-size: 0.8rem; color: var(--text-muted);">${m.note}</td>
    `;
    tbody.appendChild(tr);
  });
}

document.getElementById("movement-type-filter")?.addEventListener("change", renderMovements);

// ==========================================
// 8. OBRATY PO KATEGORIÍCH (REPORTY)
// ==========================================

function renderReports() {
  const container = document.getElementById("category-reports-container");
  if (!container) return;
  container.innerHTML = "";

  // Spočítáme obrat z vyexpedovaných objednávek pro každou kategorii (M:N rozpad)
  const categoryStats = {};
  state.categories.forEach(c => {
    categoryStats[c.id] = { name: c.name, turnover: 0, itemsCount: 0 };
  });

  let totalTurnover = 0;

  state.orders.forEach(order => {
    // Obrat počítáme z potvrzených a vyexpedovaných objednávek
    if (order.status === "DISPATCHED" || order.status === "CONFIRMED") {
      order.items.forEach(it => {
        const prod = state.products.find(p => p.id === it.productId);
        if (prod) {
          const itemTurnover = it.quantity * it.unitPrice;
          totalTurnover += itemTurnover;

          // Tentýž produkt se započítává do všech svých kategorií (M:N)
          prod.categoryIds.forEach(catId => {
            if (categoryStats[catId]) {
              categoryStats[catId].turnover += itemTurnover;
              categoryStats[catId].itemsCount += it.quantity;
            }
          });
        }
      });
    }
  });

  // Vykreslíme jednotlivé kategorie seřazené od nejziskovější
  const sorted = Object.values(categoryStats).sort((a, b) => b.turnover - a.turnover);
  const maxVal = Math.max(...sorted.map(s => s.turnover), 1);

  sorted.forEach(cat => {
    const percentage = Math.round((cat.turnover / maxVal) * 100);
    const card = document.createElement("div");
    card.className = "category-report-card";
    card.innerHTML = `
      <div class="cat-header">
        <h3>${cat.name}</h3>
        <span class="tag tag-category">${cat.itemsCount} ks prodáno</span>
      </div>
      <div class="cat-stats">
        <span>Měsíční obrat:</span>
        <strong>${cat.turnover.toLocaleString("cs-CZ")} Kč</strong>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width: ${percentage}%;"></div>
      </div>
    `;
    container.appendChild(card);
  });
}

function updateCategoryDropdowns() {
  // Pro filtr produktů
  const catFilter = document.getElementById("category-filter");
  if (catFilter) {
    const currentVal = catFilter.value;
    catFilter.innerHTML = `<option value="ALL">Všechny kategorie (M:N)</option>` + 
      state.categories.map(c => `<option value="${c.id}">${c.name}</option>`).join("");
    catFilter.value = currentVal;
  }

  // Pro výběr v převodkách
  const transferProd = document.getElementById("transfer-product");
  if (transferProd) {
    const currentVal = transferProd.value;
    transferProd.innerHTML = state.products.map(p => `
      <option value="${p.id}">${p.code} – ${p.name}</option>
    `).join("");
    if (currentVal) transferProd.value = currentVal;
  }
}

// ==========================================
// 9. MODÁL PRO NOVÝ PRODUKT
// ==========================================

function initProductModal() {
  const modal = document.getElementById("product-modal");
  const btnOpen = document.getElementById("btn-add-product-modal");
  const btnClose = document.getElementById("modal-product-close");
  const btnCancel = document.getElementById("modal-product-cancel");
  const form = document.getElementById("product-form");
  const catContainer = document.getElementById("prod-categories-checkboxes");

  btnOpen.addEventListener("click", () => {
    // Vykreslíme checkboxy kategorií
    catContainer.innerHTML = state.categories.map(c => `
      <label class="checkbox-label">
        <input type="checkbox" name="categories" value="${c.id}">
        ${c.name}
      </label>
    `).join("");

    document.getElementById("prod-code").value = `HRC-00${state.products.length + 1}`;
    modal.classList.add("open");
  });

  function closeModal() {
    modal.classList.remove("open");
    form.reset();
  }

  btnClose.addEventListener("click", closeModal);
  btnCancel.addEventListener("click", closeModal);

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = document.getElementById("prod-code").value;
    const name = document.getElementById("prod-name").value;
    const purchasePrice = parseInt(document.getElementById("prod-price-purchase").value);
    const sellingPrice = parseInt(document.getElementById("prod-price-sale").value);
    const hkStock = parseInt(document.getElementById("prod-stock-hk").value);
    const trStock = parseInt(document.getElementById("prod-stock-tr").value);
    const minLimit = parseInt(document.getElementById("prod-min-limit").value);

    const checkedCats = Array.from(catContainer.querySelectorAll("input:checked")).map(cb => parseInt(cb.value));

    const newProd = {
      id: state.products.length + 1,
      code,
      name,
      description: "Nově zalistovaná dřevěná hračka z dílny Dřevěnka s.r.o.",
      categoryIds: checkedCats.length > 0 ? checkedCats : [1],
      purchasePrice,
      sellingPrice,
      minLimit,
      stocks: {
        HK: { physical: hkStock, reserved: 0 },
        TR: { physical: trStock, reserved: 0 }
      }
    };

    state.products.push(newProd);

    // Zápis naskladnění do audit logu
    if (hkStock > 0) {
      state.movements.unshift({
        id: `MOV-${Date.now().toString().slice(-4)}H`,
        date: new Date().toISOString().replace("T", " ").substring(0, 16),
        type: "INCOMING_RECEIPT",
        productCode: code,
        productName: name,
        warehouse: "HK",
        quantity: hkStock,
        balanceAfter: hkStock,
        note: "Počáteční naskladnění nového produktu do HK"
      });
    }

    state.saveState();
    closeModal();
    showToast(`Produkt „${name}“ byl úspěšně přidán do nabídky!`, "success");
    renderAll();
  });
}

// ==========================================
// 10. TOAST NOTIFIKACE
// ==========================================

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <span>${type === 'success' ? '✓' : type === 'danger' ? '✕' : 'ℹ'}</span>
    <div>${message}</div>
  `;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateX(50px)";
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}
