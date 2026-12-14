/**
 * Who a course template says teaches it, in ONE place, so the Templates page,
 * the Set up a semester preview and the class-day generator all agree.
 *
 * A template row carries three instructor fields (the Templates page editor
 * writes all three together; rows from older imports may carry only the single
 * pair). The array wins when it has entries; otherwise the single
 * default_instructor_id is used. default_instructor_name is display text only
 * and is never turned into an id. Read-only: nothing here writes a template.
 */
export interface TemplateInstructorFields {
  course_code: string;
  course_name: string;
  default_instructor_ids?: string[] | null;
  default_instructor_id?: string | null;
  default_instructor_name?: string | null;
}

/** Instructor ids for one template row: the array if it has entries, else the single id, else none. */
export function templateInstructorIds(
  t: Pick<TemplateInstructorFields, 'default_instructor_ids' | 'default_instructor_id'>
): string[] {
  const arr = Array.isArray(t.default_instructor_ids) ? t.default_instructor_ids.filter(Boolean) : [];
  if (arr.length > 0) return Array.from(new Set(arr));
  return t.default_instructor_id ? [t.default_instructor_id] : [];
}

/** One key per course (both days of a course share it, as they share one recurring group). */
export function courseKey(courseCode: string, courseName: string): string {
  return `${courseCode}|${courseName}`;
}

/**
 * Per-course instructor ids across the course's template rows (all days),
 * first-seen order, no duplicates. A course whose day 1 names Ben and day 2
 * names nobody resolves to [Ben]: the generator makes one recurring group per
 * course, so the instructors are per course, not per day.
 */
export function courseInstructorMap(templates: TemplateInstructorFields[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of templates) {
    const k = courseKey(t.course_code, t.course_name);
    const have = out.get(k) ?? [];
    for (const id of templateInstructorIds(t)) if (!have.includes(id)) have.push(id);
    out.set(k, have);
  }
  return out;
}

export interface CourseInstructorChoice {
  course_code: string;
  course_name: string;
  /** [] means nobody. */
  instructor_ids: string[];
}

/**
 * Validate the optional per-course choices from the request body.
 * Returns the cleaned list, or an error string. Never throws.
 */
export function parseCourseInstructorChoices(raw: unknown): CourseInstructorChoice[] | string {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return 'course_instructors must be a list';
  const out: CourseInstructorChoice[] = [];
  for (const c of raw) {
    if (!c || typeof c !== 'object') return 'course_instructors has a bad entry';
    const { course_code, course_name, instructor_ids } = c as Record<string, unknown>;
    if (typeof course_code !== 'string' || typeof course_name !== 'string' || !Array.isArray(instructor_ids)) {
      return 'course_instructors entries need course_code, course_name and instructor_ids';
    }
    if (!instructor_ids.every(i => typeof i === 'string' && i.length > 0)) return 'instructor_ids must be ids';
    out.push({ course_code, course_name, instructor_ids: Array.from(new Set(instructor_ids as string[])) });
  }
  return out;
}

/**
 * The instructors each course's class days get: the per-course choice when one
 * was made (even "nobody"), otherwise what the template says.
 */
export function resolveCourseInstructors(
  templates: TemplateInstructorFields[],
  choices: CourseInstructorChoice[] = []
): Map<string, string[]> {
  const base = courseInstructorMap(templates);
  for (const c of choices) {
    const k = courseKey(c.course_code, c.course_name);
    if (base.has(k)) base.set(k, c.instructor_ids);
  }
  return base;
}

export interface CourseLine {
  key: string;
  course_code: string;
  course_name: string;
  /** What the template says, per course (see courseInstructorMap). */
  template_ids: string[];
  /** True when the course's days name different people on the template (e.g. day 1 Ben, day 2 nobody). */
  days_differ: boolean;
}

/** One line per on-ground course of a program + semester, in template order. */
export function courseLinesFor(
  templates: Array<TemplateInstructorFields & { program_type: string; semester_number: number | null; is_online?: boolean | null }>,
  programType: string,
  semesterNumber: number | null
): CourseLine[] {
  const rows = templates.filter(
    t => t.program_type === programType && t.semester_number === semesterNumber && !t.is_online
  );
  const map = courseInstructorMap(rows);
  const lines: CourseLine[] = [];
  for (const [key, ids] of map) {
    const same = rows.filter(t => courseKey(t.course_code, t.course_name) === key);
    const perDay = new Set(same.map(t => templateInstructorIds(t).slice().sort().join(',')));
    lines.push({
      key,
      course_code: same[0].course_code,
      course_name: same[0].course_name,
      template_ids: ids,
      days_differ: perDay.size > 1,
    });
  }
  return lines;
}

/** The set the screen sends: only courses whose choice differs from the template, so untouched courses keep template behaviour. */
export function changedChoices(
  lines: CourseLine[],
  picked: Record<string, string[] | undefined>
): CourseInstructorChoice[] {
  const out: CourseInstructorChoice[] = [];
  for (const l of lines) {
    const p = picked[l.key];
    if (!p) continue;
    const same = p.length === l.template_ids.length && p.every(id => l.template_ids.includes(id)) && !l.days_differ;
    if (same) continue;
    out.push({ course_code: l.course_code, course_name: l.course_name, instructor_ids: p });
  }
  return out;
}

/**
 * Does a class day belong to this course? Generated class days are titled
 * "<code> <name>"; course_name is the name alone or "<code> <name>". Some real
 * blocks have course_name NULL with the course only in the title (e.g. EMS 121,
 * "EMS 121 Pharmacology"), so the title counts when course_name is empty.
 */
export function blockMatchesCourse(
  block: { course_name?: string | null; title?: string | null },
  courseCode: string,
  courseName: string
): boolean {
  const spellings = [courseName, `${courseCode} ${courseName}`];
  const cn = (block.course_name ?? '').trim();
  if (cn) return spellings.includes(cn);
  const title = (block.title ?? '').trim();
  return title !== '' && spellings.includes(title);
}

/** PostgREST or() fragments that fetch every candidate for blockMatchesCourse (quoting is the caller's). */
export function courseMatchFilterParts(courseCode: string, courseName: string, quote: (v: string) => string): string {
  const both = `${courseCode} ${courseName}`;
  return [
    `course_name.eq.${quote(courseName)}`,
    `course_name.eq.${quote(both)}`,
    `and(course_name.is.null,title.eq.${quote(courseName)})`,
    `and(course_name.is.null,title.eq.${quote(both)})`,
  ].join(',');
}

/**
 * Before Create: do the instructors the page shows per course equal what the
 * generator's dry run says it will attach? Returns plain-words differences
 * (empty = agree). `shown` is keyed by courseKey(code, name).
 */
export function compareInstructorDryRun(
  shown: Record<string, string[]>,
  dry: Array<{ course_key: string; instructor_ids: string[] }> | undefined,
  nameOfCourse: (key: string) => string = k => k.split('|')[0]
): string[] {
  const diffs: string[] = [];
  const real = new Map((dry ?? []).map(d => [d.course_key, d.instructor_ids]));
  const same = (a: string[], b: string[]) => a.length === b.length && a.every(i => b.includes(i));
  for (const [k, ids] of Object.entries(shown)) {
    const r = real.get(k);
    if (r === undefined) diffs.push(`Instructors for ${nameOfCourse(k)}: the page shows them but the generator has no such course.`);
    else if (!same(ids, r)) diffs.push(`Instructors for ${nameOfCourse(k)}: page shows ${ids.length}, generator will attach ${r.length}.`);
  }
  for (const k of real.keys()) {
    if (!(k in shown)) diffs.push(`Instructors for ${nameOfCourse(k)}: the generator has a course the page does not show.`);
  }
  return diffs;
}
