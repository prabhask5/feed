// How a page calls `/api/v1`: the answer, or the failure in the API's own words.
import type { ApiErrorBody } from "@feed/shared/api";

export type Answer<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: ApiErrorBody["error"]["code"] | "offline";
      message: string;
      retryAfter?: number;
    };

export async function call<T>(path: string, body?: unknown): Promise<Answer<T>> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return {
      ok: false,
      code: "offline",
      message: "The server cannot be reached. Check the connection and try again.",
    };
  }
  const data = (await res.json().catch(() => null)) as (T & Partial<ApiErrorBody>) | null;
  if (res.ok && data) return { ok: true, data };
  return {
    ok: false,
    code: data?.error?.code ?? "internal_error",
    message: data?.error?.message ?? "Something went wrong on the server.",
    retryAfter: data?.error?.retry_after_seconds,
  };
}

/** A name for this device in the list of signed-in devices, and whether it is the installed app. */
export function thisDevice(): { name: string; kind: "web" | "pwa" } {
  const ua = navigator.userAgent;
  const machine = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Macintosh/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux/.test(ua)
              ? "Linux"
              : "A device";
  const browser = /Firefox\//.test(ua)
    ? "Firefox"
    : /Edg\//.test(ua)
      ? "Edge"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "a browser";
  const installed = matchMedia("(display-mode: standalone)").matches;
  return {
    name: installed ? `${machine}, the app` : `${machine}, ${browser}`,
    kind: installed ? "pwa" : "web",
  };
}
