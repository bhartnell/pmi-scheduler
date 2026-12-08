// Pure helper: match pre-internship responses to students rows.
// Rows come from two production-proven queries (by exact email, and by cohort
// for responses whose email differs only in case). Union by student id, then
// map by lowercased email. An email carried by two DIFFERENT student ids stays
// null (never guess); the same student returned twice is one student.

export type StudentLookupRow = { id: string; email: string | null; is_test?: boolean | null };

export function mapStudentsByEmail(
  rows: StudentLookupRow[],
  wantedEmails: string[],
): { studentIdByEmail: Map<string, string | null>; testEmails: Set<string> } {
  const wanted = new Set(wantedEmails.map((e) => e.toLowerCase()));
  const byId = new Map<string, StudentLookupRow>();
  for (const s of rows) if (s?.id && !byId.has(s.id)) byId.set(s.id, s);

  const studentIdByEmail = new Map<string, string | null>();
  const testEmails = new Set<string>();
  for (const s of byId.values()) {
    if (!s.email) continue;
    const key = String(s.email).toLowerCase();
    if (!wanted.has(key)) continue;
    if (s.is_test === true) testEmails.add(key);
    studentIdByEmail.set(key, studentIdByEmail.has(key) ? null : s.id);
  }
  return { studentIdByEmail, testEmails };
}
