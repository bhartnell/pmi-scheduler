import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guideSteps, replacedWords, GUIDE_DOC_PATH, type YearGuideInput } from '../lib/year-guide.ts';

const base: YearGuideInput = {
  termCount: 6, unsavedTermCount: 0, missingTermCount: 0, termProblemCount: 0, winterMissingCount: 0,
  groupsNeedingSemester: 0, newStartCount: 0, newStartsWithoutFirstDay: 0, tickedCount: 0,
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
