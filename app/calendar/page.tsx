'use client';

import { useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useCallback, useMemo, Suspense } from 'react';
import Link from 'next/link';
import {
  ChevronRight,
  ChevronLeft,
  Calendar as CalendarIcon,
  List,
  Grid3X3,
  LayoutGrid,
  GraduationCap,
  Filter,
  Printer,
  Clock,
  Users,
  MapPin,
  Eye,
  ArrowRight,
  AlertTriangle,
  CalendarSearch,
  Download,
  X,
  Check,
} from 'lucide-react';
import ConflictPanel from '@/components/calendar/ConflictPanel';
import SlotFinderPanel from '@/components/calendar/SlotFinderPanel';
import EventDetailPanel from '@/components/calendar/EventDetailPanel';
import DayNoteSlot from '@/components/DayNoteSlot';
import { useNoClassDays } from '@/lib/use-no-class-days';

// ── Types ──────────────────────────────────────────────────────────────

interface CalendarEvent {
  id: string;
  source: 'planner' | 'lab_day' | 'lvfr' | 'clinical' | 'shift' | 'meeting';
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  program?: 'paramedic' | 'emt' | 'aemt' | 'lvfr' | 'other';
  color: string;
  cohort_number?: number;
  instructor_names?: string[];
  room?: string;
  linked_id?: string;
  linked_url?: string;
  event_type: 'class' | 'lab' | 'exam' | 'clinical' | 'shift' | 'meeting' | 'other';
  status?: 'draft' | 'published' | 'cancelled';
  content_notes?: string;
  linked_lab_day_id?: string;
  metadata?: Record<string, unknown>;
}

type ViewMode = 'week' | 'month' | 'list';
// Phase 2 filterable view set on the unified calendar. Each preset sets a
// combination of program + event-type filters (and, for 'cohort'/'instructor',
// an extra selector). 'all' = full master.
type PresetView = 'all' | 'instructor' | 'labs' | 'cohort' | 'medic' | 'didactic';

const PRESET_BUTTONS: { key: PresetView; label: string }[] = [
  { key: 'all', label: 'Full Master' },
  { key: 'labs', label: 'Lab-only' },
  { key: 'cohort', label: 'Cohort' },
  { key: 'medic', label: 'Medic-only' },
  { key: 'didactic', label: 'Didactic-only' },
  { key: 'instructor', label: 'By Instructor' },
];

const PROGRAMS = ['paramedic', 'emt', 'aemt', 'lvfr'] as const;
const EVENT_TYPES = ['class', 'lab', 'clinical', 'exam', 'shift'] as const;

const PROGRAM_LABELS: Record<string, string> = {
  paramedic: 'Paramedic',
  emt: 'EMT',
  aemt: 'AEMT',
  lvfr: 'LVFR',
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  class: 'Classes',
  lab: 'Labs',
  clinical: 'Clinical',
  exam: 'Exams',
  shift: 'Shifts',
};

const PROGRAM_COLORS: Record<string, string> = {
  paramedic: '#3B82F6',
  emt: '#22C55E',
  aemt: '#F59E0B',
  lvfr: '#F97316',
  other: '#6B7280',
};

// ── Utility functions ──────────────────────────────────────────────────

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatTime(timeStr: string): string {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${hour12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function getMonday(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function toDateStr(date: Date): string {
  return date.toISOString().split('T')[0];
}

function getMonthDays(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const startDay = first.getDay();
  const start = addDays(first, -startDay);
  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    days.push(addDays(start, i));
  }
  return days;
}

function timeToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const parts = timeStr.split(':').map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

// ── Overlap layout algorithm (Google Calendar-style side-by-side) ──────

interface LayoutInfo {
  _column: number;
  _totalColumns: number;
}

function layoutEvents(events: CalendarEvent[]): (CalendarEvent & LayoutInfo)[] {
  if (events.length === 0) return [];

  // Sort by start time, then longer events first
  const sorted = [...events].sort((a, b) =>
    a.start_time.localeCompare(b.start_time) ||
    (timeToMinutes(b.end_time) - timeToMinutes(b.start_time)) -
    (timeToMinutes(a.end_time) - timeToMinutes(a.start_time))
  );

  // Build overlap groups: sets of events that all transitively overlap
  const groups: CalendarEvent[][] = [];
  let currentGroup: CalendarEvent[] = [];
  let groupEnd = '';

  for (const event of sorted) {
    if (currentGroup.length === 0 || event.start_time < groupEnd) {
      currentGroup.push(event);
      if (event.end_time > groupEnd) groupEnd = event.end_time;
    } else {
      groups.push(currentGroup);
      currentGroup = [event];
      groupEnd = event.end_time;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  // For each group, assign columns greedily
  const result: (CalendarEvent & LayoutInfo)[] = [];

  for (const group of groups) {
    const columns: { endTime: string }[] = [];

    for (const event of group) {
      let placed = false;
      for (let col = 0; col < columns.length; col++) {
        if (columns[col].endTime <= event.start_time) {
          columns[col].endTime = event.end_time;
          result.push({ ...event, _column: col, _totalColumns: 0 });
          placed = true;
          break;
        }
      }
      if (!placed) {
        result.push({ ...event, _column: columns.length, _totalColumns: 0 });
        columns.push({ endTime: event.end_time });
      }
    }

    // Set totalColumns for all events in this group
    const totalCols = columns.length;
    for (let i = result.length - group.length; i < result.length; i++) {
      result[i]._totalColumns = totalCols;
    }
  }

  return result;
}

// ── Export Dropdown ────────────────────────────────────────────────────

interface CohortOption {
  id: string;
  cohort_number: number;
  program?: { abbreviation?: string; name?: string };
  start_date?: string;
  end_date?: string;
}

interface SemesterOption {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  is_active: boolean;
}

interface ExportDropdownProps {
  dateRange: { start: string; end: string };
  activePrograms: Set<string>;
  activeEventTypes: Set<string>;
  selectedInstructor: string;
  onClose: () => void;
}

function ExportDropdown({ dateRange, activePrograms, activeEventTypes, selectedInstructor, onClose }: ExportDropdownProps) {
  const [exportMode, setExportMode] = useState<'current' | 'cohort' | 'all-cohorts' | 'semester' | 'custom'>('current');
  const [exportStartDate, setExportStartDate] = useState(dateRange.start);
  const [exportEndDate, setExportEndDate] = useState(dateRange.end);
  const [exportPrograms, setExportPrograms] = useState<Set<string>>(new Set(activePrograms));

  // Cohort and semester data for quick-export options
  const [cohorts, setCohorts] = useState<CohortOption[]>([]);
  const [semesters, setSemesters] = useState<SemesterOption[]>([]);
  const [selectedCohortId, setSelectedCohortId] = useState<string>('');
  const [selectedSemesterId, setSelectedSemesterId] = useState<string>('');
  const [loadingOptions, setLoadingOptions] = useState(true);

  useEffect(() => {
    setExportStartDate(dateRange.start);
    setExportEndDate(dateRange.end);
    setExportPrograms(new Set(activePrograms));
  }, [dateRange, activePrograms]);

  // Fetch cohorts and semesters when dropdown opens
  useEffect(() => {
    let cancelled = false;
    async function fetchOptions() {
      setLoadingOptions(true);
      try {
        const [cohortRes, semesterRes] = await Promise.all([
          fetch('/api/lab-management/cohorts?activeOnly=true'),
          fetch('/api/scheduling/planner/semesters?active_only=false'),
        ]);
        const cohortData = await cohortRes.json();
        const semesterData = await semesterRes.json();
        if (cancelled) return;
        if (cohortData.cohorts) {
          setCohorts(cohortData.cohorts);
          if (cohortData.cohorts.length > 0) {
            setSelectedCohortId(cohortData.cohorts[0].id);
          }
        }
        if (semesterData.semesters) {
          setSemesters(semesterData.semesters);
          // Default to the active semester or most recent
          const active = semesterData.semesters.find((s: SemesterOption) => s.is_active);
          if (active) setSelectedSemesterId(active.id);
          else if (semesterData.semesters.length > 0) setSelectedSemesterId(semesterData.semesters[0].id);
        }
      } catch {
        // Options unavailable — fall back to current/custom modes
      } finally {
        if (!cancelled) setLoadingOptions(false);
      }
    }
    fetchOptions();
    return () => { cancelled = true; };
  }, []);

  const toggleExportProgram = (prog: string) => {
    setExportPrograms(prev => {
      const next = new Set(prev);
      if (next.has(prog)) next.delete(prog);
      else next.add(prog);
      return next;
    });
  };

  const handleDownload = () => {
    const params = new URLSearchParams();

    if (exportMode === 'cohort') {
      // Export lab days for a specific cohort — use wide date range
      const cohort = cohorts.find(c => c.id === selectedCohortId);
      params.set('start_date', cohort?.start_date || '2020-01-01');
      params.set('end_date', cohort?.end_date || '2030-12-31');
      params.set('cohort_id', selectedCohortId);
      params.set('event_types', 'lab');
    } else if (exportMode === 'all-cohorts') {
      // Export all active cohort lab days — use wide date range covering all active cohorts
      const today = new Date().toISOString().split('T')[0];
      const yearFromNow = new Date(Date.now() + 365 * 86400000).toISOString().split('T')[0];
      // Find earliest start and latest end across all active cohorts
      let earliest = today;
      let latest = yearFromNow;
      for (const c of cohorts) {
        if (c.start_date && c.start_date < earliest) earliest = c.start_date;
        if (c.end_date && c.end_date > latest) latest = c.end_date;
      }
      params.set('start_date', earliest);
      params.set('end_date', latest);
      params.set('event_types', 'lab');
    } else if (exportMode === 'semester') {
      const semester = semesters.find(s => s.id === selectedSemesterId);
      if (semester) {
        params.set('start_date', semester.start_date);
        params.set('end_date', semester.end_date);
      }
    } else if (exportMode === 'custom') {
      params.set('start_date', exportStartDate);
      params.set('end_date', exportEndDate);
      const progs = exportPrograms;
      if (progs.size > 0) {
        params.set('programs', Array.from(progs).join(','));
      }
    } else {
      // Current view
      params.set('start_date', dateRange.start);
      params.set('end_date', dateRange.end);
      const progs = activePrograms;
      if (progs.size > 0) {
        params.set('programs', Array.from(progs).join(','));
      }
      if (activeEventTypes.size > 0 && activeEventTypes.size < EVENT_TYPES.length) {
        params.set('event_types', Array.from(activeEventTypes).join(','));
      }
      if (selectedInstructor) {
        params.set('instructor_id', selectedInstructor);
      }
    }

    window.open(`/api/calendar/export-ics?${params}`, '_blank');
    onClose();
  };

  const selectedCohort = cohorts.find(c => c.id === selectedCohortId);
  const selectedSemester = semesters.find(s => s.id === selectedSemesterId);

  const cohortLabel = (c: CohortOption) => {
    const abbr = c.program?.abbreviation || c.program?.name || '';
    return `${abbr} C${c.cohort_number}`.trim();
  };

  type ExportModeType = typeof exportMode;
  const modeButtons: { key: ExportModeType; label: string; show: boolean }[] = [
    { key: 'current', label: 'Current View', show: true },
    { key: 'cohort', label: 'Cohort Labs', show: cohorts.length > 0 },
    { key: 'all-cohorts', label: 'All Cohorts', show: cohorts.length > 0 },
    { key: 'semester', label: 'Semester', show: semesters.length > 0 },
    { key: 'custom', label: 'Custom', show: true },
  ];

  return (
    <>
      {/* Click-away backdrop */}
      <div className="fixed inset-0 z-30" onClick={onClose} />
      <div className="absolute right-0 top-full mt-2 z-40 w-80 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Export Calendar</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700">
            <X className="h-4 w-4 text-gray-400" />
          </button>
        </div>

        {/* Mode selector */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {modeButtons.filter(b => b.show).map(b => (
            <button
              key={b.key}
              onClick={() => setExportMode(b.key)}
              className={`text-xs py-1 px-2.5 rounded-md font-medium transition-colors ${
                exportMode === b.key
                  ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                  : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-600'
              }`}
            >
              {b.label}
            </button>
          ))}
        </div>

        {/* Cohort selector */}
        {exportMode === 'cohort' && (
          <div className="mb-3">
            <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">Select Cohort</label>
            {loadingOptions ? (
              <div className="text-xs text-gray-400">Loading cohorts...</div>
            ) : (
              <select
                value={selectedCohortId}
                onChange={e => setSelectedCohortId(e.target.value)}
                className="w-full px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              >
                {cohorts.map(c => (
                  <option key={c.id} value={c.id}>{cohortLabel(c)}</option>
                ))}
              </select>
            )}
            {selectedCohort && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                Exports all lab days for {cohortLabel(selectedCohort)}.
              </div>
            )}
          </div>
        )}

        {/* All active cohorts info */}
        {exportMode === 'all-cohorts' && (
          <div className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            Exports lab days for all {cohorts.length} active cohort{cohorts.length !== 1 ? 's' : ''}.
          </div>
        )}

        {/* Semester selector */}
        {exportMode === 'semester' && (
          <div className="mb-3">
            <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">Select Semester</label>
            {loadingOptions ? (
              <div className="text-xs text-gray-400">Loading semesters...</div>
            ) : (
              <select
                value={selectedSemesterId}
                onChange={e => setSelectedSemesterId(e.target.value)}
                className="w-full px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              >
                {semesters.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.is_active ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            )}
            {selectedSemester && (
              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {selectedSemester.start_date} to {selectedSemester.end_date} - all event types.
              </div>
            )}
          </div>
        )}

        {/* Custom range options */}
        {exportMode === 'custom' && (
          <div className="space-y-2 mb-3">
            <div>
              <label className="text-xs text-gray-500 dark:text-gray-400">Start Date</label>
              <input
                type="date"
                value={exportStartDate}
                onChange={e => setExportStartDate(e.target.value)}
                className="w-full mt-0.5 px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
            </div>
            <div>
              <label className="text-xs text-gray-500 dark:text-gray-400">End Date</label>
              <input
                type="date"
                value={exportEndDate}
                onChange={e => setExportEndDate(e.target.value)}
                className="w-full mt-0.5 px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
            </div>
          </div>
        )}

        {/* Program selector (for custom mode) */}
        {exportMode === 'custom' && (
          <div className="mb-3">
            <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block">Programs</label>
            <div className="flex flex-wrap gap-1.5">
              {PROGRAMS.map(prog => (
                <button
                  key={prog}
                  onClick={() => toggleExportProgram(prog)}
                  className={`flex items-center gap-1 px-2 py-0.5 text-xs rounded-full border transition-colors ${
                    exportPrograms.has(prog)
                      ? 'text-white border-transparent'
                      : 'bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600'
                  }`}
                  style={exportPrograms.has(prog) ? { backgroundColor: PROGRAM_COLORS[prog] } : undefined}
                >
                  {exportPrograms.has(prog) && <Check className="h-3 w-3" />}
                  {PROGRAM_LABELS[prog]}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Info line for current mode */}
        {exportMode === 'current' && (
          <div className="text-xs text-gray-500 dark:text-gray-400 mb-3">
            Exports {dateRange.start} to {dateRange.end} with your active filters.
          </div>
        )}

        <button
          onClick={handleDownload}
          className="w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
        >
          <Download className="h-4 w-4" />
          Download .ics
        </button>
      </div>
    </>
  );
}

// ── Main component (wrapped in Suspense for useSearchParams) ───────────

function CalendarContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();

  // State
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<ViewMode>('week');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [presetView, setPresetView] = useState<PresetView>('all');
  const [selectedInstructor, setSelectedInstructor] = useState<string>('');
  const [instructorList, setInstructorList] = useState<{ id: string; name: string }[]>([]);
  // Cohort view (Phase 2): list + selected cohort for the 'cohort' preset.
  const [viewCohorts, setViewCohorts] = useState<CohortOption[]>([]);
  const [viewCohortId, setViewCohortId] = useState<string>('');

  // Filters from URL params or defaults
  const [activePrograms, setActivePrograms] = useState<Set<string>>(
    new Set(PROGRAMS)
  );
  const [activeEventTypes, setActiveEventTypes] = useState<Set<string>>(
    new Set(EVENT_TYPES)
  );
  const [conflictPanelOpen, setConflictPanelOpen] = useState(false);
  const [slotFinderOpen, setSlotFinderOpen] = useState(false);
  const [inlineConflictCount, setInlineConflictCount] = useState(0);
  const [conflictEventIds, setConflictEventIds] = useState<Set<string>>(new Set());
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [detailPanelOpen, setDetailPanelOpen] = useState(false);
  // Status filters: published and draft shown by default, cancelled hidden
  const [showPublished, setShowPublished] = useState(true);
  const [showDrafts, setShowDrafts] = useState(true);
  const [showCancelled, setShowCancelled] = useState(false);

  // LVFR "Compact" toggle. Per the LVFR AEMT revamp spec, LVFR days
  // collapse to two blocks max — Morning (7:30-11:30) + Afternoon
  // (12:30-15:30) — so the master calendar shows the day at a glance
  // instead of N individual chapter/quiz/skill rows. Default is on;
  // toggle off to see the underlying blocks (helpful when verifying
  // the schedule). Only meaningful when the LVFR program filter is
  // active; the pill only renders in that case.
  const [compactLvfr, setCompactLvfr] = useState<boolean>(true);

  // Export panel
  const [exportPanelOpen, setExportPanelOpen] = useState(false);

  // LVFR platoon overlay — populated when the LVFR program filter is
  // active. Map of YYYY-MM-DD → { platoon, is_bid_day, notes } so
  // each view can read its day's platoon without scanning the array.
  // The overlay rides the same on/off state as the existing LVFR
  // event filter so a single toggle controls "show LVFR clinical
  // events" + "tint each day with the on-duty platoon".
  // Half-semester switch notes ("EMS 111 ends" / "EMS 131 starts") for the visible range.
  const [halfNotes, setHalfNotes] = useState<Record<string, string[]>>({});
  const [lvfrByDate, setLvfrByDate] = useState<Map<string, { platoon: 'A' | 'B' | 'C' | 'off'; is_bid_day?: boolean; notes?: string | null }>>(new Map());

  // Initialize from URL params
  useEffect(() => {
    const view = searchParams.get('view') as ViewMode | null;
    if (view && ['week', 'month', 'list'].includes(view)) {
      setViewMode(view);
    }
    const programs = searchParams.get('programs');
    if (programs) {
      setActivePrograms(new Set(programs.split(',')));
    }
    const types = searchParams.get('types');
    if (types) {
      setActiveEventTypes(new Set(types.split(',')));
    }
    const preset = searchParams.get('preset') as PresetView | null;
    if (preset) setPresetView(preset);
    const dateParam = searchParams.get('date');
    if (dateParam) {
      setCurrentDate(new Date(dateParam + 'T12:00:00'));
    }
  }, []);

  // Detect mobile
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Default to list on mobile
  useEffect(() => {
    if (isMobile && viewMode === 'week') {
      setViewMode('list');
    }
  }, [isMobile]);

  // Auth redirect
  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/signin');
    }
  }, [status, router]);

  // Computed date ranges
  const dateRange = useMemo(() => {
    if (viewMode === 'week') {
      const monday = getMonday(currentDate);
      return {
        start: toDateStr(monday),
        end: toDateStr(addDays(monday, 6)),
      };
    } else if (viewMode === 'month') {
      const year = currentDate.getFullYear();
      const month = currentDate.getMonth();
      const firstDay = new Date(year, month, 1);
      const lastDay = new Date(year, month + 1, 0);
      // Extend to cover full weeks
      const startDay = firstDay.getDay();
      const start = addDays(firstDay, -startDay);
      const endDay = lastDay.getDay();
      const end = addDays(lastDay, 6 - endDay);
      return { start: toDateStr(start), end: toDateStr(end) };
    } else {
      // List: show 2 weeks
      const monday = getMonday(currentDate);
      return {
        start: toDateStr(monday),
        end: toDateStr(addDays(monday, 13)),
      };
    }
  }, [currentDate, viewMode]);
  const noClassByDate = useNoClassDays(dateRange.start, dateRange.end, status === 'authenticated');

  // Fetch events
  const fetchEvents = useCallback(async () => {
    setLoading(true);
    try {
      const includeTypes: string[] = [];
      if (activeEventTypes.has('class') || activeEventTypes.has('exam')) includeTypes.push('classes');
      if (activeEventTypes.has('lab')) includeTypes.push('labs');
      if (activeEventTypes.has('clinical')) includeTypes.push('clinical');
      if (activeEventTypes.has('shift')) includeTypes.push('shifts');
      if (activePrograms.has('lvfr')) includeTypes.push('lvfr');

      const params = new URLSearchParams({
        start_date: dateRange.start,
        end_date: dateRange.end,
        include: includeTypes.join(','),
        programs: Array.from(activePrograms).join(','),
      });

      if (presetView === 'instructor' && selectedInstructor) {
        params.set('instructor_id', selectedInstructor);
      }
      if (presetView === 'cohort' && viewCohortId) {
        params.set('cohort_id', viewCohortId);
      }

      const res = await fetch(`/api/calendar/unified?${params}`);
      const data = await res.json();
      if (data.events) {
        setEvents(data.events);
      }
    } catch (err) {
      console.error('Failed to fetch calendar events:', err);
    } finally {
      setLoading(false);
    }
  }, [dateRange, activePrograms, activeEventTypes, presetView, selectedInstructor, viewCohortId]);

  useEffect(() => {
    if (status === 'authenticated') {
      fetchEvents();
    }
  }, [fetchEvents, status]);

  // Load cohorts once (for the 'cohort' preset selector).
  useEffect(() => {
    if (status !== 'authenticated') return;
    fetch('/api/lab-management/cohorts?activeOnly=true')
      .then(res => res.json())
      .then(data => { if (data.cohorts) setViewCohorts(data.cohorts); })
      .catch(() => { /* non-blocking */ });
  }, [status]);

  // Apply a preset view: set the program + event-type filters together so each
  // view is self-contained (also fixes the prior bug where 'all' left
  // activeEventTypes stuck at {lab} after using Labs Only).
  const applyPreset = useCallback((view: PresetView) => {
    setPresetView(view);
    if (view !== 'instructor') setSelectedInstructor('');
    if (view !== 'cohort') setViewCohortId('');
    switch (view) {
      case 'labs':
        setActivePrograms(new Set(PROGRAMS));
        setActiveEventTypes(new Set(['lab']));
        break;
      case 'medic':
        setActivePrograms(new Set(['paramedic']));
        setActiveEventTypes(new Set(EVENT_TYPES));
        break;
      case 'didactic':
        setActivePrograms(new Set(PROGRAMS));
        setActiveEventTypes(new Set(['class', 'exam']));
        break;
      default: // 'all' | 'cohort' | 'instructor' → full filters, narrowed by the extra selector
        setActivePrograms(new Set(PROGRAMS));
        setActiveEventTypes(new Set(EVENT_TYPES));
    }
  }, []);

  // LVFR platoon overlay fetch — runs in parallel with the events
  // fetch when the LVFR program filter is active. Skipped (and the
  // map cleared) when LVFR is off, so toggling the filter
  // visibly removes the day-cell tints. Best-effort: a failure
  // silently leaves the map empty without breaking the calendar.
  // Derived boolean keeps the dep array stable when other program
  // toggles change (otherwise we'd refetch on every chip click).
  const lvfrActive = activePrograms.has('lvfr');
  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    fetch(`/api/scheduling/planner/half-switches?start=${dateRange.start}&end=${dateRange.end}`)
      .then(r => (r.ok ? r.json() : { notes: {} }))
      .then(d => { if (!cancelled) setHalfNotes(d?.notes && typeof d.notes === 'object' ? d.notes : {}); })
      .catch(() => { if (!cancelled) setHalfNotes({}); });
    return () => { cancelled = true; };
  }, [status, dateRange.start, dateRange.end]);
  useEffect(() => {
    if (status !== 'authenticated' || !lvfrActive) {
      setLvfrByDate(new Map());
      return;
    }
    let cancelled = false;
    fetch(`/api/scheduling/lvfr-platoons?start_date=${dateRange.start}&end_date=${dateRange.end}`)
      .then(r => r.json())
      .then((j: { platoons?: Array<{ date: string; platoon: 'A' | 'B' | 'C' | 'off'; is_bid_day?: boolean; notes?: string | null }> }) => {
        if (cancelled) return;
        const map = new Map<string, { platoon: 'A' | 'B' | 'C' | 'off'; is_bid_day?: boolean; notes?: string | null }>();
        for (const row of j.platoons ?? []) {
          map.set(row.date, {
            platoon: row.platoon,
            is_bid_day: !!row.is_bid_day,
            notes: row.notes ?? null,
          });
        }
        setLvfrByDate(map);
      })
      .catch(() => {
        if (cancelled) return;
        setLvfrByDate(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [status, lvfrActive, dateRange.start, dateRange.end]);

  // Fetch instructor list for the "By Instructor" filter dropdown.
  // Uses the dedicated /api/calendar/instructor-filter-options
  // endpoint which UNIONs assignments from pmi_block_instructors,
  // lab_day_roles, and station_instructors so users like
  // role='lead_instructor' or role='admin' who teach a class still
  // appear (the previous /api/admin/users?role=instructor exact-
  // match query missed them entirely).
  useEffect(() => {
    if (status !== 'authenticated') return;
    let cancelled = false;
    fetch('/api/calendar/instructor-filter-options')
      .then(r => r.json())
      .then(data => {
        if (cancelled) return;
        if (data.success && Array.isArray(data.instructors)) {
          setInstructorList(
            data.instructors.map((u: { id: string; name: string }) => ({
              id: u.id,
              name: u.name,
            }))
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        // Defensive fallback — the lab-management endpoint covers
        // instructor / lead_instructor / admin / superadmin /
        // volunteer_instructor roles, which is broader than the
        // old admin/users query and rarely empty.
        fetch('/api/lab-management/instructors')
          .then(r => r.json())
          .then(data => {
            if (cancelled) return;
            if (data.instructors) {
              setInstructorList(
                data.instructors.map((u: { id: string; name: string }) => ({
                  id: u.id,
                  name: u.name,
                }))
              );
            }
          })
          .catch(() => { /* instructor list unavailable */ });
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  // Update URL params
  useEffect(() => {
    const params = new URLSearchParams();
    params.set('view', viewMode);
    params.set('date', toDateStr(currentDate));
    if (presetView !== 'all') params.set('preset', presetView);
    if (activePrograms.size < PROGRAMS.length) {
      params.set('programs', Array.from(activePrograms).join(','));
    }
    if (activeEventTypes.size < EVENT_TYPES.length) {
      params.set('types', Array.from(activeEventTypes).join(','));
    }
    const newUrl = `/calendar?${params.toString()}`;
    window.history.replaceState(null, '', newUrl);
  }, [viewMode, currentDate, presetView, activePrograms, activeEventTypes]);

  // Inline conflict detection: check instructor + room conflicts on current events
  useEffect(() => {
    if (events.length === 0) {
      setInlineConflictCount(0);
      setConflictEventIds(new Set());
      return;
    }

    // Group by date and check for overlaps
    const byDate = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      if (!byDate.has(e.date)) byDate.set(e.date, []);
      byDate.get(e.date)!.push(e);
    }

    const ids = new Set<string>();
    let count = 0;

    for (const [, dayEvents] of byDate) {
      for (let i = 0; i < dayEvents.length; i++) {
        for (let j = i + 1; j < dayEvents.length; j++) {
          const a = dayEvents[i];
          const b = dayEvents[j];
          // Check time overlap
          if (!(a.start_time < b.end_time && b.start_time < a.end_time)) continue;

          // Skip linked events (planner block linked to a lab day = same event)
          if (a.linked_lab_day_id && b.source === 'lab_day' && b.linked_id === a.linked_lab_day_id) continue;
          if (b.linked_lab_day_id && a.source === 'lab_day' && a.linked_id === b.linked_lab_day_id) continue;

          // Instructor conflict
          const sharedInstructors = (a.instructor_names || []).filter(n =>
            (b.instructor_names || []).includes(n)
          );
          if (sharedInstructors.length > 0) {
            ids.add(a.id);
            ids.add(b.id);
            count++;
          }

          // Room conflict
          if (a.room && b.room && a.room === b.room) {
            ids.add(a.id);
            ids.add(b.id);
            count++;
          }
        }
      }
    }

    setInlineConflictCount(count);
    setConflictEventIds(ids);
  }, [events]);

  // LVFR collapse pass — runs BEFORE event-type filtering so the
  // synthetic "Morning Session" / "Afternoon Session" events flow
  // through the rest of the pipeline (event-type filter, list view,
  // detail panel) as normal class events.
  //
  // Per the LVFR AEMT revamp spec:
  //   - When the LVFR program filter is on AND `compactLvfr` is true,
  //     replace all LVFR-tagged events on each date with up to two
  //     synthetic rows: Morning (07:30-11:30) and Afternoon
  //     (12:30-15:30). The session each block belongs to is decided
  //     by its start hour: <12 → morning, ≥12 → afternoon.
  //   - Each synthetic event links to /lvfr-aemt/day/[date] via
  //     `linked_url` so the detail panel's "Open" button takes the
  //     operator into the day's runsheet.
  //
  // Non-LVFR events pass through untouched. When LVFR is off or
  // compactLvfr is false this memo is a near-no-op.
  const lvfrCompactActive = activePrograms.has('lvfr') && compactLvfr;
  const collapsedEvents = useMemo<CalendarEvent[]>(() => {
    if (!lvfrCompactActive) return events;

    type Bucket = {
      date: string;
      session: 'morning' | 'afternoon';
      sourceIds: string[];
    };
    const buckets = new Map<string, Bucket>();
    const passthrough: CalendarEvent[] = [];

    for (const e of events) {
      if (e.program !== 'lvfr') {
        passthrough.push(e);
        continue;
      }
      // Decide AM/PM from start_time. Defensive default → morning.
      const startHour = parseInt((e.start_time || '0').split(':')[0], 10) || 0;
      const session: 'morning' | 'afternoon' = startHour < 12 ? 'morning' : 'afternoon';
      const key = `${e.date}|${session}`;
      const b = buckets.get(key);
      if (b) {
        b.sourceIds.push(e.id);
      } else {
        buckets.set(key, { date: e.date, session, sourceIds: [e.id] });
      }
    }

    const synthetic: CalendarEvent[] = [];
    for (const b of buckets.values()) {
      const isMorning = b.session === 'morning';
      synthetic.push({
        id: `lvfr-compact-${b.date}-${b.session}`,
        source: 'lvfr',
        title: `LVFR AEMT - ${isMorning ? 'Morning' : 'Afternoon'} Session`,
        date: b.date,
        start_time: isMorning ? '07:30' : '12:30',
        end_time: isMorning ? '11:30' : '15:30',
        program: 'lvfr',
        color: PROGRAM_COLORS.lvfr,
        event_type: 'class',
        linked_url: `/lvfr-aemt/day/${b.date}`,
        metadata: {
          lvfr_compact: true,
          session: b.session,
          source_event_count: b.sourceIds.length,
        },
      });
    }

    return [...passthrough, ...synthetic];
  }, [events, lvfrCompactActive]);

  // Filter events client-side for event type and status filtering
  const filteredEvents = useMemo(() => {
    return collapsedEvents.filter(e => {
      if (!activeEventTypes.has(e.event_type)) return false;
      // Status filtering (only applies to planner events that have status)
      if (e.status) {
        if (e.status === 'published' && !showPublished) return false;
        if (e.status === 'draft' && !showDrafts) return false;
        if (e.status === 'cancelled' && !showCancelled) return false;
      }
      return true;
    });
  }, [collapsedEvents, activeEventTypes, showPublished, showDrafts, showCancelled]);

  // Group events by date for list view
  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of filteredEvents) {
      const existing = map.get(e.date) || [];
      existing.push(e);
      map.set(e.date, existing);
    }
    return map;
  }, [filteredEvents]);

  // Navigation
  const goToday = () => setCurrentDate(new Date());
  const goPrev = () => {
    if (viewMode === 'week' || viewMode === 'list') {
      setCurrentDate(prev => addDays(prev, -7));
    } else {
      setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
    }
  };
  const goNext = () => {
    if (viewMode === 'week' || viewMode === 'list') {
      setCurrentDate(prev => addDays(prev, 7));
    } else {
      setCurrentDate(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
    }
  };

  // Toggle helpers
  const toggleProgram = (prog: string) => {
    setActivePrograms(prev => {
      const next = new Set(prev);
      if (next.has(prog)) next.delete(prog);
      else next.add(prog);
      return next;
    });
  };

  const toggleAllPrograms = () => {
    if (activePrograms.size === PROGRAMS.length) {
      setActivePrograms(new Set());
    } else {
      setActivePrograms(new Set(PROGRAMS));
    }
  };

  const toggleEventType = (type: string) => {
    setActiveEventTypes(prev => {
      const next = new Set(prev);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  // Print
  const handlePrint = () => window.print();

  // Click event handler — open detail panel instead of navigating.
  // Exception: a compact LVFR session block bypasses the panel and
  // jumps straight into the day runsheet. The panel would just say
  // "this is a Morning session, click to open" anyway, so we skip it.
  const handleEventClick = (event: CalendarEvent) => {
    if (event.metadata?.lvfr_compact && event.linked_url) {
      router.push(event.linked_url);
      return;
    }
    setSelectedEvent(event);
    setDetailPanelOpen(true);
  };

  // ── Week view days ─────────────────────────────────────────────────

  const weekDays = useMemo(() => {
    const monday = getMonday(currentDate);
    return Array.from({ length: 5 }, (_, i) => addDays(monday, i));
  }, [currentDate]);

  // Header title
  const headerTitle = useMemo(() => {
    if (viewMode === 'month') {
      return currentDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    const monday = getMonday(currentDate);
    const friday = addDays(monday, 4);
    const fmt = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${fmt(monday)} - ${fmt(friday)}, ${friday.getFullYear()}`;
  }, [currentDate, viewMode]);

  // Instructor hour total for week
  const weeklyHours = useMemo(() => {
    if (presetView !== 'instructor') return null;
    let total = 0;
    for (const e of filteredEvents) {
      const start = timeToMinutes(e.start_time);
      const end = timeToMinutes(e.end_time);
      if (end > start) total += end - start;
    }
    return (total / 60).toFixed(1);
  }, [filteredEvents, presetView]);

  if (status === 'loading') {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-6 print:px-0 print:py-0">

      {/* ── Header ────────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 print:hidden">
        <div className="flex items-center gap-3">
          <CalendarIcon className="h-6 w-6 text-blue-600 dark:text-blue-400" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Master Calendar</h1>
        </div>
        <div className="flex items-center gap-2">
          {/* Conflict badge */}
          {inlineConflictCount > 0 && (
            <button
              onClick={() => setConflictPanelOpen(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 rounded-md hover:bg-red-200 dark:hover:bg-red-900/50"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              {inlineConflictCount} conflict{inlineConflictCount !== 1 ? 's' : ''}
            </button>
          )}
          <button
            onClick={() => setConflictPanelOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 rounded-md hover:bg-amber-100 dark:hover:bg-amber-900/50"
          >
            <AlertTriangle className="h-4 w-4" /> Find Conflicts
          </button>
          <button
            onClick={() => setSlotFinderOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50"
          >
            <CalendarSearch className="h-4 w-4" /> Find Slot
          </button>
          <Link
            href="/academics/planner"
            className="text-sm text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 flex items-center gap-1"
          >
            Edit in Planner <ArrowRight className="h-3 w-3" />
          </Link>
          <button
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600"
          >
            <Printer className="h-4 w-4" /> Print
          </button>
          <div className="relative">
            <button
              onClick={() => setExportPanelOpen(!exportPanelOpen)}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-md hover:bg-gray-200 dark:hover:bg-gray-600"
            >
              <Download className="h-4 w-4" /> Export
            </button>
            {exportPanelOpen && (
              <ExportDropdown
                dateRange={dateRange}
                activePrograms={activePrograms}
                activeEventTypes={activeEventTypes}
                selectedInstructor={presetView === 'instructor' ? selectedInstructor : ''}
                onClose={() => setExportPanelOpen(false)}
              />
            )}
          </div>
        </div>
      </div>

      {/* ── View toggle & navigation ──────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4 print:hidden">
        {/* View mode buttons */}
        <div className="flex items-center gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
          <button
            onClick={() => setViewMode('week')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors ${
              viewMode === 'week'
                ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm font-medium'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <Grid3X3 className="h-4 w-4" /> Week
          </button>
          <button
            onClick={() => setViewMode('month')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors ${
              viewMode === 'month'
                ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm font-medium'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <LayoutGrid className="h-4 w-4" /> Month
          </button>
          <button
            onClick={() => setViewMode('list')}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md transition-colors ${
              viewMode === 'list'
                ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm font-medium'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            <List className="h-4 w-4" /> List
          </button>
        </div>

        {/* Navigation */}
        <div className="flex items-center gap-2">
          <button
            onClick={goPrev}
            className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            onClick={goToday}
            className="px-3 py-1.5 text-sm font-medium bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50"
          >
            Today
          </button>
          <button
            onClick={goNext}
            className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-600 dark:text-gray-400"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
          <span className="text-lg font-semibold text-gray-900 dark:text-white ml-2">{headerTitle}</span>
        </div>
      </div>

      {/* ── Filter bar ────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 mb-4 print:hidden">
        <Filter className="h-4 w-4 text-gray-500 dark:text-gray-400" />

        {/* All programs toggle */}
        <button
          onClick={toggleAllPrograms}
          className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
            activePrograms.size === PROGRAMS.length
              ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-800 dark:border-gray-200'
              : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
          }`}
        >
          All PMI
        </button>

        {/* Program chips. LVFR gets a sibling "Compact" toggle when
            active - collapses LVFR clutter into 2 session blocks per
            day (Morning / Afternoon) so the rest of the master
            calendar stays scannable. */}
        {PROGRAMS.map(prog => (
          <span key={prog} className="inline-flex items-center gap-1">
            <button
              onClick={() => toggleProgram(prog)}
              className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
                activePrograms.has(prog)
                  ? 'text-white border-transparent'
                  : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
              }`}
              style={activePrograms.has(prog) ? { backgroundColor: PROGRAM_COLORS[prog] } : undefined}
            >
              {PROGRAM_LABELS[prog]}
            </button>
            {prog === 'lvfr' && activePrograms.has('lvfr') && (
              <button
                type="button"
                onClick={() => setCompactLvfr(v => !v)}
                aria-pressed={compactLvfr}
                title={
                  compactLvfr
                    ? 'Compact view: LVFR collapses to morning + afternoon blocks. Click for full detail.'
                    : 'Expanded view: showing every LVFR block. Click to collapse back to 2 per day.'
                }
                className={`px-2 py-1 text-[10px] font-semibold rounded-full border transition-colors ${
                  compactLvfr
                    ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-300 dark:border-orange-700'
                    : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
                }`}
              >
                {compactLvfr ? '✓ Compact' : 'Expand'}
              </button>
            )}
          </span>
        ))}

        <span className="w-px h-5 bg-gray-300 dark:bg-gray-600 mx-1" />

        {/* Event type chips */}
        {EVENT_TYPES.map(type => (
          <button
            key={type}
            onClick={() => toggleEventType(type)}
            className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
              activeEventTypes.has(type)
                ? 'bg-gray-700 dark:bg-gray-300 text-white dark:text-gray-900 border-gray-700 dark:border-gray-300'
                : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
            }`}
          >
            {EVENT_TYPE_LABELS[type]}
          </button>
        ))}

        <span className="w-px h-5 bg-gray-300 dark:bg-gray-600 mx-1" />

        {/* Status filters */}
        <span className="text-xs text-gray-400 dark:text-gray-500 mr-1">Show:</span>
        <button
          onClick={() => setShowPublished(!showPublished)}
          className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
            showPublished
              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 border-green-300 dark:border-green-700'
              : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
          }`}
        >
          Published
        </button>
        <button
          onClick={() => setShowDrafts(!showDrafts)}
          className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
            showDrafts
              ? 'bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-300 dark:border-yellow-700'
              : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
          }`}
        >
          Drafts
        </button>
        <button
          onClick={() => setShowCancelled(!showCancelled)}
          className={`px-2.5 py-1 text-xs font-medium rounded-full border transition-colors ${
            showCancelled
              ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 border-red-300 dark:border-red-700'
              : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:border-gray-400'
          }`}
        >
          Cancelled
        </button>
      </div>

      {/* ── Preset views ──────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-2 mb-4 print:hidden">
        <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">View:</span>
        {PRESET_BUTTONS.map(btn => (
          <button
            key={btn.key}
            onClick={() => applyPreset(btn.key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              presetView === btn.key
                ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {btn.label}
          </button>
        ))}

        {/* Cohort selector (Phase 2 cohort view) */}
        {presetView === 'cohort' && (
          <select
            value={viewCohortId}
            onChange={e => setViewCohortId(e.target.value)}
            className="ml-2 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
          >
            <option value="">Select cohort...</option>
            {viewCohorts.map(c => (
              <option key={c.id} value={c.id}>
                {`${c.program?.abbreviation || c.program?.name || ''} C${c.cohort_number}`.trim()}
              </option>
            ))}
          </select>
        )}

        {/* Instructor selector */}
        {presetView === 'instructor' && (
          <select
            value={selectedInstructor}
            onChange={e => setSelectedInstructor(e.target.value)}
            className="ml-2 px-2 py-1 text-sm border border-gray-300 dark:border-gray-600 rounded-md bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
          >
            <option value="">Select instructor...</option>
            {instructorList.map(inst => (
              <option key={inst.id} value={inst.id}>{inst.name}</option>
            ))}
          </select>
        )}

        {presetView === 'instructor' && weeklyHours !== null && (
          <span className="ml-2 text-sm text-gray-600 dark:text-gray-400">
            <Clock className="h-3.5 w-3.5 inline mr-1" />
            {weeklyHours} hrs this week
          </span>
        )}

        {/* AHA Hub — read-only aggregator for ACLS + PALS events. Was a
            direct link to /labs/acls-hub only; repointed so PALS is
            reachable from the same toolbar button (Task Handoff Queue,
            2026-07-15). */}
        <Link
          href="/labs/aha-hub"
          className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-red-600 hover:bg-red-700 text-white"
        >
          <GraduationCap className="h-3.5 w-3.5" /> AHA Hub
        </Link>

        {/* Planning workspace — drag-to-arrange + publish (Stage 4b) */}
        <Link
          href="/scheduling/workspace"
          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md bg-indigo-600 hover:bg-indigo-700 text-white"
        >
          <LayoutGrid className="h-3.5 w-3.5" /> Planning Workspace
        </Link>
      </div>

      {/* ── Calendar content ──────────────────────────────────────────── */}
      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
        </div>
      ) : viewMode === 'week' ? (
        <WeekView
          days={weekDays}
          events={filteredEvents}
          onEventClick={handleEventClick}
          onDayClick={(date) => {
            setCurrentDate(date);
            setViewMode('week');
          }}
          conflictEventIds={conflictEventIds}
          lvfrByDate={lvfrByDate}
          halfNotes={halfNotes}
          noClassByDate={noClassByDate}
        />
      ) : viewMode === 'month' ? (
        <MonthView
          currentDate={currentDate}
          events={filteredEvents}
          onDayClick={(date) => {
            setCurrentDate(date);
            setViewMode('week');
          }}
          onEventClick={handleEventClick}
          lvfrByDate={lvfrByDate}
          halfNotes={halfNotes}
          noClassByDate={noClassByDate}
        />
      ) : (
        <ListView
          eventsByDate={eventsByDate}
          onEventClick={handleEventClick}
          presetView={presetView}
          lvfrByDate={lvfrByDate}
        />
      )}

      {filteredEvents.length === 0 && !loading && (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">
          <CalendarIcon className="h-12 w-12 mx-auto mb-3 opacity-30" />
          <p className="text-lg font-medium">No events found</p>
          <p className="text-sm mt-1">Try adjusting your filters or date range</p>
        </div>
      )}

      {/* Slide-out panels */}
      <ConflictPanel
        open={conflictPanelOpen}
        onClose={() => setConflictPanelOpen(false)}
        dateRange={dateRange}
        onViewOnCalendar={(date) => {
          setConflictPanelOpen(false);
          setCurrentDate(new Date(date + 'T12:00:00'));
          setViewMode('week');
        }}
      />
      <SlotFinderPanel
        open={slotFinderOpen}
        onClose={() => setSlotFinderOpen(false)}
        dateRange={dateRange}
        instructorList={instructorList}
      />
      <EventDetailPanel
        event={selectedEvent}
        open={detailPanelOpen}
        onClose={() => { setDetailPanelOpen(false); setSelectedEvent(null); }}
      />
    </div>
  );
}

// ── Week View ────────────────────────────────────────────────────────

type LvfrByDate = Map<string, { platoon: 'A' | 'B' | 'C' | 'off'; is_bid_day?: boolean; notes?: string | null }>;

// Color tints per platoon — light enough that event chips on top
// stay readable. A=blue, B=red, C=green per the spec.
function lvfrTintFor(p: 'A' | 'B' | 'C' | 'off'): string {
  if (p === 'A') return 'bg-blue-50/70 dark:bg-blue-900/15';
  if (p === 'B') return 'bg-rose-50/70 dark:bg-rose-900/15';
  if (p === 'C') return 'bg-emerald-50/70 dark:bg-emerald-900/15';
  return '';
}
function lvfrBadgeFor(p: 'A' | 'B' | 'C' | 'off'): string {
  if (p === 'A') return 'bg-blue-600 text-white';
  if (p === 'B') return 'bg-rose-600 text-white';
  if (p === 'C') return 'bg-emerald-600 text-white';
  return 'bg-gray-300 text-gray-700';
}

function WeekView({
  days,
  events,
  onEventClick,
  conflictEventIds,
  lvfrByDate,
  halfNotes,
  noClassByDate,
}: {
  days: Date[];
  events: CalendarEvent[];
  onEventClick: (e: CalendarEvent) => void;
  onDayClick: (date: Date) => void;
  conflictEventIds?: Set<string>;
  lvfrByDate?: LvfrByDate;
  halfNotes?: Record<string, string[]>;
  noClassByDate?: Record<string, string>;
}) {
  const HOUR_START = 6;
  const HOUR_END = 21;
  const HOUR_HEIGHT = 60; // px per hour
  const hours = Array.from({ length: HOUR_END - HOUR_START }, (_, i) => HOUR_START + i);

  // Group events by day and apply overlap layout
  const layoutByDay = useMemo(() => {
    const map = new Map<string, (CalendarEvent & LayoutInfo)[]>();
    // Collect events per day
    const rawMap = new Map<string, CalendarEvent[]>();
    for (const d of days) {
      rawMap.set(toDateStr(d), []);
    }
    for (const e of events) {
      const dayEvents = rawMap.get(e.date);
      if (dayEvents) dayEvents.push(e);
    }
    // Layout each day independently
    for (const [dateStr, dayEvents] of rawMap) {
      map.set(dateStr, layoutEvents(dayEvents));
    }
    return map;
  }, [days, events]);

  const today = toDateStr(new Date());

  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden bg-white dark:bg-gray-900 print:border-gray-400">
      {/* Day headers */}
      <div className="grid grid-cols-[60px_repeat(5,1fr)] border-b border-gray-200 dark:border-gray-700">
        <div className="p-2 text-xs text-gray-500 dark:text-gray-400 border-r border-gray-200 dark:border-gray-700" />
        {days.map(d => {
          const dateStr = toDateStr(d);
          const isToday = dateStr === today;
          const lvfr = lvfrByDate?.get(dateStr);
          return (
            <div
              key={dateStr}
              className={`p-2 text-center border-r last:border-r-0 border-gray-200 dark:border-gray-700 ${
                isToday ? 'bg-blue-50 dark:bg-blue-900/20' : ''
              }`}
            >
              <div className="text-xs text-gray-500 dark:text-gray-400">
                {d.toLocaleDateString('en-US', { weekday: 'short' })}
              </div>
              <div className={`text-lg font-semibold ${
                isToday ? 'text-blue-600 dark:text-blue-400' : 'text-gray-900 dark:text-white'
              }`}>
                {d.getDate()}
              </div>
              <DayNoteSlot notes={halfNotes?.[dateStr]} noClass={noClassByDate?.[dateStr]} hasItems={(layoutByDay.get(dateStr) || []).length > 0} />
              {/* LVFR platoon badge — small A/B/C chip + $ for BID
                  days. Renders only when the LVFR program filter is
                  active so non-LVFR-relevant views stay clean. */}
              {lvfr && lvfr.platoon !== 'off' && (
                <div className="flex items-center justify-center gap-1 mt-0.5">
                  <span
                    className={`inline-flex items-center px-1 py-0.5 text-[10px] font-bold rounded ${lvfrBadgeFor(lvfr.platoon)}`}
                    title={`LVFR ${lvfr.platoon}-shift on duty${lvfr.notes ? ` · ${lvfr.notes}` : ''}`}
                  >
                    {lvfr.platoon}
                  </span>
                  {lvfr.is_bid_day && (
                    <span
                      className="inline-flex items-center px-1 text-[10px] font-bold rounded bg-amber-200 dark:bg-amber-700 text-amber-900 dark:text-amber-100"
                      title="BID day"
                    >
                      $
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Time grid */}
      <div className="relative grid grid-cols-[60px_repeat(5,1fr)]" style={{ height: `${(HOUR_END - HOUR_START) * HOUR_HEIGHT}px` }}>
        {/* Hour labels */}
        <div className="border-r border-gray-200 dark:border-gray-700">
          {hours.map(h => (
            <div
              key={h}
              className="absolute left-0 w-[60px] text-right pr-2 text-xs text-gray-400 dark:text-gray-500 -translate-y-1/2"
              style={{ top: `${(h - HOUR_START) * HOUR_HEIGHT}px` }}
            >
              {h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`}
            </div>
          ))}
        </div>

        {/* Day columns */}
        {days.map((d) => {
          const dateStr = toDateStr(d);
          const dayEvents = layoutByDay.get(dateStr) || [];
          const isToday = dateStr === today;
          const lvfr = lvfrByDate?.get(dateStr);
          // Today's blue tint wins over LVFR platoon tint so "today"
          // remains the dominant visual cue. Otherwise the LVFR tint
          // (when active) marks the on-duty platoon for that column.
          const columnTint = isToday
            ? 'bg-blue-50/50 dark:bg-blue-900/10'
            : lvfr && lvfr.platoon !== 'off'
              ? lvfrTintFor(lvfr.platoon)
              : '';

          return (
            <div
              key={dateStr}
              className={`relative border-r last:border-r-0 border-gray-200 dark:border-gray-700 ${columnTint}`}
            >
              {/* Hour lines */}
              {hours.map(h => (
                <div
                  key={h}
                  className="absolute left-0 right-0 border-t border-gray-100 dark:border-gray-800"
                  style={{ top: `${(h - HOUR_START) * HOUR_HEIGHT}px` }}
                />
              ))}

              {/* Events - side-by-side columns for overlaps */}
              {dayEvents.map(event => {
                const startMin = timeToMinutes(event.start_time);
                const endMin = timeToMinutes(event.end_time);
                const top = ((startMin / 60) - HOUR_START) * HOUR_HEIGHT;
                const height = Math.max(((endMin - startMin) / 60) * HOUR_HEIGHT, 20);

                const col = event._column;
                const totalCols = event._totalColumns;
                const isNarrow = totalCols > 1;
                const hasConflict = conflictEventIds?.has(event.id) ?? false;
                const isDraft = event.status === 'draft';
                const isCancelled = event.status === 'cancelled';

                // Column-based positioning
                const leftPct = (col / totalCols) * 100;
                const widthPct = 100 / totalCols;

                return (
                  <div
                    key={event.id}
                    className="absolute z-10 group"
                    style={{
                      top: `${top}px`,
                      height: `${height}px`,
                      left: `calc(${leftPct}% + 1px)`,
                      width: `calc(${widthPct}% - 2px)`,
                      minWidth: isNarrow ? '40px' : undefined,
                    }}
                  >
                    <button
                      onClick={() => onEventClick(event)}
                      className={`w-full h-full rounded-md px-1.5 py-0.5 text-left overflow-hidden cursor-pointer hover:opacity-90 transition-opacity shadow-sm ${
                        hasConflict ? 'ring-2 ring-red-500 ring-offset-1' : ''
                      } ${isDraft ? 'opacity-60' : ''} ${isCancelled ? 'opacity-40 line-through' : ''}`}
                      style={{
                        backgroundColor: event.color + (isDraft ? '10' : '20'),
                        borderLeft: `3px solid ${hasConflict ? '#EF4444' : event.color}`,
                        borderStyle: isDraft ? 'dashed' : 'solid',
                        borderWidth: isDraft ? '1px' : undefined,
                        borderColor: isDraft ? event.color + '60' : undefined,
                        borderLeftWidth: '3px',
                        borderLeftStyle: 'solid',
                        borderLeftColor: hasConflict ? '#EF4444' : event.color,
                      }}
                    >
                      <div className="flex items-center gap-0.5">
                        {hasConflict && (
                          <AlertTriangle className="h-3 w-3 text-red-500 flex-shrink-0" />
                        )}
                        <span className="text-[10px] font-semibold truncate" style={{ color: event.color }}>
                          {event.title}
                        </span>
                      </div>
                      {height > 30 && (
                        <div className="text-[9px] text-gray-600 dark:text-gray-400 truncate">
                          {formatTime(event.start_time)} - {formatTime(event.end_time)}
                        </div>
                      )}
                      {height > 45 && event.room && (
                        <div className="text-[9px] text-gray-500 dark:text-gray-500 truncate">
                          {event.room}
                        </div>
                      )}
                      {height > 55 && event.cohort_number && (
                        <div className="text-[9px] text-gray-500 dark:text-gray-500 truncate">
                          C{event.cohort_number}
                        </div>
                      )}
                    </button>

                    {/* Hover tooltip for narrow/overlapping events */}
                    {isNarrow && (
                      <div className="hidden group-hover:block absolute left-full top-0 ml-1 z-50 w-56 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg p-2.5 pointer-events-none">
                        <div className="text-xs font-semibold text-gray-900 dark:text-white mb-1" style={{ color: event.color }}>
                          {event.title}
                        </div>
                        <div className="text-[11px] text-gray-600 dark:text-gray-400 flex items-center gap-1 mb-0.5">
                          <Clock className="h-3 w-3 flex-shrink-0" />
                          {formatTime(event.start_time)} - {formatTime(event.end_time)}
                        </div>
                        {event.instructor_names && event.instructor_names.length > 0 && (
                          <div className="text-[11px] text-gray-600 dark:text-gray-400 flex items-center gap-1 mb-0.5">
                            <Users className="h-3 w-3 flex-shrink-0" />
                            {event.instructor_names.join(', ')}
                          </div>
                        )}
                        {event.room && (
                          <div className="text-[11px] text-gray-600 dark:text-gray-400 flex items-center gap-1 mb-0.5">
                            <MapPin className="h-3 w-3 flex-shrink-0" />
                            {event.room}
                          </div>
                        )}
                        {event.cohort_number && (
                          <div className="text-[11px] text-gray-500 dark:text-gray-400">
                            Cohort {event.cohort_number}
                          </div>
                        )}
                        {event.program && event.program !== 'other' && (
                          <div className="text-[10px] font-medium mt-1 px-1.5 py-0.5 rounded-full inline-block" style={{ backgroundColor: event.color + '20', color: event.color }}>
                            {PROGRAM_LABELS[event.program] || event.program}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Month View ───────────────────────────────────────────────────────

function MonthView({
  currentDate,
  events,
  onDayClick,
  onEventClick,
  lvfrByDate,
  halfNotes,
  noClassByDate,
}: {
  currentDate: Date;
  events: CalendarEvent[];
  onDayClick: (date: Date) => void;
  onEventClick: (e: CalendarEvent) => void;
  lvfrByDate?: LvfrByDate;
  halfNotes?: Record<string, string[]>;
  noClassByDate?: Record<string, string>;
}) {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const days = getMonthDays(year, month);
  const today = toDateStr(new Date());

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) {
      const existing = map.get(e.date) || [];
      existing.push(e);
      map.set(e.date, existing);
    }
    return map;
  }, [events]);

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden bg-white dark:bg-gray-900">
      {/* Weekday headers */}
      <div className="grid grid-cols-7 border-b border-gray-200 dark:border-gray-700">
        {weekdays.map(wd => (
          <div key={wd} className="p-2 text-center text-xs font-medium text-gray-500 dark:text-gray-400 border-r last:border-r-0 border-gray-200 dark:border-gray-700">
            {wd}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7">
        {days.map((d, i) => {
          const dateStr = toDateStr(d);
          const isCurrentMonth = d.getMonth() === month;
          const isToday = dateStr === today;
          const dayEvents = eventsByDate.get(dateStr) || [];
          const lvfr = lvfrByDate?.get(dateStr);
          // LVFR tint applies to in-month days only so the
          // off-month "spillover" cells stay neutral. Today's blue
          // tint still wins.
          const cellTint = isToday
            ? 'bg-blue-50 dark:bg-blue-900/20'
            : !isCurrentMonth
              ? 'bg-gray-50 dark:bg-gray-900/50'
              : lvfr && lvfr.platoon !== 'off'
                ? lvfrTintFor(lvfr.platoon)
                : '';

          return (
            <button
              key={i}
              onClick={() => onDayClick(d)}
              className={`min-h-[80px] md:min-h-[100px] p-1 border-b border-r border-gray-200 dark:border-gray-700 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-800 ${cellTint}`}
            >
              <div className="flex items-center justify-between gap-1 mb-0.5">
                <div className={`text-xs font-medium ${
                  isToday ? 'text-blue-600 dark:text-blue-400 font-bold' :
                  isCurrentMonth ? 'text-gray-900 dark:text-white' : 'text-gray-400 dark:text-gray-600'
                }`}>
                  {d.getDate()}
                </div>
                {lvfr && lvfr.platoon !== 'off' && (
                  <div className="flex items-center gap-0.5">
                    <span
                      className={`inline-flex items-center px-1 text-[9px] font-bold rounded ${lvfrBadgeFor(lvfr.platoon)}`}
                      title={`LVFR ${lvfr.platoon}-shift on duty${lvfr.notes ? ` · ${lvfr.notes}` : ''}`}
                    >
                      {lvfr.platoon}
                    </span>
                    {lvfr.is_bid_day && (
                      <span
                        className="inline-flex items-center px-0.5 text-[9px] font-bold rounded bg-amber-200 dark:bg-amber-700 text-amber-900 dark:text-amber-100"
                        title="BID day"
                      >
                        $
                      </span>
                    )}
                  </div>
                )}
              </div>
              <DayNoteSlot notes={halfNotes?.[dateStr]} compact noClass={noClassByDate?.[dateStr]} hasItems={dayEvents.length > 0} />
              {/* Event dots / chips */}
              <div className="space-y-0.5">
                {dayEvents.slice(0, 3).map(e => {
                  const isDraft = e.status === 'draft';
                  const isCancelled = e.status === 'cancelled';
                  return (
                    <div
                      key={e.id}
                      className={`text-[9px] md:text-[10px] truncate rounded px-1 py-px leading-tight ${
                        isDraft ? 'opacity-60' : ''
                      } ${isCancelled ? 'opacity-40 line-through' : ''}`}
                      style={{
                        backgroundColor: e.color + (isDraft ? '15' : '25'),
                        color: e.color,
                        borderStyle: isDraft ? 'dashed' : undefined,
                        borderWidth: isDraft ? '1px' : undefined,
                        borderColor: isDraft ? e.color + '40' : undefined,
                      }}
                      onClick={(ev) => { ev.stopPropagation(); onEventClick(e); }}
                    >
                      {isDraft ? '[D] ' : ''}{e.title}
                    </div>
                  );
                })}
                {dayEvents.length > 3 && (
                  <div className="text-[9px] text-gray-500 dark:text-gray-400 px-1">
                    +{dayEvents.length - 3} more
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── List View ────────────────────────────────────────────────────────

function ListView({
  eventsByDate,
  onEventClick,
  presetView,
  lvfrByDate,
}: {
  eventsByDate: Map<string, CalendarEvent[]>;
  onEventClick: (e: CalendarEvent) => void;
  presetView: PresetView;
  lvfrByDate?: LvfrByDate;
}) {
  const sortedDates = Array.from(eventsByDate.keys()).sort();
  const today = toDateStr(new Date());

  return (
    <div className="space-y-4">
      {sortedDates.map(dateStr => {
        const dayEvents = eventsByDate.get(dateStr) || [];
        if (dayEvents.length === 0) return null;
        const isToday = dateStr === today;
        const lvfr = lvfrByDate?.get(dateStr);

        return (
          <div key={dateStr}>
            <div className={`sticky top-0 z-10 px-3 py-1.5 text-sm font-semibold rounded-md mb-2 flex items-center gap-2 ${
              isToday
                ? 'bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-200'
                : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
            }`}>
              <span>{formatDate(dateStr)}</span>
              {isToday && <span className="text-xs font-normal">(Today)</span>}
              {lvfr && lvfr.platoon !== 'off' && (
                <>
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold rounded ${lvfrBadgeFor(lvfr.platoon)}`}
                    title={`LVFR ${lvfr.platoon}-shift on duty${lvfr.notes ? ` · ${lvfr.notes}` : ''}`}
                  >
                    LVFR {lvfr.platoon}
                  </span>
                  {lvfr.is_bid_day && (
                    <span
                      className="inline-flex items-center px-1 text-[10px] font-bold rounded bg-amber-200 dark:bg-amber-700 text-amber-900 dark:text-amber-100"
                      title="BID day"
                    >
                      $ BID
                    </span>
                  )}
                </>
              )}
            </div>

            <div className="space-y-1.5">
              {dayEvents.map(event => {
                const isDraft = event.status === 'draft';
                const isCancelled = event.status === 'cancelled';
                return (
                <button
                  key={event.id}
                  onClick={() => onEventClick(event)}
                  className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-lg border bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left ${
                    isDraft ? 'border-dashed border-gray-300 dark:border-gray-600 opacity-70' :
                    isCancelled ? 'border-red-200 dark:border-red-800 opacity-50' :
                    'border-gray-200 dark:border-gray-700'
                  }`}
                >
                  {/* Color indicator */}
                  <div
                    className={`w-1 self-stretch rounded-full flex-shrink-0 mt-0.5 ${isDraft ? 'opacity-50' : ''}`}
                    style={{ backgroundColor: event.color }}
                  />

                  {/* Time */}
                  <div className="w-[100px] flex-shrink-0">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {formatTime(event.start_time)}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-gray-400">
                      {formatTime(event.end_time)}
                    </div>
                  </div>

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {event.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 mt-0.5">
                      {event.program && event.program !== 'other' && (
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded"
                          style={{ backgroundColor: PROGRAM_COLORS[event.program] + '20', color: PROGRAM_COLORS[event.program] }}
                        >
                          {PROGRAM_LABELS[event.program] || event.program}
                        </span>
                      )}
                      {event.cohort_number && (
                        <span className="text-[10px] text-gray-500 dark:text-gray-400">
                          C{event.cohort_number}
                        </span>
                      )}
                      {event.room && (
                        <span className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-0.5">
                          <MapPin className="h-2.5 w-2.5" /> {event.room}
                        </span>
                      )}
                      {event.instructor_names && event.instructor_names.length > 0 && (
                        <span className="text-[10px] text-gray-500 dark:text-gray-400 flex items-center gap-0.5">
                          <Users className="h-2.5 w-2.5" /> {event.instructor_names.join(', ')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Labs Only: extra info */}
                  {presetView === 'labs' && event.source === 'lab_day' && (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      {event.metadata?.station_count !== undefined && (
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {String(event.metadata.station_count)} stations
                        </span>
                      )}
                      <Link
                        href={event.linked_url || '#'}
                        onClick={e => e.stopPropagation()}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-0.5"
                      >
                        <Eye className="h-3 w-3" /> View
                      </Link>
                    </div>
                  )}

                  {/* Status badge */}
                  {isDraft && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-yellow-100 dark:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 flex-shrink-0">
                      Draft
                    </span>
                  )}
                  {isCancelled && (
                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 flex-shrink-0">
                      Cancelled
                    </span>
                  )}

                  {/* Link arrow */}
                  {event.linked_url && presetView !== 'labs' && (
                    <ChevronRight className="h-4 w-4 text-gray-400 dark:text-gray-500 flex-shrink-0 mt-1" />
                  )}
                </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Page export with Suspense ────────────────────────────────────────

export default function CalendarPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    }>
      <CalendarContent />
    </Suspense>
  );
}
