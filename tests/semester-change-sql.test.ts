import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { buildChangePlan } from '../lib/semester-change-plan.ts';
import { shiftDate, firstOnOrAfter } from '../lib/semester-setup-plan.ts';

// Runs the real migration (supabase/migrations/20261217_change_semester_dates.sql) against a SCRATCH Postgres with stand-in
// tables (tests/fixtures/semester-change-stub.sql). Set PGTEST_URL to a throwaway database to run; skipped otherwise.
// It DROPS and recreates the public schema, so never point it at a real database.
const URL_ = process.env.PGTEST_URL;
const skip = !URL_ ? 'set PGTEST_URL to a scratch Postgres to run the function tests' : false;

function sql(q: string): string {
  return execFileSync('psql', [URL_!, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
}
function sqlFile(path: string) {
  execFileSync('psql', [URL_!, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', path], { encoding: 'utf8' });
}
const today = new Date().toISOString().slice(0, 10);
// A Tuesday-start semester well in the future: old = Tue/Wed, new = Mon/Tue (Group 17's shape).
const newMonday = firstOnOrAfter(shiftDate(today, 420), 1);
const oldTuesday = shiftDate(newMonday, 1);
const memorial = shiftDate(newMonday, 21); // a Monday in class week 4
const RANGES = [{ start_date: memorial, end_date: memorial, label: 'Memorial Day', kind: 'holiday' as const }];
const COHORT = '11111111-1111-1111-1111-111111111111';
const TERM = '22222222-2222-2222-2222-222222222222';
const SCHED = '33333333-3333-3333-3333-333333333333';

function reset(opts: { start?: string } = {}) {
  sql('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  sqlFile('tests/fixtures/semester-change-stub.sql');
  sqlFile('supabase/migrations/20261217_change_semester_dates.sql');
  const start = opts.start ?? oldTuesday;
  const old = buildChangePlan({ oldWeek1Days: [2, 3], newWeek1Days: [2, 3], firstDay: start, lastDay: shiftDate(start, 105), ranges: [] });
  const rows: string[] = [];
  const labs: string[] = [];
  for (const c of old.cells) {
    const lab = c.day_index === 2 ? `gen_random_uuid()` : 'NULL';
    rows.push(`('${c.date}', ${c.dow}, ${c.week}, ${c.day_index === 2 ? 'true' : 'false'}, 'EMS ${c.day_index}')`);
    if (c.day_index === 2) labs.push(`('${c.date}', ${c.week})`);
    void lab;
  }
  sql(`
    INSERT INTO cohorts(id, start_date) VALUES ('${COHORT}', '${start}');
    INSERT INTO pmi_program_schedules(id, semester_id, cohort_id, class_days) VALUES ('${SCHED}', '${TERM}', '${COHORT}', '{2,3}');
    INSERT INTO lab_days(date, cohort_id, semester, week_number, day_number, title) SELECT d::date, '${COHORT}', 1, w, 2, 'Lab W'||w FROM (VALUES ${labs.join(',')}) v(d, w);
    INSERT INTO lab_stations(lab_day_id) SELECT id FROM lab_days;
    INSERT INTO pmi_schedule_blocks(program_schedule_id, date, day_of_week, week_number, status, course_name, semester_id, linked_lab_day_id, recurring_group_id)
      SELECT '${SCHED}', v.d::date, v.dow, v.w, 'draft', v.n, '${TERM}', CASE WHEN v.lab THEN (SELECT id FROM lab_days l WHERE l.week_number = v.w) END, gen_random_uuid()
      FROM (VALUES ${rows.join(',')}) v(d, dow, w, lab, n);
    INSERT INTO cohort_semester_overrides(cohort_id, semester_id, start_date, end_date) VALUES ('${COHORT}', '${TERM}', '${start}', '${shiftDate(start, 105)}');
    INSERT INTO cohort_semester_stages(cohort_id, semester_id, stage_number, start_date, end_date) VALUES ('${COHORT}', '${TERM}', 1, '${start}', '${shiftDate(start, 105)}');
  `);
}
const plan = () => buildChangePlan({ oldWeek1Days: [2, 3], newWeek1Days: [1, 2], firstDay: newMonday, lastDay: shiftDate(newMonday, 105), ranges: RANGES, ownDates: true });
const call = (dry: boolean, p = plan()) =>
  JSON.parse(sql(`SELECT change_semester_dates('${COHORT}','${TERM}',1,'${JSON.stringify(p).replace(/'/g, "''")}'::jsonb,'test',${dry})`));
const counts = () => sql(`SELECT (SELECT count(*) FROM pmi_schedule_blocks), (SELECT count(*) FROM lab_days), (SELECT count(*) FROM lab_stations)`);

before(() => { if (!skip) reset(); });

test('dry run writes nothing and lists the Tue/Wed -> Mon/Tue moves', { skip }, () => {
  reset();
  const before = sql(`SELECT md5(string_agg(t::text, ',' ORDER BY id)) FROM pmi_schedule_blocks t`);
  const a = call(true);
  assert.equal(a.ok, true);
  assert.equal(a.dry_run, true);
  assert.deepEqual(a.refusals, []);
  assert.equal(sql(`SELECT md5(string_agg(t::text, ',' ORDER BY id)) FROM pmi_schedule_blocks t`), before);
  assert.equal(sql('SELECT count(*) FROM deleted_records_archive'), '0');
  assert.equal(a.counts['pmi_schedule_blocks:stays'] ?? 0, 0);
  const wk1 = a.changes.filter((c: { table: string; week: number }) => c.table === 'pmi_schedule_blocks' && c.week === 1);
  assert.equal(wk1.length, 2);
  const byOld = Object.fromEntries(wk1.map((c: { old_date: string; new_date: string }) => [c.old_date, c.new_date]));
  assert.equal(byOld[oldTuesday], newMonday); // day 1: Tue -> Mon
  assert.equal(byOld[shiftDate(oldTuesday, 1)], shiftDate(newMonday, 1)); // day 2: Wed -> Tue
});

test('real run moves in place, deletes nothing, keeps stations and links, saves rows', { skip }, () => {
  reset();
  const rowsBefore = counts();
  const a = call(false);
  assert.equal(a.ok, true);
  assert.ok(a.batch_id);
  assert.equal(counts(), rowsBefore); // nothing inserted or deleted
  // day 1 course sits on Mondays, day 2 on Tuesdays
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE course_name='EMS 1' AND day_of_week <> 1`), '0');
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE course_name='EMS 2' AND day_of_week <> 2`), '0');
  assert.equal(sql(`SELECT count(*) FROM lab_stations s JOIN lab_days l ON l.id = s.lab_day_id`), '15');
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE linked_lab_day_id IS NOT NULL`), '15');
  assert.equal(sql(`SELECT count(*) FROM lab_days l JOIN pmi_schedule_blocks b ON b.linked_lab_day_id = l.id WHERE b.date <> l.date`), '0');
  // the holiday Monday: the block is cancelled with a note, not deleted
  assert.equal(sql(`SELECT status FROM pmi_schedule_blocks WHERE date='${memorial}' AND course_name='EMS 1'`), 'cancelled');
  assert.match(sql(`SELECT content_notes FROM pmi_schedule_blocks WHERE date='${memorial}' AND course_name='EMS 1'`), /^not held: Memorial Day \(was draft\)$/);
  assert.equal(sql(`SELECT class_days::text FROM pmi_program_schedules`), '{1,2}');
  assert.equal(sql(`SELECT start_date FROM cohorts`), newMonday);
  assert.equal(sql(`SELECT start_date FROM cohort_semester_stages`), newMonday);
  assert.equal(sql(`SELECT start_date FROM cohort_semester_overrides`), newMonday);
  // a copy of every changed row is kept under the batch
  assert.equal(sql(`SELECT count(*) FROM deleted_records_archive WHERE batch_id='${a.batch_id}' AND table_name='pmi_schedule_blocks'`), '30');
  assert.equal(sql(`SELECT count(*) FROM deleted_records_archive WHERE batch_id='${a.batch_id}' AND table_name='lab_days'`), '15');
  // a second press from the same (stale) page is refused: the saved class days are no longer the ones it saw
  const again = call(false);
  assert.equal(again.ok, false);
  assert.match(again.refusals.join(' '), /not what this page showed/);
  assert.equal(counts(), rowsBefore);
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE course_name='EMS 2' AND day_of_week <> 2`), '0');
});

test('a lab day on a no-class day is archived, never deleted', { skip }, () => {
  reset();
  const p = buildChangePlan({ oldWeek1Days: [2, 3], newWeek1Days: [2, 3], firstDay: oldTuesday, lastDay: shiftDate(oldTuesday, 105),
    ranges: [{ start_date: shiftDate(oldTuesday, 22), end_date: shiftDate(oldTuesday, 22), label: 'Closed', kind: 'holiday' }] });
  const a = call(false, p);
  assert.equal(a.ok, true);
  assert.equal(sql(`SELECT count(*) FROM lab_days WHERE is_archived`), '1');
  assert.equal(sql(`SELECT count(*) FROM lab_days`), '15');
});

const refusal = (name: string, setup: string, pattern: RegExp, opts: { start?: string } = {}) =>
  test(`refuses: ${name}`, { skip }, () => {
    reset(opts);
    if (setup) sql(setup);
    const before = counts();
    const a = call(false);
    assert.equal(a.ok, false);
    assert.match(a.refusals.join(' | '), pattern);
    assert.equal(a.batch_id, null);
    assert.equal(counts(), before);
    assert.equal(sql('SELECT count(*) FROM deleted_records_archive'), '0');
    assert.equal(sql(`SELECT start_date FROM cohorts`), opts.start ?? oldTuesday); // nothing saved
  });

refusal('semester already started', '', /already started/, { start: shiftDate(today, -7) });
refusal('a class day is published', `UPDATE pmi_schedule_blocks SET status='published' WHERE id=(SELECT id FROM pmi_schedule_blocks LIMIT 1)`, /published/);
refusal('a Google Calendar mapping on a block', `INSERT INTO google_calendar_events(source_type, source_id) SELECT 'schedule_block', id::text FROM pmi_schedule_blocks LIMIT 1`, /Google Calendar/);
refusal('a Google Calendar mapping on a recurring group', `INSERT INTO google_calendar_events(source_type, source_id) SELECT 'schedule_block_series', recurring_group_id::text FROM pmi_schedule_blocks LIMIT 1`, /Google Calendar/);
refusal('a Google Calendar mapping on a lab day', `INSERT INTO google_calendar_events(source_type, source_id, lab_day_id) SELECT 'lab_day_event', id::text, id FROM lab_days LIMIT 1`, /Google Calendar/);
refusal('a shared calendar entry on a block', `INSERT INTO shared_calendar_events(block_id) SELECT id FROM pmi_schedule_blocks LIMIT 1`, /shared calendar/);
refusal('a sign-up on a lab day', `INSERT INTO student_lab_signups(lab_day_id) SELECT id FROM lab_days LIMIT 1`, /student_lab_signups/);
refusal('a timer state on a lab day', `INSERT INTO lab_timer_state(lab_day_id) SELECT id FROM lab_days LIMIT 1`, /lab_timer_state/);
refusal('a new lab date lands on another lab day', `INSERT INTO lab_days(date, cohort_id, semester, title) VALUES ('${shiftDate(newMonday, 1)}', '${COHORT}', 2, 'other')`, /already has a lab/);

test('a block with no week number, or off the pattern, stays where it is and is listed', { skip }, () => {
  reset();
  sql(`INSERT INTO pmi_schedule_blocks(program_schedule_id, date, day_of_week, week_number, status, course_name, semester_id)
       VALUES ('${SCHED}', '${shiftDate(oldTuesday, 3)}', 5, NULL, 'draft', 'Hospital orientation', '${TERM}'),
              ('${SCHED}', '${shiftDate(oldTuesday, 4)}', 6, 3, 'draft', 'Saturday one-off', '${TERM}')`);
  const a = call(false);
  assert.equal(a.ok, true);
  assert.equal(a.stays.length, 2);
  assert.equal(sql(`SELECT date FROM pmi_schedule_blocks WHERE course_name='Hospital orientation'`), shiftDate(oldTuesday, 3));
});

test('a held block restores to draft when its day is no longer a no-class day', { skip }, () => {
  reset();
  call(false); // Monday holiday block cancelled
  assert.equal(sql(`SELECT status FROM pmi_schedule_blocks WHERE date='${memorial}' AND course_name='EMS 1'`), 'cancelled');
  // back to the old days with no holiday: blocks move again; the held one is restored
  const back = buildChangePlan({ oldWeek1Days: [1, 2], newWeek1Days: [2, 3], firstDay: oldTuesday, lastDay: shiftDate(oldTuesday, 105), ranges: [] });
  // started check: the saved start is now in the future still, so allowed
  const a = call(false, back);
  assert.equal(a.ok, true, JSON.stringify(a.refusals));
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE status='cancelled'`), '0');
  assert.equal(sql(`SELECT count(*) FROM pmi_schedule_blocks WHERE content_notes IS NOT NULL`), '0');
});

test('a record-only semester saves dates and never touches blocks', { skip }, () => {
  reset();
  sql(`DELETE FROM pmi_schedule_blocks; DELETE FROM lab_stations; DELETE FROM lab_days; DELETE FROM pmi_program_schedules;`);
  const p = buildChangePlan({ oldWeek1Days: [], newWeek1Days: [], firstDay: newMonday, lastDay: shiftDate(newMonday, 4), ranges: [], recordOnly: true, ownDates: true });
  const a = call(false, p);
  assert.equal(a.ok, true, JSON.stringify(a.refusals));
  assert.equal(sql(`SELECT end_date FROM cohort_semester_stages`), shiftDate(newMonday, 4));
});

test('the migration carries a ROLLBACK block', () => {
  assert.match(readFileSync('supabase/migrations/20261217_change_semester_dates.sql', 'utf8'), /^-- ROLLBACK:/m);
});
