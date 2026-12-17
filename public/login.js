import { needsSetup } from "/auth.js";
import { loadAndApplyBranding, applyThemeMode, applyAccent } from "/branding.js";

applyThemeMode();
applyAccent();

const $ = (id) => document.getElementById(id);

function retUrl() {
  const u = new URL(location.href);
  return u.searchParams.get("return") || "/";
}

async function main() {
  await loadAndApplyBranding("Iniciar sesión");

  if (await needsSetup()) {
    $("setupHint")?.classList.remove("hidden");
  }

  const doLogin = async (e) => {
    if (e) e.preventDefault();
    $("msg").textContent = "";
    const username = $("username").value?.trim();
    const password = $("password").value ?? "";
    if (!username || !password) {
      $("msg").textContent = "Completa usuario e contrasinal.";
      return;
    }
    const btn = $("btnLogin");
    btn.disabled = true;
    try {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      if (!r.ok) {
        $("msg").textContent = "Credenciais incorrectas.";
        btn.disabled = false;
        return;
      }
      try { sessionStorage.removeItem("nexo_skip_ann_id"); } catch {}
      location.href = retUrl();
    } catch {
      $("msg").textContent = "Erro de conexión co servidor.";
      btn.disabled = false;
    }
  };

  $("loginForm").addEventListener("submit", doLogin);
}

main();
