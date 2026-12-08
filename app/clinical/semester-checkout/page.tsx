'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, ChevronDown, ChevronRight, ClipboardCheck, Loader2 } from 'lucide-react';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { canEditClinical } from '@/lib/permissions';
import { useToast } from '@/components/Toast';
import { PageErrorBoundary } from '@/components/PageErrorBoundary';
import {
  canRelease,
  passingAllClasses,
  releaseBlockedReason,
  rowPill,
  quickStatus,
  type PillTone,
  type CheckoutField,
  type OpenModule,
} from '@/lib/semester-checkout';

interface Group {
  id: string;
  cohort_number: number;
  current_semester: number | null;
}

interface Row {
  student_id: string;
  first_name: string;
  last_name: string;
  complio_complete: boolean;
  mce_complete: boolean;
  complio_notes: string;
  mce_notes: string;
  open_modules: OpenModule[];
  has_mce_row: boolean;
  open_complio: { key: string; label: string }[];
  has_complio_row: boolean;
  paperwork_confirmed: boolean;
  paperwork_at: string | null;
  paperwork_by_name: string | null;
  platinum_confirmed: boolean;
  platinum_at: string | null;
  platinum_by_name: string | null;
  courses_passed: string[];
  released: boolean;
  released_at: string | null;
  released_by_name: string | null;
  notes: string;
}

interface CourseInfo {
  course_code: string;
  course_name: string;
}

const REFRESH_MS = 10_000;

const PLATINUM_RULES = [
  'All 12 pathology sim requirements must be logged before clinicals. More than one of the same pathology still counts as 1.',
  'Sim intubations: 2 at most. Fewer is fine, the rest come from the OR. Extras over 2 are sent back.',
  'Cric, FBAO removal with Magills, ET suctioning, needle decompression: wait for the intubation and breathing lab day next semester. Not a check-out blocker.',
  'PPV with BVM and the other sim-permitted skills: expected through clinicals. Not a blocker.',
  'Live-only skills (IV access, IV bolus, IM): blank is fine.',
];

function fmtWhen(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

function SemesterCheckoutInner() {
  const { status: authStatus } = useSession();
  const router = useRouter();
  const search = useSearchParams();
  const toast = useToast();
  const { data: me } = useCurrentUser();
  const canTick = !!me && canEditClinical(me.role);

  const [groups, setGroups] = useState<Group[] | null>(null);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [available, setAvailable] = useState<CourseInfo[]>([]);
  const [coursesOpen, setCoursesOpen] = useState(false);
  const [coursesDraft, setCoursesDraft] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [rulesOpen, setRulesOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const noteEscaped = useRef(false);
  const editingRef = useRef<string | null>(null);
  editingRef.current = editingNote;

  const [nameFilter, setNameFilter] = useState('');
  const quick = search.get('view') === 'quick';
  const cohortParam = search.get('cohortId');
  const semParam = search.get('semester');

  useEffect(() => {
    if (authStatus === 'unauthenticated') router.push('/');
  }, [authStatus, router]);

  // Group picker
  useEffect(() => {
    if (authStatus !== 'authenticated') return;
    (async () => {
      try {
        const res = await fetch('/api/clinical/semester-checkout');
        const data = await res.json();
        if (data.success) setGroups(data.groups as Group[]);
        else setGroupsError(data.error || 'Could not load groups');
      } catch {
        setGroupsError('Could not load groups');
      }
    })();
  }, [authStatus]);

  // Resolve the selected group: address, else first group whose current semester is 2, else first.
  const selected: Group | null =
    groups && groups.length > 0
      ? groups.find(g => g.id === cohortParam) ||
        groups.find(g => g.current_semester === 2) ||
        groups[0]
      : null;
  const semester = semParam ? parseInt(semParam, 10) : selected?.current_semester ?? 1;
  const cohortId = selected?.id ?? null;

  const setAddress = (nextCohort: string, nextSem: number | null) => {
    const p = new URLSearchParams();
    p.set('cohortId', nextCohort);
    if (nextSem !== null) p.set('semester', String(nextSem));
    if (quick) p.set('view', 'quick');
    router.replace(`/clinical/semester-checkout?${p.toString()}`);
  };

  const setView = (v: 'full' | 'quick') => {
    const p = new URLSearchParams(search.toString());
    if (v === 'quick') p.set('view', 'quick');
    else p.delete('view');
    router.replace(`/clinical/semester-checkout?${p.toString()}`);
  };

  const load = useCallback(async () => {
    if (!cohortId) return;
    try {
      const res = await fetch(`/api/clinical/semester-checkout?cohortId=${cohortId}&semester=${semester}`);
      const data = await res.json();
      if (!data.success) {
        setLoadError(data.error || 'Could not load the check-out page');
        return;
      }
      setLoadError(null);
      setPicked((data.picked_courses as string[]) || []);
      setAvailable((data.available_courses as CourseInfo[]) || []);
      setRows(prev => {
        const next = data.rows as Row[];
        // Do not overwrite a notes box the person is typing in.
        const typing = editingRef.current;
        if (!typing || !prev) return next;
        return next.map(r => (r.student_id === typing ? { ...r, notes: prev.find(p => p.student_id === typing)?.notes ?? r.notes } : r));
      });
      setUpdatedAt(new Date());
    } catch {
      setLoadError('Could not load the check-out page');
    }
  }, [cohortId, semester]);

  useEffect(() => {
    setRows(null);
    setLoadError(null);
    load();
  }, [load]);

  useEffect(() => {
    if (!cohortId) return;
    const t = setInterval(load, REFRESH_MS);
    const onFocus = () => load();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocus);
    };
  }, [cohortId, load]);

  const save = async (studentId: string, field: CheckoutField, value: boolean | string, courseCode?: string): Promise<boolean> => {
    if (!cohortId) return false;
    const key = `${studentId}-${field}${courseCode ? `-${courseCode}` : ''}`;
    setBusy(b => ({ ...b, [key]: true }));
    try {
      const res = await fetch('/api/clinical/semester-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cohortId, semester, studentId, field, value, courseCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not save');
        await load();
        return false;
      }
      await load();
      return true;
    } catch {
      toast.error('Could not save, please try again');
      return false;
    } finally {
      setBusy(b => ({ ...b, [key]: false }));
    }
  };

  const saveCourses = async () => {
    if (!cohortId) return;
    try {
      const res = await fetch('/api/clinical/semester-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cohortId, semester, field: 'courses', value: coursesDraft }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not save the courses');
        return;
      }
      toast.success('Courses saved');
      setCoursesOpen(false);
      await load();
    } catch {
      toast.error('Could not save the courses, please try again');
    }
  };

  const startNote = (r: Row) => {
    if (!canTick) return;
    noteEscaped.current = false;
    setEditingNote(r.student_id);
    setNoteDraft(r.notes);
  };
  const commitNote = async (r: Row) => {
    if (editingNote !== r.student_id) return;
    if (noteEscaped.current) {
      noteEscaped.current = false;
      setEditingNote(null);
      return;
    }
    setEditingNote(null);
    if (noteDraft === r.notes) return;
    const ok = await save(r.student_id, 'notes', noteDraft);
    if (ok) toast.success('Note saved');
  };

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-teal-600" />
      </div>
    );
  }

  const total = rows?.length ?? 0;
  const count = (fn: (r: Row) => boolean) => (rows || []).filter(fn).length;
  const courseName = (code: string) => available.find(a => a.course_code === code)?.course_name ?? '';
  const flagsFor = (r: Pick<Row, 'paperwork_confirmed' | 'platinum_confirmed' | 'courses_passed'>) => ({
    paperwork: r.paperwork_confirmed,
    platinum: r.platinum_confirmed,
    courses: picked,
    passed: r.courses_passed,
  });
  const clinicalLink = cohortId ? `/clinical/clinical-tracker?cohortId=${cohortId}` : '/clinical/clinical-tracker';

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
      <div className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-6">
        <div className="flex flex-wrap items-end gap-4 mb-4">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-6 h-6 text-teal-600" />
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">End-of-semester check-out</h1>
          </div>

          <label className="text-sm text-gray-600 dark:text-gray-300">
            <span className="block text-xs mb-1">Group</span>
            <select
              value={cohortId ?? ''}
              onChange={e => {
                const g = groups?.find(x => x.id === e.target.value);
                if (g) setAddress(g.id, g.current_semester);
              }}
              disabled={!groups || groups.length === 0}
              className="min-h-[44px] px-3 border rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600"
            >
              {(groups || []).map(g => (
                <option key={g.id} value={g.id}>
                  Group {g.cohort_number}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm text-gray-600 dark:text-gray-300">
            <span className="block text-xs mb-1">Semester</span>
            <select
              value={semester}
              onChange={e => cohortId && setAddress(cohortId, parseInt(e.target.value, 10))}
              disabled={!cohortId}
              className="min-h-[44px] px-3 border rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600"
            >
              {[1, 2, 3, 4].map(n => (
                <option key={n} value={n}>
                  Semester {n}
                </option>
              ))}
            </select>
          </label>

          <div className="ml-auto flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden" role="group" aria-label="View">
              {(['full', 'quick'] as const).map(v => {
                const active = (v === 'quick') === quick;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setView(v)}
                    aria-pressed={active}
                    className={`min-h-[44px] px-4 text-sm font-medium ${active ? 'bg-teal-600 text-white' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200'}`}
                  >
                    {v === 'full' ? 'Full view' : 'Quick view'}
                  </button>
                );
              })}
            </div>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {updatedAt ? `Updated ${updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}
            {!canTick && me && !quick ? ' - View only (lead instructor and above can tick)' : ''}
          </div>
          </div>
        </div>

        {groupsError && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-sm">{groupsError}</div>
        )}
        {groups && groups.length === 0 && (
          <div className="mb-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200 text-sm">
            No active paramedic groups found.
          </div>
        )}

        {rows && !quick && (
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-700 dark:text-gray-200">
            <span className="font-semibold">
              {count(r => r.released)} of {total} released
            </span>
            <span>Paperwork items all complete {count(r => r.open_complio.length === 0 && r.open_modules.length === 0)}</span>
            <span>Paperwork cleared {count(r => r.paperwork_confirmed)}</span>
            <span>Sim requirements {count(r => r.platinum_confirmed)}</span>
            <span>Passing all classes {count(r => passingAllClasses(flagsFor(r)))}</span>
            <span>Ready to release {count(r => !r.released && canRelease(flagsFor(r)))}</span>
            <span>Released {count(r => r.released)} of {total}</span>
          </div>
        )}

        {rows && !quick && (
          <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-3 text-sm text-gray-800 dark:text-gray-100">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium">Courses for this check-out:</span>
              <span className="text-gray-700 dark:text-gray-300">
                {picked.length > 0 ? picked.map(c => `${c} ${courseName(c)}`.trim()).join(', ') : 'none picked yet'}
              </span>
              {canTick && (
                <button
                  type="button"
                  onClick={() => {
                    setCoursesDraft(picked);
                    setCoursesOpen(o => !o);
                  }}
                  className="min-h-[44px] px-3 rounded-lg border border-gray-300 dark:border-gray-600 text-teal-700 dark:text-teal-400"
                >
                  Courses
                </button>
              )}
            </div>
            {coursesOpen && (
              <div className="mt-3 space-y-1">
                {available.length === 0 && <p className="text-gray-500">No courses found for this semester.</p>}
                {available.map(a => (
                  <label key={a.course_code} className="flex items-center gap-2 min-h-[44px]">
                    <input
                      type="checkbox"
                      className="w-5 h-5"
                      checked={coursesDraft.includes(a.course_code)}
                      onChange={e =>
                        setCoursesDraft(d => (e.target.checked ? [...d, a.course_code] : d.filter(c => c !== a.course_code)))
                      }
                    />
                    <span>
                      {a.course_code} {a.course_name}
                    </span>
                  </label>
                ))}
                <button
                  type="button"
                  onClick={saveCourses}
                  className="min-h-[44px] px-4 rounded-lg bg-teal-600 text-white hover:bg-teal-700"
                >
                  Save courses
                </button>
              </div>
            )}
          </div>
        )}

        {!quick && <div className="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
          <button
            type="button"
            onClick={() => setRulesOpen(o => !o)}
            className="w-full min-h-[44px] px-3 flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-100"
            aria-expanded={rulesOpen}
          >
            {rulesOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            Sim requirement and Platinum rules
          </button>
          {rulesOpen && (
            <ul className="px-8 pb-3 list-disc text-sm text-gray-700 dark:text-gray-300 space-y-1">
              {PLATINUM_RULES.map(t => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </div>}

        {loadError && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 text-sm" role="alert">
            {loadError}. The table below is not shown while this is failing, so nothing is mistaken for not complete.
          </div>
        )}

        {!rows && !loadError && cohortId && (
          <div className="p-8 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-teal-600" />
          </div>
        )}

        {rows && !loadError && quick && (
          <QuickView
            rows={rows}
            picked={picked}
            flagsFor={flagsFor}
            filter={nameFilter}
            onFilter={setNameFilter}
          />
        )}

        {rows && !loadError && !quick && (
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700/40 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
                <tr>
                  <th rowSpan={2} className="px-3 py-2 text-left">Student</th>
                  <th colSpan={3} className="px-3 py-2 text-left border-l border-gray-200 dark:border-gray-600">Preclinical paperwork</th>
                  <th rowSpan={2} className="px-3 py-2 text-left border-l border-gray-200 dark:border-gray-600">Sim requirements</th>
                  <th colSpan={Math.max(picked.length, 1)} className="px-3 py-2 text-left border-l border-gray-200 dark:border-gray-600">Pass all classes</th>
                  <th rowSpan={2} className="px-3 py-2 text-left border-l border-gray-200 dark:border-gray-600">Release</th>
                  <th rowSpan={2} className="px-3 py-2 text-left min-w-[240px]">Notes</th>
                </tr>
                <tr>
                  <th className="px-3 py-1 text-left border-l border-gray-200 dark:border-gray-600">Complio</th>
                  <th className="px-3 py-1 text-left">mCE</th>
                  <th className="px-3 py-1 text-left normal-case">
                    <div className="font-semibold">Cleared</div>
                    <div className="text-[11px] font-normal">Preclinical paperwork cleared</div>
                  </th>
                  {picked.length === 0 && (
                    <th className="px-3 py-1 text-left border-l border-gray-200 dark:border-gray-600 normal-case">Pick the courses for this check-out</th>
                  )}
                  {picked.map(c => (
                    <th key={c} className="px-3 py-1 text-left border-l border-gray-200 dark:border-gray-600 normal-case">
                      <div className="font-semibold">{c}</div>
                      <div className="text-[11px] font-normal">{courseName(c)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7 + Math.max(picked.length, 1)} className="px-3 py-6 text-center text-gray-500">
                      No active students in this group.
                    </td>
                  </tr>
                )}
                {rows.map(r => {
                  const flags = flagsFor(r);
                  const pill = rowPill(flags, r.released, r.open_complio.length + r.open_modules.length);
                  const reason = releaseBlockedReason(flags);
                  const releaseDisabled = !canTick || busy[`${r.student_id}-released`] || (!r.released && !canRelease(flags));
                  return (
                    <tr key={r.student_id} className={`align-top ${r.released && pill.tone === 'green' ? 'border-l-4 border-l-green-600' : ''}`}>
                      <td className="px-3 py-2 font-medium text-gray-900 dark:text-white whitespace-nowrap">
                        {r.last_name}, {r.first_name}
                        <StatusPill pill={pill} releasedBy={r.released ? `Released by ${r.released_by_name || ''} ${fmtWhen(r.released_at)}`.trim() : ''} />
                      </td>

                      <td className="px-3 py-2">
                        <OpenItems
                          href={clinicalLink}
                          items={r.open_complio}
                          open={!!expanded[`c-${r.student_id}`]}
                          onToggle={() => setExpanded(e => ({ ...e, [`c-${r.student_id}`]: !e[`c-${r.student_id}`] }))}
                          notes={r.complio_notes}
                        />
                      </td>

                      <td className="px-3 py-2">
                        <OpenItems
                          href={clinicalLink}
                          items={r.open_modules}
                          open={!!expanded[`m-${r.student_id}`]}
                          onToggle={() => setExpanded(e => ({ ...e, [`m-${r.student_id}`]: !e[`m-${r.student_id}`] }))}
                          notes={r.mce_notes}
                        />
                      </td>

                      <td className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 min-h-[44px]">
                          <input
                            type="checkbox"
                            className="w-5 h-5"
                            checked={r.paperwork_confirmed}
                            aria-label="Preclinical paperwork cleared"
                            disabled={!canTick || busy[`${r.student_id}-paperwork_confirmed`] || (r.released && r.paperwork_confirmed)}
                            title={r.released && r.paperwork_confirmed ? 'Take Release off first' : 'Preclinical paperwork cleared'}
                            onChange={e => save(r.student_id, 'paperwork_confirmed', e.target.checked)}
                          />
                          <span className="text-xs text-gray-500">{r.paperwork_confirmed ? `Cleared ${r.paperwork_by_name || ''} ${fmtWhen(r.paperwork_at)}`.trim() : ''}</span>
                        </label>
                        {r.paperwork_confirmed && r.open_complio.length + r.open_modules.length > 0 && (
                          <div className="text-xs text-amber-700 dark:text-amber-400">
                            Cleared with {r.open_complio.length + r.open_modules.length} {r.open_complio.length + r.open_modules.length === 1 ? 'item' : 'items'} open
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 min-h-[44px]">
                          <input
                            type="checkbox"
                            className="w-5 h-5"
                            checked={r.platinum_confirmed}
                            aria-label="All sim requirement pathologies logged in Platinum"
                            disabled={!canTick || busy[`${r.student_id}-platinum_confirmed`] || (r.released && r.platinum_confirmed)}
                            title={r.released && r.platinum_confirmed ? 'Take Release off first' : 'All sim requirement pathologies logged in Platinum'}
                            onChange={e => save(r.student_id, 'platinum_confirmed', e.target.checked)}
                          />
                          <span className="text-xs text-gray-500">{r.platinum_confirmed ? `Logged in Platinum ${r.platinum_by_name || ''} ${fmtWhen(r.platinum_at)}`.trim() : ''}</span>
                        </label>
                      </td>

                      {picked.length === 0 && <td className="px-3 py-2 text-xs text-gray-500">Courses not picked</td>}
                      {picked.map(c => {
                        const passed = r.courses_passed.includes(c);
                        return (
                          <td key={c} className="px-3 py-2">
                            <label className="inline-flex items-center gap-2 min-h-[44px]">
                              <input
                                type="checkbox"
                                className="w-5 h-5"
                                aria-label={`${c} pass`}
                                checked={passed}
                                disabled={!canTick || busy[`${r.student_id}-course-${c}`] || (r.released && passed)}
                                title={r.released && passed ? 'Take Release off first' : undefined}
                                onChange={e => save(r.student_id, 'course', e.target.checked, c)}
                              />
                              <span className={`text-xs ${passed ? 'text-green-700 dark:text-green-400 font-medium' : 'text-gray-500'}`}>
                                {passed ? 'Pass' : 'Incomplete'}
                              </span>
                            </label>
                          </td>
                        );
                      })}

                      <td className="px-3 py-2">
                        <label className="inline-flex items-center gap-2 min-h-[44px]">
                          <input
                            type="checkbox"
                            className="w-5 h-5"
                            checked={r.released}
                            disabled={releaseDisabled}
                            title={!r.released && reason ? reason : undefined}
                            onChange={e => save(r.student_id, 'released', e.target.checked)}
                          />
                          <span className="text-xs text-gray-500">{r.released ? `${r.released_by_name || ''} ${fmtWhen(r.released_at)}`.trim() : ''}</span>
                        </label>
                        {!r.released && reason && <div className="text-xs text-gray-500 max-w-[200px]">{reason}</div>}
                      </td>

                      <td className="px-3 py-2">
                        {editingNote === r.student_id ? (
                          <textarea
                            autoFocus
                            rows={3}
                            value={noteDraft}
                            onChange={e => setNoteDraft(e.target.value)}
                            onBlur={() => commitNote(r)}
                            onKeyDown={e => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                (e.target as HTMLTextAreaElement).blur();
                              } else if (e.key === 'Escape') {
                                noteEscaped.current = true;
                                setEditingNote(null);
                              }
                            }}
                            aria-label="Student note"
                            className="w-full px-2 py-1 text-sm border rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => startNote(r)}
                            disabled={!canTick}
                            className={`w-full min-h-[44px] text-left text-sm whitespace-pre-wrap break-words rounded px-2 py-1 ${
                              r.notes ? 'text-gray-700 dark:text-gray-200' : 'text-gray-400'
                            } ${canTick ? 'hover:bg-gray-100 dark:hover:bg-gray-700 cursor-text' : 'cursor-default'}`}
                          >
                            {r.notes || (canTick ? 'Add note' : '')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function OpenItems({ href, items, open, onToggle, notes }: {
  href: string;
  items: { key: string; label: string }[];
  open: boolean;
  onToggle: () => void;
  notes: string;
}) {
  return (
    <div className="text-xs">
      {items.length === 0 ? (
        <Link href={href} title="Open the Clinical Tracker" className="inline-flex items-center gap-2 min-h-[44px] text-sm text-green-700 dark:text-green-400">
          <CheckCircle2 className="w-5 h-5 text-green-600" />
          <span>Complete</span>
        </Link>
      ) : (
        <button type="button" onClick={onToggle} className="block text-sm text-amber-700 dark:text-amber-400 underline text-left min-h-[44px]">
          {items.length} {items.length === 1 ? 'item' : 'items'} open
        </button>
      )}
      {open && (
        <div className="text-gray-600 dark:text-gray-300 max-w-[280px]">
          {items.length > 0 && (
            <ul className="list-disc pl-4">
              {items.map(m => <li key={m.key}>{m.label}</li>)}
            </ul>
          )}
          {notes && <p className="mt-1 whitespace-pre-wrap">{notes}</p>}
        </div>
      )}
      {!open && notes && items.length === 0 && (
        <button type="button" onClick={onToggle} className="block text-teal-700 dark:text-teal-400 underline min-h-[44px]">Notes</button>
      )}
    </div>
  );
}

export default function SemesterCheckoutPage() {
  return (
    <PageErrorBoundary>
      <Suspense fallback={null}>
        <SemesterCheckoutInner />
      </Suspense>
    </PageErrorBoundary>
  );
}

const PILL_CLASSES: Record<PillTone, string> = {
  green: 'bg-green-600 text-white',
  teal: 'bg-teal-600 text-white',
  grey: 'bg-gray-200 text-gray-800 dark:bg-gray-600 dark:text-gray-100',
  amber: 'bg-amber-500 text-black',
};

function StatusPill({ pill, releasedBy, large }: { pill: ReturnType<typeof rowPill>; releasedBy?: string; large?: boolean }) {
  return (
    <div className="mt-1 whitespace-normal">
      <span
        className={`inline-flex items-center rounded-full px-3 font-bold ${large ? 'min-h-[36px] text-base' : 'min-h-[28px] text-sm'} ${PILL_CLASSES[pill.tone]}`}
      >
        {pill.label}
      </span>
      {pill.tone === 'green' && releasedBy && <div className="text-xs font-normal text-green-700 dark:text-green-400">{releasedBy}</div>}
      {pill.tone === 'grey' && pill.missing.length > 0 && (
        <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">{pill.missing.join(' | ')}</div>
      )}
      {pill.paperworkStillOpen > 0 && (
        <div className="text-xs font-semibold text-amber-700 dark:text-amber-400">
          {pill.paperworkStillOpen} paperwork {pill.paperworkStillOpen === 1 ? 'item' : 'items'} still to finish
        </div>
      )}
    </div>
  );
}

type QuickRow = {
  student_id: string;
  first_name: string;
  last_name: string;
  open_complio: unknown[];
  open_modules: unknown[];
  paperwork_confirmed: boolean;
  paperwork_by_name: string | null;
  platinum_confirmed: boolean;
  platinum_by_name: string | null;
  courses_passed: string[];
  released: boolean;
  released_at: string | null;
  released_by_name: string | null;
};

function QuickView({ rows, picked, flagsFor, filter, onFilter }: {
  rows: QuickRow[];
  picked: string[];
  flagsFor: (r: QuickRow) => { paperwork: boolean; platinum: boolean; courses: string[]; passed: string[] };
  filter: string;
  onFilter: (v: string) => void;
}) {
  const withStatus = rows.map(r => ({ r, q: quickStatus(flagsFor(r), r.released, r.open_complio.length + r.open_modules.length) }));
  const good = withStatus.filter(x => x.q.label === 'GOOD TO LEAVE').length;
  const needle = filter.trim().toLowerCase();
  const shown = needle ? withStatus.filter(({ r }) => `${r.first_name} ${r.last_name} ${r.last_name}, ${r.first_name}`.toLowerCase().includes(needle)) : withStatus;
  const doneCell = (name: string | null, when?: string | null) => (
    <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400 text-base font-semibold">
      <CheckCircle2 className="w-5 h-5 text-green-600" />
      {[name, when ? fmtWhen(when) : ''].filter(Boolean).join(' ') || 'Done'}
    </span>
  );
  const notYet = <span className="text-base font-semibold text-red-700 dark:text-red-400">Not yet</span>;
  const TONE = {
    green: { pill: 'bg-green-600 text-white', row: 'bg-green-50 dark:bg-green-900/30', note: 'text-green-800 dark:text-green-300' },
    red: { pill: 'bg-red-600 text-white', row: 'bg-red-50 dark:bg-red-900/30', note: 'text-red-800 dark:text-red-300' },
    amber: { pill: 'bg-amber-500 text-black', row: 'bg-amber-50 dark:bg-amber-900/30', note: 'text-amber-800 dark:text-amber-300' },
  } as const;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4">
        <div className="text-3xl font-bold text-gray-900 dark:text-white">
          {good} of {rows.length} good to leave
        </div>
        <input
          type="search"
          value={filter}
          onChange={e => onFilter(e.target.value)}
          placeholder="Find a student"
          aria-label="Find a student"
          className="min-h-[44px] px-3 border rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white border-gray-300 dark:border-gray-600 w-64"
        />
      </div>
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 divide-y divide-gray-200 dark:divide-gray-700 overflow-hidden">
        <div className="grid grid-cols-[minmax(180px,1.2fr)_minmax(220px,1.4fr)_1fr_1fr_1fr] max-md:hidden gap-3 px-4 py-2 text-xs font-semibold uppercase text-gray-500">
          <div>Student</div>
          <div>Status</div>
          <div>Paperwork check</div>
          <div>Sim check</div>
          <div>Classes</div>
        </div>
        {shown.length === 0 && <div className="p-4 text-gray-500">No students match.</div>}
        {shown.map(({ r, q }) => {
          const f = flagsFor(r);
          const passedCount = picked.filter(c => r.courses_passed.includes(c)).length;
          const allPassed = picked.length > 0 && passedCount === picked.length;
          const t = TONE[q.tone];
          return (
            <div
              key={r.student_id}
              className={`grid grid-cols-[minmax(180px,1.2fr)_minmax(220px,1.4fr)_1fr_1fr_1fr] max-md:grid-cols-1 gap-3 items-center px-4 py-3 min-h-[64px] ${t.row}`}
            >
              <div className="text-lg font-bold text-gray-900 dark:text-white">{r.last_name}, {r.first_name}</div>
              <div>
                <span className={`inline-flex items-center justify-center rounded-full px-5 min-h-[44px] text-lg font-extrabold ${t.pill}`}>
                  {q.label}
                </span>
                {q.missing.length > 0 && (
                  <div className={`mt-1 text-sm font-semibold ${t.note}`}>
                    {q.label === 'CHECK' ? 'Released but: ' : ''}{q.missing.join(' | ')}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-gray-500 md:hidden">Paperwork check</div>
                {f.paperwork ? doneCell(r.paperwork_by_name) : notYet}
              </div>
              <div>
                <div className="text-xs text-gray-500 md:hidden">Sim check</div>
                {f.platinum ? doneCell(r.platinum_by_name) : notYet}
              </div>
              <div>
                <div className="text-xs text-gray-500 md:hidden">Classes</div>
                {picked.length === 0 ? (
                  <span className="text-base text-gray-500">Not picked</span>
                ) : (
                  <span className={`text-base font-semibold ${allPassed ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                    {passedCount} of {picked.length} passed
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
