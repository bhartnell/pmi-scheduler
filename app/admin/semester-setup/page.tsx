'use client';

/**
 * /admin/semester-setup — "Set up a semester".
 *
 * One page per calendar semester:
 *   1. Standard start and end (saved to pmi_semesters through the existing
 *      semester update route), with helper lines computed from real data.
 *   2. Every group in the semester, each with its own dates when it runs off
 *      the standard, plus new starts for Paramedic / EMT / AEMT.
 *   3. A timeline so an offset group is visible at a glance.
 *   4. Preview (writes nothing), then Create (additive only).
 *
 * Draft: not linked from any menu yet (waits for Ben's once-over by link).
 * Writes use the existing routes only:
 *   POST /api/lab-management/cohorts            new group
 *   POST /api/scheduling/planner/programs       add group to semester (find-or-create)
 *   PUT  /api/scheduling/planner/semesters/[id] own dates + standard dates
 *   POST /api/scheduling/planner/generate       class days (never clear_existing)
 *   POST /api/scheduling/planner/semester-labs  lab days from the lab template (additive; "Also place labs")
 *   PUT  /api/lab-management/cohorts/[id]       move group to its semester
 *   /api/scheduling/planner/no-class-dates      school-wide no-class ranges (archive, never delete)
 * Pure rules live in lib/semester-setup-plan.ts (unit tested).
 */

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { CalendarClock, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { canAccessAdmin } from '@/lib/permissions';
import { PageLoader } from '@/components/ui';
import { useToast } from '@/components/Toast';
import type { CurrentUser } from '@/types';
import {
  WEEKDAY_NAMES,
  buildRowPlan,
  decideResume,
  halfDoneLine,
  templateKindOf,
  noOnGroundNote,
  compareDryRun,
  compareLabDryRun,
  computeClassPlan,
  computeLabPlan,
  labPlacementBlocker,
  NON_LAB_PLACEMENT_CATEGORIES,
  type LabPlan,
  type RowPlan,
  type PlanStep,
  type LabDryRunSummary,
  dayMappingFromWeekdays,
  effectiveLaterDays,
  sameDays,
  startAfterNoClass,
  type NoClassRange,
  describeStep,
  duplicateGroupMessage,
  isContinuingCandidate,
  nextGroupNumber,
  ownDatesDiff,
  ownDatesWriteFailed,
  previewRow,
  suggestedStart,
  suggestedEnd,
  weekCounter,
  clampWeeksOff,
  WEEKS_OFF_DEFAULT,
  WEEKS_OFF_MAX,
  type RowPreview,
  type SemesterWindowRow,
  type SetupRow,
} from '@/lib/semester-setup-plan';
import { rowSemesterNumber, type RowSemesterSource } from '@/lib/semester-stage-rules';
import YearGridPanel from '@/components/scheduling/YearGridPanel';
import TemplateCheckPanel from '@/components/TemplateCheckPanel';
import HolidayRulesPanel from '@/components/scheduling/HolidayRulesPanel';
import { holidaysInRange, noClassForRange, type HolidayRule, type HolidayAdjustment } from '@/lib/holidays';
import { changedChoices, compareInstructorDryRun, courseKey as courseKeyOf, courseLinesFor, templateInstructorIds, type CourseLine } from '@/lib/template-instructors';

interface Ctx {
  semesters: SemesterWindowRow[];
  semester: SemesterWindowRow;
  previous_semester: { id: string; name: string } | null;
  previous_last_class_day: string | null;
  last_year: { name: string; first: string; last: string } | null;
  groups: Array<{
    cohort_id: string;
    cohort_number: number;
    current_semester: number | null;
    program_id: string | null;
    program_abbreviation: string | null;
    scheduled_here: boolean;
    class_days: number[] | null;
    existing_block_count: number;
    own_start: string | null;
    own_end: string | null;
    stages?: Array<{ semester_id: string; stage_number: number; start_date: string; end_date: string; is_estimate: boolean }>;
    stage_here?: { stage_number: number } | null;
  }>;
  stages_ready?: boolean;
  all_group_numbers: Array<{ program_abbreviation: string | null; cohort_number: number }>;
  templates: Array<{
    program_type: string;
    semester_number: number | null;
    course_code: string;
    course_name: string;
    duration_type: string | null;
    day_index: number;
    is_online: boolean | null;
    default_instructor_ids?: string[] | null;
    default_instructor_id?: string | null;
    block_type?: string | null;
    start_time?: string | null;
    end_time?: string | null;
  }>;
  lab_templates?: Array<{
    id: string;
    program: string;
    semester: number;
    name: string | null;
    week_number: number | null;
    day_number: number | null;
    category: string | null;
    station_count: number;
  }>;
  program_rosters?: Record<string, number>;
  instructors?: Array<{ id: string; name: string }>;
  all_instructors?: Array<{ id: string; name: string }>;
  last_people?: Record<string, { name: string; active: boolean }>;
  last_instructors?: Record<string, { instructor_ids: string[]; group: string | null; semester: string | null; date: string }>;
  no_class_ranges?: Array<{ id: string; start_date: string; end_date: string; label: string }>;
  no_class_ready?: boolean;
  no_class_error?: boolean;
  holiday_rules?: Array<HolidayRule & { id: string }>;
  holiday_adjustments?: Array<HolidayAdjustment & { id?: string }>;
  holidays_ready?: boolean;
  holidays_error?: boolean;
}

const WEEKS_OFF_KEY = 'system.semester_setup.weeks_off_default';

type UiRow = SetupRow & {
  programId: string | null;
  programType: string;
  /** Where the semester number came from (recorded for this term, projected from its other records, the old guess, or not recorded). */
  semesterSource?: RowSemesterSource;
};

const DEFAULT_DAYS: Record<string, number[]> = { emt: [1, 2, 3, 4], aemt: [1, 2], paramedic: [4, 5] };

function programTypeOf(abbr: string | null): string | null {
  const a = (abbr ?? '').toLowerCase();
  if (a === 'pm' || a === 'paramedic') return 'paramedic';
  if (a === 'aemt') return 'aemt';
  if (a === 'emt') return 'emt';
  return null;
}

function shiftIso(date: string, days: number): string {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

function fmt(d: string | null | undefined): string {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
}

async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  // 207 is "ok" to fetch, but the semester route uses it when the own-dates
  // write failed. That is a failure here.
  if (ownDatesWriteFailed(data)) {
    throw new Error(`Own dates were not saved (${data.override_upsert_error || data.override_delete_error})`);
  }
  return data;
}

function SemesterSetupInner() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const toast = useToast();

  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [loading, setLoading] = useState(true);
  const [semesterId, setSemesterId] = useState<string | null>(search.get('semester'));
  const [stdStart, setStdStart] = useState('');
  const [stdEnd, setStdEnd] = useState('');
  const [weeksOff, setWeeksOff] = useState<number>(WEEKS_OFF_DEFAULT);
  const [weeksOffSaved, setWeeksOffSaved] = useState<number>(WEEKS_OFF_DEFAULT);
  const [rows, setRows] = useState<UiRow[]>([]);
  const [previews, setPreviews] = useState<Record<string, RowPreview> | null>(null);
  // BUILD C: rows ticked "Also place labs", and each ticked row's lab preview.
  const [placeLabs, setPlaceLabs] = useState<Record<string, boolean>>({});
  const [labPreviews, setLabPreviews] = useState<Record<string, { plan: LabPlan; source: 'page' | 'route'; error?: string; instructorDays?: number; rosterCount?: number }>>({});
  // Per-course instructor picks: row key -> course key -> instructor ids ([] = nobody). Absent = what the template says.
  const [courseChoice, setCourseChoice] = useState<Record<string, Record<string, string[]>>>({});
  const [confirming, setConfirming] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  // The id of a group this page created, kept the moment it comes back so a
  // second Create press never makes the same group twice.
  const createdIds = useRef<Record<string, string>>({});
  /** Steps already finished for each group in this page session, so a second press never repeats one. */
  const stepsDone = useRef<Record<string, Set<string>>>({});
  /** The plan each group was started with, so a second press continues it instead of re-planning from refreshed counts. */
  const startedPlans = useRef<Record<string, RowPlan>>({});
  /** Groups left part-way: what is written and what is still to do, for the row and the Preview. */
  const [halfDone, setHalfDone] = useState<Record<string, { line: string; remaining: PlanStep[] }>>({});
  // No-class range editing (school-wide, saved through its own route).
  const [ncNew, setNcNew] = useState({ start_date: '', end_date: '', label: '' });
  const [ncEditId, setNcEditId] = useState<string | null>(null);
  const [ncEdit, setNcEdit] = useState({ start_date: '', end_date: '', label: '' });
  const [ncBusy, setNcBusy] = useState(false);
  const [ncRemoveId, setNcRemoveId] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'unauthenticated') router.push('/auth/signin');
  }, [status, router]);

  useEffect(() => {
    if (!session?.user?.email) return;
    fetch('/api/instructor/me')
      .then(r => r.json())
      .then(data => {
        const user = (data.user || data) as CurrentUser;
        setCurrentUser(user);
      })
      .catch(() => {});
  }, [session, router]);

  const load = useCallback(
    async (id: string | null) => {
      setLoading(true);
      try {
        const data = (await api(
          `/api/scheduling/planner/semester-setup${id ? `?semester_id=${id}` : ''}`,
          'GET'
        )) as Ctx;
        setCtx(data);
        setSemesterId(data.semester.id);
        setStdStart(data.semester.start_date);
        setStdEnd(data.semester.end_date);
        setPreviews(null);
        setResults({});
        const next: UiRow[] = [];
        for (const g of data.groups) {
          const programType = programTypeOf(g.program_abbreviation);
          if (!programType) continue;
          const candidate =
            g.scheduled_here || (programType === 'paramedic' && ((g.stages?.length ?? 0) > 0 || isContinuingCandidate(g.current_semester)));
          if (!candidate) continue;
          // The number comes from what was recorded for THIS term (not the group's current number).
          const picked = rowSemesterNumber({
            stages: g.stages ?? [],
            termId: data.semester.id,
            termStart: data.semester.start_date,
            scheduledHere: g.scheduled_here,
            currentSemester: g.current_semester,
          });
          if (picked.number === null && !g.scheduled_here) continue; // nothing left for this group to take
          const semNum = picked.number ?? 0;
          next.push({
            semesterSource: picked.source,
            key: g.cohort_id,
            kind: 'continuing',
            include: !g.scheduled_here,
            cohortId: g.cohort_id,
            programAbbr: g.program_abbreviation ?? '',
            groupNumber: g.cohort_number,
            semesterNumber: semNum,
            firstDay: g.own_start ?? data.semester.start_date,
            lastDay: g.own_end ?? data.semester.end_date,
            classDays: g.class_days ?? DEFAULT_DAYS[programType] ?? [],
            existingBlockCount: g.existing_block_count,
            hasOwnWindow: !!g.own_start,
            programId: g.program_id,
            programType,
          });
        }
        setRows(next);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not load');
      } finally {
        setLoading(false);
      }
    },
    [toast]
  );

  // After a template line is changed from the template check: refresh only the template lists
  // the previews read, never the typed dates or group rows. Old previews are cleared.
  const refreshTemplates = useCallback(async () => {
    try {
      const data = (await api(
        `/api/scheduling/planner/semester-setup${semesterId ? `?semester_id=${semesterId}` : ''}`,
        'GET'
      )) as Ctx;
      setCtx(prev => (prev ? { ...prev, templates: data.templates, lab_templates: data.lab_templates } : prev));
      setPreviews(null);
    } catch {
      toast.error('Template saved, but the page could not refresh its templates. Reload before pressing Preview.');
    }
  }, [semesterId, toast]);

  // Saved default for weeks off between semesters (system setting; 1 until someone saves another).
  useEffect(() => {
    if (!currentUser || !canAccessAdmin(currentUser.role)) return;
    fetch(`/api/system-settings/${WEEKS_OFF_KEY}`)
      .then(r => r.json())
      .then(d => {
        if (d?.exists && d.value != null) {
          const n = clampWeeksOff(d.value);
          setWeeksOff(n);
          setWeeksOffSaved(n);
        }
      })
      .catch(() => {});
  }, [currentUser]);

  useEffect(() => {
    if (currentUser && canAccessAdmin(currentUser.role)) load(semesterId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser]);

  const semester = ctx?.semester;
  const semLabel = semester?.name ?? 'this semester';
  const datesChanged = !!semester && (stdStart !== semester.start_date || stdEnd !== semester.end_date);

  const update = (key: string, patch: Partial<UiRow>) => {
    setRows(rs => rs.map(r => {
      if (r.key !== key) return r;
      const next = { ...r, ...patch };
      // Moving the first day carries the end along ONLY while the end is still the
      // suggestion (or empty). A typed end is never overwritten here.
      if (patch.firstDay !== undefined && patch.lastDay === undefined) {
        const before = endInfo(r.firstDay, r.lastDay, r).suggested;
        if (!r.lastDay || r.lastDay === before) {
          const after = endInfo(next.firstDay, next.lastDay, next).suggested;
          if (after) next.lastDay = after;
        }
      }
      return next;
    }));
    setPreviews(null);
    setConfirming(false);
  };

  // Hand-entered BREAKS (an empty week is skipped) + yearly HOLIDAYS from the rules
  // (only that class day is lost). One shared function: lib/holidays.ts noClassForRange.
  const breakRanges: NoClassRange[] = (ctx?.no_class_ranges ?? []).map(r => ({ ...r, kind: 'break' as const }));
  const holidayRules = ctx?.holiday_rules ?? [];
  const holidayAdjustments = ctx?.holiday_adjustments ?? [];
  const holidayWindow = (() => {
    const ds = [stdStart, stdEnd, ...rows.filter(r => r.include).flatMap(r => [r.firstDay, r.lastDay])].filter(Boolean).sort();
    if (ds.length === 0) return null;
    // A week of padding: a group's real last class day can sit a little past its typed end.
    const pad = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    return { start: ds[0], end: pad(ds[ds.length - 1], 7) };
  })();
  const holidaysNow = holidayWindow ? holidaysInRange(holidayRules, holidayAdjustments, holidayWindow.start, holidayWindow.end) : [];
  const ranges: NoClassRange[] = holidayWindow
    ? noClassForRange(breakRanges, holidayRules, holidayAdjustments, holidayWindow.start, holidayWindow.end)
    : breakRanges;
  const strip = ({ start_date, end_date, label, kind }: NoClassRange) => ({ start_date, end_date, label, kind });

  /** Row with its from-week-2 days resolved (paramedic semester 3 defaults to one day). */
  /** Course lines for this row's program and semester (both on-ground and online). */
  const templateLinesFor = (r: UiRow) =>
    (ctx?.templates ?? []).filter(t => t.program_type === r.programType && t.semester_number === r.semesterNumber);
  /** Decided by the template data, never by the semester number. */
  const isAllOnline = (r: UiRow): boolean => templateKindOf(templateLinesFor(r)) === 'all_online';
  const withLater = (r: UiRow): UiRow => ({
    ...r,
    templateKind: templateKindOf(templateLinesFor(r)),
    fromWeek2Days: effectiveLaterDays(r.classDays, r.fromWeek2Days, r.programType === 'paramedic' && r.semesterNumber === 3),
  });

  /** Mappings the generator gets: week 1 only when it differs from later weeks. */
  const mappingsFor = (r: UiRow) => {
    const e = withLater(r);
    const later = e.fromWeek2Days as number[];
    return {
      dayMapping: dayMappingFromWeekdays(later),
      week1DayMapping: sameDays(r.classDays, later) ? null : dayMappingFromWeekdays(r.classDays),
    };
  };

  /** Suggested end (15 class weeks) + live counter for a start/end and a group's class days. */
  const endInfo = (start: string, end: string, r: UiRow) => {
    const later = withLater(r).fromWeek2Days as number[];
    const opts = { week1Weekdays: r.classDays, noClassRanges: ranges };
    return { suggested: suggestedEnd(start, later, opts), counter: weekCounter(start, end, later, opts) };
  };
  // The standard dates have no class days of their own: they are worked out for the first
  // group that is included (or a Thursday/Friday paramedic pattern when none is).
  const stdBasis: UiRow | null = rows.find(r => r.include) ?? null;
  const stdInfo = (start: string, end: string) =>
    stdBasis
      ? endInfo(start, end, stdBasis)
      : { suggested: suggestedEnd(start, DEFAULT_DAYS.paramedic, { noClassRanges: ranges }), counter: weekCounter(start, end, DEFAULT_DAYS.paramedic, { noClassRanges: ranges }) };
  const onStdStart = (v: string) => {
    const before = stdInfo(stdStart, stdEnd).suggested;
    setStdStart(v);
    if (!stdEnd || stdEnd === before) {
      const after = stdInfo(v, '').suggested;
      if (after) setStdEnd(after);
    }
    setPreviews(null);
  };
  const saveWeeksOff = async () => {
    try {
      await api(`/api/system-settings/${WEEKS_OFF_KEY}`, 'PUT', { value: String(weeksOff) });
      setWeeksOffSaved(weeksOff);
      toast.success(`Weeks off saved as the default: ${weeksOff}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the default');
    }
  };
  const counterClass = (ok: boolean) => ok ? 'text-green-700 dark:text-green-400' : 'text-amber-700 dark:text-amber-400';

  const saveRanges = async (fn: () => Promise<void>) => {
    setNcBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the no-class dates');
      setNcBusy(false);
      return;
    }
    try {
      const data = await api('/api/scheduling/planner/no-class-dates', 'GET');
      setCtx(c => (c ? { ...c, no_class_ranges: data.ranges ?? [], no_class_ready: data.ready !== false, no_class_error: false } : c));
    } catch {
      // The save went through but the list could not be re-read: do not leave
      // the old list looking current.
      setCtx(c => (c ? { ...c, no_class_error: true } : c));
      toast.error('Saved, but the no-class dates could not be reloaded. Reload the page.');
    } finally {
      setPreviews(null);
      setConfirming(false);
      setNcBusy(false);
    }
  };

  const noClassBlocked = ctx?.no_class_error === true || ctx?.holidays_error === true;

  const reloadHolidays = async () => {
    try {
      const data = await api('/api/scheduling/planner/holidays', 'GET');
      setCtx(c => (c ? { ...c, holiday_rules: data.rules ?? [], holiday_adjustments: data.adjustments ?? [], holidays_ready: data.ready !== false, holidays_error: false } : c));
    } catch {
      // Saved, but the list could not be re-read: do not leave the old list looking current.
      setCtx(c => (c ? { ...c, holidays_error: true } : c));
      toast.error('Saved, but the holidays could not be reloaded. Reload the page.');
    } finally {
      setPreviews(null);
      setConfirming(false);
    }
  };

  const addNewStart = (abbr: 'PM' | 'EMT' | 'AEMT') => {
    if (!ctx) return;
    const programType = programTypeOf(abbr)!;
    const same = ctx.groups.filter(g => programTypeOf(g.program_abbreviation) === programType);
    const everNumbers = ctx.all_group_numbers.filter(g => programTypeOf(g.program_abbreviation) === programType);
    const already = rows.filter(r => r.kind === 'new' && r.programType === programType).map(r => r.groupNumber);
    const programId = same[0]?.program_id ?? null;
    setRows(rs => [
      ...rs,
      {
        key: `new-${programType}-${rs.length}`,
        kind: 'new',
        include: true,
        cohortId: null,
        programAbbr: abbr,
        groupNumber: nextGroupNumber([...everNumbers.map(g => g.cohort_number), ...already]),
        semesterNumber: 1,
        firstDay: stdStart,
        lastDay: stdEnd,
        classDays: DEFAULT_DAYS[programType] ?? [],
        existingBlockCount: 0,
        hasOwnWindow: false,
        programId,
        programType,
      },
    ]);
    setPreviews(null);
  };

  const included = rows.filter(r => r.include);

  /** Lab templates and lab blocks that exist for this row's program and semester. */
  const labInfoFor = (r: UiRow) => {
    const labTemplates = (ctx?.lab_templates ?? [])
      .filter(t => t.program === r.programType && t.semester === r.semesterNumber)
      .map(t => ({ id: t.id, name: t.name, week_number: t.week_number, day_number: t.day_number, category: t.category, station_count: t.station_count }));
    const blockLines = (ctx?.templates ?? [])
      .filter(t => t.program_type === r.programType && t.semester_number === r.semesterNumber && t.block_type === 'lab' && !t.is_online)
      .map(t => ({ course_name: t.course_name, duration_type: t.duration_type, day_index: t.day_index, start_time: t.start_time ?? null, end_time: t.end_time ?? null }));
    const usable = labTemplates.filter(t => !NON_LAB_PLACEMENT_CATEGORIES.includes((t.category ?? '').toLowerCase()));
    return { labTemplates, blockLines, usableCount: usable.length, blocker: labPlacementBlocker(usable.length, blockLines) };
  };
  /** True when "Also place labs" is ticked and possible for this row. */
  function labsOn(r: UiRow): boolean {
    return !!placeLabs[r.key] && r.include && !isAllOnline(r) && !labInfoFor(r).blocker;
  }
  /** The page's own lab plan (no knowledge of lab days that already exist; the route adds that). */
  const localLabPlanFor = (r: UiRow): LabPlan => {
    const info = labInfoFor(r);
    const m = mappingsFor(r);
    return computeLabPlan({
      labTemplates: info.labTemplates,
      blockLines: info.blockLines,
      dayMapping: m.dayMapping,
      week1DayMapping: m.week1DayMapping,
      startDate: r.firstDay,
      noClassRanges: ranges,
      semesterNumber: r.semesterNumber,
    });
  };
  const labBody = (r: UiRow, programScheduleId: string | null, cohortId: string | null) => {
    const m = mappingsFor(r);
    return {
      cohort_id: cohortId,
      program_type: r.programType,
      semester_number: r.semesterNumber,
      program_schedule_id: programScheduleId,
      day_mapping: m.dayMapping,
      ...(m.week1DayMapping ? { week1_day_mapping: m.week1DayMapping } : {}),
      ...(ranges.length > 0 ? { no_class_ranges: ranges.map(strip) } : {}),
      start_date: r.firstDay,
      require_existing_block: r.existingBlockCount > 0,
    };
  };
  const plans = useMemo(
    () => included.map(r => ({
      row: r,
      plan: (halfDone[r.key]
        ? { ok: true, steps: halfDone[r.key].remaining }
        : buildRowPlan(withLater(r), stdStart, stdEnd, semLabel, labsOn(r))) as RowPlan,
    })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [included, stdStart, stdEnd, semLabel, placeLabs, ctx, halfDone]
  );

  const previewFor = (r: UiRow): RowPreview | null => {
    if (!ctx || !semester) return null;
    if (isAllOnline(r)) return null; // nothing to preview: no class days are written
    const templates = ctx.templates.filter(
      t => t.program_type === r.programType && t.semester_number === r.semesterNumber
    );
    const m = mappingsFor(r);
    const plan = computeClassPlan(templates, m.dayMapping, r.firstDay, {
      week1DayMapping: m.week1DayMapping,
      noClassRanges: ranges,
    });
    const dates = plan.dates;
    const own = ownDatesDiff(stdStart, stdEnd, r.firstDay, r.lastDay).isOwn;
    return previewRow({
      dates,
      plan,
      semesterId: semester.id,
      ownWindow: own ? { semester_id: semester.id, start_date: r.firstDay, end_date: r.lastDay } : null,
      semesters: ctx.semesters.map(s =>
        s.id === semester.id ? { ...s, start_date: stdStart, end_date: stdEnd } : s
      ),
    });
  };

  /** Week 1 weekdays whose day number has no on-ground template (nothing can land there). */
  const week1Gap = (r: UiRow): string[] => {
    if (!ctx) return [];
    const m = mappingsFor(r);
    if (!m.week1DayMapping) return [];
    const have = new Set(
      ctx.templates
        .filter(t => t.program_type === r.programType && t.semester_number === r.semesterNumber && !t.is_online)
        .map(t => t.day_index)
    );
    return Object.entries(m.week1DayMapping)
      .filter(([idx]) => !have.has(Number(idx)))
      .map(([, wd]) => WEEKDAY_NAMES[wd as number]);
  };

  const runPreview = async () => {
    const out: Record<string, RowPreview> = {};
    for (const r of included) {
      const p = previewFor(r);
      if (p) out[r.key] = p;
    }
    setPreviews(out);
    // Labs: a group whose class days do not exist yet is previewed on the page
    // (same function the route uses). A group whose class days already exist is
    // previewed by the route's dry run, because only it can see the real lab blocks.
    const labOut: Record<string, { plan: LabPlan; source: 'page' | 'route'; error?: string; instructorDays?: number; rosterCount?: number }> = {};
    for (const r of included.filter(labsOn)) {
      if (r.existingBlockCount === 0) {
        {
          // Class days do not exist yet: the lab blocks will be made from the course template,
          // so its default instructors are who the blocks will carry.
          const hasDefault = (ctx?.templates ?? []).some(t =>
            t.program_type === r.programType && t.semester_number === r.semesterNumber &&
            t.block_type === 'lab' && !t.is_online && templateInstructorIds(t).length > 0);
          const plan = localLabPlanFor(r);
          labOut[r.key] = { plan, source: 'page', instructorDays: hasDefault ? plan.create.length : 0, rosterCount: ctx?.program_rosters?.[(r.programAbbr ?? '').toUpperCase()] ?? 0 };
        }
        continue;
      }
      try {
        const dry = await api('/api/scheduling/planner/semester-labs', 'POST', { ...labBody(r, null, r.cohortId), semester_id: semester?.id, dry_run: true });
        labOut[r.key] = { plan: routePlan(dry), source: 'route', instructorDays: Number((dry as { instructor_day_count?: number }).instructor_day_count ?? 0), rosterCount: Number((dry as { roster_count?: number }).roster_count ?? 0) };
      } catch (e) {
        labOut[r.key] = { plan: { create: [], notCreated: [] }, source: 'route', error: e instanceof Error ? e.message : 'Lab preview failed' };
      }
    }
    setLabPreviews(labOut);
  };
  /** The route's dry-run answer as a LabPlan. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const routePlan = (dry: any): LabPlan => ({
    create: dry.create ?? [],
    notCreated: (dry.not_created ?? []) as LabPlan['notCreated'],
  });

  /** Course lines (one per on-ground course) for a row, from the course templates. */
  const linesFor = (r: UiRow): CourseLine[] => (ctx ? courseLinesFor(ctx.templates as never, r.programType, r.semesterNumber) : []);
  const nameOf = (id: string) => ctx?.all_instructors?.find(i => i.id === id)?.name ?? ctx?.last_people?.[id]?.name ?? ctx?.instructors?.find(i => i.id === id)?.name ?? '(unknown instructor)';
  /** What a course will carry: the pick if one was made, else the template. */
  const idsFor = (r: UiRow, l: CourseLine): string[] => courseChoice[r.key]?.[l.key] ?? l.template_ids;
  /** Instructors the generator will attach to this row's class days (picks, else template defaults). */
  const instructorsFor = (r: UiRow): string[] => {
    const ids = new Set<string>();
    for (const l of linesFor(r)) for (const id of idsFor(r, l)) ids.add(id);
    return Array.from(ids).map(nameOf);
  };
  const coursesWithNobody = (r: UiRow): string[] => linesFor(r).filter(l => idsFor(r, l).length === 0).map(l => l.course_code);
  const setPick = (rowKey: string, courseK: string, ids: string[] | null) =>
    setCourseChoice(prev => {
      const next = { ...(prev[rowKey] ?? {}) };
      if (ids === null) delete next[courseK]; else next[courseK] = ids;
      return { ...prev, [rowKey]: next };
    });

  const saveStandard = async () => {
    if (!semester) return;
    try {
      await api(`/api/scheduling/planner/semesters/${semester.id}`, 'PUT', {
        start_date: stdStart,
        end_date: stdEnd,
      });
      toast.success('Standard dates saved');
      await load(semester.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save dates');
    }
  };

  /** Runs one row's steps in order. Stops at the first failure and says which. */
  const createRow = async (row: UiRow): Promise<{ ok: boolean; message: string }> => {
    if (!semester) return { ok: false, message: 'No semester' };
    const decision = decideResume(
      startedPlans.current[row.key],
      stepsDone.current[row.key],
      buildRowPlan(withLater(row), stdStart, stdEnd, semLabel, labsOn(row))
    );
    if (decision.action === 'refuse') return { ok: false, message: decision.reason };
    if (decision.action === 'complete') return { ok: true, message: 'Done (already finished)' };
    const plan = { ok: true as const, steps: decision.steps };
    if (!decision.resumed) {
      // Remember what was started so a later press continues it.
      startedPlans.current[row.key] = plan;
      stepsDone.current[row.key] = new Set<string>();
    }
    let cohortId = row.cohortId ?? createdIds.current[row.key] ?? null;
    let done = 0;
    try {
      const finished = (stepsDone.current[row.key] ??= new Set<string>());
      for (const s of plan.steps) {
        if (finished.has(s.step)) {
          // Finished by an earlier press: never repeat it.
          done++;
          continue;
        }
        if (s.step === 'create_group') {
          // Already created by an earlier press of Create: reuse that id.
          if (cohortId) {
            done++;
            continue;
          }
          if (!row.programId) throw new Error('No program found for this group type');
          const dup = ctx ? duplicateGroupMessage(row.programAbbr, row.groupNumber, ctx.all_group_numbers) : null;
          if (dup) throw new Error(dup);
          // No expected_end_date: the semester's last day is not the program's end.
          const created = await api('/api/lab-management/cohorts', 'POST', {
            program_id: row.programId,
            cohort_number: row.groupNumber,
            start_date: row.firstDay,
            current_semester: row.semesterNumber,
          });
          cohortId = created.cohort?.id ?? null;
          if (!cohortId) throw new Error('Group was not created');
          createdIds.current[row.key] = cohortId as string;
        } else if (s.step === 'upsert_program_schedule') {
          await api('/api/scheduling/planner/programs', 'POST', {
            semester_id: semester.id, cohort_id: cohortId, class_days: s.classDays,
          });
        } else if (s.step === 'set_own_dates') {
          await api(`/api/scheduling/planner/semesters/${semester.id}`, 'PUT', {
            upsert_cohort_overrides: [{ cohort_id: cohortId, start_date: s.start, end_date: s.end }],
          });
          // Read it back: the group's own start and end must be what was typed.
          const back = (await api(
            `/api/scheduling/planner/semester-setup?semester_id=${semester.id}`,
            'GET'
          )) as Ctx;
          const g = back.groups.find(x => x.cohort_id === cohortId);
          if (!g || g.own_start !== s.start || g.own_end !== s.end) {
            throw new Error('Own dates did not save as typed; nothing further was written for this group');
          }
        } else if (s.step === 'remove_own_dates') {
          await api(`/api/scheduling/planner/semesters/${semester.id}`, 'PUT', {
            delete_cohort_overrides: [cohortId],
          });
        } else if (s.step === 'generate') {
          const allDays = Array.from(new Set([...row.classDays, ...(withLater(row).fromWeek2Days ?? [])]));
          const prog = await api('/api/scheduling/planner/programs', 'POST', {
            semester_id: semester.id, cohort_id: cohortId, class_days: allDays,
          });
          // Retry-safe: if an earlier press already wrote this group's class
          // days (a later step failed), do not write them twice.
          const existing = await api(
            `/api/scheduling/planner/blocks/check-existing?program_schedule_id=${prog.program?.id}&semester_id=${semester.id}`,
            'GET'
          );
          if ((existing.total_count ?? 0) > 0) {
            done++;
            continue;
          }
          const m = mappingsFor(row);
          const genBody = {
            program_type: row.programType,
            semester_number: s.semesterNumber,
            semester_id: semester.id,
            program_schedule_id: prog.program?.id ?? null,
            day_mapping: m.dayMapping,
            // Only sent when week 1 differs / ranges exist, so a plain group calls the generator exactly as before.
            ...(m.week1DayMapping ? { week1_day_mapping: m.week1DayMapping } : {}),
            ...(ranges.length > 0 ? { no_class_ranges: ranges.map(strip) } : {}),
            // Only courses whose instructor was changed on this screen; the rest follow their template.
            ...(changedChoices(linesFor(row), courseChoice[row.key] ?? {}).length > 0
              ? { course_instructors: changedChoices(linesFor(row), courseChoice[row.key] ?? {}) }
              : {}),
            start_date: s.startDate,
            cohort_id: cohortId,
            // Additive only: never clear_existing. Labs are NOT loaded by the generator here:
            // they go through the semester-labs route in the place_labs step, one shared rule.
          };
          // Safeguard: the real generator's dry run (own dates are saved by now)
          // must agree with this page's preview before any class day is written.
          const dry = await api('/api/scheduling/planner/generate', 'POST', { ...genBody, dry_run: true });
          const mine = previewFor(row);
          if (mine) {
            const diffs = compareDryRun(mine, dry, semester.id);
            if (diffs.length > 0) {
              throw new Error(`The generator and the page preview disagree, so no class days were written. ${diffs.join(' ')}`);
            }
          }
          // Same safeguard for who teaches: what the drop-downs show must be what the generator will attach.
          const shown: Record<string, string[]> = {};
          for (const l of linesFor(row)) shown[courseKeyOf(l.course_code, l.course_name)] = idsFor(row, l);
          const instrDiffs = compareInstructorDryRun(shown, dry.course_instructors);
          if (instrDiffs.length > 0) {
            throw new Error(`The generator and the page disagree on who teaches, so no class days were written. ${instrDiffs.join(' ')}`);
          }
          await api('/api/scheduling/planner/generate', 'POST', { ...genBody, refuse_if_existing: true });
        } else if (s.step === 'place_labs') {
          const lbody = { ...labBody(row, null, cohortId), semester_id: semester.id };
          // Same safeguard as the class days: the route's dry run must agree with the preview first.
          const dry = (await api('/api/scheduling/planner/semester-labs', 'POST', { ...lbody, dry_run: true })) as LabDryRunSummary & { blocked?: string };
          if (dry.blocked) throw new Error(dry.blocked);
          const mine = s.labsOnly
            ? labPreviews[row.key]?.plan
            : localLabPlanFor(row);
          if (!mine) throw new Error('Preview the lab days first. No lab days were written.');
          const diffs = compareLabDryRun(mine, dry);
          if (diffs.length > 0) {
            throw new Error(`The lab route and the page preview disagree, so no lab days were written. ${diffs.join(' ')}`);
          }
          const made = await api('/api/scheduling/planner/semester-labs', 'POST', lbody);
          const madeDates = ((made.created ?? []) as Array<{ date: string }>).map(c => c.date).sort().join(',');
          const wantDates = dry.create.map(c => c.date).sort().join(',');
          if (made.errors?.length) throw new Error(`Some lab days failed: ${made.errors.join('; ')}`);
          if (madeDates !== wantDates) throw new Error('Lab days written differ from the dry run. Check the Labs page for this group before pressing Create again.');
        } else if (s.step === 'record_stage') {
          // Records "this group is semester N in this term"; never touches the group's current number.
          await api('/api/scheduling/planner/semester-stages', 'POST', {
            cohort_id: cohortId,
            semester_id: semester.id,
            stage_number: s.semesterNumber,
            start_date: s.start,
            end_date: s.end,
            has_class_days: s.hasClassDays,
            is_estimate: false,
            source: 'semester-setup',
          });
        }
        finished.add(s.step);
        done++;
      }
      setHalfDone(prev => { const n = { ...prev }; delete n[row.key]; return n; });
      return { ok: true, message: `Done (${done} steps)` };
    } catch (e) {
      const stopped = plan.steps[done];
      const wrote = plan.steps.slice(0, done).map(describeStep);
      const err = e instanceof Error ? e.message : 'failed';
      const remainingNow = (startedPlans.current[row.key] as { steps: PlanStep[] } | undefined)?.steps.filter(
        st => !(stepsDone.current[row.key]?.has(st.step))
      ) ?? [];
      const writtenNow = (startedPlans.current[row.key] as { steps: PlanStep[] } | undefined)?.steps.filter(
        st => stepsDone.current[row.key]?.has(st.step)
      ) ?? [];
      if (writtenNow.length > 0 && remainingNow.length > 0) {
        setHalfDone(prev => ({ ...prev, [row.key]: { line: halfDoneLine(writtenNow, remainingNow), remaining: remainingNow } }));
      }
      return {
        ok: false,
        message: `Stopped at "${stopped ? describeStep(stopped) : 'last step'}": ${err}. ` +
          (wrote.length ? `Already written and kept: ${wrote.join('; ')}. ` : 'Nothing was written for this group. ') +
          `Not written: "${stopped ? describeStep(stopped) : 'last step'}" and everything after it. ` +
          'Pressing Create again is safe: it continues from the step that stopped and will not repeat a finished step or write class days a second time.',
      };
    }
  };

  /** Re-reads the screen's counts from the database after a Create attempt, without clearing what is typed. */
  const refreshCounts = async () => {
    if (!semester) return;
    try {
      const data = (await api(`/api/scheduling/planner/semester-setup?semester_id=${semester.id}`, 'GET')) as Ctx;
      setCtx(data);
      setRows(prev => prev.map(r => {
        const id = r.cohortId ?? createdIds.current[r.key];
        const g = id ? data.groups.find(x => x.cohort_id === id) : null;
        return g ? { ...r, existingBlockCount: g.existing_block_count } : r;
      }));
    } catch {
      toast.error('Create finished, but the page could not re-read the database. Reload before pressing Create again.');
    }
  };

  const runCreate = async () => {
    setRunning(true);
    setConfirming(false);
    const out: Record<string, { ok: boolean; message: string }> = { ...results };
    for (const r of included) {
      if (out[r.key]?.ok) continue; // already finished: never repeat
      const plan = buildRowPlan(withLater(r), stdStart, stdEnd, semLabel, labsOn(r));
      out[r.key] = await createRow(r);
      setResults({ ...out });
      // A refused group (nothing written) does not stop the others; a failure
      // part-way through a group does.
      if (!out[r.key].ok && (plan.ok || (stepsDone.current[r.key]?.size ?? 0) > 0)) break;
    }
    await refreshCounts();
    setRunning(false);
  };

  if (status === 'loading') return <PageLoader />;
  if (currentUser && !canAccessAdmin(currentUser.role)) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <main className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-10">
          <p className="text-gray-800 dark:text-gray-200">This page is for admins. If you should have it, ask Ben or an admin.</p>
        </main>
      </div>
    );
  }

  const readyPlans = plans.filter(p => p.plan.ok);
  const dayTotal = included.reduce(
    (sum, r) => sum + (previews?.[r.key]?.classDayCount ?? 0),
    0
  );
  const labTotal = included.reduce((sum, r) => sum + (labPreviews[r.key]?.plan.create.length ?? 0), 0);
  const hint = ctx && semester
    ? suggestedStart(ctx.previous_last_class_day, weeksOff)
    : null;
  const afterBreak = ctx && hint ? startAfterNoClass(ctx.previous_last_class_day, hint, breakRanges) : null;

  // Timeline bounds: standard plus every row, padded by a week.
  const allDates = [stdStart, stdEnd, ...rows.filter(r => r.include).flatMap(r => [r.firstDay, r.lastDay])].filter(Boolean).sort();
  const t0 = allDates.length ? Date.parse(allDates[0] + 'T00:00:00Z') - 7 * 86400000 : 0;
  const t1 = allDates.length ? Date.parse(allDates[allDates.length - 1] + 'T00:00:00Z') + 7 * 86400000 : 1;
  const pct = (d: string) => Math.max(0, Math.min(100, ((Date.parse(d + 'T00:00:00Z') - t0) / (t1 - t0)) * 100));
  const ticks: string[] = [];
  if (allDates.length) {
    for (let t = t0; t <= t1; t += 14 * 86400000) ticks.push(new Date(t).toISOString().slice(0, 10));
  }

  const input = 'min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 text-sm text-gray-900 dark:text-gray-100';
  const card = 'rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5';

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <main className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-6 space-y-6">
        <div className="flex items-center gap-3">
          <CalendarClock className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Set up a semester</h1>
        </div>

        {loading || !ctx || !semester ? (
          <div className="flex items-center gap-2 text-gray-600 dark:text-gray-400"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</div>
        ) : (
          <>
            {/* Part 1: standard dates */}
            <section className={card}>
              <div className="grid grid-cols-[minmax(16rem,1fr)_2fr] max-lg:grid-cols-1 gap-6">
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Semester</label>
                  <select
                    className={`${input} w-full`}
                    value={semester.id}
                    onChange={e => load(e.target.value)}
                  >
                    {ctx.semesters.map(s => (
                      <option key={s.id} value={s.id}>{s.name} ({s.start_date} to {s.end_date})</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm text-gray-700 dark:text-gray-300">Standard start
                      <input type="date" className={`${input} w-full mt-1`} value={stdStart} onChange={e => onStdStart(e.target.value)} />
                    </label>
                    <label className="text-sm text-gray-700 dark:text-gray-300">Standard end
                      <input type="date" className={`${input} w-full mt-1`} value={stdEnd} onChange={e => { setStdEnd(e.target.value); setPreviews(null); }} />
                    </label>
                  </div>
                  {(() => {
                    const info = stdInfo(stdStart, stdEnd);
                    if (!stdStart) return null;
                    return (
                      <div className="text-sm text-gray-700 dark:text-gray-300 space-y-1">
                        {info.counter && (
                          <p className={counterClass(info.counter.ok)}>
                            <strong>{info.counter.verdict}</strong>
                            {info.counter.noClassWeeks > 0 ? `, ${info.counter.noClassWeeks} no-class week${info.counter.noClassWeeks === 1 ? '' : 's'} inside` : ''}
                            {stdBasis ? ` (counted for ${stdBasis.programAbbr} Group ${stdBasis.groupNumber}'s class days)` : ''}
                          </p>
                        )}
                        {info.suggested && info.suggested !== stdEnd && (
                          <p className="flex flex-wrap items-center gap-2">
                            <span>Suggested end <strong>{fmt(info.suggested)}</strong> (15 class weeks from the start, skipping break weeks)</span>
                            <button type="button" onClick={() => { setStdEnd(info.suggested as string); setPreviews(null); }}
                              className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm">Use suggested</button>
                          </p>
                        )}
                      </div>
                    );
                  })()}
                  <button
                    type="button"
                    disabled={!datesChanged || !stdStart || !stdEnd || stdEnd < stdStart}
                    onClick={saveStandard}
                    className="min-h-[44px] px-4 rounded-md bg-blue-600 text-white text-sm font-medium disabled:opacity-50"
                  >
                    Save standard dates
                  </button>
                </div>
                <YearGridPanel weeksOff={weeksOff} />
                <MoveNowPanel />
                <div className="space-y-2 text-sm text-gray-700 dark:text-gray-300">
                  <p>
                    {ctx.previous_last_class_day
                      ? <>Last semester&apos;s classes ended <strong>{fmt(ctx.previous_last_class_day)}</strong>{ctx.previous_semester ? ` (${ctx.previous_semester.name})` : ''}.</>
                      : 'No earlier class days on file to count the break from.'}
                  </p>
                  <p className="flex flex-wrap items-center gap-2">
                    Weeks off before this semester:
                    {Array.from({ length: WEEKS_OFF_MAX + 1 }, (_, n) => n).map(n => (
                      <button key={n} type="button" onClick={() => setWeeksOff(n)}
                        className={`min-h-[44px] min-w-[44px] rounded-md border text-sm ${weeksOff === n ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600'}`}>{n}</button>
                    ))}
                    {weeksOff !== weeksOffSaved && (
                      <button type="button" onClick={saveWeeksOff}
                        className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm">Save {weeksOff} as the default</button>
                    )}
                    {hint && (
                      <>
                        <span>puts the start on <strong>{fmt(hint)}</strong></span>
                        <button type="button" onClick={() => { setStdStart(hint); setPreviews(null); }}
                          className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm">Use</button>
                      </>
                    )}
                  </p>
                  {afterBreak && (
                    <p className="flex flex-wrap items-center gap-2">
                      <span>{afterBreak.label} sits in that gap, so the start after it is <strong>{fmt(afterBreak.start)}</strong></span>
                      <button type="button" onClick={() => { setStdStart(afterBreak.start); setPreviews(null); }}
                        className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm">Use</button>
                    </p>
                  )}
                  <p>
                    {ctx.last_year
                      ? <>Same semester last year ({ctx.last_year.name}) ran <strong>{fmt(ctx.last_year.first)}</strong> to <strong>{fmt(ctx.last_year.last)}</strong>.</>
                      : 'No class days on file for the same semester last year.'}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">These lines are read from real class days. Nothing is saved until you press Save or Create.</p>
                </div>
              </div>
            </section>

            {/* No-class dates (school-wide) */}
            <section className={card} aria-label="No-class dates">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">No-class dates</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-3">
                School-wide breaks, for every group: winter break, spring break, closures. A week with no class days left is skipped and the 15 class weeks carry on after it. A single class day inside a range is not created. Yearly holidays are below and fill themselves in.
              </p>
              {noClassBlocked && (
                <p role="alert" className="text-sm text-red-700 dark:text-red-300 mb-2">Could not load the no-class dates. Preview and Create are off until they load.</p>
              )}
              {ctx.no_class_ready === false ? (
                <p className="text-sm text-amber-700 dark:text-amber-300">No-class dates cannot be saved yet: the one-time setup for them has not been applied. Everything else on this page works.</p>
              ) : (
                <>
                  <ul className="space-y-2 mb-3">
                    {ranges.length === 0 && <li className="text-sm text-gray-500 dark:text-gray-400">None yet.</li>}
                    {(ctx.no_class_ranges ?? []).map(r => (
                      <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                        {ncEditId === r.id ? (
                          <>
                            <input type="date" className={input} value={ncEdit.start_date} onChange={e => setNcEdit({ ...ncEdit, start_date: e.target.value })} aria-label="Start date" />
                            <input type="date" className={input} value={ncEdit.end_date} onChange={e => setNcEdit({ ...ncEdit, end_date: e.target.value })} aria-label="End date" />
                            <input type="text" className={`${input} w-64`} value={ncEdit.label} onChange={e => setNcEdit({ ...ncEdit, label: e.target.value })} aria-label="Label" />
                            <button type="button" disabled={ncBusy} className="min-h-[44px] px-3 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50"
                              onClick={() => saveRanges(async () => { await api('/api/scheduling/planner/no-class-dates', 'PUT', { id: r.id, ...ncEdit }); setNcEditId(null); })}>Save</button>
                            <button type="button" className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm" onClick={() => setNcEditId(null)}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <span className="inline-block rounded bg-gray-100 dark:bg-gray-700 px-2 py-1"><strong>{r.label}</strong>: {fmt(r.start_date)} to {fmt(r.end_date)}</span>
                            <button type="button" className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm"
                              onClick={() => { setNcEditId(r.id); setNcEdit({ start_date: r.start_date, end_date: r.end_date, label: r.label }); }}>Edit</button>
                            {ncRemoveId === r.id ? (
                              <>
                                <span className="text-sm text-amber-700 dark:text-amber-300">Remove &quot;{r.label}&quot;? It is archived, not erased, and groups stop skipping it.</span>
                                <button type="button" disabled={ncBusy} className="min-h-[44px] px-3 rounded-md bg-red-600 text-white text-sm disabled:opacity-50"
                                  onClick={() => { setNcRemoveId(null); saveRanges(async () => { await api(`/api/scheduling/planner/no-class-dates?id=${r.id}`, 'DELETE'); }); }}>Remove</button>
                                <button type="button" className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm" onClick={() => setNcRemoveId(null)}>Cancel</button>
                              </>
                            ) : (
                              <button type="button" disabled={ncBusy} className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm disabled:opacity-50"
                                onClick={() => setNcRemoveId(r.id)}>Remove</button>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-end gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <label>From<input type="date" className={`${input} block mt-1`} value={ncNew.start_date} onChange={e => setNcNew({ ...ncNew, start_date: e.target.value })} /></label>
                    <label>To<input type="date" className={`${input} block mt-1`} value={ncNew.end_date} onChange={e => setNcNew({ ...ncNew, end_date: e.target.value })} /></label>
                    <label>Label<input type="text" placeholder="Winter break" className={`${input} block mt-1 w-64`} value={ncNew.label} onChange={e => setNcNew({ ...ncNew, label: e.target.value })} /></label>
                    <button type="button" disabled={ncBusy || !ncNew.start_date || !ncNew.end_date || !ncNew.label.trim() || ncNew.end_date < ncNew.start_date}
                      className="min-h-[44px] px-4 rounded-md bg-blue-600 text-white text-sm font-medium disabled:opacity-50"
                      onClick={() => saveRanges(async () => { await api('/api/scheduling/planner/no-class-dates', 'POST', ncNew); setNcNew({ start_date: '', end_date: '', label: '' }); })}>
                      Add no-class dates
                    </button>
                  </div>
                </>
              )}
              <div className="mt-5 pt-4 border-t border-gray-200 dark:border-gray-700">
                <HolidayRulesPanel
                  ready={ctx.holidays_ready !== false}
                  loadFailed={ctx.holidays_error === true}
                  rules={holidayRules}
                  adjustments={holidayAdjustments}
                  holidays={holidaysNow}
                  onChanged={reloadHolidays}
                />
              </div>
            </section>

            {/* Part 3: timeline */}
            <section className={card} aria-label="Timeline">
              <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-3">Timeline</h2>
              <div className="relative">
                <div className="relative h-5 border-b border-gray-200 dark:border-gray-700 text-[11px] text-gray-500 dark:text-gray-400">
                  {ticks.map(t => (
                    <span key={t} className="absolute -translate-x-1/2" style={{ left: `${pct(t)}%` }}>{t.slice(5)}</span>
                  ))}
                </div>
                {ranges.filter(r => r.end_date >= allDates[0] && r.start_date <= allDates[allDates.length - 1]).map(r => (
                  <div key={r.start_date + r.end_date + (r.label ?? '')} className="absolute top-5 bottom-0 bg-gray-500/25 dark:bg-gray-300/20 border-x border-gray-500/40 pointer-events-none"
                    title={`No class - ${r.label}: ${r.start_date}${r.end_date !== r.start_date ? ` to ${r.end_date}` : ''}${r.kind === 'holiday' ? ' (holiday)' : ''}`}
                    style={{ left: `${pct(r.start_date)}%`, width: `${Math.max(0.5, pct(shiftIso(r.end_date, 1)) - pct(r.start_date))}%` }} />
                ))}
                <div className="space-y-1 mt-2">
                  <div className="relative h-7">
                    <div className="absolute h-full rounded bg-gray-400 dark:bg-gray-500 text-white text-xs px-2 flex items-center whitespace-nowrap"
                      style={{ left: `${pct(stdStart)}%`, width: `${Math.max(1, pct(stdEnd) - pct(stdStart))}%` }}>
                      Standard {stdStart.slice(5)} to {stdEnd.slice(5)}
                    </div>
                  </div>
                  {rows.filter(r => r.include).map(r => {
                    const own = ownDatesDiff(stdStart, stdEnd, r.firstDay, r.lastDay).isOwn;
                    return (
                      <div key={r.key} className="relative h-7">
                        <div className={`absolute h-full rounded text-white text-xs px-2 flex items-center whitespace-nowrap ${own ? 'bg-amber-600' : 'bg-blue-600'}`}
                          style={{ left: `${pct(r.firstDay)}%`, width: `${Math.max(1, pct(r.lastDay) - pct(r.firstDay))}%` }}>
                          {r.programAbbr} Group {r.groupNumber}{own ? ' (own dates)' : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Part 2: groups */}
            <section className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Groups this semester</h2>
                <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  New starts:
                  {(['PM', 'EMT', 'AEMT'] as const).map(a => (
                    <button key={a} type="button" onClick={() => addNewStart(a)}
                      className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600">
                      + {a === 'PM' ? 'Paramedic' : a} start
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto max-md:-mx-2">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                      <th className="py-2 pr-3">Include</th>
                      <th className="py-2 pr-3">Group</th>
                      <th className="py-2 pr-3">Semester #</th>
                      <th className="py-2 pr-3">First day</th>
                      <th className="py-2 pr-3">Last day</th>
                      <th className="py-2 pr-3">Week 1 meets on</th>
                      <th className="py-2 pr-3">From week 2 meets on</th>
                      <th className="py-2 pr-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 && (
                      <tr><td colSpan={8} className="py-6 text-gray-500 dark:text-gray-400">No continuing groups found. Add a new start above.</td></tr>
                    )}
                    {rows.map(r => {
                      const diff = ownDatesDiff(stdStart, stdEnd, r.firstDay, r.lastDay);
                      const result = results[r.key];
                      const plan = plans.find(p => p.row.key === r.key)?.plan;
                      return (
                        <tr key={r.key} className="border-b border-gray-100 dark:border-gray-700 align-top">
                          <td className="py-3 pr-3">
                            <input type="checkbox" className="w-5 h-5" checked={r.include} onChange={e => update(r.key, { include: e.target.checked })} aria-label={`Include ${r.programAbbr} Group ${r.groupNumber}`} />
                          </td>
                          <td className="py-3 pr-3 whitespace-nowrap">
                            {r.kind === 'new' ? (
                              <span className="inline-flex items-center gap-1">{r.programAbbr} Group
                                <input type="number" className={`${input} w-20`} value={r.groupNumber} onChange={e => update(r.key, { groupNumber: Number(e.target.value) })} />
                                <span className="text-xs text-blue-600 dark:text-blue-400">new</span>
                              </span>
                            ) : (<strong>{r.programAbbr} Group {r.groupNumber}</strong>)}
                          </td>
                          <td className="py-3 pr-3">
                            <select className={input} value={r.semesterNumber} onChange={e => update(r.key, { semesterNumber: Number(e.target.value), semesterSource: 'manual' })}>
                              {r.semesterNumber < 1 && <option value={0}>not recorded</option>}
                              {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}</option>)}
                            </select>
                            {r.semesterSource === 'not_recorded' && r.kind === 'continuing' && (
                              <p className="text-xs text-amber-700 dark:text-amber-400 mt-1 max-w-[14rem]">Semester not recorded for this term. Nothing that depends on the number is offered.</p>
                            )}
                            {r.semesterSource === 'from_current' && (
                              <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 max-w-[14rem]">Guessed from the group&apos;s current number (no semester record yet). Check it.</p>
                            )}
                          </td>
                          <td className="py-3 pr-3"><input type="date" className={input} value={r.firstDay} onChange={e => update(r.key, { firstDay: e.target.value })} /></td>
                          <td className="py-3 pr-3">
                            <input type="date" className={input} value={r.lastDay} onChange={e => update(r.key, { lastDay: e.target.value })} />
                            {(() => {
                              const info = endInfo(r.firstDay, r.lastDay, r);
                              return (
                                <div className="mt-1 text-xs space-y-1">
                                  {info.counter && <p className={counterClass(info.counter.ok)}><strong>{info.counter.verdict}</strong>{info.counter.noClassWeeks > 0 ? `, ${info.counter.noClassWeeks} no-class wk` : ''}</p>}
                                  {info.suggested && info.suggested !== r.lastDay && (
                                    <button type="button" onClick={() => update(r.key, { lastDay: info.suggested as string })}
                                      className="min-h-[44px] px-2 rounded-md border border-gray-300 dark:border-gray-600 text-left">Use suggested end {fmt(info.suggested)}</button>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-3 pr-3">
                            {isAllOnline(r) ? (
                              <p className="text-xs text-gray-700 dark:text-gray-300 max-w-[20rem]">{noOnGroundNote(r.semesterNumber, templateLinesFor(r))}</p>
                            ) : (
                            <div className="flex flex-wrap gap-1">
                              {[1, 2, 3, 4, 5, 6, 0].map(d => (
                                <button key={d} type="button"
                                  onClick={() => update(r.key, { classDays: r.classDays.includes(d) ? r.classDays.filter(x => x !== d) : [...r.classDays, d] })}
                                  className={`min-h-[44px] min-w-[44px] rounded-md border text-xs ${r.classDays.includes(d) ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300'}`}>
                                  {WEEKDAY_NAMES[d]}
                                </button>
                              ))}
                            </div>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            {isAllOnline(r) ? <p className="text-xs text-gray-500 dark:text-gray-400">No class days.</p> : (<>
                            <div className="flex flex-wrap gap-1">
                              {[1, 2, 3, 4, 5, 6, 0].map(d => {
                                const later = withLater(r).fromWeek2Days as number[];
                                return (
                                  <button key={d} type="button" aria-label={`From week 2 on ${WEEKDAY_NAMES[d]}`}
                                    onClick={() => update(r.key, { fromWeek2Days: later.includes(d) ? later.filter(x => x !== d) : [...later, d] })}
                                    className={`min-h-[44px] min-w-[44px] rounded-md border text-xs ${later.includes(d) ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300'}`}>
                                    {WEEKDAY_NAMES[d]}
                                  </button>
                                );
                              })}
                            </div>
                            {r.programType === 'paramedic' && r.semesterNumber === 3 && (
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-[16rem]">Semester 3: week 1 meets two days, then one day a week. Pick Monday or Tuesday for week 2 on.</p>
                            )}
                            {!sameDays(r.classDays, withLater(r).fromWeek2Days as number[]) && (
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-[16rem]">Day 1 of each class lands on {WEEKDAY_NAMES[dayMappingFromWeekdays(withLater(r).fromWeek2Days as number[])[1]]} from week 2.</p>
                            )}
                            </>)}
                          </td>
                          <td className="py-3 pr-3 max-w-[28rem]">
                            {diff.isOwn && (
                              <p className="inline-block rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-xs px-2 py-0.5 mb-1">
                                own dates: {[diff.startWords, diff.endWords].filter(Boolean).join('; ')}
                              </p>
                            )}
                            {halfDone[r.key] ? <p className="text-xs text-amber-700 dark:text-amber-300">Half done: {halfDone[r.key].line}.</p> : r.existingBlockCount > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">Already has {r.existingBlockCount} class days here.</p>}
                            {!isAllOnline(r) && (() => {
                              const info = labInfoFor(r);
                              const disabled = !!info.blocker || (r.existingBlockCount > 0 && r.kind !== 'continuing');
                              return (
                                <label className={`flex items-start gap-2 min-h-[44px] py-1 text-xs ${disabled ? 'text-gray-500 dark:text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>
                                  <input type="checkbox" className="mt-0.5 w-4 h-4" disabled={disabled}
                                    checked={!disabled && !!placeLabs[r.key]}
                                    onChange={e => { setPlaceLabs(p => ({ ...p, [r.key]: e.target.checked })); setPreviews(null); }} />
                                  <span>
                                    Also place labs from the lab template
                                    <span className="block text-gray-500 dark:text-gray-400">
                                      {info.blocker
                                        ? info.blocker
                                        : `${info.usableCount} lab template${info.usableCount === 1 ? '' : 's'} for ${r.programAbbr} semester ${r.semesterNumber}.${r.existingBlockCount > 0 ? ' Class days already exist, so only lab days are added, each linked to the lab block already on its date.' : ''}`}
                                    </span>
                                  </span>
                                </label>
                              );
                            })()}
                            {r.include && plan && !plan.ok && <p className="text-xs text-red-600 dark:text-red-400">{plan.reason}</p>}
                            {result && (
                              <p className={`text-xs flex items-start gap-1 ${result.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                                {result.ok ? <CheckCircle2 className="w-3 h-3 mt-0.5" /> : <AlertTriangle className="w-3 h-3 mt-0.5" />}{result.message}
                              </p>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Part 4: preview + create */}
            <section className={card}>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" onClick={runPreview} disabled={included.length === 0 || noClassBlocked}
                  className="min-h-[44px] px-4 rounded-md border border-blue-600 text-blue-700 dark:text-blue-300 text-sm font-medium disabled:opacity-50">
                  Preview dates
                </button>
                <span className="text-xs text-gray-500 dark:text-gray-400">Preview writes nothing.</span>
              </div>

              {previews && (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                        <th className="py-2 pr-3">Group</th><th className="py-2 pr-3">First class day</th><th className="py-2 pr-3">Last class day</th><th className="py-2 pr-3">Class days</th><th className="py-2 pr-3">Class weeks</th><th className="py-2 pr-3">Filed under another semester or none</th>
                      </tr>
                    </thead>
                    <tbody>
                      {included.filter(isAllOnline).map(r => (
                        <tr key={`online-${r.key}`} className="border-b border-gray-100 dark:border-gray-700 align-top">
                          <td className="py-2 pr-3">{r.programAbbr} Group {r.groupNumber}</td>
                          <td className="py-2 pr-3 text-xs text-gray-700 dark:text-gray-300" colSpan={5}>
                            {noOnGroundNote(r.semesterNumber, templateLinesFor(r))} Create will only save its own dates (if any) and record it as semester {r.semesterNumber} for this term. Its semester number changes on the first day.
                          </td>
                        </tr>
                      ))}
                      {included.map(r => {
                        const p = previews[r.key];
                        if (!p) return null;
                        return (
                          <tr key={r.key} className="border-b border-gray-100 dark:border-gray-700 align-top">
                            <td className="py-2 pr-3">{r.programAbbr} Group {r.groupNumber}</td>
                            <td className="py-2 pr-3">{fmt(p.firstClassDay) || 'none'}</td>
                            <td className="py-2 pr-3">{fmt(p.lastClassDay) || 'none'}</td>
                            <td className="py-2 pr-3">{p.classDayCount}</td>
                            <td className="py-2 pr-3">{p.classWeeks ?? ''}</td>
                            <td className="py-2 pr-3 text-xs">
                              {p.filedElsewhere.length === 0 && p.unfiled.length === 0 ? 'none' : null}
                              {p.filedElsewhere.map(f => (
                                <p key={f.semesterId} className="text-amber-700 dark:text-amber-300">{f.dates.length} under {f.semesterName}: {f.dates.slice(0, 4).join(', ')}{f.dates.length > 4 ? ' …' : ''}</p>
                              ))}
                              {p.unfiled.length > 0 && <p className="text-amber-700 dark:text-amber-300">{p.unfiled.length} under no semester: {p.unfiled.slice(0, 4).join(', ')}{p.unfiled.length > 4 ? ' …' : ''}</p>}
                              {(p.skippedWeeks ?? []).map(w => (
                                <p key={w.weekOf} className="text-gray-600 dark:text-gray-400">no class, week of {w.weekOf}: {w.label}</p>
                              ))}
                              {(p.notCreated ?? []).filter((n, i, a) => a.findIndex(x => x.date === n.date) === i).map(n => (
                                <p key={n.date} className="text-amber-700 dark:text-amber-300">not created: {n.date}, {n.label}</p>
                              ))}
                              {week1Gap(r).map(w => (
                                <p key={w} className="text-amber-700 dark:text-amber-300">Week 1 {w}: no class templates for this day, so nothing is created on it. Add it on the planner.</p>
                              ))}
                              {(p.halfSwitches ?? []).map(h => (
                                <p key={h.first_half_course + h.second_half_course} className="text-purple-700 dark:text-purple-300">
                                  {h.first_half_course} ends {fmt(h.first_half_ends)}; {h.second_half_course} starts {fmt(h.second_half_starts)}
                                </p>
                              ))}
                              {p.classDayCount === 0 && <p className="text-red-600 dark:text-red-400">No class days: this group/semester has no templates for the chosen days.</p>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">Preview follows the same week rules as the generator and uses the dates on this page, so a group&apos;s own dates are honoured even before it is saved.</p>
                  <div className="mt-5 space-y-3">
                    <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">Check the template before Create <a href="/academics/planner/templates" target="_blank" rel="noopener noreferrer" className="text-xs font-normal text-blue-600 dark:text-blue-400 underline ml-2">Edit course templates</a></h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Create builds from the course template. This compares it with what the last group to run the same semester really had. Only differences are shown. Nothing changes unless you press &quot;Update the template to match&quot;, one line at a time.</p>
                    {included.map(r => (
                      <TemplateCheckPanel key={`${r.key}-${r.programType}-${r.semesterNumber}`} programType={r.programType} semesterNumber={r.semesterNumber}
                        cohortId={r.cohortId ?? null} groupLabel={`${r.programAbbr} Group ${r.groupNumber}`} onTemplatesChanged={refreshTemplates} />
                    ))}
                  </div>
                  <div className="mt-5 space-y-4">
                    <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">Who teaches each course <a href="/academics/planner/templates" target="_blank" rel="noopener noreferrer" className="text-xs font-normal text-blue-600 dark:text-blue-400 underline ml-2">Edit course templates</a></h3>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Each drop-down starts on what the course template says. Change it here only for this Create; the template is not changed (edit templates on the Templates page). The class days are attached to whoever is shown when you press Create.</p>
                    {included.map(r => {
                      const lines = linesFor(r);
                      if (lines.length === 0) return null;
                      const nobody = coursesWithNobody(r);
                      return (
                        <div key={`inst-${r.key}`} className="rounded-md border border-gray-200 dark:border-gray-700 p-3">
                          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{r.programAbbr} Group {r.groupNumber}, semester {r.semesterNumber}</p>
                          <div className="mt-2 grid grid-cols-2 max-md:grid-cols-1 gap-x-6 gap-y-2">
                            {lines.map(l => {
                              const last = ctx?.last_instructors?.[l.key];
                              const cur = courseChoice[r.key]?.[l.key];
                              const shown = cur ?? l.template_ids;
                              const value = cur === undefined ? '__template__' : shown.length === 0 ? '' : shown.length === 1 ? shown[0] : '__multi__';
                              const lastSame = last && last.instructor_ids.length === l.template_ids.length && last.instructor_ids.every(i => l.template_ids.includes(i));
                              return (
                                <div key={l.key} className="text-sm">
                                  <label className="block text-xs text-gray-600 dark:text-gray-400" htmlFor={`inst-${r.key}-${l.key}`}>{l.course_code} {l.course_name}</label>
                                  <select
                                    id={`inst-${r.key}-${l.key}`}
                                    value={value}
                                    onChange={e => {
                                      const v = e.target.value;
                                      if (v === '__template__') setPick(r.key, l.key, null);
                                      else if (v === '__multi__') return;
                                      else setPick(r.key, l.key, v ? [v] : []);
                                    }}
                                    className="w-full min-h-[44px] px-2 rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm"
                                  >
                                    <option value="__template__">{l.template_ids.length > 0 ? `${l.template_ids.map(nameOf).join(', ')} (from template)` : 'Nobody (none on the template)'}</option>
                                    {value === '__multi__' && <option value="__multi__">{shown.map(nameOf).join(', ')}</option>}
                                    <option value="">Nobody</option>
                                    {(ctx?.all_instructors ?? []).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                                  </select>
                                  {l.days_differ && <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">The template names different people on this course&apos;s days; one pick covers all its days.</p>}
                                  {last && !lastSame && (
                                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                                      Last time: {last.instructor_ids.map(nameOf).join(', ')}{last.group ? `, ${last.group}` : ''}{last.semester ? `, ${last.semester}` : ''}.{' '}
                                      <button type="button" className="underline min-h-[44px] px-1" onClick={() => setPick(r.key, l.key, last.instructor_ids)}>Use last time</button>
                                      {last.instructor_ids.some(i => ctx?.last_people?.[i] && !ctx.last_people[i].active) && (
                                        <span> {last.instructor_ids.filter(i => ctx?.last_people?.[i] && !ctx.last_people[i].active).map(nameOf).join(', ')} is not an active instructor today.</span>
                                      )}
                                    </p>
                                  )}
                                  {!last && l.template_ids.length === 0 && <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">No one on the template and no earlier class days found, so this starts on nobody.</p>}
                                </div>
                              );
                            })}
                          </div>
                          {nobody.length > 0 && <p className="text-xs text-amber-700 dark:text-amber-300 mt-2">Nobody will be attached for: {nobody.join(', ')}.</p>}
                        </div>
                      );
                    })}
                  </div>
                  {included.filter(r => labPreviews[r.key]).map(r => {
                    const lp = labPreviews[r.key];
                    const skipped = lp.plan.notCreated;
                    return (
                      <div key={`labs-${r.key}`} className="mt-5 rounded-md border border-gray-200 dark:border-gray-700 p-3">
                        <p className="text-sm font-medium text-gray-900 dark:text-gray-100">
                          {r.programAbbr} Group {r.groupNumber}: {lp.plan.create.length} lab day{lp.plan.create.length === 1 ? '' : 's'} would be created
                          {skipped.length > 0 ? `, ${skipped.length} not created` : ''}
                        </p>
                        {lp.error && <p role="alert" className="text-xs text-red-700 dark:text-red-300 mt-1">{lp.error}. Nothing will be created for this group.</p>}
                        {lp.source === 'page' && (
                          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Class days do not exist yet, so lab days follow the lab block in this semester&apos;s course template. Lab days that already exist are checked again at Create and skipped.</p>
                        )}
                        {(lp.instructorDays ?? 0) > 0 && (
                          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                            {lp.instructorDays} of these lab days {lp.source === 'page' ? 'will link to lab blocks that carry' : 'link to lab blocks that already carry'} an instructor, so those lab days will reach those instructors&apos; calendars on the next nightly run.
                          </p>
                        )}
                        {(lp.rosterCount ?? 0) > 0 && lp.plan.create.length > 0 && (
                          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                            {r.programAbbr} has {lp.rosterCount} instructor{lp.rosterCount === 1 ? '' : 's'} on its default lab roster, so all {lp.plan.create.length} of these lab days will be on {lp.rosterCount === 1 ? "that instructor's" : 'their'} calendar{lp.rosterCount === 1 ? '' : 's'} after the next nightly run (no email). Instructors who opted out of a day are left off. The nightly job handles the 60 soonest upcoming lab days across all groups, so a lab day further out than that shows up once it is among the 60 soonest.
                          </p>
                        )}
                        {lp.plan.create.length > 0 && (
                          <div className="overflow-x-auto mt-2">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                                  <th className="py-1 pr-3">Date</th><th className="py-1 pr-3">Week</th><th className="py-1 pr-3">Title</th><th className="py-1 pr-3">Stations</th><th className="py-1 pr-3">Links to lab block</th>
                                </tr>
                              </thead>
                              <tbody>
                                {lp.plan.create.map(c => (
                                  <tr key={c.date} className="border-b border-gray-100 dark:border-gray-700">
                                    <td className="py-1 pr-3">{fmt(c.date)}</td><td className="py-1 pr-3">{c.week}</td><td className="py-1 pr-3">{c.title}</td><td className="py-1 pr-3">{c.stationCount}</td><td className="py-1 pr-3">{c.blockLabel}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                        {skipped.length > 0 && (
                          <ul className="mt-2 text-xs text-amber-700 dark:text-amber-300 list-disc pl-5">
                            {skipped.map((n, i) => (
                              <li key={`${n.week}-${n.dayNumber}-${i}`}>Week {n.week}, {n.title}{n.date ? ` (${n.date})` : ''}: not created. {n.reason}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-5 rounded-md bg-gray-50 dark:bg-gray-900/40 border border-gray-200 dark:border-gray-700 p-3 text-sm text-gray-700 dark:text-gray-300">
                <p>
                  After Create, the new class days exist as <strong>drafts</strong> on the schedule. They show on the site&apos;s calendar and in the subscribed calendar link (the .ics feed) for anyone looking, and each is attached to the instructors listed below. Nothing is sent to anyone&apos;s Google Calendar and no email goes out on its own: that happens only when someone presses a calendar sync (which sends published class days only) or an admin runs the bulk calendar sync. The nightly calendar job does not send class days: it only re-checks calendar events that already exist (it reads the calendar-event mappings and the lab, shift and site-visit rows they point to, never class days). New groups made here are real groups, not test groups. Lab days (when "Also place labs" is ticked) are added the same way: they are linked to the lab block on their date, creating them sends no email and writes nothing to a calendar by itself. The nightly lab-day calendar job does pick up upcoming lab days, though: once an instructor is on a lab day's linked block (draft blocks count), on one of its stations or on its roles, or the program has a default instructor roster, the next nightly run puts that lab day on the shared calendar with those instructors as guests (no email from the calendar). A lab day with nobody to invite is skipped. A lab day that already exists is skipped here, never changed.
                </p>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                {!confirming ? (
                  <button type="button" disabled={running || readyPlans.length === 0 || !previews || noClassBlocked}
                    onClick={() => setConfirming(true)}
                    className="min-h-[44px] px-5 rounded-md bg-green-600 text-white text-sm font-medium disabled:opacity-50">
                    Create
                  </button>
                ) : (
                  <div className="rounded-md border border-green-600 p-3 text-sm space-y-2">
                    <p>Create <strong>{readyPlans.length}</strong> group{readyPlans.length === 1 ? '' : 's'} and about <strong>{dayTotal}</strong> class days{labTotal > 0 ? <> and about <strong>{labTotal}</strong> lab days</> : null} in {semLabel}? This only adds; nothing is overwritten.</p>
                    <ul className="list-disc pl-5 text-xs">
                      {readyPlans.map(p => p.plan.ok && (
                        <li key={p.row.key}>
                          {p.row.programAbbr} Group {p.row.groupNumber}: {p.plan.steps.map(describeStep).join('; ')}.
                          {isAllOnline(p.row)
                            ? ' No class days are written.'
                            : <>{' '}Class days attached to: {instructorsFor(p.row).length > 0 ? instructorsFor(p.row).join(', ') : 'no instructors (nobody picked or set on the templates)'}.</>}
                        </li>
                      ))}
                    </ul>
                    <div className="flex gap-2">
                      <button type="button" onClick={runCreate} className="min-h-[44px] px-4 rounded-md bg-green-600 text-white font-medium">Yes, create</button>
                      <button type="button" onClick={() => setConfirming(false)} className="min-h-[44px] px-4 rounded-md border border-gray-300 dark:border-gray-600">Cancel</button>
                    </div>
                  </div>
                )}
                {running && <span className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400"><Loader2 className="w-4 h-4 animate-spin" /> Creating…</span>}
                {!previews && <span className="text-xs text-gray-500 dark:text-gray-400">Preview first, then Create.</span>}
              </div>
              {plans.some(p => !p.plan.ok) && (
                <p className="mt-3 text-sm text-amber-700 dark:text-amber-300">Groups with a problem above are skipped; fix them or untick Include.</p>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

interface StageSyncPlan {
  today: string;
  moves: Array<{ label: string; from: number | null; to: number }>;
  held_down: Array<{ label: string; from: number | null; to: number }>;
  unchanged: number;
}

/**
 * "Move now": the same function the daily job runs. A group's semester number follows its
 * recorded semesters by date. Shows what would change first; pressing Move now asks in the page.
 */
function MoveNowPanel() {
  const toast = useToast();
  const [plan, setPlan] = useState<StageSyncPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const look = async () => {
    setBusy(true);
    try {
      const d = await api('/api/scheduling/planner/semester-stages?preview=1', 'GET');
      setPlan(d.plan as StageSyncPlan);
      setConfirming(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not check');
    } finally {
      setBusy(false);
    }
  };
  const move = async () => {
    setBusy(true);
    try {
      const d = await api('/api/scheduling/planner/semester-stages', 'POST', { action: 'move_now' });
      const n = (d.moved ?? []).length;
      if ((d.errors ?? []).length > 0) toast.error(`Moved ${n}. ${(d.errors as string[]).join(' ')}`);
      else toast.success(n === 0 ? 'No group needed to move.' : `Moved ${n} group${n === 1 ? '' : 's'} to the semester its dates say.`);
      setConfirming(false);
      await look();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not move');
    } finally {
      setBusy(false);
    }
  };
  const btn = 'px-3 min-h-[44px] rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50';
  return (
    <div className="mb-3 rounded-md border border-gray-200 dark:border-gray-700 p-3 text-sm text-gray-700 dark:text-gray-300">
      <p>
        A group&apos;s semester number follows its recorded semesters by date (checked every day). Create no longer moves it.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" className={btn} disabled={busy} onClick={look}>See what would move</button>
        {plan && plan.moves.length > 0 && !confirming && (
          <button type="button" className={btn} disabled={busy} onClick={() => setConfirming(true)}>Move now</button>
        )}
        {confirming && plan && (
          <>
            <span>Move {plan.moves.map(m => `${m.label} to semester ${m.to}`).join(', ')}?</span>
            <button type="button" className={btn} disabled={busy} onClick={move}>Yes, move</button>
            <button type="button" className={btn} disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </>
        )}
      </div>
      {plan && (
        <div className="mt-2 space-y-1">
          <p>
            As of {plan.today}: {plan.moves.length === 0 ? 'no group needs to move' : plan.moves.map(m => `${m.label}: semester ${m.from ?? 'none'} to ${m.to}`).join('; ')}.
          </p>
          {plan.held_down.length > 0 && (
            <p className="text-amber-700 dark:text-amber-400">
              Not moved (its number is ahead of its recorded semesters, a person decides): {plan.held_down.map(m => `${m.label} is at ${m.from}, records say ${m.to}`).join('; ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function SemesterSetupPage() {
  return (
    <Suspense fallback={<PageLoader />}>
      <SemesterSetupInner />
    </Suspense>
  );
}
