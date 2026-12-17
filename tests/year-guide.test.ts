import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { guideSteps, replacedWords, GUIDE_DOC_PATH, type YearGuideInput } from '../lib/year-guide.ts';
import { HOW_TO, howToMarkdown } from '../lib/year-guide-instructions.ts';

const base: YearGuideInput = {
  termCount: 6, unsavedTermCount: 0, missingTermCount: 0, termProblemCount: 0, winterMissingCount: 0,
  groupsNeedingSemester: 0, newStartCount: 0, newStartsWithoutFirstDay: 0, tickedCount: 0, laidOutCount: 3, lookTwiceCount: 0,
  previewRead: false, previewClean: false, createLocked: false, createdAll: false,
};
const byId = (i: YearGuideInput) => Object.fromEntries(guideSteps(i).map(s => [s.id, s]));

test('eight steps, in the order the work is done', () => {
  assert.deepEqual(guideSteps(base).map(s => s.id), ['terms', 'breaks', 'groups', 'new-starts', 'look', 'preview', 'create', 'after']);
  assert.deepEqual(guideSteps(base).map(s => s.n), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('terms step reads live counts', () => {
  assert.equal(byId(base).terms.state, 'done');
  assert.equal(byId({ ...base, termCount: 0 }).terms.state, 'needs-you');
  const s = byId({ ...base, missingTermCount: 2, unsavedTermCount: 1 }).terms;
  assert.equal(s.state, 'needs-you');
  assert.match(s.now, /2 terms the timelines need are not made yet/);
  assert.match(s.now, /1 term has typed dates not saved/);
});

test('breaks, groups, new starts', () => {
  assert.equal(byId(base).breaks.state, 'done');
  assert.equal(byId({ ...base, winterMissingCount: 1 }).breaks.state, 'needs-you');
  assert.match(byId({ ...base, winterMissingCount: 1 }).breaks.now, /1 semester crosses late December/);
  assert.equal(byId({ ...base, groupsNeedingSemester: 3 }).groups.state, 'needs-you');
  assert.equal(byId(base)['new-starts'].state, 'todo');
  assert.equal(byId({ ...base, newStartCount: 1, newStartsWithoutFirstDay: 1 })['new-starts'].state, 'needs-you');
  assert.equal(byId({ ...base, newStartCount: 1 })['new-starts'].state, 'done');
});

test('preview and create follow what was read', () => {
  assert.equal(byId(base).preview.state, 'todo');
  assert.equal(byId({ ...base, tickedCount: 2, previewRead: true, previewClean: true }).preview.state, 'done');
  assert.equal(byId({ ...base, tickedCount: 2, previewRead: true, previewClean: false }).preview.state, 'needs-you');
  assert.match(byId(base).create.now, /Locked until Preview/);
  assert.match(byId({ ...base, previewClean: true, previewRead: true, createLocked: true }).create.now, /reason is written next to the button/);
  assert.equal(byId({ ...base, createdAll: true }).create.state, 'done');
  assert.equal(byId({ ...base, createdAll: true }).after.state, 'needs-you');
});

test('every step has words for what to do and a place to jump to', () => {
  for (const s of guideSteps(base)) { assert.ok(s.how.length > 20); assert.ok(s.anchor.startsWith('year-guide-')); }
  assert.equal(GUIDE_DOC_PATH, 'docs/HOW_TO_SET_UP_A_YEAR.md');
});

test('replaced wording differs when nothing was typed', () => {
  assert.match(replacedWords(true), /Dates you typed here and had not saved were replaced/);
  assert.equal(replacedWords(false), 'The dates here were updated because the Year tab changed a term.');
});

test('step 2 is To do, not Done, while no semester is laid out', () => {
  const s = byId({ ...base, laidOutCount: 0 }).breaks;
  assert.equal(s.state, 'todo');
  assert.match(s.now, /Checked again once groups are entered in steps 3 and 4/);
  assert.doesNotMatch(s.now, /Every December/);
  assert.equal(byId({ ...base, laidOutCount: 0, winterMissingCount: 1 }).breaks.state, 'needs-you');
  assert.equal(byId({ ...base, laidOutCount: 2 }).breaks.state, 'done');
});

test('step 5 is never Done; Needs you only with a look-twice reason', () => {
  assert.equal(byId(base).look.state, 'todo');
  const t = byId({ ...base, tickedCount: 4 }).look;
  assert.equal(t.state, 'todo');
  assert.match(t.now, /4 semesters ticked\. Look at each one before Preview/);
  const n = byId({ ...base, tickedCount: 4, lookTwiceCount: 2 }).look;
  assert.equal(n.state, 'needs-you');
  assert.match(n.now, /2 need a second look/);
  for (const k of [0, 1, 5]) for (const l of [0, 1]) assert.notEqual(byId({ ...base, tickedCount: k, lookTwiceCount: l }).look.state, 'done');
});

test('full instructions come from one source: the repo page equals what the screen shows', () => {
  assert.equal(readFileSync(new URL('../docs/HOW_TO_SET_UP_A_YEAR.md', import.meta.url), 'utf8'), howToMarkdown());
  assert.equal(HOW_TO.steps.length, 8);
  assert.deepEqual(HOW_TO.steps.map(s => s.n), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('the guide has no link that leaves the site', () => {
  const panel = readFileSync(new URL('../components/scheduling/YearGridPanel.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(panel, /github\.com/);
  assert.equal((panel.match(/id="year-guide-breaks"/g) ?? []).length, 0);
  assert.equal((panel.match(/data-year-winter/g) ?? []).length >= 2, true);
});
