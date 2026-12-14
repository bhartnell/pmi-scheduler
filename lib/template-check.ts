/**
 * Template check for /admin/semester-setup: compare a semester's course
 * template with what a past group REALLY ran (its schedule blocks).
 *
 * Pure: no DB, no clock, no React, no sibling imports (tests run under plain
 * `node --test`). Nothing here guesses. When the data cannot settle a course
 * the line is `could_not_tell` and is never offered as an update.
 *
 * Rules (from the Step 1 read of live data, Group 13 / 14 / 15):
 *  - A block counts as the regular weekly pattern only when it is not
 *    cancelled, the same course/weekday/start/end appears on 3 or more
 *    dates, and is_recurring is true on at least one of them (live check
 *    12-14: this extra condition excludes nothing for Groups 13/14/15; it is
 *    only a guard). Everything else is a one-off (orientation, OSCE day, a moved day).
 *  - The weekday comes from the block's date, never from day_of_week (some
 *    rows have day_of_week NULL).
 *  - day_index is not stored on blocks. For one course, the template's day
 *    indexes (ascending) are matched to the weekdays the group used
 *    (ascending) only when the counts are equal; otherwise could_not_tell.
 *  - Online template lines never have class days, so they are skipped.
 *  - Nothing is ever deleted: a template line the group did not run can only
 *    be kept.
 */

export const REGULAR_MIN_DATES = 3;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface RanBlock {
  course_name: string | null;
  title: string | null;
  block_type: string | null;
  date: string | null; // YYYY-MM-DD (date, else specific_date)
  start_time: string;
  end_time: string;
  is_recurring: boolean | null;
  status: string | null;
  instructor_names?: string[];
}

export interface TemplateLine {
  id: string;
  program_type: string;
  semester_number: number | null;
  course_code: string;
  course_name: string;
  duration_type: string | null;
  day_index: number;
  start_time: string;
  end_time: string;
  block_type: string | null;
  is_online: boolean | null;
  sort_order?: number | null;
  instructor_names?: string[];
}

export interface RanSlot {
  weekday: number;
  weekdayName: string;
  start: string;
  end: string;
  blockType: string | null;
  dates: number;
  mixed: boolean; // a second start/end also ran on 3+ dates the same weekday
  instructors: string[];
}

export interface OneOff { label: string; date: string; start: string; end: string; blockType: string | null }

export type LineStatus = 'same' | 'differs' | 'could_not_tell';
export type LineKind = 'time' | 'type' | 'not_run' | 'missing_line' | 'day_count' | 'mixed' | 'no_basis' | 'same';

export interface CheckLine {
  key: string;
  course: string;
  dayLabel: string;
  status: LineStatus;
  kind: LineKind;
  /** Plain words, shown to the admin. */
  words: string;
  template: { id: string; start: string; end: string; blockType: string | null; online: boolean; instructors: string[] } | null;
  ran: { weekday: string; start: string; end: string; blockType: string | null; dates: number; instructors: string[] } | null;
  /** Present only when "Update the template to match" is allowed. One row. */
  update: null | { mode: 'patch'; templateId: string; patch: Record<string, string> }
    | { mode: 'insert'; row: Record<string, unknown> };
}

export interface CheckResult {
  eligible: boolean;
  matchedCourses: number;
  totalCourses: number;
  lines: CheckLine[];
  oneOffs: OneOff[];
  cancelledCount: number;
}

const hm = (t: string) => t.slice(0, 5);

export function weekdayOfDate(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function norm(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/\(wks?[^)]*\)/g, '').replace(/\s+/g, ' ').trim();
}

/** The template line a block belongs to, by course code in its name, else an exact name match. */
function lineKeyFor(label: string, lines: TemplateLine[]): string | null {
  const l = norm(label);
  if (!l) return null;
  for (const t of lines) {
    const code = norm(t.course_code);
    const name = norm(t.course_name);
    if (l === name || l === code || l === `${code} ${name}`) return courseKey(t);
  }
  for (const t of lines) {
    const code = norm(t.course_code);
    if (/^[a-z]{2,4} \d{3}$/.test(code) && l.startsWith(code)) return courseKey(t);
  }
  return null;
}

export function courseKey(t: Pick<TemplateLine, 'course_code' | 'course_name' | 'duration_type'>): string {
  return `${t.course_code}|${t.course_name}|${t.duration_type ?? 'full'}`;
}

interface Grp {
  label: string; weekday: number; start: string; end: string; blockType: string | null;
  dates: Set<string>; recurring: boolean; instructors: Set<string>;
}

/** Split a past group's blocks into the regular weekly pattern and one-offs. */
export function ranPattern(blocks: RanBlock[], lines: TemplateLine[]) {
  const groups = new Map<string, Grp>();
  let cancelledCount = 0;
  for (const b of blocks) {
    if (b.status === 'cancelled') { cancelledCount++; continue; }
    if (!b.date) continue;
    const label = (b.course_name || b.title || '').trim();
    if (!label) continue;
    const matched = lineKeyFor(label, lines);
    const wd = weekdayOfDate(b.date);
    const gk = `${matched ?? norm(label)}|${wd}|${hm(b.start_time)}|${hm(b.end_time)}`;
    let g = groups.get(gk);
    if (!g) {
      g = { label: matched ? `@${matched}` : label.replace(/\s*\(wks?[^)]*\)/i, ''), weekday: wd, start: hm(b.start_time), end: hm(b.end_time), blockType: b.block_type, dates: new Set(), recurring: false, instructors: new Set() };
      groups.set(gk, g);
    }
    g.dates.add(b.date);
    if (b.is_recurring) g.recurring = true;
    for (const n of b.instructor_names ?? []) g.instructors.add(n);
  }
  const regular: Grp[] = [];
  const oneOffs: OneOff[] = [];
  for (const g of groups.values()) {
    if (g.dates.size >= REGULAR_MIN_DATES && g.recurring) regular.push(g);
    else for (const d of g.dates) oneOffs.push({ label: g.label.startsWith('@') ? g.label.split('|')[1] ?? g.label : g.label, date: d, start: g.start, end: g.end, blockType: g.blockType });
  }
  oneOffs.sort((a, b) => a.date.localeCompare(b.date));
  return { regular, oneOffs, cancelledCount };
}

function slotsFor(regular: Grp[], key: string): RanSlot[] {
  const mine = regular.filter(g => g.label === key);
  const byDay = new Map<number, Grp[]>();
  for (const g of mine) byDay.set(g.weekday, [...(byDay.get(g.weekday) ?? []), g]);
  const out: RanSlot[] = [];
  for (const [wd, gs] of byDay) {
    gs.sort((a, b) => b.dates.size - a.dates.size);
    out.push({
      weekday: wd, weekdayName: WEEKDAYS[wd], start: gs[0].start, end: gs[0].end, blockType: gs[0].blockType,
      dates: gs[0].dates.size, mixed: gs.length > 1, instructors: [...gs[0].instructors],
    });
  }
  return out.sort((a, b) => a.weekday - b.weekday);
}

const tmpl = (t: TemplateLine) => ({
  id: t.id, start: hm(t.start_time), end: hm(t.end_time), blockType: t.block_type,
  online: !!t.is_online, instructors: t.instructor_names ?? [],
});

export function compareTemplate(lines: TemplateLine[], blocks: RanBlock[]): CheckResult {
  const { regular, oneOffs, cancelledCount } = ranPattern(blocks, lines);
  const onGround = lines.filter(t => !t.is_online);
  const byCourse = new Map<string, TemplateLine[]>();
  for (const t of onGround) byCourse.set(courseKey(t), [...(byCourse.get(courseKey(t)) ?? []), t]);

  // Did this group run this semester at all? Needs half of the non-lab courses seen as regular classes.
  const nonLab = [...byCourse.entries()].filter(([, ls]) => ls.every(l => l.block_type !== 'lab'));
  const matchedCourses = nonLab.filter(([k]) => regular.some(g => g.label === `@${k}`)).length;
  const eligible = nonLab.length > 0 && matchedCourses / nonLab.length >= 0.5;
  const result: CheckResult = { eligible, matchedCourses, totalCourses: nonLab.length, lines: [], oneOffs, cancelledCount };
  if (!eligible) return result;

  const weekdayToIndex = new Map<number, number>();
  const conflict = new Set<number>();

  for (const [key, ls] of byCourse) {
    const sorted = [...ls].sort((a, b) => a.day_index - b.day_index);
    const slots = slotsFor(regular, `@${key}`);
    const course = `${sorted[0].course_code}${sorted[0].course_name && sorted[0].course_name !== sorted[0].course_code ? ' ' + sorted[0].course_name : ''}`;
    if (slots.length === 0) {
      for (const t of sorted) result.lines.push({
        key: `${key}|${t.day_index}`, course, dayLabel: `day ${t.day_index}`, status: 'differs', kind: 'not_run',
        words: `${course} is on the template; last time it had no class days. If it is taught online now, tick Online on the Templates page; otherwise keep the line.`,
        template: tmpl(t), ran: null, update: null,
      });
      continue;
    }
    if (slots.length !== sorted.length) {
      result.lines.push({
        key, course, dayLabel: 'all days', status: 'could_not_tell', kind: 'day_count',
        words: `${course}: the template has ${sorted.length} day(s), last time it ran on ${slots.length} (${slots.map(s => s.weekdayName).join(', ')}). Could not tell which line matches which.`,
        template: tmpl(sorted[0]), ran: { weekday: slots[0].weekdayName, start: slots[0].start, end: slots[0].end, blockType: slots[0].blockType, dates: slots[0].dates, instructors: slots[0].instructors }, update: null,
      });
      continue;
    }
    sorted.forEach((t, i) => {
      const s = slots[i];
      const prev = weekdayToIndex.get(s.weekday);
      if (prev !== undefined && prev !== t.day_index) conflict.add(s.weekday);
      weekdayToIndex.set(s.weekday, t.day_index);
      const ran = { weekday: s.weekdayName, start: s.start, end: s.end, blockType: s.blockType, dates: s.dates, instructors: s.instructors };
      const base = { key: `${key}|${t.day_index}`, course, dayLabel: `day ${t.day_index} (${s.weekdayName})`, template: tmpl(t), ran };
      if (s.mixed) {
        result.lines.push({ ...base, status: 'could_not_tell', kind: 'mixed', words: `${course} (${s.weekdayName}): more than one time ran on regular dates, so the usual time cannot be told.`, update: null });
        return;
      }
      const patch: Record<string, string> = {};
      const says: string[] = [];
      if (hm(t.start_time) !== s.start || hm(t.end_time) !== s.end) {
        patch.start_time = `${s.start}:00`; patch.end_time = `${s.end}:00`;
        says.push(`${course} runs ${hm(t.start_time)} to ${hm(t.end_time)} on the template; last time it ran ${s.start} to ${s.end} (${s.weekdayName}, ${s.dates} days).`);
      }
      if (s.blockType && t.block_type && s.blockType !== t.block_type) {
        patch.block_type = s.blockType;
        says.push(`${course} is type "${t.block_type}" on the template; last time it was "${s.blockType}".`);
      }
      if (says.length === 0) {
        result.lines.push({ ...base, status: 'same', kind: 'same', words: `${course}: same as last time.`, update: null });
      } else {
        result.lines.push({ ...base, status: 'differs', kind: patch.block_type && !patch.start_time ? 'type' : 'time', words: says.join(' '), update: { mode: 'patch', templateId: t.id, patch } });
      }
    });
  }

  // Regular classes last time with no template line at all (e.g. a lab block the template lacks).
  const known = new Set([...byCourse.keys()].map(k => `@${k}`));
  const extra = new Map<string, Grp[]>();
  for (const g of regular) if (!known.has(g.label)) extra.set(g.label, [...(extra.get(g.label) ?? []), g]);
  const first = lines[0];
  // New lines go after the last existing line of this program and semester (never to the top).
  const nextSort = lines.reduce((m, l) => Math.max(m, l.sort_order ?? 0), 0) + 1;
  let inserted = 0;
  for (const [label, gs] of extra) {
    gs.sort((a, b) => a.weekday - b.weekday);
    const code = label;
    for (const g of gs) {
      const idx = conflict.has(g.weekday) ? undefined : weekdayToIndex.get(g.weekday);
      const ran = { weekday: WEEKDAYS[g.weekday], start: g.start, end: g.end, blockType: g.blockType, dates: g.dates.size, instructors: [...g.instructors] };
      const words = `Template has no line for ${code}; last time it ran ${g.start} to ${g.end} on ${WEEKDAYS[g.weekday]} (${g.dates.size} days).`;
      result.lines.push({
        key: `extra|${code}|${g.weekday}`, course: code, dayLabel: WEEKDAYS[g.weekday],
        status: idx === undefined ? 'could_not_tell' : 'differs', kind: 'missing_line',
        words: idx === undefined ? `${words} Could not tell which template day that is.` : words,
        template: null, ran,
        update: idx === undefined || !first ? null : {
          mode: 'insert',
          row: {
            program_type: first.program_type, semester_number: first.semester_number,
            course_code: code, course_name: code, duration_type: 'full', day_index: idx,
            start_time: `${g.start}:00`, end_time: `${g.end}:00`, block_type: g.blockType ?? 'lecture', is_online: false,
            sort_order: nextSort + inserted++,
          },
        },
      });
    }
  }
  return result;
}

export function differencesOf(r: CheckResult): CheckLine[] {
  return r.lines.filter(l => l.status !== 'same');
}

/**
 * One group's whole history split by TERM (the schedule's semester). The check
 * compares one term at a time; a group that ran the same semester's courses in
 * two terms yields two entries, never merged.
 */
export function groupByTerm<T extends { term_id: string }>(blocks: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const b of blocks) out.set(b.term_id, [...(out.get(b.term_id) ?? []), b]);
  return out;
}
