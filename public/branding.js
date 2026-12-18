const BRANDING_CACHE_KEY = "nexo_branding_cache_v1";
const THEME_STORAGE_KEY = "nexo_theme_v1";
const ACCENT_STORAGE_KEY = "nexo_accent_v1";
const ACCENT_RGB_STORAGE_KEY = "nexo_accent_rgb_v1";

export const DEFAULT_BRANDING = {
  siteName: "Nexo",
  logoUrl: null,
  darkLogoUrl: null,
  faviconUrl: null,
  hideSiteName: false
};

export function buildDefaultFaviconHref(siteName = "Nexo") {
  const letter = String(siteName || "N").trim().charAt(0).toUpperCase() || "N";
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='#8b6cef'/><text x='50' y='54' dominant-baseline='central' text-anchor='middle' font-family='monospace' font-weight='bold' font-size='60' fill='white'>${letter}</text></svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

export function getCachedBranding() {
  try {
    const raw = localStorage.getItem(BRANDING_CACHE_KEY);
    if (raw) return { ...DEFAULT_BRANDING, ...JSON.parse(raw) };
  } catch {}
  return { ...DEFAULT_BRANDING };
}

export function applyBrandingToDOM(branding, pageSuffix = "") {
  const b = { ...DEFAULT_BRANDING, ...(branding || {}) };
  try {
    localStorage.setItem(BRANDING_CACHE_KEY, JSON.stringify(b));
  } catch {}

  const titleSuffix = pageSuffix || document.body?.dataset?.titleSuffix || "";
  document.title = titleSuffix ? `${b.siteName} — ${titleSuffix}` : b.siteName;

  document.querySelectorAll("[data-brand-name]").forEach((el) => {
    el.textContent = b.siteName;
  });

  document.querySelectorAll("[data-brand-name-nav]").forEach((el) => {
    el.textContent = b.siteName;
    el.classList.toggle("hidden", Boolean(b.hideSiteName));
  });

  const isDark = document.documentElement.classList.contains("dark");
  const effectiveLogo = (isDark && b.darkLogoUrl) ? b.darkLogoUrl : b.logoUrl;

  document.querySelectorAll("[data-brand-logo-slot]").forEach((slot) => {
    const letter = String(b.siteName || "N").trim().charAt(0).toUpperCase() || "N";
    if (effectiveLogo) {
      slot.innerHTML = `<img src="${effectiveLogo}" alt="${b.siteName}" class="brand-logo-img" style="height:24px;max-width:140px;width:auto;object-fit:contain;display:block;border-radius:4px;" />`;
      slot.classList.remove("w-6", "h-6", "w-8", "h-8", "rounded-md", "rounded-lg", "font-mono", "font-bold", "text-xs", "text-sm", "text-white");
      slot.style.background = "transparent";
    } else {
      slot.textContent = letter;
      slot.style.background = "var(--accent, #8b6cef)";
      slot.classList.add("w-6", "h-6", "rounded-md", "flex", "items-center", "justify-center", "font-mono", "font-bold", "text-xs", "text-white");
    }
  });

  let link = document.querySelector("link[rel*='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }
  link.href = b.faviconUrl || buildDefaultFaviconHref(b.siteName);
  return b;
}

export async function loadAndApplyBranding(pageSuffix = "") {
  const cached = applyBrandingToDOM(getCachedBranding(), pageSuffix);
  try {
    const res = await fetch("/api/branding", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const fresh = await res.json();
      return applyBrandingToDOM(fresh, pageSuffix);
    }
  } catch {}
  return cached;
}

export function applyThemeMode(mode) {
  const theme = mode || localStorage.getItem(THEME_STORAGE_KEY) || localStorage.getItem("holotracking_theme") || "dark";
  localStorage.setItem(THEME_STORAGE_KEY, theme);
  localStorage.setItem("holotracking_theme", theme);

  const html = document.documentElement;
  let actual = theme;
  if (theme === "system" || theme === "auto") {
    actual = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  html.classList.toggle("dark", actual === "dark");
  html.setAttribute("data-theme", actual);
  applyBrandingToDOM(getCachedBranding());
  return actual;
}

export function hexToRgbString(hex) {
  const clean = String(hex || "").replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r)) return `${r}, ${g}, ${b}`;
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r)) return `${r}, ${g}, ${b}`;
  }
  return "139, 108, 239";
}

export function applyAccent(color, rgb) {
  const c = color || localStorage.getItem(ACCENT_STORAGE_KEY) || "#8b6cef";
  const r = rgb || localStorage.getItem(ACCENT_RGB_STORAGE_KEY) || hexToRgbString(c);
  localStorage.setItem(ACCENT_STORAGE_KEY, c);
  localStorage.setItem(ACCENT_RGB_STORAGE_KEY, r);
  const root = document.documentElement;
  root.style.setProperty("--accent", c);
  root.style.setProperty("--accent-hover", c);
  root.style.setProperty("--accent-soft", `rgba(${r}, 0.14)`);
  root.style.setProperty("--accent-rgb", r);
}

/**
 * Renderiza Markdown simple a HTML seguro (sen permitir etiquetas HTML arbitrarias).
 */
export function renderMarkdownSafe(md) {
  const esc = (str) => String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const formatInline = (line) => {
    let out = esc(line);
    out = out.replace(/`([^`]+)`/g, '<code class="px-1.5 py-0.5 rounded font-mono text-[11px]" style="background: var(--bg-elevated); color: var(--accent);">$1</code>');
    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="underline hover:opacity-80" style="color: var(--accent);">$1</a>');
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold" style="color: var(--text-primary);">$1</strong>');
    out = out.replace(/__([^_]+)__/g, '<strong class="font-semibold" style="color: var(--text-primary);">$1</strong>');
    out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    out = out.replace(/_([^_]+)_/g, '<em>$1</em>');
    return out;
  };

  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let codeLines = [];
  let listType = null;

  const closeList = () => {
    if (listType === "ul") out.push("</ul>");
    else if (listType === "ol") out.push("</ol>");
    listType = null;
  };

  for (const rawLine of lines) {
    if (rawLine.trim().startsWith("```")) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        out.push(`<pre class="p-3 rounded-lg border obs-border font-mono text-xs overflow-x-auto my-2" style="background: var(--bg-editor);"><code>${esc(codeLines.join("\n"))}</code></pre>`);
        inCode = false;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      closeList();
      out.push('<hr class="my-3 border-t obs-border" />');
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      closeList();
      out.push(`<h4 class="text-sm font-bold mt-3 mb-1" style="color: var(--text-primary);">${formatInline(h3[1])}</h4>`);
      continue;
    }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      closeList();
      out.push(`<h3 class="text-base font-bold mt-3.5 mb-1.5" style="color: var(--text-primary);">${formatInline(h2[1])}</h3>`);
      continue;
    }
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) {
      closeList();
      out.push(`<h2 class="text-lg font-bold mt-3.5 mb-1.5 tracking-tight" style="color: var(--text-primary);">${formatInline(h1[1])}</h2>`);
      continue;
    }
    const bq = line.match(/^>\s?(.*)$/);
    if (bq) {
      closeList();
      out.push(`<blockquote class="border-l-2 pl-3 py-0.5 my-1.5 text-xs italic" style="border-color: var(--accent); color: var(--text-secondary);">${formatInline(bq[1])}</blockquote>`);
      continue;
    }
    const ul = line.match(/^[-*+]\s+(.+)$/);
    if (ul) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        out.push('<ul class="list-disc pl-5 space-y-1 my-1.5 text-xs">');
      }
      out.push(`<li>${formatInline(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        out.push('<ol class="list-decimal pl-5 space-y-1 my-1.5 text-xs">');
      }
      out.push(`<li>${formatInline(ol[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p class="text-xs leading-relaxed my-1.5">${formatInline(line)}</p>`);
  }

  closeList();
  if (inCode) {
    out.push(`<pre class="p-3 rounded-lg border obs-border font-mono text-xs overflow-x-auto my-2" style="background: var(--bg-editor);"><code>${esc(codeLines.join("\n"))}</code></pre>`);
  }
  return out.join("");
}

/**
 * Extrae os datos normalizados de orixe, destino, retorno e variables de plantilla dun envío.
 */
export function extractShipmentParties(sh, co = {}, fallbackSiteName = "Nexo") {
  const low = String(sh.tipo || "").toLowerCase();
  const hasRetWord = low.includes("recollida") || low.includes("retorno") || low.includes("volta");
  const hasSendWord = low.includes("envío") || low.includes("envio");
  const isRecollida = hasRetWord && !hasSendWord;
  const isWithRet = hasRetWord && hasSendWord;
  const tipoLabel = isWithRet ? "Envío con Retorno" : (isRecollida ? "Recollida" : (sh.tipo || "Envío"));

  const coAddr = [co.address, co.city].filter(Boolean).join(", ");
  const destAddr = [sh.direccion, sh.destino].filter(Boolean).join(", ");
  const retOrigEmpresa = sh.orixe_empresa || (sh.orixe ? sh.orixe.split(" · ")[0] : "") || sh.empresa || "";
  const retOrigAddr = [sh.orixe_direccion, sh.orixe_destino].filter(Boolean).join(", ") || sh.orixe || destAddr || "";
  const retDestEmpresa = sh.dest_empresa || co.name || sh.empresa || "";
  const retDestContacto = sh.dest_contacto || sh.user_destino || co.name || "Recepción Devolucións";
  const retDestDir = sh.dest_direccion || co.address || sh.direccion || "";
  const retDestCity = sh.dest_destino || co.city || sh.destino || "";
  const retDestTel = sh.dest_telefono || co.phone || sh.telefono || "";
  const retDestAddr = [retDestDir, retDestCity].filter(Boolean).join(", ") || coAddr || destAddr;
  const origMail = isRecollida ? (sh.orixe_mail || "") : (co.email || "");
  const destMail = isRecollida ? (sh.dest_mail || co.email || sh.mail || "") : (sh.mail || "");
  const retDestMail = sh.dest_mail || co.email || "";

  const orixeRows = isRecollida
    ? [
        ["Empresa", retOrigEmpresa],
        ["Contacto", sh.orixe_contacto],
        ["Enderezo", retOrigAddr],
        ["Teléfono", sh.orixe_telefono],
        ["Email", origMail]
      ]
    : [
        ["Empresa / Punto", sh.orixe || co.name || coAddr],
        ["Enderezo", (coAddr && sh.orixe && co.address && !sh.orixe.includes(co.address)) ? coAddr : (!sh.orixe ? coAddr : "")],
        ["Teléfono", co.phone],
        ["Email", origMail]
      ];

  const destinoRows = isRecollida
    ? [
        ["Empresa", retDestEmpresa],
        ["Receptor", retDestContacto],
        ["Enderezo", retDestAddr],
        ["Teléfono", retDestTel],
        ["Email", destMail]
      ]
    : [
        ["Empresa", sh.empresa],
        ["Destinatario", sh.user_destino],
        ["Enderezo", sh.direccion],
        ["Localidade", sh.destino],
        ["Teléfono", sh.telefono],
        ["Email", destMail]
      ];

  const retornoRows = isWithRet
    ? [
        ["Empresa", retDestEmpresa],
        ["Receptor", retDestContacto],
        ["Enderezo", retDestAddr],
        ["Teléfono", retDestTel],
        ["Email", retDestMail]
      ]
    : [];

  const templateVars = {
    empresa: isRecollida ? retDestEmpresa : (sh.empresa || ""),
    expedicion: sh.id_envio || "",
    id_seguimento: sh.id_envio || "",
    bultos: String(sh.unidades ?? 1),
    telefono: isRecollida ? retDestTel : (sh.telefono || ""),
    mail: isRecollida ? (sh.orixe_mail || sh.mail || "") : (sh.mail || ""),
    orixe_mail: origMail,
    destino_mail: destMail,
    retorno_destino_mail: retDestMail,
    direccion: isRecollida ? retDestDir : (sh.direccion || ""),
    usuario: isRecollida ? retDestContacto : (sh.user_destino || ""),
    curier: sh.curier || "",
    tipo: tipoLabel,
    data_solicitude: (sh.data_solicitude || "").slice(0, 10),
    destino: isRecollida ? retDestCity : (sh.destino || ""),
    referencia: `#${sh.id}`,
    codigo: sh.id_envio || "Pdt. Expedición",
    operador: sh.curier || "",
    orixe_nome: isRecollida ? retOrigEmpresa : (co.name || fallbackSiteName),
    orixe_contacto: isRecollida ? (sh.orixe_contacto || "") : (co.name || ""),
    orixe_direccion: isRecollida ? retOrigAddr : (sh.orixe || coAddr),
    orixe_telefono: isRecollida ? (sh.orixe_telefono || "") : (co.phone || ""),
    destino_nome: isRecollida ? (retDestEmpresa || fallbackSiteName) : (sh.empresa || ""),
    destino_contacto: isRecollida ? retDestContacto : (sh.user_destino || ""),
    destino_direccion: isRecollida ? retDestAddr : destAddr,
    destino_telefono: isRecollida ? retDestTel : (sh.telefono || ""),
    retorno_destino_nome: retDestEmpresa,
    retorno_destino_contacto: retDestContacto,
    retorno_destino_direccion: retDestAddr,
    retorno_destino_telefono: retDestTel,
    tramitado_por: sh.solicitante || "",
    observacions: sh.descricion || "",
    descricion: sh.descricion || "",
    envio_con_retorno: isWithRet ? "Si" : "Non"
  };

  return {
    isRecollida,
    isWithRet,
    tipoLabel,
    orixeRows,
    destinoRows,
    retornoRows,
    origMail,
    destMail,
    retDestMail,
    templateVars
  };
}

export function applyEmailTemplateVars(tpl, sh, co = {}, fallbackSiteName = "Nexo") {
  const { templateVars } = extractShipmentParties(sh, co, fallbackSiteName);
  return String(tpl || "")
    .replace(/\{\{([a-z0-9_]+)\}\}/gi, (m, k) => templateVars[k.toLowerCase()] ?? m)
    .replace(/\{([a-z0-9_]+)\}/gi, (m, k) => templateVars[k.toLowerCase()] ?? m);
}

/**
 * Converte Markdown a HTML con estilos inline compatibles con clientes de correo (Gmail, Outlook, Thunderbird).
 */
export function markdownToEmailInlineHTML(md) {
  const esc = (str) => String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const inline = (line) => esc(line)
    .replace(/`([^`]+)`/g, '<code style="background:#f1f5f9;color:#0f172a;padding:1px 5px;border-radius:4px;font-family:monospace;font-size:12px;">$1</code>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, '<a href="$2" style="color:#6d28d9;text-decoration:underline;">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/_([^_]+)_/g, "<em>$1</em>");

  const lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let listType = null;
  const closeList = () => {
    if (listType === "ul") out.push("</ul>");
    else if (listType === "ol") out.push("</ol>");
    listType = null;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      closeList();
      out.push('<hr style="border:none;border-top:1px solid #e2e8f0;margin:12px 0;" />');
      continue;
    }
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) { closeList(); out.push(`<h4 style="margin:10px 0 4px;font-size:14px;font-weight:700;color:#0f172a;">${inline(h3[1])}</h4>`); continue; }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) { closeList(); out.push(`<h3 style="margin:12px 0 6px;font-size:15px;font-weight:700;color:#0f172a;">${inline(h2[1])}</h3>`); continue; }
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) { closeList(); out.push(`<h2 style="margin:12px 0 6px;font-size:17px;font-weight:700;color:#0f172a;">${inline(h1[1])}</h2>`); continue; }
    const bq = line.match(/^>\s?(.*)$/);
    if (bq) { closeList(); out.push(`<blockquote style="margin:8px 0;padding:4px 12px;border-left:3px solid #8b5cf6;color:#475569;font-style:italic;font-size:13px;">${inline(bq[1])}</blockquote>`); continue; }
    const ul = line.match(/^[-*+]\s+(.+)$/);
    if (ul) {
      if (listType !== "ul") { closeList(); listType = "ul"; out.push('<ul style="margin:6px 0 6px 20px;padding:0;font-size:13px;color:#334155;">'); }
      out.push(`<li style="margin:2px 0;">${inline(ul[1])}</li>`);
      continue;
    }
    const ol = line.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (listType !== "ol") { closeList(); listType = "ol"; out.push('<ol style="margin:6px 0 6px 20px;padding:0;font-size:13px;color:#334155;">'); }
      out.push(`<li style="margin:2px 0;">${inline(ol[1])}</li>`);
      continue;
    }
    closeList();
    out.push(`<p style="margin:0 0 8px;font-size:13px;line-height:1.5;color:#1e293b;">${inline(line)}</p>`);
  }
  closeList();
  return out.join("");
}

/**
 * Converte Markdown a texto plano limpo para clientes mailto: sen formato HTML.
 */
export function markdownToPlainText(md) {
  return String(md || "")
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

/**
 * Xera o resumo visual ordenado e limpo (compatible 100% con mailto: texto plano) con ORIXE / DESTINO.
 */
export function buildShipmentEmailSummary(sh, co = {}) {
  const { isRecollida, isWithRet, tipoLabel, orixeRows, destinoRows, retornoRows } = extractShipmentParties(sh, co);

  const section = (title, rows) => {
    const valid = rows.filter((x) => x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== "");
    if (!valid.length) return "";
    const lines = valid.map(([k, v]) => `  ${String(k).padEnd(13, " ")} : ${v}`);
    return `[ ${title} ]\n----------------------------------------\n${lines.join("\n")}`;
  };

  const parts = [];
  parts.push(section("DATOS DO DESPACHO", [
    ["Modalidade", tipoLabel],
    ["Expedición", sh.id_envio],
    ["Exp. Retorno", sh.id_retorno],
    ["Cód. Recollida", sh.cod_recollida],
    ["Transportista", sh.curier],
    ["Bultos", sh.unidades]
  ]));
  parts.push(section(isRecollida ? "ORIXE (RECOLLIDA)" : "ORIXE", orixeRows));
  parts.push(section("DESTINO", destinoRows));
  if (isWithRet) {
    parts.push(section("DESTINO DO RETORNO", retornoRows));
  }
  if (sh.descricion && String(sh.descricion).trim()) {
    parts.push(`[ OBSERVACIÓNS ]\n----------------------------------------\n  ${String(sh.descricion).trim()}`);
  }
  return parts.filter(Boolean).join("\n\n");
}

/**
 * Xera o correo completo en HTML con táboa de dúas columnas (ORIXE+Retorno | DESTINO) para pegar en Outlook/Gmail/Thunderbird.
 */
export function buildShipmentEmailHTML(sh, co = {}, introMd = "", fallbackSiteName = "Nexo") {
  const esc = (str) => String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const { isRecollida, isWithRet, tipoLabel, orixeRows, destinoRows, retornoRows } = extractShipmentParties(sh, co, fallbackSiteName);
  const introText = applyEmailTemplateVars(introMd, sh, co, fallbackSiteName);
  const introHtml = introText.trim() ? `<div style="margin-bottom:14px;">${markdownToEmailInlineHTML(introText)}</div>` : "";

  const accentColor = isRecollida ? "#db2777" : (isWithRet ? "#d97706" : "#6d28d9");
  const badgeBg = isRecollida ? "#fce7f3" : (isWithRet ? "#fef3c7" : "#ede9fe");
  const typeEmoji = isRecollida ? "🔄" : (isWithRet ? "🔁" : "📦");

  const renderRows = (rows) => rows
    .filter((x) => x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== "")
    .map(([k, v]) => `
      <tr>
        <td style="padding:4px 0;font-size:12px;color:#64748b;font-weight:600;vertical-align:top;width:96px;">${esc(k)}:</td>
        <td style="padding:4px 0;font-size:12px;color:#0f172a;vertical-align:top;">${esc(v)}</td>
      </tr>`)
    .join("");

  const dispatchMeta = [
    sh.id_envio ? `<span><strong>Expedición:</strong> <span style="font-family:monospace;">${esc(sh.id_envio)}</span></span>` : "",
    sh.id_retorno ? `<span><strong>Exp. Retorno:</strong> <span style="font-family:monospace;">${esc(sh.id_retorno)}</span></span>` : "",
    sh.cod_recollida ? `<span><strong>Cód. Recollida:</strong> <span style="font-family:monospace;">${esc(sh.cod_recollida)}</span></span>` : "",
    sh.curier ? `<span><strong>Curier:</strong> ${esc(sh.curier)}</span>` : "",
    `<span><strong>Bultos:</strong> ${esc(sh.unidades ?? 1)}</span>`
  ].filter(Boolean).join(" &nbsp;·&nbsp; ");

  const retornoBlock = isWithRet && retornoRows.some((x) => x[1])
    ? `
      <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #cbd5e1;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#b45309;margin-bottom:6px;">🔁 Destino do Retorno</div>
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
          ${renderRows(retornoRows)}
        </table>
      </div>`
    : "";

  const notesBlock = (sh.descricion && String(sh.descricion).trim())
    ? `
      <div style="margin-top:12px;padding:10px 12px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:12px;color:#78350f;">
        <div style="font-weight:700;text-transform:uppercase;font-size:11px;letter-spacing:0.04em;margin-bottom:3px;">📝 Observacións</div>
        <div style="white-space:pre-line;">${esc(String(sh.descricion).trim())}</div>
      </div>`
    : "";

  return `
    <div style="font-family:Inter,Arial,Helvetica,sans-serif;color:#0f172a;max-width:680px;">
      ${introHtml}
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-left:4px solid ${accentColor};border-radius:8px;padding:10px 14px;margin-bottom:12px;">
        <div style="margin-bottom:4px;">
          <span style="display:inline-block;background:${badgeBg};color:${accentColor};font-size:11px;font-weight:700;padding:2px 8px;border-radius:999px;text-transform:uppercase;letter-spacing:0.04em;">${typeEmoji} ${esc(tipoLabel)}</span>
          <span style="font-size:11px;color:#64748b;margin-left:6px;">Ref. #${esc(sh.id || "Nova")}</span>
        </div>
        <div style="font-size:12px;color:#334155;line-height:1.5;">${dispatchMeta}</div>
      </div>

      <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #cbd5e1;border-radius:8px;overflow:hidden;">
        <thead>
          <tr>
            <th width="50%" align="left" style="background:#f1f5f9;padding:8px 12px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#334155;border-bottom:1px solid #cbd5e1;border-right:1px solid #cbd5e1;">
              ${isRecollida ? "📍 Orixe (Recollida)" : "📍 Orixe"}${isWithRet ? " / Retorno" : ""}
            </th>
            <th width="50%" align="left" style="background:#f1f5f9;padding:8px 12px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#334155;border-bottom:1px solid #cbd5e1;">
              🎯 Destino
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td width="50%" valign="top" style="padding:10px 12px;border-right:1px solid #cbd5e1;background:#ffffff;vertical-align:top;">
              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                ${renderRows(orixeRows)}
              </table>
              ${retornoBlock}
            </td>
            <td width="50%" valign="top" style="padding:10px 12px;background:#ffffff;vertical-align:top;">
              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                ${renderRows(destinoRows)}
              </table>
            </td>
          </tr>
        </tbody>
      </table>
      ${notesBlock}
    </div>
  `.trim();
}

export async function copyRichEmailToClipboard(html, plainText) {
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      const item = new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([plainText], { type: "text/plain" })
      });
      await navigator.clipboard.write([item]);
      return "rich";
    } catch {}
  }
  await navigator.clipboard.writeText(plainText);
  return "plain";
}

/**
 * Constrúe unha URL mailto: segura mantendo o corpo redactado dentro do límite soportado por clientes e xdg-open.
 */
export function buildSafeMailtoHref({ to = "", cc = "", subject = "", body = "" }) {
  const toPart = encodeURIComponent(to || "");
  const params = [];
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`);
  if (cc) params.push(`cc=${encodeURIComponent(cc)}`);
  const base = `mailto:${toPart}${params.length ? "?" + params.join("&") : ""}`;
  if (!body) return base;

  const maxBodyLen = Math.max(400, 1900 - base.length - 6);
  let text = String(body);
  let enc = encodeURIComponent(text);
  while (enc.length > maxBodyLen && text.length > 40) {
    text = text.slice(0, Math.floor(text.length * 0.85));
    enc = encodeURIComponent(`${text}\n...`);
  }
  return `${base}${params.length ? "&" : "?"}body=${enc}`;
}

function toUtf8Base64(str) {
  const bytes = new TextEncoder().encode(String(str ?? ""));
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function wrapBase64(b64) {
  return String(b64 || "").replace(/.{1,76}/g, "$&\r\n").replace(/\r\n$/, "");
}

/**
 * Xera e descarga un borrador .eml (X-Unsent: 1) con HTML enriquecido (táboa 2 columnas) compatible con Outlook e Thunderbird.
 */
export function downloadEmlDraft({ to = "", cc = "", subject = "", plainBody = "", htmlBody = "", filename = "correo.eml" }) {
  const boundary = `----=_NexoAlt_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const encodedSub = `=?UTF-8?B?${toUtf8Base64(subject)}?=`;
  const fullHtml = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;background:#ffffff;font-family:Inter,Arial,Helvetica,sans-serif;">${htmlBody}</body></html>`;

  const headers = [
    "X-Unsent: 1",
    `Date: ${new Date().toUTCString()}`,
    ...(to ? [`To: ${to}`] : []),
    ...(cc ? [`Cc: ${cc}`] : []),
    `Subject: ${encodedSub}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`
  ];

  const eml = [
    ...headers,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(toUtf8Base64(plainBody)),
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(toUtf8Base64(fullHtml)),
    "",
    `--${boundary}--`,
    ""
  ].join("\r\n");

  const blob = new Blob([eml], { type: "message/rfc822;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".eml") ? filename : `${filename}.eml`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
