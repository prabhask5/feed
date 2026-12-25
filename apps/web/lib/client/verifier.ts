// The page's side of the lock worker: started the first time it is needed, kept after that.
let worker: Worker | undefined;
let next = 0;
const waiting = new Map<number, (answer: { verifier?: string; ok?: boolean }) => void>();

function ask(message: Record<string, unknown>): Promise<{ verifier?: string; ok?: boolean }> {
  if (!worker) {
    worker = new Worker("/demo/workers/lock.js");
    worker.addEventListener(
      "message",
      (event: MessageEvent<{ id: number; verifier?: string; ok?: boolean }>) => {
        waiting.get(event.data.id)?.(event.data);
        waiting.delete(event.data.id);
      },
    );
  }
  const id = ++next;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    (worker as Worker).postMessage({ ...message, id });
  });
}

/** Starts the worker ahead of the first passcode, so that the first check does not wait for it. */
export function warm(): void {
  void ask({ kind: "check", passcode: "", verifier: "" });
}

export async function makeVerifier(passcode: string): Promise<string> {
  return (await ask({ kind: "make", passcode })).verifier ?? "";
}

export async function checkVerifier(passcode: string, verifier: string): Promise<boolean> {
  return (await ask({ kind: "check", passcode, verifier })).ok === true;
}
