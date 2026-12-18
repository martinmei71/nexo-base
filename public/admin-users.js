
import { requireAuthOrRedirect, fetchMe } from "/auth.js";

document.addEventListener("DOMContentLoaded", async () => { 
  const user = await requireAuthOrRedirect(); 
  if (user) {
    let savedTheme = user.theme || localStorage.getItem("holotracking_theme") || "auto";
    let savedColor = user.accent_color || localStorage.getItem("holotracking_accent") || "#8b6cef";
    let savedRgb = user.accent_color_rgb || localStorage.getItem("holotracking_accent_rgb") || "139, 108, 239";
    applyTheme(savedTheme);
    applyAccentColor(savedColor, savedRgb);
  }
});

function applyTheme(th) {
    localStorage.setItem("holotracking_theme", th);
    const update = () => {
        let actual = th;
        if (th === "auto") actual = window.matchMedia('(prefers-color-scheme: dark)').matches ? "dark" : "light";
        document.documentElement.setAttribute("data-theme", actual);
    };
    update();
}

function applyAccentColor(color, rgb) {
    const c = color || "#8b6cef";
    const r = rgb || "139, 108, 239";
    localStorage.setItem("holotracking_accent", c);
    localStorage.setItem("holotracking_accent_rgb", r);
    document.documentElement.style.setProperty('--accent', c);
    document.documentElement.style.setProperty('--theme-primary', c);
    document.documentElement.style.setProperty('--theme-primary-rgb', r);
    document.documentElement.style.setProperty('--bs-primary', c);
    document.documentElement.style.setProperty('--bs-primary-rgb', r);
}

function el(id) { return document.getElementById(id); }
function esc(s) { return (s ?? "").toString().replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[m])); }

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
  try {
    const r = await fetch(url, opts);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Erro API");
    return d;
  } catch (e) { throw e; }
}

let allUsers = [];
let usersPage = 1;

(async function () {
  await refresh();
})();

async function refresh() {
  try {
    el("rows").innerHTML = `<tr><td colspan="6" style="padding:20px;text-align:center;">Cargando...</td></tr>`;
    const u = (await api("/api/users")).users || [];
    allUsers = u;
    usersPage = 1;
    render();
  } catch (e) {
    el("rows").innerHTML = `<tr><td colspan="6" class="danger">${e.message}</td></tr>`;
  }
}


function render() {
  const rows = el("rows");
  const pageSize = 100;
  const pageCount = Math.max(1, Math.ceil(allUsers.length / pageSize));
  usersPage = Math.min(usersPage, pageCount);
  const visibleUsers = allUsers.slice((usersPage - 1) * pageSize, usersPage * pageSize);
  if (rows) {
    rows.innerHTML = visibleUsers.map(u => `
      <tr>
        <td><strong>${esc(u.username)}</strong></td>
        <td>${esc(u.full_name)}</td>
        <td>${esc(u.role)}</td>
        <td>${u.active ? '<span class="pill" style="color:var(--c-success);border-color:var(--c-success);">Activo</span>' : '<span class="pill">Inactivo</span>'}</td>
        <td>${esc((u.created_at || "").slice(0, 10))}</td>
        <td>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-sm btn-outline" onclick="resetPw(${u.id}, '${esc(u.username)}')">Reset</button>
              <button type="button" class="btn btn-sm btn-danger" onclick="delUser(${u.id}, '${esc(u.username)}')">Del</button>
            </div>
        </td>
      </tr>
    `).join("");
  }
  const pagination = el("paginationAdminUsers");
  if (pagination) {
    if (allUsers.length <= pageSize) pagination.replaceChildren();
    else {
      const first = (usersPage - 1) * pageSize + 1;
      const last = Math.min(usersPage * pageSize, allUsers.length);
      pagination.innerHTML = `<span class="records-pagination-count">${first}–${last} de ${allUsers.length}</span><div class="records-pagination-controls"><button class="btn btn-sm btn-outline-secondary" type="button" data-user-page="${usersPage - 1}" ${usersPage <= 1 ? "disabled" : ""} aria-label="Páxina anterior"><i class="bi bi-chevron-left"></i></button><span class="records-pagination-current">${usersPage} / ${pageCount}</span><button class="btn btn-sm btn-outline-secondary" type="button" data-user-page="${usersPage + 1}" ${usersPage >= pageCount ? "disabled" : ""} aria-label="Páxina seguinte"><i class="bi bi-chevron-right"></i></button></div>`;
      pagination.querySelectorAll("[data-user-page]").forEach(button => button.addEventListener("click", () => { usersPage = Number(button.dataset.userPage); render(); }));
    }
  }
  // Attach safely
  window.resetPw = resetPw;
  window.delUser = delUser;
}

const btnBack = el("btnBack");
if (btnBack) btnBack.addEventListener("click", () => { window.location.href = "/"; });

const btnNew = el("btnNew");
if (btnNew) {
  btnNew.addEventListener("click", () => {
    const nu = el("nu"); if (nu) nu.value = "";
    const nfn = el("nfn"); if (nfn) nfn.value = "";
    const np = el("np"); if (np) np.value = "";
    const nr = el("nr"); if (nr) nr.value = "user";
    const msg = el("dlgMsg"); if (msg) msg.textContent = "";
    const dlg = el("dlg"); if (dlg) dlg.showModal();
  });
}

const btnCancel = el("btnCancel");
if (btnCancel) btnCancel.addEventListener("click", () => { const d = el("dlg"); if (d) d.close(); });

const btnCreate = el("btnCreate");
if (btnCreate) {
  btnCreate.addEventListener("click", async () => {
    const nu = el("nu"); const u = nu ? nu.value : "";
    const nfn = el("nfn"); const fn = nfn ? nfn.value : "";
    const np = el("np"); const p = np ? np.value : "";
    const nr = el("nr"); const r = nr ? nr.value : "user";

    if (!u || !p) {
      const msg = el("dlgMsg");
      if (msg) msg.textContent = "Faltan datos";
      return;
    }

    try {
      await api("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: u, full_name: fn, password: p, role: r }) });
      const dlg = el("dlg"); if (dlg) dlg.close();
      snack("Usuario creado");
      refresh();
    } catch (e) {
      const msg = el("dlgMsg"); if (msg) msg.textContent = e.message;
    }
  });
}

// Delete
let delId = null;
function delUser(id, name) {
  delId = id;
  const dn = el("delName"); if (dn) dn.textContent = name;
  const dm = el("delMsg"); if (dm) dm.textContent = "";
  const d = el("dlgDelete"); if (d) d.showModal();
}

const btnDelCancel = el("btnDelCancel");
if (btnDelCancel) btnDelCancel.addEventListener("click", () => { const d = el("dlgDelete"); if (d) d.close(); });

const btnDelDo = el("btnDelDo");
if (btnDelDo) {
  btnDelDo.addEventListener("click", async () => {
    if (!delId) return;
    try {
      await api(`/api/users/${delId}`, { method: "DELETE" });
      const d = el("dlgDelete"); if (d) d.close();
      snack("Usuario eliminado");
      refresh();
    } catch (e) {
      const dm = el("delMsg"); if (dm) dm.textContent = e.message;
    }
  });
}

// Reset
let resetId = null;
function resetPw(id, name) {
  resetId = id;
  const n = el("resetName"); if (n) n.textContent = name;
  const d = el("dlgReset"); if (d) d.showModal();
}

const btnResetCancel = el("btnResetCancel");
if (btnResetCancel) btnResetCancel.addEventListener("click", () => { const d = el("dlgReset"); if (d) d.close(); });

const btnResetDo = el("btnResetDo");
if (btnResetDo) {
  btnResetDo.addEventListener("click", async () => {
    if (!resetId) return;
    try {
      const d = el("dlgReset"); if (d) d.close();
      const r = await api(`/api/users/${resetId}/reset-password`, { method: "POST" });

      const rn = el("resetResultName");
      const on = el("resetName");
      if (rn && on) rn.textContent = on.textContent;

      const rp = el("resetResultPass"); if (rp) rp.textContent = r.tempPassword;

      const dr = el("dlgResetResult"); if (dr) dr.showModal();
    } catch (e) { snack(e.message); }
  });
}

const btnCopyPass = el("btnCopyPass");
if (btnCopyPass) {
  btnCopyPass.addEventListener("click", () => {
    const rp = el("resetResultPass");
    if (rp) {
      navigator.clipboard.writeText(rp.textContent);
      snack("Copiado");
    }
  });
}

const btnResetOk = el("btnResetOk");
if (btnResetOk) btnResetOk.addEventListener("click", () => { const d = el("dlgResetResult"); if (d) d.close(); });
