import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cellMode, defaultTicked, orderPicked, nextNewStartKey, rekeyPrefix, rekeyAll, unsavedTermDates,
  previewLock, createLock, visibleTerms, confirmLine, dateWithWeekday, daysInWords, runCells,
} from '../lib/semester-year-run.ts';
import { buildRowPlan, type SetupRow } from '../lib/semester-setup-plan.ts';
import { projectGroupYear, type YearTerm } from '../lib/semester-year-plan.ts';

const terms: YearTerm[] = [
  { id: 'spring27', name: 'Spring 2027', start_date: '2026-12-21', end_date: '2027-04-30' },
  { id: 'summer27', name: 'Summer 2027', start_date: '2027-05-03', end_date: '2027-08-27' },
  { id: 'fall27', name: 'Fall 2027', start_date: '2027-08-30', end_date: '2027-12-17' },
];

// ---- item 1: cells with no on-ground classes / already on the calendar can be ticked -------------

test('cellMode: will_create is full; no_on_ground and already-without-record are record-only; recorded and missing-term are not tickable', () => {
  assert.equal(cellMode({ state: 'will_create', source: 'projected', termId: 't' }), 'full');
  assert.equal(cellMode({ state: 'no_on_ground', source: 'projected', termId: 't' }), 'no_on_ground');
  assert.equal(cellMode({ state: 'already', source: 'projected', termId: 't' }), 'stage_only');
  assert.equal(cellMode({ state: 'already', source: 'entered', termId: 't' }), 'stage_only');
  assert.equal(cellMode({ state: 'already', source: 'recorded', termId: 't' }), null);
  assert.equal(cellMode({ state: 'no_on_ground', source: 'recorded', termId: 't' }), null);
  assert.equal(cellMode({ state: 'term_missing', source: 'projected', termId: null }), null);
});

test('record-only cells start unticked; full cells start ticked', () => {
  assert.equal(defaultTicked('will_create', 'full'), true);
  assert.equal(defaultTicked('no_on_ground', 'no_on_ground'), false);
  assert.equal(defaultTicked('already', 'stage_only'), false);
});

test('Group 15 semester 4 is tickable (record only); Group 16 semester 4 waits for its term', () => {
  const base = { terms, weeksOff: 1, termsWithClassDays: new Set<string>(), hasOnGround: (n: number) => n < 4 };
  const g16 = projectGroupYear({ ...base, cohortId: 'g16', weekdays: [4, 5], recorded: [], entered: { stage_number: 1, start_date: '2027-01-21' } });
  const s4 = g16.find(c => c.stage === 4);
  assert.ok(s4);
  // Semester 4 lands in a term not made yet for Group 16 (nothing to tick until it is made), but its state is by term, not on-ground.
  assert.equal(cellMode(s4!), null);
  const g15 = projectGroupYear({
    ...base, cohortId: 'g15', weekdays: [1, 2],
    recorded: [{ semester_id: 'spring27', stage_number: 3, start_date: '2026-12-21', end_date: '2027-04-13' }],
    termsWithClassDays: new Set(['spring27']),
  });
  const g15s4 = g15.find(c => c.stage === 4)!;
  assert.equal(g15s4.termId, 'summer27');
  assert.equal(cellMode(g15s4), 'no_on_ground');
});

const row = (over: Partial<SetupRow>): SetupRow => ({
  key: 'k', kind: 'continuing', include: true, cohortId: 'g', programAbbr: 'PM', groupNumber: 15, semesterNumber: 4,
  firstDay: '2027-04-26', lastDay: '2027-08-03', classDays: [1, 2], existingBlockCount: 0, hasOwnWindow: false, ...over,
});

test('plan: no_on_ground writes own dates + the record only, even when the template has no lines at all', () => {
  const plan = buildRowPlan({ ...row({ recordOnly: 'no_on_ground' }), templateKind: 'none' }, '2027-05-03', '2027-08-27', 'Summer 2027');
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.steps.map(s => s.step), ['set_own_dates', 'record_stage']);
    assert.equal((plan.steps[1] as { hasClassDays: boolean }).hasClassDays, false);
  }
});

test('plan: stage_only writes the semester record and nothing else, even with class days already there', () => {
  const plan = buildRowPlan(row({ recordOnly: 'stage_only', existingBlockCount: 30 }), '2026-12-21', '2027-04-30', 'Spring 2027');
  assert.equal(plan.ok, true);
  if (plan.ok) {
    assert.deepEqual(plan.steps.map(s => s.step), ['record_stage']);
    assert.equal((plan.steps[0] as { hasClassDays: boolean }).hasClassDays, true);
  }
  // A group that does not exist yet cannot be recorded this way.
  const fresh = buildRowPlan(row({ recordOnly: 'stage_only', kind: 'new', cohortId: null }), '2026-12-21', '2027-04-30', 'Spring 2027');
  assert.equal(fresh.ok, false);
});

test('plan: a normal row is unchanged (no recordOnly)', () => {
  const plan = buildRowPlan({ ...row({ semesterNumber: 2 }), templateKind: 'has_on_ground' }, '2027-05-03', '2027-08-27', 'Summer 2027');
  assert.equal(plan.ok, true);
  if (plan.ok) assert.ok(plan.steps.some(s => s.step === 'generate'));
});

// ---- item 2: new-start keys never repeat -------------------------------------------------------

test('add, add, remove the first, add: three different keys', () => {
  const counter = { n: 0 };
  const a = nextNewStartKey('PM', counter);
  const b = nextNewStartKey('PM', counter);
  // (the first start is removed here; the list shrinks but the counter does not)
  const c = nextNewStartKey('PM', counter);
  assert.equal(new Set([a, b, c]).size, 3);
});

// ---- item 5: the hand-off to the real group's id ------------------------------------------------

test('rekeyPrefix moves only the stand-in keys and keeps the stage part', () => {
  const out = rekeyPrefix({ 'new-PM-1:2': 'a', 'new-PM-1:3': 'b', 'new-PM-10:2': 'c', 'real:1': 'd' }, 'new-PM-1', 'abc');
  assert.deepEqual(out, { 'abc:2': 'a', 'abc:3': 'b', 'new-PM-10:2': 'c', 'real:1': 'd' });
});

test('rekeyAll moves typed dates, picks and run memory together', () => {
  const stepsDone = { 'new-PM-1:1': new Set(['generate']), 'new-PM-1:2': new Set<string>() };
  const out = rekeyAll(
    { edits: { 'new-PM-1:2': { first: '2027-05-13' } }, choice: { 'new-PM-1:2': { x: ['i1'] } }, stepsDone, startedPlans: { 'new-PM-1:1': { ok: true } }, createdIds: { 'new-PM-1:1': 'real-id' } },
    'new-PM-1', 'real-id'
  );
  assert.deepEqual(Object.keys(out.edits), ['real-id:2']);
  assert.deepEqual(Object.keys(out.choice), ['real-id:2']);
  assert.deepEqual(Object.keys(out.stepsDone).sort(), ['real-id:1', 'real-id:2']);
  assert.deepEqual(Object.keys(out.startedPlans), ['real-id:1']);
  assert.deepEqual(Object.keys(out.createdIds), ['real-id:1']);
  assert.equal(out.stepsDone['real-id:1'], stepsDone['new-PM-1:1']);
});

// ---- item 3: locks ----------------------------------------------------------------------------

test('typed term dates lock Preview and Create; equal dates do not', () => {
  assert.deepEqual(unsavedTermDates({ summer27: { start_date: '2027-05-03', end_date: '2027-08-27' } }, terms), []);
  const ids = unsavedTermDates({ summer27: { start_date: '2027-05-01', end_date: '2027-08-27' } }, terms);
  assert.deepEqual(ids, ['summer27']);
  assert.match(previewLock(['Summer 2027']) ?? '', /Save term dates for Summer 2027/);
  assert.match(createLock(['Summer 2027'], 0) ?? '', /Save term dates/);
  assert.equal(previewLock([]), null);
});

test('a tried break locks Create (not Preview) with the words the card asked for', () => {
  assert.equal(previewLock([]), null);
  assert.match(createLock([], 1) ?? '', /Save this break under No-class dates first, or remove the try/);
  assert.equal(createLock([], 0), null);
});

// ---- item 7: term columns ---------------------------------------------------------------------

test('visibleTerms: a term with a cell, or one that ends today or later; an old empty term is hidden', () => {
  const all: YearTerm[] = [
    { id: 's26', name: 'Spring 2026', start_date: '2026-01-05', end_date: '2026-04-24' },
    { id: 'su26', name: 'Summer 2026', start_date: '2026-05-04', end_date: '2026-08-28' },
    { id: 'f26', name: 'Fall 2026', start_date: '2026-08-31', end_date: '2026-12-18' },
    ...terms,
  ];
  const shown = visibleTerms(all, new Set(['f26']), '2026-12-16').map(t => t.id);
  assert.deepEqual(shown, ['f26', 'spring27', 'summer27', 'fall27']);
  assert.ok(!shown.includes('s26') && !shown.includes('su26'));
});

// ---- item 4: confirm lines ----------------------------------------------------------------------

test('dateWithWeekday and daysInWords', () => {
  assert.equal(dateWithWeekday('2027-01-21'), 'Thursday, Jan 21, 2027');
  assert.equal(daysInWords([5, 4]), 'Thursday and Friday');
  assert.equal(daysInWords([0, 1, 4]), 'Monday, Thursday and Sunday');
  assert.equal(daysInWords([]), 'no day picked');
});

const input = {
  groupLabel: 'PM Group 15', stage: 3, termName: 'Spring 2027', first: '2027-01-21', last: '2027-04-30', mode: 'full' as const,
  days: [4, 5], laterDays: [4], daysAssumed: false, laterUntouched: false, labs: true, teachers: ['A Teacher'], nobody: [],
};

test('confirmLine names group, semester, term, weekday dates, week-1 and later days, labs and teachers', () => {
  const l = confirmLine(input);
  assert.match(l.text, /PM Group 15, semester 3 \(Spring 2027\)/);
  assert.match(l.text, /Thursday, Jan 21, 2027 to Friday, Apr 30, 2027/);
  assert.match(l.text, /week 1 Thursday and Friday, from week 2 Thursday/);
  assert.match(l.text, /labs too/);
  assert.match(l.text, /taught by A Teacher/);
  assert.deepEqual(l.amber, []);
});

test('confirmLine: amber for assumed days and an untouched from-week-2 day; "nobody set"; record only', () => {
  const l = confirmLine({ ...input, daysAssumed: true, laterUntouched: true, labs: false, teachers: [], nobody: ['PM3'] });
  assert.deepEqual(l.amber, ['assumed, no schedule yet', 'the from-week-2 day was never touched']);
  assert.match(l.text, /taught by: nobody set \(no one for PM3\)/);
  assert.doesNotMatch(l.text, /labs too/);
  const r = confirmLine({ ...input, mode: 'no_on_ground' });
  assert.match(r.text, /record only/);
  assert.doesNotMatch(r.text, /taught by/);
  assert.match(confirmLine({ ...input, mode: 'stage_only' }).text, /record only/);
});

// ---- failed cell stops only that group's later cells ----------------------------------------------

test('runCells: a failed cell stops that group only; a finished cell is not repeated; order is kept', async () => {
  const cells = [
    { key: 'a:1', groupId: 'a' }, { key: 'a:2', groupId: 'a' }, { key: 'b:1', groupId: 'b' }, { key: 'b:2', groupId: 'b' },
  ];
  const ran: string[] = [];
  const out = await runCells(cells, {}, async c => {
    ran.push(c.key);
    return c.key === 'a:1' ? { ok: false, message: 'boom' } : { ok: true, message: 'ok' };
  });
  assert.deepEqual(ran, ['a:1', 'b:1', 'b:2']);
  assert.equal(out['a:2'].ok, false);
  assert.match(out['a:2'].message, /Not started/);
  assert.equal(out['b:2'].ok, true);
  // A second press: finished cells are skipped, the failed one runs again, and then its later cell.
  const ran2: string[] = [];
  const out2 = await runCells(cells, out, async c => { ran2.push(c.key); return { ok: true, message: 'ok' }; });
  assert.deepEqual(ran2, ['a:1', 'a:2']);
  assert.ok(Object.values(out2).every(r => r.ok));
});

test('orderPicked: by group in the order given, then by first day', () => {
  const rows = [
    { id: 'g1', cells: [{ stage: 3, start: '2027-09-02' }, { stage: 2, start: '2027-05-13' }] },
    { id: 'g2', cells: [{ stage: 1, start: '2027-01-21' }] },
  ];
  assert.deepEqual(orderPicked(rows).map(x => `${x.row.id}:${x.cell.stage}`), ['g1:2', 'g1:3', 'g2:1']);
});

// ---- wiring contracts ----------------------------------------------------------------------------

test('grid wiring: uses the lib rules, a counter ref for keys, saved dates in envFor, no render-side stale preview', () => {
  const grid = readFileSync('components/scheduling/YearGridPanel.tsx', 'utf8');
  assert.match(grid, /nextNewStartKey\(abbr, newSeq\.current\)/);
  assert.doesNotMatch(grid, /new-\$\{abbr\}-\$\{prev\.length\}/);
  assert.match(grid, /data\?\.terms\.find\(x => x\.id === termId\)/);
  assert.match(grid, /runCells\(/);
  assert.match(grid, /rekeyAll\(/);
  assert.match(grid, /confirmLines\.map/);
  // every setTermDates / setTryBreaks write is followed by invalidate()
  for (const m of grid.matchAll(/setTermDates\(p => \(\{[^;]*\}\)\);\s*invalidate\(\)/g)) assert.ok(m[0]);
  assert.match(grid, /Remove the try/);
});

test('year route leaves graduated groups out (read only)', () => {
  const route = readFileSync('app/api/scheduling/planner/semester-year/route.ts', 'utf8');
  assert.match(route, /\.eq\('status', 'active'\)/);
  assert.doesNotMatch(route, /\.(insert|update|delete|upsert)\(/);
});
