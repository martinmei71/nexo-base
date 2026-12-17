
import { requireAuthOrRedirect, fetchMe } from "/auth.js";

function escapeHtml(s) { return (s ?? "").toString().replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }

function el(id) { return document.getElementById(id); }

// Toast helper (Duplicated for now to keep independent)
function showToast(msg, duration = 3000) {
    const container = el("toastContainer");
    if (!container) return;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.textContent = msg;
    container.appendChild(toast);
    setTimeout(() => { toast.remove(); }, duration + 500);
}
const snack = showToast;



// API Helper
async function api(url, opts) {
    const r = await fetch(url, opts);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "Erro API");
    return data;
}

// Confirm Dialog
function confirmM3(title, body, opts = {}) {
    return new Promise((resolve) => {
        const d = el("dlgConfirmMain");
        el("confirmTitleMain").textContent = title || "Confirmar";
        el("confirmBodyMain").textContent = body || "Estás seguro?";
        const yes = el("btnConfirmYesMain");
        const no = el("btnConfirmNoMain");

        yes.textContent = opts.okText || "Si";
        no.textContent = opts.cancelText || "Non";

        const cleanup = () => { yes.onclick = null; no.onclick = null; d.close(); };
        yes.onclick = () => { cleanup(); resolve(true); };
        no.onclick = () => { cleanup(); resolve(false); };
        d.showModal();
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    const user = await requireAuthOrRedirect();
    const isAdmin = user?.role === "admin";



    if (!isAdmin) {
        // Hide admin-only sections
        const restricted = ["panelListas", "panelPlantillas", "panelAutomatizacion", "panelBackup", "panelUsuarios"];
        restricted.forEach(id => {
            const btn = document.querySelector(`.tab-btn[data-target="${id}"]`);
            if (btn) btn.parentElement.hidden = true;
        });
    }

    // Force active panel to be one that is visible
    if (el("btnBack")) el("btnBack").addEventListener("click", () => window.location.href = "/");

    initConfigManagers(isAdmin);

    // Sidebar Navigation -> Horizontal Tabs
    const navItems = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".settings-panel");

    navItems.forEach(btn => {
        btn.addEventListener("click", () => {
            // Active State
            navItems.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");

            // Show Panel
            const target = btn.dataset.target;
            panels.forEach(p => {
                const isActive = p.id === target;
                p.classList.toggle("active", isActive);
                p.style.display = isActive ? "block" : "none";
            });
            navItems.forEach(item => item.setAttribute("aria-selected", String(item === btn)));
        });
    });

    const activeBtn = document.querySelector(".tab-btn.active");
    const firstVisibleBtn = [...navItems].find(button => !button.parentElement.hidden);
    (activeBtn && !activeBtn.parentElement.hidden ? activeBtn : firstVisibleBtn)?.click();

});

// --- CONFIG MANAGERS ---
async function initConfigManagers(isAdmin) {
    if (!isAdmin) return; // Non-admin users only see account and information settings

    renderOptMgr("curier");
    renderOptMgr("solicitante");
    renderOptMgr("estado");
    renderOptMgr("empresa");
    renderArchiveStatesMgr();
    initUserMgr();

    // Email templates
    const emailTplsData = await api("/api/settings/email_templates").catch(() => ({}));
    const tpls = emailTplsData.templates || {};

    if (el("cfgEmailTemplate")) el("cfgEmailTemplate").value = tpls.default || "";
    if (el("cfgEmailTemplateEnvio")) el("cfgEmailTemplateEnvio").value = tpls.envio || "";
    if (el("cfgEmailTemplateRecollida")) el("cfgEmailTemplateRecollida").value = tpls.recollida || "";
    if (el("cfgEmailTemplateEnvioRecollida")) el("cfgEmailTemplateEnvioRecollida").value = tpls.envio_con_recollida || "";

    // Button: Save General
    el("btnSaveEmailTemplate")?.addEventListener("click", async () => {
        const val = el("cfgEmailTemplate").value;
        await api("/api/settings/email_template", {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ template: val })
        });
        snack("Plantilla xeral gardada");
    });

    // Button: Save Types
    el("btnSaveEmailTemplates")?.addEventListener("click", async () => {
        const payload = {
            default: el("cfgEmailTemplate").value,
            envio: el("cfgEmailTemplateEnvio").value,
            recollida: el("cfgEmailTemplateRecollida").value,
            envio_con_recollida: el("cfgEmailTemplateEnvioRecollida").value
        };

        await api("/api/settings/email_templates", {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ templates: payload })
        });
        snack("Plantillas gardadas");
    });

    // Tracking settings
    const trackData = await api("/api/settings/tracking").catch(() => ({}));
    if (el("cfgTrackingKey")) {
        el("cfgTrackingKey").value = trackData.trackKey || "";
    }
    el("btnSaveTrackingKey")?.addEventListener("click", async () => {
        const val = el("cfgTrackingKey").value;
        await api("/api/settings/tracking", {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ trackKey: val })
        });
        snack("Gardouse a API Key de seguimento");
    });
}

function renderOptMgr(type) {
    const root = el("cfg" + type.charAt(0).toUpperCase() + type.slice(1));
    if (!root) return;

    async function reload() {
        const opts = await api("/api/options/" + type + "?t=" + Date.now());
        root.innerHTML = `
      <div style="display:flex; gap:5px; margin-bottom:10px;">
        <input class="input" id="new_${type}" placeholder="Nova opción">
        <button class="btn btn-tonal" id="add_${type}">Engadir</button>
      </div>
      <div id="list_${type}" style="display:flex; flex-direction:column; background:var(--c-surface); border-radius:var(--radius);">
        ${opts.map((o, i) => `
            <div class="settings-list-item" data-id="${o.id}" draggable="true" ondragstart="window.dragStart(event, '${type}', ${i})" ondragover="window.dragOver(event)" ondragleave="window.dragLeave(event)" ondrop="window.drop(event, '${type}', ${i})" ondragend="window.dragEnd(event)" style="cursor: grab;">
              <i class="bi bi-grip-vertical icon" style="cursor: grab; opacity: 0.5; margin-right: 8px;"></i>
              <input class="settings-list-input" value="${escapeHtml(o.value)}" data-orig="${escapeHtml(o.value)}">
              <div class="settings-list-actions">
                <button class="btn btn-text icon-only" title="Gardar" onclick="window.saveOpt('${type}', ${o.id}, this)"><i class="bi bi-floppy-fill icon text-primary"></i></button>
                <button class="btn btn-text icon-only" title="Borrar" style="color:var(--c-danger);" onclick="window.delOpt('${type}', ${o.id})"><i class="bi bi-trash-fill icon"></i></button>
              </div>
            </div>
        `).join("")}
      </div>
    `;

        root.querySelector("#add_" + type).onclick = async () => {
            const v = root.querySelector("#new_" + type).value;
            if (v) {
                await api("/api/options/" + type, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: v }) });
                reload();
            }
        };

        // Bind global save order method for this list type
        if (!window._optsCache) window._optsCache = {};
        window._optsCache[type] = opts;
    }
    reload();
}

async function saveOrder(t, arr) {
    const order = arr.map(a => a.id);
    await api("/api/options/" + t + "/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order })
    });
}

window.moveOptUp = async (t, idx) => {
    if (idx <= 0) return;
    const arr = window._optsCache[t];
    [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
    await saveOrder(t, arr);
    renderOptMgr(t);
};
window.moveOptDown = async (t, idx) => {
    const arr = window._optsCache[t];
    if (idx >= arr.length - 1) return;
    [arr[idx + 1], arr[idx]] = [arr[idx], arr[idx + 1]];
    await saveOrder(t, arr);
    renderOptMgr(t);
};

window.dragStart = (e, t, idx) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', JSON.stringify({ type: t, idx: idx }));
    setTimeout(() => e.target.style.opacity = '0.5', 0);
};
window.dragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const item = e.target.closest('.settings-list-item');
    if (item) item.style.borderTop = "2px solid var(--c-primary)";
};
window.dragLeave = (e) => {
    const item = e.target.closest('.settings-list-item');
    if (item) item.style.borderTop = "";
};
window.dragEnd = (e) => {
    e.target.style.opacity = '1';
    document.querySelectorAll('.settings-list-item').forEach(el => el.style.borderTop = "");
};
window.drop = async (e, targetType, targetIdx) => {
    e.preventDefault();
    const item = e.target.closest('.settings-list-item');
    if (item) item.style.borderTop = "";
    const dataStr = e.dataTransfer.getData('text/plain');
    if (!dataStr) return;
    try {
        const data = JSON.parse(dataStr);
        if (data.type !== targetType) return;
        const sourceIdx = data.idx;
        if (sourceIdx === targetIdx) return;

        const arr = window._optsCache[targetType];
        const movedItem = arr[sourceIdx];
        arr.splice(sourceIdx, 1);

        // Adjust target index if we removed from before it
        let finalTarget = targetIdx;
        if (sourceIdx < targetIdx) {
            finalTarget--;
        }

        arr.splice(finalTarget, 0, movedItem);

        await saveOrder(targetType, arr);
        renderOptMgr(targetType);
    } catch (err) { }
};

window.saveOpt = async (type, id, btn) => {
    const val = btn.previousElementSibling.value;
    await api(`/api/options/${type}/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ value: val }) });
    snack("Gardado");
};
window.delOpt = async (type, id) => {
    if (await confirmM3("Borrar", "Seguro que queres borrar?", { danger: true })) {
        await api(`/api/options/${type}/${id}`, { method: "DELETE" });
        snack("Borrado");
        // Reload particular list without full page refresh
        const root = el("cfg" + type.charAt(0).toUpperCase() + type.slice(1));
        if (root) {
            // Re-render the opt manager so the cache and UI refresh
            renderOptMgr(type);
        }
    }
};

async function renderArchiveStatesMgr() {
    const root = el("cfgArchiveStates");
    if (!root) return;

    const allStates = await api("/api/options/estado");
    const config = await api("/api/settings/auto_archive_states").catch(() => ({ states: [] }));
    const archivedStates = new Set(config.states || []);

    root.innerHTML = `
    <div class="muted mb-2">Selecciona os estados que arquivan automáticamente os envíos.</div>
    <div style="display:flex; flex-direction:column; gap:8px;">
      ${allStates.map(s => `
        <label style="display:flex; align-items:center; gap:8px;">
          <input type="checkbox" value="${escapeHtml(s.value)}" ${archivedStates.has(s.value) ? "checked" : ""}>
          ${escapeHtml(s.value)}
        </label>
      `).join("")}
    </div>
    <button id="btnSaveArchiveStates" class="btn btn-primary mt-3">Gardar</button>
  `;

    root.querySelector("#btnSaveArchiveStates").addEventListener("click", async () => {
        const checkboxes = root.querySelectorAll("input[type=checkbox]");
        const selected = Array.from(checkboxes).filter(c => c.checked).map(c => c.value);

        await api("/api/settings/archive_states", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ archive_states: selected })
        });
        snack("Configuración gardada");
    });
}

// --- BACKUP & RESTORE ---
el("changePasswordForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currentPassword = el("currentPassword").value;
    const newPassword = el("newPassword").value;
    const confirmPassword = el("confirmPassword").value;
    const message = el("changePasswordMsg");
    message.textContent = "";

    if (newPassword.length < 6) {
        message.textContent = "O novo contrasinal debe ter polo menos 6 caracteres.";
        return;
    }
    if (newPassword !== confirmPassword) {
        message.textContent = "Os novos contrasinais non coinciden.";
        return;
    }

    try {
        await api("/api/auth/change-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ currentPassword, newPassword })
        });
        el("changePasswordForm").reset();
        message.textContent = "Contrasinal actualizado.";
    } catch (error) {
        message.textContent = error.message === "invalid_credentials"
            ? "O contrasinal actual non é correcto."
            : error.message;
    }
});

el("btnDownloadBackup")?.addEventListener("click", () => {
    window.location.href = "/api/backup";
});

el("btnRestoreBackup")?.addEventListener("click", async () => {
    const fileInput = el("fileRestore");
    if (!fileInput || !fileInput.files[0]) {
        return snack("Selecciona un arquivo primeiro", 3000, "error");
    }

    if (await confirmM3("Restaurar Copia", "Isto borrará a base de datos actual e usará a copia subida. Continuar?", { danger: true })) {
        const formData = new FormData();
        formData.append("backup", fileInput.files[0]);

        try {
            const r = await fetch("/api/backup/restore", {
                method: "POST",
                headers: { "X-Client-ID": localStorage.getItem("clientId") || "" }, // if used
                body: formData
            });
            const result = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(result.error || "Erro ao restaurar");
            snack("Restauración completada. Recargando...", 3000, "success");
            setTimeout(() => location.reload(), 2000);
        } catch (e) {
            snack("Erro: " + e.message, 5000, "error");
        }
    }
});


// --- USER MANAGEMENT ---
let allUsers = [];
let settingsUsersPage = 1;

async function initUserMgr() {
    const root = el("panelUsuarios");
    if (!root) return; // Not admin or not present

    // Initial Load if active
    if (root.classList.contains("active")) {
        refreshUsers();
    }

    // Refresh when tab clicked
    const navUser = el("navUsuarios");
    if (navUser) {
        navUser.addEventListener("click", () => refreshUsers());
    }

    // New User Button
    el("btnNewUser")?.addEventListener("click", () => {
        const nu = el("nu"); if (nu) nu.value = "";
        const nfn = el("nfn"); if (nfn) nfn.value = "";
        const np = el("np"); if (np) np.value = "";
        const nr = el("nr"); if (nr) nr.value = "user";
        const msg = el("dlgUserMsg"); if (msg) msg.textContent = "";
        el("dlgUser")?.showModal();
    });

    // Create User
    el("btnUserCreate")?.addEventListener("click", async () => {
        const nu = el("nu")?.value;
        const nfn = el("nfn")?.value;
        const np = el("np")?.value;
        const nr = el("nr")?.value || "user";

        if (!nu || !np) {
            const msg = el("dlgUserMsg");
            if (msg) msg.textContent = "Faltan datos";
            return;
        }

        try {
            await api("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: nu, full_name: nfn, password: np, role: nr }) });
            el("dlgUser")?.close();
            snack("Usuario creado");
            refreshUsers();
        } catch (e) {
            const msg = el("dlgUserMsg"); if (msg) msg.textContent = e.message;
        }
    });

    el("btnUserCancel")?.addEventListener("click", () => el("dlgUser")?.close());

    // Delete User Dialog
    el("btnDelDo")?.addEventListener("click", async () => {
        if (!delUserId) return;
        try {
            await api(`/api/users/${delUserId}`, { method: "DELETE" });
            el("dlgDeleteUser")?.close();
            snack("Usuario eliminado");
            refreshUsers();
        } catch (e) {
            const dm = el("delMsg"); if (dm) dm.textContent = e.message;
        }
    });

    el("btnDelCancel")?.addEventListener("click", () => el("dlgDeleteUser")?.close());

    // Reset Password Dialog
    el("btnResetDo")?.addEventListener("click", async () => {
        if (!resetUserId) return;
        try {
            el("dlgResetUser")?.close();
            const r = await api(`/api/users/${resetUserId}/reset-password`, { method: "POST" });

            const rn = el("resetResultName");
            const on = el("resetName");
            if (rn && on) rn.textContent = on.textContent;

            const rp = el("resetResultPass"); if (rp) rp.textContent = r.tempPassword;

            el("dlgResetResult")?.showModal();
        } catch (e) { snack(e.message); }
    });

    el("btnResetCancel")?.addEventListener("click", () => el("dlgResetUser")?.close());

    // Copy Password
    el("btnCopyPass")?.addEventListener("click", () => {
        const rp = el("resetResultPass");
        if (rp) {
            navigator.clipboard.writeText(rp.textContent);
            snack("Copiado");
        }
    });

    el("btnResetOk")?.addEventListener("click", () => el("dlgResetResult")?.close());
}

async function refreshUsers() {
    const tbody = el("rowsUsers");
    if (!tbody) return;
    try {
        tbody.innerHTML = `<tr><td colspan="6" style="padding:20px;text-align:center;">Cargando...</td></tr>`;
        const u = (await api("/api/users")).users || [];
        allUsers = u;
        settingsUsersPage = 1;
        renderUsers();
    } catch (e) {
        tbody.innerHTML = `<tr><td colspan="6" class="danger" style="padding:20px;text-align:center;">${e.message}</td></tr>`;
    }
}

function renderUsers() {
    const rows = el("rowsUsers");
    const pageSize = 100;
    const pageCount = Math.max(1, Math.ceil(allUsers.length / pageSize));
    settingsUsersPage = Math.min(settingsUsersPage, pageCount);
    const visibleUsers = allUsers.slice((settingsUsersPage - 1) * pageSize, settingsUsersPage * pageSize);
    if (rows) {
        rows.innerHTML = visibleUsers.map(u => `
      <tr>
        <td><strong>${escapeHtml(u.username)}</strong></td>
        <td>${escapeHtml(u.full_name)}</td>
        <td>${escapeHtml(u.role)}</td>
        <td>${!u.disabled ? '<span class="pill" style="color:var(--c-success);border-color:var(--c-success);">Activo</span>' : '<span class="pill">Inactivo</span>'}</td>
        <td>${escapeHtml((u.created_at || "").slice(0, 10))}</td>
        <td>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-sm btn-outline" onclick="window.resetPw(${u.id}, '${escapeHtml(u.username)}')">Reset</button>
              <button type="button" class="btn btn-sm btn-danger" onclick="window.delUser(${u.id}, '${escapeHtml(u.username)}')">Del</button>
            </div>
        </td>
      </tr>
    `).join("");
    }
    const pagination = el("paginationSettingsUsers");
    if (pagination) {
        if (allUsers.length <= pageSize) pagination.replaceChildren();
        else {
            const first = (settingsUsersPage - 1) * pageSize + 1;
            const last = Math.min(settingsUsersPage * pageSize, allUsers.length);
            pagination.innerHTML = `<span class="records-pagination-count">${first}–${last} de ${allUsers.length}</span><div class="records-pagination-controls"><button class="btn btn-sm btn-outline-secondary" type="button" data-user-page="${settingsUsersPage - 1}" ${settingsUsersPage <= 1 ? "disabled" : ""} aria-label="Páxina anterior"><i class="bi bi-chevron-left"></i></button><span class="records-pagination-current">${settingsUsersPage} / ${pageCount}</span><button class="btn btn-sm btn-outline-secondary" type="button" data-user-page="${settingsUsersPage + 1}" ${settingsUsersPage >= pageCount ? "disabled" : ""} aria-label="Páxina seguinte"><i class="bi bi-chevron-right"></i></button></div>`;
            pagination.querySelectorAll("[data-user-page]").forEach(button => button.addEventListener("click", () => { settingsUsersPage = Number(button.dataset.userPage); renderUsers(); }));
        }
    }
}

// Global functions for inline onclick handlers
let delUserId = null;
window.delUser = (id, name) => {
    delUserId = id;
    const dn = el("delName"); if (dn) dn.textContent = name;
    const dm = el("delMsg"); if (dm) dm.textContent = "";
    el("dlgDeleteUser")?.showModal();
};

let resetUserId = null;
window.resetPw = (id, name) => {
    resetUserId = id;
    const n = el("resetName"); if (n) n.textContent = name;
    el("dlgResetUser")?.showModal();
};
