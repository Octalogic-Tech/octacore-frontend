/** Working days as the service counts them: whole ("5") or with a half ("0.5", "2.5"). */
export function formatDays(days: number): string {
  return Number.isInteger(days) ? String(days) : days.toFixed(1);
}

/**
 * A balance in days: one decimal ("2.0"), or two when a monthly rate needs them ("0.75"), so it never
 * reads as a different number. It may be negative; a figure that rounds to nothing is "0.0", never "-0.0".
 */
export function formatBalance(days: number): string {
  const text = (Math.round(days * 100) / 100).toFixed(2).replace(/0$/, '');
  return text === '-0.0' ? '0.0' : text;
}
