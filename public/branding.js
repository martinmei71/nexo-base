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
 * Xera o resumo visual ordenado con emojis e apartados ORIXE / DESTINO para o corpo dos correos.
 */
export function buildShipmentEmailSummary(sh, co = {}) {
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

  const section = (title, rows) => {
    const lines = rows
      .filter((x) => x[1] !== undefined && x[1] !== null && String(x[1]).trim() !== "")
      .map(([k, v]) => `• ${k}: ${v}`);
    return lines.length ? `${title}\n${lines.join("\n")}` : "";
  };

  const parts = [];
  parts.push(section("📦 DATOS DO DESPACHO", [
    ["Expedición", sh.id_envio],
    ["Expedición de Retorno", sh.id_retorno],
    ["Cód. Recollida", sh.cod_recollida],
    ["Modalidade", tipoLabel],
    ["Transportista", sh.curier],
    ["Bultos", sh.unidades]
  ]));

  if (isRecollida) {
    parts.push(section("📍 ORIXE (RECOLLIDA)", [
      ["Empresa", retOrigEmpresa],
      ["Contacto", sh.orixe_contacto],
      ["Enderezo", retOrigAddr],
      ["Teléfono", sh.orixe_telefono],
      ["Email", origMail]
    ]));
    parts.push(section("🎯 DESTINO", [
      ["Empresa", retDestEmpresa],
      ["Receptor", retDestContacto],
      ["Enderezo", retDestAddr],
      ["Teléfono", retDestTel],
      ["Email", destMail]
    ]));
  } else {
    parts.push(section("📍 ORIXE", [
      ["Empresa / Punto", sh.orixe || co.name || coAddr],
      ["Enderezo", (coAddr && sh.orixe && co.address && !sh.orixe.includes(co.address)) ? coAddr : (!sh.orixe ? coAddr : "")],
      ["Teléfono", co.phone],
      ["Email", origMail]
    ]));
    parts.push(section("🎯 DESTINO", [
      ["Empresa", sh.empresa],
      ["Destinatario", sh.user_destino],
      ["Enderezo", sh.direccion],
      ["Localidade", sh.destino],
      ["Teléfono", sh.telefono],
      ["Email", destMail]
    ]));
    if (isWithRet) {
      parts.push(section("🔁 DESTINO DO RETORNO", [
        ["Empresa", retDestEmpresa],
        ["Receptor", retDestContacto],
        ["Enderezo", retDestAddr],
        ["Teléfono", retDestTel],
        ["Email", retDestMail]
      ]));
    }
  }

  if (sh.descricion && String(sh.descricion).trim()) {
    parts.push(`📝 OBSERVACIÓNS\n${String(sh.descricion).trim()}`);
  }

  return parts.filter(Boolean).join("\n\n");
}
