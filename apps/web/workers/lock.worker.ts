// Makes and checks the device's verifier of the passcode (spec 05): argon2id, in a worker,
// so that the main thread is never held while it is worked out.
/// <reference lib="webworker" />
import { argon2id, argon2Verify } from "hash-wasm";

// 32 MiB and two passes: a few tens of milliseconds on a phone of the iPhone 13's class,
// inside the 250 ms the unlock is allowed.
const PARAMETERS = { parallelism: 1, iterations: 2, memorySize: 32_768, hashLength: 32 };

type Ask =
  | { id: number; kind: "make"; passcode: string }
  | { id: number; kind: "check"; passcode: string; verifier: string };

self.addEventListener("message", (event: MessageEvent<Ask>) => {
  const ask = event.data;
  void (async () => {
    try {
      if (ask.kind === "make") {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const verifier = await argon2id({
          ...PARAMETERS,
          password: ask.passcode,
          salt,
          outputType: "encoded",
        });
        self.postMessage({ id: ask.id, verifier });
      } else {
        const ok = await argon2Verify({ password: ask.passcode, hash: ask.verifier });
        self.postMessage({ id: ask.id, ok });
      }
    } catch {
      self.postMessage({ id: ask.id, ok: false });
    }
  })();
});
