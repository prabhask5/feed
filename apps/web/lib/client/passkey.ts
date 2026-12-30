// Passkeys on the page's side (spec 05): the browser makes one and signs with one, and shows its own
// window for it. Nothing here knows whether a signature is good, but for the lock of the app, which is
// a screen before what the device has already and has no server to ask.
import type { Passkey } from "@feed/shared/api";
import { isDemo } from "./demo";
import { readLock, updateLock } from "./lock";
import { asOwner } from "./owner";

type Json = Record<string, unknown>;
type Listed = { id: string; transports?: string[] };

/** A browser gives them only to a page it trusts, and at a name, not at a number. (The demo's are its own.) */
export const canHavePasskeys = (): boolean =>
  isDemo() ||
  (isSecureContext && "PublicKeyCredential" in window && !/^[\d.]+$|:/.test(location.hostname));

const bytes = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (each) => each.charCodeAt(0));
const text = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const listed = (all: unknown) =>
  ((all as Listed[] | undefined) ?? []).map(({ id, transports }) => ({
    type: "public-key" as const,
    id: bytes(id),
    transports: transports as AuthenticatorTransport[] | undefined,
  }));
/** Everything a credential holds, with its bytes as text. */
const asJson = (credential: PublicKeyCredential): Json => {
  const response = credential.response as AuthenticatorResponse & Record<string, unknown>;
  const held: Json = {};
  for (const name of [
    "clientDataJSON",
    "attestationObject",
    "authenticatorData",
    "signature",
    "userHandle",
  ])
    if (response[name] instanceof ArrayBuffer) held[name] = text(response[name]);
  const { getTransports } = response as unknown as AuthenticatorAttestationResponse;
  if (getTransports) held.transports = getTransports.call(response);
  return {
    id: credential.id,
    rawId: credential.id,
    type: credential.type,
    response: held,
    clientExtensionResults: credential.getClientExtensionResults(),
  };
};
/** The browser's window was closed, or it had none to give: nobody has to be told what they did. */
const orNothing = <T>(asked: Promise<T>): Promise<T | undefined> => asked.catch(() => undefined);

/** Has the browser sign with a passkey of this address. Nothing when it was left. */
export async function signWithPasskey(options: Json): Promise<Json | undefined> {
  const found = await orNothing(
    navigator.credentials.get({
      publicKey: {
        ...(options as unknown as PublicKeyCredentialRequestOptions),
        challenge: bytes(options.challenge as string),
        allowCredentials: listed(options.allowCredentials),
      },
    }),
  );
  return found ? asJson(found as PublicKeyCredential) : undefined;
}

/**
 * Whether whoever is there has one of the owner's passkeys, for the lock (spec 05). It works with no
 * signal: the browser has looked at their face, their finger or their code, and that is all it is for.
 */
export async function hasPasskey(ids: readonly string[]): Promise<boolean> {
  const found = await signWithPasskey({
    challenge: text(crypto.getRandomValues(new Uint8Array(32)).buffer),
    rpId: location.hostname,
    userVerification: "required",
    allowCredentials: ids.map((id) => ({ id })),
  });
  return found !== undefined && ids.includes(found.id as string);
}

export async function readPasskeys(): Promise<Passkey[] | undefined> {
  const answer = await asOwner("/auth/passkeys");
  if (!answer?.ok) return undefined;
  const { passkeys } = (await answer.json()) as { passkeys: Passkey[] };
  // The lock of this device takes the same ones.
  if (readLock())
    updateLock({
      passkeys: passkeys.filter((each) => each.host === location.hostname).map(({ id }) => id),
    });
  return passkeys;
}

/** Makes one for this address. `left`: the browser's window was closed. */
export async function addPasskey(name: string): Promise<"added" | "left" | "failed" | "known"> {
  const asked = await asOwner("/auth/passkeys/options", { method: "POST" });
  if (!asked?.ok) return "failed";
  const options = (await asked.json()) as Json;
  const user = options.user as { id: string };
  const made = await navigator.credentials
    .create({
      publicKey: {
        ...(options as unknown as PublicKeyCredentialCreationOptions),
        challenge: bytes(options.challenge as string),
        user: { ...(user as unknown as PublicKeyCredentialUserEntity), id: bytes(user.id) },
        excludeCredentials: listed(options.excludeCredentials),
      },
    })
    .catch((error: Error) => error);
  // (Nothing is said to whoever closed the browser's window. That there is one already is an answer.)
  if (!made || made instanceof Error) return made?.name === "InvalidStateError" ? "known" : "left";
  const answer = await asOwner("/auth/passkeys", {
    method: "POST",
    body: { response: asJson(made as PublicKeyCredential), name },
  });
  if (!answer?.ok) return "failed";
  await readPasskeys();
  return "added";
}

export async function removePasskey(id: string): Promise<boolean> {
  const answer = await asOwner(`/auth/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
  return answer?.ok === true;
}
