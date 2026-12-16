'use client';

/**
 * "Set up a year" grid on /admin/semester-setup: groups down, terms across, one cell per
 * semester of that group (first day, last day, class weeks, a state, a tick).
 *
 * READ-ONLY except one press: "Make this term", which POSTs the existing
 * /api/scheduling/planner/semesters route (it only inserts a NEW term; a duplicate name is
 * refused and no existing term is ever changed). Dates here are projections from the group's
 * recorded semesters by lib/semester-year-plan.ts and are marked as estimates.
 *
 * The ticks hand off to the existing per-term Preview and Create: the "Open Set up" link
 * on each term opens that term on this page. A single Preview/Create across terms is not built yet.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useToast } from '@/components/Toast';
import {
  cellStateWords,
  missingTermOffers,
  projectGroupYear,
  type CellState,
  type MissingTermOffer,
  type YearCell,
  type YearTerm,
} from '@/lib/semester-year-plan';
import type { NoClassRange } from '@/lib/semester-setup-plan';

interface YearData {
  terms: YearTerm[];
  groups: Array<{
    cohort_id: string;
    cohort_number: number;
    current_semester: number | null;
    program_abbreviation: string | null;
    stages: Array<{ semester_id: string; stage_number: number; start_date: string; end_date: string; is_estimate: boolean }>;
    class_days: number[] | null;
    terms_with_class_days: string[];
  }>;
  on_ground: Record<string, number[]>;
  no_class_ranges: Array<{ start_date: string; end_date: string; label: string }>;
  no_class_error: boolean;
}

const DEFAULT_DAYS = [4, 5];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function fmt(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

const stateClass: Record<CellState, string> = {
  already: 'text-gray-600 dark:text-gray-400',
  will_create: 'text-green-700 dark:text-green-400',
  no_on_ground: 'text-gray-600 dark:text-gray-400',
  term_missing: 'text-amber-700 dark:text-amber-400',
};

export default function YearGridPanel({ weeksOff }: { weeksOff: number }) {
  const toast = useToast();
  const [data, setData] = useState<YearData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  // For a group with no recorded semester: what a person says it is and its first day (nothing guessed).
  const [entered, setEntered] = useState<Record<string, { stage: string; start: string }>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  // A winter break the person chose to try in this view only (not saved).
  const [tryBreaks, setTryBreaks] = useState<NoClassRange[]>([]);
  const [offers, setOffers] = useState<Record<string, { name: string; start_date: string; end_date: string }>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/scheduling/planner/semester-year');
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
      setData(d as YearData);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load');
    }
  }, []);

  useEffect(() => {
    if (open && !data && !error) void load();
  }, [open, data, error, load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const ranges: NoClassRange[] = [...data.no_class_ranges.map(r => ({ ...r, kind: 'break' as const })), ...tryBreaks];
    const paramedicOnGround = new Set(data.on_ground['paramedic'] ?? []);
    return data.groups
      .filter(g => (g.program_abbreviation ?? '').toLowerCase().startsWith('pm') || g.stages.length > 0)
      .map(g => {
        const e = entered[g.cohort_id];
        const stage = e ? parseInt(e.stage, 10) : NaN;
        const cells = projectGroupYear({
          cohortId: g.cohort_id,
          weekdays: g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS,
          recorded: g.stages,
          entered: g.stages.length === 0 && e && Number.isFinite(stage) && e.start ? { stage_number: stage, start_date: e.start } : null,
          terms: data.terms,
          ranges,
          weeksOff,
          termsWithClassDays: new Set(g.terms_with_class_days),
          hasOnGround: n => paramedicOnGround.has(n),
        });
        return { group: g, cells };
      });
  }, [data, entered, tryBreaks, weeksOff]);

  const missing = useMemo(() => missingTermOffers(rows.map(r => ({ cohortId: r.group.cohort_id, cells: r.cells }))), [rows]);

  const cellKey = (cohortId: string, c: YearCell) => `${cohortId}:${c.stage}`;
  const isTicked = (cohortId: string, c: YearCell) => ticks[cellKey(cohortId, c)] ?? c.state === 'will_create';

  const makeTerm = async (o: MissingTermOffer) => {
    const edit = offers[o.name] ?? { name: o.name, start_date: o.start_date, end_date: o.end_date };
    if (!edit.name || !edit.start_date || !edit.end_date || edit.end_date < edit.start_date) {
      toast.error('Give the term a name, a first day and a last day (last day not before the first).');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/scheduling/planner/semesters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: edit.name, start_date: edit.start_date, end_date: edit.end_date }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
      toast.success(`Made the term ${edit.name}. No existing term was changed.`);
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the term');
    } finally {
      setBusy(false);
    }
  };

  const input = 'min-h-[44px] px-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100';
  const btn = 'px-3 min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50';
  const termCols = data ? data.terms.filter(t => rows.some(r => r.cells.some(c => c.termId === t.id))) : [];
  const hasMissingCol = rows.some(r => r.cells.some(c => c.state === 'term_missing'));

  return (
    <details className="mb-3 rounded-md border border-gray-200 dark:border-gray-700 p-3" open={open} onToggle={e => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer text-sm font-medium text-gray-900 dark:text-gray-100 min-h-[44px] flex items-center">
        Set up a year: every group&apos;s whole timeline (groups down, terms across)
      </summary>
      {error && <p className="mt-2 text-sm text-red-700 dark:text-red-400">Could not load the year: {error}</p>}
      {open && !data && !error && <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">Loading...</p>}
      {data && (
        <div className="mt-2 space-y-3 text-sm text-gray-700 dark:text-gray-300">
          <p>
            Each later semester goes in the FIRST term that starts after the one before it ends, and in no other (15 class weeks, {weeksOff} week{weeksOff === 1 ? '' : 's'} off, breaks skipped, a holiday costs its day).
            Dates marked <em>estimate</em> are worked out, not recorded. Nothing is saved from this grid except a term you choose to make.
          </p>
          {data.no_class_error && (
            <p className="text-red-700 dark:text-red-400">The no-class dates could not be read, so these dates ignore breaks. Do not rely on them.</p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="py-2 pr-3">Group</th>
                  {termCols.map(t => <th key={t.id} className="py-2 pr-3">{t.name}</th>)}
                  {hasMissingCol && <th className="py-2 pr-3">Term not made yet</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ group: g, cells }) => (
                  <tr key={g.cohort_id} className="border-b border-gray-100 dark:border-gray-800 align-top">
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <strong>{g.program_abbreviation} Group {g.cohort_number}</strong>
                      <div className="text-xs text-gray-600 dark:text-gray-400">
                        {(g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS).map(d => DAY_NAMES[d]).join(' / ')}
                        {!(g.class_days && g.class_days.length > 0) && ' (assumed, no schedule yet)'}
                      </div>
                      {g.stages.length === 0 && (
                        <div className="mt-1 flex flex-wrap gap-1 items-center">
                          <span className="text-xs text-amber-700 dark:text-amber-400">No semester recorded. Enter one:</span>
                          <select
                            className={input}
                            aria-label={`Semester of ${g.program_abbreviation} Group ${g.cohort_number}`}
                            value={entered[g.cohort_id]?.stage ?? ''}
                            onChange={e => setEntered(p => ({ ...p, [g.cohort_id]: { stage: e.target.value, start: p[g.cohort_id]?.start ?? '' } }))}
                          >
                            <option value="">semester</option>
                            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                          </select>
                          <input
                            type="date"
                            className={input}
                            aria-label={`First day of ${g.program_abbreviation} Group ${g.cohort_number}`}
                            value={entered[g.cohort_id]?.start ?? ''}
                            onChange={e => setEntered(p => ({ ...p, [g.cohort_id]: { stage: p[g.cohort_id]?.stage ?? '', start: e.target.value } }))}
                          />
                        </div>
                      )}
                    </td>
                    {termCols.map(t => (
                      <td key={t.id} className="py-3 pr-3">
                        {cells.filter(c => c.termId === t.id).map(c => <Cell key={c.stage} cohortId={g.cohort_id} cell={c} ticked={isTicked(g.cohort_id, c)} onTick={v => setTicks(p => ({ ...p, [cellKey(g.cohort_id, c)]: v }))} onTry={r => setTryBreaks(p => [...p, r])} termId={t.id} />)}
                      </td>
                    ))}
                    {hasMissingCol && (
                      <td className="py-3 pr-3">
                        {cells.filter(c => c.state === 'term_missing').map(c => <Cell key={c.stage} cohortId={g.cohort_id} cell={c} ticked={false} onTick={() => {}} onTry={r => setTryBreaks(p => [...p, r])} termId={null} />)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p>No groups to lay out yet.</p>}

          {missing.length > 0 && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-3">
              <p className="font-medium text-gray-900 dark:text-gray-100">A term the timeline needs does not exist yet</p>
              {missing.map(o => {
                const edit = offers[o.name] ?? { name: o.name, start_date: o.start_date, end_date: o.end_date };
                return (
                  <div key={o.name} className="flex flex-wrap items-center gap-2">
                    <input className={`${input} w-40`} aria-label="Term name" value={edit.name} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, name: e.target.value } }))} />
                    <input type="date" className={input} aria-label="Term first day" value={edit.start_date} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, start_date: e.target.value } }))} />
                    <input type="date" className={input} aria-label="Term last day" value={edit.end_date} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, end_date: e.target.value } }))} />
                    <span className="text-xs text-amber-700 dark:text-amber-400">estimate</span>
                    <button type="button" className={btn} disabled={busy} onClick={() => makeTerm(o)}>Make this term</button>
                  </div>
                );
              })}
              <p className="text-xs text-gray-600 dark:text-gray-400">
                Pressing Make this term adds one NEW term through the same route as the Semesters page. It only adds; it never changes a term that already exists, and a name that is already taken is refused.
              </p>
            </div>
          )}

          <p className="text-xs text-gray-600 dark:text-gray-400">
            Ticked cells marked &quot;Will be created&quot; are made one term at a time with the Preview and Create below: open that term&apos;s Set up from the links above each term name in the Semesters page, or choose it at the top of this page. One Preview and Create across several terms is the next piece.
          </p>
        </div>
      )}
    </details>
  );
}

function Cell({ cohortId, cell, ticked, onTick, onTry, termId }: { cohortId: string; cell: YearCell; ticked: boolean; onTick: (v: boolean) => void; onTry: (r: NoClassRange) => void; termId: string | null }) {
  const selectable = cell.state === 'will_create';
  return (
    <div className="mb-2 min-w-[11rem]">
      <label className="flex items-start gap-2 min-h-[44px]">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5"
          checked={selectable && ticked}
          disabled={!selectable}
          onChange={e => onTick(e.target.checked)}
          aria-label={`Tick semester ${cell.stage} of ${cohortId}${termId ? '' : ' (term not made yet)'}`}
        />
        <span>
          <span className="block font-medium text-gray-900 dark:text-gray-100">Semester {cell.stage}</span>
          <span className="block">{fmt(cell.start)} to {fmt(cell.end)}</span>
          <span className="block text-xs">{cell.classWeeks} class weeks{cell.isEstimate ? ', estimate' : ', recorded'}</span>
          <span className={`block text-xs ${stateClass[cell.state]}`}>{cellStateWords(cell.state)}</span>
        </span>
      </label>
      {cell.winter && (
        <p className="text-xs text-amber-700 dark:text-amber-400 max-w-[16rem]">
          This semester crosses late December {cell.winter.year} and no winter break is entered for it.
          {cell.winter.suggestion ? (
            <>
              {' '}Last winter&apos;s break was {fmt(cell.winter.suggestion.start_date)} to {fmt(cell.winter.suggestion.end_date)} after moving it a year.{' '}
              <button
                type="button"
                className="underline"
                onClick={() => onTry({ start_date: cell.winter!.suggestion!.start_date, end_date: cell.winter!.suggestion!.end_date, label: cell.winter!.suggestion!.label, kind: 'break' })}
              >
                Try it in this view
              </button>{' '}
              (not saved; add it under No-class dates to keep it).
            </>
          ) : (
            <> No earlier winter break is on file to suggest.</>
          )}
        </p>
      )}
    </div>
  );
}
