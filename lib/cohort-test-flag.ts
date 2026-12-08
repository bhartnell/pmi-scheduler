// "Test group" tick on the Cohorts page: when the tick is turned on or off for a group that has
// students, the page offers to carry the same flag to the group's students (students.is_test, the
// flag every real-data read filters on via notTest()). This is the pure part: which students would
// change. Nothing here touches the database.

export interface FlagStudent {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  is_test?: boolean | null;
}

export interface FlagPlan {
  /** Students whose flag differs from the new cohort flag; the only rows the update touches. */
  toChange: FlagStudent[];
  /** Students already matching the new flag; never written. */
  alreadyMatching: number;
}

export function planStudentFlagChange(students: FlagStudent[] | null | undefined, nextIsTest: boolean): FlagPlan {
  const list = students ?? [];
  const toChange = list.filter((s) => Boolean(s.is_test) !== nextIsTest);
  return { toChange, alreadyMatching: list.length - toChange.length };
}

export function studentDisplayName(s: FlagStudent): string {
  return `${s.first_name ?? ''} ${s.last_name ?? ''}`.trim() || s.id;
}
