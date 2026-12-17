/**
 * Pure rules behind the "Set up a year" grid (components/scheduling/YearGridPanel.tsx).
 * No DB, no clock, no React: the grid calls these, and tests/semester-year-run.test.ts covers them.
 *
 *  - which cells can be ticked, and in which mode (cellMode)
 *  - the run order of ticked cells (orderPicked)
 *  - keys for groups started from the grid that can never repeat (nextNewStartKey)
 *  - handing a new start's typed values and run memory to the real group's id (rekeyPrefix, rekeyAll)
 *  - what stops Preview / Create from running (previewLock, createLock)
 *  - which terms show as columns (visibleTerms)
 *  - the plain-words confirm line for every ticked semester (confirmLine)
 *  - a failed cell stops only that group's later cells (runCells)
 */
import type { CellState, YearCell, YearTerm } from './semester-year-plan';

export type CellMode = 'full' | 'no_on_ground' | 'stage_only';

/**
 * How a cell can be written, or null when it cannot be ticked.
 *  full          class days (+ labs) and the semester record
 *  no_on_ground  no on-ground classes: only the group's own dates and the semester record
 *  stage_only    the group already has class days in the term but no semester record: record only
 */
export function cellMode(cell: Pick<YearCell, 'state' | 'source' | 'termId'>): CellMode | null {
  if (!cell.termId) return null;
  if (cell.state === 'will_create') return 'full';
  if (cell.source === 'recorded') return null; // already has its semester record
  if (cell.state === 'no_on_ground') return 'no_on_ground';
  if (cell.state === 'already') return 'stage_only';
  return null;
}

/** What the Preview says about a cell that writes only the record. */
export function recordOnlyWords(mode: CellMode): string | null {
  if (mode === 'no_on_ground') return 'No on-ground classes: only the semester record and its dates are written.';
  if (mode === 'stage_only') return 'Record this semester only: its semester record is written; no class days are added.';
  return null;
}

/** Ticked cells default to on only when they write class days; record-only cells start unticked. */
export function defaultTicked(state: CellState, mode: CellMode | null): boolean {
  return mode === 'full' && state === 'will_create';
}

export interface PickableCell { stage: number; start: string }

/** Run order: groups in the order given, each group's cells by first day. */
export function orderPicked<R extends { cells: readonly PickableCell[] }>(rows: readonly R[]): Array<{ row: R; cell: R['cells'][number] }> {
  const out: Array<{ row: R; cell: R['cells'][number] }> = [];
  for (const row of rows) {
    for (const cell of [...row.cells].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : a.stage - b.stage))) out.push({ row, cell });
  }
  return out;
}

/**
 * A key for a group started from the grid. The counter only goes up (the caller keeps it in a ref),
 * so removing a start never lets a later one reuse its key.
 */
export function nextNewStartKey(abbr: string, counter: { n: number }): string {
  counter.n += 1;
  return `new-${abbr}-${counter.n}`;
}

/** Move every `from:` key to `to:`, keeping the part after the colon. Keys that do not start with `from:` stay. */
export function rekeyPrefix<T>(map: Record<string, T>, from: string, to: string): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(map)) {
    if (k.startsWith(`${from}:`)) out[`${to}:${k.slice(from.length + 1)}`] = v;
    else if (!(k in out)) out[k] = v;
  }
  return out;
}

/**
 * The hand-off when a new start's first semester is made and its stand-in row is dropped:
 * typed dates, class days, who-teaches picks, ticks, results and the run memory (steps done,
 * the plan each cell started with) all move to the real group's id, so a second press continues
 * a half-failed start instead of meeting "already has class days".
 */
export function rekeyAll<M extends Record<string, Record<string, unknown>>>(maps: M, from: string, to: string): M {
  const out = {} as Record<string, Record<string, unknown>>;
  for (const [name, m] of Object.entries(maps)) out[name] = rekeyPrefix(m, from, to);
  return out as M;
}

// ---- locks ------------------------------------------------------------------------------------

export interface TermDatesLike { start_date: string; end_date: string }

/** Terms whose typed dates differ from what is saved. */
export function unsavedTermDates(typed: Record<string, TermDatesLike>, saved: readonly YearTerm[]): string[] {
  const out: string[] = [];
  for (const t of saved) {
    const d = typed[t.id];
    if (d && (d.start_date !== t.start_date || d.end_date !== t.end_date)) out.push(t.id);
  }
  return out;
}

/** Why Preview cannot run right now (null = it can). */
export function previewLock(unsavedTermNames: readonly string[]): string | null {
  if (unsavedTermNames.length > 0) {
    return `Save term dates for ${unsavedTermNames.join(', ')} first (or put the old dates back). Preview only reads saved term dates.`;
  }
  return null;
}

/** Why Create cannot run right now (null = it can). */
export function createLock(unsavedTermNames: readonly string[], triedBreakCount: number): string | null {
  const p = previewLock(unsavedTermNames);
  if (p) return p;
  if (triedBreakCount > 0) return 'Save this break under No-class dates first, or remove the try. Create only uses breaks that are saved.';
  return null;
}

// ---- term columns -------------------------------------------------------------------------------

/**
 * A term is a column when a cell sits in it, when it has typed (unsaved) dates, or when its SAVED
 * last day is today or later. "Has it ended" is decided from the SAVED dates, never from typed ones:
 * a typed last day before today must not make the column (and its Save button) vanish.
 */
export function visibleTerms(
  terms: readonly YearTerm[],
  cellTermIds: ReadonlySet<string>,
  today: string,
  opts?: { saved?: readonly YearTerm[]; typedIds?: ReadonlySet<string> }
): YearTerm[] {
  const savedEnd = new Map((opts?.saved ?? []).map(t => [t.id, t.end_date]));
  return terms.filter(t => cellTermIds.has(t.id) || !!opts?.typedIds?.has(t.id) || (savedEnd.get(t.id) ?? t.end_date) >= today);
}

// ---- words for the confirm ----------------------------------------------------------------------

const FULL_DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Thursday, Jan 21, 2027" from "2027-01-21". */
export function dateWithWeekday(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${FULL_DAY[wd]}, ${MONTH[m - 1]} ${d}, ${y}`;
}

/** "Thursday and Friday", "Monday, Tuesday and Thursday", "no day picked". */
export function daysInWords(days: readonly number[]): string {
  const names = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => FULL_DAY[d]);
  if (names.length === 0) return 'no day picked';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export interface ConfirmInput {
  groupLabel: string;
  stage: number;
  termName: string | null;
  first: string;
  last: string;
  mode: CellMode;
  days: readonly number[];
  /** Paramedic semester 3 only: the days from week 2 on. */
  laterDays?: readonly number[] | null;
  /** The group has no schedule on file, so the class days are the default for its program. */
  daysAssumed: boolean;
  /** Paramedic semester 3 and nobody touched the from-week-2 day. */
  laterUntouched: boolean;
  labs: boolean;
  teachers: readonly string[];
  /** Course codes with nobody set. */
  nobody: readonly string[];
}

export interface ConfirmLine { text: string; amber: string[] }

/** One line of the confirm for one ticked semester, plus the reasons to look twice (amber). */
export function confirmLine(c: ConfirmInput): ConfirmLine {
  const amber: string[] = [];
  const head = `${c.groupLabel}, semester ${c.stage}${c.termName ? ` (${c.termName})` : ''}: ${dateWithWeekday(c.first)} to ${dateWithWeekday(c.last)}`;
  if (c.mode !== 'full') {
    const words = c.mode === 'no_on_ground' ? 'record only (no on-ground classes: its own dates and the semester record)' : 'record only (class days are already on the calendar; no class days added)';
    return { text: `${head}; ${words}.`, amber };
  }
  const days = c.laterDays && c.laterDays.length > 0
    ? `class days: week 1 ${daysInWords(c.days)}, from week 2 ${daysInWords(c.laterDays)}`
    : `class days: ${daysInWords(c.days)}`;
  if (c.daysAssumed) amber.push('assumed, no schedule yet');
  if (c.laterUntouched) amber.push('the from-week-2 day was never touched');
  const who = c.teachers.length > 0 ? `taught by ${c.teachers.join(', ')}` : 'taught by: nobody set';
  const missing = c.nobody.length > 0 ? ` (no one for ${c.nobody.join(', ')})` : '';
  const text = `${head}; ${days}${c.labs ? '; labs too' : ''}; ${who}${missing}.`;
  return { text, amber };
}

// ---- running the ticked cells ------------------------------------------------------------------

export interface RunCell { key: string; groupId: string }

/**
 * Runs cells in the order given. A cell already finished is not repeated. A cell that fails (or
 * cannot start) stops that group's later cells only; other groups still run. `step` does the write.
 */
export async function runCells(
  cells: readonly RunCell[],
  previous: Record<string, { ok: boolean; message: string }>,
  step: (c: RunCell) => Promise<{ ok: boolean; message: string }>,
  onProgress?: (out: Record<string, { ok: boolean; message: string }>) => void
): Promise<Record<string, { ok: boolean; message: string }>> {
  const out = { ...previous };
  const stopped = new Set<string>();
  for (const c of cells) {
    if (out[c.key]?.ok) continue;
    if (stopped.has(c.groupId)) {
      out[c.key] = { ok: false, message: 'Not started: an earlier semester of this group stopped, so this one waits.' };
      onProgress?.(out);
      continue;
    }
    const res = await step(c);
    out[c.key] = res;
    onProgress?.(out);
    if (!res.ok) stopped.add(c.groupId);
  }
  return out;
}
