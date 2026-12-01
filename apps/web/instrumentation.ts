/** Runs once when the server starts: applies RESET_PASSCODE and brings the database up to date. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { demoOnly } = await import("@/lib/server/mode");
  if (demoOnly()) return;
  const { boot } = await import("@/lib/server/boot");
  await boot();
}
