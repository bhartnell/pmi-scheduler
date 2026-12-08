'use client';

import { useSession } from 'next-auth/react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import {
  CheckCircle,
  XCircle,
  AlertTriangle,
  Save,
  Lock,
} from 'lucide-react';
import TimerBanner from '@/components/TimerBanner';
import SkillSheetPanel from '@/components/SkillSheetPanel';
import NremtCandidateInstructions from '@/components/NremtCandidateInstructions';
import NremtTimer, { isDualStation } from '@/components/NremtTimer';
import type { NremtTimerHandle } from '@/components/NremtTimer';
import NremtStickyNotesPanel from '@/components/NremtStickyNotesPanel';
import BreadcrumbNames from '@/components/layout/BreadcrumbNames';
import LabDayChat from '@/components/lab-day/LabDayChat';
import SkillDrillReference from '@/components/lab-day/SkillDrillReference';
import { useToast } from '@/components/Toast';

// Sub-components
import GradingHeader from '@/components/grading/GradingHeader';
import ScenarioGrading from '@/components/grading/ScenarioGrading';
import EvaluationCriteria from '@/components/grading/EvaluationCriteria';
import StudentSelection from '@/components/grading/StudentSelection';
import DualPaneGrading from '@/components/grading/DualPaneGrading';
import FlaggingPanel from '@/components/grading/FlaggingPanel';
import { fetchAbsentStudentIds } from '@/lib/absent-students';
import ScenarioReferencePanel from '@/components/grading/ScenarioReferencePanel';

// Types and constants from shared module
import {
  toArray,
  EVALUATION_CRITERIA,
  SKILLS_EVALUATION_CRITERIA,
  getMatchingMnemonic,
  buildDefaultSubItems,
  autoRatingFromSubItems,
} from '@/components/grading/types';
import type {
  Student,
  LabGroup,
  Station,
  CriteriaRating,
  SubItem,
} from '@/components/grading/types';

export default function GradeStationPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const stationId = params?.id as string;

  // Retake mode detection from URL params
  const isRetakeMode = searchParams?.get('retake') === 'true';
  const retakeStudentId = searchParams?.get('student_id') || null;
  const retakeStudentName = searchParams?.get('student_name') || null;
  const retakeSkillSheetId = searchParams?.get('skill_sheet_id') || null;
  const retakeOriginalEvalId = searchParams?.get('original_evaluation_id') || null;

  const toast = useToast();
  const [station, setStation] = useState<Station | null>(null);
  const [labGroups, setLabGroups] = useState<LabGroup[]>([]);
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Grading state
  const [selectedGroupId, setSelectedGroupId] = useState<string>('');
  const [teamLeaderId, setTeamLeaderId] = useState<string>('');
  const [absentStudentIds, setAbsentStudentIds] = useState<Set<string>>(new Set());
  const [selectedStudentId, setSelectedStudentId] = useState<string>(''); // For skills stations
  const [rotationNumber, setRotationNumber] = useState<number>(1);
  const [criticalActions, setCriticalActions] = useState<Record<string, boolean>>({});
  const [criteriaRatings, setCriteriaRatings] = useState<CriteriaRating[]>([]);
  const [overallComments, setOverallComments] = useState('');
  const [instructorNotes, setInstructorNotes] = useState('');
  const [scenarioNotes, setScenarioNotes] = useState('');
  const [showScenarioDetails, setShowScenarioDetails] = useState(true);

  // Determine which criteria to use based on station type
  const isSkillsStation = station?.station_type === 'skills';
  const activeCriteria = isSkillsStation ? SKILLS_EVALUATION_CRITERIA : EVALUATION_CRITERIA;

  // Flagging state
  const [issueLevel, setIssueLevel] = useState<'none' | 'minor' | 'needs_followup'>('none');
  const [flagCategories, setFlagCategories] = useState<string[]>([]);

  // Auto-save state
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const savedIndicatorTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Skill sheet lookup state (maps skill name -> skill_sheet id)
  const [skillSheetIds, setSkillSheetIds] = useState<Record<string, string>>({});

  // Skill sheet panel state
  const [panelSheetId, setPanelSheetId] = useState<string | null>(null);
  const [useEmbeddedSkillSheet, setUseEmbeddedSkillSheet] = useState(false);

  // NREMT candidate instructions state
  const [nremtInstructionsRead, setNremtInstructionsRead] = useState(false);
  const [showTimerPrompt, setShowTimerPrompt] = useState(false);
  const nremtTimerRef = useRef<NremtTimerHandle>(null);

  // NREMT examiner panel state (sticky notes, critical fail, need assistance)
  const [examinerNotes, setExaminerNotes] = useState('');
  const [criticalFail, setCriticalFail] = useState(false);
  const [criticalFailNotes, setCriticalFailNotes] = useState('');
  const [assistanceRequested, setAssistanceRequested] = useState(false);
  const [assistanceAlertId, setAssistanceAlertId] = useState<string | null>(null);
  // FIX 3: Per-criterion critical failure tracking
  const [checkedCriticalCriteria, setCheckedCriticalCriteria] = useState<string[]>([]);
  const [skillSheetCriticalCriteria, setSkillSheetCriticalCriteria] = useState<string[]>([]);

  // NREMT skill sheet badge info
  const [nremtSheetSource, setNremtSheetSource] = useState<string | null>(null);
  const [nremtSheetCode, setNremtSheetCode] = useState<string | null>(null);
  // Which panel sheet has finished loading (success or not): the instructions and timer wait on it.
  const [nremtSheetFetchedId, setNremtSheetFetchedId] = useState<string | null>(null);
  const nremtCodePending = !!panelSheetId && nremtSheetFetchedId !== panelSheetId;

  // NREMT scenario reference (E201 trauma, E202 medical)
  const [nremtScenario, setNremtScenario] = useState<{
    id: string;
    title: string;
    skill_code: string;
    scenario_data: Record<string, unknown>;
  } | null>(null);

  // Dual-skill station state (O2/NRB + BVM tabbed interface)
  // NREMT scenario beside the grading sheet (xl+ only); choice remembered per browser.
  const [scenarioSideBySide, setScenarioSideBySide] = useState(true);
  const [scenarioCollapsed, setScenarioCollapsed] = useState(false);
  const [isXlScreen, setIsXlScreen] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem('nremtScenarioLayout') === 'stacked') setScenarioSideBySide(false);
    } catch {
      /* storage unavailable: keep default */
    }
    const mq = window.matchMedia('(min-width: 1280px)');
    const sync = () => setIsXlScreen(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  const handleScenarioLayoutChange = (sideBySide: boolean) => {
    setScenarioSideBySide(sideBySide);
    try {
      localStorage.setItem('nremtScenarioLayout', sideBySide ? 'side' : 'stacked');
    } catch {
      /* ignore */
    }
  };
  const [dualSkillActiveTab, setDualSkillActiveTab] = useState<number>(0);
  const [dualSkillTab2Unlocked, setDualSkillTab2Unlocked] = useState(false);
  const [dualSkillToast, setDualSkillToast] = useState<string | null>(null);

  // Reset signal for SkillSheetPanel — incremented to force its form to reset
  // from the outside (used when we defer reset for the dual-station handoff modal).
  const [skillSheetResetSignal, setSkillSheetResetSignal] = useState<number>(0);

  // Key for NremtCandidateInstructions — incremented to re-mount the component
  // (resets its local "expanded" / "read" state to defaults).
  const [nremtInstructionsKey, setNremtInstructionsKey] = useState<number>(0);

  // Handle need assistance - send alert to coordinator
  const handleNeedAssistance = useCallback(async () => {
    if (!station?.lab_day?.id || !stationId) return;
    try {
      const res = await fetch(`/api/lab-management/lab-days/${station.lab_day.id}/assistance-alerts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          station_id: stationId,
          station_name: station.custom_title || station.skill_name || `Station ${station.station_number}`,
          notes: examinerNotes ? `Examiner notes: ${examinerNotes}` : null,
        }),
      });
      if (res.ok) {
        const resData = await res.json();
        setAssistanceRequested(true);
        if (resData.alert?.id) setAssistanceAlertId(resData.alert.id);
      }
    } catch (err) {
      console.error('Failed to send assistance alert:', err);
    }
  }, [station, stationId, examinerNotes]);

  // FIX 6: Clear an active assistance alert
  const handleClearAssistance = useCallback(async () => {
    if (!station?.lab_day?.id || !assistanceAlertId) {
      setAssistanceRequested(false);
      return;
    }
    try {
      await fetch(`/api/lab-management/lab-days/${station.lab_day.id}/assistance-alerts`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alert_id: assistanceAlertId, resolve: true }),
      });
    } catch (err) {
      console.error('Failed to clear assistance alert:', err);
    }
    setAssistanceRequested(false);
    setAssistanceAlertId(null);
  }, [station, assistanceAlertId]);

  // Evaluation tracking for auto-advance
  const [evaluatedStudents, setEvaluatedStudents] = useState<Record<string, string>>({});
  const [inProgressStudents, setInProgressStudents] = useState<Record<string, string>>({});

  // Dual-station (O2/NRB E204 -> BVM E203) handoff state
  const [bvmStationId, setBvmStationId] = useState<string | null>(null);
  const [dualStationPrompt, setDualStationPrompt] = useState<null | {
    studentName: string;
    studentId: string;
    bvmStationId: string;
  }>(null);

  // Computed values
  const selectedGroup = labGroups.find(g => g.id === selectedGroupId);
  const satisfactoryCount = criteriaRatings.filter(r => r.rating === 'S').length;
  const needsImprovementCount = criteriaRatings.filter(r => r.rating === 'NI').length;
  const unsatisfactoryCount = criteriaRatings.filter(r => r.rating === 'U').length;
  const allRated = criteriaRatings.length > 0 && criteriaRatings.every(r => r.rating !== null);
  const totalCriteria = criteriaRatings.length;
  // NREMT psychomotor testing (E204 sheet) stays STRICT — completeness +
  // justification are required there. Everything else is the generic/formative
  // sheet, which must be NON-BLOCKING: an instructor can mark a concern (incl.
  // affective/behavioral, kept via the flag) and still submit and move on.
  const strictNremt = nremtSheetCode === 'E204';

  // Pass calculation - different for skills vs scenario
  const skillsPass = satisfactoryCount === 4;
  const skillsNeedsPractice = satisfactoryCount >= 3 && satisfactoryCount < 4;
  const phase1Pass = isSkillsStation ? skillsPass : satisfactoryCount >= 6;
  const phase2Pass = isSkillsStation ? skillsPass : satisfactoryCount >= 7;

  // Build student queue for the skill sheet panel
  const studentQueue = allStudents.map(s => ({
    id: s.id,
    name: `${s.first_name} ${s.last_name}`,
    evaluated: !!evaluatedStudents[s.id],
    evaluationId: evaluatedStudents[s.id] || inProgressStudents[s.id] || undefined,
    inProgress: !!inProgressStudents[s.id] && !evaluatedStudents[s.id],
  }));

  // Dual-skill station detection: when station has 2+ skill sheets available
  const skillSheetEntries = Object.entries(skillSheetIds);
  const isDualSkillStation = isSkillsStation && skillSheetEntries.length >= 2 &&
    isDualStation(station?.custom_title || station?.skill_name || '');
  const dualSkillSheets = isDualSkillStation ? skillSheetEntries.slice(0, 2) : [];
  // Side-by-side only for NREMT scenario stations, wide screens, single skill sheet, scenario expanded.
  const scenarioCanSplit =
    !!station?.lab_day?.is_nremt_testing && !!nremtScenario && !isDualSkillStation && isXlScreen;
  const scenarioSplitActive = scenarioCanSplit && scenarioSideBySide && !scenarioCollapsed;

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/signin');
    }
  }, [status, router]);

  // Guards against NextAuth refetching the `session` object on every window
  // focus (tab switch, alt-tab). Without this, that spurious re-render was
  // re-triggering fetchStation() -> a brand-new `station` object reference ->
  // buildInitialCriteriaRatings() re-running -> setCriteriaRatings() wiping
  // the examiner's in-progress S/NI/U selections mid-grade (looked like the
  // rating buttons had stopped responding). Only re-fetch when the station
  // actually changes.
  const prevStationIdRef = useRef<string>('');
  useEffect(() => {
    if (session && stationId && prevStationIdRef.current !== stationId) {
      prevStationIdRef.current = stationId;
      fetchStation();
    }
  }, [session, stationId]);

  // Hub-board absence for this station's lab day (read-only; display only, never blocks a pick).
  useEffect(() => {
    const labDayId = station?.lab_day?.id;
    if (!labDayId) return;
    let cancelled = false;
    fetchAbsentStudentIds([labDayId]).then(ids => { if (!cancelled) setAbsentStudentIds(ids); });
    return () => { cancelled = true; };
  }, [station?.lab_day?.id]);

  useEffect(() => {
    if (station?.lab_day?.cohort?.id) {
      fetchLabGroups(station.lab_day.cohort.id);
      // Also fetch all students for skills station dropdown
      if (station.station_type === 'skills') {
        fetchAllStudents(station.lab_day.cohort.id, !!station.lab_day.is_nremt_testing);
      }
    }
  }, [station]);

  // Auto-select student when in retake mode
  useEffect(() => {
    if (isRetakeMode && retakeStudentId && allStudents.length > 0) {
      setSelectedStudentId(retakeStudentId);
    }
  }, [isRetakeMode, retakeStudentId, allStudents]);

  // Dual-station handoff: when grading an O2/NRB (E204) station, look up the
  // sibling BVM (E203) station on the same lab day so we can prompt the
  // examiner to continue with the same student.
  useEffect(() => {
    const labDayId = station?.lab_day?.id;
    if (!labDayId || nremtSheetCode !== 'E204') {
      setBvmStationId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/lab-management/lab-days/${labDayId}/station-by-nremt-code?code=E203&from=${encodeURIComponent(station?.id || '')}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.success && data.station?.id) {
          setBvmStationId(data.station.id);
        }
      } catch {
        /* ignore — fall through to normal auto-advance */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [station?.lab_day?.id, station?.id, nremtSheetCode]);

  // Handoff target: when navigating from a paired station with ?student=...,
  // pre-select that student once the roster is loaded.
  useEffect(() => {
    const handoffStudentId = searchParams?.get('student');
    if (handoffStudentId && allStudents.some(s => s.id === handoffStudentId)) {
      setSelectedStudentId(handoffStudentId);
    }
  }, [searchParams, allStudents]);

  useEffect(() => {
    // Initialize critical actions checkboxes when scenario loads
    if (station?.scenario?.critical_actions) {
      const actions = toArray(station.scenario.critical_actions);
      const initial: Record<string, boolean> = {};
      actions.forEach((action, index) => {
        initial[`action-${index}`] = false;
      });
      setCriticalActions(initial);
    }
  }, [station?.scenario?.critical_actions]);

  // Builds a fresh criteria-ratings array for the current station.
  // Used by the initial mount effect AND by the post-grade form
  // reset — the reset previously called setCriteriaRatings([]) and
  // relied on the init effect to repopulate, but that effect only
  // fires when station?.station_type changes, which doesn't happen
  // between grades. Result: rubric went empty, grade buttons had
  // nothing to render against, scoring broke. Centralizing the
  // builder removes that drift.
  const buildInitialCriteriaRatings = useCallback((): CriteriaRating[] => {
    if (!station) return [];
    const criteria = station.station_type === 'skills' ? SKILLS_EVALUATION_CRITERIA : EVALUATION_CRITERIA;
    return criteria.map(c => {
      const mnemonic = getMatchingMnemonic(c.name);
      return {
        criteria_id: c.id,
        criteria_name: c.name,
        rating: null,
        notes: '',
        ...(mnemonic ? { sub_items: buildDefaultSubItems(mnemonic) } : {}),
      };
    });
  }, [station]);

  useEffect(() => {
    // Initialize criteria ratings on first load (or when station
    // type swaps, e.g. when the operator navigates from a skills
    // station to a scenario station).
    if (station) {
      setCriteriaRatings(buildInitialCriteriaRatings());
    }
  }, [station?.station_type, buildInitialCriteriaRatings]);

  // Look up skill sheets for each assigned skill by name + program
  useEffect(() => {
    if (station?.lab_day?.cohort?.program?.abbreviation) {
      const allSkillNames: string[] = [];
      if (station.station_skills) {
        for (const ss of station.station_skills) {
          allSkillNames.push(ss.skill.name);
        }
      }
      if (station.custom_skills) {
        for (const cs of station.custom_skills) {
          allSkillNames.push(cs.name);
        }
      }
      let mainSkillName = station.skill_name || station.custom_title;
      if (mainSkillName) {
        const prefixMatch = mainSkillName.match(/^[A-Za-z0-9]+\s+\d{1,2}\/\d{1,2}\/\d{2,4}\s*[-–]\s*(.+)$/);
        if (prefixMatch) {
          mainSkillName = prefixMatch[1].trim();
        }
        allSkillNames.push(mainSkillName);
      }
      if (allSkillNames.length > 0) {
        lookupSkillSheets(allSkillNames, station.lab_day.cohort.program.abbreviation);
      }
    }
  }, [station]);

  // Auto-open embedded skill sheet when available for skills stations
  useEffect(() => {
    if (isSkillsStation && station && Object.keys(skillSheetIds).length > 0) {
      // Find the main skill's sheet ID
      let mainSkillName = station.skill_name || station.custom_title;
      if (mainSkillName) {
        const prefixMatch = mainSkillName.match(/^[A-Za-z0-9]+\s+\d{1,2}\/\d{1,2}\/\d{2,4}\s*[-–]\s*(.+)$/);
        if (prefixMatch) mainSkillName = prefixMatch[1].trim();
      }
      const sheetId = skillSheetIds[mainSkillName || '']
        || Object.values(skillSheetIds)[0];
      if (sheetId) {
        setPanelSheetId(sheetId);
        setUseEmbeddedSkillSheet(true);
      }
    }
  }, [isSkillsStation, station, skillSheetIds]);

  // FIX 3: Fetch critical criteria from the skill sheet for the NREMT examiner panel
  // Also fetches NREMT badge info (source, nremt_code) for any skill sheet
  useEffect(() => {
    if (!panelSheetId) return;
    // Ignore a stale answer if the sheet changed while this fetch was in flight.
    let cancelled = false;
    // Never leave the proctor waiting more than 5 seconds for the sheet code:
    // after that the safe name match is used (a late code only re-seeds an unstarted timer).
    const giveUpTimer = setTimeout(() => {
      if (!cancelled) setNremtSheetFetchedId(panelSheetId);
    }, 5000);
    (async () => {
      try {
        const res = await fetch(`/api/skill-sheets/${panelSheetId}`);
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          if (cancelled) return;
          if (data.success && data.sheet) {
            // Store NREMT badge info
            if (data.sheet.source) setNremtSheetSource(data.sheet.source);
            if (data.sheet.nremt_code) setNremtSheetCode(data.sheet.nremt_code);
            // Critical criteria only needed for NREMT testing mode
            if (station?.lab_day?.is_nremt_testing) {
              const critFailures = data.sheet.critical_failures || [];
              setSkillSheetCriticalCriteria(critFailures);
            }
          }
        }
      } catch { /* ignore */ }
      finally { if (!cancelled) setNremtSheetFetchedId(panelSheetId); }
    })();
    return () => {
      cancelled = true;
      clearTimeout(giveUpTimer);
    };
  }, [panelSheetId, station?.lab_day?.is_nremt_testing]);

  // Fetch NREMT scenario reference when station + nremt_code are available
  // and a selected_scenario_id is stored on the station metadata.
  useEffect(() => {
    const code = nremtSheetCode;
    if (!station || !code) {
      setNremtScenario(null);
      return;
    }
    if (code !== 'E201' && code !== 'E202') {
      setNremtScenario(null);
      return;
    }
    const metadata = (station.metadata ?? null) as Record<string, unknown> | null;
    const selectedId = metadata && typeof metadata.selected_scenario_id === 'string'
      ? (metadata.selected_scenario_id as string)
      : null;
    if (!selectedId) {
      setNremtScenario(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/nremt-scenarios/${selectedId}`);
        if (!res.ok) {
          if (!cancelled) setNremtScenario(null);
          return;
        }
        const data = await res.json();
        if (!cancelled && data.success && data.scenario) {
          setNremtScenario(data.scenario);
        }
      } catch {
        if (!cancelled) setNremtScenario(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [station, nremtSheetCode]);

  // ── NREMT retake: auto-rotate E201/E202 scenario ──────────────────────
  //
  // When an instructor opens the grade page in retake mode for an E201
  // (medical) or E202 (trauma) station, call the /scenario/rotate
  // endpoint once so the station swaps to a scenario the student did
  // NOT see on their first attempt. The endpoint excludes the station's
  // currently-selected scenario and prefers ones not already in use by
  // sibling stations.
  //
  // Guarded by a ref so hitting Refresh doesn't keep rotating every
  // reload. Only fires after station + nremtSheetCode are loaded.
  //
  // Added 2026-04-15: failed students at station 2 (E202) and station 3
  // (E201) were getting the same scenario twice because the station
  // metadata never updated between attempts.
  const retakeRotateRunRef = useRef(false);
  useEffect(() => {
    if (retakeRotateRunRef.current) return;
    if (!isRetakeMode) return;
    if (!station?.id) return;
    if (!nremtSheetCode || (nremtSheetCode !== 'E201' && nremtSheetCode !== 'E202')) return;

    // Skip auto-rotate on overflow stations (added_during_exam). These are
    // dedicated retake stations with deliberately-chosen scenarios — rotating
    // them overwrites the coordinator's choice. Auto-rotate only applies to
    // original stations where retakes land because no overflow exists.
    const meta = (station.metadata ?? null) as Record<string, unknown> | null;
    if (meta?.added_during_exam) {
      retakeRotateRunRef.current = true;
      return;
    }

    retakeRotateRunRef.current = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/lab-management/stations/${station.id}/scenario/rotate`,
          { method: 'POST' }
        );
        const data = await res.json().catch(() => null);
        if (data?.success && data.scenario) {
          // Update local state + station.metadata so the scenario panel
          // re-renders with the new dispatch without a page reload.
          setNremtScenario(data.scenario);
          setStation((prev) =>
            prev
              ? {
                  ...prev,
                  metadata: {
                    ...(prev.metadata as Record<string, unknown> | null ?? {}),
                    selected_scenario_id: data.scenario.id,
                  },
                }
              : prev
          );
        } else if (data?.error) {
          console.warn('[retake-rotate]', data.error);
        }
      } catch (e) {
        console.warn('[retake-rotate] failed to rotate scenario:', e);
      }
    })();
  }, [isRetakeMode, station?.id, nremtSheetCode]);

  // Dual-skill timer phase change handler
  const handleTimerPhaseChange = useCallback((phaseIdx: number, phaseName: string) => {
    // Phases: 0=O2 Prep, 1=O2 Eval, 2=BVM Prep, 3=BVM Eval
    // Unlock Tab 2 when BVM Prep starts (phase 2)
    if (phaseIdx >= 2 && !dualSkillTab2Unlocked) {
      setDualSkillTab2Unlocked(true);
      setDualSkillToast('O2/NRB time complete - BVM Ventilation now active');
      // Auto-switch to Tab 2
      setDualSkillActiveTab(1);
      // Clear toast after 5 seconds
      setTimeout(() => setDualSkillToast(null), 5000);
    }
  }, [dualSkillTab2Unlocked]);

  const fetchStation = async () => {
    try {
      const res = await fetch(`/api/lab-management/stations/${stationId}`);
      const data = await res.json();
      if (data.success) {
        setStation(data.station);
      }
    } catch (error) {
      console.error('Error fetching station:', error);
    }
    setLoading(false);
  };

  // Look up skill sheets for all skill names in a single bulk request
  const lookupSkillSheets = async (skillNames: string[], program: string) => {
    try {
      const res = await fetch(`/api/skill-sheets/by-skill-name/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names: skillNames, program: program.toLowerCase() }),
      });
      const data = await res.json();
      if (data.success && data.results) {
        setSkillSheetIds(data.results);
      }
    } catch {
      const results: Record<string, string> = {};
      await Promise.all(
        skillNames.map(async (skillName) => {
          try {
            const res = await fetch(`/api/skill-sheets/by-skill-name?name=${encodeURIComponent(skillName)}&program=${encodeURIComponent(program.toLowerCase())}`);
            const data = await res.json();
            if (data.success && data.sheets && data.sheets.length > 0) {
              results[skillName] = data.sheets[0].id;
            }
          } catch { /* ignore */ }
        })
      );
      setSkillSheetIds(results);
    }
  };

  const fetchLabGroups = async (cohortId: string) => {
    try {
      const res = await fetch(`/api/lab-management/groups?cohortId=${cohortId}&include=members`);
      const data = await res.json();
      if (data.success && data.groups) {
        const groupsWithMembers = data.groups.map((group: any) => ({
          id: group.id,
          name: group.name,
          members: (group.members || []).map((m: any) => ({
            id: m.id,
            student: {
              id: m.id,
              first_name: m.first_name,
              last_name: m.last_name,
              photo_url: m.photo_url
            }
          }))
        }));
        setLabGroups(groupsWithMembers);
      }
    } catch (error) {
      console.error('Error fetching lab groups:', error);
    }
  };

  // NREMT testing days list active students only, so the list and its "N students evaluated" total match
  // the hub (withdrawn students stay out). Regular lab days keep asking for every status, as before.
  const fetchAllStudents = async (cohortId: string, activeOnly = false) => {
    try {
      const res = await fetch(`/api/lab-management/students?cohortId=${cohortId}${activeOnly ? '&status=active' : ''}`);
      const data = await res.json();
      if (data.success && data.students) {
        setAllStudents(data.students.map((s: any) => ({
          id: s.id,
          first_name: s.first_name,
          last_name: s.last_name,
          photo_url: s.photo_url
        })));
      }
    } catch (error) {
      console.error('Error fetching students:', error);
    }
  };

  const updateRating = (criteriaId: string, rating: 'S' | 'NI' | 'U') => {
    setCriteriaRatings(prev =>
      prev.map(r => {
        if (r.criteria_id === criteriaId) {
          return { ...r, rating: r.rating === rating ? null : rating };
        }
        return r;
      })
    );
    triggerAutoSave();
  };

  const updateNotes = (criteriaId: string, notes: string) => {
    setCriteriaRatings(prev =>
      prev.map(r => r.criteria_id === criteriaId ? { ...r, notes } : r)
    );
    triggerAutoSave();
  };

  const updateSubItems = (criteriaId: string, subItems: SubItem[]) => {
    const suggestedRating = autoRatingFromSubItems(subItems);
    setCriteriaRatings(prev =>
      prev.map(r => {
        if (r.criteria_id !== criteriaId) return r;
        return { ...r, sub_items: subItems, rating: suggestedRating ?? r.rating };
      })
    );
    triggerAutoSave();
  };

  // Clear all parent-owned evaluation state after a submit so a fresh selection
  // starts clean. Does NOT auto-advance to the next student — the examiner
  // must explicitly pick the next student from the dropdown.
  const resetParentEvaluationState = useCallback(() => {
    setSelectedStudentId('');
    setExaminerNotes('');
    setCriticalFail(false);
    setCriticalFailNotes('');
    setCheckedCriticalCriteria([]);
    setAssistanceRequested(false);
    setAssistanceAlertId(null);
    // Re-mount the "Read to Candidate" instructions card so it returns to
    // its default expanded state for the next student.
    setNremtInstructionsKey(k => k + 1);
    setNremtInstructionsRead(false);
    setShowTimerPrompt(false);
  }, []);

  // Handle evaluation saved from SkillSheetPanel. We no longer auto-advance —
  // the form is simply reset (via onAfterSubmit) and the examiner selects the
  // next student manually.
  const handleEvaluationSaved = useCallback((savedStudentId: string, evaluationId: string, evalStatus: 'complete' | 'in_progress') => {
    if (evalStatus === 'in_progress') {
      setInProgressStudents(prev => ({ ...prev, [savedStudentId]: evaluationId }));
      return;
    }

    // Mark as completed
    setEvaluatedStudents(prev => ({ ...prev, [savedStudentId]: evaluationId }));
    setInProgressStudents(prev => {
      const next = { ...prev };
      delete next[savedStudentId];
      return next;
    });
  }, []);

  // Called from SkillSheetPanel AFTER a successful complete save. Returning
  // true tells the panel to DEFER its internal form reset — the parent will
  // trigger the reset later (via resetSignal) after dismissing a modal.
  const handleAfterSkillSheetSubmit = useCallback((): boolean => {
    // Dual-station handoff: if this is the O2/NRB (E204) station and a paired
    // BVM (E203) station exists, show the prompt BEFORE clearing anything.
    // The prompt's buttons will complete the reset.
    if (nremtSheetCode === 'E204' && bvmStationId && selectedStudentId) {
      const savedStudent = allStudents.find(s => s.id === selectedStudentId);
      const studentName = savedStudent
        ? `${savedStudent.first_name} ${savedStudent.last_name}`
        : 'this student';
      setDualStationPrompt({
        studentName,
        studentId: selectedStudentId,
        bvmStationId,
      });
      return true; // defer reset until modal is dismissed
    }

    // Normal path: clear parent state immediately. Panel will reset its own
    // internal form state (since we return false).
    resetParentEvaluationState();
    return false;
  }, [nremtSheetCode, bvmStationId, selectedStudentId, allStudents, resetParentEvaluationState]);

  const handleSave = async (emailPref: string = 'queued', saveAsStatus: string = 'complete') => {
    const isInProgress = saveAsStatus === 'in_progress';

    // Validation - different for skills vs scenario stations
    if (isSkillsStation) {
      if (!selectedStudentId) {
        alert('Please select a student');
        return;
      }
    } else if (!isInProgress) {
      if (!selectedGroupId) {
        alert('Please select a lab group');
        return;
      }
      if (!teamLeaderId) {
        alert('Please select a team leader');
        return;
      }
      // Completeness + NI/U justification BLOCK only for strict NREMT testing.
      // On the generic sheet they're skipped so submission is never blocked.
      if (strictNremt && !allRated) {
        alert(`Please rate all ${criteriaRatings.length} criteria`);
        return;
      }

      if (strictNremt) {
        const overallCommentsTrimmed = overallComments.trim();
        const hasOverallJustification = overallCommentsTrimmed.length >= 10;
        const missingNotes = criteriaRatings.filter(r =>
          (r.rating === 'NI' || r.rating === 'U') && (!r.notes || r.notes.trim() === '')
        );
        if (missingNotes.length > 0 && !hasOverallJustification) {
          const criteriaNames = missingNotes.map(r => r.criteria_name).join(', ');
          alert(
            `Please add notes for the following "Needs Improvement" or "Unsatisfactory" ratings:\n\n${criteriaNames}\n\n` +
            `OR add justification to the Overall Comments field (10+ characters).`,
          );
          return;
        }
      }

      if (issueLevel === 'needs_followup' && flagCategories.length === 0) {
        alert('Please select at least one category when flagging for follow-up');
        return;
      }
    } else {
      // In-progress: only need group selected for scenarios
      if (!selectedGroupId) {
        alert('Please select a lab group');
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        lab_station_id: stationId,
        lab_day_id: station?.lab_day?.id,
        cohort_id: station?.lab_day?.cohort?.id,
        rotation_number: rotationNumber,
        team_lead_id: isSkillsStation ? null : teamLeaderId,
        graded_by: session?.user?.email,
        criteria_ratings: criteriaRatings,
        overall_comments: overallComments,
        scenario_notes: scenarioNotes || null,
        instructor_notes: instructorNotes || null,
        overall_score: satisfactoryCount,
        issue_level: issueLevel,
        flag_categories: flagCategories.length > 0 ? flagCategories : null,
        flagged_for_review: issueLevel === 'needs_followup',
        email_status: isInProgress ? 'pending' : emailPref,
        status: saveAsStatus,
      };

      const res = await fetch('/api/lab-management/assessments/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (data.success) {
        // Team-lead ledger row is now written server-side by the assessments/scenario POST.

        setHasUnsavedChanges(false);

        // If Send Now, fire scenario email immediately.
        let emailSent = false;
        // Students who would have received the email but had no
        // address on file. Surfaced separately from emailSent so
        // the toast can explicitly name them — silent no-op was
        // previously indistinguishable from a successful send
        // (May 21 lab: PM G15 had 0/20 students with emails and
        // every "send" appeared to succeed).
        let noEmailNames: string[] = [];
        if (!isInProgress && emailPref === 'sent' && data.assessment?.id) {
          try {
            const emailRes = await fetch('/api/lab-management/assessments/scenario/send-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ assessment_id: data.assessment.id }),
            });
            const emailData = await emailRes.json().catch(() => null);
            // Best-effort flag for the toast — the email path is
            // non-critical so a failure here doesn't block the save
            // confirmation; the user still sees a grade-submitted
            // toast even if Resend hiccupped.
            emailSent = emailRes.ok && (emailData?.sent ?? 0) > 0;
            if (Array.isArray(emailData?.no_email_recipients)) {
              noEmailNames = emailData.no_email_recipients
                .map((r: { name?: string }) => r.name)
                .filter(Boolean);
            }
          } catch { /* non-critical */ }
        }

        if (isInProgress) {
          toast.info('Progress saved - you can continue later');
        } else {
          // Stay on the grading page and ready up for the next
          // student. Previously this alerted + router.pushed back
          // to the lab day, forcing the coordinator to re-enter the
          // grading page once per student — that adds ~6 clicks
          // per grade across a typical NREMT day. The toast carries
          // the recipient name so the action is still traceable.
          // Group members carry a nested `student` payload; skills
          // stations grade an individual from allStudents directly.
          // Resolve the recipient name across both shapes so the
          // toast names whoever just got the grade.
          const tlMember = labGroups
            .find(g => g.id === selectedGroupId)?.members
            .find(m => m.id === teamLeaderId);
          const skillStudent = allStudents.find(s => s.id === selectedStudentId);
          const recipient = tlMember?.student ?? skillStudent;
          const recipientName = recipient
            ? `${recipient.first_name} ${recipient.last_name}`
            : 'student';
          toast.success(
            emailSent
              ? `Grade submitted and email sent to ${recipientName}`
              : emailPref === 'sent'
                ? `Grade submitted; email queued for ${recipientName}`
                : `Grade saved for ${recipientName}`,
          );
          // Separate warning toast when one or more students in the
          // group had no email address on file. Distinct from the
          // success toast above so the operator sees BOTH the
          // confirmation and the warning, instead of conflating
          // "nothing was sent" with "send failed."
          if (noEmailNames.length > 0) {
            const list = noEmailNames.length <= 3
              ? noEmailNames.join(', ')
              : `${noEmailNames.slice(0, 3).join(', ')} +${noEmailNames.length - 3} more`;
            // Use addToast directly so we can extend the duration —
            // the no-email warning needs to linger longer than the
            // default 5s success toast so the operator can read the
            // student names before it disappears.
            toast.addToast(
              'error',
              `No email address on file for ${list}. Their feedback was NOT sent - add their email in the cohort roster to enable future sends.`,
              9000,
            );
          }

          // Reset form for the next student. Keep selectedGroupId
          // (same group typically rotates team leaders) and
          // rotationNumber (still in the same rotation slot).
          // Re-INITIALIZE criteriaRatings (not blank it!) so the
          // rubric rows re-render with rating=null. Blanking to []
          // here regressed grading in May 21 lab — buttons had
          // nothing to bind to.
          setTeamLeaderId('');
          setSelectedStudentId('');
          setCriticalActions(() => {
            // Also re-init critical-action checkboxes from scenario.
            const out: Record<string, boolean> = {};
            const actions = toArray(station?.scenario?.critical_actions);
            actions.forEach((_a, i) => { out[`action-${i}`] = false; });
            return out;
          });
          setCriteriaRatings(buildInitialCriteriaRatings());
          setOverallComments('');
          setInstructorNotes('');
          setScenarioNotes('');
          setExaminerNotes('');
          setIssueLevel('none');
          setFlagCategories([]);
          setSaveStatus('idle');
          setHasUnsavedChanges(false);

          // Scroll back to the top so the next student selection is
          // the first thing the coordinator sees — without this the
          // page stays at the bottom of the grade form, which feels
          // like nothing happened.
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }
      } else {
        alert('Failed to save: ' + (data.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Error saving assessment:', error);
      alert('Failed to save assessment');
    }
    setSaving(false);
  };

  // Auto-save function
  const autoSave = useCallback(async () => {
    if (isSkillsStation && !selectedStudentId) return;
    if (!isSkillsStation && !selectedGroupId) return;

    setSaveStatus('saving');
    setHasUnsavedChanges(false);

    try {
      const payload = {
        lab_station_id: stationId,
        lab_day_id: station?.lab_day?.id,
        cohort_id: station?.lab_day?.cohort?.id,
        rotation_number: rotationNumber,
        team_lead_id: isSkillsStation ? null : teamLeaderId,
        graded_by: session?.user?.email,
        criteria_ratings: criteriaRatings,
        overall_comments: overallComments,
        scenario_notes: scenarioNotes || null,
        instructor_notes: instructorNotes || null,
        overall_score: satisfactoryCount,
        issue_level: issueLevel,
        flag_categories: flagCategories.length > 0 ? flagCategories : null,
        flagged_for_review: issueLevel === 'needs_followup',
        email_status: 'pending',
        status: 'in_progress',
      };

      const res = await fetch('/api/lab-management/assessments/scenario', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (data.success) {
        setSaveStatus('saved');

        if (savedIndicatorTimerRef.current) {
          clearTimeout(savedIndicatorTimerRef.current);
        }
        savedIndicatorTimerRef.current = setTimeout(() => {
          setSaveStatus('idle');
        }, 3000);
      } else {
        setSaveStatus('error');
      }
    } catch (error) {
      console.error('Auto-save error:', error);
      setSaveStatus('error');
    }
  }, [
    stationId,
    station,
    rotationNumber,
    teamLeaderId,
    selectedStudentId,
    selectedGroupId,
    criteriaRatings,
    overallComments,
    instructorNotes,
    satisfactoryCount,
    issueLevel,
    flagCategories,
    isSkillsStation,
    session?.user?.email
  ]);

  // Trigger auto-save with debounce
  const triggerAutoSave = useCallback(() => {
    setHasUnsavedChanges(true);

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(() => {
      autoSave();
    }, 2000);
  }, [autoSave]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
      if (savedIndicatorTimerRef.current) {
        clearTimeout(savedIndicatorTimerRef.current);
      }
    };
  }, []);

  // Warn about unsaved changes before leaving
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedChanges) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  if (status === 'loading' || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!session) return null;

  if (!station) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center">
        <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-8 text-center">
          <p className="text-gray-600 dark:text-gray-400">Station not found</p>
          <Link href="/labs/schedule" className="text-blue-600 dark:text-blue-400 hover:underline mt-4 block">
            Back to Schedule
          </Link>
        </div>
      </div>
    );
  }

  const scenario = station.scenario;

  // Get selected student name
  const selectedStudent = allStudents.find(s => s.id === selectedStudentId);
  const selectedStudentName = selectedStudent ? `${selectedStudent.first_name} ${selectedStudent.last_name}` : undefined;

  // Skill drill stations are practice / student-led — NO grading
  // rubric, NO Platinum documentation, NO scenario criteria. Just
  // show the structured drill reference (concept, run steps,
  // equipment, setups, instructor notes) and an optional notes
  // textarea for free-form observations.
  //
  // 2026-05-28: previously this page tried to render the scenario
  // grading rubric for skill_drill stations even though no scenario
  // is attached, resulting in an empty grading panel with no drill
  // content. Now we early-return a dedicated view per the skill-drill
  // brief.
  if (station.station_type === 'skill_drill') {
    return (
      <SkillDrillStationView
        station={station}
        labDayId={station.lab_day?.id}
        userEmail={session?.user?.email || undefined}
        userName={session?.user?.name || undefined}
      />
    );
  }

  // Scenario stations: case on the left, grading on the right (layout only; same state + handlers).
  const useSplitGrading = !isSkillsStation && !station?.lab_day?.is_nremt_testing;
  const scenarioPane = (
    <>
        {/* Scenario/Skills Station Info */}
        <ScenarioGrading
          station={station}
          showScenarioDetails={showScenarioDetails}
          onToggleScenarioDetails={() => setShowScenarioDetails(!showScenarioDetails)}
          skillSheetIds={skillSheetIds}
          onOpenSkillSheet={(sheetId) => setPanelSheetId(sheetId)}
          scenarioNotes={scenarioNotes}
          onScenarioNotesChange={(notes) => {
            setScenarioNotes(notes);
            triggerAutoSave();
          }}
          isNremtTesting={!!station?.lab_day?.is_nremt_testing}
        />
    </>
  );
  const scoringPane = (
    <>
        {/* Student/Group Selection */}
        <StudentSelection
          isSkillsStation={isSkillsStation}
          isNremtTesting={!!station?.lab_day?.is_nremt_testing}
          station={station}
          allStudents={allStudents}
          labGroups={labGroups}
          selectedGroupId={selectedGroupId}
          selectedStudentId={selectedStudentId}
          teamLeaderId={teamLeaderId}
          rotationNumber={rotationNumber}
          onSetSelectedGroupId={setSelectedGroupId}
          onSetSelectedStudentId={setSelectedStudentId}
          onSetTeamLeaderId={setTeamLeaderId}
          onSetRotationNumber={setRotationNumber}
          triggerAutoSave={triggerAutoSave}
          evaluatedStudents={evaluatedStudents}
          inProgressStudents={inProgressStudents}
          absentStudentIds={absentStudentIds}
        />

        {/* Critical Actions — ONLY for scenario stations */}
        {!isSkillsStation && scenario?.critical_actions && toArray(scenario.critical_actions).length > 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
            <h2 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2 mb-3">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              Critical Actions
            </h2>
            <div className="space-y-2">
              {toArray(scenario.critical_actions).map((action, index) => (
                <label
                  key={index}
                  className={`flex items-start gap-3 p-3 rounded-lg cursor-pointer ${
                    criticalActions[`action-${index}`] ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={criticalActions[`action-${index}`] || false}
                    onChange={(e) => {
                      setCriticalActions(prev => ({
                        ...prev,
                        [`action-${index}`]: e.target.checked
                      }));
                      triggerAutoSave();
                    }}
                    className="mt-1 w-5 h-5"
                  />
                  <span className={`text-sm ${
                    criticalActions[`action-${index}`] ? 'text-green-800 dark:text-green-300' : 'text-red-800 dark:text-red-300'
                  }`}>
                    {action}
                  </span>
                  {criticalActions[`action-${index}`] ? (
                    <CheckCircle className="w-5 h-5 text-green-500" />
                  ) : (
                    <XCircle className="w-5 h-5 text-red-500 ml-auto shrink-0" />
                  )}
                </label>
              ))}
            </div>
          </div>
        )}

        {/* Evaluation Criteria — ONLY for scenario stations, NEVER for skill sheet stations */}
        {!isSkillsStation && <EvaluationCriteria
          activeCriteria={activeCriteria}
          criteriaRatings={criteriaRatings}
          isSkillsStation={isSkillsStation}
          satisfactoryCount={satisfactoryCount}
          needsImprovementCount={needsImprovementCount}
          unsatisfactoryCount={unsatisfactoryCount}
          allRated={allRated}
          totalCriteria={totalCriteria}
          skillsPass={skillsPass}
          skillsNeedsPractice={skillsNeedsPractice}
          phase1Pass={phase1Pass}
          phase2Pass={phase2Pass}
          onUpdateRating={updateRating}
          onUpdateNotes={updateNotes}
          onUpdateSubItems={updateSubItems}
        />}

        {/* Notes — ONLY for scenario stations */}
        {!isSkillsStation && (
          <div className="grid grid-cols-2 max-md:grid-cols-1 gap-4">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
              <h2 className="font-semibold text-gray-900 dark:text-white mb-1">Notes to the student</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">Shown to the team lead on My cases.</p>
              <textarea
                value={overallComments}
                onChange={(e) => {
                  setOverallComments(e.target.value);
                  triggerAutoSave();
                }}
                placeholder="What this student should work on, feedback, observations..."
                rows={4}
                className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
              />
            </div>
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
              <h2 className="font-semibold text-gray-900 dark:text-white mb-1">Instructor notes</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">Never shown to students.</p>
              <textarea
                value={instructorNotes}
                onChange={(e) => {
                  setInstructorNotes(e.target.value);
                  triggerAutoSave();
                }}
                placeholder="For instructors only..."
                rows={4}
                className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700"
              />
            </div>
          </div>
        )}

        {/* Flagging Section — ONLY for scenario stations */}
        {!isSkillsStation && (
          <FlaggingPanel
            issueLevel={issueLevel}
            flagCategories={flagCategories}
            onSetIssueLevel={setIssueLevel}
            onSetFlagCategories={setFlagCategories}
            triggerAutoSave={triggerAutoSave}
          />
        )}

        {/* Debrief Points — ONLY for scenario stations */}
        {!isSkillsStation && scenario?.debrief_points && toArray(scenario.debrief_points).length > 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
            <h2 className="font-semibold text-gray-900 dark:text-white mb-3">Debrief Discussion Points</h2>
            <ul className="space-y-2">
              {toArray(scenario.debrief_points).map((point, index) => (
                <li key={index} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <span className="text-blue-500 dark:text-blue-400">•</span>
                  {point}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Save Buttons (Bottom) — ONLY for scenario stations */}
        {!isSkillsStation && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleSave('sent')}
                disabled={saving || (strictNremt && !allRated) || !selectedGroupId || !teamLeaderId}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-medium"
              >
                Save and send now
              </button>
              <button
                onClick={() => handleSave('queued')}
                disabled={saving || (strictNremt && !allRated) || !selectedGroupId || !teamLeaderId}
                className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed text-sm font-medium"
              >
                {saving ? (
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  <Save className="w-4 h-4" />
                )}
                {saving ? 'Saving...' : `Save and send later${selectedStudentName ? ` (${selectedStudentName})` : ''}`}
              </button>
              <button
                onClick={() => handleSave('pending', 'in_progress')}
                disabled={saving || !selectedGroupId}
                className="px-3 py-2.5 min-h-[44px] text-sm font-medium text-amber-700 dark:text-amber-300 underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Finish Later
              </button>
              <button
                onClick={() => handleSave('do_not_send')}
                disabled={saving || (strictNremt && !allRated) || !selectedGroupId || !teamLeaderId}
                className="px-3 py-2.5 min-h-[44px] text-sm font-medium text-gray-600 dark:text-gray-400 underline underline-offset-2 hover:text-gray-900 dark:hover:text-gray-200 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Do Not Send
              </button>
            </div>

            {(!selectedGroupId || !teamLeaderId || (strictNremt && !allRated)) && (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {!selectedGroupId ? 'Select a lab group' :
                 !teamLeaderId ? 'Select a team leader' :
                 `Rate all ${totalCriteria} criteria to save`}
              </p>
            )}
          </div>
        )}
    </>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
      {/* Crumbs: Labs > lab day (links to it; NREMT days link to the NREMT hub) > Station n. /labs/grade and /labs/grade/station are not pages. */}
      {station?.lab_day?.id && (
        <BreadcrumbNames
          entityTitle={`Station ${station.station_number}`}
          customSegments={{
            'labs/grade': station.lab_day.title || `Lab day ${station.lab_day.date}`,
            'labs/grade/station': '',
          }}
          customHrefs={{
            // NREMT testing days are run from the NREMT hub (proctors and stations), not the lab day page.
            'labs/grade': station.lab_day.is_nremt_testing
              ? `/labs/nremt-hub/${station.lab_day.id}`
              : `/labs/schedule/${station.lab_day.id}`,
          }}
        />
      )}

      {/* Timer Banner — FIX 4: Hidden on NREMT testing days (rotation timer irrelevant) */}
      {station?.lab_day?.id && !station?.lab_day?.is_nremt_testing && (
        <TimerBanner
          labDayId={station.lab_day.id}
          stationId={stationId}
          userEmail={session?.user?.email || undefined}
          userName={session?.user?.name || undefined}
          numRotations={4}
        />
      )}

      {/* NREMT Candidate Instructions */}
      {station?.lab_day?.is_nremt_testing && (
        <div className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 pt-2 space-y-2">
          <NremtCandidateInstructions
            key={nremtInstructionsKey}
            stationName={station.custom_title || station.skill_name || ''}
            nremtCode={nremtSheetCode}
            codePending={nremtCodePending}
            onInstructionsRead={(read) => {
              setNremtInstructionsRead(read);
              if (read && !nremtTimerRef.current?.isRunning) {
                setShowTimerPrompt(true);
              }
            }}
          />
        </div>
      )}

      {/* RETAKE ATTEMPT Banner */}
      {isRetakeMode && (
        <div className="bg-amber-500 text-white border-b border-amber-600">
          <div className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-3 flex items-center gap-3">
            <svg className="w-6 h-6 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            <div>
              <div className="font-bold text-lg">RETAKE ATTEMPT</div>
              <div className="text-sm text-amber-100">
                {retakeStudentName ? `Student: ${retakeStudentName}` : 'Retake evaluation'} - This is a second attempt. Result will be compared with first attempt.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <GradingHeader
        station={station}
        saveStatus={saveStatus}
        saving={saving}
        isSkillsStation={isSkillsStation}
        allRated={allRated}
        selectedStudentId={selectedStudentId}
        selectedGroupId={selectedGroupId}
        teamLeaderId={teamLeaderId}
        onSave={() => handleSave()}
        isNremtSheet={nremtSheetSource === 'nremt'}
        nremtCode={nremtSheetCode}
      />

      {/* FIX 1: NREMT Timer — sticky bottom bar */}
      {station?.lab_day?.is_nremt_testing && (
        <NremtTimer
          ref={nremtTimerRef}
          stationName={station.custom_title || station.skill_name || ''}
          nremtCode={nremtSheetCode}
          codePending={nremtCodePending}
          instructionsRead={nremtInstructionsRead}
          stickyBottom
          onPhaseChange={isDualSkillStation ? handleTimerPhaseChange : undefined}
        />
      )}

      {/* Auto-timer prompt after instructions read */}
      {showTimerPrompt && station?.lab_day?.is_nremt_testing && (
        <div className="fixed inset-0 bg-black/50 z-[70] flex items-end sm:items-center justify-center" onClick={() => setShowTimerPrompt(false)}>
          <div
            className="bg-white dark:bg-gray-800 w-full sm:w-auto sm:min-w-[400px] sm:max-w-md sm:rounded-xl rounded-t-xl shadow-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Ready to Begin?</h3>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">
              Instructions complete. Start the timer for{' '}
              <span className="font-semibold text-gray-900 dark:text-white">
                {station.custom_title || station.skill_name || 'this station'}
              </span>{' '}
              ({nremtTimerRef.current?.timeLimitMinutes ?? 15} minutes)?
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  nremtTimerRef.current?.start();
                  setShowTimerPrompt(false);
                }}
                className="flex-1 py-3 px-4 bg-green-600 hover:bg-green-700 text-white font-medium rounded-lg transition-colors min-h-[48px]"
              >
                Start Timer
              </button>
              <button
                onClick={() => setShowTimerPrompt(false)}
                className="flex-1 py-3 px-4 bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 font-medium rounded-lg transition-colors min-h-[48px]"
              >
                Not Yet
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dual-skill toast notification */}
      {dualSkillToast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] animate-bounce">
          <div className="bg-purple-600 text-white px-6 py-3 rounded-lg shadow-lg font-medium text-sm flex items-center gap-2">
            <CheckCircle className="w-5 h-5" />
            {dualSkillToast}
          </div>
        </div>
      )}

      {/* Embedded Skill Sheet Mode: Skills station with skill sheet available */}
      {useEmbeddedSkillSheet && panelSheetId ? (
        <main
          className={
            station?.lab_day?.is_nremt_testing
              ? // NREMT: mobile stacked (<lg) becomes 3-col grid at lg+
                'w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-4 pb-24 flex flex-col gap-4 lg:grid lg:grid-cols-[16rem_minmax(0,1fr)_20rem] lg:gap-4 lg:items-start' +
                (scenarioSplitActive ? ' xl:grid-cols-[18rem_minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[auto_minmax(0,1fr)]' : '')
              : 'flex gap-6 w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-4 pb-4'
          }
        >
          {/* Left: Student panel */}
          <div
            className={
              station?.lab_day?.is_nremt_testing
                ? scenarioSplitActive
                  ? 'xl:col-start-1 xl:row-start-1 xl:self-start pt-2 space-y-3'
                  : 'lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto pt-2 space-y-3'
                : 'w-80 shrink-0 sticky top-0 max-h-screen overflow-y-auto pt-2 space-y-4'
            }
          >
            <StudentSelection
              isSkillsStation={isSkillsStation}
              isNremtTesting={!!station?.lab_day?.is_nremt_testing}
              station={station}
              allStudents={allStudents}
              labGroups={labGroups}
              selectedGroupId={selectedGroupId}
              selectedStudentId={selectedStudentId}
              teamLeaderId={teamLeaderId}
              rotationNumber={rotationNumber}
              onSetSelectedGroupId={setSelectedGroupId}
              onSetSelectedStudentId={setSelectedStudentId}
              onSetTeamLeaderId={setTeamLeaderId}
              onSetRotationNumber={setRotationNumber}
              triggerAutoSave={triggerAutoSave}
              evaluatedStudents={evaluatedStudents}
              inProgressStudents={inProgressStudents}
              absentStudentIds={absentStudentIds}
            />
          </div>

          {/* NREMT side-by-side: scenario is its own grid cell, scrolls independently */}
          {scenarioSplitActive && nremtScenario && (
            <div className="xl:col-start-2 xl:row-start-1 xl:row-span-2 xl:sticky xl:top-[var(--grade-header-h,0px)] xl:self-start xl:max-h-[calc(100vh-var(--grade-header-h,0px)-var(--bottom-banner-h,0px))] xl:overflow-y-auto min-w-0">
              <ScenarioReferencePanel
                scenario={nremtScenario}
                collapsed={scenarioCollapsed}
                onCollapsedChange={setScenarioCollapsed}
                layoutSwitch={{ sideBySide: scenarioSideBySide, onChange: handleScenarioLayoutChange }}
              />
            </div>
          )}

          {/* Center: Skill sheet(s) — tabbed if dual-skill station */}
          <div
            className={
              station?.lab_day?.is_nremt_testing
                ? 'min-h-[60vh] min-w-0' + (scenarioSplitActive ? ' xl:col-start-3 xl:row-start-1 xl:row-span-2' : '')
                : 'flex-1 min-h-[60vh]'
            }
          >
            {/* NREMT scenario reference (E201/E202) — shown above skill sheet */}
            {nremtScenario && !scenarioSplitActive && (
              <ScenarioReferencePanel
                scenario={nremtScenario}
                collapsed={scenarioCollapsed}
                onCollapsedChange={setScenarioCollapsed}
                layoutSwitch={scenarioCanSplit ? { sideBySide: scenarioSideBySide, onChange: handleScenarioLayoutChange } : undefined}
              />
            )}
            {isDualSkillStation && dualSkillSheets.length === 2 ? (
              <>
                {/* Dual-skill tab bar */}
                <div className="flex border-b border-gray-200 dark:border-gray-700 mb-4">
                  {dualSkillSheets.map(([name], idx) => {
                    const isActive = dualSkillActiveTab === idx;
                    const isLocked = idx === 1 && !dualSkillTab2Unlocked;
                    return (
                      <button
                        key={name}
                        onClick={() => {
                          if (!isLocked) setDualSkillActiveTab(idx);
                        }}
                        disabled={isLocked}
                        className={`relative flex items-center gap-2 px-5 py-3 text-sm font-medium transition-colors ${
                          isActive
                            ? 'text-purple-700 dark:text-purple-300 border-b-2 border-purple-600 dark:border-purple-400'
                            : isLocked
                              ? 'text-gray-400 dark:text-gray-600 cursor-not-allowed'
                              : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 border-b-2 border-transparent'
                        }`}
                        title={isLocked ? 'Unlocks after Skill 1 timer completes' : `Skill ${idx + 1}: ${name}`}
                      >
                        {isLocked && <Lock className="w-3.5 h-3.5" />}
                        <span>Skill {idx + 1}: {name}</span>
                        {isActive && (
                          <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-purple-600 dark:bg-purple-400" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Render both panels but only show the active one */}
                {dualSkillSheets.map(([name, sheetId], idx) => (
                  <div key={sheetId} className={dualSkillActiveTab === idx ? '' : 'hidden'}>
                    <SkillSheetPanel
                      sheetId={sheetId}
                      onClose={() => {
                        setUseEmbeddedSkillSheet(false);
                        setPanelSheetId(null);
                      }}
                      studentId={selectedStudentId || undefined}
                      studentName={selectedStudentName}
                      labDayId={station?.lab_day?.id}
                      stationPoolId={stationId}
                      studentQueue={studentQueue}
                      onEvaluationSaved={handleEvaluationSaved}
                      onAfterSubmit={handleAfterSkillSheetSubmit}
                      resetSignal={skillSheetResetSignal}
                      embedded={true}
                      nremtMode={!!station?.lab_day?.is_nremt_testing}
                      defaultMode={station?.lab_day?.is_nremt_testing ? 'final' : undefined}
                      isNremtTesting={!!station?.lab_day?.is_nremt_testing}
                      criticalFail={criticalFail}
                      examinerNotes={examinerNotes}
                      checkedCriticalCriteria={checkedCriticalCriteria}
                      criticalFailNotes={criticalFailNotes}
                      isRetake={isRetakeMode}
                      originalEvaluationId={retakeOriginalEvalId || undefined}
                    />
                  </div>
                ))}
              </>
            ) : (
              /* Single skill sheet — original behavior */
              <SkillSheetPanel
                sheetId={panelSheetId}
                onClose={() => {
                  setUseEmbeddedSkillSheet(false);
                  setPanelSheetId(null);
                }}
                studentId={selectedStudentId || undefined}
                studentName={selectedStudentName}
                labDayId={station?.lab_day?.id}
                stationPoolId={stationId}
                studentQueue={studentQueue}
                onEvaluationSaved={handleEvaluationSaved}
                onAfterSubmit={() => {
                  // Single-sheet station: clear the selection so the proctor sees the
                  // Submitted card + "Select the next student" instead of a blank sheet.
                  // No handoff prompt here (unchanged: only the dual mount offers it).
                  resetParentEvaluationState();
                  return false;
                }}
                embedded={true}
                nremtMode={!!station?.lab_day?.is_nremt_testing}
                defaultMode={station?.lab_day?.is_nremt_testing ? 'final' : undefined}
                isNremtTesting={!!station?.lab_day?.is_nremt_testing}
                criticalFail={criticalFail}
                examinerNotes={examinerNotes}
                checkedCriticalCriteria={checkedCriticalCriteria}
                criticalFailNotes={criticalFailNotes}
                isRetake={isRetakeMode}
                originalEvaluationId={retakeOriginalEvalId || undefined}
              />
            )}
          </div>

          {/* Right: NREMT Examiner Panel (sticky notes, critical fail, assistance) */}
          {station?.lab_day?.is_nremt_testing && (
            <>
              {/* Desktop (lg+): inline column in 3-col grid */}
              <div className={'hidden lg:block lg:sticky lg:top-0 lg:max-h-screen lg:overflow-y-auto pt-2' + (scenarioSplitActive ? ' xl:col-start-1 xl:row-start-2 xl:self-start' : '')}>
                <NremtStickyNotesPanel
                  mode="desktop-inline"
                  notes={examinerNotes}
                  onNotesChange={setExaminerNotes}
                  criticalFail={criticalFail}
                  onCriticalFailChange={setCriticalFail}
                  criticalFailNotes={criticalFailNotes}
                  onCriticalFailNotesChange={setCriticalFailNotes}
                  onNeedAssistance={handleNeedAssistance}
                  assistanceRequested={assistanceRequested}
                  onClearAssistance={handleClearAssistance}
                  criticalCriteria={skillSheetCriticalCriteria}
                  checkedCriteria={checkedCriticalCriteria}
                  onCheckedCriteriaChange={setCheckedCriticalCriteria}
                  resultIsFail={criticalFail}
                />
              </div>
              {/* Mobile (<lg): floating drawer */}
              <div className="lg:hidden">
                <NremtStickyNotesPanel
                  notes={examinerNotes}
                  onNotesChange={setExaminerNotes}
                  criticalFail={criticalFail}
                  onCriticalFailChange={setCriticalFail}
                  criticalFailNotes={criticalFailNotes}
                  onCriticalFailNotesChange={setCriticalFailNotes}
                  onNeedAssistance={handleNeedAssistance}
                  assistanceRequested={assistanceRequested}
                  onClearAssistance={handleClearAssistance}
                  criticalCriteria={skillSheetCriticalCriteria}
                  checkedCriteria={checkedCriticalCriteria}
                  onCheckedCriteriaChange={setCheckedCriticalCriteria}
                  resultIsFail={criticalFail}
                />
              </div>
            </>
          )}
        </main>
      ) : (
      <main className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-4 space-y-4 pb-20">
        {useSplitGrading ? (
          <DualPaneGrading
            scenario={scenarioPane}
            scoring={<div className="space-y-4 pb-8">{scoringPane}</div>}
            splitAt="md"
            scenarioLabel="Scenario"
            scoringLabel="Grading"
          />
        ) : (
          <>
            {scenarioPane}
            <div className="space-y-4">{scoringPane}</div>
          </>
        )}
        {/* NREMT Examiner Panel (non-embedded mode) */}
        {station?.lab_day?.is_nremt_testing && (
          <NremtStickyNotesPanel
            notes={examinerNotes}
            onNotesChange={setExaminerNotes}
            criticalFail={criticalFail}
            onCriticalFailChange={setCriticalFail}
            criticalFailNotes={criticalFailNotes}
            onCriticalFailNotesChange={setCriticalFailNotes}
            onNeedAssistance={handleNeedAssistance}
            assistanceRequested={assistanceRequested}
            onClearAssistance={handleClearAssistance}
            criticalCriteria={skillSheetCriticalCriteria}
            checkedCriteria={checkedCriticalCriteria}
            onCheckedCriteriaChange={setCheckedCriticalCriteria}
            resultIsFail={criticalFail}
          />
        )}
      </main>
      )}

      {/* Dual-station handoff prompt: O2/NRB (E204) -> BVM (E203) */}
      {dualStationPrompt && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dual-station-prompt-title"
        >
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl max-w-md w-full p-6 border border-gray-200 dark:border-gray-700">
            <h2
              id="dual-station-prompt-title"
              className="text-lg font-semibold text-gray-900 dark:text-white mb-2"
            >
              O2/NRB complete for {dualStationPrompt.studentName}
            </h2>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">
              Proceed to BVM Ventilation?
            </p>
            <div className="flex flex-col sm:flex-row gap-2 sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setDualStationPrompt(null);
                  // Now complete the deferred reset: clear parent state and
                  // signal the SkillSheetPanel to reset its internal form.
                  resetParentEvaluationState();
                  setSkillSheetResetSignal(n => n + 1);
                }}
                className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-700 hover:bg-gray-100 dark:hover:bg-gray-600 font-medium"
              >
                Next Student
              </button>
              <button
                type="button"
                onClick={() => {
                  const { bvmStationId: targetId, studentId } = dualStationPrompt;
                  setDualStationPrompt(null);
                  router.push(`/labs/grade/station/${targetId}?student=${studentId}`);
                }}
                className="px-4 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium shadow"
              >
                Open BVM Station
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skill Sheet Slide-Out Panel (only in non-embedded mode) */}
      {panelSheetId && !useEmbeddedSkillSheet && (
        <SkillSheetPanel
          sheetId={panelSheetId}
          onClose={() => setPanelSheetId(null)}
          studentId={selectedStudentId || undefined}
          studentName={selectedStudentName}
          labDayId={station?.lab_day?.id}
          stationPoolId={stationId}
          studentQueue={isSkillsStation ? studentQueue : undefined}
          onEvaluationSaved={handleEvaluationSaved}
          onAfterSubmit={handleAfterSkillSheetSubmit}
          resetSignal={skillSheetResetSignal}
          nremtMode={!!station?.lab_day?.is_nremt_testing}
          defaultMode={station?.lab_day?.is_nremt_testing ? 'final' : undefined}
          isNremtTesting={!!station?.lab_day?.is_nremt_testing}
          criticalFail={criticalFail}
          examinerNotes={examinerNotes}
          checkedCriticalCriteria={checkedCriticalCriteria}
          criticalFailNotes={criticalFailNotes}
          isRetake={isRetakeMode}
          originalEvaluationId={retakeOriginalEvalId || undefined}
        />
      )}

      {session?.user && station?.lab_day?.id && (
        <LabDayChat
          labDayId={station.lab_day.id}
          senderName={session.user.name || 'Unknown'}
          senderEmail={session.user.email || ''}
          senderRole="instructor"
          stationContext={`Station ${station.station_number} - ${station.skill_name || station.custom_title || 'Unknown'}`}
          bottomOffset={120}
          defaultOpen={!!station.lab_day.is_nremt_testing}
        />
      )}
    </div>
  );
}

// ─── Skill Drill Station View ────────────────────────────────────────────────
//
// Dedicated UI for station_type='skill_drill'. Rendered instead of
// the full grading layout because skill drills are student-led
// practice, not formal evaluation:
//   • No criteria rubric, no Platinum doc prompt, no pass/fail.
//   • Lists the attached drill(s) via SkillDrillReference (same
//     content as /labs/skill-drills/[id]).
//   • Print button on each drill (delegated to the standalone
//     drill page in a new tab).
//   • Optional "Instructor observations" textarea — stored in
//     localStorage only since there's no formal evaluation record
//     for drills. Not surfaced anywhere else; this is just a
//     scratchpad for the instructor during the rotation.
function SkillDrillStationView({
  station,
  labDayId,
  userEmail,
  userName,
}: {
  station: Station;
  labDayId: string | undefined;
  userEmail: string | undefined;
  userName: string | undefined;
}) {
  const drillIds: string[] = Array.isArray(station.drill_ids) ? station.drill_ids : [];
  const observationsKey = `pmi-drill-obs:${station.id}`;
  const [observations, setObservations] = useState('');
  useEffect(() => {
    try {
      const saved = localStorage.getItem(observationsKey);
      if (saved) setObservations(saved);
    } catch { /* localStorage may be unavailable */ }
  }, [observationsKey]);
  const handleObsChange = (val: string) => {
    setObservations(val);
    try {
      localStorage.setItem(observationsKey, val);
    } catch { /* ignore */ }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 to-amber-100 dark:from-gray-900 dark:to-gray-800">
      {/* Timer banner — visible on skill_drill stations too; the
          rotation timer is still relevant for student transitions. */}
      {labDayId && !station?.lab_day?.is_nremt_testing && (
        <TimerBanner
          labDayId={labDayId}
          stationId={station.id}
          userEmail={userEmail}
          userName={userName}
          numRotations={4}
        />
      )}

      <main className="w-full max-w-[3000px] mx-auto px-4 md:px-6 2xl:px-8 py-6 space-y-5">
        {/* Back link + station header */}
        <div className="flex items-center justify-between gap-3">
          <Link
            href={labDayId ? `/labs/schedule/${labDayId}` : '/labs/schedule'}
            className="inline-flex items-center gap-1 text-sm text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white"
          >
            ← Back to lab day
          </Link>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300 text-xs font-medium">
            <span className="w-2 h-2 rounded-full bg-orange-500 animate-pulse" />
            Skill Drill Station - active
          </span>
        </div>

        <header className="bg-white dark:bg-gray-800 rounded-lg shadow p-5">
          <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">
            Station {station.station_number}
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {station.custom_title || station.skill_name || 'Skill Drill'}
          </h1>
          {station.room && (
            <div className="mt-1 text-sm text-gray-600 dark:text-gray-300">
              Room: {station.room}
            </div>
          )}
          <p className="mt-2 text-sm text-orange-700 dark:text-orange-300">
            Student-led practice. No formal grading or pass/fail - coach,
            observe, and use the notes box below for anything worth
            remembering.
          </p>
        </header>

        {/* Drill reference card(s) */}
        {drillIds.length > 0 ? (
          <section className="space-y-4">
            {drillIds.map((id) => (
              <SkillDrillReference key={id} drillId={id} />
            ))}
          </section>
        ) : (
          <section className="rounded-lg border-2 border-dashed border-orange-300 dark:border-orange-700 p-6 text-center bg-orange-50/40 dark:bg-orange-900/10">
            <p className="text-sm text-orange-800 dark:text-orange-200">
              No drills attached to this station yet.
            </p>
            <p className="text-xs text-orange-700 dark:text-orange-300 mt-1">
              Edit the station from the lab day page to pick drills from the
              library, or <Link href="/admin/skill-drills/import" className="underline" target="_blank">import new drills</Link>.
            </p>
          </section>
        )}

        {/* Instructor observations — scratchpad only, localStorage */}
        <section className="bg-white dark:bg-gray-800 rounded-lg shadow p-4">
          <label className="block text-sm font-semibold text-gray-900 dark:text-white mb-1.5">
            Instructor observations (local scratchpad)
          </label>
          <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
            Saved to this browser only. Not submitted, not synced.
            Use for in-the-moment notes you want during the rotation.
          </p>
          <textarea
            value={observations}
            onChange={(e) => handleObsChange(e.target.value)}
            rows={4}
            placeholder="Common errors observed, students who need extra reps, equipment issues…"
            className="w-full px-3 py-2 border dark:border-gray-600 rounded-lg text-gray-900 dark:text-white bg-white dark:bg-gray-700 text-sm"
          />
        </section>
      </main>
    </div>
  );
}
