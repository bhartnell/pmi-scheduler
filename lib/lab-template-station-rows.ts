import type { getSupabaseAdmin } from '@/lib/supabase';

type Sb = ReturnType<typeof getSupabaseAdmin>;

export interface TemplateStationInput {
  sort_order?: number | null;
  station_type?: string | null;
  station_name?: string | null;
  scenario_id?: string | null;
  notes?: string | null;
  metadata?: Record<string, unknown> | null;
  skill_sheet_id?: string | null;
}

/**
 * lab_stations rows for one new lab day, built from its template's stations.
 * Same field-for-field copy as POST /api/admin/lab-templates/apply (skill sheet
 * link, skill-drill linking by station_id, drill data merged into metadata), so
 * a lab day made from the Set up a semester screen matches one made from
 * /admin/lab-templates. Read-only against the database: it only looks up
 * skill_drills; the caller inserts the rows.
 * (Follow-up: point the apply route at this helper so the two cannot drift.)
 */
export async function buildStationRows(
  supabase: Sb,
  labDayId: string,
  templateStations: TemplateStationInput[]
): Promise<Array<Record<string, unknown>>> {
  return Promise.all(
    templateStations.map(async s => {
      let drill_ids: string[] | null = null;
      const meta: Record<string, unknown> =
        s.metadata && Object.keys(s.metadata).length > 0 ? { ...s.metadata } : {};

      if (s.station_type === 'skill_drill') {
        if (meta.station_id) {
          const { data: drillRow } = await supabase
            .from('skill_drills')
            .select('id, drill_data')
            .eq('station_id', meta.station_id as string)
            .eq('is_active', true)
            .maybeSingle();
          if (drillRow) {
            drill_ids = [drillRow.id];
            const dd = drillRow.drill_data as Record<string, unknown> | null;
            if (dd && typeof dd === 'object' && Object.keys(dd).length > 0) {
              if (dd.objectives) meta.objectives = dd.objectives;
              if (dd.student_instructions) meta.student_instructions = dd.student_instructions;
              if (dd.instructor_guide) meta.instructor_guide = dd.instructor_guide;
              if (dd.case_bank) meta.case_bank = dd.case_bank;
              if (dd.rhythm_cases) meta.rhythm_cases = dd.rhythm_cases;
              if (dd.minicode_phase_overlay) meta.minicode_phase_overlay = dd.minicode_phase_overlay;
              if (dd.key_observations) meta.key_observations = dd.key_observations;
              if (dd.stress_layers) meta.stress_layers_detailed = dd.stress_layers;
              if (dd.common_errors && !meta.common_errors) meta.common_errors = dd.common_errors;
            }
          }
        }
        const available = meta.available_stations as Array<{ station_id?: string }> | undefined;
        if (Array.isArray(available)) {
          const sub: string[] = [];
          for (const a of available) {
            if (!a.station_id) continue;
            const { data: d } = await supabase
              .from('skill_drills')
              .select('id')
              .eq('station_id', a.station_id)
              .eq('is_active', true)
              .maybeSingle();
            if (d) sub.push(d.id);
          }
          if (sub.length > 0) drill_ids = [...(drill_ids || []), ...sub];
        }
      }

      return {
        lab_day_id: labDayId,
        station_number: s.sort_order || 1,
        station_type: s.station_type || 'scenario',
        scenario_id: s.scenario_id || null,
        skill_sheet_id: s.skill_sheet_id || null,
        drill_ids,
        custom_title: s.station_name || null,
        documentation_required: false,
        platinum_required: false,
        station_notes: s.notes || null,
        metadata: meta,
      };
    })
  );
}
