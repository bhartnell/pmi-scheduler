/**
 * "How to set up a year": the full instructions, in ONE place.
 *
 * The Year tab shows these inside the app (a foldable "Full instructions" section), and
 * docs/HOW_TO_SET_UP_A_YEAR.md is generated from the same text (tests/year-guide.test.ts fails
 * when the two differ), so the screen and the written page cannot drift apart.
 * Plain text only; no database access. Last updated: 2026-12-17.
 */

export interface HowToStep { n: number; title: string; text: string }
export interface HowTo {
  title: string;
  updated: string;
  where: string;
  intro: string[];
  rulesTitle: string;
  rules: string[];
  stepsTitle: string;
  steps: HowToStep[];
  reload: string;
  waitingTitle: string;
  waiting: string;
  exampleTitle: string;
  example: string[];
  exampleNote: string;
}

export const HOW_TO: HowTo = {
  title: 'How to set up a year',
  updated: 'Last updated: 2026-12-17 (Set up a year 6/6)',
  where: 'Screen: Admin > Set up a year (/admin/semester-setup), the Year tab.',
  intro: [
    'The steps are also on the screen under "How to set up a year"; each step shows Done / Needs you / To do from live data.',
    'Use the One term / corrections tab only to fix a single term. A normal year is done on the Year tab.',
    'Nothing is written until you press Create. Preview writes nothing.',
  ],
  rulesTitle: 'The rules the screen uses',
  rules: [
    'Every semester is 15 class weeks.',
    'The weeks-off setting sits between semesters (saved with its own Save).',
    'Breaks are skipped when class days are counted. A holiday costs only its day.',
    'A later semester goes in the first term after the one before it, by term order.',
    'A semester with no on-ground classes writes only its record.',
    'The semester number follows the recorded dates by itself (a daily job; it never moves a group down).',
    'Dates marked estimate are worked out, not recorded. Nothing is guessed: a group with no recorded semester asks you for its semester and first day.',
    'A later semester you did not type follows an earlier one you change ("follows semester N"). A semester you typed is never moved.',
  ],
  stepsTitle: 'Steps, in order',
  steps: [
    { n: 1, title: 'Check the terms for the year.', text: "Each term is 15 class weeks plus the weeks-off setting between terms. Fix a term's dates in its column header and press Save term dates. If the timelines need a term that does not exist, press Make this term (it adds one new term; a taken name is refused). Typed term dates that are not saved lock Preview and Create; Put the saved dates back undoes them. A term's own length hint and the suggestion under the next term each offer Use or Keep my dates." },
    { n: 2, title: 'Check the breaks.', text: 'Every semester that crosses late December needs a winter break saved. The semester says so and offers Save this break (or Try it in this view, which saves nothing and locks Create until you save it). This step reads To do until at least one semester is laid out, because there is nothing to check before that.' },
    { n: 3, title: 'Say which semester each group goes into.', text: "A group with no semester recorded shows a semester box and a first-day box. Fill both. The screen warns (\"Look twice\") when the answer does not match the group's last term with class days." },
    { n: 4, title: 'Add the new groups that start this year.', text: 'Use + Paramedic start, + EMT start or + AEMT start. Give the first day and class days. The group is made only when you press Create, with its first semester. A paramedic start is laid out through semester 4.' },
    { n: 5, title: 'Look at every semester.', text: 'The screen cannot know that a person looked, so this step never says Done. In each ticked cell check: first and last class day, class weeks, the gap before it, who teaches (Edit who teaches, Use last time), the labs box, and for paramedic semester 3 the from-week-2 class day. The step says Needs you when a ticked semester has a look-twice reason (class days assumed, a from-week-2 day not touched, nobody set to teach a course). An overlap with the group\'s previous semester locks Create until a date is fixed. Under the grid, Check the template before Create compares each course template with what the last group to run that semester had; it changes nothing unless you press an Update the template button.' },
    { n: 6, title: 'Press Preview.', text: 'One Preview covers every ticked semester. Any later change clears it; press it again. Create stays locked until a Preview with no problems.' },
    { n: 7, title: 'Read the confirm list, then Create.', text: "Press Create the ticked semesters, read the list, then Yes, create them. Only new class days (and lab days where ticked) and semester records are added; nothing is deleted. Pressing Create again is safe. A semester that fails stops that group's later semesters; other groups still run." },
    { n: 8, title: 'After Create.', text: 'Read What was written under the button. Then open the scheduling planner and the calendar for each group and check its class days and labs.' },
  ],
  reload: 'If the page is reloaded, what you typed comes back (this tab\'s session only) with a note and Start over. Press Preview again before Create.',
  waitingTitle: 'Waiting controls',
  waiting: 'A control that waits on the network says so on itself and cannot be pressed twice: the three + start buttons ("Reading the group numbers..."), Save term dates ("Saving..."), Make this term ("Making the term..."), Save this break ("Saving..."), Preview ("Reading..."), Create ("Creating..."), Check the template ("Checking...").',
  exampleTitle: 'Worked example (2026-27)',
  example: [
    'Group 14 into semester 4, first class day 1/21/2027.',
    'Group 15 semester 4, Apr 26 to Aug 3, 2027.',
    'Group 16 starts Thu/Fri 1/21/2027 and is laid out through all four semesters.',
    'A new Mon/Tue start in Summer 2027 (a paramedic start with Monday and Tuesday ticked as class days).',
    'Winter break: save one for December 2027 before Create (the semester that crosses it will say so).',
  ],
  exampleNote: "Use these only as a pattern; next year's dates and groups will differ.",
};

/** The text of docs/HOW_TO_SET_UP_A_YEAR.md, made from HOW_TO. */
export function howToMarkdown(h: HowTo = HOW_TO): string {
  const out: string[] = [
    `# ${h.title}`, '', h.updated, '', h.where, ...h.intro.flatMap(p => ['', p]), '',
    `## ${h.rulesTitle}`, '', ...h.rules.map(r => `- ${r}`), '',
    `## ${h.stepsTitle}`, '', ...h.steps.map(s => `${s.n}. ${s.title} ${s.text}`), '',
    h.reload, '',
    `## ${h.waitingTitle}`, '', h.waiting, '',
    `## ${h.exampleTitle}`, '', ...h.example.map(r => `- ${r}`), '',
    h.exampleNote, '',
  ];
  return out.join('\n');
}
