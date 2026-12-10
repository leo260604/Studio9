import { env } from "../../config/env.js";

/**
 * Schlanker Microsoft-Graph-Client (Client-Credentials-Flow, App-Berechtigungen).
 * Wird nur aktiv, wenn ENTRA_TENANT_ID, ENTRA_CLIENT_ID und ENTRA_CLIENT_SECRET gesetzt sind.
 * Es werden keine Zugangsdaten im Code hinterlegt – siehe docs/microsoft-365.md.
 */
export function isGraphConfigured() {
  return Boolean(env.ENTRA_TENANT_ID && env.ENTRA_CLIENT_ID && env.ENTRA_CLIENT_SECRET);
}

let cached: { token: string; expiresAt: number } | null = null;

async function getAppToken(): Promise<string> {
  if (!isGraphConfigured()) throw new Error("Microsoft Graph ist nicht konfiguriert.");
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const body = new URLSearchParams({
    client_id: env.ENTRA_CLIENT_ID!,
    client_secret: env.ENTRA_CLIENT_SECRET!,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(env.ENTRA_TENANT_ID!)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!res.ok) throw new Error(`Token-Anforderung fehlgeschlagen (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cached = { token: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return cached.token;
}

export async function graphRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getAppToken();
  const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Graph ${method} ${path} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}
