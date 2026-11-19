import { toast } from "sonner";

export const ADMIN_HOME = "/admin";
export const ADMIN_LOGIN = "/admin-login";

/** Accepts only same-origin, in-app paths (blocks //host, /\host, absolute URLs, control chars). */
export function sanitizeRedirect(value: unknown): string {
  if (typeof value !== "string") return ADMIN_HOME;
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return ADMIN_HOME;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return ADMIN_HOME;
  if (value === ADMIN_LOGIN || value.startsWith(`${ADMIN_LOGIN}?`) || value.startsWith(`${ADMIN_LOGIN}/`)) {
    return ADMIN_HOME;
  }
  return value;
}

function isAdminApi(input: RequestInfo | URL): boolean {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    const u = new URL(raw, window.location.origin);
    return (
      u.origin === window.location.origin &&
      (u.pathname.startsWith("/api/admin/") || u.pathname.startsWith("/api/careers/admin/"))
    );
  } catch {
    return false;
  }
}

let redirecting = false;

/** Session expired: toast once, then send the user to the login page. */
export function handleSessionExpired(): void {
  if (redirecting || typeof window === "undefined") return;
  redirecting = true;
  toast.error("Your session has expired. Please sign in again.");
  const back = encodeURIComponent(sanitizeRedirect(window.location.pathname + window.location.search));
  window.setTimeout(() => window.location.assign(`${ADMIN_LOGIN}?redirect=${back}`), 900);
}

/** Wraps window.fetch so a 401 from any admin API triggers handleSessionExpired. Returns an uninstall fn. */
export function installAdminUnauthorizedHandler(): () => void {
  const original = window.fetch;
  window.fetch = async (input, init) => {
    const res = await original(input, init);
    if (res.status === 401 && isAdminApi(input)) handleSessionExpired();
    return res;
  };
  return () => {
    window.fetch = original;
  };
}

export async function adminLogout(): Promise<void> {
  try {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  } finally {
    window.location.assign(ADMIN_LOGIN);
  }
}
