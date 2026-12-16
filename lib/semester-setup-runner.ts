/**
 * The ONE-TERM set-up logic (preview + the ordered, resumable Create steps), lifted out of
 * app/admin/semester-setup/page.tsx so the one-term rows and the "Set up a year" grid call
 * the SAME code with (term, row). Nothing here is React. The only I/O is `plannerApi`
 * (the existing routes) and it is passed in, so the behaviour is the one the page always had.
 *
 * Safeguards kept exactly as they were: group made once, program schedule, own dates read
 * back, class-day dry run must agree with the preview, refuse_if_existing, labs dry run must
 * agree, record_stage. A step already finished is never repeated; a failure stops that row.
 */
import {
  buildRowPlan,
  compareDryRun,
  compareLabDryRun,
  computeClassPlan,
  computeLabPlan,
  dayMappingFromWeekdays,
  decideResume,
  describeStep,
  duplicateGroupMessage,
  effectiveLaterDays,
  halfDoneLine,
  isContinuingCandidate,
  labPlacementBlocker,
  NON_LAB_PLACEMENT_CATEGORIES,
  ownDatesDiff,
  ownDatesWriteFailed,
  previewRow,
  sameDays,
  templateKindOf,
  type LabDryRunSummary,
  type LabPlan,
  type NoClassRange,
  type PlanStep,
  type RowPlan,
  type RowPreview,
  type SemesterWindowRow,
  type SetupRow,
} from './semester-setup-plan.ts';
import { rowSemesterNumber, type RowSemesterSource } from './semester-stage-rules.ts';
import { holidaysInRange, noClassForRange, type HolidayAdjustment, type HolidayRule } from './holidays.ts';
import {
  changedChoices,
  compareInstructorDryRun,
  courseKey as courseKeyOf,
  courseLinesFor,
  templateInstructorIds,
  type CourseLine,
} from './template-instructors.ts';

export interface Ctx {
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

export type UiRow = SetupRow & {
  programId: string | null;
  programType: string;
  /** Where the semester number came from (recorded for this term, projected from its other records, the old guess, or not recorded). */
  semesterSource?: RowSemesterSource;
};

export type LabPreviewEntry = { plan: LabPlan; source: 'page' | 'route'; error?: string; instructorDays?: number; rosterCount?: number };

export const DEFAULT_DAYS: Record<string, number[]> = { emt: [1, 2, 3, 4], aemt: [1, 2], paramedic: [4, 5] };

export function programTypeOf(abbr: string | null): string | null {
  const a = (abbr ?? '').toLowerCase();
  if (a === 'pm' || a === 'paramedic') return 'paramedic';
  if (a === 'aemt') return 'aemt';
  if (a === 'emt') return 'emt';
  return null;
}

/** Everything the one-term logic reads about the term it is working in. */
export interface TermEnv {
  ctx: Ctx;
  semester: SemesterWindowRow;
  stdStart: string;
  stdEnd: string;
  /** Breaks + holidays that apply to this term's window (see rangesForWindow). */
  ranges: NoClassRange[];
}

export type PlannerApi = (url: string, method: string, body?: unknown) => Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The existing routes' fetch wrapper, unchanged: a 207 own-dates failure is a failure. */
export async function plannerApi(url: string, method: string, body?: unknown) {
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

export function stripRange({ start_date, end_date, label, kind }: NoClassRange) {
  return { start_date, end_date, label, kind };
}

/**
 * Breaks (hand-entered; an empty week is skipped) + yearly holidays (only that class day is lost)
 * for a window padded by a week. One shared function: lib/holidays.ts noClassForRange.
 */
export function rangesForWindow(ctx: Ctx, dates: Array<string | null | undefined>): NoClassRange[] {
  const breakRanges: NoClassRange[] = (ctx.no_class_ranges ?? []).map(r => ({ ...r, kind: 'break' as const }));
  const ds = dates.filter((d): d is string => !!d).sort();
  if (ds.length === 0) return breakRanges;
  const pad = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  const start = ds[0];
  const end = pad(ds[ds.length - 1], 7);
  return noClassForRange(breakRanges, ctx.holiday_rules ?? [], ctx.holiday_adjustments ?? [], start, end);
}

export function holidaysForWindow(ctx: Ctx, dates: Array<string | null | undefined>) {
  const ds = dates.filter((d): d is string => !!d).sort();
  if (ds.length === 0) return [];
  const pad = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
  return holidaysInRange(ctx.holiday_rules ?? [], ctx.holiday_adjustments ?? [], ds[0], pad(ds[ds.length - 1], 7));
}

/** One row for a group in a term (the page's load() and the year grid both call this). */
export function makeRow(
  ctx: Ctx,
  g: Ctx['groups'][number],
  programType: string,
  semesterNumber: number,
  source: RowSemesterSource | undefined,
  firstDay: string,
  lastDay: string,
  include: boolean
): UiRow {
  return {
    semesterSource: source,
    key: g.cohort_id,
    kind: 'continuing',
    include,
    cohortId: g.cohort_id,
    programAbbr: g.program_abbreviation ?? '',
    groupNumber: g.cohort_number,
    semesterNumber,
    firstDay,
    lastDay,
    classDays: g.class_days ?? DEFAULT_DAYS[programType] ?? [],
    existingBlockCount: g.existing_block_count,
    hasOwnWindow: !!g.own_start,
    programId: g.program_id,
    programType,
  };
}

/** The rows the one-term screen shows for a loaded term. */
export function buildTermRows(ctx: Ctx): UiRow[] {
  const next: UiRow[] = [];
  for (const g of ctx.groups) {
    const programType = programTypeOf(g.program_abbreviation);
    if (!programType) continue;
    const candidate =
      g.scheduled_here || (programType === 'paramedic' && ((g.stages?.length ?? 0) > 0 || isContinuingCandidate(g.current_semester)));
    if (!candidate) continue;
    // The number comes from what was recorded for THIS term (not the group's current number).
    const picked = rowSemesterNumber({
      stages: g.stages ?? [],
      termId: ctx.semester.id,
      termStart: ctx.semester.start_date,
      scheduledHere: g.scheduled_here,
      currentSemester: g.current_semester,
    });
    if (picked.number === null && !g.scheduled_here) continue; // nothing left for this group to take
    next.push(
      makeRow(ctx, g, programType, picked.number ?? 0, picked.source, g.own_start ?? ctx.semester.start_date, g.own_end ?? ctx.semester.end_date, !g.scheduled_here)
    );
  }
  return next;
}

// ---- pure per-(term,row) helpers ------------------------------------------------------------

export const templateLinesFor = (env: TermEnv, r: UiRow) =>
  env.ctx.templates.filter(t => t.program_type === r.programType && t.semester_number === r.semesterNumber);

/** Decided by the template data, never by the semester number. */
export const isAllOnline = (env: TermEnv, r: UiRow): boolean =>
  !!r.recordOnly || templateKindOf(templateLinesFor(env, r)) === 'all_online';

/** Row with its from-week-2 days resolved (paramedic semester 3 defaults to one day). */
export const withLater = (env: TermEnv, r: UiRow): UiRow => ({
  ...r,
  templateKind: templateKindOf(templateLinesFor(env, r)),
  fromWeek2Days: effectiveLaterDays(r.classDays, r.fromWeek2Days, r.programType === 'paramedic' && r.semesterNumber === 3),
});

/** Mappings the generator gets: week 1 only when it differs from later weeks. */
export const mappingsFor = (env: TermEnv, r: UiRow) => {
  const later = withLater(env, r).fromWeek2Days as number[];
  return {
    dayMapping: dayMappingFromWeekdays(later),
    week1DayMapping: sameDays(r.classDays, later) ? null : dayMappingFromWeekdays(r.classDays),
  };
};

export const linesFor = (env: TermEnv, r: UiRow): CourseLine[] => courseLinesFor(env.ctx.templates as never, r.programType, r.semesterNumber);

/** What a course will carry: the pick if one was made, else the template. */
export const idsFor = (choice: Record<string, string[]> | undefined, l: CourseLine): string[] => choice?.[l.key] ?? l.template_ids;

/** Lab templates and lab blocks that exist for this row's program and semester. */
export const labInfoFor = (env: TermEnv, r: UiRow) => {
  const labTemplates = (env.ctx.lab_templates ?? [])
    .filter(t => t.program === r.programType && t.semester === r.semesterNumber)
    .map(t => ({ id: t.id, name: t.name, week_number: t.week_number, day_number: t.day_number, category: t.category, station_count: t.station_count }));
  const blockLines = env.ctx.templates
    .filter(t => t.program_type === r.programType && t.semester_number === r.semesterNumber && t.block_type === 'lab' && !t.is_online)
    .map(t => ({ course_name: t.course_name, duration_type: t.duration_type, day_index: t.day_index, start_time: t.start_time ?? null, end_time: t.end_time ?? null }));
  const usable = labTemplates.filter(t => !NON_LAB_PLACEMENT_CATEGORIES.includes((t.category ?? '').toLowerCase()));
  return { labTemplates, blockLines, usableCount: usable.length, blocker: labPlacementBlocker(usable.length, blockLines) };
};

/** True when "Also place labs" is ticked and possible for this row. */
export const labsOn = (env: TermEnv, r: UiRow, wanted: boolean): boolean =>
  wanted && r.include && !isAllOnline(env, r) && !labInfoFor(env, r).blocker;

/** The page's own lab plan (no knowledge of lab days that already exist; the route adds that). */
export const localLabPlanFor = (env: TermEnv, r: UiRow): LabPlan => {
  const info = labInfoFor(env, r);
  const m = mappingsFor(env, r);
  return computeLabPlan({
    labTemplates: info.labTemplates,
    blockLines: info.blockLines,
    dayMapping: m.dayMapping,
    week1DayMapping: m.week1DayMapping,
    startDate: r.firstDay,
    noClassRanges: env.ranges,
    semesterNumber: r.semesterNumber,
  });
};

export const labBody = (env: TermEnv, r: UiRow, programScheduleId: string | null, cohortId: string | null) => {
  const m = mappingsFor(env, r);
  return {
    cohort_id: cohortId,
    program_type: r.programType,
    semester_number: r.semesterNumber,
    program_schedule_id: programScheduleId,
    day_mapping: m.dayMapping,
    ...(m.week1DayMapping ? { week1_day_mapping: m.week1DayMapping } : {}),
    ...(env.ranges.length > 0 ? { no_class_ranges: env.ranges.map(stripRange) } : {}),
    start_date: r.firstDay,
    require_existing_block: r.existingBlockCount > 0,
  };
};

export const previewFor = (env: TermEnv, r: UiRow): RowPreview | null => {
  if (isAllOnline(env, r)) return null; // nothing to preview: no class days are written
  const templates = templateLinesFor(env, r);
  const m = mappingsFor(env, r);
  const plan = computeClassPlan(templates, m.dayMapping, r.firstDay, {
    week1DayMapping: m.week1DayMapping,
    noClassRanges: env.ranges,
  });
  const own = ownDatesDiff(env.stdStart, env.stdEnd, r.firstDay, r.lastDay).isOwn;
  return previewRow({
    dates: plan.dates,
    plan,
    semesterId: env.semester.id,
    ownWindow: own ? { semester_id: env.semester.id, start_date: r.firstDay, end_date: r.lastDay } : null,
    semesters: env.ctx.semesters.map(s => (s.id === env.semester.id ? { ...s, start_date: env.stdStart, end_date: env.stdEnd } : s)),
  });
};

/** The route's dry-run answer as a LabPlan. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const routePlan = (dry: any): LabPlan => ({
  create: dry.create ?? [],
  notCreated: (dry.not_created ?? []) as LabPlan['notCreated'],
});

/**
 * Lab preview for one row. A group whose class days do not exist yet is previewed here (same function
 * the route uses); one whose class days exist is previewed by the route's dry run, because only it can
 * see the real lab blocks.
 */
export async function labPreviewFor(env: TermEnv, r: UiRow, api: PlannerApi): Promise<LabPreviewEntry> {
  if (r.existingBlockCount === 0) {
    // Class days do not exist yet: the lab blocks will be made from the course template,
    // so its default instructors are who the blocks will carry.
    const hasDefault = env.ctx.templates.some(
      t => t.program_type === r.programType && t.semester_number === r.semesterNumber &&
        t.block_type === 'lab' && !t.is_online && templateInstructorIds(t).length > 0
    );
    const plan = localLabPlanFor(env, r);
    return { plan, source: 'page', instructorDays: hasDefault ? plan.create.length : 0, rosterCount: env.ctx.program_rosters?.[(r.programAbbr ?? '').toUpperCase()] ?? 0 };
  }
  try {
    const dry = await api('/api/scheduling/planner/semester-labs', 'POST', { ...labBody(env, r, null, r.cohortId), semester_id: env.semester.id, dry_run: true });
    return { plan: routePlan(dry), source: 'route', instructorDays: Number((dry as { instructor_day_count?: number }).instructor_day_count ?? 0), rosterCount: Number((dry as { roster_count?: number }).roster_count ?? 0) };
  } catch (e) {
    return { plan: { create: [], notCreated: [] }, source: 'route', error: e instanceof Error ? e.message : 'Lab preview failed' };
  }
}

// ---- the ordered, resumable Create ----------------------------------------------------------

/** What a run remembers between presses (the page keeps it in refs; the grid in its own refs). */
export interface RunState {
  /** The id of a group this run created, kept the moment it comes back so a second press never makes it twice. */
  createdIds: Record<string, string>;
  /** Steps already finished for each row, so a second press never repeats one. */
  stepsDone: Record<string, Set<string>>;
  /** The plan each row was started with, so a second press continues it instead of re-planning from refreshed counts. */
  startedPlans: Record<string, RowPlan>;
}

export function newRunState(): RunState {
  return { createdIds: {}, stepsDone: {}, startedPlans: {} };
}

export interface CreateRowArgs {
  env: TermEnv;
  row: UiRow;
  /** Course key -> instructor ids picked on screen ([] = nobody); absent = what the template says. */
  choice: Record<string, string[]> | undefined;
  wantLabs: boolean;
  /** The lab preview shown for this row (needed when the row is labs-only). */
  labPreviewPlan?: LabPlan;
  state: RunState;
  api: PlannerApi;
  /** Told when a row is left part-way (info) or finished (null). */
  onHalfDone?: (rowKey: string, info: { line: string; remaining: PlanStep[] } | null) => void;
}

/** Runs one row's steps in order. Stops at the first failure and says which. */
export async function createRowSteps(a: CreateRowArgs): Promise<{ ok: boolean; message: string }> {
  const { env, row, state, api } = a;
  const { semester, ctx, stdStart, stdEnd } = env;
  const semLabel = semester.name ?? 'this semester';
  const decision = decideResume(
    state.startedPlans[row.key],
    state.stepsDone[row.key],
    buildRowPlan(withLater(env, row), stdStart, stdEnd, semLabel, labsOn(env, row, a.wantLabs))
  );
  if (decision.action === 'refuse') return { ok: false, message: decision.reason };
  if (decision.action === 'complete') return { ok: true, message: 'Done (already finished)' };
  const plan = { ok: true as const, steps: decision.steps };
  if (!decision.resumed) {
    // Remember what was started so a later press continues it.
    state.startedPlans[row.key] = plan;
    state.stepsDone[row.key] = new Set<string>();
  }
  let cohortId = row.cohortId ?? state.createdIds[row.key] ?? null;
  let done = 0;
  const lines = linesFor(env, row);
  try {
    const finished = (state.stepsDone[row.key] ??= new Set<string>());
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
        const dup = duplicateGroupMessage(row.programAbbr, row.groupNumber, ctx.all_group_numbers);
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
        state.createdIds[row.key] = cohortId as string;
      } else if (s.step === 'upsert_program_schedule') {
        await api('/api/scheduling/planner/programs', 'POST', {
          semester_id: semester.id, cohort_id: cohortId, class_days: s.classDays,
        });
      } else if (s.step === 'set_own_dates') {
        await api(`/api/scheduling/planner/semesters/${semester.id}`, 'PUT', {
          upsert_cohort_overrides: [{ cohort_id: cohortId, start_date: s.start, end_date: s.end }],
        });
        // Read it back: the group's own start and end must be what was typed.
        const back = (await api(`/api/scheduling/planner/semester-setup?semester_id=${semester.id}`, 'GET')) as Ctx;
        const g = back.groups.find(x => x.cohort_id === cohortId);
        if (!g || g.own_start !== s.start || g.own_end !== s.end) {
          throw new Error('Own dates did not save as typed; nothing further was written for this group');
        }
      } else if (s.step === 'remove_own_dates') {
        await api(`/api/scheduling/planner/semesters/${semester.id}`, 'PUT', {
          delete_cohort_overrides: [cohortId],
        });
      } else if (s.step === 'generate') {
        const allDays = Array.from(new Set([...row.classDays, ...(withLater(env, row).fromWeek2Days ?? [])]));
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
        const m = mappingsFor(env, row);
        const changed = changedChoices(lines, a.choice ?? {});
        const genBody = {
          program_type: row.programType,
          semester_number: s.semesterNumber,
          semester_id: semester.id,
          program_schedule_id: prog.program?.id ?? null,
          day_mapping: m.dayMapping,
          // Only sent when week 1 differs / ranges exist, so a plain group calls the generator exactly as before.
          ...(m.week1DayMapping ? { week1_day_mapping: m.week1DayMapping } : {}),
          ...(env.ranges.length > 0 ? { no_class_ranges: env.ranges.map(stripRange) } : {}),
          // Only courses whose instructor was changed on this screen; the rest follow their template.
          ...(changed.length > 0 ? { course_instructors: changed } : {}),
          start_date: s.startDate,
          cohort_id: cohortId,
          // Additive only: never clear_existing. Labs are NOT loaded by the generator here:
          // they go through the semester-labs route in the place_labs step, one shared rule.
        };
        // Safeguard: the real generator's dry run (own dates are saved by now)
        // must agree with this page's preview before any class day is written.
        const dry = await api('/api/scheduling/planner/generate', 'POST', { ...genBody, dry_run: true });
        const mine = previewFor(env, row);
        if (mine) {
          const diffs = compareDryRun(mine, dry, semester.id);
          if (diffs.length > 0) {
            throw new Error(`The generator and the page preview disagree, so no class days were written. ${diffs.join(' ')}`);
          }
        }
        // Same safeguard for who teaches: what the drop-downs show must be what the generator will attach.
        const shown: Record<string, string[]> = {};
        for (const l of lines) shown[courseKeyOf(l.course_code, l.course_name)] = idsFor(a.choice, l);
        const instrDiffs = compareInstructorDryRun(shown, dry.course_instructors);
        if (instrDiffs.length > 0) {
          throw new Error(`The generator and the page disagree on who teaches, so no class days were written. ${instrDiffs.join(' ')}`);
        }
        await api('/api/scheduling/planner/generate', 'POST', { ...genBody, refuse_if_existing: true });
      } else if (s.step === 'place_labs') {
        const lbody = { ...labBody(env, row, null, cohortId), semester_id: semester.id };
        // Same safeguard as the class days: the route's dry run must agree with the preview first.
        const dry = (await api('/api/scheduling/planner/semester-labs', 'POST', { ...lbody, dry_run: true })) as LabDryRunSummary & { blocked?: string };
        if (dry.blocked) throw new Error(dry.blocked);
        const mine = s.labsOnly ? a.labPreviewPlan : localLabPlanFor(env, row);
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
    a.onHalfDone?.(row.key, null);
    return { ok: true, message: `Done (${done} steps)` };
  } catch (e) {
    const stopped = plan.steps[done];
    const wrote = plan.steps.slice(0, done).map(describeStep);
    const err = e instanceof Error ? e.message : 'failed';
    const started = (state.startedPlans[row.key] as { steps: PlanStep[] } | undefined)?.steps ?? [];
    const remainingNow = started.filter(st => !state.stepsDone[row.key]?.has(st.step));
    const writtenNow = started.filter(st => state.stepsDone[row.key]?.has(st.step));
    if (writtenNow.length > 0 && remainingNow.length > 0) {
      a.onHalfDone?.(row.key, { line: halfDoneLine(writtenNow, remainingNow), remaining: remainingNow });
    }
    return {
      ok: false,
      message: `Stopped at "${stopped ? describeStep(stopped) : 'last step'}": ${err}. ` +
        (wrote.length ? `Already written and kept: ${wrote.join('; ')}. ` : 'Nothing was written for this group. ') +
        `Not written: "${stopped ? describeStep(stopped) : 'last step'}" and everything after it. ` +
        'Pressing Create again is safe: it continues from the step that stopped and will not repeat a finished step or write class days a second time.',
    };
  }
}

/** True when a failed row should stop the rest of ITS group (part-way written, or a plan that was ok). */
export function failureStopsGroup(plan: RowPlan, state: RunState, rowKey: string): boolean {
  return plan.ok || (state.stepsDone[rowKey]?.size ?? 0) > 0;
}
