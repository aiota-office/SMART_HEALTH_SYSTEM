import { useAuth } from "../stores/auth";
import { saveBlob } from "../utils/measure";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Detail {
  loc?: (string | number)[];
  msg?: string;
}

function describe(detail: unknown, fallback: string): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return (detail as Detail[]).map((d) => `${d.loc?.slice(-1)[0] ?? "field"}: ${d.msg ?? "invalid"}`).join("; ");
  }
  return fallback;
}

async function request(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = useAuth.getState().token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { ...init, headers, body });
  } catch {
    throw new ApiError(0, "Cannot reach the lab server. Check the network connection.");
  }
  if (res.status === 401 && token) useAuth.getState().clear();
  if (!res.ok) {
    let message = res.statusText || `Request failed (${res.status})`;
    try {
      message = describe((await res.json()).detail, message);
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
  }
  return res;
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const res = await request(path, init);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const post = <T>(path: string, json?: unknown) => api<T>(path, { method: "POST", json: json ?? {} });
export const patch = <T>(path: string, json: unknown) => api<T>(path, { method: "PATCH", json });
export const put = <T>(path: string, json: unknown) => api<T>(path, { method: "PUT", json });
export const del = (path: string) => api<void>(path, { method: "DELETE" });

export async function download(path: string, fallbackName: string): Promise<void> {
  const res = await request(path);
  const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "");
  saveBlob(await res.blob(), match?.[1] ?? fallbackName);
}
