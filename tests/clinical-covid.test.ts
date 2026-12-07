import { test } from 'node:test';
import assert from 'node:assert/strict';
import { covidDisplay, covidPrintValues, joinStudentPrintPages, joinSectionsWithHeader } from '../lib/clinical-covid.ts';

test('vaccine only: exemption is N/A', () => {
  const s = { covid_complete: true, covid_exemption: false };
  assert.deepEqual(covidDisplay(s), { vaccine: 'check', exemption: 'na', conflict: false });
  assert.deepEqual(covidPrintValues(s), { vaccine: true, exemption: 'N/A' });
});

test('exempt only: vaccine is N/A', () => {
  const s = { covid_complete: false, covid_exemption: true };
  assert.deepEqual(covidDisplay(s), { vaccine: 'na', exemption: 'check', conflict: false });
  assert.deepEqual(covidPrintValues(s), { vaccine: 'N/A', exemption: true });
});

test('both on file: both stay real, both print as they are', () => {
  const s = { covid_complete: true, covid_exemption: true };
  assert.deepEqual(covidDisplay(s), { vaccine: 'check', exemption: 'check', conflict: true });
  assert.deepEqual(covidPrintValues(s), { vaccine: true, exemption: true });
});

test('neither: both real checkboxes, print raw values', () => {
  const s = { covid_complete: false, covid_exemption: false };
  assert.deepEqual(covidDisplay(s), { vaccine: 'check', exemption: 'check', conflict: false });
  assert.deepEqual(covidPrintValues(s), { vaccine: false, exemption: false });
});

test('bulk print: one section per student, page break between, none before first', () => {
  const html = joinStudentPrintPages(['<p>A</p>', '<p>B</p>', '<p>C</p>']);
  assert.equal((html.match(/<p>/g) || []).length, 3);
  assert.equal((html.match(/page-break-before: always/g) || []).length, 2);
  assert.ok(!html.startsWith('<div style="page-break'));
  assert.equal(joinStudentPrintPages([]), '');
});

test('every page that starts a new page is preceded by the student name', () => {
  const header = '<div class="header">Jane Doe</div>';
  const html = joinSectionsWithHeader(header, ['<p>complio</p>', '<p>mce</p>']);
  assert.equal((html.match(/Jane Doe/g) || []).length, 2);
  const parts = html.split('page-break-before: always;');
  assert.equal(parts.length, 2);
  assert.ok(parts[1].replace('">', '').startsWith(header));
  assert.ok(html.startsWith(header));
  // single section: one header, no page break
  const one = joinSectionsWithHeader(header, ['<p>x</p>']);
  assert.equal((one.match(/Jane Doe/g) || []).length, 1);
  assert.ok(!one.includes('page-break'));
});
