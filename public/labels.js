import { requireAuthOrRedirect } from "/auth.js";
import { loadAndApplyBranding } from "/branding.js";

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
  const tipoKey = normalizeTipo(sh.tipo);
  const isRet = tipoKey === "recollida";
  const coAddr = [co.address, co.city].filter(Boolean).join(", ");
  const destAddr = [sh.direccion, sh.destino].filter(Boolean).join(", ");
  const map = {
    empresa: sh.empresa || "",
    id_seguimento: sh.id_envio || "",
    bultos: String(sh.unidades ?? 1),
    telefono: sh.telefono || "",
    mail: sh.mail || "",
    direccion: sh.direccion || "",
    usuario: sh.user_destino || "",
    curier: sh.curier || "",
    tipo: displayTipo(sh.tipo),
    data_solicitude: sh.data_solicitude?.slice(0, 10) || "",
    destino: sh.destino || "",
    referencia: `#${sh.id}`,
    codigo: sh.id_envio || "Pendente",
    operador: sh.curier || "",
    orixe_nome: isRet ? (sh.empresa || "") : (co.name || ""),
    orixe_direccion: isRet ? destAddr : (sh.orixe || coAddr),
    destino_nome: isRet ? (co.name || "") : (sh.empresa || ""),
    destino_contacto: isRet ? "Recepción Devolucións" : (sh.user_destino || ""),
    destino_direccion: isRet ? coAddr : destAddr,
    tramitado_por: sh.solicitante || "",
    observacions: sh.descricion || "",
    descricion: sh.descricion || ""
  };
  return String(tpl || "")
    .replace(/\{\{([a-z0-9_]+)\}\}/gi, (m, k) => map[k.toLowerCase()] ?? m)
    .replace(/\{([a-z0-9_]+)\}/gi, (m, k) => map[k.toLowerCase()] ?? m);
}

function shipmentBlock(sh) {
  const f = [
    ["Empresa", sh.empresa],
    ["ID Seguimento", sh.id_envio],
    ["ID Retorno", sh.id_retorno],
    ["Cod. Recollida", sh.cod_recollida],
    ["Destinatario", sh.user_destino],
    ["Destino", sh.destino],
    ["Dirección", sh.direccion],
    ["Tlf", sh.telefono],
    ["Mail", sh.mail],
    ["Tipo", displayTipo(sh.tipo)],
    ["Curier", sh.curier],
    ["Data", isoToDMY(sh.data_solicitude)],
    ["Bultos", sh.unidades],
    ["Observacións", sh.descricion]
  ];
  return f.filter((x) => x[1]).map((x) => `${x[0]}: ${x[1]}`).join("\n");
}

function buildTagHTML(sh, current, total, co, branding) {
  const tipoKey = normalizeTipo(sh.tipo);
  const isRet = tipoKey === "recollida";
  const isWithRet = tipoKey === "envio_con_recollida";

  const coAddr = [co.address, co.city].filter(Boolean).join(", ");
  const shAddr = [sh.direccion, sh.destino].filter(Boolean).join(", ");
  const fromName = isRet ? (sh.empresa || "Cliente") : (sh.orixe || co.name || branding.siteName);
  const fromAddr = isRet ? shAddr : (sh.orixe || coAddr || "Orixe");
  const toName = isRet ? (co.name || branding.siteName) : (sh.empresa || "Destinatario");
  const toContact = isRet ? "Recepción Devolucións" : (sh.user_destino || "—");
  const toAddr = isRet ? (coAddr || "Orixe") : (shAddr || "—");
  const toPhone = isRet ? (co.phone || "—") : (sh.telefono || "—");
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
  const types = new Set(list.map((s) => normalizeTipo(s.tipo)));
  let selectedTpl = (__tpls && __tpls.default) || __tpl || "";

  if (types.size === 1) {
    const type = [...types][0];
    if (type === "envio" && __tpls?.envio) selectedTpl = __tpls.envio;
    else if (type === "recollida" && __tpls?.recollida) selectedTpl = __tpls.recollida;
    else if (type === "envio_con_recollida" && __tpls?.envio_con_recollida) selectedTpl = __tpls.envio_con_recollida;
  }

  let body = list.length === 1 ? applyTemplate(selectedTpl, list[0], __company) : (selectedTpl || "");
  if (body) body += "\n\n";
  body += list.map(shipmentBlock).join("\n\n---\n\n");

  const to = list.length === 1 && list[0].mail && list[0].mail.includes("@") ? list[0].mail : "";
  const cc = __company.email ? `&cc=${encodeURIComponent(__company.email)}` : "";
  const subject = list.length === 1
    ? `Etiqueta ${list[0].id_envio || "#" + list[0].id} - ${list[0].user_destino}`
    : `Etiquetas (${list.length})`;

  return { to, cc, subject, body };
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

  el("btnEmail")?.addEventListener("click", async () => {
    const d = await getEmailData();
    if (!d) return;
    location.href = `mailto:${encodeURIComponent(d.to)}?subject=${encodeURIComponent(d.subject)}${d.cc}&body=${encodeURIComponent(d.body)}`;
  });

  el("btnCopyEmail")?.addEventListener("click", async () => {
    try {
      const d = await getEmailData();
      if (!d) return;
      await navigator.clipboard.writeText(d.body);
      showToast("Texto copiado ao portapapeis");
    } catch {
      showToast("Non se puido copiar o texto");
    }
  });
});
