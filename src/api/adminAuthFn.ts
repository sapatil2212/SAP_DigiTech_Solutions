import { createServerFn } from "@tanstack/react-start";

export interface AdminSessionResult {
  authenticated: boolean;
  email: string | null;
}

// Read-only session check used by route beforeLoad (works for SSR and client navigation).
// It only reads the request cookie; login/logout go through /api/auth/*.
export const getAdminSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<AdminSessionResult> => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { getAdminSession: readSession } = await import("../server/adminAuth");
    const session = readSession(getRequest());
    return { authenticated: !!session, email: session?.email ?? null };
  },
);
