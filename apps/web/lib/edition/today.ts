// The owner's date now, on the clock of this device.
const two = (n: number) => String(n).padStart(2, "0");

export function todayHere(now = new Date()): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
/** Minutes since midnight. */
export const minutesHere = (now = new Date()): number => now.getHours() * 60 + now.getMinutes();
