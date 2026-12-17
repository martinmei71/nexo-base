

let CURRENT_USER = null;

function qs(name) {
  const u = new URL(window.location.href);
  return u.searchParams.get(name);
}

export function getCurrentUser() {
  return CURRENT_USER;
}

export async function fetchMe() {
  const r = await fetch("/api/auth/me", { headers: { "Accept": "application/json" } });
  if (!r.ok) return null;
  const j = await r.json();
  CURRENT_USER = j.user || null;
  return CURRENT_USER;
}

export async function needsSetup() {
  const r = await fetch("/api/auth/needs-setup", { headers: { "Accept": "application/json" } });
  if (!r.ok) return false;
  const j = await r.json();
  return !!j.needsSetup;
}

export async function requireAuthOrRedirect() {
  const me = await fetchMe();
  if (me) return me;

  // If no users exist, go to setup
  if (await needsSetup()) {
    if (!location.pathname.endsWith("/setup.html")) {
      const ret = encodeURIComponent(location.pathname + location.search + location.hash);
      location.href = `/setup.html?return=${ret}`;
    }
    return null;
  }

  if (!location.pathname.endsWith("/login.html")) {
    const ret = encodeURIComponent(location.pathname + location.search + location.hash);
    location.href = `/login.html?return=${ret}`;
  }
  return null;
}

export async function apiFetch(url, opts = {}) {
  const o = { ...opts };
  o.headers = { "Accept": "application/json", ...(o.headers || {}) };
  const r = await fetch(url, o);
  if (r.status === 401) {
    await requireAuthOrRedirect();
    throw new Error("unauthorized");
  }
  return r;
}
