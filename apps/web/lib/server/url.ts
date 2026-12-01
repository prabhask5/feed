/** The base URL of a Supabase, from whatever was pasted: a trailing slash or `/rest/v1` is dropped. */
export function normalizeSupabaseUrl(raw: string): string | null {
  const value = raw
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(rest|auth|realtime|storage)\/v1$/, "");
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}
