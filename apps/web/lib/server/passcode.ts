import { createHash, randomBytes } from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";

// argon2id with OWASP's recommended parameters (19 MiB, 2 passes), in WebAssembly: the same
// code on every processor the image is built for, with nothing compiled per machine.
const PARAMETERS = { parallelism: 1, iterations: 2, memorySize: 19_456, hashLength: 32 };

/** Six to twelve digits. */
export const isPasscode = (passcode: string): boolean => /^\d{6,12}$/.test(passcode);
/** The longest that is looked at: a passcode was a phrase once, and one of those still lets its owner in. */
export const LONGEST = 128;

/**
 * What the passcode's page needs to know to draw itself: how many digits. A phrase is one from before
 * passcodes were digits only: it is taken once more, and then a passcode is chosen.
 */
export interface PasscodeShape {
  kind: "digits" | "phrase";
  length: number | null;
}

export function shapeOf(passcode: string): PasscodeShape {
  return isPasscode(passcode)
    ? { kind: "digits", length: passcode.length }
    : { kind: "phrase", length: null };
}

export function hashPasscode(passcode: string): Promise<string> {
  return argon2id({
    ...PARAMETERS,
    password: passcode,
    salt: randomBytes(16),
    outputType: "encoded",
  });
}

export async function verifyPasscode(passcodeHash: string, passcode: string): Promise<boolean> {
  try {
    return await argon2Verify({ password: passcode, hash: passcodeHash });
  } catch {
    return false;
  }
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}
