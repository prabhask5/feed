// Unlocking with the device's own check of who is holding it (Face ID, Touch ID), through
// WebAuthn. The passkey never leaves the device and is checked by nobody else: like the
// passcode's verifier it opens the privacy screen and nothing more (spec 05).

const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const bytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

/** Whether this device can check who is holding it. */
export async function passkeyAvailable(): Promise<boolean> {
  try {
    return (
      (await window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.()) === true
    );
  } catch {
    return false;
  }
}

/** Makes this device's passkey. Gives its id, or null when the owner or the device said no. */
export async function createPasskey(): Promise<string | null> {
  try {
    const made = await navigator.credentials.create({
      publicKey: {
        rp: { name: "Feed" },
        user: {
          id: crypto.getRandomValues(new Uint8Array(16)),
          name: "owner",
          displayName: "Feed",
        },
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "discouraged",
        },
        attestation: "none",
        timeout: 60_000,
      },
    });
    return made ? b64((made as PublicKeyCredential).rawId) : null;
  } catch {
    return null;
  }
}

/** Asks the device to check who is holding it. True when it did, and it is the owner. */
export async function checkPasskey(id: string): Promise<boolean> {
  try {
    const got = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: "public-key", id: bytes(id), transports: ["internal"] }],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return got !== null && b64((got as PublicKeyCredential).rawId) === id;
  } catch {
    return false;
  }
}
