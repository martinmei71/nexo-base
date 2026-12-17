import { loadAndApplyBranding, applyThemeMode, applyAccent } from "/branding.js";

applyThemeMode();
applyAccent();

const $ = (id) => document.getElementById(id);

function retUrl() {
  const u = new URL(location.href);
  return u.searchParams.get("return") || "/";
}

async function main() {
  await loadAndApplyBranding("Configuración inicial");

  const r0 = await fetch("/api/auth/needs-setup");
  const j0 = await r0.json();
  if (!j0.needsSetup) {
    location.href = "/login.html?return=" + encodeURIComponent(retUrl());
    return;
  }

  const doCreate = async () => {
    $("msg").textContent = "";
    const button = $("btnCreate");
    button.disabled = true;
    button.textContent = "Creando conta…";
    try {
      const r = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      if (!r.ok) {
        const t = await r.json().catch(() => ({}));
        if (t.error === "already_initialized") {
          location.href = "/login.html?return=" + encodeURIComponent(retUrl());
          return;
        }
        throw new Error(t.error || "Non se puido crear a conta.");
      }
      location.href = retUrl();
    } catch (error) {
      $("msg").textContent = error.message || "Non se puido crear a conta.";
      button.disabled = false;
      button.textContent = "Crear conta admin";
    }
  };

  $("btnCreate").addEventListener("click", doCreate);
}

main();
