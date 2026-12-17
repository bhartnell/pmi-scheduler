/** A date the Year grid may act on: complete YYYY-MM-DD with a year from 2000 to 2100. */
export function isPlausibleDate(v: string): boolean {
  const m = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const y = Number(m[1]);
  return y >= 2000 && y <= 2100;
}
