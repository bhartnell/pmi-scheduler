import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-auth';
import { loadEditLog } from '@/lib/osce-score-edit';
import { getSupabaseAdmin } from '@/lib/supabase';
import { loadCaseNames } from '@/lib/osce-case-names';
import { isTestEventTitle, type OsceResultsEvent } from '@/lib/osce-results-events';

// Grade calculation: S=100, N=77, U=0
function gradeValue(rating: string | null): number | null {
  if (rating === 'S') return 100;
  if (rating === 'N') return 77;
  if (rating === 'U') return 0;
  return null;
}

const SNHD_FACTORS = [
  'scene_safety', 'initial_assessment', 'history_cc', 'physical_exam_vs',
  'protocol_treatment', 'affective_domain', 'communication', 'skills_overall'
] as const;

// GET - Admin: full results with grade calculation
export async function GET(req: NextRequest) {
  const auth = await requireAuth('admin');
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format'); // 'csv' for export
  const eventId = searchParams.get('event_id'); // optional: scope to a single OSCE event

  try {
    const supabase = getSupabaseAdmin();
    const caseNames = await loadCaseNames(supabase);

    // Get all assessments (optionally scoped to a single event)
    let assessmentsQuery = supabase
      .from('osce_assessments')
      .select('*')
      .order('day_number')
      .order('slot_number');

    if (eventId) {
      assessmentsQuery = assessmentsQuery.eq('event_id', eventId);
    }

    const { data: assessments, error: aErr } = await assessmentsQuery;

    if (aErr) throw aErr;

    // Get all scores
    const { data: scores, error: sErr } = await supabase
      .from('osce_evaluator_scores')
      .select('*')
      .order('evaluator_name');

    if (sErr) throw sErr;

    // Group scores by assessment
    const scoresByAssessment = new Map<string, typeof scores>();
    for (const score of scores || []) {
      const existing = scoresByAssessment.get(score.assessment_id) || [];
      existing.push(score);
      scoresByAssessment.set(score.assessment_id, existing);
    }

    const editLog = await loadEditLog(supabase, (assessments || []).map(a => a.id));

    // Build results
    const results = (assessments || []).map(assessment => {
      const evalScores = scoresByAssessment.get(assessment.id) || [];

      const evaluators = evalScores.map(score => {
        // Calculate SNHD grade
        const snhdRatings = SNHD_FACTORS.map(f => gradeValue(score[f])).filter(v => v !== null);
        const snhdAvg = snhdRatings.length > 0 ? snhdRatings.reduce((a, b) => a + b, 0) / snhdRatings.length : null;
        const sCount = SNHD_FACTORS.filter(f => score[f] === 'S').length;
        const uCount = SNHD_FACTORS.filter(f => score[f] === 'U').length;
        // Phase 1 Gate: no U's and at least 6 S's
        const phase1Pass = uCount === 0 && sCount >= 6;

        return {
          evaluator_name: score.evaluator_name,
          evaluator_role: score.evaluator_role,
          submitted_at: score.submitted_at,
          edited_after_submit: (editLog.get(assessment.id) || []).some(e => e.evaluator_name === score.evaluator_name),
          edit_log: (editLog.get(assessment.id) || []).filter(e => e.evaluator_name === score.evaluator_name),
          readiness: score.readiness,
          concerns_notes: score.concerns_notes,
          general_notes: score.general_notes,
          s_count: sCount,
          u_count: uCount,
          phase1_pass: phase1Pass,
          snhd_grade: snhdAvg !== null ? Math.round(snhdAvg * 100) / 100 : null,
          factors: Object.fromEntries(
            SNHD_FACTORS.map(f => [f, { rating: score[f], notes: score[`${f}_notes`] }])
          ),
          oral: {
            prioritization: score.oral_prioritization,
            differential: score.oral_differential,
            decision_defense: score.oral_decision_defense,
            reassessment: score.oral_reassessment,
            transport_handoff: score.oral_transport_handoff,
            notes: score.oral_notes,
          },
        };
      });

      return {
        id: assessment.id,
        student_name: assessment.student_name,
        scenario: assessment.scenario,
        scenario_name: caseNames[assessment.scenario] ?? null,
        slot_number: assessment.slot_number,
        day_number: assessment.day_number,
        assessment_date: assessment.assessment_date,
        evaluators,
        evaluator_count: evaluators.length,
        submitted_count: evaluators.filter(e => e.submitted_at).length,
      };
    });

    if (format === 'csv') {
      // Generate CSV export
      const csvRows: string[] = [];
      csvRows.push([
        'Student', 'Scenario', 'Case name', 'Day', 'Slot', 'Date',
        'Evaluator', 'Role', 'Submitted',
        ...SNHD_FACTORS.map(f => f.replace(/_/g, ' ').toUpperCase()),
        'S Count', 'Phase 1 Pass', 'SNHD Grade %',
        'Oral Prioritization', 'Oral Differential', 'Oral Decision Defense',
        'Oral Reassessment', 'Oral Transport/Handoff',
        'Readiness', 'Concerns Notes', 'General Notes'
      ].join(','));

      for (const r of results) {
        for (const ev of r.evaluators) {
          csvRows.push([
            `"${r.student_name}"`, r.scenario, `"${(r.scenario_name || '').replace(/"/g, '""')}"`, r.day_number, r.slot_number, r.assessment_date,
            `"${ev.evaluator_name}"`, ev.evaluator_role || '', ev.submitted_at || '',
            ...SNHD_FACTORS.map(f => ev.factors[f]?.rating || ''),
            ev.s_count, ev.phase1_pass ? 'PASS' : 'FAIL',
            ev.snhd_grade !== null ? ev.snhd_grade.toFixed(1) : '',
            ev.oral.prioritization || '', ev.oral.differential || '',
            ev.oral.decision_defense || '', ev.oral.reassessment || '',
            ev.oral.transport_handoff || '',
            ev.readiness || '',
            `"${(ev.concerns_notes || '').replace(/"/g, '""')}"`,
            `"${(ev.general_notes || '').replace(/"/g, '""')}"`,
          ].join(','));
        }
      }

      return new NextResponse(csvRows.join('\n'), {
        headers: {
          'Content-Type': 'text/csv',
          'Content-Disposition': 'attachment; filename=osce-results.csv',
        },
      });
    }

    // Event list for the page's picker (always unfiltered so the picker can switch events).
    // Read-only; cohort label is looked up separately to avoid FK-embed ambiguity.
    const events = await loadResultsEvents(supabase, scores || []);

    return NextResponse.json({ success: true, results, events });
  } catch (err) {
    console.error('Error fetching results:', err);
    return NextResponse.json({ success: false, error: 'Failed to fetch results' }, { status: 500 });
  }
}

async function loadResultsEvents(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  scores: { assessment_id: string; submitted_at: string | null }[],
): Promise<OsceResultsEvent[]> {
  const { data: evRows, error: evErr } = await supabase
    .from('osce_events')
    .select('id, title, start_date, cohort_id');
  if (evErr) throw evErr;

  const { data: allAssess, error: asErr } = await supabase
    .from('osce_assessments')
    .select('id, event_id');
  if (asErr) throw asErr;

  const submitted = new Set(scores.filter(s => s.submitted_at).map(s => s.assessment_id));
  const scoredByEvent = new Map<string, number>();
  for (const a of allAssess || []) {
    if (a.event_id && submitted.has(a.id)) {
      scoredByEvent.set(a.event_id, (scoredByEvent.get(a.event_id) || 0) + 1);
    }
  }

  const cohortIds = Array.from(new Set((evRows || []).map(e => e.cohort_id).filter(Boolean)));
  const labelByCohort = new Map<string, string>();
  if (cohortIds.length > 0) {
    const { data: cohorts } = await supabase
      .from('cohorts')
      .select('id, cohort_number, program_id')
      .in('id', cohortIds);
    const programIds = Array.from(new Set((cohorts || []).map(c => c.program_id).filter(Boolean)));
    const programName = new Map<string, string>();
    if (programIds.length > 0) {
      const { data: programs } = await supabase
        .from('programs')
        .select('id, name, display_name')
        .in('id', programIds);
      for (const p of programs || []) programName.set(p.id, p.display_name || p.name);
    }
    for (const c of cohorts || []) {
      const prog = programName.get(c.program_id);
      labelByCohort.set(c.id, `${prog ? prog + ' ' : ''}Group ${c.cohort_number}`);
    }
  }

  return (evRows || []).map(e => ({
    id: e.id,
    title: e.title,
    start_date: e.start_date,
    cohort_label: e.cohort_id ? labelByCohort.get(e.cohort_id) ?? null : null,
    scored_count: scoredByEvent.get(e.id) || 0,
    is_test: isTestEventTitle(e.title || ''),
  }));
}
