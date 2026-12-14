import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTemplate, differencesOf, groupByTerm, weekdayOfDate, type RanBlock, type TemplateLine } from '../lib/template-check.ts';

const L = (code: string, name: string, day: number, s: string, e: string, over: Partial<TemplateLine> = {}): TemplateLine => ({
  id: `${code}-${day}`, program_type: 'paramedic', semester_number: 3, course_code: code, course_name: name,
  duration_type: 'full', day_index: day, start_time: `${s}:00`, end_time: `${e}:00`, block_type: 'lecture', is_online: false, ...over,
});

function weekly(start: string, n: number, name: string, s: string, e: string, over: Partial<RanBlock> = {}): RanBlock[] {
  const out: RanBlock[] = [];
  const [y, m, d] = start.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + 7 * i));
    out.push({ course_name: name, title: name, block_type: 'lecture', date: dt.toISOString().slice(0, 10),
      start_time: `${s}:00`, end_time: `${e}:00`, is_recurring: true, status: 'published', ...over });
  }
  return out;
}

// Paramedic semester 3 template as it is live on 2026-12-14.
const S3: TemplateLine[] = [
  L('EMS 211', 'Advanced Medical', 1, '08:30', '09:45'),
  L('EMS 221', 'ALS Operations', 1, '09:45', '23:00'),
  L('HST 205', 'Nevada History', 1, '13:30', '15:30'),
  L('CLE 144', 'Medical Law & Ethics', 1, '00:00', '00:00', { is_online: true, block_type: 'class' }),
];

test('weekdayOfDate uses the date', () => {
  assert.equal(weekdayOfDate('2026-09-04'), 5);
  assert.equal(weekdayOfDate('2025-12-29'), 1);
});

test('Group 14 semester 3 (Fridays): times differ, HST 205 not run, lab missing', () => {
  const blocks = [
    ...weekly('2026-09-04', 12, 'EMS 211 Advanced Medical', '08:30', '10:00'),
    ...weekly('2026-09-04', 12, 'EMS 221 ALS Operations', '10:00', '11:30'),
    ...weekly('2026-09-04', 12, 'S3 Lab', '11:30', '13:00', { block_type: 'lab' }),
    { course_name: 'S3 OSCE / Internship Prep', title: null, block_type: 'exam', date: '2026-11-12', start_time: '08:00:00', end_time: '15:30:00', is_recurring: false, status: 'published' },
  ];
  const r = compareTemplate(S3, blocks);
  assert.equal(r.eligible, true);
  const d = differencesOf(r);
  const w = d.map(x => x.words).join('\n');
  assert.match(w, /EMS 211 Advanced Medical runs 08:30 to 09:45 on the template; last time it ran 08:30 to 10:00/);
  assert.match(w, /EMS 221 ALS Operations runs 09:45 to 23:00 on the template; last time it ran 10:00 to 11:30/);
  assert.match(w, /HST 205 Nevada History is on the template; last time it had no class days/);
  const lab = d.find(x => x.kind === 'missing_line');
  assert.ok(lab);
  assert.equal(lab!.update?.mode, 'insert');
  assert.equal((lab!.update as { row: { day_index: number } }).row.day_index, 1);
  assert.equal(r.oneOffs.length, 1);
  assert.equal(r.oneOffs[0].date, '2026-11-12');
  // online line is never compared
  assert.ok(!r.lines.some(x => x.course.startsWith('CLE 144')));
});

test('Group 13 semester 3 (Mondays): only EMS 221 end and the lab differ; HST 205 same', () => {
  const blocks = [
    ...weekly('2025-12-29', 15, 'EMS 211 Advanced Medical', '08:30', '09:45'),
    ...weekly('2025-12-29', 15, 'EMS 221 ALS Operations', '09:45', '11:00'),
    ...weekly('2025-12-29', 15, 'HST 205 Nevada History', '13:30', '15:30'),
    ...weekly('2026-01-12', 12, 'S3 Pm Lab', '11:00', '12:30', { block_type: 'lab' }),
  ];
  const d = differencesOf(compareTemplate(S3, blocks));
  assert.equal(d.length, 2);
  assert.ok(d.some(x => x.kind === 'time' && x.course.startsWith('EMS 221')));
  assert.ok(d.some(x => x.kind === 'missing_line'));
});

test('patch only carries the fields that differ and is one row', () => {
  const blocks = weekly('2025-12-29', 15, 'EMS 221 ALS Operations', '09:45', '11:00').concat(
    weekly('2025-12-29', 15, 'EMS 211 Advanced Medical', '08:30', '09:45'));
  const d = differencesOf(compareTemplate(S3, blocks)).find(x => x.kind === 'time')!;
  assert.equal(d.update?.mode, 'patch');
  assert.deepEqual((d.update as { patch: object }).patch, { start_time: '09:45:00', end_time: '11:00:00' });
});

test('cancelled days and one-off days are never the pattern', () => {
  const blocks = [
    ...weekly('2026-09-04', 12, 'EMS 211 Advanced Medical', '08:30', '09:45'),
    ...weekly('2026-09-04', 12, 'EMS 221 ALS Operations', '09:45', '23:00'),
    ...weekly('2026-09-04', 2, 'EMS 211 Advanced Medical', '08:00', '12:00', { status: 'cancelled' }),
    ...weekly('2026-10-01', 2, 'EMS 211 Advanced Medical', '08:00', '12:00'),
  ];
  const r = compareTemplate(S3.filter(t => t.course_code !== 'HST 205'), blocks);
  assert.equal(r.cancelledCount, 2);
  assert.equal(differencesOf(r).length, 0);
  assert.equal(r.oneOffs.length, 2);
});

test('same group, two usual times on one weekday: could not tell, no update offered', () => {
  const blocks = [
    ...weekly('2026-09-04', 6, 'EMS 211 Advanced Medical', '08:30', '09:45'),
    ...weekly('2026-10-16', 6, 'EMS 211 Advanced Medical', '09:00', '10:15'),
    ...weekly('2026-09-04', 12, 'EMS 221 ALS Operations', '09:45', '23:00'),
  ];
  const d = differencesOf(compareTemplate(S3.filter(t => t.course_code !== 'HST 205'), blocks));
  assert.equal(d.length, 1);
  assert.equal(d[0].status, 'could_not_tell');
  assert.equal(d[0].update, null);
});

test('day count mismatch is could_not_tell, not a guess', () => {
  const two = [L('EMS 172', 'Medical Emergencies', 1, '08:30', '10:00', { semester_number: 2 }), L('EMS 172', 'Medical Emergencies', 2, '08:30', '10:00', { semester_number: 2 }), L('EMS 192', 'Trauma', 1, '13:00', '14:30', { semester_number: 2 })];
  const blocks = [...weekly('2026-08-31', 12, 'EMS 172 Medical Emergencies', '08:30', '10:00'), ...weekly('2026-08-31', 12, 'EMS 192 Trauma', '13:00', '14:30')];
  const d = differencesOf(compareTemplate(two, blocks));
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'day_count');
  assert.equal(d[0].update, null);
});

test('Group 15 semester 2 style: identical to template says no differences', () => {
  const tpl = [L('EMS 172', 'Medical Emergencies', 1, '08:30', '10:00'), L('EMS 172', 'Medical Emergencies', 2, '08:30', '10:00'), L('EMS 192', 'Trauma', 1, '13:00', '14:30'), L('EMS 192', 'Trauma', 2, '13:00', '14:30')];
  const blocks = [
    ...weekly('2026-08-31', 12, 'EMS 172 Medical Emergencies', '08:30', '10:00'), ...weekly('2026-09-01', 12, 'EMS 172 Medical Emergencies', '08:30', '10:00'),
    ...weekly('2026-08-31', 12, 'EMS 192 Trauma', '13:00', '14:30'), ...weekly('2026-09-01', 11, 'EMS 192 Trauma', '13:00', '14:30'),
  ];
  const r = compareTemplate(tpl, blocks);
  assert.equal(r.eligible, true);
  assert.equal(differencesOf(r).length, 0);
});

test('a group that did not run this semester is not eligible', () => {
  const r = compareTemplate(S3, weekly('2026-05-11', 10, 'EMS 141 Patient Assessment & Diagnostics', '08:30', '10:30'));
  assert.equal(r.eligible, false);
  assert.equal(r.lines.length, 0);
});

// ---- Term scoping (review 12-14): a group's other semesters must never be offered as inserts ----
const T = (blocks: RanBlock[], term: string) => blocks.map(b => ({ ...b, term_id: term }));

// Group 15 shape: semester 1 set (Summer 2026) AND semester 2 set (Fall 2026).
const g15 = [
  ...T([
    ...weekly('2026-05-11', 14, 'EMS 141 Anatomy', '08:00', '10:00'),
    ...weekly('2026-05-11', 14, 'EMS 111 Intro', '10:00', '12:00'),
    ...weekly('2026-05-11', 14, 'MTH 142 Math', '13:00', '15:00'),
    ...weekly('2026-05-11', 14, 'S1 Lab', '15:00', '17:00', { block_type: 'lab' }),
  ], 'summer'),
  ...T([
    ...weekly('2026-08-31', 14, 'EMS 172 Cardiology', '08:00', '10:00'),
    ...weekly('2026-08-31', 14, 'EMS 152 Pharm', '10:00', '12:00'),
    ...weekly('2026-08-31', 14, 'Day 1 S2 Lab', '15:00', '17:00', { block_type: 'lab' }),
  ], 'fall'),
];
const S1L: TemplateLine[] = [
  L('EMS 141', 'Anatomy', 1, '08:00', '10:00', { semester_number: 1 }),
  L('EMS 111', 'Intro', 1, '10:00', '12:00', { semester_number: 1 }),
  L('MTH 142', 'Math', 1, '13:00', '15:00', { semester_number: 1 }),
];
const S2L: TemplateLine[] = [
  L('EMS 172', 'Cardiology', 1, '08:00', '10:00', { semester_number: 2 }),
  L('EMS 152', 'Pharm', 1, '10:00', '12:00', { semester_number: 2 }),
];

test('two-semester history: each term compared alone, no missing-line entries either way', () => {
  const byTerm = groupByTerm(g15);
  assert.equal(byTerm.size, 2);
  const s1 = compareTemplate(S1L, byTerm.get('summer')!);
  assert.equal(s1.eligible, true);
  assert.ok(!s1.lines.some(l => l.kind === 'missing_line' && /EMS 172|EMS 152|S2 Lab/.test(l.course)));
  const s2 = compareTemplate(S2L, byTerm.get('fall')!);
  assert.equal(s2.eligible, true);
  assert.ok(!s2.lines.some(l => l.kind === 'missing_line' && /EMS 141|EMS 111|MTH 142|S1 Lab/.test(l.course)));
});

test('the unscoped whole history WOULD offer the other semester (why the route must split by term)', () => {
  const s1 = compareTemplate(S1L, g15);
  assert.ok(s1.lines.some(l => l.kind === 'missing_line' && /EMS 172/.test(l.course)));
});

test('Group 14 three-semester history against semester 3 lines: only the real differences', () => {
  const g14 = [
    ...T([...weekly('2026-05-15', 14, 'EMS 141 Anatomy', '08:00', '10:00'), ...weekly('2026-05-15', 14, 'S1 Lab', '10:00', '12:00', { block_type: 'lab' })], 't1'),
    ...T([...weekly('2026-02-06', 14, 'EMS 172 Cardiology', '08:00', '10:00')], 't2'),
    ...T([
      ...weekly('2026-09-04', 12, 'EMS 211 Advanced Medical', '08:30', '10:00'),
      ...weekly('2026-09-04', 12, 'EMS 221 ALS Operations', '10:00', '11:30'),
      ...weekly('2026-09-04', 12, 'S3 Lab', '11:30', '13:00', { block_type: 'lab' }),
    ], 't3'),
  ];
  const r = compareTemplate(S3, groupByTerm(g14).get('t3')!);
  const d = differencesOf(r);
  assert.deepEqual(d.map(x => x.kind).sort(), ['missing_line', 'not_run', 'time', 'time']);
  assert.ok(!d.some(x => /EMS 141|EMS 172|S1 Lab/.test(x.course)));
});

test('inserted line sorts after the last existing line, and not-run words mention Online', () => {
  const lines = S3.map((l, i) => ({ ...l, sort_order: i + 1 }));
  const blocks = [
    ...weekly('2026-09-04', 12, 'EMS 211 Advanced Medical', '08:30', '09:45'),
    ...weekly('2026-09-04', 12, 'EMS 221 ALS Operations', '09:45', '23:00'),
    ...weekly('2026-09-04', 12, 'S3 Lab', '11:30', '13:00', { block_type: 'lab' }),
  ];
  const d = differencesOf(compareTemplate(lines, blocks));
  const ins = d.find(x => x.kind === 'missing_line')!.update as { row: { sort_order: number } };
  assert.equal(ins.row.sort_order, 5);
  assert.match(d.find(x => x.kind === 'not_run')!.words, /tick Online on the Templates page/);
});
