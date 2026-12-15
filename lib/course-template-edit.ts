/**
 * Pure helpers for the Course templates editor (/academics/planner/templates).
 *
 * Rule (Ben, 2026-12-15): a course's instructor belongs to the COURSE, not to
 * one of its days. A course is the template rows sharing program_type,
 * semester_number, course_code and course_name. No database access here.
 */
import { templateInstructorIds } from './template-instructors.ts';

/** Roles the Set up a semester screen already offers in its per-course drop-down. */
export const TEACHER_ROLES = ['instructor', 'lead_instructor', 'admin', 'superadmin'] as const;

export interface CourseRowKey {
  id: string;
  program_type: string;
  semester_number: number | null;
  course_code: string;
  course_name: string;
  day_index: number;
  default_instructor_ids?: string[] | null;
  default_instructor_id?: string | null;
  default_instructor_name?: string | null;
}

/** Who the edit box starts with: the list field, else the single field. Never fewer people than the row has. */
export function startingInstructorIds(t: Pick<CourseRowKey, 'default_instructor_ids' | 'default_instructor_id'>): string[] {
  return templateInstructorIds(t);
}

function sameCourse(a: Omit<CourseRowKey, 'id' | 'day_index'>, b: Omit<CourseRowKey, 'id' | 'day_index'>): boolean {
  return a.program_type === b.program_type
    && (a.semester_number ?? null) === (b.semester_number ?? null)
    && a.course_code === b.course_code
    && a.course_name === b.course_name;
}

/** The OTHER rows of the same course as `edited` (its other days; same-day duplicates included). */
export function otherCourseRows<T extends CourseRowKey>(all: T[], edited: Omit<CourseRowKey, 'day_index'> & { day_index?: number }): T[] {
  return all.filter(r => r.id !== edited.id && sameCourse(r, edited));
}

/** Sorted distinct day numbers of a course including the edited row. */
export function courseDays(siblings: Pick<CourseRowKey, 'day_index'>[], editedDay: number): number[] {
  return Array.from(new Set([editedDay, ...siblings.map(s => s.day_index)])).sort((a, b) => a - b);
}

export interface InstructorFieldWrite {
  default_instructor_ids: string[];
  default_instructor_id: string;
  default_instructor_name: string;
}

/**
 * The three instructor fields written consistently from one list of ids.
 * `nameOf` may return undefined for a person not in the pick list; the single
 * name is then kept from `fallbackName` only when that person is the first id
 * and the row already carried them, otherwise it is left empty (never guessed).
 */
export function instructorFields(
  ids: string[],
  nameOf: (id: string) => string | undefined,
  keep?: { id: string | null | undefined; name: string | null | undefined }
): InstructorFieldWrite {
  const clean = Array.from(new Set(ids.filter(Boolean)));
  const first = clean[0] ?? '';
  const known = first ? nameOf(first) : '';
  const name = known ?? (keep && keep.id === first && keep.name ? keep.name : '');
  return { default_instructor_ids: clean, default_instructor_id: first, default_instructor_name: name };
}

/** Sibling rows that need the course's instructors written (those that differ). */
export function siblingsNeedingInstructors<T extends CourseRowKey>(siblings: T[], ids: string[]): T[] {
  const want = Array.from(new Set(ids.filter(Boolean)));
  return siblings.filter(s => {
    const have = templateInstructorIds(s);
    const sameIds = have.length === want.length && want.every(i => have.includes(i));
    const firstOk = (s.default_instructor_id || '') === (want[0] ?? '');
    return !(sameIds && firstOk && (s.default_instructor_ids ?? []).length === want.length);
  });
}

export interface TeacherRow { id: string; name: string; email: string; role?: string }

const ROLE_WORD: Record<string, string> = {
  instructor: 'Instructor', lead_instructor: 'Lead instructor', admin: 'Admin', superadmin: 'Superadmin',
};

/** Only people who can teach, with a tell-apart suffix when two share a name. */
export function pickableTeachers(users: TeacherRow[]): Array<TeacherRow & { label: string }> {
  const ok = users.filter(u => !u.role || (TEACHER_ROLES as readonly string[]).includes(u.role));
  const count = new Map<string, number>();
  for (const u of ok) count.set(u.name, (count.get(u.name) ?? 0) + 1);
  return ok.map(u => {
    if ((count.get(u.name) ?? 0) < 2) return { ...u, label: u.name };
    const domain = (u.email || '').split('@')[1] || '';
    const role = (u.role && ROLE_WORD[u.role]) || '';
    return { ...u, label: `${u.name} (${[role, domain].filter(Boolean).join(', ')})` };
  });
}

/**
 * Who the edit box starts with, from the COURSE: the row's own people if it has
 * any, otherwise the people on the course's other day rows (union, in order of
 * first appearance). `disagree` is true when sibling days name different people.
 * "Nobody" is only ever the answer when no day of the course has anyone.
 */
export function courseStartingInstructorIds(
  row: Pick<CourseRowKey, 'default_instructor_ids' | 'default_instructor_id'>,
  siblings: Pick<CourseRowKey, 'default_instructor_ids' | 'default_instructor_id'>[]
): { ids: string[]; disagree: boolean } {
  const own = startingInstructorIds(row);
  const sets = siblings.map(s => startingInstructorIds(s)).filter(a => a.length > 0);
  const key = (a: string[]) => [...a].sort().join('|');
  const disagree = new Set([...(own.length ? [own] : []), ...sets].map(key)).size > 1;
  if (own.length > 0 && !disagree) return { ids: own, disagree };
  // Days disagree (or the row is blank): start with everyone on the course,
  // the row's own people first, so a Save never drops a person silently.
  return { ids: Array.from(new Set([...own, ...sets.flat()])), disagree };
}
