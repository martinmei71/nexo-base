import { applyBrandingToDOM, applyThemeMode, applyAccent, hexToRgbString, renderMarkdownSafe, buildShipmentEmailHTML } from "/branding.js";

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

export function initSettingsModule(ctx) {
  const { api, user, showToast, confirmDialog, onOptionsChanged, onBrandingChanged, onCompanyChanged, onThemeChanged, syncPreferences } = ctx;
  const isAdmin = user?.role === "admin";

  document.querySelectorAll(".admin-only").forEach((node) => {
    node.classList.toggle("hidden", !isAdmin);
  });

  const badge = el("settings-user-badge");
  if (badge) {
    const label = user?.full_name || user?.username || "Usuario";
    badge.textContent = `${label} (${isAdmin ? "admin" : "usuario"})`;
  }

  const fullNameInput = el("set-profile-fullname");
  if (fullNameInput) {
    fullNameInput.value = user?.full_name || "";
  }
  el("settings-profile-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fullName = fullNameInput?.value.trim() || "";
    try {
      const res = await api("/api/users/me/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: fullName })
      });
      user.full_name = res.full_name;
      ctx.onProfileChanged?.(user);
      if (badge) {
        const label = user.full_name || user.username || "Usuario";
        badge.textContent = `${label} (${isAdmin ? "admin" : "usuario"})`;
      }
      showToast("Nome completo gardado");
    } catch (err) {
      showToast(err.message);
    }
  });

  // Theme & Accent
  const themeSel = el("set-theme");
  if (themeSel) {
    themeSel.value = user?.theme || localStorage.getItem("nexo_theme_v1") || "dark";
    themeSel.addEventListener("change", () => {
      const val = themeSel.value;
      applyThemeMode(val);
      syncPreferences({ theme: val });
      onThemeChanged?.();
      showToast("Tema actualizado");
    });
  }

  const customColor = el("set-accent-custom");
  if (customColor) {
    customColor.value = user?.accent_color || localStorage.getItem("nexo_accent_v1") || "#8b6cef";
    customColor.addEventListener("input", () => {
      const hex = customColor.value;
      const rgb = hexToRgbString(hex);
      applyAccent(hex, rgb);
      syncPreferences({ accent_color: hex, accent_color_rgb: rgb });
    });
  }

  document.querySelectorAll("#accent-swatches button[data-color]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hex = btn.dataset.color;
      const rgb = hexToRgbString(hex);
      if (customColor) customColor.value = hex;
      applyAccent(hex, rgb);
      syncPreferences({ accent_color: hex, accent_color_rgb: rgb });
      showToast("Cor de acento actualizada");
    });
  });

  // Change Password in Settings
  el("settings-change-pw-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const cur = el("set-cpw-current").value;
    const npw = el("set-cpw-new").value;
    const conf = el("set-cpw-confirm").value;
    const msg = el("set-cpw-msg");
    msg.textContent = "";

    if (npw.length < 6) {
      msg.textContent = "O novo contrasinal debe ter polo menos 6 caracteres.";
      return;
    }
    if (npw !== conf) {
      msg.textContent = "Os novos contrasinais non coinciden.";
      return;
    }
    try {
      await api("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: cur, newPassword: npw })
      });
      e.target.reset();
      msg.textContent = "Contrasinal actualizado.";
      showToast("Contrasinal actualizado");
    } catch (err) {
      msg.textContent = err.message === "invalid_credentials" ? "O contrasinal actual non é correcto." : err.message;
    }
  });

  // Tab switching
  function openSettingsTab(tabName) {
    const requested = tabName || "general";
    const tabBtn = document.querySelector(`.settings-tab[data-stab="${requested}"]`);
    const effective = tabBtn && !tabBtn.classList.contains("hidden") ? requested : "general";

    document.querySelectorAll(".settings-tab").forEach((btn) => {
      btn.classList.toggle("obs-btn-primary", btn.dataset.stab === effective);
    });
    document.querySelectorAll(".settings-pane").forEach((pane) => {
      pane.classList.toggle("hidden", pane.id !== `stab-${effective}`);
    });

    if (effective === "users" && isAdmin) refreshUsers();
    if (effective === "announcements" && isAdmin) refreshAnnouncement();
  }

  document.querySelectorAll(".settings-tab[data-stab]").forEach((btn) => {
    btn.addEventListener("click", () => openSettingsTab(btn.dataset.stab));
  });

  if (isAdmin) {
    initBrandingManager();
    initCompanyManager();
    ["curier", "solicitante", "estado", "empresa"].forEach(initOptionManager);
    initTemplatesManager();
    initAutomationManager();
    initBackupManager();
    initUsersManager();
    initAnnouncementManager();
  }

  function renderBrandingPreview(branding) {
    const nameInput = el("brand-site-name");
    if (nameInput && document.activeElement !== nameInput) {
      nameInput.value = branding.siteName || "Nexo";
    }
    const hideChk = el("brand-hide-name");
    if (hideChk) hideChk.checked = Boolean(branding.hideSiteName);

    const logoPrev = el("brand-logo-preview");
    const resetLogoBtn = el("btn-reset-logo");
    if (logoPrev) {
      if (branding.logoUrl) {
        logoPrev.innerHTML = `<img src="${escapeHtml(branding.logoUrl)}" alt="Logo" class="max-h-12 max-w-full object-contain" />`;
        resetLogoBtn?.classList.remove("hidden");
      } else {
        logoPrev.innerHTML = `<span class="text-xs font-mono text-slate-500">Sen logo personalizado</span>`;
        resetLogoBtn?.classList.add("hidden");
      }
    }

    const darkLogoPrev = el("brand-dark-logo-preview");
    const resetDarkLogoBtn = el("btn-reset-dark-logo");
    if (darkLogoPrev) {
      if (branding.darkLogoUrl) {
        darkLogoPrev.innerHTML = `<img src="${escapeHtml(branding.darkLogoUrl)}" alt="Logo escuro" class="max-h-12 max-w-full object-contain" />`;
        resetDarkLogoBtn?.classList.remove("hidden");
      } else {
        darkLogoPrev.innerHTML = `<span class="text-xs font-mono text-zinc-400">Usa o logo normal</span>`;
        resetDarkLogoBtn?.classList.add("hidden");
      }
    }

    const favPrev = el("brand-favicon-preview");
    const resetFavBtn = el("btn-reset-favicon");
    if (favPrev) {
      if (branding.faviconUrl) {
        favPrev.innerHTML = `<img src="${escapeHtml(branding.faviconUrl)}" alt="Favicon" class="w-8 h-8 object-contain" />`;
        resetFavBtn?.classList.remove("hidden");
      } else {
        favPrev.innerHTML = `<span class="text-xs font-mono" style="color: var(--text-muted);">Icona por defecto</span>`;
        resetFavBtn?.classList.add("hidden");
      }
    }
  }

  function initBrandingManager() {
    renderBrandingPreview(ctx.getBranding());

    async function saveBrandingText(toastMsg = "Identidade da web gardada") {
      const siteName = el("brand-site-name").value.trim();
      const hideSiteName = Boolean(el("brand-hide-name")?.checked);
      if (!siteName) return showToast("Introduce o nome da web");
      try {
        const res = await api("/api/branding", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ siteName, hideSiteName })
        });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast(toastMsg);
      } catch (err) {
        showToast(err.message);
      }
    }

    el("branding-name-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await saveBrandingText("Nome da web gardado");
    });

    el("brand-hide-name")?.addEventListener("change", async () => {
      await saveBrandingText("Visibilidade do nome actualizada");
    });

    el("btn-upload-logo")?.addEventListener("click", () => el("file-brand-logo")?.click());
    el("file-brand-logo")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const fd = new FormData();
      fd.append("file", file);
      try {
        const res = await api("/api/branding/logo", { method: "POST", body: fd });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Logo actualizado");
      } catch (err) {
        showToast(err.message);
      } finally {
        e.target.value = "";
      }
    });

    el("btn-reset-logo")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/branding/logo", { method: "DELETE" });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Logo restaurado por defecto");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-upload-dark-logo")?.addEventListener("click", () => el("file-brand-dark-logo")?.click());
    el("file-brand-dark-logo")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const fd = new FormData();
      fd.append("file", file);
      try {
        const res = await api("/api/branding/logo-dark", { method: "POST", body: fd });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Logo modo escuro actualizado");
      } catch (err) {
        showToast(err.message);
      } finally {
        e.target.value = "";
      }
    });

    el("btn-reset-dark-logo")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/branding/logo-dark", { method: "DELETE" });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Logo modo escuro eliminado");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btn-upload-favicon")?.addEventListener("click", () => el("file-brand-favicon")?.click());
    el("file-brand-favicon")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const fd = new FormData();
      fd.append("file", file);
      try {
        const res = await api("/api/branding/favicon", { method: "POST", body: fd });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Favicon actualizado");
      } catch (err) {
        showToast(err.message);
      } finally {
        e.target.value = "";
      }
    });

    el("btn-reset-favicon")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/branding/favicon", { method: "DELETE" });
        const updated = applyBrandingToDOM(res.branding);
        onBrandingChanged?.(updated);
        renderBrandingPreview(updated);
        showToast("Favicon restaurado por defecto");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  async function initCompanyManager() {
    const data = await api("/api/settings/company").catch(() => ({}));
    const co = data.company || {};
    if (el("set-co-name")) el("set-co-name").value = co.name || "";
    if (el("set-co-address")) el("set-co-address").value = co.address || "";
    if (el("set-co-city")) el("set-co-city").value = co.city || "";
    if (el("set-co-phone")) el("set-co-phone").value = co.phone || "";
    if (el("set-co-email")) el("set-co-email").value = co.email || "";

    await populateDefaultCarrier(data.defaultCarrier);

    el("company-settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const payload = {
        company: {
          name: el("set-co-name").value.trim(),
          address: el("set-co-address").value.trim(),
          city: el("set-co-city").value.trim(),
          phone: el("set-co-phone").value.trim(),
          email: el("set-co-email").value.trim()
        },
        defaultCarrier: el("set-default-carrier")?.value || "NACEX"
      };
      try {
        const res = await api("/api/settings/company", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        onCompanyChanged?.(res);
        showToast("Datos da empresa gardados");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  async function populateDefaultCarrier(selectedCarrier) {
    const sel = el("set-default-carrier");
    if (!sel) return;
    const opts = await api("/api/options/curier").catch(() => []);
    sel.innerHTML = opts.map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.value)}</option>`).join("");
    if (selectedCarrier && opts.some((o) => o.value === selectedCarrier)) {
      sel.value = selectedCarrier;
    }
  }

  // Options Manager (Listas)
  const optsCache = {};
  async function initOptionManager(type) {
    const root = el("cfg" + type.charAt(0).toUpperCase() + type.slice(1));
    if (!root) return;

    async function reload() {
      const opts = await api(`/api/options/${type}?t=${Date.now()}`).catch(() => []);
      optsCache[type] = opts;
      root.innerHTML = `
        <div class="flex gap-1.5">
          <input id="new_${type}" type="text" placeholder="Nova opción..." class="obs-input text-xs py-1.5" />
          <button id="add_${type}" type="button" class="obs-btn obs-btn-primary text-xs py-1.5 px-3">Engadir</button>
        </div>
        <div class="border obs-border rounded-lg overflow-hidden max-h-64 overflow-y-auto" id="list_${type}">
          ${opts.length === 0
            ? `<div class="p-3 text-xs text-center" style="color: var(--text-muted);">Sen opcións</div>`
            : opts.map((o, i) => `
              <div class="settings-opt-item" draggable="true" data-idx="${i}">
                <span class="cursor-grab text-xs select-none" style="color: var(--text-muted);">⋮⋮</span>
                <input type="text" class="obs-input py-1 px-2 text-xs flex-1 opt-val-input" value="${escapeHtml(o.value)}" />
                <button type="button" class="obs-btn py-1 px-2 text-[11px] opt-save-btn" data-id="${o.id}" title="Gardar">✓</button>
                <button type="button" class="obs-btn obs-btn-danger py-1 px-2 text-[11px] opt-del-btn" data-id="${o.id}" title="Eliminar">✕</button>
              </div>
            `).join("")}
        </div>
      `;

      const addInput = root.querySelector(`#new_${type}`);
      const addFn = async () => {
        const val = addInput.value.trim();
        if (!val) return;
        try {
          await api(`/api/options/${type}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ value: val })
          });
          await reload();
          if (type === "estado") renderArchiveStatesMgr();
          if (type === "curier") populateDefaultCarrier(el("set-default-carrier")?.value);
          onOptionsChanged?.();
          showToast("Opción engadida");
        } catch (err) {
          showToast(err.message);
        }
      };

      root.querySelector(`#add_${type}`)?.addEventListener("click", addFn);
      addInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addFn();
        }
      });

      root.querySelectorAll(".opt-save-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.id;
          const val = btn.closest(".settings-opt-item").querySelector(".opt-val-input").value.trim();
          if (!val) return;
          try {
            await api(`/api/options/${type}/${id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ value: val })
            });
            onOptionsChanged?.();
            showToast("Opción gardada");
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      root.querySelectorAll(".opt-del-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          if (!(await confirmDialog("Eliminar opción", "Seguro que queres eliminar esta opción?", { okText: "Eliminar" }))) return;
          try {
            await api(`/api/options/${type}/${btn.dataset.id}`, { method: "DELETE" });
            await reload();
            if (type === "estado") renderArchiveStatesMgr();
            onOptionsChanged?.();
            showToast("Opción eliminada");
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      let dragIdx = null;
      root.querySelectorAll(".settings-opt-item").forEach((row) => {
        row.addEventListener("dragstart", (e) => {
          dragIdx = Number(row.dataset.idx);
          e.dataTransfer.effectAllowed = "move";
          row.style.opacity = "0.5";
        });
        row.addEventListener("dragover", (e) => {
          e.preventDefault();
          row.classList.add("drag-over");
        });
        row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
        row.addEventListener("dragend", () => {
          row.style.opacity = "1";
          root.querySelectorAll(".settings-opt-item").forEach((r) => r.classList.remove("drag-over"));
        });
        row.addEventListener("drop", async (e) => {
          e.preventDefault();
          row.classList.remove("drag-over");
          const targetIdx = Number(row.dataset.idx);
          if (dragIdx === null || dragIdx === targetIdx) return;
          const arr = [...optsCache[type]];
          const [moved] = arr.splice(dragIdx, 1);
          const finalIdx = dragIdx < targetIdx ? targetIdx - 1 : targetIdx;
          arr.splice(finalIdx, 0, moved);
          await api(`/api/options/${type}/reorder`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ order: arr.map((x) => x.id) })
          });
          await reload();
          onOptionsChanged?.();
        });
      });
    }

    await reload();
  }

  // Templates (Plantilla única en Markdown + Táboa 2 columnas)
  async function initTemplatesManager() {
    const ta = el("cfgEmailTemplate");
    const prevEl = el("tpl-live-preview");
    if (!ta) return;

    let previewTipo = "Envío";
    let cachedCompany = {};
    const [data, compRes] = await Promise.all([
      api("/api/settings/email_templates").catch(() => ({})),
      api("/api/settings/company").catch(() => ({}))
    ]);
    const tpls = data.templates || {};
    ta.value = tpls.default || data.template || "";
    cachedCompany = compRes.company || {};

    function insertAtCursor(fn) {
      const start = ta.selectionStart ?? ta.value.length;
      const end = ta.selectionEnd ?? ta.value.length;
      const sel = ta.value.slice(start, end);
      const { text, selStart, selEnd } = fn(sel, start, end);
      ta.value = ta.value.slice(0, start) + text + ta.value.slice(end);
      ta.focus();
      ta.setSelectionRange(selStart, selEnd);
      renderLivePreview();
    }

    document.querySelectorAll(".tpl-fmt-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.wrap) {
          const w = btn.dataset.wrap;
          insertAtCursor((sel, start) => {
            const inner = sel || "texto";
            const text = `${w}${inner}${w}`;
            return { text, selStart: start + w.length, selEnd: start + w.length + inner.length };
          });
        } else if (btn.dataset.prefix) {
          const p = btn.dataset.prefix;
          insertAtCursor((sel, start) => {
            const inner = sel || "elemento";
            const text = `${p}${inner}`;
            return { text, selStart: start + p.length, selEnd: start + text.length };
          });
        } else if (btn.dataset.insert) {
          const ins = btn.dataset.insert.replace(/\\n/g, "\n");
          insertAtCursor((_, start) => ({ text: ins, selStart: start + ins.length, selEnd: start + ins.length }));
        }
      });
    });

    document.querySelectorAll(".tpl-var-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.var || "";
        insertAtCursor((_, start) => ({ text: v, selStart: start + v.length, selEnd: start + v.length }));
      });
    });

    document.querySelectorAll(".tpl-prev-tipo-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        previewTipo = btn.dataset.prevTipo || "Envío";
        document.querySelectorAll(".tpl-prev-tipo-btn").forEach((b) => {
          b.classList.toggle("obs-btn-primary", b === btn);
        });
        renderLivePreview();
      });
    });

    function renderLivePreview() {
      if (!prevEl) return;
      const sample = {
        id: 2910,
        tipo: previewTipo,
        id_envio: "1500/12345678",
        id_retorno: previewTipo === "Envío con recollida" ? "1500/87654321" : "",
        cod_recollida: previewTipo === "Recollida" ? "REC-904" : "",
        curier: "NACEX",
        unidades: 2,
        solicitante: user?.full_name || user?.username || "Equipo",
        empresa: "Cliente Exemplo S.L.",
        user_destino: "Ana García",
        direccion: "Rúa Real 45, 2º",
        destino: "15002 A Coruña",
        telefono: "600 111 222",
        mail: "ana.garcia@cliente.gal",
        orixe: cachedCompany.name ? `${cachedCompany.name} - ${cachedCompany.city || ""}` : "Almacén Central",
        orixe_empresa: "Provedor Orixe S.A.",
        orixe_contacto: "Carlos López",
        orixe_direccion: "Pol. Industrial Parcela 12",
        orixe_destino: "36201 Vigo",
        orixe_telefono: "986 000 222",
        orixe_mail: "recollidas@provedor.gal",
        dest_empresa: cachedCompany.name || "A nosa empresa",
        dest_contacto: cachedCompany.name || "Recepción",
        dest_direccion: cachedCompany.address || "Vía Pasteur 18",
        dest_destino: cachedCompany.city || "Santiago de Compostela",
        dest_telefono: cachedCompany.phone || "981 000 111",
        dest_mail: cachedCompany.email || "loxistica@empresa.gal",
        descricion: "Entregar en horario de mañá · Mercadoría fráxil"
      };
      prevEl.innerHTML = buildShipmentEmailHTML(sample, cachedCompany, ta.value, "Nexo");
    }

    ta.addEventListener("input", renderLivePreview);
    renderLivePreview();

    el("btnSaveEmailTemplates")?.addEventListener("click", async () => {
      try {
        await api("/api/settings/email_templates", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ templates: { default: ta.value } })
        });
        showToast("Plantilla gardada");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // Automation
  async function renderArchiveStatesMgr() {
    const root = el("cfgArchiveStates");
    if (!root) return;
    const [allStates, config] = await Promise.all([
      api("/api/options/estado").catch(() => []),
      api("/api/settings/archive_states").catch(() => ({ archive_states: ["Entregado"] }))
    ]);
    const archivedSet = new Set(config.archive_states || []);
    root.innerHTML = `
      <div class="space-y-2">
        ${allStates.map((s) => `
          <label class="flex items-center justify-between py-1.5 border-b obs-border cursor-pointer text-xs">
            <span>${escapeHtml(s.value)}</span>
            <input type="checkbox" value="${escapeHtml(s.value)}" ${archivedSet.has(s.value) ? "checked" : ""} class="w-4 h-4 accent-purple-500" />
          </label>
        `).join("")}
      </div>
      <div class="pt-2">
        <button id="btnSaveArchiveStates" type="button" class="obs-btn obs-btn-primary text-xs">Gardar Estados</button>
      </div>
    `;

    root.querySelector("#btnSaveArchiveStates")?.addEventListener("click", async () => {
      const selected = Array.from(root.querySelectorAll("input[type=checkbox]:checked")).map((c) => c.value);
      try {
        await api("/api/settings/archive_states", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ archive_states: selected })
        });
        showToast("Estados de arquivado gardados");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  async function initAutomationManager() {
    await renderArchiveStatesMgr();
    const [trackData, mapsData] = await Promise.all([
      api("/api/settings/tracking").catch(() => ({})),
      api("/api/settings/maps").catch(() => ({}))
    ]);
    if (el("cfgTrackingKey")) el("cfgTrackingKey").value = trackData.trackKey || "";
    if (el("cfgGoogleMapsKey")) el("cfgGoogleMapsKey").value = mapsData.googleMapsApiKey || "";

    el("btnSaveTrackingKey")?.addEventListener("click", async () => {
      try {
        await api("/api/settings/tracking", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ trackKey: el("cfgTrackingKey").value })
        });
        showToast("API Key gardada");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("btnSaveGoogleMapsKey")?.addEventListener("click", async () => {
      try {
        const val = el("cfgGoogleMapsKey").value.trim();
        await api("/api/settings/maps", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ googleMapsApiKey: val })
        });
        ctx.onMapsKeyChanged?.(val);
        showToast(val ? "API Key de Google Maps gardada" : "Mapa configurado con OpenStreetMap");
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // Backup & Restore
  function initBackupManager() {
    el("btnDownloadBackup")?.addEventListener("click", () => {
      window.location.href = "/api/backup";
    });

    el("btnRestoreBackup")?.addEventListener("click", async () => {
      const fileInput = el("fileRestore");
      if (!fileInput?.files?.[0]) return showToast("Selecciona un arquivo .db primeiro");
      if (!(await confirmDialog("Restaurar Copia", "Isto borrará a base de datos actual e substituiraa pola copia subida. Continuar?", { okText: "Restaurar" }))) return;

      const fd = new FormData();
      fd.append("backup", fileInput.files[0]);
      try {
        const res = await api("/api/backup/restore", { method: "POST", body: fd });
        if (res.success) {
          showToast("Restauración completada. Recargando...");
          setTimeout(() => location.reload(), 1500);
        }
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  // Users Manager
  let allUsers = [];
  async function refreshUsers() {
    const tbody = el("rowsUsers");
    if (!tbody) return;
    tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center" style="color: var(--text-muted);">Cargando...</td></tr>`;
    try {
      const data = await api("/api/users");
      allUsers = data.users || [];
      renderUsersTable();
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center text-red-400">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderUsersTable() {
    const tbody = el("rowsUsers");
    if (!tbody) return;
    if (!allUsers.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="p-4 text-center" style="color: var(--text-muted);">Sen usuarios</td></tr>`;
      return;
    }
    tbody.innerHTML = allUsers.map((u) => `
      <tr class="hover:bg-black/5">
        <td class="p-3 font-semibold">${escapeHtml(u.username)}</td>
        <td class="p-3">${escapeHtml(u.full_name || "—")}</td>
        <td class="p-3 font-mono">${escapeHtml(u.role)}</td>
        <td class="p-3">
          <span class="px-2 py-0.5 rounded-full text-[11px] font-medium ${!u.disabled ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}">
            ${!u.disabled ? "Activo" : "Inactivo"}
          </span>
        </td>
        <td class="p-3 font-mono">${escapeHtml((u.created_at || "").slice(0, 10))}</td>
        <td class="p-3 text-right">
          <div class="inline-flex items-center gap-1.5">
            <button type="button" class="obs-btn py-1 px-2 text-[11px] usr-toggle-role" data-id="${u.id}" data-role="${u.role}">${u.role === "admin" ? "Facer User" : "Facer Admin"}</button>
            <button type="button" class="obs-btn py-1 px-2 text-[11px] usr-toggle-dis" data-id="${u.id}" data-dis="${u.disabled ? 1 : 0}">${u.disabled ? "Activar" : "Desactivar"}</button>
            <button type="button" class="obs-btn py-1 px-2 text-[11px] usr-reset" data-id="${u.id}" data-name="${escapeHtml(u.username)}">Reset PW</button>
            <button type="button" class="obs-btn obs-btn-danger py-1 px-2 text-[11px] usr-del" data-id="${u.id}" data-name="${escapeHtml(u.username)}">Eliminar</button>
          </div>
        </td>
      </tr>
    `).join("");

    tbody.querySelectorAll(".usr-toggle-role").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextRole = btn.dataset.role === "admin" ? "user" : "admin";
        try {
          await api(`/api/users/${btn.dataset.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: nextRole })
          });
          refreshUsers();
          showToast("Rol actualizado");
        } catch (err) { showToast(err.message); }
      });
    });

    tbody.querySelectorAll(".usr-toggle-dis").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextDis = btn.dataset.dis === "0";
        try {
          await api(`/api/users/${btn.dataset.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ disabled: nextDis })
          });
          refreshUsers();
          showToast("Estado actualizado");
        } catch (err) { showToast(err.message); }
      });
    });

    tbody.querySelectorAll(".usr-reset").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const name = btn.dataset.name;
        if (!(await confirmDialog("Resetear contrasinal", `Xerarase un contrasinal temporal para ${name}. Continuar?`))) return;
        try {
          const r = await api(`/api/users/${btn.dataset.id}/reset-password`, { method: "POST" });
          el("reset-result-name").textContent = name;
          el("reset-result-pass").textContent = r.tempPassword;
          el("modal-reset-pw").classList.remove("hidden");
          el("modal-reset-pw").classList.add("flex");
        } catch (err) { showToast(err.message); }
      });
    });

    tbody.querySelectorAll(".usr-del").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const name = btn.dataset.name;
        if (!(await confirmDialog("Eliminar usuario", `Vas eliminar a ${name} de forma definitiva. Continuar?`, { okText: "Eliminar" }))) return;
        try {
          await api(`/api/users/${btn.dataset.id}`, { method: "DELETE" });
          refreshUsers();
          showToast("Usuario eliminado");
        } catch (err) { showToast(err.message); }
      });
    });
  }

  function initUsersManager() {
    const modal = el("modal-user");
    const closeModal = () => {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    };

    el("btnNewUser")?.addEventListener("click", () => {
      el("user-form")?.reset();
      el("user-form-msg").textContent = "";
      modal.classList.remove("hidden");
      modal.classList.add("flex");
    });
    el("btn-close-user-modal")?.addEventListener("click", closeModal);
    el("btn-cancel-user")?.addEventListener("click", closeModal);

    el("user-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      el("user-form-msg").textContent = "";
      const payload = {
        username: el("nu").value.trim(),
        full_name: el("nfn").value.trim(),
        password: el("np").value,
        role: el("nr").value
      };
      try {
        await api("/api/users", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        closeModal();
        refreshUsers();
        showToast("Usuario creado");
      } catch (err) {
        el("user-form-msg").textContent = err.message;
      }
    });

    el("btn-copy-reset-pass")?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(el("reset-result-pass").textContent);
        showToast("Contrasinal copiado");
      } catch {}
    });
    el("btn-close-reset-pw")?.addEventListener("click", () => {
      el("modal-reset-pw").classList.add("hidden");
      el("modal-reset-pw").classList.remove("flex");
    });
  }

  async function refreshAnnouncement() {
    try {
      const res = await api("/api/admin/announcement");
      const ann = res.announcement || null;
      const badge = el("ann-status-badge");
      const infoBox = el("ann-active-info");
      if (ann) {
        if (badge) {
          badge.textContent = "Anuncio activo";
          badge.style.color = "#10b981";
        }
        infoBox?.classList.remove("hidden");
        if (el("ann-active-title")) el("ann-active-title").textContent = ann.title || "";
        if (el("ann-active-meta")) {
          const dt = ann.publishedAt ? new Date(ann.publishedAt).toLocaleString("gl-ES") : "";
          el("ann-active-meta").textContent = dt ? `(${dt})` : "";
        }
        if (el("ann-title") && !el("ann-title").value.trim()) el("ann-title").value = ann.title || "";
        if (el("ann-body") && !el("ann-body").value.trim()) el("ann-body").value = ann.body || "";
      } else {
        if (badge) {
          badge.textContent = "Sen anuncio activo";
          badge.style.color = "var(--text-muted)";
        }
        infoBox?.classList.add("hidden");
      }
    } catch {}
  }

  function initAnnouncementManager() {
    const msgEl = el("ann-form-msg");

    el("btn-preview-ann")?.addEventListener("click", () => {
      const title = el("ann-title")?.value.trim() || "Vista Previa do Anuncio";
      const body = el("ann-body")?.value.trim() || "_Escribe ou pega o contido en Markdown para previsualizar._";
      if (ctx.onPreviewAnnouncement) {
        ctx.onPreviewAnnouncement({ title, body, publishedAt: new Date().toISOString(), publishedBy: user?.full_name || user?.username });
      } else {
        const modal = el("modal-announcement");
        if (!modal) return;
        if (el("ann-modal-title")) el("ann-modal-title").textContent = title;
        if (el("ann-modal-meta")) el("ann-modal-meta").textContent = "Vista previa";
        if (el("ann-modal-body")) el("ann-modal-body").innerHTML = renderMarkdownSafe(body);
        modal.classList.remove("hidden");
        modal.classList.add("flex");
      }
    });

    el("btn-clear-ann")?.addEventListener("click", async () => {
      if (!(await confirmDialog("Desactivar anuncio", "Desactivar o pop-up actual para os usuarios que aínda non iniciaron sesión?", { okText: "Desactivar" }))) return;
      try {
        await api("/api/admin/announcement", { method: "DELETE" });
        if (el("ann-title")) el("ann-title").value = "";
        if (el("ann-body")) el("ann-body").value = "";
        if (msgEl) msgEl.textContent = "Anuncio desactivado.";
        await refreshAnnouncement();
        showToast("Anuncio desactivado");
      } catch (err) {
        showToast(err.message);
      }
    });

    el("ann-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (msgEl) msgEl.textContent = "";
      const title = el("ann-title")?.value.trim() || "";
      const body = el("ann-body")?.value.trim() || "";
      if (!title || !body) {
        if (msgEl) msgEl.textContent = "Completa o título e o corpo en Markdown.";
        return;
      }
      try { sessionStorage.setItem("nexo_skip_ann_id", "pending"); } catch {}
      try {
        const res = await api("/api/admin/announcement", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, body })
        });
        if (res.announcement?.id) {
          try { sessionStorage.setItem("nexo_skip_ann_id", String(res.announcement.id)); } catch {}
        }
        if (msgEl) msgEl.textContent = "Publicado! Amosarase agora aos usuarios activos e no próximo inicio de sesión.";
        await refreshAnnouncement();
        showToast("Anuncio publicado e enviado");
      } catch (err) {
        try { sessionStorage.removeItem("nexo_skip_ann_id"); } catch {}
        if (msgEl) msgEl.textContent = err.message;
      }
    });

    refreshAnnouncement();
  }

  return {
    openSettingsTab,
    renderBrandingPreview
  };
}
