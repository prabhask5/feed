/** True when the instance serves only the demo archive (`FEED_DEMO_ONLY=true`). */
export function demoOnly(): boolean {
  // Read through a computed key so the value is the server's at run time, not the build's.
  const name = "FEED_DEMO_ONLY";
  return process.env[name] === "true";
}
