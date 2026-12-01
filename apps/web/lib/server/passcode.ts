import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { argon2id, argon2Verify } from "hash-wasm";

// argon2id with OWASP's recommended parameters (19 MiB, 2 passes), in WebAssembly: the same
// code on every processor the image is built for, with nothing compiled per machine.
const PARAMETERS = { parallelism: 1, iterations: 2, memorySize: 19_456, hashLength: 32 };

export const PASSCODE_MIN = 6;
const PASSCODE_MAX = 128;

/** Six or more digits, or a phrase of six or more characters. */
export function isValidPasscode(passcode: string): boolean {
  return passcode.length >= PASSCODE_MIN && passcode.length <= PASSCODE_MAX;
}

/**
 * What the sign-in screen needs to know to draw itself: a pad with a dot for each digit, or
 * a line to write a phrase on. For a phrase the length is not kept.
 */
export interface PasscodeShape {
  kind: "digits" | "phrase";
  length: number | null;
}

export function shapeOf(passcode: string): PasscodeShape {
  return /^\d+$/.test(passcode) && passcode.length <= 12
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

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
