/**
 * Pure helper for the schedule views: turn the no-class ranges (breaks +
 * holidays, from /api/scheduling/planner/no-class-days) into one short line
 * per date, "No class - <label>". Read-only; changes no data.
 */
export interface NoClassRangeLike {
  start_date: string;
  end_date: string;
  label?: string | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function addDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

/** date (YYYY-MM-DD) -> "No class - Label" (labels joined with " / " when several overlap). Only dates inside [start, end]. */
export function noClassTextByDate(
  ranges: NoClassRangeLike[] | null | undefined,
  start: string,
  end: string
): Record<string, string> {
  const out: Record<string, string[]> = {};
  if (!Array.isArray(ranges) || !DATE.test(start) || !DATE.test(end) || end < start) return {};
  for (const r of ranges) {
    if (!r || !DATE.test(r.start_date) || !DATE.test(r.end_date) || r.end_date < r.start_date) continue;
    const label = (r.label ?? '').trim();
    let d = r.start_date < start ? start : r.start_date;
    const last = r.end_date > end ? end : r.end_date;
    // Hard cap so a bad range can never loop for long.
    for (let i = 0; d <= last && i < 400; i++, d = addDay(d)) {
      const list = (out[d] ??= []);
      const key = label || '';
      if (!list.includes(key)) list.push(key);
    }
  }
  const text: Record<string, string> = {};
  for (const [date, labels] of Object.entries(out)) {
    const named = labels.filter(Boolean);
    text[date] = named.length ? `No class - ${named.join(' / ')}` : 'No class';
  }
  return text;
}
