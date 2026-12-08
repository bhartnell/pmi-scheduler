'use client';

import { planStudentFlagChange, studentDisplayName, type FlagStudent } from '@/lib/cohort-test-flag';
import { formatCohortNumber } from '@/lib/format-cohort';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  Plus,
  Edit2,
  Trash2,
  Users,
  Calendar,
  Check,
  X,
  AlertCircle,
  Archive,
  ArchiveRestore,
  Loader2,
  Wand2,
  CheckCircle2,
  Activity,
  Briefcase,
  Home,
  GraduationCap,
} from 'lucide-react';
import { canManageCohorts, hasMinRole, type Role } from '@/lib/permissions';

interface Program {
  id: string;
  name: string;
  abbreviation: string;
}

interface Cohort {
  id: string;
  cohort_number: number;
  start_date: string | null;
  expected_end_date: string | null;
  is_active: boolean;
  is_archived: boolean;
  status: 'active' | 'graduated';
  student_count: number;
  program: Program;
  current_semester: number | null;
  track_clinical_hours: boolean;
  is_test?: boolean;
  archived_at: string | null;
  archived_by: string | null;
}

// Semester options for PM cohorts (integer values 1-4)
const PM_SEMESTERS = [
  { value: 1, label: '1 - Didactic/Lab' },
  { value: 2, label: '2 - Clinical Prep' },
  { value: 3, label: '3 - Clinicals' },
  { value: 4, label: '4 - Internship' },
];

export default function CohortManagementPage() {
  const { data: session, status } = useSession();
  const router = useRouter();

  const [programs, setPrograms] = useState<Program[]>([]);
  const [cohorts, setCohorts] = useState<Cohort[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  // Create form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createProgramId, setCreateProgramId] = useState('');
  const [createCohortNumber, setCreateCohortNumber] = useState('');
  const [createStartDate, setCreateStartDate] = useState('');
  const [createEndDate, setCreateEndDate] = useState('');
  const [createSemester, setCreateSemester] = useState<number | ''>('');
  const [creating, setCreating] = useState(false);
  const [addingTestStudentId, setAddingTestStudentId] = useState<string | null>(null);
  const [autoGenerate, setAutoGenerate] = useState(false);
  const [generateResult, setGenerateResult] = useState<{
    success: boolean;
    created_count?: number;
    skipped_count?: number;
    error?: string;
  } | null>(null);

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editStartDate, setEditStartDate] = useState('');
  const [editEndDate, setEditEndDate] = useState('');
  const [editSemester, setEditSemester] = useState<number | ''>('');
  const [editTrackClinical, setEditTrackClinical] = useState(false);
  const [editIsTest, setEditIsTest] = useState(false);
  // In-page "also mark the group's students?" question shown when the test tick changes on a group with students.
  const [testFlagPrompt, setTestFlagPrompt] = useState<{
    cohortId: string;
    nextIsTest: boolean;
    changing: FlagStudent[];
    ticked: string[];
    alreadyMatching: number;
    error: string | null;
  } | null>(null);
  // Plain-line result shown in the edit form after a save (not an alert).
  const [testFlagNote, setTestFlagNote] = useState<{ cohortId: string; text: string } | null>(null);
  const [createIsTest, setCreateIsTest] = useState(false);
  const [saving, setSaving] = useState(false);
  const [userRole, setUserRole] = useState<Role | null>(null);

  // Helper to check if program has lab templates and get template program key
  const getTemplateProgram = (programId: string): string | null => {
    const program = programs.find(p => p.id === programId);
    if (!program) return null;
    const abbr = program.abbreviation?.toUpperCase();
    if (abbr === 'PM' || abbr === 'PMD') return 'paramedic';
    if (abbr === 'EMT') return 'emt';
    return null;
  };
  const hasTemplates = (programId: string) => getTemplateProgram(programId) !== null;

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/signin');
    }
  }, [status, router]);

  useEffect(() => {
    if (session) {
      fetchData();
      fetchCurrentUser();
    }
  }, [session, showInactive, showArchived]);

  const fetchCurrentUser = async () => {
    try {
      const res = await fetch('/api/instructor/me');
      const data = await res.json();
      if (data.success && data.user) {
        setUserRole(data.user.role);
      }
    } catch (error) {
      console.error('Error fetching user:', error);
    }
  };

  const fetchData = async () => {
    setLoading(true);
    try {
      // Fetch programs
      const programsRes = await fetch('/api/lab-management/programs');
      const programsData = await programsRes.json();
      if (programsData.success) {
        setPrograms(programsData.programs);
        if (programsData.programs.length > 0 && !createProgramId) {
          setCreateProgramId(programsData.programs[0].id);
        }
      }

      // Fetch cohorts - include archived if toggled (archived cohorts are always inactive).
      // include_external=true so external-program cohorts (e.g. LVFR) remain
      // manageable here even though they're hidden from PMI-facing pickers.
      // fresh=<now> + no-store: the list API is edge-cached (s-maxage=300), and a stale
      // list re-fills the edit form with the old is_test, so a second save undoes the first.
      const cohortsRes = await fetch(
        `/api/lab-management/cohorts?activeOnly=${!showInactive && !showArchived}&include_archived=${showArchived}&include_external=true&fresh=${Date.now()}`,
        { cache: 'no-store' }
      );
      const cohortsData = await cohortsRes.json();
      if (cohortsData.success) {
        setCohorts(cohortsData.cohorts);
      }
    } catch (error) {
      console.error('Error fetching data:', error);
    }
    setLoading(false);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createProgramId || !createCohortNumber) {
      alert('Program and cohort number are required');
      return;
    }

    setCreating(true);
    try {
      const res = await fetch('/api/lab-management/cohorts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          program_id: createProgramId,
          cohort_number: parseFloat(createCohortNumber),
          start_date: createStartDate || null,
          expected_end_date: createEndDate || null,
          current_semester: hasTemplates(createProgramId) && createSemester !== '' ? createSemester : null,
          is_test: createIsTest,
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCohorts([data.cohort, ...cohorts]);

        // Auto-generate lab days if enabled
        const templateProgram = getTemplateProgram(createProgramId);
        if (autoGenerate && templateProgram && createSemester !== '' && createStartDate) {
          try {
            const applyRes = await fetch('/api/admin/lab-templates/apply', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                cohort_id: data.cohort.id,
                program: templateProgram,
                semester: createSemester,
                start_date: createStartDate,
                skip_existing: true,
              }),
            });

            const applyData = await applyRes.json();
            if (applyData.success) {
              setGenerateResult({
                success: true,
                created_count: applyData.created_count,
                skipped_count: applyData.skipped_count,
              });
            } else {
              setGenerateResult({ success: false, error: applyData.error });
            }
          } catch (genErr) {
            console.error('Error auto-generating lab days:', genErr);
            setGenerateResult({ success: false, error: 'Failed to generate lab days' });
          }
        }

        setShowCreateForm(false);
        setCreateCohortNumber('');
        setCreateStartDate('');
        setCreateEndDate('');
        setCreateSemester('');
        setAutoGenerate(false);
      } else {
        alert('Failed to create cohort: ' + data.error);
      }
    } catch (error) {
      console.error('Error creating cohort:', error);
      alert('Failed to create cohort');
    }
    setCreating(false);
  };

  const startEdit = (cohort: Cohort) => {
    setEditingId(cohort.id);
    setEditStartDate(cohort.start_date || '');
    setEditEndDate(cohort.expected_end_date || '');
    setEditSemester(cohort.current_semester ?? '');
    setEditTrackClinical(cohort.track_clinical_hours ?? false);
    setEditIsTest(cohort.is_test ?? false);
  };

  const handleAddTestStudent = async (cohort: Cohort) => {
    const label = `${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}`;
    let count = 1;
    if (cohort.is_test) {
      const raw = prompt(`Generate test roster for ${label}. How many test students?`, '5');
      if (raw === null) return;
      count = Math.min(Math.max(parseInt(raw, 10) || 1, 1), 30);
    } else if (!confirm(`Add one test student to ${label}? It sees this cohort's labs but never counts toward any real total.`)) {
      return;
    }
    setAddingTestStudentId(cohort.id);
    try {
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}/test-student`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count }),
      });
      const data = await res.json();
      if (!data.success) alert('Failed to add test student: ' + (data.error || 'unknown error'));
      else alert(`Added ${data.students?.length ?? count} test student(s) to ${label}.`);
    } catch {
      alert('Failed to add test student');
    }
    setAddingTestStudentId(null);
  };

  const cancelEdit = () => {
    setTestFlagPrompt(null);
    setTestFlagNote(null);
    setEditingId(null);
    setEditStartDate('');
    setEditEndDate('');
    setEditSemester('');
    setEditTrackClinical(false);
    setEditIsTest(false);
  };

  // Step 1 of save: if the test tick changed on a group that has students, ask (in the page) whether
  // the students follow. Otherwise save straight away, exactly as before.
  const handleSaveEdit = async (cohortId: string) => {
    const cohort = cohorts.find(c => c.id === cohortId);
    const flagChanged = !!cohort && editIsTest !== (cohort.is_test ?? false);
    setTestFlagNote(null);
    if (flagChanged && cohort && cohort.student_count > 0 && userRole && hasMinRole(userRole, 'admin')) {
      setSaving(true);
      let loadError: string | null = null;
      try {
        const res = await fetch(`/api/lab-management/cohorts/${cohortId}?students=1&fresh=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json();
        if (res.ok && data.success && Array.isArray(data.students)) {
          const plan = planStudentFlagChange(data.students, editIsTest);
          if (plan.toChange.length > 0) {
            setTestFlagPrompt({
              cohortId,
              nextIsTest: editIsTest,
              changing: plan.toChange,
              ticked: plan.toChange.map((st) => st.id),
              alreadyMatching: plan.alreadyMatching,
              error: null,
            });
            setSaving(false);
            return;
          }
          // Read worked and nobody would change: nothing to ask, save the group as before.
        } else {
          loadError = 'load';
        }
      } catch (error) {
        console.error('Error loading group students for test flag prompt:', error);
        loadError = 'load';
      }
      setSaving(false);
      if (loadError) {
        setTestFlagNote({ cohortId, text: "Could not load this group's students. Nothing was saved. Try again." });
        return;
      }
    }
    await saveEdit(cohortId, null);
  };

  const saveEdit = async (cohortId: string, studentIds: string[] | null) => {
    const priorPrompt = testFlagPrompt && testFlagPrompt.cohortId === cohortId ? testFlagPrompt : null;
    setTestFlagPrompt(null);
    setTestFlagNote(null);
    setSaving(true);
    try {
      const cohort = cohorts.find(c => c.id === cohortId);
      const isPM = cohort && (cohort.program.abbreviation === 'PM' || cohort.program.abbreviation === 'PMD');

      const res = await fetch(`/api/lab-management/cohorts/${cohortId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start_date: editStartDate || null,
          expected_end_date: editEndDate || null,
          current_semester: isPM && editSemester !== '' ? editSemester : null,
          track_clinical_hours: editTrackClinical,
          is_test: editIsTest,
          ...(studentIds ? { apply_to_students: true, student_ids: studentIds } : {}),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setCohorts(cohorts.map(c => c.id === cohortId ? { ...c, ...data.cohort } : c));
        const flagChanged = !!cohort && editIsTest !== (cohort.is_test ?? false);
        if (data.students_error) {
          // Group saved, students not changed: keep the question open (same ticks) with the error in it,
          // so the same button sends the students request again. The group update is safe to repeat.
          if (priorPrompt) {
            setTestFlagPrompt({ ...priorPrompt, error: data.students_error + ' Press the button to try the students again.' });
          } else {
            setTestFlagNote({ cohortId, text: data.students_error });
          }
        } else if (flagChanged && !studentIds && userRole && !hasMinRole(userRole, 'admin')) {
          // Keep the form open so the line stays visible (the note renders inside the form).
          setTestFlagNote({ cohortId, text: 'The group is marked. Its students were not changed; an admin can do that here.' });
        } else {
          setEditingId(null);
        }
      } else {
        alert('Failed to update: ' + data.error);
      }
    } catch (error) {
      console.error('Error updating:', error);
      alert('Failed to update');
    }
    setSaving(false);
  };

  const handleToggleActive = async (cohort: Cohort) => {
    const action = cohort.is_active ? 'deactivate' : 'activate';
    if (!confirm(`Are you sure you want to ${action} ${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !cohort.is_active }),
      });

      const data = await res.json();
      if (data.success) {
        if (showInactive) {
          setCohorts(cohorts.map(c => c.id === cohort.id ? { ...c, is_active: !cohort.is_active } : c));
        } else {
          setCohorts(cohorts.filter(c => c.id !== cohort.id));
        }
      }
    } catch (error) {
      console.error('Error toggling active:', error);
    }
  };

  // Cohort-level "graduated" status — pulls the whole cohort out of the
  // active S1-S4 phase view on the clinical overview hub into a separate
  // Graduated section, still reachable. Distinct from per-student
  // graduation (students.status) — a cohort can have individually-graduated
  // students well before the cohort itself is marked graduated. Not the
  // same as archiving (is_archived), which stays the separate final
  // "put away" step.
  const handleToggleGraduated = async (cohort: Cohort) => {
    const graduating = cohort.status !== 'graduated';
    const label = `${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}`;

    try {
      if (graduating) {
        // "Graduate cohort": marks the cohort graduated AND every student still
        // active in it (students who already finished keep their own dates).
        const prev = await fetch(`/api/lab-management/cohorts/${cohort.id}/graduate`);
        const prevData = await prev.json();
        if (!prevData.success) {
          alert('Failed to load students: ' + (prevData.error || 'unknown error'));
          return;
        }
        const remaining: { first_name: string; last_name: string }[] = prevData.students || [];
        const names = remaining.map(s => `${s.first_name} ${s.last_name}`).join(', ');
        const endDate = prompt(
          `Graduate ${label}?\n\n` +
            (remaining.length
              ? `${remaining.length} active student${remaining.length === 1 ? '' : 's'} will be marked graduated:\n${names}\n\n`
              : 'No active students remain in this group.\n\n') +
            'Graduation date (YYYY-MM-DD):',
          new Date().toISOString().slice(0, 10)
        );
        if (endDate === null) return;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())) {
          alert('Enter the date as YYYY-MM-DD.');
          return;
        }
        const res = await fetch(`/api/lab-management/cohorts/${cohort.id}/graduate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ end_date: endDate.trim() }),
        });
        const data = await res.json();
        if (data.success) {
          setCohorts(cohorts.map(c => c.id === cohort.id ? { ...c, status: 'graduated' } : c));
        } else {
          alert('Failed to graduate: ' + data.error);
        }
        return;
      }

      // Un-graduate returns the cohort only; students are re-activated one at a
      // time from their own page (Re-enroll) so nobody is flipped by guesswork.
      if (!confirm(`Un-graduate (return to active) ${label}? Students stay as they are.`)) return;
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'active' }),
      });
      const data = await res.json();
      if (data.success) {
        setCohorts(cohorts.map(c => c.id === cohort.id ? { ...c, status: 'active' } : c));
      } else {
        alert('Failed to update: ' + data.error);
      }
    } catch (error) {
      console.error('Error toggling graduated status:', error);
    }
  };

  // Admin-only, test cohorts only: dry run for exact counts, confirm, then one-transaction purge (archived first).
  const handleClearTestData = async (cohort: Cohort) => {
    const label = `${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}`;
    try {
      const dry = await (await fetch(`/api/lab-management/cohorts/${cohort.id}/clear-test-data`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dry_run: true }),
      })).json();
      if (!dry.success) { alert(dry.error || 'Could not check this cohort'); return; }
      const lines = Object.entries(dry.counts as Record<string, number>).map(([t, n]) => `  ${n} ${t.replace(/_/g, ' ')}`).join('\n');
      if (!confirm(`Remove ${label} and everything under it?\n\n${lines || '  (no rows)'}\n\nA copy of every removed row is kept in the deleted-records archive. Google Calendar is not touched.`)) return;
      const res = await (await fetch(`/api/lab-management/cohorts/${cohort.id}/clear-test-data`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      })).json();
      if (res.success) setCohorts(prev => prev.filter(c => c.id !== cohort.id));
      else alert(res.error || 'Failed to clear test data');
    } catch (error) {
      console.error('Error clearing test data:', error);
      alert('Failed to clear test data');
    }
  };

  const handleDelete = async (cohort: Cohort) => {
    if (cohort.student_count > 0 && !cohort.is_test) {
      alert(`Cannot delete ${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)} because it has ${cohort.student_count} students. Remove students first or mark as inactive.`);
      return;
    }

    if (!confirm(`Are you sure you want to delete ${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}? This cannot be undone.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (data.success) {
        setCohorts(cohorts.filter(c => c.id !== cohort.id));
      } else {
        alert('Failed to delete: ' + data.error);
      }
    } catch (error) {
      console.error('Error deleting:', error);
      alert('Failed to delete');
    }
  };

  const handleArchive = async (cohort: Cohort) => {
    const label = `${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}`;
    if (!confirm(`Archive ${label}?\n\nThis will hide the cohort from default views and prevent editing. You can unarchive it later.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}/archive`, {
        method: 'POST',
      });
      const data = await res.json();
      if (data.success) {
        if (!showArchived) {
          setCohorts(cohorts.filter(c => c.id !== cohort.id));
        } else {
          setCohorts(cohorts.map(c => c.id === cohort.id ? { ...c, ...data.cohort } : c));
        }
      } else {
        alert('Failed to archive: ' + data.error);
      }
    } catch (error) {
      console.error('Error archiving cohort:', error);
      alert('Failed to archive cohort');
    }
  };

  const handleUnarchive = async (cohort: Cohort) => {
    const label = `${cohort.program.abbreviation} Group ${formatCohortNumber(cohort.cohort_number)}`;
    if (!confirm(`Unarchive ${label}? It will become visible in normal cohort views again.`)) {
      return;
    }

    try {
      const res = await fetch(`/api/lab-management/cohorts/${cohort.id}/archive`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setCohorts(cohorts.map(c => c.id === cohort.id ? { ...c, is_archived: false, archived_at: null, archived_by: null } : c));
      } else {
        alert('Failed to unarchive: ' + data.error);
      }
    } catch (error) {
      console.error('Error unarchiving cohort:', error);
      alert('Failed to unarchive cohort');
    }
  };

  // Group cohorts by program
  const cohortsByProgram = programs.map(program => ({
    program,
    cohorts: cohorts.filter(c => c.program.id === program.id),
  }));

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!session) return null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
      {/* Header */}
      <div className="bg-white dark:bg-gray-800 shadow-sm">
        <div className="max-w-screen-2xl mx-auto px-4 py-6">
          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400 mb-1">
            <Link href="/" className="hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1">
              <Home className="w-3 h-3" />
              Home
            </Link>
            <ChevronRight className="w-4 h-4" />
            <Link href="/academics" className="hover:text-blue-600 dark:hover:text-blue-400">Academics</Link>
            <ChevronRight className="w-4 h-4" />
            <span className="dark:text-gray-300">Cohorts</span>
          </div>
          <div className="flex items-center justify-between">
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Manage Cohorts</h1>
            <button
              onClick={() => setShowCreateForm(!showCreateForm)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700"
            >
              <Plus className="w-5 h-5" />
              New Cohort
            </button>
          </div>
        </div>
      </div>

      <main className="max-w-screen-2xl mx-auto px-4 py-6 space-y-6">
        {/* Create Form */}
        {showCreateForm && (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Create New Cohort</h2>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Program</label>
                  <select
                    value={createProgramId}
                    onChange={(e) => {
                      setCreateProgramId(e.target.value);
                      if (!hasTemplates(e.target.value)) setCreateSemester('');
                    }}
                    className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                  >
                    {programs.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Group Number</label>
                  <input
                    type="number"
                    min="1"
                    value={createCohortNumber}
                    onChange={(e) => setCreateCohortNumber(e.target.value)}
                    placeholder="e.g., 14"
                    required
                    className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Semester</label>
                  {hasTemplates(createProgramId) ? (
                    <select
                      value={createSemester}
                      onChange={(e) => setCreateSemester(e.target.value ? parseInt(e.target.value) : '')}
                      className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                    >
                      <option value="">Select...</option>
                      {PM_SEMESTERS.map(s => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg bg-gray-100 dark:bg-gray-600 text-gray-500 dark:text-gray-400">
                      N/A
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={createStartDate}
                    onChange={(e) => setCreateStartDate(e.target.value)}
                    className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">End Date</label>
                  <input
                    type="date"
                    value={createEndDate}
                    onChange={(e) => setCreateEndDate(e.target.value)}
                    className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={createIsTest}
                  onChange={(e) => setCreateIsTest(e.target.checked)}
                  className="rounded border-gray-300 dark:border-gray-600 text-amber-600"
                />
                Test cohort (for testing only, not real students)
              </label>
              {/* Auto-generate lab days checkbox (PM programs with semester and start date) */}
              {hasTemplates(createProgramId) && createSemester !== '' && createStartDate && (
                <div className="flex items-start gap-3 p-3 bg-indigo-50 dark:bg-indigo-900/20 border border-indigo-200 dark:border-indigo-800 rounded-lg">
                  <input
                    type="checkbox"
                    id="autoGenerate"
                    checked={autoGenerate}
                    onChange={(e) => setAutoGenerate(e.target.checked)}
                    className="mt-1 rounded border-gray-300 dark:border-gray-600 text-indigo-600"
                  />
                  <label htmlFor="autoGenerate" className="text-sm">
                    <span className="font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                      <Wand2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Auto-generate lab days from templates
                    </span>
                    <span className="text-gray-500 dark:text-gray-400 block mt-0.5">
                      Create all lab days for Semester {createSemester} starting {new Date(createStartDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </label>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setShowCreateForm(false); setGenerateResult(null); setCreateIsTest(false); }}
                  className="px-4 py-2 border dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400"
                >
                  {creating && <Loader2 className="w-4 h-4 animate-spin" />}
                  {creating ? (autoGenerate ? 'Creating & Generating...' : 'Creating...') : (autoGenerate ? 'Create & Generate Labs' : 'Create Cohort')}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Filter */}
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="rounded border-gray-300 dark:border-gray-600"
            />
            Show inactive cohorts
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-gray-300 dark:border-gray-600"
            />
            Show archived cohorts
          </label>
        </div>

        {/* Auto-generate result banner */}
        {generateResult && (
          <div className={`p-4 rounded-lg border flex items-start gap-3 ${
            generateResult.success
              ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'
              : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800'
          }`}>
            {generateResult.success ? (
              <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 mt-0.5 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5 flex-shrink-0" />
            )}
            <div className="flex-1">
              <p className={`font-medium ${
                generateResult.success ? 'text-green-800 dark:text-green-200' : 'text-red-800 dark:text-red-200'
              }`}>
                {generateResult.success
                  ? `Created ${generateResult.created_count} lab days from templates`
                  : `Lab day generation failed: ${generateResult.error}`}
              </p>
              {generateResult.success && generateResult.skipped_count !== undefined && generateResult.skipped_count > 0 && (
                <p className="text-sm text-green-600 dark:text-green-400 mt-1">
                  {generateResult.skipped_count} existing lab days skipped
                </p>
              )}
            </div>
            <button
              onClick={() => setGenerateResult(null)}
              className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Cohorts by Program */}
        {cohortsByProgram.map(({ program, cohorts: programCohorts }) => (
          <div key={program.id} className="bg-white dark:bg-gray-800 rounded-lg shadow">
            <div className="p-4 border-b dark:border-gray-700 bg-gray-50 dark:bg-gray-700">
              <h2 className="font-semibold text-gray-900 dark:text-white">{program.name}</h2>
            </div>

            {programCohorts.length === 0 ? (
              <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                No {showInactive ? '' : 'active '}cohorts for {program.name}
              </div>
            ) : (
              <div className="divide-y dark:divide-gray-700">
                {programCohorts.map(cohort => (
                  <div key={cohort.id} className={`p-4 ${cohort.is_archived ? 'bg-amber-50/50 dark:bg-amber-900/10 opacity-75' : !cohort.is_active ? 'bg-gray-50 dark:bg-gray-700/50 opacity-75' : ''}`}>
                    {editingId === cohort.id ? (
                      // Edit mode
                      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center">
                        <div className="font-medium text-gray-900 dark:text-white min-w-[120px]">
                          {program.abbreviation} Group {formatCohortNumber(cohort.cohort_number)}
                        </div>
                        <div className="flex flex-wrap gap-2 flex-1 items-center">
                          {(program.abbreviation === 'PM' || program.abbreviation === 'PMD') ? (
                            <select
                              value={editSemester}
                              onChange={(e) => setEditSemester(e.target.value ? parseInt(e.target.value) : '')}
                              className="px-2 py-1 border dark:border-gray-600 rounded text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                            >
                              <option value="">No Semester</option>
                              {PM_SEMESTERS.map(s => (
                                <option key={s.value} value={s.value}>{s.label}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="px-2 py-1 text-sm text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-600 rounded">
                              N/A
                            </span>
                          )}
                          <input
                            type="date"
                            value={editStartDate}
                            onChange={(e) => setEditStartDate(e.target.value)}
                            className="px-2 py-1 border dark:border-gray-600 rounded text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                            placeholder="Start date"
                          />
                          <span className="text-gray-500 dark:text-gray-400">to</span>
                          <input
                            type="date"
                            value={editEndDate}
                            onChange={(e) => setEditEndDate(e.target.value)}
                            className="px-2 py-1 border dark:border-gray-600 rounded text-sm text-gray-900 dark:text-white bg-white dark:bg-gray-700"
                            placeholder="End date"
                          />
                          <label className="flex items-center gap-1.5 px-2 py-1 rounded text-sm cursor-pointer select-none whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={editTrackClinical}
                              onChange={(e) => setEditTrackClinical(e.target.checked)}
                              className="rounded border-gray-300 dark:border-gray-600 text-emerald-600"
                            />
                            <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-gray-700 dark:text-gray-300">Track Clinical</span>
                          </label>
                          <label className="flex items-center gap-1.5 px-2 py-1 rounded text-sm cursor-pointer select-none whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={editIsTest}
                              onChange={(e) => setEditIsTest(e.target.checked)}
                              className="rounded border-gray-300 dark:border-gray-600 text-amber-600"
                            />
                            <span className="text-gray-700 dark:text-gray-300">Test cohort</span>
                          </label>
                        </div>
                        {testFlagNote && testFlagNote.cohortId === cohort.id && (
                          <p className="basis-full text-sm text-amber-800 dark:text-amber-300">{testFlagNote.text}</p>
                        )}
                        {testFlagPrompt && testFlagPrompt.cohortId === cohort.id && (
                          <div className="basis-full rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-gray-800 dark:text-gray-200">
                            <p className="font-medium">
                              {testFlagPrompt.nextIsTest
                                ? `Also mark ${testFlagPrompt.changing.length} of this group's students as test students?`
                                : `Also take ${testFlagPrompt.changing.length} of this group's students off the test list?`}
                            </p>
                            {testFlagPrompt.error && (
                              <p className="mt-1 text-red-700 dark:text-red-400">{testFlagPrompt.error}</p>
                            )}
                            {testFlagPrompt.alreadyMatching > 0 && (
                              <p className="mt-1 text-gray-600 dark:text-gray-400">
                                {testFlagPrompt.alreadyMatching} already match and are left alone.
                              </p>
                            )}
                            <div className="mt-2 grid grid-cols-3 max-md:grid-cols-1 gap-x-4">
                              {testFlagPrompt.changing.map((st) => (
                                <label key={st.id} className="flex items-center gap-2 min-h-[44px] cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={testFlagPrompt.ticked.includes(st.id)}
                                    onChange={(e) =>
                                      setTestFlagPrompt({
                                        ...testFlagPrompt,
                                        ticked: e.target.checked
                                          ? [...testFlagPrompt.ticked, st.id]
                                          : testFlagPrompt.ticked.filter((x) => x !== st.id),
                                      })
                                    }
                                    className="w-5 h-5 rounded border-gray-300 dark:border-gray-600 text-amber-600"
                                  />
                                  <span>{studentDisplayName(st)}</span>
                                </label>
                              ))}
                            </div>
                            <div className="mt-2 flex gap-2">
                              <button
                                onClick={() => saveEdit(cohort.id, testFlagPrompt.ticked)}
                                disabled={saving}
                                className="min-h-[44px] px-4 rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
                              >
                                {testFlagPrompt.ticked.length > 0 ? `Save and change ${testFlagPrompt.ticked.length}` : 'Save group only'}
                              </button>
                              <button
                                onClick={() => setTestFlagPrompt(null)}
                                className="min-h-[44px] px-4 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700"
                              >
                                Back
                              </button>
                            </div>
                          </div>
                        )}
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleSaveEdit(cohort.id)}
                            disabled={saving}
                            className="p-2 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30 rounded"
                          >
                            <Check className="w-5 h-5" />
                          </button>
                          <button
                            onClick={cancelEdit}
                            className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                          >
                            <X className="w-5 h-5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      // View mode
                      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div>
                            <div className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                              {program.abbreviation} Group {formatCohortNumber(cohort.cohort_number)}
                              {(program.abbreviation === 'PM' || program.abbreviation === 'PMD') && cohort.current_semester && (
                                <span className="px-2 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 text-xs rounded font-semibold">
                                  S{cohort.current_semester}
                                </span>
                              )}
                              {(program.abbreviation !== 'PM' && program.abbreviation !== 'PMD') && (
                                <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400 text-xs rounded">
                                  N/A
                                </span>
                              )}
                              {/*
                                Semester phase badges (PM only).
                                Prior version showed a green "Clinical" tag
                                whenever track_clinical_hours was true, which
                                is enabled for every PM cohort at all times -
                                so the badge appeared on S1/S2 cohorts that
                                aren't actually in the clinical phase.
                                Repurposed now as a proper phase indicator:
                                  S3 → green "Clinical"  (clinical rotations)
                                  S4 → blue  "Internship" (field internships)
                                Other semesters show only the S{n} badge.
                              */}
                              {(program.abbreviation === 'PM' || program.abbreviation === 'PMD') &&
                                cohort.current_semester === 3 && (
                                  <span
                                    className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-xs rounded flex items-center gap-1"
                                    title="Semester 3 - clinical rotations"
                                  >
                                    <Activity className="w-3 h-3" />
                                    Clinical
                                  </span>
                                )}
                              {(program.abbreviation === 'PM' || program.abbreviation === 'PMD') &&
                                cohort.current_semester === 4 && (
                                  <span
                                    className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 text-xs rounded flex items-center gap-1"
                                    title="Semester 4 - field internship"
                                  >
                                    <Briefcase className="w-3 h-3" />
                                    Internship
                                  </span>
                                )}
                              {cohort.is_test && (
                                <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs rounded font-semibold">
                                  Test
                                </span>
                              )}
                              {!cohort.is_active && !cohort.is_archived && (
                                <span className="px-2 py-0.5 bg-gray-200 dark:bg-gray-600 text-gray-600 dark:text-gray-300 text-xs rounded">
                                  Inactive
                                </span>
                              )}
                              {cohort.is_archived && (
                                <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs rounded flex items-center gap-1">
                                  <Archive className="w-3 h-3" />
                                  Archived
                                </span>
                              )}
                              {cohort.status === 'graduated' && (
                                <span className="px-2 py-0.5 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-400 text-xs rounded flex items-center gap-1">
                                  <GraduationCap className="w-3 h-3" />
                                  Graduated
                                </span>
                              )}
                            </div>
                            <div className="text-sm text-gray-600 dark:text-gray-400 flex items-center gap-3 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Users className="w-4 h-4" />
                                {cohort.student_count} students
                              </span>
                              {(cohort.start_date || cohort.expected_end_date) && (
                                <span className="flex items-center gap-1">
                                  <Calendar className="w-4 h-4" />
                                  {cohort.start_date ? new Date(cohort.start_date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '?'}
                                  {' - '}
                                  {cohort.expected_end_date ? new Date(cohort.expected_end_date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '?'}
                                </span>
                              )}
                              {cohort.archived_at && (
                                <span className="flex items-center gap-1 text-amber-600 dark:text-amber-400">
                                  <Archive className="w-3 h-3" />
                                  Archived {new Date(cohort.archived_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <Link
                            href={`/academics/cohorts/${cohort.id}`}
                            className="px-3 py-1 text-sm text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded"
                          >
                            Open Hub
                          </Link>
                          {!cohort.is_archived && (
                            <>
                              <button
                                onClick={() => startEdit(cohort)}
                                className="p-2 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded"
                                title="Edit dates"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleToggleGraduated(cohort)}
                                className={`p-2 rounded ${cohort.status === 'graduated' ? 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30' : 'text-gray-500 dark:text-gray-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-400'}`}
                                title={cohort.status === 'graduated' ? 'Un-graduate (return to active)' : 'Mark as graduated'}
                              >
                                <GraduationCap className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleToggleActive(cohort)}
                                className={`p-2 rounded ${cohort.is_active ? 'text-yellow-600 dark:text-yellow-400 hover:bg-yellow-50 dark:hover:bg-yellow-900/30' : 'text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30'}`}
                                title={cohort.is_active ? 'Deactivate' : 'Activate'}
                              >
                                {cohort.is_active ? <X className="w-4 h-4" /> : <Check className="w-4 h-4" />}
                              </button>
                            </>
                          )}
                          {userRole && hasMinRole(userRole, 'admin') && cohort.is_test && (
                            <button
                              onClick={() => handleClearTestData(cohort)}
                              className="px-2 py-1.5 min-h-[36px] text-xs text-red-700 dark:text-red-300 border border-red-300 dark:border-red-700 rounded hover:bg-red-50 dark:hover:bg-red-900/30 whitespace-nowrap"
                              title="Remove this test cohort and everything under it"
                            >
                              Clear test data
                            </button>
                          )}
                          {userRole && hasMinRole(userRole, 'admin') && !cohort.is_archived && (
                            <button
                              onClick={() => handleAddTestStudent(cohort)}
                              disabled={addingTestStudentId === cohort.id}
                              className="px-2 py-1.5 min-h-[36px] text-xs text-gray-700 dark:text-gray-300 border dark:border-gray-600 rounded hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 whitespace-nowrap"
                              title={cohort.is_test ? 'Generate test roster' : 'Add test student'}
                            >
                              {cohort.is_test ? 'Generate test roster' : 'Add test student'}
                            </button>
                          )}
                          {userRole && canManageCohorts(userRole) && (
                            <>
                              {cohort.is_archived ? (
                                <button
                                  onClick={() => handleUnarchive(cohort)}
                                  className="p-2 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded"
                                  title="Unarchive cohort"
                                >
                                  <ArchiveRestore className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  onClick={() => handleArchive(cohort)}
                                  className="p-2 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/30 rounded"
                                  title="Archive cohort"
                                >
                                  <Archive className="w-4 h-4" />
                                </button>
                              )}
                              {!cohort.is_archived && (
                                <button
                                  onClick={() => handleDelete(cohort)}
                                  className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30 rounded"
                                  title="Delete"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </main>
    </div>
  );
}
