// How many thoughts the server has, for the first time on a device: the count alone is asked for.
export async function howMany(): Promise<number | undefined> {
  try {
    const session = await fetch("/api/v1/auth/session", { cache: "no-store" });
    if (!session.ok) return undefined;
    const { access_token, supabase_url, anon_key } = (await session.json()) as {
      access_token: string;
      supabase_url: string;
      anon_key: string;
    };
    const answer = await fetch(`${supabase_url}/rest/v1/fd_thoughts?select=id&deleted_at=is.null`, {
      method: "HEAD",
      headers: {
        apikey: anon_key,
        Authorization: `Bearer ${access_token}`,
        Prefer: "count=exact",
      },
    });
    const total = Number(answer.headers.get("content-range")?.split("/")[1]);
    return answer.ok && Number.isFinite(total) ? total : undefined;
  } catch {
    return undefined;
  }
}
