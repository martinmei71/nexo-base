import { requireAuthOrRedirect } from "/auth.js";
import { loadAndApplyBranding, applyEmailTemplateVars, markdownToPlainText, buildShipmentEmailSummary, buildShipmentEmailHTML, copyRichEmailToClipboard, buildSafeMailtoHref, downloadEmlDraft } from "/branding.js";

function el(id) {
  return document.getElementById(id);
}

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isoToDMY(isoDate) {
  if (!isoDate) return "";
  const m = String(isoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return String(isoDate);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

function showToast(msg) {
  const c = el("toastContainer");
  if (!c) return;
  c.textContent = msg;
  c.classList.remove("hidden");
  clearTimeout(c._timer);
  c._timer = setTimeout(() => c.classList.add("hidden"), 2800);
}

function shortCode(addr, fb) {
  const clean = String(addr || "").replace(/[0-9]/g, " ").trim();
  const parts = clean.split(/[\s,.-]+/).filter((w) => w.length >= 3);
  const city = parts.length ? parts[parts.length - 1] : fb;
  return city
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .slice(0, 3)
    .toUpperCase()
    .padEnd(3, "X");
}

function barcodeSVG(seedText) {
  const seed = seedText || "NEXO0000";
  let x = 0;
  const rects = [];
  for (let i = 0; i < seed.length * 3; i++) {
    const c = seed.charCodeAt(i % seed.length);
    const w = ((c + i) % 3) + 1;
    if (i % 2 === 0) {
      rects.push(`<rect x="${x}" y="0" width="${w}" height="28" fill="#0f172a"/>`);
    }
    x += w + 1;
  }
  return `<svg width="${Math.min(165, x)}" height="28" viewBox="0 0 ${x} 28" preserveAspectRatio="none">${rects.join("")}</svg>`;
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
  if (k === "recollida") return "Recollida / Retorno";
  return tipo || "Envío";
}

function applyTemplate(tpl, sh, co) {
  return applyEmailTemplateVars(tpl, sh, co, __branding.siteName);
}

function shipmentBlock(sh, co = {}) {
  return buildShipmentEmailSummary(sh, co);
}

function buildTagHTML(sh, current, total, co, branding) {
  const tipoKey = normalizeTipo(sh.tipo);
  const isRet = tipoKey === "recollida";
  const isWithRet = tipoKey === "envio_con_recollida";

  const coAddr = [co.address, co.city].filter(Boolean).join(", ");
  const shAddr = [sh.direccion, sh.destino].filter(Boolean).join(", ");
  const retOrigAddr = [sh.orixe_direccion, sh.orixe_destino].filter(Boolean).join(", ") || sh.orixe || shAddr || "Orixe";
  const fromName = isRet ? (sh.orixe_empresa || (sh.orixe ? sh.orixe.split(" · ")[0] : "") || sh.empresa || "Orixe") : (sh.orixe || co.name || branding.siteName);
  const fromAddr = isRet ? retOrigAddr : (sh.orixe || coAddr || "Orixe");
  const toName = isRet ? (sh.dest_empresa || co.name || sh.empresa || branding.siteName) : (sh.empresa || "Destinatario");
  const toContact = isRet ? (sh.dest_contacto || sh.user_destino || co.name || "Recepción Devolucións") : (sh.user_destino || "—");
  const toAddr = isRet ? ([sh.dest_direccion || co.address, sh.dest_destino || co.city].filter(Boolean).join(", ") || coAddr || shAddr || "Destino") : (shAddr || "—");
  const toPhone = isRet ? (sh.dest_telefono || co.phone || sh.telefono || "—") : (sh.telefono || "—");
  const trk = sh.id_envio || `#${sh.id}`;
  const dt = isoToDMY(sh.data_solicitude || sh.created_at);
  const hasBatteryBadge = Boolean(sh.has_batteries && current <= (Number(sh.battery_bultos) || Number(sh.unidades) || 1));

  return `
    <div class="dispatch-tag">
      <div>
        <div class="tag-header-bar">
          <div class="flex items-center gap-2 min-w-0">
            ${branding.logoUrl ? `<img src="${esc(branding.logoUrl)}" alt="${esc(branding.siteName)}" style="height:20px;max-width:90px;object-fit:contain;background:#fff;padding:1px 4px;border-radius:3px;">` : ""}
            <span class="font-mono font-extrabold text-base tracking-wider truncate">${esc(sh.curier || branding.siteName)}</span>
            <span class="font-mono text-xs px-2 py-0.5 rounded bg-white/20">#${esc(sh.id)}</span>
          </div>
          <div class="font-mono text-xs shrink-0">BULTO <strong class="text-sm ml-1">${current} / ${total}</strong></div>
        </div>
        ${(isRet || isWithRet)
          ? `<div class="tag-return-banner ${isRet ? "bg-slate-900 text-white" : "bg-amber-200 text-slate-900"}">
              ${isRet ? "RETORNOS — DEVOLUCIÓN EN ORIXE" : "EXPEDICIÓN CON RETORNO"}
            </div>`
          : ""}
        <div class="px-4 py-3 grid grid-cols-11 items-center border-b border-slate-300 bg-slate-50">
          <div class="col-span-5">
            <div class="text-[10px] font-mono uppercase text-slate-500">ORIXE</div>
            <div class="font-mono font-extrabold text-2xl leading-none mt-0.5">${shortCode(fromAddr, "ORX")}</div>
            <div class="text-[11px] font-bold truncate mt-1">${esc(fromName)}</div>
          </div>
          <div class="col-span-1 flex justify-center font-bold text-lg">→</div>
          <div class="col-span-5 text-right">
            <div class="text-[10px] font-mono uppercase text-slate-500">DESTINO</div>
            <div class="font-mono font-extrabold text-2xl leading-none mt-0.5">${shortCode(toAddr, "DST")}</div>
            <div class="text-[11px] font-bold truncate mt-1">${esc(toName)}</div>
          </div>
        </div>
        <div class="px-4 py-3 space-y-1">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-[10px] font-mono uppercase text-slate-500">DESTINATARIO</span>
            <span class="text-[11px] font-mono text-slate-700">TEL: ${esc(toPhone)}</span>
          </div>
          <div class="font-extrabold text-base leading-snug">${esc(toName)}</div>
          <div class="text-xs font-semibold text-slate-700">${esc(toContact)}</div>
          <div class="text-xs text-slate-800 pt-0.5 leading-relaxed">${esc(toAddr)}</div>
          ${(sh.cod_recollida || sh.id_retorno)
            ? `<div class="pt-1.5 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700">
                ${sh.cod_recollida ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300">REC: ${esc(sh.cod_recollida)}</span>` : ""}
                ${sh.id_retorno ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300">RET: ${esc(sh.id_retorno)}</span>` : ""}
              </div>`
            : ""}
          ${sh.descricion
            ? `<div class="mt-2 p-2 rounded bg-slate-50 border border-slate-300">
                <div class="text-[9px] font-mono uppercase text-slate-500 font-bold">OBSERVACIÓNS</div>
                <div class="text-[11px] text-slate-800 leading-snug whitespace-pre-line">${esc(sh.descricion)}</div>
              </div>`
            : ""}
        </div>
      </div>
      <div>
        ${hasBatteryBadge
          ? `<div class="px-4 pb-2 flex items-center justify-between gap-2">
              <span class="text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded bg-amber-100 border border-amber-400 text-amber-900">BATERÍAS DE LITIO · ADR UN3481</span>
              <img src="/img/ADR_UN3481.png" class="battery-adr-badge" alt="ADR UN3481">
            </div>`
          : ""}
        <div class="dispatch-perforation">
          <div>
            <div class="text-[9px] font-mono uppercase text-slate-500">CÓDIGO EXPEDICIÓN</div>
            <div class="font-mono font-bold text-xs tracking-wider">${esc(trk)}</div>
            <div class="text-[10px] font-mono text-slate-500 mt-0.5">${esc(dt)} · ${esc(branding.siteName)}</div>
          </div>
          <div class="flex flex-col items-end">
            ${barcodeSVG(`${trk}-${current}`)}
            <span class="font-mono text-[9px] tracking-widest mt-0.5">#${esc(sh.id)}-${String(current).padStart(2, "0")}</span>
          </div>
        </div>
      </div>
    </div>`;
}

let __shipments = [];
let __company = {};
let __branding = { siteName: "Nexo", logoUrl: null, faviconUrl: null };
let __tpl = "";
let __tpls = null;

function renderLabels() {
  const fmt = el("fmtSelect")?.value || "a4-landscape";
  const styleTag = el("page-orientation-style");
  const root = el("labelsRoot");
  if (!root) return;

  const tags = [];
  for (const sh of __shipments) {
    const count = Math.max(1, Number(sh.unidades) || 1);
    for (let i = 1; i <= count; i++) {
      tags.push(buildTagHTML(sh, i, count, __company, __branding));
    }
  }

  if (tags.length === 0) {
    root.innerHTML = `<div class="p-8 text-sm text-zinc-400">Non hai etiquetas para mostrar.</div>`;
    return;
  }

  if (fmt === "a4-landscape") {
    if (styleTag) styleTag.textContent = "@page { size: A4 landscape; margin: 0; }";
    let html = "";
    for (let i = 0; i < tags.length; i += 2) {
      html += `<div class="a4-preview-sheet">
        <div class="h-full">${tags[i]}</div>
        <div class="h-full">${tags[i + 1] || '<div class="h-full border-2 border-dashed border-slate-200 rounded-lg flex items-center justify-center text-xs font-mono text-slate-400">ESPAZO LIBRE</div>'}</div>
      </div>`;
    }
    root.innerHTML = html;
  } else {
    if (styleTag) styleTag.textContent = "@page { size: 100mm 150mm; margin: 0; }";
    root.innerHTML = tags.map((t) => `<div class="thermal-preview-sheet">${t}</div>`).join("");
  }
}

async function getEmailData() {
  if (!__shipments.length) return null;
  if (__tpl === "") {
    try {
      __tpl = (await (await fetch("/api/settings/email_template")).json()).template || "";
    } catch {}
  }
  if (__tpls === null) {
    try {
      __tpls = (await (await fetch("/api/settings/email_templates")).json()).templates || null;
    } catch {}
  }

  const list = __shipments;
  const selectedTpl = (__tpls && __tpls.default) || __tpl || "";

  let introPlain = list.length === 1 ? markdownToPlainText(applyTemplate(selectedTpl, list[0], __company)) : markdownToPlainText(selectedTpl || "");
  let body = introPlain ? `${introPlain}\n\n` : "";
  body += list.map((s) => shipmentBlock(s, __company)).join("\n\n---\n\n");

  const html = list
    .map((s, idx) => buildShipmentEmailHTML(s, __company, (idx === 0 || list.length === 1) ? selectedTpl : "", __branding.siteName))
    .join('<hr style="border:none;border-top:2px solid #e2e8f0;margin:20px 0;" />');

  const single = list.length === 1 ? list[0] : null;
  const toRaw = single ? (normalizeTipo(single.tipo) === "recollida" ? (single.orixe_mail || single.mail) : single.mail) : "";
  const to = toRaw && toRaw.includes("@") ? toRaw : "";
  const ccMail = single?.dest_mail || __company.email || "";
  const cc = (ccMail && ccMail !== to) ? ccMail : "";
  const subject = list.length === 1
    ? `[${list[0].curier || "Envío"}] ${displayTipo(list[0].tipo)} - ${list[0].id_envio || "#" + list[0].id}`
    : `Etiquetas (${list.length})`;
  const filename = single
    ? `correo-${String(single.id_envio && !String(single.id_envio).toLowerCase().startsWith("pdt.") ? single.id_envio : `envio-${single.id}`).replace(/[^a-zA-Z0-9_-]+/g, "-")}.eml`
    : `correos-lote-${list.length}.eml`;

  return { to, cc, subject, body, html, filename };
}

document.addEventListener("DOMContentLoaded", async () => {
  const user = await requireAuthOrRedirect();
  if (!user) return;

  __branding = await loadAndApplyBranding("Etiquetas PDF");

  const companyRes = await fetch("/api/settings/company").then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  __company = companyRes.company || {};

  const qs = new URLSearchParams(location.search);
  const ids = (qs.get("ids") || "").split(",").map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (!ids.length) {
    el("labelsRoot").innerHTML = `<div class="p-8 text-sm text-zinc-400">Non hai envíos seleccionados.</div>`;
    return;
  }

  for (const id of ids) {
    try {
      const r = await fetch(`/api/shipments/${id}`);
      if (r.ok) __shipments.push(await r.json());
    } catch (e) {
      console.error(e);
    }
  }

  const totalTags = __shipments.reduce((acc, s) => acc + Math.max(1, Number(s.unidades) || 1), 0);
  if (el("meta")) el("meta").textContent = `${__shipments.length} envío(s) · ${totalTags} bulto(s)`;

  renderLabels();

  el("fmtSelect")?.addEventListener("change", renderLabels);
  el("btnPrint")?.addEventListener("click", () => window.print());
  el("btnBack")?.addEventListener("click", () => {
    if (window.opener) window.close();
    else location.href = "/";
  });

  let currentDraft = null;
  const closeModal = () => {
    const m = el("modal-labels-email");
    if (!m) return;
    m.classList.add("hidden");
    m.classList.remove("flex");
  };
  el("btn-le-close")?.addEventListener("click", closeModal);
  el("btn-le-cancel")?.addEventListener("click", closeModal);

  el("btnEmail")?.addEventListener("click", async () => {
    const d = await getEmailData();
    if (!d) return;
    currentDraft = d;
    if (el("le-to")) el("le-to").textContent = d.to || "(Sen correo destinatario)";
    if (el("le-cc-wrap") && el("le-cc")) {
      el("le-cc-wrap").classList.toggle("hidden", !d.cc);
      el("le-cc").textContent = d.cc;
    }
    if (el("le-subject")) el("le-subject").textContent = d.subject;
    if (el("le-preview-canvas")) el("le-preview-canvas").innerHTML = d.html;
    const m = el("modal-labels-email");
    if (m) {
      m.classList.remove("hidden");
      m.classList.add("flex");
    }
  });

  el("btn-le-copy-html")?.addEventListener("click", async () => {
    if (!currentDraft) return;
    try {
      const mode = await copyRichEmailToClipboard(currentDraft.html, currentDraft.body);
      showToast(mode === "rich" ? "Táboa copiada! Pega con Ctrl+V" : "Texto copiado ao portapapeis");
    } catch {
      showToast("Non se puido copiar");
    }
  });

  el("btn-le-open-plain")?.addEventListener("click", () => {
    if (!currentDraft) return;
    closeModal();
    location.href = buildSafeMailtoHref({ to: currentDraft.to, cc: currentDraft.cc, subject: currentDraft.subject, body: currentDraft.body });
  });

  el("btn-le-download-eml")?.addEventListener("click", () => {
    if (!currentDraft) return;
    downloadEmlDraft({
      to: currentDraft.to,
      cc: currentDraft.cc,
      subject: currentDraft.subject,
      plainBody: currentDraft.body,
      htmlBody: currentDraft.html,
      filename: currentDraft.filename
    });
    showToast("Borrador .eml (HTML) descargado");
    closeModal();
  });
});
