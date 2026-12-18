import { requireAuthOrRedirect } from "/auth.js";
import { loadAndApplyBranding, applyBrandingToDOM, applyThemeMode, applyAccent, renderMarkdownSafe, extractShipmentParties, applyEmailTemplateVars, markdownToPlainText, buildShipmentEmailSummary, buildShipmentEmailHTML, copyRichEmailToClipboard, buildSafeMailtoHref, downloadEmlDraft } from "/branding.js";
import { initSettingsModule } from "/settings-view.js";

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isoToDMY(s) {
  if (!s) return "—";
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return String(s);
  return d.toLocaleDateString("gl-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("gl-ES", { day: "2-digit", month: "2-digit", year: "numeric" }) + " " +
    d.toLocaleTimeString("gl-ES", { hour: "2-digit", minute: "2-digit" });
}

function normalizeTipo(t) {
  const low = String(t || "").toLowerCase();
  if (low.includes("recollida") || low.includes("retorno") || low.includes("volta")) {
    return (low.includes("envío") || low.includes("envio")) ? "envio_con_recollida" : "recollida";
  }
  if (low.includes("envío") || low.includes("envio")) return "envio";
  return "default";
}

function displayTipo(tipo) {
  const k = normalizeTipo(tipo);
  if (k === "envio_con_recollida") return "Envío con Retorno";
  if (k === "recollida") return "Recollida";
  return tipo || "Envío";
}

function getTypeShortBadge(tipo) {
  const k = normalizeTipo(tipo);
  if (k === "recollida") {
    return `<span class="text-[10px] font-semibold px-1.5 py-0.2 rounded" style="background: rgba(236,72,153,0.16); color: #ec4899;">Recollida</span>`;
  }
  if (k === "envio_con_recollida") {
    return `<span class="text-[10px] font-semibold px-1.5 py-0.2 rounded" style="background: rgba(245,158,11,0.16); color: #f59e0b;">+Retorno</span>`;
  }
  return "";
}

function getStatusDotColor(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("entregado") || s.includes("completado")) return "#10b981";
  if (s.includes("tránsito") || s.includes("transito") || s.includes("reparto") || s.includes("enviado")) return "#3b82f6";
  if (s.includes("incidencia")) return "#ef4444";
  return "#f59e0b";
}

function extractShortCode(address, fallback) {
  const clean = String(address || "").replace(/[0-9]/g, " ").trim();
  const parts = clean.split(/[\s,.-]+/).filter((w) => w.length >= 3);
  const city = parts.length ? parts[parts.length - 1] : fallback;
  return city.normalize("NFD").replace(/[\u0300-\u036f]/g, "").slice(0, 3).toUpperCase().padEnd(3, "X");
}

let toastTimer = null;
function showToast(msg) {
  const box = el("nexo-toast");
  if (!box) return;
  box.textContent = msg;
  box.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add("hidden"), 3000);
}

function confirmDialog(title, body, opts = {}) {
  return new Promise((resolve) => {
    const modal = el("modal-confirm");
    if (!modal) return resolve(window.confirm(body));
    el("confirm-title").textContent = title || "Confirmar";
    el("confirm-body").textContent = body || "Estás seguro?";
    const yesBtn = el("btn-confirm-yes");
    const noBtn = el("btn-confirm-no");
    yesBtn.textContent = opts.okText || "Si";
    noBtn.textContent = opts.cancelText || "Non";

    const cleanup = () => {
      yesBtn.onclick = null;
      noBtn.onclick = null;
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    };
    yesBtn.onclick = () => { cleanup(); resolve(true); };
    noBtn.onclick = () => { cleanup(); resolve(false); };
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  });
}

const myClientId = (typeof crypto !== "undefined" && crypto.randomUUID)
  ? crypto.randomUUID()
  : "client-" + Math.random().toString(36).slice(2);

async function api(url, opts = {}) {
  const headers = { Accept: "application/json", "X-Client-ID": myClientId, ...(opts.headers || {}) };
  const res = await fetch(url, { ...opts, headers });
  if (res.status === 401) {
    await requireAuthOrRedirect();
    throw new Error("unauthorized");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `Erro API (${res.status})`);
  return data;
}

// App State
let currentUser = null;
let currentBranding = { siteName: "Nexo", logoUrl: null, faviconUrl: null };
let companySettings = { company: { name: "Nexo Loxística S.L.", address: "", city: "", phone: "", email: "" }, defaultCarrier: "NACEX" };
let optionsCache = { curier: [], empresa: [], estado: [], solicitante: [] };
let activeShipments = [];
let archivedShipments = [];
let addressBookRows = [];

let currentView = "active";
let selectedShipmentId = null;
let selectedIds = new Set();
let shipmentPage = 1;
const SHIPMENTS_PER_PAGE = 50;

let activityPanelOpen = typeof window !== "undefined" ? window.innerWidth >= 768 : true;
let currentActivityTab = "comments";

let contactsPage = 1;
const CONTACTS_PER_PAGE = 30;
let contactSortField = "empresa";
let contactSortAsc = true;
let currentContactDetail = null;

let leafletMapInstance = null;
let leafletMarkersLayer = null;
let leafletTileLayer = null;
let googleMapsApiKey = "";
let googleMapInstance = null;
let googleMapMarkers = {};
let googleMapInfoWindow = null;

let settingsModuleApi = null;

// Preference Sync
let _syncTimeout = null;
let _pendingPrefs = {};
function syncPreferences(prefs) {
  _pendingPrefs = { ..._pendingPrefs, ...prefs };
  clearTimeout(_syncTimeout);
  _syncTimeout = setTimeout(flushPrefs, 800);
}
async function flushPrefs() {
  if (!Object.keys(_pendingPrefs).length) return;
  const payload = { ..._pendingPrefs };
  _pendingPrefs = {};
  try {
    await fetch("/api/users/me/preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true
    });
  } catch {}
}

// Notifications & Sound
let audioCtx = null;
function unlockAudioContext() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
  } catch {}
}
window.addEventListener("pointerdown", unlockAudioContext, { once: true });
window.addEventListener("keydown", unlockAudioContext, { once: true });

function playNotificationSound(type = "info") {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();

    const now = audioCtx.currentTime;
    const playTone = (freq, startOffset, dur, gainPeak = 0.08) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur);
    };

    if (type === "delivered") {
      playTone(659.25, 0, 0.16, 0.08);
      playTone(880, 0.11, 0.24, 0.09);
    } else {
      playTone(587.33, 0, 0.18, 0.07);
      playTone(783.99, 0.1, 0.2, 0.06);
    }
  } catch {}
}

function addNotification(msg, kind = "info") {
  const list = el("notifList");
  const badge = el("notifBadge");
  if (!list) return;
  if (list.textContent.includes("Non hai notificacións recentes")) list.innerHTML = "";
  const row = document.createElement("div");
  row.className = "px-3.5 py-2.5 text-xs space-y-0.5";
  const accentHtml = kind === "delivered"
    ? `<span class="inline-block w-2 h-2 rounded-full bg-emerald-400 mr-1.5"></span>`
    : `<span class="inline-block w-2 h-2 rounded-full mr-1.5" style="background: var(--accent);"></span>`;
  row.innerHTML = `<div>${accentHtml}${escapeHtml(msg)}</div><div class="text-[10px] font-mono" style="color: var(--text-muted);">${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div>`;
  list.prepend(row);
  badge?.classList.remove("hidden");
}

let bgRefreshTimer = null;
let sseConnectedOnce = false;

function scheduleBackgroundRefresh() {
  clearTimeout(bgRefreshTimer);
  bgRefreshTimer = setTimeout(() => {
    refreshShipments({ background: true }).catch(() => {});
  }, 220);
}

function connectSSE() {
  const evt = new EventSource(`/api/events?clientId=${encodeURIComponent(myClientId)}`);
  evt.onopen = () => {
    if (sseConnectedOnce) {
      scheduleBackgroundRefresh();
    }
    sseConnectedOnce = true;
  };
  evt.onmessage = (e) => {
    try {
      const d = JSON.parse(e.data);
      if (d.type === "new_shipment") {
        const who = d.solicitante || "Un usuario";
        const isRetEvt = normalizeTipo(d.tipo) === "recollida";
        const target = isRetEvt
          ? (d.orixe_contacto || d.orixe_empresa || d.empresa)
          : (d.user_destino || d.empresa);
        const msg = `${who} tramitou un envío${target ? ` (${target})` : ""}.`;
        addNotification(msg, "info");
        playNotificationSound("info");
        showToast(msg);
        scheduleBackgroundRefresh();
      } else if (d.type === "shipments_changed") {
        scheduleBackgroundRefresh();
      } else if (d.type === "shipment_delivered") {
        const refLabel = d.id_envio || `#${d.id}`;
        const destLabel = [d.empresa, d.user_destino].filter(Boolean).join(" — ");
        const msg = `Entregouse o envío ${refLabel}${destLabel ? ` (${destLabel})` : ""}.`;
        addNotification(msg, "delivered");
        playNotificationSound("delivered");
        showToast(msg);
        scheduleBackgroundRefresh();
      } else if (d.type === "branding_updated" && d.branding) {
        currentBranding = applyBrandingToDOM(d.branding);
        settingsModuleApi?.renderBrandingPreview(currentBranding);
      } else if (d.type === "new_announcement" && d.announcement) {
        let skipId = "";
        try { skipId = sessionStorage.getItem("nexo_skip_ann_id") || ""; } catch {}
        if (skipId !== "pending" && skipId !== String(d.announcement.id)) {
          showAnnouncementModal(d.announcement, false);
          api("/api/announcements/ack", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: d.announcement.id })
          }).catch(() => {});
        }
      } else if (d.type === "shipment_activity" && Number(d.shipmentId) === Number(selectedShipmentId)) {
        loadActivity(selectedShipmentId);
      }
    } catch {}
  };
}

// Options & Data Loading
async function loadOptionsAndCompany() {
  const [curier, empresa, estado, solicitante, comp] = await Promise.all([
    api("/api/options/curier").catch(() => []),
    api("/api/options/empresa").catch(() => []),
    api("/api/options/estado").catch(() => []),
    api("/api/options/solicitante").catch(() => []),
    api("/api/settings/company").catch(() => ({}))
  ]);
  optionsCache = { curier, empresa, estado, solicitante };
  if (comp.company) companySettings = comp;
  populateSelects();
}

function setSelectOptions(sel, items, allLabel = null) {
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = allLabel !== null ? `<option value="">${escapeHtml(allLabel)}</option>` : "";
  items.forEach((it) => {
    const o = document.createElement("option");
    o.value = it.value;
    o.textContent = it.label || it.value;
    sel.appendChild(o);
  });
  if (prev && Array.from(sel.options).some((o) => o.value === prev)) {
    sel.value = prev;
  }
}

function populateSelects() {
  setSelectOptions(el("filter-carrier"), optionsCache.curier, "Operador");
  setSelectOptions(el("filter-empresa"), optionsCache.empresa, "Todas empresas");
  setSelectOptions(el("filter-estado"), optionsCache.estado, "Todos estados");
  setSelectOptions(el("rep-carrier"), optionsCache.curier, "Todos");
  if (el("rep-carrier")?.options[0]) el("rep-carrier").options[0].value = "all";

  setSelectOptions(el("selCurier"), optionsCache.curier);
  setSelectOptions(el("selEmpresa"), optionsCache.empresa);
  setSelectOptions(el("selEstado"), optionsCache.estado);
  setSelectOptions(el("detail-status-select"), optionsCache.estado);
}

async function refreshShipments(opts = {}) {
  const [act, arch] = await Promise.all([
    api("/api/shipments?archived=0"),
    api("/api/shipments?archived=1")
  ]);
  activeShipments = Array.isArray(act) ? act : [];
  archivedShipments = Array.isArray(arch) ? arch : [];
  renderAll({ silentTracking: Boolean(opts.background) });
}

async function refreshAddressBook() {
  const res = await api("/api/addressbook");
  addressBookRows = res.rows || [];
  if (currentView === "contacts") renderContacts();
}

// Navigation
function switchView(viewName, settingsTab = null) {
  currentView = viewName;
  document.querySelectorAll(".ribbon-btn[data-nav]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.nav === viewName);
  });

  const badgeMap = {
    active: "Envíos Activos",
    archive: "Arquivo",
    contacts: "Libreta de Direccións",
    map: "Mapa de Destinos",
    reports: "Informes",
    settings: "Configuración"
  };
  const badgeEl = el("header-view-badge");
  if (badgeEl) badgeEl.textContent = badgeMap[viewName] || currentBranding.siteName;

  const isListView = viewName === "active" || viewName === "archive";
  const explorer = el("explorer-panel");
  if (explorer) {
    explorer.classList.toggle("hidden", !isListView);
    explorer.classList.add("-translate-x-full", "md:translate-x-0");
  }

  el("view-detail")?.classList.toggle("hidden", !isListView);
  el("view-contacts")?.classList.toggle("hidden", viewName !== "contacts");
  el("view-map")?.classList.toggle("hidden", viewName !== "map");
  el("view-reports")?.classList.toggle("hidden", viewName !== "reports");
  el("view-settings")?.classList.toggle("hidden", viewName !== "settings");

  if (isListView) {
    el("explorer-title").textContent = viewName === "archive" ? "Arquivo" : "Envíos Activos";
    el("archive-csv-bar")?.classList.toggle("hidden", viewName !== "archive");
    selectedIds.clear();
    shipmentPage = 1;
    const filtered = getFilteredShipments();
    if (!filtered.some((s) => Number(s.id) === Number(selectedShipmentId))) {
      selectedShipmentId = filtered.length ? filtered[0].id : null;
    }
    renderShipmentList();
    renderShipmentDetail();
  } else if (viewName === "contacts") {
    renderContacts();
  } else if (viewName === "map") {
    renderDestinationsMap();
  } else if (viewName === "reports") {
    renderReports();
  } else if (viewName === "settings") {
    settingsModuleApi?.openSettingsTab(settingsTab || "general");
  }
}

function renderAll(opts = {}) {
  renderShipmentList();
  renderShipmentDetail(opts);
  if (currentView === "contacts") renderContacts();
  if (currentView === "map") renderDestinationsMap();
  if (currentView === "reports") renderReports();
}

// Shipments Filtering & List
function getAllShipmentsForCurrentView() {
  return currentView === "archive" ? archivedShipments : activeShipments;
}

function findShipmentById(id) {
  const num = Number(id);
  return activeShipments.find((s) => Number(s.id) === num) || archivedShipments.find((s) => Number(s.id) === num) || null;
}

function getFilteredShipments() {
  const base = getAllShipmentsForCurrentView();
  const query = (el("search-input")?.value || "").trim().toLowerCase();
  const typeVal = el("filter-type")?.value || "";
  const carrierVal = el("filter-carrier")?.value || "";
  const empresaVal = el("filter-empresa")?.value || "";
  const estadoVal = el("filter-estado")?.value || "";
  const dateFrom = el("filter-date-from")?.value || "";
  const dateTo = el("filter-date-to")?.value || "";

  return base.filter((s) => {
    if (typeVal && s.tipo !== typeVal) return false;
    if (carrierVal && s.curier !== carrierVal) return false;
    if (empresaVal && s.empresa !== empresaVal) return false;
    if (estadoVal && s.estado !== estadoVal) return false;
    const solDate = String(s.data_solicitude || "").slice(0, 10);
    if (dateFrom && solDate < dateFrom) return false;
    if (dateTo && solDate > dateTo) return false;
    if (!query) return true;
    return [
      s.id_envio, s.id_retorno, s.cod_recollida, s.empresa, s.user_destino,
      s.destino, s.direccion, s.curier, s.solicitante, s.telefono, s.descricion
    ].some((v) => String(v || "").toLowerCase().includes(query));
  });
}

function updateBulkBar() {
  const bar = el("bulk-actions-bar");
  const isAdmin = currentUser?.role === "admin";
  if (bar) bar.classList.toggle("hidden", selectedIds.size === 0);
  const delBtn = el("btn-batch-delete");
  if (delBtn) delBtn.classList.toggle("hidden", !isAdmin);
}

function renderShipmentList() {
  const listEl = el("shipment-list");
  const countEl = el("explorer-count");
  const pagEl = el("shipment-pagination");
  if (!listEl) return;

  const items = getFilteredShipments();
  if (countEl) countEl.textContent = items.length;

  const pageCount = Math.max(1, Math.ceil(items.length / SHIPMENTS_PER_PAGE));
  shipmentPage = Math.min(shipmentPage, pageCount);
  const start = (shipmentPage - 1) * SHIPMENTS_PER_PAGE;
  const pageItems = items.slice(start, start + SHIPMENTS_PER_PAGE);

  if (pageItems.length === 0) {
    listEl.innerHTML = `<div class="p-6 text-center text-xs" style="color: var(--text-muted);">Non hai envíos nesta vista.</div>`;
  } else {
    listEl.innerHTML = pageItems.map((s) => {
      const isActive = Number(s.id) === Number(selectedShipmentId);
      const isChecked = selectedIds.has(Number(s.id));
      const dotColor = getStatusDotColor(s.estado);
      const trackLabel = s.id_envio || "Pdt. Expedición";
      const isRetRow = normalizeTipo(s.tipo) === "recollida";
      const listCompany = isRetRow ? (s.orixe_empresa || s.empresa || "—") : (s.empresa || "—");
      const listRecipient = isRetRow ? (s.orixe_contacto || s.user_destino || "—") : (s.user_destino || "—");
      const listCity = isRetRow ? (s.orixe_destino || s.destino || "") : (s.destino || "");
      return `
        <div class="shipment-item ${isActive ? "active" : ""}" data-shp-id="${s.id}">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <input type="checkbox" class="shp-chk accent-purple-500 shrink-0" data-id="${s.id}" ${isChecked ? "checked" : ""} />
              <span class="font-mono text-[11px] font-semibold truncate" style="color: var(--accent);">${escapeHtml(trackLabel)}</span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              ${getTypeShortBadge(s.tipo)}
              <span class="text-[10px] font-mono px-1.5 py-0.2 rounded obs-card border">${escapeHtml(s.curier)}</span>
            </div>
          </div>
          <div class="font-semibold text-xs mt-1 truncate">${escapeHtml(listRecipient)}</div>
          <div class="text-[11px] truncate" style="color: var(--text-secondary);">${escapeHtml(listCompany)} ${listCity ? "· " + escapeHtml(listCity) : ""}</div>
          <div class="flex items-center justify-between mt-1.5 text-[10px]" style="color: var(--text-muted);">
            <span class="flex items-center gap-1">
              <span class="w-1.5 h-1.5 rounded-full inline-block" style="background: ${dotColor};"></span>
              <span>${escapeHtml(s.estado)}</span>
            </span>
            <span class="font-mono">${s.unidades || 1} bulto${(s.unidades || 1) > 1 ? "s" : ""}${s.has_batteries ? ' <span title="Contén baterías de litio (ADR UN3481)">· ⚡</span>' : ""}</span>
          </div>
        </div>
      `;
    }).join("");

    listEl.querySelectorAll(".shp-chk").forEach((cb) => {
      cb.addEventListener("click", (e) => e.stopPropagation());
      cb.addEventListener("change", () => {
        const id = Number(cb.dataset.id);
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
        updateBulkBar();
      });
    });

    listEl.querySelectorAll(".shipment-item").forEach((row) => {
      row.addEventListener("click", () => {
        selectedShipmentId = Number(row.dataset.shpId);
        renderShipmentList();
        renderShipmentDetail();
        el("explorer-panel")?.classList.add("-translate-x-full", "md:translate-x-0");
      });
    });
  }

  const chkAll = el("chk-select-all");
  if (chkAll) chkAll.checked = pageItems.length > 0 && pageItems.every((s) => selectedIds.has(Number(s.id)));
  updateBulkBar();

  if (pagEl) {
    if (items.length <= SHIPMENTS_PER_PAGE) {
      pagEl.classList.add("hidden");
      pagEl.innerHTML = "";
    } else {
      pagEl.classList.remove("hidden");
      pagEl.innerHTML = `
        <span>${start + 1}–${Math.min(start + SHIPMENTS_PER_PAGE, items.length)} de ${items.length}</span>
        <div class="flex items-center gap-1">
          <button type="button" id="shp-prev-page" class="obs-btn py-0.5 px-2 text-[11px]" ${shipmentPage <= 1 ? "disabled" : ""}>←</button>
          <span class="font-mono">${shipmentPage}/${pageCount}</span>
          <button type="button" id="shp-next-page" class="obs-btn py-0.5 px-2 text-[11px]" ${shipmentPage >= pageCount ? "disabled" : ""}>→</button>
        </div>
      `;
      el("shp-prev-page")?.addEventListener("click", () => { shipmentPage--; renderShipmentList(); });
      el("shp-next-page")?.addEventListener("click", () => { shipmentPage++; renderShipmentList(); });
    }
  }
}

function openTrackingForShipment(s) {
  if (!s) return;
  const tid = String(s.id_envio || "").trim();
  if (!tid || tid.toLowerCase().startsWith("pdt.")) {
    showToast("Este envío aínda non ten número de expedición asignado");
    return;
  }
  if (String(s.curier || "").toUpperCase() === "NACEX") {
    if (tid.includes("/")) {
      const [ag, al] = tid.split("/");
      window.open(`https://www.nacex.es/seguimientoDetalle.do?agencia_origen=${encodeURIComponent(ag)}&numero_albaran=${encodeURIComponent(al)}`, "_blank", "noopener");
    } else {
      window.open(`https://www.nacex.es/seguimientoDetalle.do?agencia_origen=&numero_albaran=${encodeURIComponent(tid)}`, "_blank", "noopener");
    }
  } else {
    window.open(`https://www.17track.net/es#nums=${encodeURIComponent(tid)}`, "_blank", "noopener");
  }
}

function openCompleteReturnModal(s) {
  const modal = el("modal-complete-return");
  if (!modal || !s) return;
  const sub = el("complete-return-subtitle");
  if (sub) {
    sub.textContent = `Envío #${s.id} (${s.empresa || "—"}): selecciona que tramo queres marcar como completado. Só se arquivará cando ámbolos dous estean completados.`;
  }
  const envDone = Boolean(Number(s.envio_completado));
  const retDone = Boolean(Number(s.retorno_completado));
  const btnEnv = el("btn-complete-step-envio");
  const btnRet = el("btn-complete-step-retorno");
  if (btnEnv) {
    btnEnv.disabled = envDone;
    btnEnv.classList.toggle("opacity-50", envDone);
    btnEnv.textContent = envDone ? "✓ Envío Completado" : "Completar Envío";
  }
  if (btnRet) {
    btnRet.disabled = retDone;
    btnRet.classList.toggle("opacity-50", retDone);
    btnRet.textContent = retDone ? "✓ Retorno Completado" : "Completar Retorno";
  }
  modal.dataset.shipmentId = String(s.id);
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

let lastTrackingSnapshotKey = "";

// Shipment Detail & Live Tracking
function renderShipmentDetail(opts = {}) {
  const silentTracking = Boolean(opts.silentTracking);
  const emptyEl = el("empty-detail");
  const contentEl = el("shipment-detail-content");
  const s = findShipmentById(selectedShipmentId);

  if (!s) {
    emptyEl?.classList.remove("hidden");
    contentEl?.classList.add("hidden");
    lastTrackingSnapshotKey = "";
    return;
  }

  emptyEl?.classList.add("hidden");
  contentEl?.classList.remove("hidden");

  const tipoKey = normalizeTipo(s.tipo);
  const isRetDetail = tipoKey === "recollida";
  el("detail-ref").textContent = `#${s.id}`;
  el("detail-company").textContent = isRetDetail ? (s.orixe_empresa || s.empresa || "Sen empresa") : (s.empresa || "Sen empresa");
  el("detail-recipient").textContent = isRetDetail ? (s.orixe_contacto || s.user_destino || "Sen contacto") : (s.user_destino || "Sen destinatario");
  el("detail-handler").textContent = s.solicitante || "—";
  el("detail-date").textContent = isoToDMY(s.data_solicitude);

  const typeBadge = el("detail-type-badge");
  typeBadge.textContent = displayTipo(s.tipo);
  if (tipoKey === "recollida") {
    typeBadge.style.background = "rgba(236,72,153,0.16)";
    typeBadge.style.color = "#ec4899";
  } else if (tipoKey === "envio_con_recollida") {
    typeBadge.style.background = "rgba(245,158,11,0.16)";
    typeBadge.style.color = "#f59e0b";
  } else {
    typeBadge.style.background = "var(--accent-soft)";
    typeBadge.style.color = "var(--accent)";
  }

  const statusBadge = el("detail-status-badge");
  statusBadge.textContent = s.estado;
  statusBadge.style.background = "var(--bg-elevated)";
  statusBadge.style.color = getStatusDotColor(s.estado);

  const statusSelect = el("detail-status-select");
  if (statusSelect) {
    if (s.estado && !Array.from(statusSelect.options).some((o) => o.value === s.estado)) {
      const opt = document.createElement("option");
      opt.value = s.estado;
      opt.textContent = s.estado;
      statusSelect.appendChild(opt);
    }
    if (document.activeElement !== statusSelect) {
      statusSelect.value = s.estado;
    }
  }

  el("prop-carrier").textContent = s.curier || "—";
  const trkEl = el("prop-tracking");
  if (trkEl) {
    trkEl.textContent = s.id_envio || "Pdt. Expedición";
    const hasTrk = Boolean(s.id_envio && !String(s.id_envio).toLowerCase().startsWith("pdt."));
    trkEl.title = hasTrk
      ? `Abrir seguimento (${String(s.curier || "").toUpperCase() === "NACEX" ? "NACEX" : "17TRACK"})`
      : "Sen número de expedición asignado";
  }
  el("prop-type").textContent = displayTipo(s.tipo);
  el("prop-packages").textContent = `${s.unidades || 1} bulto${(s.unidades || 1) > 1 ? "s" : ""}`;
  el("prop-batteries").textContent = s.has_batteries ? `Si (${s.battery_bultos || s.unidades || 1} bultos)` : "Non";
  el("prop-eta").textContent = isoToDMY(s.data_estimada_entrega);
  const activePhone = isRetDetail ? (s.orixe_telefono || s.telefono || "—") : (s.telefono || "—");
  const activeEmail = isRetDetail ? (s.orixe_mail || s.mail || "—") : (s.mail || "—");
  el("prop-phone").textContent = activePhone;
  el("prop-email").textContent = activeEmail;
  const emailBtn = el("btn-send-blank-email");
  if (emailBtn) {
    const emailVal = activeEmail === "—" ? "" : String(activeEmail).trim();
    const hasEmail = emailVal.includes("@");
    emailBtn.classList.toggle("hidden", !hasEmail);
    emailBtn.href = hasEmail ? `mailto:${emailVal}` : "#";
  }

  const returnProgress = el("detail-return-progress");
  if (returnProgress) {
    const showReturnProgress = tipoKey === "envio_con_recollida";
    returnProgress.classList.toggle("hidden", !showReturnProgress);
    if (showReturnProgress) {
      const envDone = Boolean(Number(s.envio_completado));
      const retDone = Boolean(Number(s.retorno_completado));
      const envBadge = el("prop-envio-done-badge");
      const retBadge = el("prop-retorno-done-badge");
      if (envBadge) {
        envBadge.textContent = `Envío: ${envDone ? "Completado" : "Pendente"}`;
        envBadge.style.background = envDone ? "rgba(34,197,94,0.16)" : "var(--bg-elevated)";
        envBadge.style.color = envDone ? "#16a34a" : "var(--text-secondary)";
      }
      if (retBadge) {
        retBadge.textContent = `Retorno: ${retDone ? "Completado" : "Pendente"}`;
        retBadge.style.background = retDone ? "rgba(34,197,94,0.16)" : "var(--bg-elevated)";
        retBadge.style.color = retDone ? "#16a34a" : "var(--text-secondary)";
      }
    }
  }

  const pickupWrap = el("prop-pickup-wrap");
  if (pickupWrap) {
    pickupWrap.classList.toggle("hidden", !s.cod_recollida);
    el("prop-pickup").textContent = s.cod_recollida || "—";
  }
  const returnWrap = el("prop-return-wrap");
  if (returnWrap) {
    returnWrap.classList.toggle("hidden", !s.id_retorno);
    el("prop-return").textContent = s.id_retorno || "—";
  }

  const co = companySettings.company || {};
  const coAddr = [co.address, co.city].filter(Boolean).join(", ");
  const isRet = tipoKey === "recollida";
  const isWithRet = tipoKey === "envio_con_recollida";
  const shAddr = [s.direccion, s.destino].filter(Boolean).join(", ");

  if (isRet) {
    const recOrigName = s.orixe_empresa || (s.orixe ? s.orixe.split(" · ")[0] : "") || s.empresa || "Orixe da recollida";
    const recOrigDetails = [s.orixe_contacto, s.orixe_direccion, s.orixe_destino, s.orixe_telefono].filter(Boolean).join(" · ") || s.orixe || shAddr || "—";
    const recDestName = s.dest_empresa || co.name || s.empresa || currentBranding.siteName;
    const recDestAddr = [s.dest_contacto, s.dest_direccion || co.address, s.dest_destino || co.city, s.dest_telefono || co.phone].filter(Boolean).join(" · ") || coAddr || shAddr || "—";
    el("route-origin-name").textContent = recOrigName;
    el("route-origin-addr").textContent = recOrigDetails;
    el("route-dest-name").textContent = recDestName;
    el("route-dest-addr").textContent = recDestAddr;
  } else {
    el("route-origin-name").textContent = s.orixe || co.name || currentBranding.siteName;
    const retDestNote = (isWithRet && (s.dest_empresa || s.dest_direccion || s.dest_destino))
      ? ` · Retorno a: ${s.dest_empresa || co.name || ""} (${[s.dest_direccion, s.dest_destino].filter(Boolean).join(", ")})`
      : "";
    el("route-origin-addr").textContent = `${s.orixe || coAddr || "—"}${retDestNote}`;
    el("route-dest-name").textContent = s.empresa || "Destinatario";
    el("route-dest-addr").textContent = shAddr || "—";
  }

  const street = String(isRet ? (s.dest_direccion || co.address || s.direccion || "") : (s.direccion || "")).split(/\nNotas:\s*/i)[0].replace(/\s+/g, " ").trim();
  const locality = String(isRet ? (s.dest_destino || co.city || s.destino || "") : (s.destino || "")).replace(/\s+/g, " ").trim();
  const retQuery = [street || co.address, locality || co.city].filter(Boolean);
  const queryParts = isRet ? retQuery : [street, locality].filter(Boolean);
  const fullQuery = [...queryParts, "España"].join(", ");
  const encodedDest = encodeURIComponent(fullQuery);

  el("map-city-label").textContent = extractShortCode(locality || shAddr, "DST");
  el("external-maps-link").href = `https://www.google.com/maps/search/?api=1&query=${encodedDest}`;
  const iframe = el("gmaps-iframe");
  if (iframe && iframe.dataset.lastQuery !== encodedDest) {
    iframe.dataset.lastQuery = encodedDest;
    iframe.src = queryParts.length
      ? `https://maps.google.com/maps?q=${encodedDest}&t=&z=15&ie=UTF8&iwloc=&output=embed`
      : "about:blank";
  }

  el("detail-notes").textContent = s.descricion || "Sen observacións.";

  el("btn-complete-shipment")?.classList.toggle("hidden", Boolean(s.is_archived));
  el("btn-restore-shipment")?.classList.toggle("hidden", !Boolean(s.is_archived));
  el("btn-delete-shipment")?.classList.toggle("hidden", currentUser?.role !== "admin");
  el("act-sync-nacex")?.classList.toggle("hidden", String(s.curier || "").toUpperCase() !== "NACEX" || Boolean(s.is_archived));

  el("activity-sidepanel")?.classList.toggle("hidden", !activityPanelOpen);
  el("activity-count-badge").textContent = s.comment_count || 0;
  const trackingKey = `${s.id}|${s.curier}|${s.id_envio}|${s.estado}|${s.is_archived}`;
  if (!silentTracking || trackingKey !== lastTrackingSnapshotKey) {
    lastTrackingSnapshotKey = trackingKey;
    loadLiveTracking(s.id);
  }
  loadActivity(s.id);
}

async function loadLiveTracking(shipmentId) {
  const loader = el("d_tracking_loader");
  const timeline = el("d_tracking_timeline");
  const txt = el("d_tracking_text");
  if (!loader || !timeline || !txt) return;

  loader.classList.remove("hidden");
  timeline.classList.add("hidden");
  txt.textContent = "Consultando...";

  for (let i = 0; i <= 3; i++) {
    el(`t_step_${i}`)?.classList.remove("completed", "active", "error");
    el(`t_conn_${i}`)?.classList.remove("completed");
  }

  try {
    const tracking = await api(`/api/shipments/${shipmentId}/tracking`);
    if (Number(selectedShipmentId) !== Number(shipmentId)) return;
    loader.classList.add("hidden");
    timeline.classList.remove("hidden");

    const step = Number(tracking.step);
    const isError = Boolean(tracking.error);
    for (let i = 0; i <= 3; i++) {
      const stepEl = el(`t_step_${i}`);
      const connEl = el(`t_conn_${i}`);
      if (i > 0 && i <= step) connEl?.classList.add("completed");
      if (i < step) stepEl?.classList.add("completed");
      else if (i === step) {
        if (isError) stepEl?.classList.add("error");
        else stepEl?.classList.add("active", "completed");
      }
    }
    txt.textContent = tracking.statusText || "—";
    txt.style.color = isError ? "#ef4444" : "var(--accent)";
  } catch {
    loader.classList.add("hidden");
    txt.textContent = "Non dispoñible";
  }
}

async function loadActivity(shipmentId) {
  try {
    const res = await api(`/api/shipments/${shipmentId}/activity`);
    if (Number(selectedShipmentId) !== Number(shipmentId)) return;
    const comments = res.comments || [];
    const history = res.history || [];

    el("activity-count-badge").textContent = comments.length;
    const cList = el("comments-list");
    if (cList) {
      cList.innerHTML = comments.length === 0
        ? `<div class="text-xs text-center py-6" style="color: var(--text-muted);">Aínda non hai comentarios neste envío.</div>`
        : comments.map((c) => `
          <div class="obs-card border rounded-lg p-2.5 space-y-1">
            <div class="flex items-center justify-between text-[11px]">
              <span class="font-semibold" style="color: var(--accent);">${escapeHtml(c.author)}</span>
              <span class="font-mono text-[10px]" style="color: var(--text-muted);">${formatDateTime(c.created_at)}</span>
            </div>
            <p class="text-xs whitespace-pre-line">${escapeHtml(c.text)}</p>
          </div>
        `).join("");
    }

    const hPane = el("activity-history-pane");
    if (hPane) {
      hPane.innerHTML = history.length === 0
        ? `<div class="text-xs text-center py-6" style="color: var(--text-muted);">Sen rexistros no histórico.</div>`
        : [...history].reverse().map((h) => `
          <div class="border-l-2 pl-3 py-1 space-y-0.5" style="border-color: var(--accent);">
            <div class="text-xs font-medium">${escapeHtml(h.action)}</div>
            <div class="text-[10px] font-mono" style="color: var(--text-muted);">${escapeHtml(h.user)} • ${formatDateTime(h.created_at)}</div>
          </div>
        `).join("");
    }
  } catch {}
}

function defaultCompanyOrigin() {
  const co = companySettings.company || {};
  return co.name ? `${co.name}${co.city ? " - " + co.city : ""}` : "";
}

function prefillCollapsibleDestFromCompany(force = false) {
  const co = companySettings.company || {};
  const pairs = [
    ["form-dest-empresa", co.name || ""],
    ["form-dest-contacto", co.name || "Recepción"],
    ["form-dest-destino", co.city || ""],
    ["form-dest-telefono", co.phone || ""],
    ["form-dest-mail", co.email || ""],
    ["form-dest-direccion", co.address || ""]
  ];
  pairs.forEach(([fid, val]) => {
    const f = el(fid);
    if (f && (force || !f.value.trim())) f.value = val;
  });
}

function syncModalForTipo(isInitialNew = false) {
  const tipo = el("selTipo")?.value || "";
  const tipoKey = normalizeTipo(tipo);
  const isRet = tipoKey === "recollida";
  const isWithRet = tipoKey === "envio_con_recollida";
  const showDestPanel = isRet || isWithRet;

  el("retorno-field-wrapper")?.classList.toggle("hidden", !isWithRet);
  el("standard-party-fields")?.classList.toggle("hidden", isRet);
  el("recollida-orixe-fields")?.classList.toggle("hidden", !isRet);
  el("collapsible-dest-wrapper")?.classList.toggle("hidden", !showDestPanel);

  if (el("selEmpresa")) el("selEmpresa").required = !isRet;
  if (el("form-recipient")) el("form-recipient").required = !isRet;
  if (el("form-orixe-empresa")) el("form-orixe-empresa").required = isRet;
  if (el("form-orixe-contacto")) el("form-orixe-contacto").required = isRet;

  const lblDestTitle = el("lbl-collapsible-dest-title");
  if (lblDestTitle) {
    lblDestTitle.textContent = isWithRet ? "Destino (Retorno)" : "Destino";
  }

  const lblAb = el("lbl-addressbook-search");
  if (lblAb) {
    lblAb.textContent = isRet
      ? "Cargar orixe dende Libreta de Direccións"
      : "Cargar destinatario dende Libreta de Direccións";
  }

  const isEdit = Boolean(el("form-shipment-id")?.value);
  if (showDestPanel) {
    prefillCollapsibleDestFromCompany(isInitialNew && !isEdit);
  }
  if (!isRet && el("form-origin") && !el("form-origin").value.trim()) {
    el("form-origin").value = defaultCompanyOrigin();
  }
}

// Shipment Modal (Create / Edit / Clone)
function openShipmentModal(mode = "new", data = null) {
  const modal = el("modal-shipment");
  const form = el("shipment-form");
  if (!modal || !form) return;

  form.reset();
  el("form-msg").textContent = "";
  el("form-shipment-id").value = "";
  el("inpAddressBookLoad").value = "";
  el("listAddressBook").classList.add("hidden");
  el("dest-panel-body")?.classList.add("hidden");
  if (el("dest-panel-arrow")) el("dest-panel-arrow").style.transform = "";

  const nextDay = new Date();
  nextDay.setDate(nextDay.getDate() + 1);
  el("form-eta").value = nextDay.toISOString().slice(0, 10);

  if (companySettings.defaultCarrier && Array.from(el("selCurier").options).some((o) => o.value === companySettings.defaultCarrier)) {
    el("selCurier").value = companySettings.defaultCarrier;
  }

  el("form-origin").value = defaultCompanyOrigin();

  const userName = (currentUser?.full_name && currentUser.full_name.trim())
    ? currentUser.full_name.trim()
    : (currentUser?.username || "Sistema");
  if (el("form-solicitante")) el("form-solicitante").value = userName;

  const co = companySettings.company || {};
  const fillDestFromData = (d, asRecollida) => {
    el("form-dest-empresa").value = d.dest_empresa || (asRecollida ? (d.empresa || co.name || "") : (co.name || ""));
    el("form-dest-contacto").value = d.dest_contacto || (asRecollida ? (d.user_destino || co.name || "Recepción") : (co.name || "Recepción"));
    el("form-dest-destino").value = d.dest_destino || (asRecollida ? (d.destino || co.city || "") : (co.city || ""));
    el("form-dest-telefono").value = d.dest_telefono || (asRecollida ? (d.telefono || co.phone || "") : (co.phone || ""));
    el("form-dest-mail").value = d.dest_mail || (asRecollida ? (d.mail || co.email || "") : (co.email || ""));
    el("form-dest-direccion").value = d.dest_direccion || (asRecollida ? (d.direccion || co.address || "") : (co.address || ""));
  };

  if (mode === "edit" && data) {
    const isRetEdit = normalizeTipo(data.tipo) === "recollida";
    el("modal-shipment-title").textContent = `Editar Envío #${data.id}`;
    el("form-shipment-id").value = data.id;
    ensureSelectVal(el("selCurier"), data.curier);
    ensureSelectVal(el("selTipo"), data.tipo);
    el("form-tracking").value = data.id_envio || "";
    el("form-cod-recollida").value = data.cod_recollida || "";
    el("form-id-retorno").value = data.id_retorno || "";
    ensureSelectVal(el("selEstado"), data.estado);
    el("form-eta").value = (data.data_estimada_entrega || "").slice(0, 10);
    el("form-packages").value = data.unidades || 1;
    el("chkHasBatteries").checked = Boolean(data.has_batteries);
    ensureSelectVal(el("selEmpresa"), data.empresa);
    if (el("form-solicitante")) el("form-solicitante").value = data.solicitante || userName;
    el("form-recipient").value = data.user_destino || "";
    el("form-origin").value = data.orixe || "";
    el("form-phone").value = data.telefono || "";
    el("form-email").value = data.mail || "";
    el("form-destino").value = data.destino || "";
    el("form-address").value = data.direccion || "";
    el("form-notes").value = data.descricion || "";

    el("form-orixe-empresa").value = data.orixe_empresa || (isRetEdit ? (data.orixe || "") : "");
    el("form-orixe-contacto").value = data.orixe_contacto || "";
    el("form-orixe-destino").value = data.orixe_destino || "";
    el("form-orixe-telefono").value = data.orixe_telefono || "";
    el("form-orixe-email").value = data.orixe_mail || "";
    el("form-orixe-direccion").value = data.orixe_direccion || "";
    fillDestFromData(data, isRetEdit);
    syncModalForTipo(false);
  } else {
    el("modal-shipment-title").textContent = "Novo Envío";
    if (data) {
      const isRetClone = normalizeTipo(data.tipo) === "recollida";
      if (data.tipo) ensureSelectVal(el("selTipo"), data.tipo);
      if (data.orixe) el("form-origin").value = data.orixe;
      if (data.empresa) ensureSelectVal(el("selEmpresa"), data.empresa);
      if (data.user_destino) el("form-recipient").value = data.user_destino;
      if (data.telefono) el("form-phone").value = data.telefono;
      if (data.mail) el("form-email").value = data.mail;
      if (data.destino) el("form-destino").value = data.destino;
      if (data.direccion) el("form-address").value = data.direccion;
      if (data.orixe_empresa) el("form-orixe-empresa").value = data.orixe_empresa;
      if (data.orixe_contacto) el("form-orixe-contacto").value = data.orixe_contacto;
      if (data.orixe_destino) el("form-orixe-destino").value = data.orixe_destino;
      if (data.orixe_telefono) el("form-orixe-telefono").value = data.orixe_telefono;
      if (data.orixe_mail) el("form-orixe-email").value = data.orixe_mail;
      if (data.orixe_direccion) el("form-orixe-direccion").value = data.orixe_direccion;
      fillDestFromData(data, isRetClone);
      syncModalForTipo(false);
    } else {
      syncModalForTipo(true);
    }
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function ensureSelectVal(sel, val) {
  if (!sel || !val) return;
  if (!Array.from(sel.options).some((o) => o.value === val)) {
    const o = document.createElement("option");
    o.value = val;
    o.textContent = val;
    sel.appendChild(o);
  }
  sel.value = val;
}

function closeShipmentModal() {
  const modal = el("modal-shipment");
  modal?.classList.add("hidden");
  modal?.classList.remove("flex");
}

function askBatteryBultos(maxUnidades) {
  return new Promise((resolve) => {
    const modal = el("modal-battery");
    const inp = el("prompt-battery-count");
    const maxLbl = el("prompt-battery-max");
    const cancelBtn = el("btn-battery-cancel");
    const saveBtn = el("btn-battery-save");
    inp.max = maxUnidades;
    inp.value = "1";
    maxLbl.textContent = `Máximo: ${maxUnidades} bultos`;

    const cleanup = () => {
      cancelBtn.onclick = null;
      saveBtn.onclick = null;
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    };
    cancelBtn.onclick = () => { cleanup(); resolve(null); };
    saveBtn.onclick = () => {
      const val = parseInt(inp.value, 10) || 1;
      if (val < 1 || val > maxUnidades) {
        showToast(`Introduce entre 1 e ${maxUnidades} bultos`);
        return;
      }
      cleanup();
      resolve(val);
    };
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  });
}

// Address Book View
function renderContacts() {
  const grid = el("contacts-grid");
  const pagEl = el("contacts-pagination");
  if (!grid) return;

  const q = (el("contact-search")?.value || "").trim().toLowerCase();
  const filtered = addressBookRows.filter((c) => {
    if (!q) return true;
    return [c.empresa, c.direccion, c.telefono, c.mobil, c.delegado, c.poboacion, c.notas]
      .some((v) => String(v || "").toLowerCase().includes(q));
  });

  filtered.sort((a, b) => {
    const va = String(a[contactSortField] || "").toLowerCase();
    const vb = String(b[contactSortField] || "").toLowerCase();
    return contactSortAsc ? va.localeCompare(vb) : vb.localeCompare(va);
  });

  if (el("contacts-count")) el("contacts-count").textContent = `${filtered.length} direccións`;

  const pageCount = Math.max(1, Math.ceil(filtered.length / CONTACTS_PER_PAGE));
  contactsPage = Math.min(contactsPage, pageCount);
  const start = (contactsPage - 1) * CONTACTS_PER_PAGE;
  const visible = filtered.slice(start, start + CONTACTS_PER_PAGE);

  if (visible.length === 0) {
    grid.innerHTML = `<div class="col-span-full text-xs text-center py-8" style="color: var(--text-muted);">Non hai direccións gardadas que coincidan.</div>`;
  } else {
    grid.innerHTML = visible.map((c) => `
      <div class="obs-card border rounded-xl p-4 flex flex-col justify-between space-y-3">
        <div class="space-y-1 cursor-pointer contact-card-body" data-id="${c.id}">
          <div class="font-bold text-sm truncate">${escapeHtml(c.empresa)}</div>
          <div class="text-xs font-medium" style="color: var(--accent);">${escapeHtml(c.delegado || "Sen delegado")}</div>
          <div class="text-xs pt-1" style="color: var(--text-secondary);">${escapeHtml([c.direccion, c.poboacion].filter(Boolean).join(", "))}</div>
          <div class="text-[11px] font-mono pt-1" style="color: var(--text-muted);">
            ${escapeHtml(c.telefono || "Sen teléfono")} ${c.mobil ? "• " + escapeHtml(c.mobil) : ""}
          </div>
          ${c.notas ? `<div class="text-[11px] italic truncate pt-0.5" style="color: var(--text-muted);">${escapeHtml(c.notas)}</div>` : ""}
        </div>
        <div class="flex items-center justify-end gap-1.5 pt-2 border-t obs-border">
          <button type="button" class="obs-btn obs-btn-primary py-1 px-2.5 text-xs cnt-use" data-id="${c.id}">Novo Envío</button>
          <button type="button" class="obs-btn py-1 px-2.5 text-xs cnt-detail" data-id="${c.id}">Mapa</button>
          <button type="button" class="obs-btn py-1 px-2.5 text-xs cnt-edit" data-id="${c.id}">Editar</button>
          <button type="button" class="obs-btn obs-btn-danger py-1 px-2 text-xs cnt-del" data-id="${c.id}">Eliminar</button>
        </div>
      </div>
    `).join("");

    grid.querySelectorAll(".cnt-use").forEach((b) => b.addEventListener("click", () => useContactForShipment(b.dataset.id)));
    grid.querySelectorAll(".cnt-detail, .contact-card-body").forEach((b) => b.addEventListener("click", () => openContactDetailModal(b.dataset.id)));
    grid.querySelectorAll(".cnt-edit").forEach((b) => b.addEventListener("click", () => openContactModal(b.dataset.id)));
    grid.querySelectorAll(".cnt-del").forEach((b) => b.addEventListener("click", () => deleteContact(b.dataset.id)));
  }

  if (pagEl) {
    if (filtered.length <= CONTACTS_PER_PAGE) {
      pagEl.classList.add("hidden");
    } else {
      pagEl.classList.remove("hidden");
      pagEl.innerHTML = `
        <span>${start + 1}–${Math.min(start + CONTACTS_PER_PAGE, filtered.length)} de ${filtered.length}</span>
        <div class="flex items-center gap-1.5">
          <button type="button" id="cnt-prev-page" class="obs-btn py-1 px-2.5 text-xs" ${contactsPage <= 1 ? "disabled" : ""}>Anterior</button>
          <span class="font-mono">${contactsPage} / ${pageCount}</span>
          <button type="button" id="cnt-next-page" class="obs-btn py-1 px-2.5 text-xs" ${contactsPage >= pageCount ? "disabled" : ""}>Seguinte</button>
        </div>
      `;
      el("cnt-prev-page")?.addEventListener("click", () => { contactsPage--; renderContacts(); });
      el("cnt-next-page")?.addEventListener("click", () => { contactsPage++; renderContacts(); });
    }
  }
}

function useContactForShipment(contactId) {
  const c = addressBookRows.find((x) => Number(x.id) === Number(contactId));
  if (!c) return;
  openShipmentModal("new", {
    user_destino: c.delegado || c.destinatario_habitual || "",
    telefono: c.telefono || c.mobil || "",
    direccion: c.direccion || "",
    destino: c.poboacion || ""
  });
  showToast(`Datos cubertos desde ${c.empresa}`);
}

function openContactModal(contactId = null) {
  const modal = el("modal-contact");
  const c = contactId ? addressBookRows.find((x) => Number(x.id) === Number(contactId)) : null;
  el("modal-contact-title").textContent = c ? "Editar Dirección" : "Nova Dirección";
  el("contact-id").value = c ? c.id : "";
  el("contact-company").value = c ? c.empresa || "" : "";
  el("contact-address").value = c ? c.direccion || "" : "";
  el("contact-delegado").value = c ? c.delegado || "" : "";
  el("contact-poboacion").value = c ? c.poboacion || "" : "";
  el("contact-phone").value = c ? c.telefono || "" : "";
  el("contact-mobil").value = c ? c.mobil || "" : "";
  el("contact-notas").value = c ? c.notas || "" : "";
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeContactModal() {
  el("modal-contact")?.classList.add("hidden");
  el("modal-contact")?.classList.remove("flex");
}

function openContactDetailModal(contactId) {
  const c = addressBookRows.find((x) => Number(x.id) === Number(contactId));
  if (!c) return;
  currentContactDetail = c;
  el("cd-empresa").textContent = c.empresa || "—";
  el("cd-direccion").textContent = c.direccion || "—";
  el("cd-poboacion").textContent = c.poboacion || "—";
  el("cd-delegado").textContent = c.delegado || "—";
  el("cd-telefono").textContent = c.telefono || "—";
  el("cd-mobil").textContent = c.mobil || "—";
  el("cd-notas").textContent = c.notas || "—";

  const addr = [c.direccion, c.poboacion, "España"].filter(Boolean).join(", ");
  const enc = encodeURIComponent(addr);
  el("cd-map-frame").src = `https://maps.google.com/maps?q=${enc}&z=16&output=embed`;
  el("cd-map-link").href = `https://www.google.com/maps/search/?api=1&query=${enc}`;

  el("modal-contact-detail").classList.remove("hidden");
  el("modal-contact-detail").classList.add("flex");
}

async function deleteContact(contactId) {
  if (!(await confirmDialog("Eliminar dirección", "Seguro que queres eliminar esta dirección da libreta?", { okText: "Eliminar" }))) return;
  try {
    await api(`/api/addressbook/${contactId}`, { method: "DELETE" });
    el("modal-contact-detail")?.classList.add("hidden");
    el("modal-contact-detail")?.classList.remove("flex");
    await refreshAddressBook();
    showToast("Dirección eliminada");
  } catch (err) {
    showToast(err.message);
  }
}

// Destinations Interactive Map (Google Maps if API Key configured, else OpenStreetMap)
let leafletResizeObserver = null;
const geocodeMemoryCache = new Map();

function ensureLeafletLoaded() {
  if (typeof window.L !== "undefined") return Promise.resolve(true);
  return new Promise((resolve) => {
    if (!document.querySelector("link[data-leaflet-fallback]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css";
      css.dataset.leafletFallback = "1";
      document.head.appendChild(css);
    }
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => resolve(typeof window.L !== "undefined");
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function ensureGoogleMapsLoaded(apiKey) {
  if (!apiKey) return Promise.resolve(false);
  if (window.google?.maps?.Map) return Promise.resolve(true);
  return new Promise((resolve) => {
    window.gm_authFailure = () => resolve(false);
    const existing = document.querySelector("script[data-gmaps-api]");
    if (existing) existing.remove();
    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}`;
    script.async = true;
    script.defer = true;
    script.dataset.gmapsApi = "1";
    script.onload = () => resolve(Boolean(window.google?.maps?.Map));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
}

function updateMapTileTheme() {
  if (!leafletMapInstance || typeof L === "undefined") return;
  if (!leafletTileLayer) {
    leafletTileLayer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(leafletMapInstance);
  }
  const tilePane = leafletMapInstance.getPane("tilePane");
  if (tilePane) {
    const isDark = document.documentElement.classList.contains("dark");
    tilePane.classList.toggle("osm-dark-filter", isDark);
  }
}

function getShipmentMapAddress(s) {
  const co = companySettings.company || {};
  const isRet = normalizeTipo(s.tipo) === "recollida";
  if (isRet) {
    return [s.dest_direccion || co.address, s.dest_destino || co.city].filter(Boolean).join(", ");
  }
  const street = String(s.direccion || "").split(/\nNotas:\s*/i)[0].replace(/\s+/g, " ").trim();
  const locality = String(s.destino || "").replace(/\s+/g, " ").trim();
  return [street, locality].filter(Boolean).join(", ");
}

function getRealLatLng(address, index) {
  const raw = String(address || "").trim();
  if (raw && geocodeMemoryCache.has(raw)) {
    return geocodeMemoryCache.get(raw);
  }
  const addr = raw.toLowerCase();
  const jitterLat = (((index * 7) % 5) - 2) * 0.006;
  const jitterLng = (((index * 11) % 5) - 2) * 0.006;
  const cities = [
    [["coruña", "coruna", "bergondo", "arteixo", "culleredo", "oleiros", "cambre", "pocomaco", "carballo", "boiro", "ribeira"], 43.3623, -8.4115],
    [["ferrol", "narón", "naron", "fene", "mugardos", "as pontes"], 43.4847, -8.2330],
    [["irixoa", "betanzos", "sada", "miño"], 43.2830, -8.0660],
    [["santiago", "tambre", "ames", "milladoiro", "teo", "noia", "padron", "padrón"], 42.8782, -8.5448],
    [["vigo", "porriño", "porrino", "mos", "redondela", "nigrán", "nigran", "barbon", "barbón", "baiona", "tui", "cangas", "moaña"], 42.2406, -8.7207],
    [["pontevedra", "marín", "marin", "poio", "vilagarcía", "vilagarcia", "sanxenxo", "cambados", "lalín", "a estrada"], 42.4310, -8.6444],
    [["ourense", "cibrao", "pereiro", "carballiño", "verín", "barco"], 42.3358, -7.8639],
    [["lugo", "ceao", "monforte", "viveiro", "ribadeo", "sarria", "vilalba"], 43.0097, -7.5567],
    [["madrid", "alcobendas", "getafe", "leganés", "móstoles", "alcorcón", "fuenlabrada", "torrejón"], 40.4168, -3.7038],
    [["barcelona", "hospitalet", "badalona", "sabadell", "terrassa", "tarragona", "girona", "lleida"], 41.3874, 2.1686],
    [["valencia", "paterna", "torrent", "castellón"], 39.4699, -0.3763],
    [["sevilla", "dos hermanas", "cádiz", "córdoba", "huelva", "granada"], 37.3891, -5.9845],
    [["bilbao", "barakaldo", "getxo", "vizcaya", "bizkaia", "donostia", "san sebastián", "vitoria"], 43.2630, -2.9350],
    [["zaragoza", "huesca", "teruel"], 41.6488, -0.8891],
    [["málaga", "malaga", "marbella"], 36.7213, -4.4214],
    [["oviedo", "gijón", "gijon", "avilés", "aviles", "asturias"], 43.3614, -5.8593],
    [["santander", "cantabria", "torrelavega"], 43.4623, -3.8099],
    [["valladolid", "burgos", "salamanca", "palencia", "segovia", "zamora"], 41.6523, -4.7245],
    [["león", "leon", "ponferrada"], 42.5987, -5.5671],
    [["pamplona", "iruña", "navarra"], 42.8125, -1.6458],
    [["alicante", "elche"], 38.3452, -0.4810],
    [["murcia", "cartagena"], 37.9922, -1.1307],
    [["lisboa", "porto", "oporto", "braga", "portugal"], 41.1579, -8.6291],
    [["paris", "parís", "lyon", "marseille", "francia", "france"], 48.8566, 2.3522],
    [["london", "londres", "manchester", "uk", "reino unido"], 51.5072, -0.1276],
    [["berlin", "berlín", "munich", "frankfurt", "alemania", "germany"], 52.5200, 13.4050],
    [["roma", "milán", "milan", "italia", "italy"], 41.9028, 12.4964]
  ];
  for (const [keys, lat, lng] of cities) {
    if (keys.some((k) => addr.includes(k))) {
      return { lat: lat + jitterLat, lng: lng + jitterLng };
    }
  }
  const cpMatch = addr.match(/\b(0[1-9]|[1-4]\d|5[0-2])\d{3}\b/);
  if (cpMatch) {
    const prov = cpMatch[1];
    const provMap = {
      "15": [43.3623, -8.4115], "27": [43.0097, -7.5567], "32": [42.3358, -7.8639], "36": [42.4310, -8.6444],
      "28": [40.4168, -3.7038], "08": [41.3874, 2.1686], "46": [39.4699, -0.3763], "41": [37.3891, -5.9845],
      "48": [43.2630, -2.9350], "50": [41.6488, -0.8891], "29": [36.7213, -4.4214], "33": [43.3614, -5.8593],
      "39": [43.4623, -3.8099], "47": [41.6523, -4.7245], "24": [42.5987, -5.5671], "31": [42.8125, -1.6458],
      "03": [38.3452, -0.4810], "30": [37.9922, -1.1307]
    };
    if (provMap[prov]) {
      return { lat: provMap[prov][0] + jitterLat, lng: provMap[prov][1] + jitterLng };
    }
  }
  return { lat: 42.75 + (((index * 13) % 10) - 5) * 0.08, lng: -7.95 + (((index * 17) % 10) - 5) * 0.09 };
}

function createMapPinIcon(s) {
  return L.divIcon({
    className: "nexo-custom-pin",
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);pointer-events:auto;">
            <div style="background:var(--accent);color:#fff;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);margin-bottom:2px;">
              ${escapeHtml(s.empresa || s.user_destino || "#" + s.id)} (${s.unidades || 1})
            </div>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="#ef4444" stroke="#ffffff" stroke-width="1.6">
              <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/>
            </svg>
          </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0]
  });
}

function fitMapBoundsSafely(bounds) {
  if (!leafletMapInstance) return;
  leafletMapInstance.invalidateSize({ animate: false });
  if (bounds.length === 1) {
    leafletMapInstance.setView(bounds[0], 12, { animate: false });
  } else if (bounds.length > 1) {
    leafletMapInstance.fitBounds(bounds, { padding: [50, 50], maxZoom: 12, animate: false });
  } else {
    leafletMapInstance.setView([42.75, -7.95], 7, { animate: false });
  }
}

async function renderDestinationsMap() {
  const actives = activeShipments;
  const countEl = el("map-active-count");
  if (countEl) countEl.textContent = `${actives.length} destino${actives.length !== 1 ? "s" : ""} activo${actives.length !== 1 ? "s" : ""}`;

  const mapContainer = el("interactive-pin-map");
  const listContainer = el("map-pin-list");
  if (!mapContainer || !listContainer) return;

  listContainer.innerHTML = actives.length === 0
    ? `<div class="text-xs text-center py-6" style="color: var(--text-muted);">Non hai envíos activos para situar no mapa.</div>`
    : actives.map((s) => {
      const addrLabel = getShipmentMapAddress(s);
      return `
        <div class="obs-card border rounded-xl p-3 cursor-pointer hover:opacity-90 transition space-y-1 map-card-item" data-id="${s.id}">
          <div class="flex items-center justify-between">
            <span class="font-mono text-xs font-semibold" style="color: var(--accent);">${escapeHtml(s.id_envio || "#" + s.id)}</span>
            <span class="text-[11px] font-mono px-2 py-0.5 rounded obs-sidebar border">${escapeHtml(s.curier)}</span>
          </div>
          <div class="font-semibold text-sm">${escapeHtml(s.empresa || "—")}</div>
          <div class="text-xs" style="color: var(--text-secondary);">${escapeHtml(s.user_destino || "—")}</div>
          <div class="text-[11px] pt-1 flex items-center justify-between gap-2" style="color: var(--text-muted);">
            <span class="truncate">${escapeHtml(addrLabel || "Sen enderezo")}</span>
            <button type="button" class="text-[11px] font-semibold underline shrink-0 map-open-shp" data-id="${s.id}" style="color: var(--accent);">Abrir</button>
          </div>
        </div>
      `;
    }).join("");

  listContainer.querySelectorAll(".map-card-item").forEach((card) => {
    card.addEventListener("click", () => {
      const id = card.dataset.id;
      const gMarker = googleMapMarkers?.[id];
      if (gMarker && googleMapInstance && googleMapInfoWindow) {
        googleMapInstance.panTo(gMarker.getPosition());
        googleMapInstance.setZoom(13);
        googleMapInfoWindow.setContent(gMarker._nexoPopupContent);
        googleMapInfoWindow.open(googleMapInstance, gMarker);
        return;
      }
      const marker = window._nexoMapMarkers?.[id];
      if (marker && leafletMapInstance) {
        leafletMapInstance.setView(marker.getLatLng(), 13, { animate: true });
        marker.openPopup();
      }
    });
  });

  listContainer.querySelectorAll(".map-open-shp").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      selectedShipmentId = Number(btn.dataset.id);
      switchView("active");
    });
  });

  // Wait two animation frames so #view-map has non-zero layout dimensions before initializing map
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  if (currentView !== "map") return;

  const geocodeQueries = [];
  actives.forEach((s) => {
    const destAddr = getShipmentMapAddress(s);
    if (destAddr && !geocodeMemoryCache.has(destAddr)) {
      geocodeQueries.push({ id: s.id, query: destAddr });
    }
  });

  // Try Google Maps JS API first if admin configured an API key
  if (googleMapsApiKey) {
    const gmOk = await ensureGoogleMapsLoaded(googleMapsApiKey);
    if (gmOk && window.google?.maps?.Map) {
      if (leafletMapInstance) {
        leafletMapInstance.remove();
        leafletMapInstance = null;
        leafletTileLayer = null;
        leafletMarkersLayer = null;
      }
      Object.values(googleMapMarkers).forEach((m) => m.setMap(null));
      googleMapMarkers = {};

      if (!googleMapInstance) {
        googleMapInstance = new google.maps.Map(mapContainer, {
          center: { lat: 42.75, lng: -7.95 },
          zoom: 7,
          mapTypeControl: true,
          streetViewControl: false
        });
        googleMapInfoWindow = new google.maps.InfoWindow();
      }

      const gBounds = new google.maps.LatLngBounds();
      actives.forEach((s, idx) => {
        const destAddr = getShipmentMapAddress(s);
        const pos = getRealLatLng(destAddr, idx);
        const marker = new google.maps.Marker({
          position: pos,
          map: googleMapInstance,
          title: `${s.empresa || s.user_destino || "#" + s.id} (${s.unidades || 1})`
        });
        const popupEl = document.createElement("div");
        popupEl.style.cssText = "font-family:Inter,sans-serif;min-width:190px;color:#0f172a;";
        popupEl.innerHTML = `
          <div style="font-family:monospace;font-size:11px;font-weight:700;color:#6d4aff;">${escapeHtml(s.id_envio || "#" + s.id)} • ${escapeHtml(s.curier)}</div>
          <div style="font-weight:700;font-size:13px;margin-top:2px;">${escapeHtml(s.empresa || "—")}</div>
          <div style="font-size:11px;color:#475569;">${escapeHtml(s.user_destino || "—")}</div>
          <div style="font-size:11px;margin-top:4px;">${escapeHtml(destAddr || "—")}</div>
        `;
        const openBtn = document.createElement("button");
        openBtn.textContent = "Ver ficha do envío";
        openBtn.style.cssText = "margin-top:8px;background:#6d4aff;color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;width:100%;";
        openBtn.onclick = () => {
          selectedShipmentId = Number(s.id);
          switchView("active");
        };
        popupEl.appendChild(openBtn);
        marker._nexoPopupContent = popupEl;
        marker.addListener("click", () => {
          googleMapInfoWindow.setContent(popupEl);
          googleMapInfoWindow.open(googleMapInstance, marker);
        });
        googleMapMarkers[s.id] = marker;
        gBounds.extend(pos);
      });

      if (actives.length === 1) {
        googleMapInstance.setCenter(gBounds.getCenter());
        googleMapInstance.setZoom(12);
      } else if (actives.length > 1) {
        googleMapInstance.fitBounds(gBounds);
      }

      if (geocodeQueries.length > 0) {
        try {
          const uniqueQueries = [...new Set(geocodeQueries.map((x) => x.query))];
          const geoRes = await api("/api/geocode/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ queries: uniqueQueries })
          });
          if (currentView !== "map" || !geoRes?.results) return;
          const updatedBounds = new google.maps.LatLngBounds();
          let any = false;
          actives.forEach((s, idx) => {
            const q = getShipmentMapAddress(s);
            const resolved = q ? geoRes.results[q] : null;
            if (resolved && Number.isFinite(resolved.lat) && Number.isFinite(resolved.lng)) {
              geocodeMemoryCache.set(q, resolved);
              const gm = googleMapMarkers[s.id];
              if (gm) {
                gm.setPosition(resolved);
                any = true;
              }
              updatedBounds.extend(resolved);
            } else {
              updatedBounds.extend(getRealLatLng(q, idx));
            }
          });
          if (any) {
            if (actives.length === 1) googleMapInstance.setCenter(updatedBounds.getCenter());
            else googleMapInstance.fitBounds(updatedBounds);
          }
        } catch {}
      }
      return;
    }
  }

  // Fallback / default: OpenStreetMap via Leaflet
  googleMapInstance = null;
  googleMapMarkers = {};

  const leafletOk = await ensureLeafletLoaded();
  if (!leafletOk || typeof L === "undefined") {
    mapContainer.innerHTML = `<div class="p-6 text-xs text-center" style="color: var(--text-muted);">Non se puido cargar OpenStreetMap (Leaflet). Comproba a conexión a internet.</div>`;
    return;
  }

  if (!leafletMapInstance) {
    leafletMapInstance = L.map("interactive-pin-map", { zoomControl: true, worldCopyJump: true }).setView([42.75, -7.95], 7);
    updateMapTileTheme();
    leafletMarkersLayer = L.layerGroup().addTo(leafletMapInstance);

    if (typeof ResizeObserver !== "undefined" && !leafletResizeObserver) {
      leafletResizeObserver = new ResizeObserver(() => {
        if (leafletMapInstance && currentView === "map") {
          leafletMapInstance.invalidateSize({ animate: false });
        }
      });
      leafletResizeObserver.observe(mapContainer);
    }
  } else {
    updateMapTileTheme();
  }

  leafletMarkersLayer.clearLayers();
  window._nexoMapMarkers = {};

  const bounds = [];
  actives.forEach((s, idx) => {
    const destAddr = getShipmentMapAddress(s);
    const pos = getRealLatLng(destAddr, idx);
    bounds.push([pos.lat, pos.lng]);

    const marker = L.marker([pos.lat, pos.lng], { icon: createMapPinIcon(s) }).addTo(leafletMarkersLayer);
    const popupEl = document.createElement("div");
    popupEl.style.cssText = "font-family:Inter,sans-serif;min-width:190px;";
    popupEl.innerHTML = `
      <div style="font-family:monospace;font-size:11px;font-weight:700;color:var(--accent);">${escapeHtml(s.id_envio || "#" + s.id)} • ${escapeHtml(s.curier)}</div>
      <div style="font-weight:700;font-size:13px;margin-top:2px;">${escapeHtml(s.empresa || "—")}</div>
      <div style="font-size:11px;color:var(--text-secondary);">${escapeHtml(s.user_destino || "—")}</div>
      <div style="font-size:11px;margin-top:4px;color:var(--text-primary);">${escapeHtml(destAddr || "—")}</div>
    `;
    const openBtn = document.createElement("button");
    openBtn.textContent = "Ver ficha do envío";
    openBtn.style.cssText = "margin-top:8px;background:var(--accent);color:#fff;border:none;border-radius:6px;padding:5px 10px;font-size:11px;font-weight:600;cursor:pointer;width:100%;";
    openBtn.onclick = () => {
      selectedShipmentId = Number(s.id);
      switchView("active");
    };
    popupEl.appendChild(openBtn);

    marker.bindPopup(popupEl);
    window._nexoMapMarkers[s.id] = marker;
  });

  fitMapBoundsSafely(bounds);
  setTimeout(() => {
    if (currentView === "map") fitMapBoundsSafely(bounds);
  }, 180);

  // Resolve real coordinates via backend Nominatim cache without blocking initial render
  if (geocodeQueries.length > 0) {
    try {
      const uniqueQueries = [...new Set(geocodeQueries.map((x) => x.query))];
      const geoRes = await api("/api/geocode/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queries: uniqueQueries })
      });
      if (currentView !== "map" || !geoRes?.results) return;
      let updatedAny = false;
      const newBounds = [];
      actives.forEach((s, idx) => {
        const q = getShipmentMapAddress(s);
        const resolved = q ? geoRes.results[q] : null;
        if (resolved && Number.isFinite(resolved.lat) && Number.isFinite(resolved.lng)) {
          geocodeMemoryCache.set(q, resolved);
          const marker = window._nexoMapMarkers?.[s.id];
          if (marker) {
            marker.setLatLng([resolved.lat, resolved.lng]);
            updatedAny = true;
          }
          newBounds.push([resolved.lat, resolved.lng]);
        } else {
          const fb = getRealLatLng(q, idx);
          newBounds.push([fb.lat, fb.lng]);
        }
      });
      if (updatedAny) {
        fitMapBoundsSafely(newBounds);
      }
    } catch {}
  }
}

// Reports View
function initDefaultReportDates() {
  const today = new Date();
  const monthAgo = new Date();
  monthAgo.setDate(today.getDate() - 30);
  if (el("rep-date-from")) el("rep-date-from").value = monthAgo.toISOString().slice(0, 10);
  if (el("rep-date-to")) el("rep-date-to").value = today.toISOString().slice(0, 10);
}

function getFilteredReportShipments() {
  const from = el("rep-date-from")?.value || "";
  const to = el("rep-date-to")?.value || "";
  const status = el("rep-status")?.value || "all";
  const carrier = el("rep-carrier")?.value || "all";

  const all = [...activeShipments, ...archivedShipments];
  return all.filter((s) => {
    const d = String(s.data_solicitude || s.created_at || "").slice(0, 10);
    if (from && d < from) return false;
    if (to && d > to) return false;
    if (carrier && carrier !== "all" && s.curier !== carrier) return false;
    if (status === "active" && s.is_archived) return false;
    if (status === "archived" && !s.is_archived) return false;
    return true;
  });
}

function renderReports() {
  const list = getFilteredReportShipments();
  const totalPackages = list.reduce((acc, s) => acc + (Number(s.unidades) || 1), 0);
  const completedCount = list.filter((s) => s.is_archived).length;
  const returnsCount = list.filter((s) => normalizeTipo(s.tipo) !== "envio").length;

  el("report-kpis").innerHTML = `
    <div class="obs-card border rounded-xl p-4">
      <div class="text-xs" style="color: var(--text-secondary);">Total Expedicións</div>
      <div class="text-2xl font-bold font-mono mt-1">${list.length}</div>
    </div>
    <div class="obs-card border rounded-xl p-4">
      <div class="text-xs" style="color: var(--text-secondary);">Total Bultos</div>
      <div class="text-2xl font-bold font-mono mt-1" style="color: var(--accent);">${totalPackages}</div>
    </div>
    <div class="obs-card border rounded-xl p-4">
      <div class="text-xs" style="color: var(--text-secondary);">Arquivados</div>
      <div class="text-2xl font-bold font-mono mt-1 text-emerald-500">${completedCount}</div>
    </div>
    <div class="obs-card border rounded-xl p-4">
      <div class="text-xs" style="color: var(--text-secondary);">Recollidas / Retornos</div>
      <div class="text-2xl font-bold font-mono mt-1 text-amber-500">${returnsCount}</div>
    </div>
  `;

  const tbody = el("report-table-body");
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="p-6 text-center" style="color: var(--text-muted);">Non hai envíos no rango seleccionado.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((s) => `
    <tr class="hover:bg-black/5 cursor-pointer rep-row" data-id="${s.id}" data-arch="${s.is_archived ? 1 : 0}">
      <td class="p-3 font-mono font-semibold">${escapeHtml(s.id_envio || "#" + s.id)}</td>
      <td class="p-3 font-mono">${isoToDMY(s.data_solicitude)}</td>
      <td class="p-3">
        <div class="font-semibold">${escapeHtml(s.empresa)}</div>
        <div style="color: var(--text-secondary);">${escapeHtml(s.user_destino)}</div>
      </td>
      <td class="p-3">${escapeHtml(displayTipo(s.tipo))}</td>
      <td class="p-3 font-mono">${escapeHtml(s.curier)}</td>
      <td class="p-3 font-mono">${s.unidades || 1}</td>
      <td class="p-3">${escapeHtml(s.estado)}</td>
    </tr>
  `).join("");

  tbody.querySelectorAll(".rep-row").forEach((tr) => {
    tr.addEventListener("click", () => {
      selectedShipmentId = Number(tr.dataset.id);
      switchView(tr.dataset.arch === "1" ? "archive" : "active");
    });
  });
}

function exportReportCSV() {
  const list = getFilteredReportShipments();
  const headers = ["ID", "Expedicion", "Data", "Empresa", "Destinatario", "Destino", "Enderezo", "Modalidade", "Curier", "Bultos", "Estado", "Solicitante"];
  const rows = list.map((s) => [
    s.id,
    s.id_envio || "",
    isoToDMY(s.data_solicitude),
    s.empresa || "",
    s.user_destino || "",
    s.destino || "",
    s.direccion || "",
    displayTipo(s.tipo),
    s.curier || "",
    s.unidades || 1,
    s.estado || "",
    s.solicitante || ""
  ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"));

  const csv = "\uFEFF" + [headers.join(";"), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `informe_${currentBranding.siteName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Informe CSV descargado");
}

function printReportPDF() {
  const list = getFilteredReportShipments();
  const from = el("rep-date-from")?.value || "Inicio";
  const to = el("rep-date-to")?.value || "Hoxe";
  const coName = escapeHtml(companySettings.company?.name || currentBranding.siteName);
  const brandName = escapeHtml(currentBranding.siteName);

  const reportWin = window.open("", "_blank");
  if (!reportWin) return showToast("Permite abrir novas lapelas para imprimir o informe PDF");

  const rowsHtml = list.length === 0
    ? `<tr><td colspan="7" class="p-6 text-center text-slate-500">Non hai envíos no rango seleccionado.</td></tr>`
    : list.map((s) => `
      <tr class="border-b border-slate-200">
        <td class="p-2 font-mono font-bold">${escapeHtml(s.id_envio || "#" + s.id)}</td>
        <td class="p-2 font-mono">${isoToDMY(s.data_solicitude)}</td>
        <td class="p-2"><div class="font-bold">${escapeHtml(s.empresa)}</div><div class="text-slate-600">${escapeHtml(s.user_destino)}</div></td>
        <td class="p-2">${escapeHtml(displayTipo(s.tipo))}</td>
        <td class="p-2 font-mono font-semibold">${escapeHtml(s.curier)}</td>
        <td class="p-2 font-mono text-center">${s.unidades || 1}</td>
        <td class="p-2 font-semibold">${escapeHtml(s.estado)}</td>
      </tr>
    `).join("");

  reportWin.document.open();
  reportWin.document.write(`<!DOCTYPE html><html lang="gl"><head><meta charset="UTF-8" />
    <title>Informe ${brandName} (${from} - ${to})</title>
    <script src="https://cdn.tailwindcss.com"><\/script>
    <style>@page{size:A4 portrait;margin:12mm;}body{margin:0;background:#18181b;color:#0f172a;font-family:Inter,system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;}@media print{.no-print{display:none!important;}body{background:#fff!important;}.report-sheet{max-width:none!important;margin:0!important;padding:0!important;box-shadow:none!important;}}</style>
    </head><body>
    <div class="no-print sticky top-0 z-20 bg-zinc-900 border-b border-zinc-800 px-5 py-3 flex items-center justify-between text-zinc-100">
      <span class="text-sm font-semibold">Vista previa do Informe de Expedicións</span>
      <button onclick="window.print()" class="bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer">Imprimir / Gardar PDF</button>
    </div>
    <div class="report-sheet max-w-4xl mx-auto my-6 bg-white p-8 rounded-xl shadow-2xl">
      <div class="flex justify-between items-start border-b-2 border-slate-900 pb-4 mb-5">
        <div class="flex items-center gap-3">
          ${currentBranding.logoUrl ? `<img src="${escapeHtml(currentBranding.logoUrl)}" class="h-9 object-contain" />` : ""}
          <div>
            <h1 class="text-2xl font-extrabold tracking-tight">${brandName} — Informe de Expedicións</h1>
            <p class="text-xs text-slate-600 mt-1">Período: <strong>${escapeHtml(from)}</strong> ata <strong>${escapeHtml(to)}</strong> • Total rexistros: <strong>${list.length}</strong></p>
          </div>
        </div>
        <div class="text-right">
          <div class="font-bold text-sm">${coName}</div>
          <div class="text-[11px] font-mono text-slate-500">Emitido: ${new Date().toLocaleDateString("gl-ES")}</div>
        </div>
      </div>
      <table class="w-full text-left border-collapse text-xs">
        <thead><tr class="border-b-2 border-slate-900 bg-slate-100">
          <th class="p-2 font-bold">Expedición</th><th class="p-2 font-bold">Data</th><th class="p-2 font-bold">Empresa / Destinatario</th>
          <th class="p-2 font-bold">Modalidade</th><th class="p-2 font-bold">Curier</th><th class="p-2 font-bold text-center">Bultos</th><th class="p-2 font-bold">Estado</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div></body></html>`);
  reportWin.document.close();
}

let pendingEmailDraft = null;

// Email Dispatch: abre sempre a vista previa co HTML e ofrece descargar .eml (HTML) ou abrir texto plano
async function dispatchShipmentEmail(sh) {
  if (!sh) return;
  const [tplRes, defRes] = await Promise.all([
    api("/api/settings/email_templates").catch(() => ({})),
    api("/api/settings/email_template").catch(() => ({}))
  ]);
  const tpl = tplRes.templates?.default || tplRes.template || defRes.template || "";
  const co = companySettings.company || {};
  const { isRecollida, isWithRet } = extractShipmentParties(sh, co, currentBranding.siteName);

  const renderedIntro = applyEmailTemplateVars(tpl, sh, co, currentBranding.siteName);
  const introPlain = markdownToPlainText(renderedIntro);
  const summaryPlain = buildShipmentEmailSummary(sh, co);
  const plainBody = introPlain ? `${introPlain}\n\n${summaryPlain}` : summaryPlain;
  const htmlBody = buildShipmentEmailHTML(sh, co, tpl, currentBranding.siteName);

  const toCandidate = isRecollida ? (sh.orixe_mail || sh.mail) : sh.mail;
  const to = toCandidate && toCandidate.includes("@") ? toCandidate : "";
  const ccMail = (isRecollida || isWithRet) ? (sh.dest_mail || co.email) : co.email;
  const cc = (ccMail && ccMail !== to) ? ccMail : "";
  const subject = `[${sh.curier}] ${displayTipo(sh.tipo)} - ${sh.id_envio || "#" + sh.id}`;
  const slugRef = String(sh.id_envio && !String(sh.id_envio).toLowerCase().startsWith("pdt.") ? sh.id_envio : `envio-${sh.id}`)
    .replace(/[^a-zA-Z0-9_-]+/g, "-");

  pendingEmailDraft = { to, cc, subject, plainBody, htmlBody, filename: `correo-${slugRef}.eml` };

  if (el("ep-to")) el("ep-to").textContent = to || "(Sen correo destinatario)";
  if (el("ep-cc-wrap") && el("ep-cc")) {
    el("ep-cc-wrap").classList.toggle("hidden", !cc);
    el("ep-cc").textContent = cc;
  }
  if (el("ep-subject")) el("ep-subject").textContent = subject;
  if (el("email-preview-canvas")) el("email-preview-canvas").innerHTML = htmlBody;

  const modal = el("modal-email-preview");
  if (modal) {
    modal.classList.remove("hidden");
    modal.classList.add("flex");
  }
}

// Address Book Autocomplete inside Shipment Modal
function setupAddressBookAutocomplete() {
  const inp = el("inpAddressBookLoad");
  const list = el("listAddressBook");
  if (!inp || !list) return;

  document.addEventListener("click", (e) => {
    if (!inp.contains(e.target) && !list.contains(e.target)) list.classList.add("hidden");
  });

  inp.addEventListener("input", () => {
    const term = inp.value.trim().toLowerCase();
    if (!term) {
      list.classList.add("hidden");
      return;
    }
    const matches = addressBookRows.filter((a) =>
      `${a.empresa || ""} ${a.direccion || ""} ${a.poboacion || ""} ${a.delegado || ""}`.toLowerCase().includes(term)
    ).slice(0, 20);

    if (!matches.length) {
      list.classList.add("hidden");
      return;
    }

    list.innerHTML = matches.map((a, i) => {
      const title = a.empresa || a.delegado || "Sen nome";
      const sub = [a.delegado ? `Destinatario: ${a.delegado}` : "", [a.direccion, a.poboacion].filter(Boolean).join(", ")].filter(Boolean).join(" · ");
      return `<div class="obs-autocomplete-item" data-idx="${i}">
        <div class="text-xs font-semibold">${escapeHtml(title)}</div>
        <div class="text-[11px]" style="color: var(--text-secondary);">${escapeHtml(sub)}</div>
      </div>`;
    }).join("");

    list.querySelectorAll(".obs-autocomplete-item").forEach((item) => {
      item.addEventListener("click", () => {
        const a = matches[Number(item.dataset.idx)];
        const isRet = normalizeTipo(el("selTipo")?.value) === "recollida";
        if (isRet) {
          el("form-orixe-empresa").value = a.empresa || a.delegado || "";
          el("form-orixe-contacto").value = a.delegado || a.destinatario_habitual || "";
          el("form-orixe-destino").value = a.poboacion || "";
          el("form-orixe-telefono").value = a.telefono || a.mobil || "";
          el("form-orixe-email").value = a.mail || a.email || "";
          el("form-orixe-direccion").value = a.direccion || "";
          inp.value = a.empresa || a.delegado || "";
          list.classList.add("hidden");
          showToast(`Orixe cuberta desde ${a.empresa || "Libreta"}`);
        } else {
          el("form-recipient").value = a.delegado || a.destinatario_habitual || "";
          el("form-phone").value = a.telefono || a.mobil || "";
          el("form-address").value = a.direccion || "";
          el("form-destino").value = a.poboacion || "";
          inp.value = a.empresa || a.delegado || "";
          list.classList.add("hidden");
          showToast(`Datos cubertos desde ${a.empresa || "Libreta"}`);
        }
      });
    });

    list.classList.remove("hidden");
  });
}

// Hash Routing
function processHash() {
  const h = window.location.hash;
  if (!h) return;

  if (h === "#history" || h === "#archive") {
    switchView("archive");
  } else if (h === "#contacts") {
    switchView("contacts");
  } else if (h === "#map") {
    switchView("map");
  } else if (h === "#reports") {
    switchView("reports");
  } else if (h === "#settings" || h.startsWith("#settings:")) {
    const tab = h.includes(":") ? h.split(":")[1] : "general";
    switchView("settings", tab);
  } else if (h === "#new") {
    const p = new URLSearchParams(window.location.search);
    openShipmentModal("new", {
      empresa: p.get("empresa") || "",
      direccion: p.get("direccion") || "",
      telefono: p.get("telefono") || "",
      user_destino: p.get("user_destino") || p.get("destinatario") || ""
    });
    history.replaceState({}, document.title, window.location.pathname);
  } else if (h.startsWith("#detalle=")) {
    const id = Number(h.split("=")[1]);
    if (id) {
      const target = findShipmentById(id);
      selectedShipmentId = id;
      switchView(target?.is_archived ? "archive" : "active");
    }
  }
}

// Event Wiring
function wireEvents() {
  // Mobile Sidebar
  el("btn-toggle-sidebar")?.addEventListener("click", () => {
    el("explorer-panel")?.classList.toggle("-translate-x-full");
  });

  // Ribbon Nav
  document.querySelectorAll(".ribbon-btn[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.nav));
  });

  // Header Notifications Dropdown
  el("btnNotifications")?.addEventListener("click", (e) => {
    e.stopPropagation();
    el("notifDropdown")?.classList.toggle("hidden");
    el("notifBadge")?.classList.add("hidden");
    el("userDropdownMenu")?.classList.add("hidden");
  });
  el("btnClearNotifs")?.addEventListener("click", () => {
    el("notifList").innerHTML = `<div class="p-4 text-center text-xs" style="color: var(--text-muted);">Non hai notificacións recentes</div>`;
  });
  el("btn-view-latest-announcement")?.addEventListener("click", async () => {
    el("notifDropdown")?.classList.add("hidden");
    try {
      const res = await api("/api/announcements/latest");
      if (res.announcement) {
        showAnnouncementModal(res.announcement, false);
        api("/api/announcements/ack", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: res.announcement.id })
        }).catch(() => {});
      } else {
        showToast("Non hai novidades publicadas aínda");
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  // Header User Dropdown
  el("btnUserMenuToggle")?.addEventListener("click", (e) => {
    e.stopPropagation();
    el("userDropdownMenu")?.classList.toggle("hidden");
    el("notifDropdown")?.classList.add("hidden");
  });

  el("menuGoSettings")?.addEventListener("click", () => {
    el("userDropdownMenu")?.classList.add("hidden");
    switchView("settings", "general");
  });

  el("menuChangePw")?.addEventListener("click", () => {
    el("userDropdownMenu")?.classList.add("hidden");
    el("modal-cpw-form")?.reset();
    el("modal-change-pw").classList.remove("hidden");
    el("modal-change-pw").classList.add("flex");
  });

  el("menuLogout")?.addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    location.href = "/login.html";
  });

  // Modal Change Password
  const closeCpw = () => {
    el("modal-change-pw").classList.add("hidden");
    el("modal-change-pw").classList.remove("flex");
  };
  el("btn-close-cpw")?.addEventListener("click", closeCpw);
  el("cpwCancel")?.addEventListener("click", closeCpw);
  el("modal-cpw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cur = el("cpwCurrent").value;
    const npw = el("cpwNew").value;
    const npw2 = el("cpwNew2").value;
    if (npw !== npw2) return showToast("Os contrasinais non coinciden");
    try {
      await api("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: cur, newPassword: npw })
      });
      closeCpw();
      showToast("Contrasinal actualizado");
    } catch (err) {
      showToast(err.message);
    }
  });

  // Global Dropdown Close
  document.addEventListener("click", (e) => {
    if (!el("notif-dropdown-wrapper")?.contains(e.target)) el("notifDropdown")?.classList.add("hidden");
    if (!el("user-dropdown-wrapper")?.contains(e.target)) el("userDropdownMenu")?.classList.add("hidden");
    if (!el("actions-dropdown-wrapper")?.contains(e.target)) el("actions-dropdown-menu")?.classList.add("hidden");
  });

  // Explorer Filters & Search
  el("btn-toggle-more-filters")?.addEventListener("click", () => {
    el("extra-filters-box")?.classList.toggle("hidden");
  });
  el("btn-refresh-shipments")?.addEventListener("click", () => refreshShipments());
  el("search-input")?.addEventListener("input", () => { shipmentPage = 1; renderShipmentList(); });
  ["filter-type", "filter-carrier", "filter-empresa", "filter-estado", "filter-date-from", "filter-date-to"].forEach((id) => {
    el(id)?.addEventListener("change", () => { shipmentPage = 1; renderShipmentList(); });
  });
  el("btn-clear-filters")?.addEventListener("click", () => {
    ["search-input", "filter-type", "filter-carrier", "filter-empresa", "filter-estado", "filter-date-from", "filter-date-to"].forEach((id) => {
      if (el(id)) el(id).value = "";
    });
    shipmentPage = 1;
    renderShipmentList();
  });

  el("chk-select-all")?.addEventListener("change", (e) => {
    const checked = e.target.checked;
    document.querySelectorAll(".shp-chk").forEach((cb) => {
      cb.checked = checked;
      const id = Number(cb.dataset.id);
      if (checked) selectedIds.add(id);
      else selectedIds.delete(id);
    });
    updateBulkBar();
  });

  el("btn-batch-labels")?.addEventListener("click", () => {
    if (!selectedIds.size) return;
    window.open(`/labels.html?ids=${[...selectedIds].join(",")}`, "_blank");
  });

  el("btn-batch-delete")?.addEventListener("click", async () => {
    if (!selectedIds.size) return;
    if (!(await confirmDialog("Eliminar envíos", `Eliminar definitivamente ${selectedIds.size} envío(s)?`, { okText: "Eliminar" }))) return;
    try {
      await api("/api/shipments/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [...selectedIds] })
      });
      selectedIds.clear();
      await refreshShipments();
      showToast("Envíos eliminados");
    } catch (err) {
      showToast(err.message);
    }
  });

  // Archive CSV
  el("btn-archive-export-csv")?.addEventListener("click", () => {
    const params = new URLSearchParams({ archived: "1" });
    if (selectedIds.size) params.set("ids", [...selectedIds].join(","));
    window.location.href = `/api/shipments/export/csv?${params}`;
  });
  el("btn-archive-import-csv")?.addEventListener("click", () => el("file-import-hist")?.click());
  el("file-import-hist")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const csv = await f.text();
      const res = await api("/api/shipments/import/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv })
      });
      await refreshShipments();
      showToast(`Importados: ${res.inserted} · Saltados: ${res.skipped}`);
    } catch (err) {
      showToast(err.message);
    } finally {
      e.target.value = "";
    }
  });

  // New / Edit Shipment Modal
  el("btnNew")?.addEventListener("click", () => openShipmentModal("new"));
  el("btn-empty-new")?.addEventListener("click", () => openShipmentModal("new"));
  el("btn-close-shipment-modal")?.addEventListener("click", closeShipmentModal);
  el("btn-cancel-shipment")?.addEventListener("click", closeShipmentModal);
  el("selTipo")?.addEventListener("change", () => {
    syncModalForTipo(false);
  });
  el("btn-toggle-dest-panel")?.addEventListener("click", () => {
    const body = el("dest-panel-body");
    const arrow = el("dest-panel-arrow");
    if (!body) return;
    const isHidden = body.classList.toggle("hidden");
    if (arrow) arrow.style.transform = isHidden ? "" : "rotate(90deg)";
  });

  el("shipment-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    el("form-msg").textContent = "";
    const id = el("form-shipment-id").value;
    const unidades = Math.max(1, parseInt(el("form-packages").value, 10) || 1);
    const has_batteries = el("chkHasBatteries").checked ? 1 : 0;
    let battery_bultos = 0;

    if (has_batteries) {
      if (unidades === 1) battery_bultos = 1;
      else {
        const count = await askBatteryBultos(unidades);
        if (count === null) return;
        battery_bultos = count;
      }
    }

    const tipo = el("selTipo").value;
    const tipoKey = normalizeTipo(tipo);
    const isRet = tipoKey === "recollida";
    const isWithRet = tipoKey === "envio_con_recollida";
    const co = companySettings.company || {};
    const solicitante = el("form-solicitante")?.value.trim() || ((currentUser?.full_name && currentUser.full_name.trim()) ? currentUser.full_name.trim() : (currentUser?.username || "Sistema"));

    const dest_empresa = el("form-dest-empresa")?.value.trim() || "";
    const dest_contacto = el("form-dest-contacto")?.value.trim() || "";
    const dest_destino = el("form-dest-destino")?.value.trim() || "";
    const dest_telefono = el("form-dest-telefono")?.value.trim() || "";
    const dest_mail = el("form-dest-mail")?.value.trim() || "";
    const dest_direccion = el("form-dest-direccion")?.value.trim() || "";

    const orixe_empresa = el("form-orixe-empresa")?.value.trim() || "";
    const orixe_contacto = el("form-orixe-contacto")?.value.trim() || "";
    const orixe_destino = el("form-orixe-destino")?.value.trim() || "";
    const orixe_telefono = el("form-orixe-telefono")?.value.trim() || "";
    const orixe_mail = el("form-orixe-email")?.value.trim() || "";
    const orixe_direccion = el("form-orixe-direccion")?.value.trim() || "";

    const payload = {
      curier: el("selCurier").value,
      tipo,
      id_envio: el("form-tracking").value.trim() || "Pdt. Expedición",
      cod_recollida: el("form-cod-recollida").value.trim(),
      id_retorno: el("form-id-retorno").value.trim(),
      estado: el("selEstado").value,
      data_estimada_entrega: el("form-eta").value,
      unidades,
      has_batteries,
      battery_bultos,
      solicitante,
      empresa: isRet ? (dest_empresa || co.name || orixe_empresa) : el("selEmpresa").value,
      user_destino: isRet ? (dest_contacto || dest_empresa || co.name || "Recepción") : el("form-recipient").value.trim(),
      orixe: isRet
        ? [orixe_empresa, orixe_direccion, orixe_destino, orixe_contacto, orixe_telefono].filter(Boolean).join(" · ")
        : el("form-origin").value.trim(),
      telefono: isRet ? (dest_telefono || co.phone || "") : el("form-phone").value.trim(),
      mail: isRet ? (dest_mail || co.email || "") : el("form-email").value.trim(),
      destino: isRet ? (dest_destino || co.city || "") : el("form-destino").value.trim(),
      direccion: isRet ? (dest_direccion || co.address || "") : el("form-address").value.trim(),
      descricion: el("form-notes").value.trim(),
      orixe_empresa: isRet ? orixe_empresa : "",
      orixe_contacto: isRet ? orixe_contacto : "",
      orixe_destino: isRet ? orixe_destino : "",
      orixe_telefono: isRet ? orixe_telefono : "",
      orixe_mail: isRet ? orixe_mail : "",
      orixe_direccion: isRet ? orixe_direccion : "",
      dest_empresa: (isRet || isWithRet) ? dest_empresa : "",
      dest_contacto: (isRet || isWithRet) ? dest_contacto : "",
      dest_destino: (isRet || isWithRet) ? dest_destino : "",
      dest_telefono: (isRet || isWithRet) ? dest_telefono : "",
      dest_mail: (isRet || isWithRet) ? dest_mail : "",
      dest_direccion: (isRet || isWithRet) ? dest_direccion : ""
    };

    try {
      const res = await api(id ? `/api/shipments/${id}` : "/api/shipments", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      closeShipmentModal();
      if (!id && res.id) selectedShipmentId = res.id;
      await refreshShipments();
      showToast(id ? "Envío actualizado" : "Novo envío rexistrado");
    } catch (err) {
      el("form-msg").textContent = err.message;
    }
  });

  // Detail Actions
  el("btn-actions-dropdown")?.addEventListener("click", (e) => {
    e.stopPropagation();
    el("actions-dropdown-menu")?.classList.toggle("hidden");
  });

  el("prop-tracking")?.addEventListener("click", () => {
    const s = findShipmentById(selectedShipmentId);
    if (s) openTrackingForShipment(s);
  });

  el("act-track-external")?.addEventListener("click", () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    const s = findShipmentById(selectedShipmentId);
    if (s) openTrackingForShipment(s);
  });

  el("act-sync-nacex")?.addEventListener("click", async () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    try {
      const r = await api(`/api/shipments/${s.id}/sync-nacex`);
      if (r.updated) {
        await refreshShipments();
        showToast(`Estado sincronizado: ${r.newState}`);
      } else {
        showToast(r.msg || `Estado actual: ${r.state}`);
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  el("act-email")?.addEventListener("click", () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    dispatchShipmentEmail(findShipmentById(selectedShipmentId));
  });

  el("act-labels")?.addEventListener("click", () => {
    if (!selectedShipmentId) return;
    window.open(`/labels.html?ids=${selectedShipmentId}`, "_blank");
  });

  el("btn-clone-shipment")?.addEventListener("click", () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    openShipmentModal("new", {
      tipo: s.tipo,
      orixe: s.orixe,
      empresa: s.empresa,
      user_destino: s.user_destino,
      telefono: s.telefono,
      mail: s.mail,
      destino: s.destino,
      direccion: s.direccion,
      orixe_empresa: s.orixe_empresa,
      orixe_contacto: s.orixe_contacto,
      orixe_destino: s.orixe_destino,
      orixe_telefono: s.orixe_telefono,
      orixe_mail: s.orixe_mail,
      orixe_direccion: s.orixe_direccion,
      dest_empresa: s.dest_empresa,
      dest_contacto: s.dest_contacto,
      dest_destino: s.dest_destino,
      dest_telefono: s.dest_telefono,
      dest_mail: s.dest_mail,
      dest_direccion: s.dest_direccion
    });
  });

  el("btn-edit-shipment")?.addEventListener("click", () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    const s = findShipmentById(selectedShipmentId);
    if (s) openShipmentModal("edit", s);
  });

  el("detail-status-select")?.addEventListener("change", async (e) => {
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    const estado = e.target.value;
    try {
      const res = await api(`/api/shipments/${s.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado })
      });
      await refreshShipments();
      showToast(res.archived ? `Estado ${estado} (arquivado)` : `Estado actualizado: ${estado}`);
    } catch (err) {
      showToast(err.message);
    }
  });

  const closeCompleteReturn = () => {
    const m = el("modal-complete-return");
    if (!m) return;
    m.classList.add("hidden");
    m.classList.remove("flex");
  };
  el("btn-close-complete-return")?.addEventListener("click", closeCompleteReturn);
  el("btn-cancel-complete-return")?.addEventListener("click", closeCompleteReturn);

  async function submitReturnStep(step) {
    const m = el("modal-complete-return");
    const id = Number(m?.dataset.shipmentId || selectedShipmentId);
    if (!id) return;
    try {
      const r = await api(`/api/shipments/${id}/complete-step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step })
      });
      closeCompleteReturn();
      await refreshShipments();
      const legLabel = step === "envio" ? "Envío" : "Retorno";
      showToast(r.archived
        ? `${legLabel} completado · Envío #${id} completado e arquivado`
        : `${legLabel} marcado como completado (pendente o outro tramo para arquivar)`);
    } catch (err) {
      showToast(err.message);
    }
  }
  el("btn-complete-step-envio")?.addEventListener("click", () => submitReturnStep("envio"));
  el("btn-complete-step-retorno")?.addEventListener("click", () => submitReturnStep("retorno"));

  el("btn-complete-shipment")?.addEventListener("click", async () => {
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    if (normalizeTipo(s.tipo) === "envio_con_recollida") {
      openCompleteReturnModal(s);
      return;
    }
    if (!(await confirmDialog("Completar envío", `Confirmas que o envío #${s.id} (${s.empresa}) foi entregado e arquivarase?`, { okText: "Completar" }))) return;
    try {
      await api(`/api/shipments/${s.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: "Entregado" })
      }).catch(() => {});
      await api(`/api/shipments/${s.id}/archive`, { method: "POST" });
      await refreshShipments();
      showToast(`Envío #${s.id} completado e arquivado`);
    } catch (err) {
      showToast(err.message);
    }
  });

  el("btn-restore-shipment")?.addEventListener("click", async () => {
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    try {
      await api(`/api/shipments/${s.id}/restore`, { method: "POST" });
      await refreshShipments();
      showToast(`Envío #${s.id} restaurado a activos`);
    } catch (err) {
      showToast(err.message);
    }
  });

  el("btn-delete-shipment")?.addEventListener("click", async () => {
    el("actions-dropdown-menu")?.classList.add("hidden");
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    if (!(await confirmDialog("Eliminar envío", `Eliminar definitivamente o envío #${s.id}?`, { okText: "Eliminar" }))) return;
    try {
      await api(`/api/shipments/${s.id}`, { method: "DELETE" });
      await refreshShipments();
      showToast(`Envío #${s.id} eliminado`);
    } catch (err) {
      showToast(err.message);
    }
  });

  el("btn-copy-tracking")?.addEventListener("click", async () => {
    const s = findShipmentById(selectedShipmentId);
    if (!s) return;
    const code = s.id_envio || `#${s.id}`;
    try {
      await navigator.clipboard.writeText(code);
      showToast(`Código ${code} copiado`);
    } catch {}
  });

  // Activity Panel
  el("btn-toggle-activity")?.addEventListener("click", () => {
    activityPanelOpen = !activityPanelOpen;
    el("activity-sidepanel")?.classList.toggle("hidden", !activityPanelOpen);
  });
  el("btn-close-activity")?.addEventListener("click", () => {
    activityPanelOpen = false;
    el("activity-sidepanel")?.classList.add("hidden");
  });
  el("tab-btn-comments")?.addEventListener("click", () => {
    currentActivityTab = "comments";
    el("tab-btn-comments").classList.add("obs-btn-primary");
    el("tab-btn-history").classList.remove("obs-btn-primary");
    el("activity-comments-pane").classList.remove("hidden");
    el("activity-history-pane").classList.add("hidden");
  });
  el("tab-btn-history")?.addEventListener("click", () => {
    currentActivityTab = "history";
    el("tab-btn-history").classList.add("obs-btn-primary");
    el("tab-btn-comments").classList.remove("obs-btn-primary");
    el("activity-history-pane").classList.remove("hidden");
    el("activity-comments-pane").classList.add("hidden");
  });

  el("comment-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!selectedShipmentId) return;
    const input = el("new-comment-input");
    const text = input.value.trim();
    if (!text) return;
    try {
      await api(`/api/shipments/${selectedShipmentId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text })
      });
      input.value = "";
      await loadActivity(selectedShipmentId);
    } catch (err) {
      showToast(err.message);
    }
  });

  // Contacts (Address Book)
  el("contact-search")?.addEventListener("input", () => { contactsPage = 1; renderContacts(); });
  el("contact-sort")?.addEventListener("change", (e) => { contactSortField = e.target.value; contactsPage = 1; renderContacts(); });
  el("btn-contact-dir")?.addEventListener("click", () => {
    contactSortAsc = !contactSortAsc;
    el("btn-contact-dir").textContent = contactSortAsc ? "ASC" : "DESC";
    renderContacts();
  });
  el("btn-new-contact")?.addEventListener("click", () => openContactModal());
  el("btn-close-contact-modal")?.addEventListener("click", closeContactModal);
  el("btn-cancel-contact")?.addEventListener("click", closeContactModal);
  el("contact-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = el("contact-id").value;
    const payload = {
      empresa: el("contact-company").value.trim(),
      direccion: el("contact-address").value.trim(),
      delegado: el("contact-delegado").value.trim(),
      poboacion: el("contact-poboacion").value.trim(),
      telefono: el("contact-phone").value.trim(),
      mobil: el("contact-mobil").value.trim(),
      notas: el("contact-notas").value.trim()
    };
    try {
      await api(id ? `/api/addressbook/${id}` : "/api/addressbook", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      closeContactModal();
      await refreshAddressBook();
      showToast(id ? "Dirección actualizada" : "Dirección engadida");
    } catch (err) {
      showToast(err.message);
    }
  });

  el("btn-contacts-export")?.addEventListener("click", () => {
    window.location.href = "/api/addressbook/export/csv";
  });
  el("btn-contacts-import")?.addEventListener("click", () => el("file-import-contacts")?.click());
  el("file-import-contacts")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const csv = await f.text();
      const res = await api("/api/addressbook/import/csv", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv })
      });
      await refreshAddressBook();
      showToast(`Importados: ${res.inserted}${res.skipped ? ` · omitidos: ${res.skipped}` : ""}`);
    } catch (err) {
      showToast(err.message);
    } finally {
      e.target.value = "";
    }
  });

  el("btn-close-cd")?.addEventListener("click", () => {
    el("modal-contact-detail")?.classList.add("hidden");
    el("modal-contact-detail")?.classList.remove("flex");
  });
  el("cd-btn-use")?.addEventListener("click", () => {
    el("modal-contact-detail")?.classList.add("hidden");
    el("modal-contact-detail")?.classList.remove("flex");
    if (currentContactDetail) useContactForShipment(currentContactDetail.id);
  });
  el("cd-btn-edit")?.addEventListener("click", () => {
    el("modal-contact-detail")?.classList.add("hidden");
    el("modal-contact-detail")?.classList.remove("flex");
    if (currentContactDetail) openContactModal(currentContactDetail.id);
  });
  el("cd-btn-delete")?.addEventListener("click", () => {
    if (currentContactDetail) deleteContact(currentContactDetail.id);
  });

  // Reports
  ["rep-date-from", "rep-date-to", "rep-status", "rep-carrier"].forEach((id) => {
    el(id)?.addEventListener("change", renderReports);
  });
  el("btn-export-report-csv")?.addEventListener("click", exportReportCSV);
  el("btn-print-report-pdf")?.addEventListener("click", printReportPDF);

  const closeAnn = () => {
    const m = el("modal-announcement");
    if (!m) return;
    m.classList.add("hidden");
    m.classList.remove("flex");
  };
  el("btn-close-ann-modal")?.addEventListener("click", closeAnn);
  el("btn-ack-ann-modal")?.addEventListener("click", closeAnn);

  const closeEmailPreview = () => {
    const m = el("modal-email-preview");
    if (!m) return;
    m.classList.add("hidden");
    m.classList.remove("flex");
  };
  el("btn-close-email-preview")?.addEventListener("click", closeEmailPreview);
  el("btn-cancel-email-preview")?.addEventListener("click", closeEmailPreview);

  el("btn-email-copy-html")?.addEventListener("click", async () => {
    if (!pendingEmailDraft) return;
    try {
      const mode = await copyRichEmailToClipboard(pendingEmailDraft.htmlBody, pendingEmailDraft.plainBody);
      showToast(mode === "rich"
        ? "Táboa e formato copiados! Pega no teu correo con Ctrl+V"
        : "Texto copiado ao portapapeis");
    } catch {
      showToast("Non se puido copiar o correo");
    }
  });

  el("btn-email-download-eml")?.addEventListener("click", () => {
    if (!pendingEmailDraft) return;
    downloadEmlDraft(pendingEmailDraft);
    showToast("Borrador .eml (HTML) descargado");
    closeEmailPreview();
  });

  el("btn-email-open-plain")?.addEventListener("click", () => {
    if (!pendingEmailDraft) return;
    const { to, cc, subject, plainBody } = pendingEmailDraft;
    closeEmailPreview();
    location.href = buildSafeMailtoHref({ to, cc, subject, body: plainBody });
  });

  window.addEventListener("hashchange", processHash);
}

function updateHeaderUserDisplay(user) {
  const displayName = (user?.full_name && user.full_name.trim()) ? user.full_name.trim() : (user?.username || "Usuario");
  if (el("header-local-user")) el("header-local-user").textContent = displayName;
  if (el("header-user-avatar")) el("header-user-avatar").textContent = displayName.charAt(0).toUpperCase();
  if (el("menu-user-name")) el("menu-user-name").textContent = displayName;
  if (el("menu-user-role")) el("menu-user-role").textContent = user?.role === "admin" ? "Administrador" : "Usuario";
  if (el("comment-author-preview")) el("comment-author-preview").textContent = displayName;
}

function showAnnouncementModal(ann, isPreview = false) {
  const modal = el("modal-announcement");
  if (!modal || !ann) return;
  if (el("ann-modal-title")) el("ann-modal-title").textContent = ann.title || "Aviso";
  if (el("ann-modal-meta")) {
    if (isPreview) {
      el("ann-modal-meta").textContent = "Vista previa";
    } else {
      const dt = ann.publishedAt ? isoToDMY(ann.publishedAt) : "";
      el("ann-modal-meta").textContent = [ann.publishedBy, dt].filter(Boolean).join(" · ");
    }
  }
  if (el("ann-modal-body")) el("ann-modal-body").innerHTML = renderMarkdownSafe(ann.body || "");
  modal.dataset.annId = isPreview ? "" : String(ann.id || "");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

async function checkPendingAnnouncement() {
  try {
    const res = await api("/api/announcements/pending");
    const ann = res.announcement;
    if (!ann) return;
    let skipId = "";
    try { skipId = sessionStorage.getItem("nexo_skip_ann_id") || ""; } catch {}
    if (skipId && String(ann.id) === skipId) return;

    showAnnouncementModal(ann, false);
    // Marcar como lido en canto se mostra para que non repita en futuros inicios/recargas
    api("/api/announcements/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: ann.id })
    }).catch(() => {});
  } catch {}
}

// Boot
document.addEventListener("DOMContentLoaded", async () => {
  applyThemeMode();
  applyAccent();

  const user = await requireAuthOrRedirect();
  if (!user) return;
  currentUser = user;

  currentBranding = await loadAndApplyBranding("Xestión de Envíos");

  if (user.theme) applyThemeMode(user.theme);
  if (user.accent_color) applyAccent(user.accent_color, user.accent_color_rgb);

  updateHeaderUserDisplay(user);

  window.nexo = { switchView };

  initDefaultReportDates();
  wireEvents();
  setupAddressBookAutocomplete();

  await Promise.all([
    loadOptionsAndCompany(),
    refreshAddressBook(),
    refreshShipments(),
    api("/api/settings/maps").then((r) => { googleMapsApiKey = r.googleMapsApiKey || ""; }).catch(() => {})
  ]);

  settingsModuleApi = initSettingsModule({
    api,
    user: currentUser,
    showToast,
    confirmDialog,
    syncPreferences,
    getBranding: () => currentBranding,
    onOptionsChanged: () => loadOptionsAndCompany(),
    onBrandingChanged: (b) => {
      currentBranding = b;
      const badgeEl = el("header-view-badge");
      if (badgeEl && !badgeEl.textContent) badgeEl.textContent = b.siteName;
    },
    onCompanyChanged: (res) => {
      if (res) companySettings = res;
      renderShipmentDetail();
    },
    onThemeChanged: () => updateMapTileTheme(),
    onMapsKeyChanged: (key) => {
      googleMapsApiKey = key || "";
      if (currentView === "map") renderDestinationsMap();
    },
    onProfileChanged: (updatedUser) => updateHeaderUserDisplay(updatedUser),
    onPreviewAnnouncement: (ann) => showAnnouncementModal(ann, true)
  });

  if (activeShipments.length > 0 && !selectedShipmentId) {
    selectedShipmentId = activeShipments[0].id;
  }

  connectSSE();
  processHash();
  if (!window.location.hash) {
    switchView("active");
  }
  checkPendingAnnouncement();

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      scheduleBackgroundRefresh();
      checkPendingAnnouncement();
    }
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      const th = localStorage.getItem("nexo_theme_v1") || "dark";
      if (th === "auto" || th === "system") {
        applyThemeMode(th);
        updateMapTileTheme();
      }
    });
  }
});
