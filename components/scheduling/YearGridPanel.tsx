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
import PlausibleDateInput from './PlausibleDateInput';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '@/components/Toast';
import WeeksOffControl from '@/components/scheduling/WeeksOffControl';
import TemplateCheckPanel from '@/components/TemplateCheckPanel';
import { GUIDE_ANCHORS, guideSteps } from '@/lib/year-guide';
import { HOW_TO } from '@/lib/year-guide-instructions';
import { cellWeekLine, dateWithDayWords } from '@/lib/semester-year-cell';
import {
  WHICH_SEMESTER_PROMPT,
  draftHasContent,
  dropFinishedCells,
  maxNewStartSeq,
  parseDraft,
  clearTermDates,
  dropExistingStandIns,
  droppedStandInWords,
  mergeCellEdit,
  patchTermDate,
  reconcileTermDates,
  restoredWords,
  serializeDraft,
  termAfterLengthWords,
  termHasStarted,
  termLengthHint,
  whichSemesterWarning,
  type GridDraft,
} from '@/lib/semester-year-draft';
import { noClassForRange } from '@/lib/holidays';
import {
  doesNotFollowWords,
  followGroupCells,
  groupOnOwnDates,
  missingTermChain,
  overlapWords,
  termSuggestions,
  type EffectiveCell,
} from '@/lib/semester-year-follow';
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
  cellMode,
  confirmLine,
  createLock,
  defaultTicked,
  nextNewStartKey,
  orderPicked,
  previewLock,
  recordOnlyWords,
  rekeyAll,
  runCells,
  unsavedTermDates,
  visibleTerms,
  type CellMode,
} from '@/lib/semester-year-run';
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
  type RunState as RunStateT,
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
  holidays_error?: boolean;
  holiday_rules?: Parameters<typeof noClassForRange>[1];
  holiday_adjustments?: Parameters<typeof noClassForRange>[2];
}
/** What the grid knows about how a cell relates to the ones around it (all worked out from the dates now in the cell). */
interface CellFollow {
  follows: number | null;
  doesNotFollow: EffectiveCell['doesNotFollow'];
  overlap: boolean;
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

export default function YearGridPanel({
  weeksOff,
  weeksOffSaved,
  onWeeksOff,
  onSaveWeeksOff,
  userKey,
  reloadToken,
  onDataChanged,
}: {
  weeksOff: number;
  weeksOffSaved: number;
  onWeeksOff: (n: number) => void;
  onSaveWeeksOff: () => void;
  /** Who is typing, so a kept draft is per person. */
  userKey?: string;
  /** Goes up when the No-class dates section on the page saves; the grid re-reads its own no-class dates. */
  reloadToken?: number;
  /** Called after the grid saved a term, made a term, saved a break or finished a Create, so the one-term tab can re-read. */
  onDataChanged?: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<YearData | null>(null);
  const [error, setError] = useState<string | null>(null);
  // For a group with no recorded semester: what a person says it is and its first day (nothing guessed).
  const [entered, setEntered] = useState<Record<string, { stage: string; start: string }>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, CellEdit>>({});
  const [choice, setChoice] = useState<Record<string, Record<string, string[]>>>({});
  const [teachersOpen, setTeachersOpen] = useState<Record<string, boolean>>({});
  // Cells whose who-teaches read is on the network right now: only the button label reads it (never locks Preview or Create).
  const [teachersReading, setTeachersReading] = useState<Record<string, boolean>>({});
  const [newStarts, setNewStarts] = useState<NewStart[]>([]);
  // A winter break the person chose to try in this view only (not saved).
  const [tryBreaks, setTryBreaks] = useState<NoClassRange[]>([]);
  const [offers, setOffers] = useState<Record<string, { name: string; start_date: string; end_date: string }>>({});
  const [termDates, setTermDates] = useState<Record<string, { start_date: string; end_date: string }>>({});
  // "Keep my dates": a suggestion hidden for a term until a date on it or an earlier term changes (item 6).
  const [keptSug, setKeptSug] = useState<Record<string, string>>({});
  const [standInNotes, setStandInNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // WHAT the shared busy lock is waiting on, so the pressed control says so and no other control claims it.
  const [busyFor, setBusyFor] = useState<'preview' | 'term' | 'make' | 'break' | null>(null);
  // A "+ start" button is waiting on the network (it reads a whole term's set-up the first time).
  const [startReading, setStartReading] = useState(false);
  const [guideOpen, setGuideOpen] = useState(true);
  const [previews, setPreviews] = useState<Record<string, CellPreview> | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  // What the last Create wrote, one line per semester (kept after a new start becomes a real group).
  const [report, setReport] = useState<Array<{ ok: boolean; line: string }>>([]);
  const termCtx = useRef<Record<string, Ctx>>({});
  const runState = useRef(newRunState());
  // Never goes back, so two new starts can never share a key (even after one is removed).
  const newSeq = useRef({ n: 0 });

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

  // The No-class dates section on the page saved: re-read the grid's own no-class dates. Typed entries are state, so they stay.
  const firstToken = useRef(reloadToken);
  useEffect(() => {
    if (reloadToken === firstToken.current) return;
    firstToken.current = reloadToken;
    void load();
    setPreviews(null);
    setConfirming(false);
  }, [reloadToken, load]);

  // ---- typed entries survive a reload (kept per person in this tab's sessionStorage) -----------
  const storeKey = `pmi-year-grid-draft:v1:${userKey ?? 'anon'}`;
  const [hydrated, setHydrated] = useState(false);
  // The guide is open the first time and stays as the person left it (a convenience only; the screen works without storage).
  useEffect(() => {
    try { if (window.localStorage.getItem('pmi-year-guide-open') === 'no') setGuideOpen(false); } catch { /* storage blocked */ }
  }, []);
  const toggleGuide = () => {
    setGuideOpen(o => {
      try { window.localStorage.setItem('pmi-year-guide-open', o ? 'no' : 'yes'); } catch { /* storage blocked */ }
      return !o;
    });
  };
  const [restoredAt, setRestoredAt] = useState<string | null>(null);
  useEffect(() => {
    try {
      const stored = parseDraft(window.sessionStorage.getItem(storeKey));
      if (stored && draftHasContent(stored.draft)) {
        const d = stored.draft;
        setTicks(d.ticks);
        setEdits(d.edits);
        setChoice(d.choice);
        setEntered(d.entered);
        setNewStarts(d.newStarts);
        newSeq.current.n = Math.max(newSeq.current.n, maxNewStartSeq(d.newStarts));
        setTermDates(d.termDates);
        setRestoredAt(stored.savedAt);
      }
    } catch {
      /* storage blocked or damaged: the screen works without it */
    }
    setHydrated(true);
  }, [storeKey]);
  useEffect(() => {
    if (!hydrated) return;
    const draft: GridDraft = { ticks, edits, choice, entered, newStarts, termDates };
    try {
      if (draftHasContent(draft)) window.sessionStorage.setItem(storeKey, serializeDraft(draft, new Date().toISOString()));
      else window.sessionStorage.removeItem(storeKey);
    } catch {
      /* storage blocked or full: nothing is lost on screen */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, ticks, edits, choice, entered, newStarts, termDates]);
  // After a restore, once the real data is in: drop stand-ins for groups that exist now (item 11) and
  // typed term dates that match what is saved or belong to no term (items 8, 13).
  const reconciled = useRef(false);
  useEffect(() => {
    if (!data || !hydrated || reconciled.current) return;
    reconciled.current = true;
    const made = new Set(newStarts.map(n => n.key).filter(k => runState.current.createdIds[`${k}:1`]));
    const { kept, dropped } = dropExistingStandIns(newStarts, data.groups, made);
    if (dropped.length > 0) {
      const gone = new Set(dropped.map(n => n.key));
      const own = (k: string) => [...gone].some(g => k.startsWith(`${g}:`));
      setNewStarts(kept);
      setTicks(p => Object.fromEntries(Object.entries(p).filter(([k]) => !own(k))));
      setEdits(p => Object.fromEntries(Object.entries(p).filter(([k]) => !own(k))));
      setChoice(p => Object.fromEntries(Object.entries(p).filter(([k]) => !own(k))));
      setStandInNotes(dropped.map(droppedStandInWords));
    }
    setTermDates(p => {
      const r = reconcileTermDates(p, data.terms);
      return Object.keys(r).length === Object.keys(p).length ? p : r;
    });
  }, [data, hydrated, newStarts]);
  const startOver = () => {
    setTicks({});
    setEdits({});
    setChoice({});
    setEntered({});
    setNewStarts([]);
    setTermDates({});
    setTryBreaks([]);
    setRestoredAt(null);
    invalidate();
    try { window.sessionStorage.removeItem(storeKey); } catch { /* ignore */ }
  };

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
  // Breaks + the yearly holidays (a holiday only costs its class day), the same source the one-term screen uses.
  const savedRanges: NoClassRange[] = useMemo(() => {
    if (!data) return [];
    const breaks = data.no_class_ranges.map(r => ({ ...r, kind: 'break' as const }));
    if (data.terms.length === 0) return breaks;
    const starts = data.terms.map(t => t.start_date).sort();
    const ends = data.terms.map(t => t.end_date).sort();
    const endPlus = new Date(Date.parse(`${ends[ends.length - 1]}T00:00:00Z`) + 900 * 86400000).toISOString().slice(0, 10);
    return noClassForRange(breaks, data.holiday_rules ?? [], data.holiday_adjustments ?? [], starts[0], endPlus) as NoClassRange[];
  }, [data]);

  const baseRows = useMemo(() => {
    if (!data) return [];
    const ranges: NoClassRange[] = [...savedRanges, ...tryBreaks];
    // A group a stand-in row already made (its first semester half done) is shown once, as the stand-in.
    const madeByStandIn = new Set(newStarts.map(n => runState.current.createdIds[`${n.key}:1`]).filter(Boolean));
    const existing = data.groups
      .filter(g => !madeByStandIn.has(g.cohort_id))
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
        return { group: g, cells, fresh: null as NewStart | null, weekdays: g.class_days && g.class_days.length > 0 ? g.class_days : DEFAULT_DAYS[programType] ?? [4, 5], ownDates: groupOnOwnDates(g.stages, data.terms) };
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
      return { group: g, cells, fresh: n, weekdays: n.days.length > 0 ? n.days : DEFAULT_DAYS[programType] ?? [4, 5], ownDates: false };
    });
    return [...existing, ...created];
  }, [data, entered, tryBreaks, weeksOff, newStarts, termDates, savedRanges]);

  const allRanges: NoClassRange[] = useMemo(() => [...savedRanges, ...tryBreaks], [savedRanges, tryBreaks]);

  // Every later semester nobody typed in follows a change (item 2); a typed one keeps its dates and says so.
  // The dates, the winter warning and the flags all come from the dates NOW in each cell (items 11, 12).
  const rows = useMemo(
    () =>
      baseRows.map(r => {
        const typed: Record<number, { first?: string; last?: string; days?: number[]; later?: number[] }> = {};
        for (const c of r.cells) {
          const e = edits[`${r.group.cohort_id}:${c.stage}`];
          if (e) typed[c.stage] = { first: e.first, last: e.last, days: e.days, later: e.later };
        }
        const eff = followGroupCells(r.cells, typed, {
          weekdays: r.weekdays,
          ranges: allRanges,
          weeksOff,
          oneDayLaterStages: programTypeOf(r.group.program_abbreviation) === 'paramedic' ? [3] : [],
        });
        const cells = r.cells.map(c => {
          const e = eff.find(x => x.stage === c.stage) as EffectiveCell;
          return { ...c, start: e.first, end: e.last, winter: e.winter };
        });
        const follow: Record<number, CellFollow> = {};
        for (const e of eff) follow[e.stage] = { follows: e.follows, doesNotFollow: e.doesNotFollow, overlap: e.overlapsPrevious };
        return { ...r, cells, eff, follow };
      }),
    [baseRows, edits, allRanges, weeksOff]
  );
  const termsShown: YearTerm[] = useMemo(
    () => (data ? data.terms.map(t => ({ ...t, ...(termDates[t.id] ?? {}) })) : []),
    [data, termDates]
  );
  // Every missing term the laid-out timelines need, at once, each from the term suggestion (item 14).
  const missing = useMemo(() => {
    const cellsByGroup = rows.map(r => ({ cohortId: r.group.cohort_id, cells: r.cells }));
    if (missingTermOffers(cellsByGroup, new Set(termsShown.map(t => t.name))).length === 0) return [];
    const need = rows.flatMap(r => r.cells.filter(c => c.state === 'term_missing').map(c => ({ cohortId: r.group.cohort_id, stage: c.stage, start: c.start, end: c.end })));
    const until = need.reduce<string | null>((m, c) => (m === null || c.end > m ? c.end : m), null);
    return missingTermChain(termsShown, until, need, allRanges, weeksOff);
  }, [rows, termsShown, allRanges, weeksOff]);
  const today = new Date().toISOString().slice(0, 10);
  // A suggestion under each later term when an earlier term was typed or it does not line up (item 3). Never filled without a press.
  const termSugs = useMemo(
    () => (data ? termSuggestions(termsShown, data.terms, allRanges, weeksOff, new Set(data.groups.flatMap(g => g.terms_with_class_days)), 15, today) : []),
    [data, termsShown, allRanges, weeksOff, today]
  );
  const termsByStart = useMemo(() => [...termsShown].sort((a, b) => (a.start_date < b.start_date ? -1 : 1)), [termsShown]);
  // Typed-but-unsaved term dates lock Preview and Create (they read saved dates only).
  const unsavedIds = useMemo(() => (data ? unsavedTermDates(termDates, data.terms) : []), [data, termDates]);
  // A term is a column when a cell sits in it, it has typed dates, or its SAVED last day is not past (item 1).
  const termCols = useMemo(
    () => visibleTerms(termsShown, new Set(rows.flatMap(r => r.cells.map(c => c.termId).filter((x): x is string => !!x))), today, { saved: data?.terms, typedIds: new Set(unsavedIds) }),
    [termsShown, rows, today, data, unsavedIds]
  );
  const flags = useMemo(
    () => termFlags(
      termCols,
      rows.flatMap(r => r.cells.map(c => ({
        termId: c.termId,
        start: c.start,
        end: c.end,
        label: `${r.group.program_abbreviation} Group ${r.group.cohort_number} semester ${c.stage}`,
        // Recorded, typed, or a group whose recorded semesters already sit outside their terms: its own dates.
        ownDates: c.source === 'recorded' || r.ownDates || edits[`${r.group.cohort_id}:${c.stage}`]?.first !== undefined || edits[`${r.group.cohort_id}:${c.stage}`]?.last !== undefined,
      })))
    ).filter(f => !(f.kind === 'overlap' && termSugs.some(s => s.termId === f.termId))),
    [termCols, rows, edits, termSugs]
  );
  const unsavedNames = unsavedIds.map(id => data?.terms.find(t => t.id === id)?.name ?? 'a term');
  const previewLockWords = previewLock(unsavedNames);

  // "Put the saved dates back": removes what was typed for that term (no reload needed).
  const putSavedBack = (termId: string) => {
    setTermDates(p => clearTermDates(p, termId));
    invalidate();
  };
  // What a "Keep my dates" is tied to: this term's dates and every earlier term's. A change in any of them brings the suggestion back.
  const sugSignature = (termId: string): string => {
    const i = termsByStart.findIndex(x => x.id === termId);
    return termsByStart.slice(0, i + 1).map(x => `${x.id}:${x.start_date}:${x.end_date}`).join('|');
  };
  const keepDates = (termId: string) => setKeptSug(p => ({ ...p, [termId]: sugSignature(termId) }));

  const cellKey = (cohortId: string, c: YearCell) => `${cohortId}:${c.stage}`;
  const isTicked = (key: string, c: YearCell) => ticks[key] ?? defaultTicked(c.state, cellMode(c));
  // Two semesters of one group that overlap block Create until one date is fixed (item 12).
  const overlapLines = rows.flatMap(r =>
    overlapWords(`${r.group.program_abbreviation} Group ${r.group.cohort_number}`, r.eff, st => {
      const c = r.cells.find(x => x.stage === st);
      return !!c && isTicked(`${r.group.cohort_id}:${st}`, c);
    })
  );
  const createLockWords = [createLock(unsavedNames, tryBreaks.length), ...overlapLines].filter(Boolean).join(' ') || null;
  const patchEdit = (key: string, p: CellEdit) => {
    setEdits(prev => ({ ...prev, [key]: mergeCellEdit<CellEdit>(prev[key], p) }));
    invalidate();
  };

  // ---- ticked cells, in run order (by group, then by term date) ------------------------------
  interface Picked { key: string; row: (typeof rows)[number]; cell: YearCell; mode: CellMode }
  const picked: Picked[] = useMemo(() => {
    const out: Picked[] = [];
    for (const { row, cell } of orderPicked(rows)) {
      const key = cellKey(row.group.cohort_id, cell);
      const mode = cellMode(cell);
      if (mode && isTicked(key, cell)) out.push({ key, row, cell, mode });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, ticks]);

  /** The one-term row for a cell: the SAME row shape the one-term screen builds. */
  const rowForCell = (ctx: Ctx, p: Picked, firstCellKey: string | null): UiRow | string => {
    const g = p.row.group;
    const edit = edits[p.key] ?? {};
    // The cell's dates now: typed, worked out, or recorded (a recorded cell ignores anything typed).
    const first = p.cell.start;
    const last = p.cell.end;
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
    if (p.mode !== 'full') row.recordOnly = p.mode;
    return row;
  };

  const envFor = (ctx: Ctx, termId: string, row: UiRow): TermEnv | null => {
    // Saved term dates only: typed-but-unsaved dates never reach the plan or the generator.
    const t = data?.terms.find(x => x.id === termId);
    if (!t) return null;
    const semester = { ...ctx.semester, start_date: t.start_date, end_date: t.end_date };
    return { ctx, semester, stdStart: t.start_date, stdEnd: t.end_date, ranges: rangesForWindow(ctx, [t.start_date, t.end_date, row.firstDay, row.lastDay]) };
  };

  const nameOf = (ctx: Ctx, id: string) =>
    ctx.all_instructors?.find(i => i.id === id)?.name ?? ctx.last_people?.[id]?.name ?? ctx.instructors?.find(i => i.id === id)?.name ?? '(unknown instructor)';

  // ---- template check: ONE full-width section, one panel per program + semester among ticked FULL cells ----
  const checkGroupKey = (abbr: string | null, stage: number) => `${abbr ?? ''}|${stage}`;
  const checkGroups = useMemo(() => {
    const m = new Map<string, { key: string; abbr: string | null; stage: number; labels: string[]; cohortId: string | null; termIds: string[] }>();
    for (const p of picked) {
      if (p.mode !== 'full' || !p.cell.termId) continue;
      const abbr = p.row.group.program_abbreviation;
      const k = checkGroupKey(abbr, p.cell.stage);
      const label = `${abbr} Group ${p.row.group.cohort_number}`;
      const g = m.get(k) ?? { key: k, abbr, stage: p.cell.stage, labels: [] as string[], cohortId: null as string | null, termIds: [] as string[] };
      if (!g.labels.includes(label)) g.labels.push(label);
      if (!g.cohortId && !p.row.fresh) g.cohortId = p.row.group.cohort_id;
      if (!g.termIds.includes(p.cell.termId)) g.termIds.push(p.cell.termId);
      m.set(k, g);
    }
    return Array.from(m.values());
  }, [picked]);
  const checkRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const openCheck = (k: string) => {
    const el = checkRefs.current[k];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const toggle = el.querySelector<HTMLButtonElement>('button[aria-expanded]');
    if (toggle && toggle.getAttribute('aria-expanded') === 'false') toggle.click();
  };

  // ---- ONE Preview across every ticked cell --------------------------------------------------
  const runPreview = async () => {
    if (previewLockWords) { toast.error(previewLockWords); return; }
    setBusy(true);
    setBusyFor('preview');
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
        // A record-only semester writes no class days, so there is nobody to name.
        const lines = p.mode === 'full' ? linesFor(env, r) : [];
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
      setBusyFor(null);
    }
  };

  // ---- ONE Create across every ticked cell ---------------------------------------------------
  const runCreate = async () => {
    if (createLockWords) { toast.error(createLockWords); return; }
    setRunning(true);
    setConfirming(false);
    let out: Record<string, { ok: boolean; message: string }> = { ...results };
    try {
      const firstKeyOf = (cohortKey: string) => picked.find(x => x.row.group.cohort_id === cohortKey && x.cell.stage === 1)?.key ?? null;
      out = await runCells(
        picked.map(p => ({ key: p.key, groupId: p.row.group.cohort_id })),
        results,
        async c => {
          const p = picked.find(x => x.key === c.key) as Picked;
          // A fresh read of the term right before writing: counts and group lists are what is in the database now.
          const ctx = await loadTerm(p.cell.termId as string, true);
          const r = rowForCell(ctx, p, firstKeyOf(c.groupId));
          if (typeof r === 'string') return { ok: false, message: r };
          if (r.kind === 'continuing' && !r.cohortId) {
            return { ok: false, message: 'This group does not exist yet (its first semester was not created), so nothing was written.' };
          }
          const env = envFor(ctx, p.cell.termId as string, r);
          if (!env) return { ok: false, message: 'Term not found. Nothing was written.' };
          return createRowSteps({
            env,
            row: r,
            choice: choice[p.key],
            wantLabs: p.mode === 'full' && !!edits[p.key]?.labs,
            labPreviewPlan: previews?.[p.key]?.labs?.plan,
            state: runState.current,
            api: plannerApi,
          });
        },
        o => setResults({ ...o })
      );
    } finally {
      setReport(
        picked
          .filter(p => out[p.key])
          .map(p => ({ ok: out[p.key].ok, line: `${p.row.group.program_abbreviation} Group ${p.row.group.cohort_number}, semester ${p.cell.stage} (${p.cell.termName}): ${out[p.key].message}` }))
      );
      await load();
      onDataChanged?.();
      // A new start whose first semester was made is a real group now. Drop the stand-in row (so it is
      // not listed twice) and hand everything typed or remembered for it to the real group's id, so a
      // second press continues a half-failed start instead of meeting "already has class days".
      const made = newStarts.filter(n => out[`${n.key}:1`]?.ok && runState.current.createdIds[`${n.key}:1`]);
      if (made.length > 0) {
        let maps = {
          ticks: ticks as Record<string, unknown>,
          edits: edits as Record<string, unknown>,
          choice: choice as Record<string, unknown>,
          teachersOpen: teachersOpen as Record<string, unknown>,
          results: out as Record<string, unknown>,
          stepsDone: runState.current.stepsDone as Record<string, unknown>,
          startedPlans: runState.current.startedPlans as Record<string, unknown>,
          createdIds: runState.current.createdIds as Record<string, unknown>,
        };
        for (const n of made) {
          const realId = runState.current.createdIds[`${n.key}:1`];
          // The group's class days are what was typed for the start (the stored schedule can lag).
          const seeded = { ...maps.edits } as Record<string, CellEdit>;
          for (const st of [2, 3, 4]) seeded[`${n.key}:${st}`] = { days: n.days, ...(seeded[`${n.key}:${st}`] ?? {}) };
          maps = rekeyAll({ ...maps, edits: seeded }, n.key, realId);
        }
        setTicks(maps.ticks as Record<string, boolean>);
        setEdits(maps.edits as Record<string, CellEdit>);
        setChoice(maps.choice as Record<string, Record<string, string[]>>);
        setTeachersOpen(maps.teachersOpen as Record<string, boolean>);
        setResults(maps.results as Record<string, { ok: boolean; message: string }>);
        runState.current.stepsDone = maps.stepsDone as RunStateT['stepsDone'];
        runState.current.startedPlans = maps.startedPlans as RunStateT['startedPlans'];
        runState.current.createdIds = maps.createdIds as RunStateT['createdIds'];
        setNewStarts(prev => prev.filter(n => !made.some(m => m.key === n.key)));
      }
      // A cell whose Create finished is real now: what was typed for it is no longer a draft.
      const okKeys = Object.keys(out).filter(k => out[k]?.ok);
      if (okKeys.length > 0) {
        const withRekeyed = new Set(okKeys);
        for (const n of made) {
          const realId = runState.current.createdIds[`${n.key}:1`];
          for (const k of okKeys) if (k.startsWith(`${n.key}:`)) withRekeyed.add(`${realId}:${k.slice(n.key.length + 1)}`);
        }
        const gone = Array.from(withRekeyed);
        setTicks(p => dropFinishedCells({ ticks: p, edits: {}, choice: {}, entered: {}, newStarts: [], termDates: {} }, gone).ticks);
        setEdits(p => dropFinishedCells({ ticks: {}, edits: p, choice: {}, entered: {}, newStarts: [], termDates: {} }, gone).edits);
        setChoice(p => dropFinishedCells({ ticks: {}, edits: {}, choice: p, entered: {}, newStarts: [], termDates: {} }, gone).choice);
      }
      setRunning(false);
    }
  };

  // ---- save a missing winter break from the grid (item 13): the existing no-class-dates route, one press ----
  const saveBreak = async (first: string, last: string) => {
    if (!first || !last || last < first) {
      toast.error('Give the break a first day and a last day (last day not before the first).');
      return;
    }
    setBusy(true);
    setBusyFor('break');
    try {
      await plannerApi('/api/scheduling/planner/no-class-dates', 'POST', { start_date: first, end_date: last, label: 'Winter break' });
      toast.success(`Saved the winter break ${first} to ${last}. Everything you typed is kept.`);
      // The try (if any) is saved now; drop it so it is not counted twice. The grid re-reads its no-class dates.
      setTryBreaks(p => p.filter(b => !(b.start_date === first && b.end_date === last)));
      await load();
      onDataChanged?.();
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the break');
    } finally {
      setBusy(false);
      setBusyFor(null);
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
    setBusyFor('make');
    try {
      await plannerApi('/api/scheduling/planner/semesters', 'POST', { name: edit.name, start_date: edit.start_date, end_date: edit.end_date });
      toast.success(`Made the term ${edit.name}. No existing term was changed.`);
      await load();
      onDataChanged?.();
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not make the term');
    } finally {
      setBusy(false);
      setBusyFor(null);
    }
  };

  const saveTermDates = async (t: YearTerm) => {
    const d = termDates[t.id];
    if (!d || !d.start_date || !d.end_date || d.end_date < d.start_date) {
      toast.error('Give the term a first day and a last day (last day not before the first).');
      return;
    }
    setBusy(true);
    setBusyFor('term');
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
      onDataChanged?.();
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the term dates');
    } finally {
      setBusy(false);
      setBusyFor(null);
    }
  };

  // ---- new starts ----------------------------------------------------------------------------
  const addNewStart = async (abbr: 'PM' | 'EMT' | 'AEMT') => {
    if (!data || data.terms.length === 0 || startReading) return;
    setStartReading(true);
    try {
      const ctx = await loadTerm(data.terms[0].id, false);
      const programType = programTypeOf(abbr) as string;
      const ever = ctx.all_group_numbers.filter(g => programTypeOf(g.program_abbreviation) === programType).map(g => g.cohort_number);
      const already = newStarts.filter(n => n.abbr === abbr).map(n => n.groupNumber);
      setNewStarts(prev => [
        ...prev,
        { key: nextNewStartKey(abbr, newSeq.current), abbr, groupNumber: nextGroupNumber([...ever, ...already]), days: DEFAULT_DAYS[programType] ?? [], first: '' },
      ]);
      invalidate();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not read the group numbers');
    } finally {
      setStartReading(false);
    }
  };
  const addTry = (r: NoClassRange) => {
    setTryBreaks(p => (p.some(x => x.start_date === r.start_date && x.end_date === r.end_date) ? p : [...p, r]));
    invalidate();
  };
  const removeTry = (i: number) => {
    setTryBreaks(p => p.filter((_, j) => j !== i));
    invalidate();
  };
  const patchNew = (key: string, p: Partial<NewStart>) => {
    setNewStarts(prev => prev.map(n => (n.key === key ? { ...n, ...p } : n)));
    invalidate();
  };

  const hasMissingCol = rows.some(r => r.cells.some(c => c.state === 'term_missing'));
  const doneAll = picked.length > 0 && picked.every(p => results[p.key]?.ok);
  const confirmLines = picked.map(p => {
    const g = p.row.group;
    const programType = programTypeOf(g.program_abbreviation) ?? 'paramedic';
    const edit = edits[p.key] ?? {};
    const sched = g.class_days && g.class_days.length > 0 ? g.class_days : null;
    const days = edit.days ?? sched ?? DEFAULT_DAYS[programType] ?? [];
    const twoStep = programType === 'paramedic' && p.cell.stage === 3;
    const pv = previews?.[p.key];
    return {
      key: p.key,
      line: confirmLine({
        groupLabel: `${g.program_abbreviation} Group ${g.cohort_number}`,
        stage: p.cell.stage,
        termName: p.cell.termName,
        first: p.cell.start,
        last: p.cell.end,
        mode: p.mode,
        days,
        laterDays: twoStep ? edit.later ?? effectiveLaterDays(days, null, true) : null,
        daysAssumed: !edit.days && !sched && !p.row.fresh,
        laterUntouched: twoStep && !edit.later,
        labs: !!edit.labs,
        teachers: pv?.teachers ?? [],
        nobody: pv?.nobody ?? [],
      }),
    };
  });
  const previewProblems = previews ? picked.filter(p => previews[p.key]?.problem) : [];

  // Why a button is locked, in words, shown next to it (never a lock that points at something not on the screen).
  const previewWhy: string | null = previewLockWords ?? (picked.length === 0 ? 'Preview is locked: tick at least one semester in the grid.' : null);
  const createWhy: string | null =
    createLockWords ??
    (picked.length === 0 ? 'Create is locked: tick at least one semester in the grid, then press Preview.'
      : !previews ? 'Create is locked until you press Preview for what is ticked now (any change clears the Preview).'
      : previewProblems.length > 0 ? 'Create is locked: a previewed semester has a problem, listed below. Untick it or fix it, then Preview again.'
      : doneAll ? 'Create is locked: every ticked semester was already created. Tick another to go on.'
      : null);

  const guide = guideSteps({
    termCount: data?.terms.length ?? 0,
    unsavedTermCount: unsavedIds.length,
    missingTermCount: missing.length,
    termProblemCount: flags.filter(f => !f.calm).length,
    winterMissingCount: rows.reduce((n, r) => n + r.cells.filter(c => !!c.winter).length, 0),
    groupsNeedingSemester: rows.filter(r => !r.fresh && r.group.stages.length === 0 && !(entered[r.group.cohort_id]?.stage && entered[r.group.cohort_id]?.start)).length,
    newStartCount: newStarts.length,
    newStartsWithoutFirstDay: newStarts.filter(n => !n.first).length,
    tickedCount: picked.length,
    laidOutCount: rows.reduce((n, r) => n + r.cells.filter(c => c.source !== 'recorded').length, 0),
    lookTwiceCount: picked.filter(p => {
      const g = p.row.group;
      const programType = programTypeOf(g.program_abbreviation) ?? 'paramedic';
      const edit = edits[p.key] ?? {};
      const sched = g.class_days && g.class_days.length > 0 ? g.class_days : null;
      const twoStep = programType === 'paramedic' && p.cell.stage === 3;
      return (!edit.days && !sched && !p.row.fresh) || (twoStep && !edit.later) || (previews?.[p.key]?.nobody?.length ?? 0) > 0;
    }).length,
    previewRead: !!previews,
    previewClean: !!previews && picked.length > 0 && previewProblems.length === 0,
    createLocked: !!createLockWords,
    createdAll: doneAll,
  });
  const jump = (id: string) => {
    try {
      // The breaks step goes to the FIRST winter warning (they repeat per cell, so no shared id); with none, to the grid.
      const el = id === GUIDE_ANCHORS.breaks
        ? document.querySelector('[data-year-winter]') ?? document.getElementById('year-guide-grid')
        : document.getElementById(id);
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch { /* the page still works */ }
  };

  return (
    <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-4">
      <div>
        <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">Set up a year</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 mt-1">
          Every group&apos;s whole timeline, groups down and terms across. Tick the semesters to make, press Preview once, then Create once.
          Each later semester goes in the FIRST term after the one before it, by term order. Dates marked <em>estimate</em> are worked out, not recorded.
          Nothing is written until you press Create.
        </p>
      </div>
      {data && (
        <div className="rounded-md border border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-900/10 p-4" aria-label="How to set up a year">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">How to set up a year</h3>
            <button type="button" className={btnCls} aria-expanded={guideOpen} onClick={toggleGuide}>{guideOpen ? 'Fold this guide' : 'Open this guide'}</button>

          </div>
          {guideOpen && (
            <ol className="mt-3 grid grid-cols-2 max-lg:grid-cols-1 gap-3 text-sm text-gray-800 dark:text-gray-200">
              {guide.map(st => (
                <li key={st.id} className="rounded-md border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center justify-center rounded-full text-xs font-semibold px-2 py-0.5 ${st.state === 'done' ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : st.state === 'needs-you' ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200' : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'}`}>
                      {st.state === 'done' ? 'Done' : st.state === 'needs-you' ? 'Needs you' : 'To do'}
                    </span>
                    <strong className="text-gray-900 dark:text-gray-100">{st.n}. {st.title}</strong>
                    <button type="button" className="underline min-h-[44px] px-1 text-blue-700 dark:text-blue-300" onClick={() => jump(st.anchor)}>Go there</button>
                  </div>
                  <p>{st.now}</p>
                  <p className="text-xs text-gray-600 dark:text-gray-400">{st.how}</p>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 text-xs text-gray-700 dark:text-gray-300">
            Rules the screen uses: every semester is 15 class weeks; the weeks-off setting sits between semesters; breaks are skipped; a holiday costs its day;
            a later semester goes in the FIRST term after the one before it, by term order; a semester with no on-ground classes writes only its record;
            the semester number follows the recorded dates by itself. Nothing is written until you press Create.
          </p>
          <details className="mt-3 text-sm text-gray-800 dark:text-gray-200">
            <summary className="cursor-pointer min-h-[44px] inline-flex items-center underline text-blue-700 dark:text-blue-300">Full instructions (with this year&apos;s worked example)</summary>
            <div className="mt-2 space-y-3 max-w-4xl">
              <p className="text-xs text-gray-600 dark:text-gray-400">{HOW_TO.updated}</p>
              <p>{HOW_TO.where}</p>
              {HOW_TO.intro.map((t, k) => <p key={k}>{t}</p>)}
              <h4 className="font-semibold">{HOW_TO.rulesTitle}</h4>
              <ul className="list-disc pl-5 space-y-1">{HOW_TO.rules.map((t, k) => <li key={k}>{t}</li>)}</ul>
              <h4 className="font-semibold">{HOW_TO.stepsTitle}</h4>
              <ol className="list-decimal pl-5 space-y-1">{HOW_TO.steps.map(st => <li key={st.n}><strong>{st.title}</strong> {st.text}</li>)}</ol>
              <p>{HOW_TO.reload}</p>
              <h4 className="font-semibold">{HOW_TO.waitingTitle}</h4>
              <p>{HOW_TO.waiting}</p>
              <h4 className="font-semibold">{HOW_TO.exampleTitle}</h4>
              <ul className="list-disc pl-5 space-y-1">{HOW_TO.example.map((t, k) => <li key={k}>{t}</li>)}</ul>
              <p>{HOW_TO.exampleNote}</p>
            </div>
          </details>
        </div>
      )}
      {error && <p className="text-sm text-red-700 dark:text-red-400">Could not load the year: {error}</p>}
      {!data && !error && <p className="text-sm text-gray-600 dark:text-gray-400">Loading...</p>}
      {data && (
        <div className="space-y-4 text-sm text-gray-700 dark:text-gray-300">
          {data.no_class_error && (
            <p className="text-red-700 dark:text-red-400">The no-class dates could not be read, so these dates ignore breaks. Do not rely on them.</p>
          )}

          {data.holidays_error && (
            <p className="text-red-700 dark:text-red-400">The yearly holidays could not be read, so these dates and week counts ignore holidays. Do not rely on them.</p>
          )}
          {restoredAt && (
            <p className="rounded-md border border-blue-300 dark:border-blue-700 p-3 text-gray-900 dark:text-gray-100 flex flex-wrap items-center gap-2">
              <span>{restoredWords(restoredAt)} Press Preview again before Create.</span>
              <button type="button" className={btnCls} onClick={startOver}>Start over</button>
            </p>
          )}
          {standInNotes.map((w, i) => <p key={i} className="rounded-md border border-blue-300 dark:border-blue-700 p-3 text-gray-900 dark:text-gray-100">{w}</p>)}
          {restoredAt && unsavedIds.length > 0 && (
            <div className="rounded-md border border-blue-300 dark:border-blue-700 p-3 text-gray-900 dark:text-gray-100 space-y-1">
              <p>Restored term dates you typed and did not save (Preview and Create wait for them):</p>
              {unsavedIds.map(id => (
                <div key={id} className="flex flex-wrap items-center gap-2">
                  <span>{data.terms.find(t => t.id === id)?.name ?? 'A term'}</span>
                  <button type="button" className={btnCls} onClick={() => putSavedBack(id)}>Put the saved dates back</button>
                </div>
              ))}
            </div>
          )}

          <div id="year-guide-terms" className="rounded-md border border-gray-200 dark:border-gray-700 p-3 flex flex-wrap items-center gap-3 scroll-mt-4">
            <span className="font-medium text-gray-900 dark:text-gray-100">Weeks off between semesters:</span>
            <WeeksOffControl value={weeksOff} saved={weeksOffSaved} onChange={n => { onWeeksOff(n); invalidate(); }} onSave={onSaveWeeksOff} />
            <span>
              Every semester is 15 class weeks. {weeksOff === 0 ? 'No week' : `${weeksOff} week${weeksOff === 1 ? '' : 's'}`} off between semesters.
              Breaks are skipped; a holiday costs its day.
            </span>
          </div>

          {flags.some(f => !f.calm) && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-1">
              {flags.filter(f => !f.calm).map((f, i) => <p key={i} className="text-amber-800 dark:text-amber-300">{f.words}</p>)}
              <p className="text-xs">Fix a term&apos;s dates in its column header below.</p>
            </div>
          )}

          {tryBreaks.length > 0 && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-1">
              <p className="text-amber-800 dark:text-amber-300">
                Trying a break in this view only: the dates below rest on something that is not saved. Save it under No-class dates first, or remove the try. Create is locked while a try is on.
              </p>
              {tryBreaks.map((b, i) => (
                <div key={`${b.start_date}-${i}`} className="flex flex-wrap items-center gap-2">
                  <span>{b.label}: {fmt(b.start_date)} to {fmt(b.end_date)}</span>
                  <button type="button" className={btnCls} onClick={() => removeTry(i)}>Remove the try</button>
                </div>
              ))}
            </div>
          )}

          <div id="year-guide-grid" className="overflow-x-auto scroll-mt-4">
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
                          <PlausibleDateInput className={inputCls} aria-label={`${t.name} first day`} value={t.start_date}
                            onCommit={v => { setTermDates(p => patchTermDate(p, orig, 'start_date', v)); invalidate(); }} />
                          <PlausibleDateInput className={inputCls} aria-label={`${t.name} last day`} value={t.end_date}
                            onCommit={v => { setTermDates(p => patchTermDate(p, orig, 'end_date', v)); invalidate(); }} />
                          {changed && (
                            <>
                              <button type="button" className={btnCls} disabled={busy} aria-busy={busyFor === 'term'} onClick={() => saveTermDates(orig)}>{busyFor === 'term' ? 'Saving...' : 'Save term dates'}</button>
                              <button type="button" className={btnCls} disabled={busy} onClick={() => putSavedBack(t.id)}>Put the saved dates back</button>
                              <span className="text-xs text-amber-700 dark:text-amber-400">Not saved yet: Preview and Create wait until you save.</span>
                            </>
                          )}
                        </div>
                        {(() => {
                          // No length hint on a term that has already started (its saved first day is today or earlier), or one the person kept.
                          if (termHasStarted(orig, today)) return null;
                          const own = termLengthHint(t, allRanges);
                          if (!own || keptSug[t.id] === sugSignature(t.id)) return null;
                          return <p className="mt-1 text-xs font-normal text-amber-800 dark:text-amber-300 max-w-[18rem]">{own.words}{' '}
                            {own.suggestedLast && <button type="button" className="underline min-h-[44px] px-1" onClick={() => { setTermDates(p => patchTermDate(p, orig, 'end_date', own.suggestedLast as string)); invalidate(); }}>Use</button>}
                            <button type="button" className="underline min-h-[44px] px-1" onClick={() => keepDates(t.id)}>Keep my dates</button>
                          </p>;
                        })()}
                        {(() => {
                          const sug = termSugs.find(x => x.termId === t.id);
                          if (!sug || keptSug[t.id] === sugSignature(t.id)) return null;
                          const prevT = termsByStart[termsByStart.findIndex(x => x.id === t.id) - 1] ?? null;
                          const prevSaved = prevT ? data.terms.find(x => x.id === prevT.id) : undefined;
                          const prevHint = prevT && !termHasStarted(prevSaved, today) ? termLengthHint(prevT, allRanges) : null;
                          return (
                            <p className="mt-1 text-xs font-normal text-gray-800 dark:text-gray-200 max-w-[18rem]">
                              {prevT && prevHint && <span className="block text-amber-800 dark:text-amber-300">{termAfterLengthWords(prevT, prevHint)}</span>}
                              {sug.words}{' '}
                              <button type="button" className="underline min-h-[44px] px-1" onClick={() => { setTermDates(p => patchTermDate(patchTermDate(p, orig, 'start_date', sug.start_date), orig, 'end_date', sug.end_date)); invalidate(); }}>Use</button>
                              <button type="button" className="underline min-h-[44px] px-1" onClick={() => keepDates(t.id)}>Keep my dates</button>
                            </p>
                          );
                        })()}
                        {flags.filter(f => f.calm && f.termId === t.id).length > 0 && (
                          <p className="mt-1 text-xs font-normal text-gray-600 dark:text-gray-400 max-w-[18rem]">
                            {flags.filter(f => f.calm && f.termId === t.id).length} semester{flags.filter(f => f.calm && f.termId === t.id).length === 1 ? '' : 's'} here run on their own dates outside this term. That is fine for a group on its own dates.
                          </p>
                        )}
                      </th>
                    );
                  })}
                  {hasMissingCol && <th className="py-2 pr-3">Term not made yet</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ group: g, cells, fresh, follow }) => {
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
                              <PlausibleDateInput className={`${inputCls} ml-1`} value={fresh.first} onCommit={v => patchNew(fresh.key, { first: v })} />
                            </label>
                            <DayChips days={fresh.days} onChange={d => patchNew(fresh.key, { days: d })} label={`${label} class days`} />
                            <button type="button" className="text-xs underline min-h-[44px]" onClick={() => { setNewStarts(p => p.filter(n => n.key !== fresh.key)); invalidate(); }}>Remove this start</button>
                          </div>
                        )}
                        {!fresh && g.stages.length === 0 && (
                          <div className="mt-1 flex flex-wrap gap-1 items-center">
                            <span className="text-xs text-amber-700 dark:text-amber-400 basis-full">{WHICH_SEMESTER_PROMPT}</span>
                            <select className={inputCls} aria-label={`Semester of ${label}`} value={entered[g.cohort_id]?.stage ?? ''}
                              onChange={e => { setEntered(p => ({ ...p, [g.cohort_id]: { stage: e.target.value, start: p[g.cohort_id]?.start ?? '' } })); invalidate(); }}>
                              <option value="">semester</option>
                              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                            </select>
                            <PlausibleDateInput className={inputCls} aria-label={`First day of ${label}`} value={entered[g.cohort_id]?.start ?? ''}
                              onCommit={v => { setEntered(p => ({ ...p, [g.cohort_id]: { stage: p[g.cohort_id]?.stage ?? '', start: v } })); invalidate(); }} />
                            {(() => {
                              const withDays = data.terms.filter(t => g.terms_with_class_days.includes(t.id)).sort((a, b) => (a.end_date < b.end_date ? 1 : -1))[0];
                              const warn = whichSemesterWarning({
                                label,
                                enteredStage: entered[g.cohort_id]?.stage ?? '',
                                enteredStart: entered[g.cohort_id]?.start ?? '',
                                currentSemester: g.current_semester,
                                lastTermWithClassDays: withDays ? { name: withDays.name, end_date: withDays.end_date } : null,
                              });
                              return warn ? <p className="basis-full text-xs text-amber-800 dark:text-amber-300 max-w-[22rem]" role="status">Look twice: {warn}</p> : null;
                            })()}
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
                                mode={cellMode(c)}
                                ticked={isTicked(key, c)}
                                onTick={v => { setTicks(p => ({ ...p, [key]: v })); invalidate(); }}
                                onTry={addTry}
                                onSaveBreak={saveBreak}
                                busy={busy}
                                saving={busyFor === 'break'}
                                termMissing={false}
                                edit={edits[key] ?? {}}
                                onEdit={p => patchEdit(key, p)}
                                groupDays={days}
                                programType={programTypeOf(g.program_abbreviation) ?? 'paramedic'}
                                preview={previews?.[key]}
                                result={results[key]}
                                teachersOpen={!!teachersOpen[key]}
                                teachersReading={!!teachersReading[key]}
                                onToggleTeachers={async () => {
                                  setTeachersOpen(p => ({ ...p, [key]: !p[key] }));
                                  if (c.termId && !termCtx.current[c.termId]) {
                                    setTeachersReading(p => ({ ...p, [key]: true }));
                                    try { await loadTerm(c.termId, false); } catch { /* shown on Preview */ }
                                    finally { setTeachersReading(p => ({ ...p, [key]: false })); }
                                  }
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
                                ranges={allRanges}
                                weeksOff={weeksOff}
                                follow={follow[c.stage]}
                                prevEnd={(() => {
                                  const p = cells.find(x => x.stage === c.stage - 1);
                                  return p ? p.end : null;
                                })()}
                                onCheckLink={c.termId ? () => openCheck(checkGroupKey(g.program_abbreviation, c.stage)) : undefined}
                                labsHelp={c.termId && termCtx.current[c.termId] ? labHelpFor(termCtx.current[c.termId], programTypeOf(g.program_abbreviation) ?? 'paramedic', c.stage) : null}
                              />
                            );
                          })}
                        </td>
                      ))}
                      {hasMissingCol && (
                        <td className="py-3 pr-3">
                          {cells.filter(c => c.state === 'term_missing').map(c => (
                            <Cell key={c.stage} label={label} cell={c} mode={null} ticked={false} onTick={() => {}} onTry={addTry} termMissing
                              edit={{}} onEdit={() => {}} groupDays={days} programType="paramedic" ranges={allRanges} weeksOff={weeksOff} prevEnd={null} labsHelp={null} teachersOpen={false} onToggleTeachers={() => {}} teacherPanel={null} />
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

          <div id="year-guide-new-starts" className="flex flex-wrap items-center gap-2 scroll-mt-4">
            <span className="font-medium text-gray-900 dark:text-gray-100">Start a new group:</span>
            {(['PM', 'EMT', 'AEMT'] as const).map(a => (
              <button key={a} type="button" className={btnCls} disabled={startReading || !data || data.terms.length === 0} aria-busy={startReading} onClick={() => addNewStart(a)}>
                {startReading ? 'Reading the group numbers...' : `+ ${a === 'PM' ? 'Paramedic' : a} start`}
              </button>
            ))}
            <span className="text-xs">
              The group is made only when you press Create, with its first semester.
              {data && data.terms.length === 0 && ' Locked: no term exists yet. Make a term first.'}
            </span>
          </div>

          {missing.length > 0 && (
            <div className="rounded-md border border-amber-300 dark:border-amber-700 p-3 space-y-3">
              <p className="font-medium text-gray-900 dark:text-gray-100">A term the timeline needs does not exist yet</p>
              {missing.map(o => {
                const edit = offers[o.name] ?? { name: o.name, start_date: o.start_date, end_date: o.end_date };
                return (
                  <div key={o.name} className="flex flex-wrap items-center gap-2">
                    <input className={`${inputCls} w-40`} aria-label="Term name" value={edit.name} onChange={e => setOffers(p => ({ ...p, [o.name]: { ...edit, name: e.target.value } }))} />
                    <PlausibleDateInput className={inputCls} aria-label="Term first day" value={edit.start_date} onCommit={v => setOffers(p => ({ ...p, [o.name]: { ...edit, start_date: v } }))} />
                    <PlausibleDateInput className={inputCls} aria-label="Term last day" value={edit.end_date} onCommit={v => setOffers(p => ({ ...p, [o.name]: { ...edit, end_date: v } }))} />
                    <span className="text-xs text-amber-700 dark:text-amber-400">estimate</span>
                    <button type="button" className={btnCls} disabled={busy} aria-busy={busyFor === 'make'} onClick={() => makeTerm(o)}>{busyFor === 'make' ? 'Making the term...' : 'Make this term'}</button>
                  </div>
                );
              })}
              <p className="text-xs">Pressing Make this term adds one NEW term (the Semesters page route). It only adds; a name that is already taken is refused.</p>
            </div>
          )}

          {checkGroups.length > 0 && (
            <section className="rounded-md border border-gray-200 dark:border-gray-700 p-3 space-y-3" aria-label="Check the template before Create">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Check the template before Create</h3>
              <p className="text-xs">Compares what each course template says with what the last group to run that semester really had. Nothing is changed unless you press an Update the template button, one line at a time.</p>
              {checkGroups.map(cg => (
                <div key={cg.key} ref={el => { checkRefs.current[cg.key] = el; }}>
                  <TemplateCheckPanel
                    programType={programTypeOf(cg.abbr) ?? 'paramedic'}
                    semesterNumber={cg.stage}
                    cohortId={cg.cohortId}
                    groupLabel={cg.labels.join(' and ')}
                    onTemplatesChanged={() => { for (const t of cg.termIds) { delete termCtx.current[t]; void loadTerm(t, true).catch(() => { /* shown on Preview */ }); } invalidate(); }}
                  />
                </div>
              ))}
            </section>
          )}

          {/* ONE Preview and ONE Create */}
          <div id="year-guide-preview" className="rounded-md border border-gray-200 dark:border-gray-700 p-3 space-y-3 scroll-mt-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium text-gray-900 dark:text-gray-100">{picked.length} semester{picked.length === 1 ? '' : 's'} ticked</span>
              <button type="button" className={btnCls} disabled={busy || running || picked.length === 0 || !!previewLockWords} onClick={runPreview}>
                {busyFor === 'preview' ? 'Reading...' : 'Preview the ticked semesters'}
              </button>
              {!confirming && (
                <button type="button" className={primaryBtn} disabled={busy || running || !previews || picked.length === 0 || previewProblems.length > 0 || doneAll || !!createLockWords}
                  onClick={() => setConfirming(true)}>
                  Create the ticked semesters
                </button>
              )}
              {confirming && (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-gray-900 dark:text-gray-100">Create these {picked.length} semester{picked.length === 1 ? '' : 's'}? Only new class days (and lab days where ticked) and semester records are added; nothing is deleted.</span>
                  <button type="button" className={primaryBtn} disabled={running} onClick={runCreate}>Yes, create them</button>
                  <button type="button" className={btnCls} onClick={() => setConfirming(false)}>Cancel</button>
                </span>
              )}
              {running && <span>Creating...</span>}
            </div>
            {previewWhy && <p className="text-xs text-amber-800 dark:text-amber-300">{previewWhy}</p>}
            {createWhy && <p className="text-xs text-amber-800 dark:text-amber-300">{createWhy}</p>}
            {unsavedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {unsavedIds.map(id => (
                  <button key={id} type="button" className={btnCls} onClick={() => putSavedBack(id)}>
                    Put the saved dates back: {data.terms.find(t => t.id === id)?.name ?? 'a term'}
                  </button>
                ))}
              </div>
            )}
            {!previews && picked.length > 0 && <p className="text-xs">Press Preview to see every semester&apos;s first and last class day, class days, class weeks, what a holiday or break takes, lab days and who teaches. Create unlocks after a Preview with no problems.</p>}
            {confirming && (
              <ul className="space-y-1 list-disc pl-5 text-gray-900 dark:text-gray-100" aria-label="Every ticked semester">
                {confirmLines.map(l => (
                  <li key={l.key}>
                    {l.line.text}
                    {l.line.amber.length > 0 && <span className="ml-1 font-medium text-amber-700 dark:text-amber-400">Look twice: {l.line.amber.join('; ')}.</span>}
                  </li>
                ))}
              </ul>
            )}
            {previewProblems.length > 0 && (
              <div className="text-amber-800 dark:text-amber-300 space-y-1">
                {previewProblems.map(p => <p key={p.key}>{p.row.group.program_abbreviation} Group {p.row.group.cohort_number}, semester {p.cell.stage}: {previews?.[p.key]?.problem} Untick it or fix it, then Preview again.</p>)}
              </div>
            )}
            <div id="year-guide-after" className="scroll-mt-4" />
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
              Editing a date moves the later semesters nobody typed in (they say &quot;follows semester N&quot;); a semester you typed in is never moved.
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
            {(() => {
              const last = ctx.last_instructors?.[l.key];
              if (!last) return null;
              const same = last.instructor_ids.length === ids.length && last.instructor_ids.every(i => ids.includes(i));
              if (same) return null;
              const nm = (id: string) => people.find(p => p.id === id)?.name ?? ctx.last_people?.[id]?.name ?? 'unknown';
              const inactive = last.instructor_ids.filter(i => ctx.last_people?.[i] && !ctx.last_people[i].active);
              return (
                <span className="block text-xs text-gray-600 dark:text-gray-400">
                  Last time: {last.instructor_ids.map(nm).join(', ')}{last.group ? `, ${last.group}` : ''}{last.semester ? `, ${last.semester}` : ''}.{' '}
                  <button type="button" className="underline min-h-[44px] px-1" onClick={() => onPick(l.key, last.instructor_ids)}>Use last time</button>
                  {inactive.length > 0 && <span> {inactive.map(nm).join(', ')} is not an active instructor today.</span>}
                </span>
              );
            })()}
          </label>
        );
      })}
    </div>
  );
}

function Cell({
  label, cell, mode, ticked, onTick, onTry, onSaveBreak, busy, saving, termMissing, edit, onEdit, groupDays, programType, preview, result,
  teachersOpen, teachersReading, onToggleTeachers, teacherPanel, onCheckLink, labsHelp, ranges, weeksOff, prevEnd, follow,
}: {
  label: string;
  cell: YearCell;
  mode: CellMode | null;
  ticked: boolean;
  onTick: (v: boolean) => void;
  onTry: (r: NoClassRange) => void;
  onSaveBreak?: (first: string, last: string) => void;
  busy?: boolean;
  /** True only while a Save this break is on the network. */
  saving?: boolean;
  termMissing: boolean;
  edit: CellEdit;
  onEdit: (p: CellEdit) => void;
  groupDays: number[];
  programType: string;
  preview?: CellPreview;
  result?: { ok: boolean; message: string };
  teachersOpen: boolean;
  teachersReading?: boolean;
  onToggleTeachers: () => void;
  teacherPanel: React.ReactNode;
  /** Scrolls to (and opens) this semester's panel in the full-width template check section. */
  onCheckLink?: () => void;
  labsHelp: string | null;
  ranges: NoClassRange[];
  weeksOff: number;
  prevEnd: string | null;
  follow?: CellFollow;
}) {
  const selectable = mode !== null;
  const full = mode === 'full';
  const on = selectable && ticked;
  const days = edit.days ?? groupDays;
  const laterDays = edit.later ?? effectiveLaterDays(days, null, programType === 'paramedic' && cell.stage === 3);
  const twoStep = programType === 'paramedic' && cell.stage === 3;
  const pv = preview?.preview;
  const first = cell.start;
  const last = cell.end;
  const line = useMemo(
    () => (on ? cellWeekLine({ first, last, days, laterDays, ranges, prevEnd, weeksOff, prevStage: cell.stage - 1 }) : null),
    [on, first, last, days, laterDays, ranges, prevEnd, weeksOff, cell.stage]
  );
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
          <span className={`block ${follow?.overlap ? 'text-red-700 dark:text-red-400 font-medium' : ''}`}>{fmt(cell.start)} to {fmt(cell.end)}</span>
          {follow?.follows && <span className="block text-xs">follows semester {follow.follows}</span>}
          {follow?.overlap && <span className="block text-xs text-red-700 dark:text-red-400">Starts on or before the semester before it ends. Fix a date; Create is locked until then.</span>}
          <span className="block text-xs">{cell.classWeeks} class weeks{cell.isEstimate ? ', estimate' : ', recorded'}</span>
          <span className={`block text-xs ${stateClass[cell.state]}`}>
            {mode === 'stage_only' ? 'Already on the calendar, no semester record. Tick to record this semester only' : cellStateWords(cell.state)}
          </span>
        </span>
      </label>
      {on && (
        <div className="space-y-1 pl-7">
          <div className="flex flex-wrap gap-1">
            <PlausibleDateInput className={inputCls} aria-label={`First day, ${label} semester ${cell.stage}`} value={cell.start} onCommit={v => onEdit({ first: v })} />
            <PlausibleDateInput className={inputCls} aria-label={`Last day, ${label} semester ${cell.stage}`} value={cell.end} onCommit={v => onEdit({ last: v })} />
          </div>
          {line && (
            <div className="text-xs space-y-0.5" aria-label={`Week count, ${label} semester ${cell.stage}`}>
              {line.countText && (
                <p className={line.ok ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400'}>
                  <strong>{line.countText}</strong>
                  {line.noClassWeeksText ? `, ${line.noClassWeeksText}` : ''}
                  {line.holidayText ? `, ${line.holidayText}` : ''}
                </p>
              )}
              {follow?.doesNotFollow && (
                <p className="flex flex-wrap items-center gap-1 text-amber-700 dark:text-amber-400">
                  <span>{doesNotFollowWords(follow.doesNotFollow)}.</span>
                  <button type="button" className="underline min-h-[44px] px-1"
                    onClick={() => onEdit({ first: follow.doesNotFollow!.suggestedStart, ...(follow.doesNotFollow!.suggestedEnd ? { last: follow.doesNotFollow!.suggestedEnd } : {}) })}>
                    Follow
                  </button>
                </p>
              )}
              {line.gapText && <p className={line.gapAmber ? 'text-amber-700 dark:text-amber-400' : ''}>{line.gapText}</p>}
              {line.showUseEnd && line.suggestedEnd && (
                <p className="flex flex-wrap items-center gap-1">
                  <span>Suggested end: {dateWithDayWords(line.suggestedEnd)}</span>
                  <button type="button" className="underline min-h-[44px] px-1" onClick={() => onEdit({ last: line.suggestedEnd as string })}>Use suggested end</button>
                </p>
              )}
              {line.showUseStart && line.suggestedStart && (
                <p className="flex flex-wrap items-center gap-1">
                  <span>Suggested start: {dateWithDayWords(line.suggestedStart)}</span>
                  <button type="button" className="underline min-h-[44px] px-1" onClick={() => onEdit({ first: line.suggestedStart as string })}>Use suggested start</button>
                </p>
              )}
            </div>
          )}
          {!full && mode && <p className="text-xs">{recordOnlyWords(mode)}</p>}
          {full && (
            <>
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
              <button type="button" className="text-xs underline min-h-[44px]" onClick={onToggleTeachers}>{teachersReading ? 'Reading...' : teachersOpen ? 'Hide who teaches' : 'Edit who teaches'}</button>
              {teacherPanel}
              {onCheckLink && <button type="button" className="text-xs underline min-h-[44px]" onClick={onCheckLink}>Check the template</button>}
            </>
          )}
        </div>
      )}
      {on && full && pv && (
        <div className="pl-7 text-xs space-y-0.5 text-gray-800 dark:text-gray-200">
          <p>First class day {pv.firstClassDay ? fmt(pv.firstClassDay) : 'none'}, last {pv.lastClassDay ? fmt(pv.lastClassDay) : 'none'}: {pv.classDayCount} class days, {pv.classWeeks ?? '?'} class weeks.</p>
          {(pv.notCreated?.length ?? 0) > 0 && <p>A holiday or break takes {pv.notCreated!.length} class day(s): {pv.notCreated!.slice(0, 4).map(n => `${fmt(n.date)} (${n.label})`).join(', ')}{pv.notCreated!.length > 4 ? '...' : ''}.</p>}
          {(pv.skippedWeeks?.length ?? 0) > 0 && <p>Break weeks skipped: {pv.skippedWeeks!.map(w => w.label || fmt(w.weekOf)).join(', ')}.</p>}
          {preview?.labs && <p>Lab days: {preview.labs.error ? `could not preview (${preview.labs.error})` : preview.labs.plan.create.length}.</p>}
          <p>Who teaches: {preview?.teachers && preview.teachers.length > 0 ? preview.teachers.join(', ') : 'nobody set on the templates'}{preview?.nobody && preview.nobody.length > 0 ? ` (no one for ${preview.nobody.join(', ')})` : ''}.</p>
          {pv.filedElsewhere.length > 0 && <p className="text-amber-700 dark:text-amber-400">Some dates would be filed under another term: {pv.filedElsewhere.map(f => f.semesterName).join(', ')}.</p>}
        </div>
      )}
      {on && !full && mode && preview && !preview.problem && <p className="pl-7 text-xs">{recordOnlyWords(mode)}</p>}
      {on && full && preview && !pv && !preview.problem && <p className="pl-7 text-xs">No class days to preview; only the record is written.</p>}
      {result && <p className={`pl-7 text-xs ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>{result.message}</p>}
      {cell.winter && (
        <p data-year-winter="true" className="text-xs text-amber-700 dark:text-amber-400 max-w-[16rem] scroll-mt-4">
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
              (not saved).
              <BreakSaver
                key={`${cell.winter.suggestion.start_date}-${cell.winter.suggestion.end_date}`}
                first={cell.winter.suggestion.start_date}
                last={cell.winter.suggestion.end_date}
                busy={!!busy}
                saving={!!saving}
                onSave={(f, l) => onSaveBreak?.(f, l)}
              />
            </>
          ) : (
            <>
              {' '}No earlier winter break is on file to suggest.
              <BreakSaver first="" last="" busy={!!busy} saving={!!saving} onSave={(f, l) => onSaveBreak?.(f, l)} />
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** First and last day boxes plus one "Save this break" press: one write to the existing no-class dates route. */
function BreakSaver({ first, last, busy, saving, onSave }: { first: string; last: string; busy: boolean; saving: boolean; onSave: (first: string, last: string) => void }) {
  const [f, setF] = useState(first);
  const [l, setL] = useState(last);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1">
      <PlausibleDateInput className={inputCls} aria-label="Break first day" value={f} onCommit={setF} />
      <PlausibleDateInput className={inputCls} aria-label="Break last day" value={l} onCommit={setL} />
      <button type="button" className={btnCls} disabled={busy || !f || !l} onClick={() => onSave(f, l)}>
        {saving ? 'Saving...' : 'Save this break'}
      </button>
      <span className="basis-full">Saves one school-wide winter break. Nothing you typed is lost.</span>
    </span>
  );
}
