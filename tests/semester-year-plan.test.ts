import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGroupYear, winterFlag, missingTermOffers, suggestedTermName, nextTermInOrder, termForTypedStart, termFlags, type YearTerm } from '../lib/semester-year-plan.ts';

// Terms as the site holds them (three a year). Spring 2028 is deliberately not made.
const terms: YearTerm[] = [
  { id: 'spring27', name: 'Spring 2027', start_date: '2026-12-21', end_date: '2027-04-30' },
  { id: 'summer27', name: 'Summer 2027', start_date: '2027-05-03', end_date: '2027-08-27' },
  { id: 'fall27', name: 'Fall 2027', start_date: '2027-08-30', end_date: '2027-12-17' },
];
const THU_FRI = [4, 5];
const MON_TUE = [1, 2];
const base = { terms, weeksOff: 1, termsWithClassDays: new Set<string>(), hasOnGround: () => true };
const shape = (cells: ReturnType<typeof projectGroupYear>) => cells.map(c => [c.stage, c.start, c.end, c.termId, c.state]);

test('Group 16 (Thu/Fri, semester 1 from 2027-01-21): 2, 3 in order, 4 in a term not made yet', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g16', weekdays: THU_FRI, recorded: [],
    entered: { stage_number: 1, start_date: '2027-01-21' },
  });
  assert.deepEqual(shape(cells).slice(1, 3), [
    [2, '2027-05-13', '2027-08-20', 'summer27', 'will_create'],
    [3, '2027-09-02', '2027-12-10', 'fall27', 'will_create'],
  ]);
  assert.equal(cells.length, 4);
  assert.equal(cells[3].stage, 4);
  assert.equal(cells[3].termId, null);
  assert.equal(cells[3].state, 'term_missing');
  assert.ok(cells[3].start > '2027-12-10' && cells[3].start < '2028-03-01'); // Spring 2028, an estimate
  assert.ok(cells[3].isEstimate);
});

test('Group 15 (Mon/Tue): semester 4 goes in Summer 2027 only, 2027-04-26 to 2027-08-03, no on-ground classes', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g15', weekdays: MON_TUE,
    recorded: [{ semester_id: 'spring27', stage_number: 3, start_date: '2026-12-21', end_date: '2027-04-13' }],
    termsWithClassDays: new Set(['spring27']),
    hasOnGround: n => n < 4,
  });
  assert.equal(cells.length, 2);
  assert.deepEqual(shape(cells)[0], [3, '2026-12-21', '2027-04-13', 'spring27', 'already']);
  assert.deepEqual(shape(cells)[1], [4, '2027-04-26', '2027-08-03', 'summer27', 'no_on_ground']);
  assert.ok(!cells.some(c => c.termId === 'fall27'));
});

test('Group 14 (Thu/Fri, entered by the person, no stage rows): semester 4 2027-01-21 to 2027-04-30, no on-ground classes', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g14', weekdays: THU_FRI, recorded: [],
    entered: { stage_number: 4, start_date: '2027-01-21' },
    hasOnGround: n => n < 4,
  });
  assert.equal(cells.length, 1);
  assert.deepEqual(shape(cells)[0], [4, '2027-01-21', '2027-04-30', 'spring27', 'no_on_ground']);
  assert.equal(cells[0].source, 'entered');
});

test('Group 17 (Mon/Tue): semester 1 2027-05-10 to 2027-08-17, semester 2 2027-08-30 to 2027-12-07', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g17', weekdays: MON_TUE, recorded: [],
    entered: { stage_number: 1, start_date: '2027-05-10' },
  });
  assert.deepEqual(shape(cells).slice(0, 2), [
    [1, '2027-05-10', '2027-08-17', 'summer27', 'will_create'],
    [2, '2027-08-30', '2027-12-07', 'fall27', 'will_create'],
  ]);
});

test('a term the group already has class days in reads Already on the calendar', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g17', weekdays: MON_TUE, recorded: [],
    entered: { stage_number: 1, start_date: '2027-05-10' }, termsWithClassDays: new Set(['summer27']),
  });
  assert.equal(cells[0].state, 'already');
});

test('a break entered inside a semester pushes its end out by the weeks it empties', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g17', weekdays: MON_TUE, recorded: [],
    entered: { stage_number: 1, start_date: '2027-05-10' }, maxStage: 1,
    ranges: [{ start_date: '2027-06-28', end_date: '2027-07-04', label: 'Summer break', kind: 'break' }],
  });
  assert.equal(cells[0].end, '2027-08-24'); // one week later than 2027-08-17
  assert.equal(cells[0].classWeeks, 15);
});

test('a holiday only costs its day: the end does not move', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g17', weekdays: MON_TUE, recorded: [],
    entered: { stage_number: 1, start_date: '2027-05-10' }, maxStage: 1,
    ranges: [{ start_date: '2027-05-31', end_date: '2027-05-31', label: 'Memorial Day', kind: 'holiday' }],
  });
  assert.equal(cells[0].end, '2027-08-17');
});

test('winter flag: crossing late December with no break entered is flagged, last winter offered', () => {
  const lastWinter = { start_date: '2026-12-14', end_date: '2026-12-20', label: 'Winter break', kind: 'break' as const };
  const f = winterFlag('2027-09-02', '2027-12-30', [lastWinter]);
  assert.equal(f?.year, 2027);
  assert.deepEqual(f?.suggestion, { start_date: '2027-12-14', end_date: '2027-12-20', label: 'Winter break' });
});

test('winter flag: nothing when a break is entered for that winter, or the semester stops before it', () => {
  assert.equal(winterFlag('2027-09-02', '2027-12-30', [{ start_date: '2027-12-20', end_date: '2028-01-02', label: 'Winter', kind: 'break' }]), null);
  assert.equal(winterFlag('2027-09-02', '2027-12-10', []), null);
  // a holiday on Christmas is not a break
  assert.ok(winterFlag('2027-09-02', '2027-12-30', [{ start_date: '2027-12-25', end_date: '2027-12-25', label: 'Christmas', kind: 'holiday' }]));
});

test('winter flag with no earlier break on file offers nothing, still flags', () => {
  const f = winterFlag('2027-09-02', '2027-12-30', []);
  assert.ok(f);
  assert.equal(f?.suggestion, null);
});

test('missing terms: one editable offer, named for its season, covering every cell that needs it', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g16', weekdays: THU_FRI, recorded: [],
    entered: { stage_number: 1, start_date: '2027-01-21' },
  });
  const offers = missingTermOffers([{ cohortId: 'g16', cells }]);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].name, suggestedTermName(cells[3].start));
  assert.equal(offers[0].start_date, cells[3].start);
  assert.equal(offers[0].end_date, cells[3].end);
  assert.deepEqual(offers[0].needed_by, [{ cohortId: 'g16', stage: 4 }]);
});

test('no weekdays gives nothing', () => {
  assert.deepEqual(projectGroupYear({ ...base, cohortId: 'x', weekdays: [], recorded: [], entered: { stage_number: 1, start_date: '2027-01-21' } }), []);
});

// The placeholder terms really on file (Summer 2027 and Fall 2027 overlap) must not break term choice.
const placeholders: YearTerm[] = [
  { id: 'spring27', name: 'Spring 2027', start_date: '2026-12-21', end_date: '2027-04-30' },
  { id: 'summer27', name: 'Summer 2027', start_date: '2027-05-01', end_date: '2027-08-31' },
  { id: 'fall27', name: 'Fall 2027', start_date: '2027-08-01', end_date: '2027-12-31' },
];

test('placeholder terms: Group 16 semester 3 goes in Fall 2027 by term ORDER, never "term not made yet"', () => {
  const cells = projectGroupYear({
    cohortId: 'g16', weekdays: THU_FRI, terms: placeholders, weeksOff: 1,
    termsWithClassDays: new Set<string>(), hasOnGround: () => true,
    recorded: [],
    entered: { stage_number: 1, start_date: '2027-01-21' },
  });
  assert.deepEqual(cells.slice(0, 3).map(c => [c.stage, c.termId]), [[1, 'spring27'], [2, 'summer27'], [3, 'fall27']]);
  assert.equal(cells[2].state, 'will_create');
  // Semester 4 lands after the last term; the offer never reuses a name that is taken (the route would refuse it).
  const offers = missingTermOffers([{ cohortId: 'g16', cells }], new Set(placeholders.map(t => t.name)));
  assert.deepEqual(offers.map(o => o.name), ['Spring 2028']);
});

test('nextTermInOrder: by order after the previous semester\'s term; by date only when that term is unknown', () => {
  assert.equal(nextTermInOrder(placeholders, 'summer27', '2027-08-20')?.id, 'fall27');
  assert.equal(nextTermInOrder(placeholders, 'fall27', '2027-12-10'), null);
  assert.equal(nextTermInOrder(placeholders, null, '2027-04-13')?.id, 'summer27');
});

test('termForTypedStart: the term holding the day, else the nearest by start', () => {
  assert.equal(termForTypedStart(placeholders, '2027-01-21')?.id, 'spring27');
  assert.equal(termForTypedStart(placeholders, '2028-01-10')?.id, 'fall27');
});

test('termFlags: overlapping placeholder terms are said in words; a cell outside its term is flagged', () => {
  const flags = termFlags(placeholders, [{ termId: 'summer27', start: '2027-05-13', end: '2027-08-20' }]);
  assert.ok(flags.some(f => f.kind === 'overlap' && f.termId === 'summer27'));
  assert.ok(flags.some(f => f.kind === 'overlap' && f.termId === 'fall27'));
  const outside = termFlags(terms, [{ termId: 'summer27', start: '2027-05-13', end: '2027-09-03' }]);
  assert.ok(outside.some(f => f.kind === 'cells_outside' && f.termId === 'summer27'));
  assert.deepEqual(termFlags(terms, [{ termId: 'summer27', start: '2027-05-13', end: '2027-08-20' }]), []);
});

test('a recorded cell shows its stored class weeks, not a constant', () => {
  const cells = projectGroupYear({
    ...base, cohortId: 'g', weekdays: THU_FRI,
    recorded: [{ semester_id: 'spring27', stage_number: 2, start_date: '2027-01-21', end_date: '2027-04-30', class_weeks: 13 }],
    maxStage: 2,
  });
  assert.equal(cells[0].classWeeks, 13);
});
