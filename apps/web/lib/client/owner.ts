// A call to `/api/v1` made as the signed-in owner (the few things a page asks of the server
// itself: tokens, the push subscription, meaning). Nothing when there is no network or no
// session, so that the caller can say so.
export async function asOwner(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<Response | undefined> {
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token } = (await session.json()) as { access_token: string };
    return await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    return undefined;
  }
}
