
import { requireAuthOrRedirect } from "/auth.js";

// Preferences Initialization
(async function initPreferences() {
  const r = await fetch("/api/auth/me");
  let theme = localStorage.getItem("holotracking_theme") || "auto";
  let color = localStorage.getItem("holotracking_accent") || "#8b6cef";
  let rgb = localStorage.getItem("holotracking_accent_rgb") || "139, 108, 239";

  if (r.ok) {
    const j = await r.json();
    const u = j.user;
    if (u) {
      if (u.theme) theme = u.theme;
      if (u.accent_color) color = u.accent_color;
      if (u.accent_color_rgb) rgb = u.accent_color_rgb;

      localStorage.setItem("holotracking_theme", theme);
      localStorage.setItem("holotracking_accent", color);
      localStorage.setItem("holotracking_accent_rgb", rgb);
    }
  }

  applyTheme(theme, true);
  applyAccentColor(color, rgb, true);
})();
document.addEventListener("DOMContentLoaded", () => { requireAuthOrRedirect(); });

function el(id) { return document.getElementById(id); }
function esc(s) { return (s ?? "").toString().replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }

function showToast(msg) {
  const c = el("toastContainer");
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  c.appendChild(t);
  setTimeout(() => t.remove(), 3000);
}
const snack = showToast;

async function api(url, opts) {
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Erro API: ${r.status} ${r.statusText}`);
  return data;
}

// State
let allRows = [];
let sortField = "empresa";
let sortAsc = true;
const ADDRESSBOOK_PAGE_SIZE = 100;
let addressbookPage = 1;

// Init
document.addEventListener("DOMContentLoaded", async () => {
  setupUserMenu();
  setupNotifications();
  // Preferences already handled by initPreferences()
  await refresh();
});

function setupNotifications() {
  const list = el("notifList");
  const badge = el("notifBadge");
  const button = el("btnNotifications");
  if (!list || !badge || !button) return;
  let unread = 0;
  button.addEventListener("show.bs.dropdown", () => { unread = 0; badge.style.display = "none"; });
  const clientId = globalThis.crypto?.randomUUID?.() || `addressbook-${Math.random().toString(36).slice(2)}`;
  const events = new EventSource(`/api/events?clientId=${clientId}`);
  events.onmessage = event => {
    try {
      const data = JSON.parse(event.data);
      if (data.type !== "new_shipment") return;
      const message = `Novo envío para ${data.user_destino || "destinatario"} rexistrado.`;
      if (list.textContent.includes("Non hai notificacións recentes")) list.innerHTML = "";
      const item = document.createElement("div");
      item.className = "dropdown-item py-2 border-bottom d-flex align-items-start gap-2 text-wrap";
      item.innerHTML = `<i class="bi bi-box-seam-fill text-success mt-1"></i><span>${esc(message)}<small class="d-block text-muted">${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small></span>`;
      list.prepend(item);
      unread++;
      badge.style.display = "block";
      showToast(message);
    } catch (error) { console.error("Notification event error:", error); }
  };
}

// Theme
function applyTheme(th, skipBackend = false) {
  localStorage.setItem("holotracking_theme", th);
  const update = () => {
    let actual = th;
    if (th === "auto") actual = window.matchMedia('(prefers-color-scheme: dark)').matches ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", actual);
  };
  update();

  // Remote sync
  if (!skipBackend && window.syncPreferences) window.syncPreferences({ theme: th });

  // Listen for system changes if auto
  if (window._themeMediaListener) window.matchMedia('(prefers-color-scheme: dark)').removeListener(window._themeMediaListener);
  if (th === "auto") {
    window._themeMediaListener = update;
    window.matchMedia('(prefers-color-scheme: dark)').addListener(update);
  }
}

function applyAccentColor(color, rgb, skipBackend = false) {
  const c = color || "#8b6cef";
  const r = rgb || "139, 108, 239";
  localStorage.setItem("holotracking_accent", c);
  localStorage.setItem("holotracking_accent_rgb", r);
  document.documentElement.style.setProperty('--accent', c);
  document.documentElement.style.setProperty('--theme-primary', c);
  document.documentElement.style.setProperty('--theme-primary-rgb', r);

  // Bootstrap variables override
  document.documentElement.style.setProperty("--bs-primary", c);
  document.documentElement.style.setProperty("--bs-primary-rgb", r);

  if (!skipBackend && window.syncPreferences) window.syncPreferences({ accent_color: c, accent_color_rgb: r });
}

let _syncTimeout = null;
let _pendingPrefs = {};
window.syncPreferences = (prefs) => {
  _pendingPrefs = { ..._pendingPrefs, ...prefs };
  if (_syncTimeout) clearTimeout(_syncTimeout);
  _syncTimeout = setTimeout(() => flushSync(), 1000);
};

async function flushSync() {
  if (Object.keys(_pendingPrefs).length === 0) return;
  const p = { ..._pendingPrefs };
  _pendingPrefs = {};
  if (_syncTimeout) clearTimeout(_syncTimeout);
  try {
    await fetch("/api/users/me/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
      keepalive: true
    });
  } catch (e) { console.error("Error syncing preferences", e); }
}
window.addEventListener("beforeunload", () => {
  if (Object.keys(_pendingPrefs).length > 0) {
    const p = { ..._pendingPrefs };
    _pendingPrefs = {};
    fetch("/api/users/me/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(p),
      keepalive: true
    });
  }
});

// User Menu
async function setupUserMenu() {
  try {
    const r = await fetch("/api/auth/me");
    if (!r.ok) return;
    const j = await r.json();
    const user = j?.user;
    const btn = el("btnUserMenu");
    if (!btn) return;

    const displayName = user?.full_name || user?.fullname || user?.username || "Usuario";
    btn.textContent = displayName.trim().charAt(0).toUpperCase() || "U";

    const label = el("sidebarUserLabel");
    if (label) label.textContent = displayName;

    el("menuChangePw").onclick = () => { el("dlgChangePw").showModal(); };
    el("menuLogout").onclick = async () => { await fetch("/api/auth/logout", { method: "POST" }); location.href = "/login.html"; };

    // Change PW logic
    el("cpwCancel").onclick = () => el("dlgChangePw").close();
    el("cpwSave").onclick = async () => {
      const c = el("cpwCurrent").value, n = el("cpwNew").value, n2 = el("cpwNew2").value;
      if (!c || !n || !n2) return snack("Faltan datos");
      if (n !== n2) return snack("Non coinciden");
      try {
        await api("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ currentPassword: c, newPassword: n }) });
        snack("Cambiado"); el("dlgChangePw").close();
      } catch (e) { snack(e.message); }
    };
  } catch (err) { console.error("Error setting up user menu:", err); }
}


// Logic
async function refresh() {
  try {
    const res = await api("/api/addressbook");
    const rows = res.rows || [];
    allRows = rows;
    addressbookPage = 1;
    // If rows is null/undefined (error), render empty
    render();
  } catch (e) {
    console.error(e);
    snack("Erro cargando direccións: " + e.message);
    const tbody = el("tbody");
    if (tbody) tbody.innerHTML = `<tr><td colspan="8" class="muted" style="text-align:center; padding:20px;">Erro cargando datos: ${e.message}</td></tr>`;
  }
}

function render() {
  const qEl = el("q");
  const q = qEl ? qEl.value.toLowerCase() : "";
  let list = allRows.filter(r =>
    (r.empresa || "").toLowerCase().includes(q) ||
    (r.direccion || "").toLowerCase().includes(q) ||
    (r.telefono || "").toLowerCase().includes(q) ||
    (r.delegado || "").toLowerCase().includes(q) ||
    (r.poboacion || "").toLowerCase().includes(q) ||
    (r.mobil || "").toLowerCase().includes(q) ||
    (r.notas || "").toLowerCase().includes(q)
  );

  // Sort
  list.sort((a, b) => {
    const va = (a[sortField] || "").toString().toLowerCase();
    const vb = (b[sortField] || "").toString().toLowerCase();
    return sortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
  });

  const total = list.length;
  const pageCount = Math.max(1, Math.ceil(total / ADDRESSBOOK_PAGE_SIZE));
  addressbookPage = Math.min(addressbookPage, pageCount);
  const visibleList = list.slice((addressbookPage - 1) * ADDRESSBOOK_PAGE_SIZE, addressbookPage * ADDRESSBOOK_PAGE_SIZE);
  const countLabel = el("countLabel");
  if (countLabel) countLabel.textContent = `${total} direccións`;
  renderAddressbookPagination(total, addressbookPage, pageCount);

  const mode = localStorage.getItem("holotracking_view_mode_addressbook") || "list";
  const isList = mode === "list";
  const tc = el("tableContainer"), gw = el("gridWrapper");
  if (tc) tc.style.display = isList ? "block" : "none";
  if (gw) gw.style.display = isList ? "none" : "grid";

  if (isList) {
    const tbody = el("tbody");
    if (tbody) {
      tbody.innerHTML = visibleList.map(r => `
        <tr data-id="${r.id}" onclick="openDetail(${r.id})">
          <td><strong>${esc(r.empresa)}</strong></td>
          <td>${esc(r.direccion)}</td>
          <td>${esc(r.telefono)}</td>
          <td>${esc(r.delegado)}</td>
          <td>${esc(r.poboacion)}</td>
          <td>${esc(r.mobil)}</td>
          <td>${esc(r.notas)}</td>
          <td>
              <button type="button" class="btn btn-sm btn-tonal" onclick="event.stopPropagation(); openDetail(${r.id})">Ver</button>
          </td>
        </tr>
      `).join("");
    }
  } else {
    const grid = el("gridWrapper");
    if (grid) {
      grid.innerHTML = visibleList.map(r => renderAddressCard(r)).join("");
    }
  }
  window.openDetail = openDetail; // Attach to window safely
}

function renderAddressbookPagination(total, page, pageCount) {
  const container = el("paginationAddressbook");
  if (!container || total <= ADDRESSBOOK_PAGE_SIZE) {
    container?.replaceChildren();
    return;
  }
  const first = (page - 1) * ADDRESSBOOK_PAGE_SIZE + 1;
  const last = Math.min(page * ADDRESSBOOK_PAGE_SIZE, total);
  container.innerHTML = `
    <span class="records-pagination-count">${first}–${last} de ${total}</span>
    <div class="records-pagination-controls">
      <button class="btn btn-sm btn-outline-secondary" type="button" data-address-page="${page - 1}" ${page <= 1 ? "disabled" : ""} aria-label="Páxina anterior"><i class="bi bi-chevron-left"></i></button>
      <span class="records-pagination-current">${page} / ${pageCount}</span>
      <button class="btn btn-sm btn-outline-secondary" type="button" data-address-page="${page + 1}" ${page >= pageCount ? "disabled" : ""} aria-label="Páxina seguinte"><i class="bi bi-chevron-right"></i></button>
    </div>`;
  container.querySelectorAll("button[data-address-page]").forEach(button => {
    button.addEventListener("click", () => {
      addressbookPage = Number(button.dataset.addressPage);
      render();
    });
  });
}

function renderAddressCard(r) {
  return `
    <div class="shipment-card shadow-sm" onclick="openDetail(${r.id})">
      <div class="card-header-custom">
        <div class="company-name text-truncate" title="${esc(r.empresa)}">${esc(r.empresa)}</div>
      </div>
      <div class="mb-2 flex-grow-1">
        <div class="dest-user fw-semibold small text-muted"><i class="bi bi-geo-alt-fill me-1"></i> ${esc([r.direccion, r.poboacion].filter(Boolean).join(", "))}</div>
        <div class="dest-user small mt-1"><i class="bi bi-person-fill me-1"></i> ${esc(r.delegado || '—')}</div>
      </div>
      <div class="d-flex gap-2 mt-2">
        ${r.telefono ? `<span class="badge bg-light text-dark border fw-normal"><i class="bi bi-telephone-fill me-1"></i> ${esc(r.telefono)}</span>` : ''}
        ${r.mobil ? `<span class="badge bg-light text-dark border fw-normal"><i class="bi bi-phone-fill me-1"></i> ${esc(r.mobil)}</span>` : ''}
      </div>
      <div class="card-footer-custom mt-3">
         <div class="small text-muted text-truncate" style="max-width: 100%;">${esc(r.notas || '')}</div>
      </div>
    </div>`;
}

// Actions
const btnBack = el("btnBack");
if (btnBack) btnBack.addEventListener("click", () => { window.location.href = "/"; });

const btnRefresh = el("btnRefresh");
if (btnRefresh) btnRefresh.addEventListener("click", refresh);

const qInput = el("q");
if (qInput) qInput.addEventListener("input", () => { addressbookPage = 1; render(); });

const btnSettings = el("btnSettings");
if (btnSettings) {
  btnSettings.addEventListener("click", () => {
    const p = el("settingsPanel");
    if (p) {
      p.hidden = !p.hidden;
      btnSettings.classList.toggle("is-active", !p.hidden);
      btnSettings.setAttribute("aria-expanded", String(!p.hidden));
    }
  });
}

const sortSelect = el("sort");
if (sortSelect) sortSelect.addEventListener("change", (e) => { sortField = e.target.value; addressbookPage = 1; render(); });

const btnDir = el("btnDir");
if (btnDir) {
  btnDir.addEventListener("click", () => {
    sortAsc = !sortAsc;
    const l = el("dirLabel");
    if (l) l.textContent = sortAsc ? "ASC" : "DESC";
    render();
  });
}

// --- VIEW MODE ---
const btnViewList = el("btnViewList");
const btnViewGrid = el("btnViewGrid");

function updateViewButtons(mode) {
  const isList = mode === "list";
  const modeIcon = el("viewModeIcon");
  const modeLabel = el("viewModeLabel");
  if (modeIcon) modeIcon.className = `bi ${isList ? "bi-list-ul" : "bi-grid-fill"}`;
  if (modeLabel) modeLabel.textContent = isList ? "Lista" : "Grella";
  if (btnViewList) btnViewList.classList.toggle("active", isList);
  if (btnViewGrid) btnViewGrid.classList.toggle("active", !isList);
  if (btnViewList) btnViewList.setAttribute("aria-pressed", String(isList));
  if (btnViewGrid) btnViewGrid.setAttribute("aria-pressed", String(!isList));
}

if (btnViewList) btnViewList.addEventListener("click", () => {
  localStorage.setItem("holotracking_view_mode_addressbook", "list");
  updateViewButtons("list");
  render();
});
if (btnViewGrid) btnViewGrid.addEventListener("click", () => {
  localStorage.setItem("holotracking_view_mode_addressbook", "grid");
  updateViewButtons("grid");
  render();
});

// Initial button state
updateViewButtons(localStorage.getItem("holotracking_view_mode_addressbook") || "list");

// CSV
const btnExport = el("btnExport");
if (btnExport) btnExport.addEventListener("click", () => window.location.href = "/api/addressbook/export/csv");

const btnImport = el("btnImport");
if (btnImport) btnImport.addEventListener("click", () => { const f = el("fileImport"); if (f) f.click(); });

const fileImport = el("fileImport");
if (fileImport) {
  fileImport.addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const t = await f.text();
      const r = await api("/api/addressbook/import/csv", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv: t }) });
      snack(`Importados: ${r.inserted}${r.skipped ? ` · omitidos: ${r.skipped}` : ""}`);
      await refresh();
    } catch (e) { snack(e.message); }
    e.target.value = "";
  });
}

// CRUD
const dlg = el("dlg");
const frm = el("frm");

const btnAdd = el("btnAdd");
if (btnAdd) {
  btnAdd.addEventListener("click", () => {
    const t = el("dlgTitle");
    if (t) t.textContent = "Nova dirección";
    if (frm) {
      frm.reset();
      if (frm.elements.id) frm.elements.id.value = "";
    }
    if (dlg) dlg.showModal();
  });
}

const btnCancel = el("btnCancel");
if (btnCancel) btnCancel.addEventListener("click", () => { if (dlg) dlg.close(); });

const btnSave = el("btnSave");
if (btnSave) {
  btnSave.addEventListener("click", async () => {
    if (!frm) return;
    const data = Object.fromEntries(new FormData(frm).entries());
    const id = data.id ? Number(data.id) : null;
    delete data.id;

    if (!data.empresa || !data.direccion) return snack("Faltan datos");

    try {
      await api(id ? `/api/addressbook/${id}` : "/api/addressbook", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
      });
      if (dlg) dlg.close();
      refresh();
      // Update detail if open
      if (id && currentDetail && currentDetail.id === id) {
        currentDetail = { ...currentDetail, ...data };
        fillDetail(currentDetail);
      }
      snack("Gardado");
    } catch (e) { snack(e.message); }
  });
}

// Detail
const dlgDetail = el("dlgDetail");
let currentDetail = null;

function openDetail(id) {
  const r = allRows.find(x => x.id === id);
  if (!r) return;
  currentDetail = r;
  fillDetail(r);
  if (dlgDetail) dlgDetail.showModal();
}

function fillDetail(r) {
  const fields = ["empresa", "direccion", "telefono", "mobil", "delegado", "poboacion", "notas"];
  fields.forEach(k => {
    const d = el(`d_${k}`);
    if (d) d.textContent = r[k] || "—";
  });

  const mapContainer = el("d_map_address");
  const fieldMap = el("field_map_address");
  if (mapContainer && fieldMap) {
    fieldMap.hidden = false;
    const address = [r.direccion, r.poboacion].filter(Boolean).join(", ").replace(/\s+/g, " ").trim();
    const addr = [address, "España"].filter(Boolean).join(", ");
    const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(addr)}&z=18&output=embed`;
    const searchUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addr)}`;
    mapContainer.innerHTML = address.length > 3
      ? `<iframe class="google-map-frame" title="Mapa do enderezo" src="${mapUrl}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe><a class="google-map-open" href="${searchUrl}" target="_blank" rel="noopener noreferrer"><i class="bi bi-box-arrow-up-right"></i> Abrir en Google Maps</a>`
      : `<div class="google-map-empty">Non hai un enderezo dispoñible para localizar.</div>`;
  }
}

const btnDetailCloseHeader = el("btnDetailCloseHeader");
if (btnDetailCloseHeader) btnDetailCloseHeader.addEventListener("click", () => { if (dlgDetail) dlgDetail.close(); });

const btnDetailEdit = el("btnDetailEdit");
if (btnDetailEdit) {
  btnDetailEdit.addEventListener("click", () => {
    if (dlgDetail) dlgDetail.close();
    const t = el("dlgTitle");
    if (t) t.textContent = "Editar dirección";
    if (frm) {
      frm.reset();
      if (frm.elements.id) frm.elements.id.value = currentDetail.id;
      for (const k in currentDetail) {
        if (frm.elements[k]) frm.elements[k].value = currentDetail[k] || "";
      }
      if (dlg) dlg.showModal();
    }
  });
}

const btnDetailDelete = el("btnDetailDelete");
if (btnDetailDelete) {
  btnDetailDelete.addEventListener("click", async () => {
    if (!confirm("Eliminar?")) return;
    try {
      await api(`/api/addressbook/${currentDetail.id}`, { method: "DELETE" });
      if (dlgDetail) dlgDetail.close();
      refresh();
      snack("Eliminado");
    } catch (e) { snack(e.message); }
  });
}
