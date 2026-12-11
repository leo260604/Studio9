/** Schlanker API-Client: Cookies (Session) werden mitgesendet, Fehler einheitlich als ApiError geworfen. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Demo-Build (VITE_DEMO=true): Anfragen gehen an das simulierte Backend im Browser statt an den Server. */
export const IS_DEMO = import.meta.env.VITE_DEMO === "true";

async function demoRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { demoRequest: handle } = await import("@/demo/server");
  const { status, data } = await handle(method, path, body === undefined ? undefined : JSON.parse(JSON.stringify(body)));
  if (status === 204) return undefined as T;
  if (status >= 400) {
    const err = (data as { error?: { code?: string; message?: string; details?: { fieldErrors?: Record<string, string> } } }).error ?? {};
    throw new ApiError(status, err.code ?? "ERROR", err.message ?? "Unbekannter Fehler.", err.details?.fieldErrors ?? {});
  }
  return JSON.parse(JSON.stringify(data)) as T;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (IS_DEMO) return demoRequest<T>(method, path, body);
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: "include",
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "NETWORK", "Keine Verbindung zum Server. Bitte prüfe deine Netzwerkverbindung.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new ApiError(res.status, err.code ?? "ERROR", err.message ?? "Unbekannter Fehler.", err.details?.fieldErrors ?? {});
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body: unknown = {}) => request<T>("POST", path, body),
  put: <T>(path: string, body: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
};

export function qs(params: Record<string, string | number | undefined | null>) {
  const s = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") s.set(k, String(v));
  const str = s.toString();
  return str ? `?${str}` : "";
}
