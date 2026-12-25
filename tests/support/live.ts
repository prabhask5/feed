// A client that listens to `GET /live` (spec 22), as a program with no EventSource does.
export interface Heard {
  name: string;
  seq: number;
  at: number;
}
export async function listenLive(address: string, headers: Record<string, string>) {
  const line = new AbortController();
  const answer = await fetch(`${address}/api/v1/live`, { headers, signal: line.signal });
  const heard: Heard[] = [];
  let over = false;
  const reading = (async () => {
    if (!answer.ok || !answer.body) return;
    let text = "";
    for await (const piece of answer.body.pipeThrough(new TextDecoderStream())) {
      text += piece;
      for (let end; (end = text.indexOf("\n\n")) >= 0; text = text.slice(end + 2)) {
        const [, name, data] = /^event: (\w+)\ndata: (.+)$/.exec(text.slice(0, end)) ?? [];
        if (name && data)
          heard.push({ name, at: Date.now(), ...(JSON.parse(data) as { seq: number }) });
      }
    }
  })()
    .catch(() => undefined)
    .finally(() => (over = true));
  return {
    status: answer.status,
    headers: answer.headers,
    heard,
    isOver: () => over,
    hangUp: async () => {
      line.abort();
      await reading;
    },
  };
}
