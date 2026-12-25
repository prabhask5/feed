// Demo mode (spec 18), as the app sees it: the same app, under `/demo`, on an invented journal and an
// invented server that live in this tab. The rule is absolute: a page in demo mode
// reads and changes nothing of the owner's, on this device or on their server.

/**
 * `on`: switched on, in this tab. `only`: the whole instance is the demo, and there is no way out of
 * it. `bare`: without its slip, for taking pictures.
 */
export type DemoMode = "on" | "only" | "bare";

/** Said once, before the page is painted (`DEMO_SCRIPT`), and true for as long as the page is open. */
export const demoMode = () =>
  globalThis.document?.documentElement.dataset.demo as DemoMode | undefined;
export const isDemo = (): boolean => demoMode() !== undefined;

/** What the addresses of the app begin with. */
export const base = (): string => (isDemo() ? "/demo" : "");

/** Where a page keeps what is this device's own: in the demo, only in this tab. */
export const kept = (): Storage => (isDemo() ? sessionStorage : localStorage);

/** Where one signs in: a page of its own, and in the demo one that is put over the app. */
export const TO_SIGN_IN = "fd-demo-sign-in";
export function toSignIn(next = ""): void {
  if (isDemo()) dispatchEvent(new Event(TO_SIGN_IN));
  else location.assign(`/signin${next && `?next=${encodeURIComponent(next)}`}`);
}
