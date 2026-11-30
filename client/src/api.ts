export class ApiError extends Error { constructor(public status: number, message: string, public code = "") { super(message); } }

/** All API calls go through here: same-origin cookies + the anti-CSRF header the server requires. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-hbt": "1" };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.body); }
  const r = await fetch("/api" + path, { method: opts.method ?? (body ? "POST" : "GET"), headers, body, credentials: "same-origin" });
  const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok) throw new ApiError(r.status, data?.error ?? `Request failed (${r.status})`, data?.code);
  return data as T;
}

export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const del = <T = any>(path: string) => api<T>(path, { method: "DELETE" });
export const put = <T = any>(path: string, body: unknown) => api<T>(path, { method: "PUT", body });

export async function uploadFile(file: File): Promise<{ id: number; url: string }> {
  const form = new FormData();
  form.append("file", file);
  return api("/files", { method: "POST", form });
}

export const money = (cents: number) => "$" + (cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 });
/** Exact dollars and cents, for prices and payments. */
export const usd = (cents: number) => "$" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const ago = (d: string | Date) => {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};
export const when = (d: string | Date) => new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
