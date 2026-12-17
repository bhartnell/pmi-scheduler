/**
 * "How to set up a year": the guide at the top of the Year tab.
 *
 * Pure words and counts only. The panel hands in what it already knows (read from live data);
 * nothing here reads or writes the database. Each step says whether it is done, and where on the
 * page to look. Last updated: 2026-12-17.
 */

export interface YearGuideInput {
  /** Terms that exist (saved). */
  termCount: number;
  /** Terms whose typed dates are not saved yet. */
  unsavedTermCount: number;
  /** Terms the timelines need that do not exist yet. */
  missingTermCount: number;
  /** Terms flagged (overlap, not 15 weeks, gap) that are not calm. */
  termProblemCount: number;
  /** Semesters that cross late December with no winter break saved. */
  winterMissingCount: number;
  /** Groups with no recorded semester and no semester/first day typed yet. */
  groupsNeedingSemester: number;
  /** New starts added in the grid. */
  newStartCount: number;
  /** New starts still missing a first day. */
  newStartsWithoutFirstDay: number;
  /** Semesters ticked. */
  tickedCount: number;
  /** Semesters laid out beyond the recorded ones (worked out or typed). */
  laidOutCount: number;
  /** Ticked semesters with a look-twice reason (assumed class days, untouched from-week-2 day, nobody set to teach). */
  lookTwiceCount: number;
  /** Preview has been read for the current ticks and has no problems. */
  previewClean: boolean;
  /** Preview was read for the current ticks. */
  previewRead: boolean;
  /** Create is locked (words say why), or null when open. */
  createLocked: boolean;
  /** Every ticked semester was created in this view. */
  createdAll: boolean;
}

export type GuideState = 'done' | 'todo' | 'needs-you';

export interface GuideStep {
  id: string;
  n: number;
  title: string;
  state: GuideState;
  /** One plain line: what it means right now. */
  now: string;
  /** What to do, in words (always shown, so the guide works a year from now). */
  how: string;
  /** Element id on the page to jump to. */
  anchor: string;
}

export const GUIDE_ANCHORS = {
  terms: 'year-guide-terms',
  /** Special: the page jumps to the first winter warning (data-year-winter), else the grid. */
  breaks: 'year-guide-breaks',
  groups: 'year-guide-grid',
  newStarts: 'year-guide-new-starts',
  look: 'year-guide-grid',
  preview: 'year-guide-preview',
  create: 'year-guide-preview',
  after: 'year-guide-after',
} as const;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function guideSteps(i: YearGuideInput): GuideStep[] {
  const steps: GuideStep[] = [];

  // 1. Terms
  const termTodo = i.missingTermCount + i.unsavedTermCount + i.termProblemCount;
  steps.push({
    id: 'terms',
    n: 1,
    title: 'Check the terms for the year',
    state: i.termCount === 0 ? 'needs-you' : termTodo > 0 ? 'needs-you' : 'done',
    now:
      i.termCount === 0
        ? 'No term exists yet. Make the terms first.'
        : termTodo === 0
          ? `${plural(i.termCount, 'term', 'terms')} saved, none flagged.`
          : [
              i.missingTermCount > 0 ? `${plural(i.missingTermCount, 'term', 'terms')} the timelines need ${i.missingTermCount === 1 ? 'is' : 'are'} not made yet` : '',
              i.unsavedTermCount > 0 ? `${plural(i.unsavedTermCount, 'term has', 'terms have')} typed dates not saved` : '',
              i.termProblemCount > 0 ? `${plural(i.termProblemCount, 'term is', 'terms are')} flagged (overlap or not 15 class weeks)` : '',
            ].filter(Boolean).join('; ') + '.',
    how: 'Every semester is 15 class weeks, with the weeks-off setting between terms. Fix a term in its column header and press Save term dates, or press Make this term for a missing one. A term the timeline needs is offered under the grid.',
    anchor: GUIDE_ANCHORS.terms,
  });

  // 2. Breaks: Done only when something is laid out and none of it crosses a December without a saved break.
  steps.push({
    id: 'breaks',
    n: 2,
    title: 'Check the breaks',
    state: i.winterMissingCount > 0 ? 'needs-you' : i.laidOutCount > 0 ? 'done' : 'todo',
    now:
      i.winterMissingCount > 0
        ? `${plural(i.winterMissingCount, 'semester crosses', 'semesters cross')} late December with no winter break saved.`
        : i.laidOutCount > 0
          ? 'Every December the timelines cross has a winter break saved.'
          : 'Checked again once groups are entered in steps 3 and 4.',
    how: 'Breaks are skipped when class days are counted; a holiday costs only its day. A missing winter break shows in the semester that crosses it, with Save this break.',
    anchor: GUIDE_ANCHORS.breaks,
  });

  // 3. Groups with no semester recorded
  steps.push({
    id: 'groups',
    n: 3,
    title: 'Say which semester each group goes into',
    state: i.groupsNeedingSemester === 0 ? 'done' : 'needs-you',
    now:
      i.groupsNeedingSemester === 0
        ? 'Every group has a semester recorded or entered.'
        : `${plural(i.groupsNeedingSemester, 'group has', 'groups have')} no semester recorded. Pick its semester and first day in the Group column.`,
    how: 'Nothing is guessed. A group with no recorded semester shows a semester box and a first-day box; fill both. The semester number then follows the recorded dates by itself.',
    anchor: GUIDE_ANCHORS.groups,
  });

  // 4. New groups
  steps.push({
    id: 'new-starts',
    n: 4,
    title: 'Add the new groups that start this year',
    state: i.newStartsWithoutFirstDay > 0 ? 'needs-you' : i.newStartCount > 0 ? 'done' : 'todo',
    now:
      i.newStartCount === 0
        ? 'No new group added. Skip this step if no group starts this year.'
        : i.newStartsWithoutFirstDay > 0
          ? `${plural(i.newStartsWithoutFirstDay, 'new group needs', 'new groups need')} a first day.`
          : `${plural(i.newStartCount, 'new group', 'new groups')} added with a first day.`,
    how: 'Use + Paramedic start, + EMT start or + AEMT start under the grid. Give the first day and the class days. The group is made only when you press Create, with its first semester.',
    anchor: GUIDE_ANCHORS.newStarts,
  });

  // 5. Look at every semester: the screen cannot know a person looked, so this is never Done.
  steps.push({
    id: 'look',
    n: 5,
    title: 'Look at every semester',
    state: i.tickedCount > 0 && i.lookTwiceCount > 0 ? 'needs-you' : 'todo',
    now:
      i.tickedCount === 0
        ? 'Nothing is ticked yet.'
        : `${plural(i.tickedCount, 'semester', 'semesters')} ticked. Look at each one before Preview.` +
          (i.lookTwiceCount > 0 ? ` ${plural(i.lookTwiceCount, 'needs', 'need')} a second look (assumed class days, an untouched from-week-2 day, or nobody set to teach a course).` : ''),
    how: 'In each ticked cell check the first and last class day, the week count, the gap before it, who teaches (Edit who teaches, Use last time) and the labs box. Paramedic semester 3 has a from-week-2 day. A later semester follows an earlier one you change, unless you typed it. Check the template before Create, under the grid.',
    anchor: GUIDE_ANCHORS.look,
  });

  // 6. Preview
  steps.push({
    id: 'preview',
    n: 6,
    title: 'Press Preview',
    state: !i.previewRead ? 'todo' : i.previewClean ? 'done' : 'needs-you',
    now: !i.previewRead ? 'Not read yet for what is ticked now.' : i.previewClean ? 'Read, with no problems.' : 'Read, and a semester has a problem. Untick it or fix it, then Preview again.',
    how: 'Preview writes nothing. Any change you make afterwards clears it, so press it again. Create stays locked until a Preview with no problems.',
    anchor: GUIDE_ANCHORS.preview,
  });

  // 7. Create
  steps.push({
    id: 'create',
    n: 7,
    title: 'Read the confirm list, then Create',
    state: i.createdAll ? 'done' : i.previewClean && !i.createLocked ? 'todo' : 'todo',
    now: i.createdAll
      ? 'Created.'
      : !i.previewClean
        ? 'Locked until Preview is read with no problems.'
        : i.createLocked
          ? 'Locked: the reason is written next to the button.'
          : 'Ready. Press Create the ticked semesters, read the list, then Yes, create them.',
    how: 'Create adds only new class days (and lab days where ticked) and semester records; nothing is deleted. Pressing it again is safe: a finished step is never repeated. A semester that fails stops that group\'s later semesters; other groups still run.',
    anchor: GUIDE_ANCHORS.create,
  });

  // 8. After
  steps.push({
    id: 'after',
    n: 8,
    title: 'After Create: check what was written',
    state: i.createdAll ? 'needs-you' : 'todo',
    now: i.createdAll ? 'Read "What was written" under the button, then look at the calendar and planner.' : 'Comes after Create.',
    how: 'The line list under Create says what was written for each semester. Then open the Scheduling planner and the calendar for a group and check its class days and labs.',
    anchor: GUIDE_ANCHORS.after,
  });

  return steps;
}

/** The one-term tab's note after the Year tab changed a term. */
export function replacedWords(hadTypedUnsaved: boolean): string {
  return hadTypedUnsaved
    ? 'Dates you typed here and had not saved were replaced by the saved dates, because the Year tab changed a term.'
    : 'The dates here were updated because the Year tab changed a term.';
}

export const GUIDE_DOC_PATH = 'docs/HOW_TO_SET_UP_A_YEAR.md';
