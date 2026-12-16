'use client';

/**
 * "Set up a year" on /admin/semester-setup: every group's WHOLE timeline at once (groups down,
 * terms across, one cell per semester), with ONE Preview and ONE Create across every ticked cell.
 *
 * Writes nothing until a person presses Create. Create runs the ticked cells in order (by group,
 * then by term date), each cell through lib/semester-setup-runner.ts: the SAME ordered, resumable
 * steps and safeguards the one-term screen uses (group made once, program schedule, own dates read
 * back, generator dry run must agree with the preview, refuse_if_existing, labs dry run, record_stage).
 * A cell that fails stops that GROUP's later cells; the other groups still run. The result lists
 * what each cell wrote.
 *
 * Dates here are projections from lib/semester-year-plan.ts and are marked estimates until a cell
 * is created. Other writes, each only on its own press: "Make this term" (POST planner/semesters,
 * insert only) and "Save term dates" (PUT planner/semesters/[id], the route the one-term screen uses).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/components/Toast';
import {
  cellStateWords,
  missingTermOffers,
  projectGroupYear,
  termFlags,
  type CellState,
  type MissingTermOffer,
  type YearCell,
  type YearTerm,
} from '@/lib/semester-year-plan';
import {
  buildRowPlan,
  effectiveLaterDays,
  nextGroupNumber,
  type NoClassRange,
  type RowPlan,
  type RowPreview,
  WEEKDAY_NAMES,
} from '@/lib/semester-setup-plan';
import {
  DEFAULT_DAYS,
  createRowSteps,
  idsFor,
  labInfoFor,
  labPreviewFor,
  labsOn,
  linesFor,
  makeRow,
  newRunState,
  plannerApi,
  previewFor,
  programTypeOf,
  rangesForWindow,
  withLater,
  type Ctx,
  type LabPreviewEntry,
  type TermEnv,
  type UiRow,
} from '@/lib/semester-setup-runner';

interface YearGroup {
  cohort_id: string;
  cohort_number: number;
  current_semester: number | null;
  program_abbreviation: string | null;
  stages: Array<{ semester_id: string; stage_number: number; start_date: string; end_date: string; is_estimate: boolean; class_weeks?: number | null }>;
  class_days: number[] | null;
  terms_with_class_days: string[];
}
interface YearData {
  terms: YearTerm[];
  groups: YearGroup[];
  on_ground: Record<string, number[]>;
  no_class_ranges: Array<{ start_date: string; end_date: string; label: string }>;
  no_class_error: boolean;
}
/** A group started from this grid (no group exists yet; Create makes it with its first semester). */
interface NewStart {
  key: string;
  abbr: 'PM' | 'EMT' | 'AEMT';
  groupNumber: number;
  days: number[];
  first: string;
}
interface CellEdit {
  first?: string;
  last?: string;
  days?: number[];
  later?: number[];
  labs?: boolean;
}
interface CellPreview {
  preview: RowPreview | null;
  plan: RowPlan;
  labs: LabPreviewEntry | null;
  teachers: string[];
  nobody: string[];
  problem: string | null;
}

const DAY_NAMES = WEEKDAY_NAMES;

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

const inputCls = 'min-h-[44px] px-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-gray-100';
const btnCls = 'px-3 min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50';
const primaryBtn = 'px-4 min-h-[44px] rounded-md bg-blue-600 text-white text-sm font-medium disabled:opacity-50';

export default function YearGridPanel({ weeksOff }: { weeksOff: number }) {
  const toast = useToast();
  const [data, setData] = useState<YearData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // For a group with no recorded semester: what a person says it is and its first day (nothing guessed).
  const [entered, setEntered] = useState<Record<string, { stage: string; start: string }>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, CellEdit>>({});
  const [choice, setChoice] = useState<Record<string, Record<string, string[]>>>({});
  const [teachersOpen, setTeachersOpen] = useState<Record<string, boolean>>({});
  const [newStarts, setNewStarts] = useState<NewStart[]>([]);
  // A winter break the person chose to try in this view only (not saved).
  const [tryBreaks, setTryBreaks] = useState<NoClassRange[]>([]);
  const [offers, setOffers] = useState<Record<string, { name: string; start_date: string; end_date: string }>>({});
  const [termDates, setTermDates] = useState<Record<string, { start_date: string; end_date: string }>>({});
  const [busy, setBusy] = useState(false);
  const [previews, setPreviews] = useState<Record<string, CellPreview> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  // What the last Create wrote, one line per semester (kept after a new start becomes a real group).
  const [report, setReport] = useState<Array<{ ok: boolean; line: string }>>([]);
  const termCtx = useRef<Record<string, Ctx>>({});
  const runState = useRef(newRunState());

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
    void load();
  }, [load]);

  /** One term's set-up context (the existing read-only route). `fresh` skips the copy kept for Preview. */
  const loadTerm = async (termId: string, fresh: boolean): Promise<Ctx> => {
    if (!fresh && termCtx.current[termId]) return termCtx.current[termId];
    const c = (await plannerApi(`/api/scheduling/planner/semester-setup?semester_id=${termId}`, 'GET')) as Ctx;
    termCtx.current[termId] = c;
    return c;
  };

  const invalidate = () => {
    setPreviews(null);
    setConfirming(false);
  };

  // ---- the grid's rows ---------------------------------------------------------------------
  const rows = useMemo(() => {
    if (!data) return [];
    const ranges: NoClassRange[] = [...data.no_class_ranges.map(r => ({ ...r, kind: 'break' as const })), ...tryBreaks];
    const existing = data.groups
      .filter(g => (g.program_abbreviation ?? '').toLowerCase().startsWith('pm') || g.stages.length > 0)
      .map(g => {
        const e = entered[g.cohort_id];
        const stage = e ? parseInt(e.stage, 10) : NaN;
        const programType = programTypeOf(g.program_abbreviation) ?? 'paramedic';
        const onGround = new Set(data.on_ground[programType] ?? []);
        const cells = projectGroupYear({
          cohortId: g.cohort_id,
          weekdays: g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS[programType] ?? [4, 5],
          recorded: g.stages,
          entered: g.stages.length === 0 && e && Number.isFinite(stage) && e.start ? { stage_number: stage, start_date: e.start } : null,
          terms: data.terms.map(t => ({ ...t, ...(termDates[t.id] ?? {}) })),
          ranges,
          weeksOff,
          termsWithClassDays: new Set(g.terms_with_class_days),
          hasOnGround: n => onGround.has(n),
        });
        return { group: g, cells, fresh: null as NewStart | null };
      });
    const created = newStarts.map(n => {
      const programType = programTypeOf(n.abbr) ?? 'paramedic';
      const onGround = new Set(data.on_ground[programType] ?? []);
      const g: YearGroup = {
        cohort_id: n.key,
        cohort_number: n.groupNumber,
        current_semester: null,
        program_abbreviation: n.abbr,
        stages: [],
        class_days: n.days,
        terms_with_class_days: [],
      };
      const cells = n.first
        ? projectGroupYear({
            cohortId: n.key,
            weekdays: n.days.length > 0 ? n.days : DEFAULT_DAYS[programType] ?? [4, 5],
            recorded: [],
            entered: { stage_number: 1, start_date: n.first },
            terms: data.terms.map(t => ({ ...t, ...(termDates[t.id] ?? {}) })),
            ranges,
            weeksOff,
            // EMT and AEMT have one semester; a paramedic start is laid out through semester 4.
            maxStage: programType === 'paramedic' ? 4 : 1,
            termsWithClassDays: new Set<string>(),
            hasOnGround: k => onGround.has(k),
          })
        : [];
      return { group: g, cells, fresh: n };
    });
    return [...existing, ...created];
  }, [data, entered, tryBreaks, weeksOff, newStarts, termDates]);

  const termsShown: YearTerm[] = useMemo(
    () => (data ? data.terms.map(t => ({ ...t, ...(termDates[t.id] ?? {}) })) : []),
    [data, termDates]
  );
  const missing = useMemo(
    () => missingTermOffers(rows.map(r => ({ cohortId: r.group.cohort_id, cells: r.cells })), new Set(termsShown.map(t => t.name))),
    [rows, termsShown]
  );
  const flags = useMemo(
    () => termFlags(termsShown, rows.flatMap(r => r.cells.map(c => ({ termId: c.termId, start: edits[`${r.group.cohort_id}:${c.stage}`]?.first ?? c.start, end: edits[`${r.group.cohort_id}:${c.stage}`]?.last ?? c.end })))),
    [termsShown, rows, edits]
  );

  const cellKey = (cohortId: string, c: YearCell) => `${cohortId}:${c.stage}`;
  const isTicked = (key: string, c: YearCell) => ticks[key] ?? c.state === 'will_create';
  const patchEdit = (key: string, p: CellEdit) => {
    setEdits(prev => ({ ...prev, [key]: { ...prev[key], ...p } }));
    invalidate();
  };

  // ---- ticked cells, in run order (by group, then by term date) ------------------------------
  interface Picked { key: string; row: (typeof rows)[number]; cell: YearCell }
  const picked: Picked[] = useMemo(() => {
    const out: Picked[] = [];
    for (const r of rows) {
      for (const c of [...r.cells].sort((a, b) => (a.start < b.start ? -1 : 1))) {
        const key = cellKey(r.group.cohort_id, c);
        if (c.state === 'will_create' && c.termId && isTicked(key, c)) out.push({ key, row: r, cell: c });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, ticks]);

  /** The one-term row for a cell: the SAME row shape the one-term screen builds. */
  const rowForCell = (ctx: Ctx, p: Picked, firstCellKey: string | null): UiRow | string => {
    const g = p.row.group;
    const edit = edits[p.key] ?? {};
    const first = edit.first ?? p.cell.start;
    const last = edit.last ?? p.cell.end;
    const programType = programTypeOf(g.program_abbreviation);
    if (!programType) return `${g.program_abbreviation} is not a program this screen sets up.`;
    const days = edit.days ?? (g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS[programType] ?? []);
    let row: UiRow;
    if (p.row.fresh) {
      const n = p.row.fresh;
      const programId = ctx.groups.find(x => programTypeOf(x.program_abbreviation) === programType)?.program_id ?? null;
      const isFirst = p.cell.stage === 1;
      const createdId = firstCellKey ? runState.current.createdIds[firstCellKey] ?? null : null;
      if (!isFirst && !createdId && !firstCellKey) return 'A new group needs its first semester ticked too.';
      row = {
        key: p.key,
        kind: isFirst ? 'new' : 'continuing',
        include: true,
        cohortId: isFirst ? null : createdId,
        programAbbr: n.abbr,
        groupNumber: n.groupNumber,
        semesterNumber: p.cell.stage,
        firstDay: first,
        lastDay: last,
        classDays: days,
        existingBlockCount: 0,
        hasOwnWindow: false,
        programId,
        programType,
        semesterSource: 'manual',
      };
    } else {
      const cg = ctx.groups.find(x => x.cohort_id === g.cohort_id);
      if (!cg) return `${g.program_abbreviation} Group ${g.cohort_number} was not found in this term.`;
      row = { ...makeRow(ctx, cg, programType, p.cell.stage, 'manual', first, last, true), key: p.key, classDays: days };
    }
    if (edit.later) row.fromWeek2Days = edit.later;
    return row;
  };

  const envFor = (ctx: Ctx, termId: string, row: UiRow): TermEnv | null => {
    const t = termsShown.find(x => x.id === termId);
    if (!t) return null;
    const semester = { ...ctx.semester, start_date: t.start_date, end_date: t.end_date };
    return { ctx, semester, stdStart: t.start_date, stdEnd: t.end_date, ranges: rangesForWindow(ctx, [t.start_date, t.end_date, row.firstDay, row.lastDay]) };
  };

  const nameOf = (ctx: Ctx, id: string) =>
    ctx.all_instructors?.find(i => i.id === id)?.name ?? ctx.last_people?.[id]?.name ?? ctx.instructors?.find(i => i.id === id)?.name ?? '(unknown instructor)';

  // ---- ONE Preview across every ticked cell --------------------------------------------------
  const runPreview = async () => {
    setBusy(true);
    setResults({});
    setReport([]);
    try {
      const out: Record<string, CellPreview> = {};
      const firstKeyOf = (cohortKey: string) => picked.find(x => x.row.group.cohort_id === cohortKey && x.cell.stage === 1)?.key ?? null;
      for (const p of picked) {
        const ctx = await loadTerm(p.cell.termId as string, true);
        const r = rowForCell(ctx, p, firstKeyOf(p.row.group.cohort_id));
        if (typeof r === 'string') {
          out[p.key] = { preview: null, plan: { ok: false, reason: r }, labs: null, teachers: [], nobody: [], problem: r };
          continue;
        }
        const env = envFor(ctx, p.cell.termId as string, r);
        if (!env) {
          out[p.key] = { preview: null, plan: { ok: false, reason: 'Term not found' }, labs: null, teachers: [], nobody: [], problem: 'Term not found' };
          continue;
        }
        const wantLabs = !!edits[p.key]?.labs;
        const plan = buildRowPlan(withLater(env, r), env.stdStart, env.stdEnd, env.semester.name ?? 'this term', labsOn(env, r, wantLabs));
        const lines = linesFor(env, r);
        const ids = new Set<string>();
        for (const l of lines) for (const id of idsFor(choice[p.key], l)) ids.add(id);
        const labs = labsOn(env, r, wantLabs) ? await labPreviewFor(env, r, plannerApi) : null;
        out[p.key] = {
          preview: previewFor(env, r),
          plan,
          labs,
          teachers: Array.from(ids).map(id => nameOf(ctx, id)),
          nobody: lines.filter(l => idsFor(choice[p.key], l).length === 0).map(l => l.course_code),
          problem: plan.ok ? null : plan.reason,
        };
      }
      setPreviews(out);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not preview');
    } finally {
      setBusy(false);
    }
  };

  // ---- ONE Create across every ticked cell ---------------------------------------------------
  const runCreate = async () => {
    setRunning(true);
    setConfirming(false);
    const out: Record<string, { ok: boolean; message: string }> = { ...results };
    const stopped = new Set<string>(); // groups whose later cells must not run
    try {
      const firstKeyOf = (cohortKey: string) => picked.find(x => x.row.group.cohort_id === cohortKey && x.cell.stage === 1)?.key ?? null;
      for (const p of picked) {
        if (out[p.key]?.ok) continue; // already finished: never repeat
        const gid = p.row.group.cohort_id;
        if (stopped.has(gid)) {
          out[p.key] = { ok: false, message: 'Not started: an earlier semester of this group stopped, so this one waits.' };
          setResults({ ...out });
          continue;
        }
        // A fresh read of the term right before writing: counts and group lists are what is in the database now.
        const ctx = await loadTerm(p.cell.termId as string, true);
        const r = rowForCell(ctx, p, firstKeyOf(gid));
        if (typeof r === 'string') {
          out[p.key] = { ok: false, message: r };
          stopped.add(gid);
          setResults({ ...out });
          continue;
        }
        if (r.kind === 'continuing' && !r.cohortId) {
          out[p.key] = { ok: false, message: 'This group does not exist yet (its first semester was not created), so nothing was written.' };
          stopped.add(gid);
          setResults({ ...out });
          continue;
        }
        const env = envFor(ctx, p.cell.termId as string, r);
        if (!env) {
          out[p.key] = { ok: false, message: 'Term not found. Nothing was written.' };
          stopped.add(gid);
          setResults({ ...out });
          continue;
        }
        const res = await createRowSteps({
          env,
          row: r,
          choice: choice[p.key],
          wantLabs: !!edits[p.key]?.labs,
          labPreviewPlan: previews?.[p.key]?.labs?.plan,
          state: runState.current,
          api: plannerApi,
        });
        out[p.key] = res;
        setResults({ ...out });
        if (!res.ok) stopped.add(gid);
      }
    } finally {
      setReport(
        picked
          .filter(p => out[p.key])
          .map(p => ({ ok: out[p.key].ok, line: `${p.row.group.program_abbreviation} Group ${p.row.group.cohort_number}, semester ${p.cell.stage} (${p.cell.termName}): ${out[p.key].message}` }))
      );
      // A new start whose first semester was made is a real group now: drop the stand-in row so it is not listed twice.
      setNewStarts(prev => prev.filter(n => !out[`${n.key}:1`]?.ok));
      await load();
      setRunning(false);
    }
  };

  // ---- terms: make one, fix a term's own dates -----------------------------------------------
  const makeTerm = async (o: MissingTermOffer) => {
    const edit = offers[o.name] ?? { name: o.name, start_date: o.start_date, end_date: o.end_date };
    if (!edit.name || !edit.start_date || !edit.end_date || edit.end_date < edit.start_date) {
      toast.error('Give the term a name, a first day and a last day (last day not before the first).');
      return;
    }
    setBusy(true);
    try {
      await plannerApi('/api/scheduling/planner/semesters', 'POST', { name: edit.name, start_date: edit.start_date, end_date: edit.end_date });
      toast.success(`Made the term ${edit.name}. No existing term was changed.`);
      await load();
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the term');
    } finally {
      setBusy(false);
    }
  };

  const saveTermDates = async (t: YearTerm) => {
    const d = termDates[t.id];
    if (!d || !d.start_date || !d.end_date || d.end_date < d.start_date) {
      toast.error('Give the term a first day and a last day (last day not before the first).');
      return;
    }
    setBusy(true);
    try {
      await plannerApi(`/api/scheduling/planner/semesters/${t.id}`, 'PUT', { start_date: d.start_date, end_date: d.end_date });
      toast.success(`Saved ${t.name}: ${d.start_date} to ${d.end_date}`);
      setTermDates(prev => {
        const n = { ...prev };
        delete n[t.id];
        return n;
      });
      delete termCtx.current[t.id];
      await load();
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the term dates');
    } finally {
      setBusy(false);
    }
  };

  // ---- new starts ----------------------------------------------------------------------------
  const addNewStart = async (abbr: 'PM' | 'EMT' | 'AEMT') => {
    if (!data || data.terms.length === 0) return;
    try {
      const ctx = await loadTerm(data.terms[0].id, false);
      const programType = programTypeOf(abbr) as string;
      const ever = ctx.all_group_numbers.filter(g => programTypeOf(g.program_abbreviation) === programType).map(g => g.cohort_number);
      const already = newStarts.filter(n => n.abbr === abbr).map(n => n.groupNumber);
      setNewStarts(prev => [
        ...prev,
        { key: `new-${abbr}-${prev.length}`, abbr, groupNumber: nextGroupNumber([...ever, ...already]), days: DEFAULT_DAYS[programType] ?? [], first: '' },
      ]);
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the group numbers');
    }
  };
  const patchNew = (key: string, p: Partial<NewStart>) => {
    setNewStarts(prev => prev.map(n => (n.key === key ? { ...n, ...p } : n)));
    invalidate();
  };

  const termCols = termsShown.filter(t => rows.some(r => r.cells.some(c => c.termId === t.id)) || data?.terms.some(x => x.id === t.id));
  const hasMissingCol = rows.some(r => r.cells.some(c => c.state === 'term_missing'));
  const doneAll = picked.length > 0 && picked.every(p => results[p.key]?.ok);
  const previewProblems = previews ? picked.filter(p => previews[p.key]?.problem) : [];

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Set up a year</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
          Every group&apos;s whole timeline, groups down and terms across. Tick the semesters to make, press Preview once, then Create once.
          Each later semester goes in the FIRST term after the one before it, by term order (15 class weeks, {weeksOff} week{weeksOff === 1 ? '' : 's'} off,
          breaks skipped, a holiday costs its day). Dates marked <em>estimate</em> are worked out, not recorded. Nothing is written until you press Create.
        </p>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-400">Could not load the year: {error}</p>}
      {!data && !error && <p className="text-sm text-gray-600 dark:text-gray-400">Loading...</p>}
      {data && (
        <div className="space-y-4 text-sm text-gray-700 dark:text-gray-300">
          {data.no_class_error && (
            <p className="text-red-700 dark:text-red-400">The no-class dates could not be read, so these dates ignore breaks. Do not rely on them.</p>
          )}

          {flags.length > 0 && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-1">
              {flags.map((f, i) => <p key={i} className="text-amber-800 dark:text-amber-300">{f.words}</p>)}
              <p className="text-xs">Fix a term&apos;s dates in its column header below.</p>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700 align-top">
                  <th className="py-2 pr-3">Group</th>
                  {termCols.map(t => {
                    const typed = termDates[t.id];
                    const orig = data.terms.find(x => x.id === t.id) as YearTerm;
                    const changed = !!typed && (typed.start_date !== orig.start_date || typed.end_date !== orig.end_date);
                    return (
                      <th key={t.id} className="py-2 pr-3 font-medium">
                        <div className="text-gray-900 dark:text-gray-100">{t.name}</div>
                        <div className="flex flex-wrap gap-1 items-center">
                          <input type="date" className={inputCls} aria-label={`${t.name} first day`} value={t.start_date}
                            onChange={e => setTermDates(p => ({ ...p, [t.id]: { start_date: e.target.value, end_date: p[t.id]?.end_date ?? orig.end_date } }))} />
                          <input type="date" className={inputCls} aria-label={`${t.name} last day`} value={t.end_date}
                            onChange={e => setTermDates(p => ({ ...p, [t.id]: { start_date: p[t.id]?.start_date ?? orig.start_date, end_date: e.target.value } }))} />
                          {changed && <button type="button" className={btnCls} disabled={busy} onClick={() => saveTermDates(orig)}>Save term dates</button>}
                        </div>
                      </th>
                    );
                  })}
                  {hasMissingCol && <th className="py-2 pr-3">Term not made yet</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ group: g, cells, fresh }) => {
                  const label = `${g.program_abbreviation} Group ${g.cohort_number}`;
                  const days = g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS[programTypeOf(g.program_abbreviation) ?? 'paramedic'] ?? [4, 5];
                  return (
                    <tr key={g.cohort_id} className="border-b border-gray-100 dark:border-gray-800 align-top">
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <strong>{label}</strong>{fresh && <span className="ml-1 text-xs text-blue-700 dark:text-blue-300">new start</span>}
                        {!fresh && (
                          <div className="text-xs text-gray-600 dark:text-gray-400">
                            {days.map(d => DAY_NAMES[d]).join(' / ')}
                            {!(g.class_days && g.class_days.length > 0) && ' (assumed, no schedule yet)'}
                          </div>
                        )}
                        {fresh && (
                          <div className="mt-1 space-y-1">
                            <label className="block text-xs">Group number
                              <input type="number" min={1} className={`${inputCls} w-24 ml-1`} value={fresh.groupNumber}
                                onChange={e => patchNew(fresh.key, { groupNumber: parseInt(e.target.value, 10) || fresh.groupNumber })} />
                            </label>
                            <label className="block text-xs">First day
                              <input type="date" className={`${inputCls} ml-1`} value={fresh.first} onChange={e => patchNew(fresh.key, { first: e.target.value })} />
                            </label>
                            <DayChips days={fresh.days} onChange={d => patchNew(fresh.key, { days: d })} label={`${label} class days`} />
                            <button type="button" className="text-xs underline min-h-[44px]" onClick={() => { setNewStarts(p => p.filter(n => n.key !== fresh.key)); invalidate(); }}>Remove this start</button>
                          </div>
                        )}
                        {!fresh && g.stages.length === 0 && (
                          <div className="mt-1 flex flex-wrap gap-1 items-center">
                            <span className="text-xs text-amber-700 dark:text-amber-400">No semester recorded. Enter one:</span>
                            <select className={inputCls} aria-label={`Semester of ${label}`} value={entered[g.cohort_id]?.stage ?? ''}
                              onChange={e => { setEntered(p => ({ ...p, [g.cohort_id]: { stage: e.target.value, start: p[g.cohort_id]?.start ?? '' } })); invalidate(); }}>
                              <option value="">semester</option>
                              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                            </select>
                            <input type="date" className={inputCls} aria-label={`First day of ${label}`} value={entered[g.cohort_id]?.start ?? ''}
                              onChange={e => { setEntered(p => ({ ...p, [g.cohort_id]: { stage: p[g.cohort_id]?.stage ?? '', start: e.target.value } })); invalidate(); }} />
                          </div>
                        )}
                        {fresh && !fresh.first && <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">Enter a first day to lay out its semesters.</div>}
                      </td>
                      {termCols.map(t => (
                        <td key={t.id} className="py-3 pr-3">
                          {cells.filter(c => c.termId === t.id).map(c => {
                            const key = cellKey(g.cohort_id, c);
                            return (
                              <Cell
                                key={c.stage}
                                label={label}
                                cell={c}
                                ticked={isTicked(key, c)}
                                onTick={v => { setTicks(p => ({ ...p, [key]: v })); invalidate(); }}
                                onTry={r => { setTryBreaks(p => [...p, r]); invalidate(); }}
                                termMissing={false}
                                edit={edits[key] ?? {}}
                                onEdit={p => patchEdit(key, p)}
                                groupDays={days}
                                programType={programTypeOf(g.program_abbreviation) ?? 'paramedic'}
                                preview={previews?.[key]}
                                result={results[key]}
                                teachersOpen={!!teachersOpen[key]}
                                onToggleTeachers={async () => {
                                  setTeachersOpen(p => ({ ...p, [key]: !p[key] }));
                                  if (c.termId) { try { await loadTerm(c.termId, false); } catch { /* shown on Preview */ } }
                                }}
                                teacherPanel={teachersOpen[key] && c.termId && termCtx.current[c.termId]
                                  ? <TeacherPanel
                                      ctx={termCtx.current[c.termId]}
                                      programType={programTypeOf(g.program_abbreviation) ?? 'paramedic'}
                                      stage={c.stage}
                                      choice={choice[key]}
                                      onPick={(courseK, ids) => {
                                        setChoice(prev => {
                                          const next = { ...(prev[key] ?? {}) };
                                          if (ids === null) delete next[courseK]; else next[courseK] = ids;
                                          return { ...prev, [key]: next };
                                        });
                                        invalidate();
                                      }}
                                    />
                                  : null}
                                labsHelp={c.termId && termCtx.current[c.termId] ? labHelpFor(termCtx.current[c.termId], programTypeOf(g.program_abbreviation) ?? 'paramedic', c.stage) : null}
                              />
                            );
                          })}
                        </td>
                      ))}
                      {hasMissingCol && (
                        <td className="py-3 pr-3">
                          {cells.filter(c => c.state === 'term_missing').map(c => (
                            <Cell key={c.stage} label={label} cell={c} ticked={false} onTick={() => {}} onTry={r => setTryBreaks(p => [...p, r])} termMissing
                              edit={{}} onEdit={() => {}} groupDays={days} programType="paramedic" labsHelp={null} teachersOpen={false} onToggleTeachers={() => {}} teacherPanel={null} />
                          ))}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <p>No groups to lay out yet.</p>}

          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-gray-900 dark:text-gray-100">Start a new group:</span>
            <button type="button" className={btnCls} onClick={() => addNewStart('PM')}>+ Paramedic start</button>
            <button type="button" className={btnCls} onClick={() => addNewStart('EMT')}>+ EMT start</button>
            <button type="button" className={btnCls} onClick={() => addNewStart('AEMT')}>+ AEMT start</button>
            <span className="text-xs">The group is made only when you press Create, with its first semester.</span>
          </div>

          {missing.length > 0 && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-3">
              <p className="font-medium text-gray-900 dark:text-gray-100">A term the timeline needs does not exist yet</p>
              {missing.map(o => {
                const edit = offers[o.name] ?? { name: o.name, start_date: o.start_date, end_date: o.end_date };
                return (
                  <div key={o.name} className="flex flex-wrap items-center gap-2">
                    <input className={`${inputCls} w-40`} aria-label="Term name" value={edit.name} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, name: e.target.value } }))} />
                    <input type="date" className={inputCls} aria-label="Term first day" value={edit.start_date} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, start_date: e.target.value } }))} />
                    <input type="date" className={inputCls} aria-label="Term last day" value={edit.end_date} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, end_date: e.target.value } }))} />
                    <span className="text-xs text-amber-700 dark:text-amber-400">estimate</span>
                    <button type="button" className={btnCls} disabled={busy} onClick={() => makeTerm(o)}>Make this term</button>
                  </div>
                );
              })}
              <p className="text-xs">Pressing Make this term adds one NEW term (the Semesters page route). It only adds; a name that is already taken is refused.</p>
            </div>
          )}

          {/* ONE Preview and ONE Create */}
          <div className="rounded-md border border-gray-200 dark:border-gray-700 p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium text-gray-900 dark:text-gray-100">{picked.length} semester{picked.length === 1 ? '' : 's'} ticked</span>
              <button type="button" className={btnCls} disabled={busy || running || picked.length === 0} onClick={runPreview}>
                {busy ? 'Reading...' : 'Preview the ticked semesters'}
              </button>
              {!confirming && (
                <button type="button" className={primaryBtn} disabled={busy || running || !previews || picked.length === 0 || previewProblems.length > 0 || doneAll}
                  onClick={() => setConfirming(true)}>
                  Create the ticked semesters
                </button>
              )}
              {confirming && (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-gray-900 dark:text-gray-100">
                    Create {picked.length} semester{picked.length === 1 ? '' : 's'} for {new Set(picked.map(p => p.row.group.cohort_id)).size} group(s)? Only new class days (and lab days where ticked) are added; nothing is deleted.
                  </span>
                  <button type="button" className={primaryBtn} disabled={running} onClick={runCreate}>Yes, create them</button>
                  <button type="button" className={btnCls} onClick={() => setConfirming(false)}>Cancel</button>
                </span>
              )}
              {running && <span>Creating...</span>}
            </div>
            {!previews && picked.length > 0 && <p className="text-xs">Press Preview to see every semester&apos;s first and last class day, class days, class weeks, what a holiday or break takes, lab days and who teaches. Create unlocks after a Preview with no problems.</p>}
            {previewProblems.length > 0 && (
              <div className="text-amber-800 dark:text-amber-300 space-y-1">
                {previewProblems.map(p => <p key={p.key}>{p.row.group.program_abbreviation} Group {p.row.group.cohort_number}, semester {p.cell.stage}: {previews?.[p.key]?.problem} Untick it or fix it, then Preview again.</p>)}
              </div>
            )}
            {report.length > 0 && (
              <div className="space-y-1">
                <p className="font-medium text-gray-900 dark:text-gray-100">What was written</p>
                {report.map((l, i) => (
                  <p key={i} className={l.ok ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}>{l.line}</p>
                ))}
              </div>
            )}
            <p className="text-xs">
              A semester that fails stops that group&apos;s later semesters; other groups still run. Pressing Create again is safe: a finished step is never repeated and class days are never written twice.
              Editing a date does not move the later semesters; they are re-worked when the year is reloaded.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function labHelpFor(ctx: Ctx, programType: string, stage: number): string | null {
  // A stand-in row is enough: only program type and semester decide whether labs can be placed.
  const row = { programType, semesterNumber: stage } as UiRow;
  const env = { ctx, semester: ctx.semester, stdStart: ctx.semester.start_date, stdEnd: ctx.semester.end_date, ranges: [] } as TermEnv;
  return labInfoFor(env, row).blocker;
}

function DayChips({ days, onChange, label }: { days: number[]; onChange: (d: number[]) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5, 6, 0].map(d => {
        const on = days.includes(d);
        return (
          <button key={d} type="button" aria-pressed={on} onClick={() => onChange(on ? days.filter(x => x !== d) : [...days, d].sort((a, b) => a - b))}
            className={`min-h-[44px] min-w-[44px] rounded-md border text-xs ${on ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100'}`}>
            {DAY_NAMES[d]}
          </button>
        );
      })}
    </div>
  );
}

function TeacherPanel({ ctx, programType, stage, choice, onPick }: {
  ctx: Ctx;
  programType: string;
  stage: number;
  choice: Record<string, string[]> | undefined;
  onPick: (courseK: string, ids: string[] | null) => void;
}) {
  const row = { programType, semesterNumber: stage } as UiRow;
  const env = { ctx, semester: ctx.semester, stdStart: ctx.semester.start_date, stdEnd: ctx.semester.end_date, ranges: [] } as TermEnv;
  const lines = linesFor(env, row);
  const people = ctx.all_instructors ?? ctx.instructors ?? [];
  if (lines.length === 0) return <p className="text-xs">No on-ground courses on the template for this semester.</p>;
  return (
    <div className="space-y-1 mt-1">
      {lines.map(l => {
        const ids = idsFor(choice, l);
        const picked = choice?.[l.key];
        return (
          <label key={l.key} className="block text-xs">
            {l.course_code}
            <select
              className={`${inputCls} ml-1 max-w-[14rem]`}
              value={picked === undefined ? '__template__' : picked[0] ?? ''}
              onChange={e => {
                const v = e.target.value;
                if (v === '__template__') onPick(l.key, null); else onPick(l.key, v ? [v] : []);
              }}
            >
              <option value="__template__">Template ({l.template_ids.length > 0 ? l.template_ids.map(id => people.find(p => p.id === id)?.name ?? ctx.last_people?.[id]?.name ?? 'unknown').join(', ') : 'nobody'})</option>
              <option value="">Nobody</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {ids.length === 0 && <span className="ml-1 text-amber-700 dark:text-amber-400">nobody set</span>}
          </label>
        );
      })}
    </div>
  );
}

function Cell({
  label, cell, ticked, onTick, onTry, termMissing, edit, onEdit, groupDays, programType, preview, result,
  teachersOpen, onToggleTeachers, teacherPanel, labsHelp,
}: {
  label: string;
  cell: YearCell;
  ticked: boolean;
  onTick: (v: boolean) => void;
  onTry: (r: NoClassRange) => void;
  termMissing: boolean;
  edit: CellEdit;
  onEdit: (p: CellEdit) => void;
  groupDays: number[];
  programType: string;
  preview?: CellPreview;
  result?: { ok: boolean; message: string };
  teachersOpen: boolean;
  onToggleTeachers: () => void;
  teacherPanel: React.ReactNode;
  labsHelp: string | null;
}) {
  const selectable = cell.state === 'will_create';
  const on = selectable && ticked;
  const days = edit.days ?? groupDays;
  const laterDays = edit.later ?? effectiveLaterDays(days, null, programType === 'paramedic' && cell.stage === 3);
  const twoStep = programType === 'paramedic' && cell.stage === 3;
  const pv = preview?.preview;
  return (
    <div className="mb-3 min-w-[13rem] max-w-[18rem]">
      <label className="flex items-start gap-2 min-h-[44px]">
        <input
          type="checkbox"
          className="mt-1 h-5 w-5"
          checked={on}
          disabled={!selectable}
          onChange={e => onTick(e.target.checked)}
          aria-label={`Tick semester ${cell.stage} of ${label}${termMissing ? ' (term not made yet)' : ''}`}
        />
        <span>
          <span className="block font-medium text-gray-900 dark:text-gray-100">Semester {cell.stage}</span>
          <span className="block">{fmt(edit.first ?? cell.start)} to {fmt(edit.last ?? cell.end)}</span>
          <span className="block text-xs">{cell.classWeeks} class weeks{cell.isEstimate ? ', estimate' : ', recorded'}</span>
          <span className={`block text-xs ${stateClass[cell.state]}`}>{cellStateWords(cell.state)}</span>
        </span>
      </label>
      {on && (
        <div className="space-y-1 pl-7">
          <div className="flex flex-wrap gap-1">
            <input type="date" className={inputCls} aria-label={`First day, ${label} semester ${cell.stage}`} value={edit.first ?? cell.start} onChange={e => onEdit({ first: e.target.value })} />
            <input type="date" className={inputCls} aria-label={`Last day, ${label} semester ${cell.stage}`} value={edit.last ?? cell.end} onChange={e => onEdit({ last: e.target.value })} />
          </div>
          <div className="text-xs">{twoStep ? 'Week 1 days' : 'Class days'}</div>
          <DayChips days={days} onChange={d => onEdit({ days: d })} label={`Class days, ${label} semester ${cell.stage}`} />
          {twoStep && (
            <>
              <div className="text-xs">From week 2 (one day by default)</div>
              <DayChips days={laterDays} onChange={d => onEdit({ later: d })} label={`From week 2, ${label} semester ${cell.stage}`} />
            </>
          )}
          <label className="flex items-center gap-2 text-xs min-h-[44px]">
            <input type="checkbox" className="h-5 w-5" checked={!!edit.labs && !labsHelp} disabled={!!labsHelp} onChange={e => onEdit({ labs: e.target.checked })} />
            Also place labs{labsHelp ? ` (not possible: ${labsHelp})` : ''}
          </label>
          <button type="button" className="text-xs underline min-h-[44px]" onClick={onToggleTeachers}>{teachersOpen ? 'Hide who teaches' : 'Edit who teaches'}</button>
          {teacherPanel}
        </div>
      )}
      {on && pv && (
        <div className="pl-7 text-xs space-y-0.5 text-gray-800 dark:text-gray-200">
          <p>First class day {pv.firstClassDay ? fmt(pv.firstClassDay) : 'none'}, last {pv.lastClassDay ? fmt(pv.lastClassDay) : 'none'}: {pv.classDayCount} class days, {pv.classWeeks ?? '?'} class weeks.</p>
          {(pv.notCreated?.length ?? 0) > 0 && <p>A holiday or break takes {pv.notCreated!.length} class day(s): {pv.notCreated!.slice(0, 4).map(n => `${fmt(n.date)} (${n.label})`).join(', ')}{pv.notCreated!.length > 4 ? '...' : ''}.</p>}
          {(pv.skippedWeeks?.length ?? 0) > 0 && <p>Break weeks skipped: {pv.skippedWeeks!.map(w => w.label || fmt(w.weekOf)).join(', ')}.</p>}
          {preview?.labs && <p>Lab days: {preview.labs.error ? `could not preview (${preview.labs.error})` : preview.labs.plan.create.length}.</p>}
          <p>Who teaches: {preview?.teachers && preview.teachers.length > 0 ? preview.teachers.join(', ') : 'nobody set on the templates'}{preview?.nobody && preview.nobody.length > 0 ? ` (no one for ${preview.nobody.join(', ')})` : ''}.</p>
          {pv.filedElsewhere.length > 0 && <p className="text-amber-700 dark:text-amber-400">Some dates would be filed under another term: {pv.filedElsewhere.map(f => f.semesterName).join(', ')}.</p>}
        </div>
      )}
      {on && preview && !pv && !preview.problem && <p className="pl-7 text-xs">No on-ground classes to preview; only the record is written.</p>}
      {result && <p className={`pl-7 text-xs ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{result.message}</p>}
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
