# PMI EMS Scheduler -- Database Schema

> Auto-generated from Supabase production -- March 8, 2026
> Reconciled to live database -- June 8, 2026 (see "Schema Reconciliation Additions")
> Check constraints re-verified against live -- June 10, 2026 (all 146 documented CHECK definitions normalized to exact pg_get_constraintdef output; 4 had real value-list drift)
> Check-constraint coverage completed -- June 11, 2026: ALL 251 live CHECK constraints now documented byte-exact (added the 105 missing entries, mostly on the Schema Reconciliation Additions tables + exam tables)
> Last updated: 2026-12-17 -- function `change_semester_dates(uuid, uuid, int, jsonb, text, boolean)` added (migration `20261217_change_semester_dates.sql`, DRAFT, not yet applied): moves one group's not-started draft semester in place; reads/writes pmi_schedule_blocks (date, day_of_week, status, content_notes), lab_days (date, is_archived), pmi_program_schedules.class_days, cohort_semester_overrides/stages dates, cohorts.start_date (semester 1); copies rows to deleted_records_archive (source 'change_semester_dates'). Lab days follow their linked block (`pmi_schedule_blocks.linked_lab_day_id`), move one at a time, and an archived lab day takes its no-class date; the hold note it writes ends `(was draft; set by Change a semester)` and only that is ever restored; `SET search_path = public, pg_temp`. No table or column changes.
> Last updated: 2026-10-31 -- 14 ACLS break/lunch/end-of-day `pmi_schedule_blocks` rows now `non_instructional` (live counts: other 67, meeting 0, admin 2, non_instructional 14). Previous: 2026-10-30 -- `pmi_schedule_blocks.block_type` check widened with `non_instructional` (migration `20261030_schedule_block_type_non_instructional.sql`, applied live; no rows changed)
> Last updated: 2026-10-21 -- `lab_day_roles`: added nullable `other_name` and role `attending` (migration `20261021_lab_day_roles_attending_other.sql`, applied live; lab day Who's coming block)
> Last updated: 2026-10-01 -- `lab_users.signature_face` now 'script' (embedded Dancing Script); legacy 'classic'/'formal'/'casual' still valid, render as script (no schema change)
> Last updated: 2026-09-29 -- added `scenarios.assessment_{x..e}_action` (Scenario Format v2); `phases` jsonb gains optional keys changes/triggers/modifiers/branch
> Last updated: 2026-07-12 -- added `lab_days.is_archived` (migration `20260712_lab_days_is_archived.sql`, archive-not-delete flag excluding rows from the general lab schedule + ACLS hub list views)
> Last updated: 2026-07-24 -- added `lab_template_stations.skill_sheet_id` (migration `20260724_lab_template_stations_skill_sheet_id.sql`, see `lab_template_stations` below)
> Last updated: 2026-08-15 -- added `checklist_attendance.marked_at` / `.marked_by` (migration `20260815_checklist_attendance_marked_by.sql`, fixes prod PGRST204 on attendance save, see `checklist_attendance` below)
> Last updated: 2026-09-15 -- documented which `lab_days.is_archived` consumers filter on it (calendar feed + station-instructor sync now do; ID-scoped routes and the unified calendar still don't -- BUG-7)
> Last updated: 2026-08-28 -- RLS hardening Tiers 0-1 (migrations `20260828_tier0_backup_tables_enable_rls.sql`, `20260828_tier1_policy_exists_tables_enable_rls.sql`): enabled RLS on the 46 `_backup_*` archival tables (no policies -- service-role-only) and on `equipment`/`feedback_reports`/`onboarding_assignments` (existing policies now enforced). No column/table shape changes. See Task Handoff Queue `[SECURITY - advisors, NEEDS BEN]` for the full tiered plan and remaining Tiers 2-3.
> Last updated: 2026-10-26 -- `course_agenda_lines` added (migration `20261026_course_agenda_lines.sql`, PALS P5c-2a): course-template agenda lines (course, day_index, line_key, sort_order, start_time, duration_minutes, label, line_type, section_key, is_active), UNIQUE(course, day_index, line_key), RLS on with authenticated read policy, seeded with 32 PALS rows from `lib/pals-day-structure.ts`. `line_key` equals the static agenda block id used by `pals_agenda_instructors.block_id`. Read by `lib/course-agenda-generator.ts`, which writes `pmi_schedule_blocks` (tagged `content_notes = 'agenda-line:<course>:<line_key>'`) for a cohort's course days. Verified live 2026-10-26: 32 rows, 5 section lines, RLS true.
> Last updated: 2026-09-01 -- Tier 0b (migration `20260901_tier0b_new_backup_tables_enable_rls.sql`, PR #83): enabled RLS on 11 more dated `_backup_*` restore-point tables created 08-28..09-01 that had missed the original Tier 0 pass. No column/table shape changes.
> Last updated: 2026-09-01 -- Tier 3 critical item (migration `20260901_tier3_revoke_anon_execute_admin_rpcs.sql`, PR #84): revoked the implicit `PUBLIC` `EXECUTE` grant (inherited by `anon`/`authenticated`) on 7 SECURITY DEFINER functions with zero anon/authenticated callers anywhere in the app -- `get_all_users()`, `create_notification(...)` (both overloads), `update_library_item_status()`, `delete_station_admin()`, `promote_student_to_program()`, `pmi_link_block_on_lab_day_insert()`, `pmi_link_lab_day_on_block_publish()`. `service_role`'s separate grant is untouched. **Correction, same day:** PR #84's migration actually reads `REVOKE EXECUTE ... FROM anon, authenticated`, which is a no-op against a PUBLIC-only grant -- it did not itself close anything. `20260901_fix_tier3_revoke_used_ineffective_role_list.sql` adds the working `REVOKE ... FROM PUBLIC` form (already live since applied directly via Supabase MCP in parallel) so the tracked migration history matches the actually-secure state. Also same day, PR #86 (migration `20260901_critical_revoke_anon_execute_security_definer.sql`) closed the remaining 6 flagged functions -- `is_superadmin`, `is_access_admin`, `has_ops_access`, `is_inventory_admin`, `is_print_operator` (revoked from `anon` only, `authenticated` retained since they gate live `TO {public}` RLS policies on ~35 tables) and `has_pmi_ops_role` (revoked fully, confirmed unused by any policy) -- all 14 originally-flagged anon-executable SECURITY DEFINER functions are now closed. Still undocumented/untouched: `moi_check_key`/`moi_set_station`/`moi_station_progress` (schema drift -- created directly against production outside any tracked migration; a shared-key kiosk/PIN auth flow, not an oversight -- flagged to Ben on the Task Handoff Queue item). No column/table shape changes.
> Last updated: 2026-09-01 -- Tier 2 (migration `20260901_tier2_live_tables_enable_rls.sql`): enabled RLS (no policy -- service-role-only) on the 49 live tables flagged `rls_disabled_in_public`. Repo-wide grep of every table confirmed 100% of live read/write paths go through `getSupabaseAdmin()` (service_role); this app never uses Supabase Auth anywhere, so `authenticated` is unreachable through the app regardless, and the app's small set of anon-key client components touch none of these 49 tables. No column/table shape changes. `rls_disabled_in_public` now 0 -- Tier 2 complete. See CHANGELOG.md for the full 49-table list.
> Last updated: 2026-09-01 -- OSCE invite+links stage (migration `20260901_osce_guest_token_invites.sql`): added `email`, `agency`, `invited_at`, `invite_send_count`, `invite_last_error` to `osce_guest_tokens` so a token can carry the evaluator's email and track whether an invite was actually sent. See `osce_guest_tokens` below.
> Last updated: 2026-09-04 -- S3 lab template set applied to G14 (migration `20260904_s3_lab_apply_g14.sql`, Task Handoff Queue "S3 lab model"): generated G14's 15 Semester-3 `lab_days` from Ben's pre-existing S3 `lab_day_templates` set and linked them to the 15 already-published `pmi_schedule_blocks`. Corrected `lab_stations.drill_ids` type (doc said `text[]`, live DB is `uuid[]`). Fixed `POST /api/admin/lab-templates/apply` to actually copy `lab_mode`/`is_adv_cert_testing`/`cert_course`/`section_number`/`section_label` from template to generated `lab_days` (previously silently dropped). See `lab_day_templates` below for full detail.
> Last updated: 2026-09-14 -- new table `osce_walkup_evaluators` (migration `20260914_osce_walkup_evaluators.sql`, Task Handoff Queue "OSCE walk-up evaluator login"): self-reported evaluators who show up on event day without being pre-invited. See `osce_walkup_evaluators` below.
> Last updated: 2026-09-14 -- repeatable OSCE creation flow (migration `20260914_osce_repeatable_setup.sql`, Task Handoff Queue "OSCE event creation in the UI — make it repeatable per cohort"): added `osce_events.cohort_id` (FK -> cohorts) + `osce_events.minutes_per_student` (capacity default, 32), and new table `osce_day_scenarios` (per-day A-F scenario assignment). See both below.
> Last updated: 2026-09-14 -- G15 ACLS regeneration (migration `20260914_g15_acls_regen.sql`, Task Handoff Queue "G15's ACLS days were generated from the SUPERSEDED March placeholder template"): no column/table shape changes. See `lab_day_templates` below for full detail.
> Last updated: 2026-10-29 -- `lab_day_templates` gained nullable section timing columns (`start_time`, `end_time`, `rotation_minutes`, `num_rotations`, `debrief_minutes`), migration `20261029_pals_template_section_times.sql` (PALS DRY RUN 4/5/6). Verified against live DB.
> Last updated: 2026-10-26 -- G15 PALS rebuild + Section A fix + cert_course switch-over (migration `20261026_pals_g15_rebuild.sql`, PALS P4/4): no column/table shape changes, data + one `lab_template_stations` content split only. See `lab_day_templates` below for full detail.

## Summary

- **Total tables:** 346
- **Foreign key relationships:** 483
- **Indexes:** 934
- **RLS policies:** 474
- **Check constraints:** 1008
- **Custom enum types:** 12

## Table of Contents

- [Authentication & Users](#authentication-users) (10 tables)
- [Cohort & Student Management](#cohort-student-management) (36 tables)
- [Lab Management](#lab-management) (38 tables)
- [Scenarios & Skills](#scenarios-skills) (16 tables)
- [Clinical & Field](#clinical-field) (16 tables)
- [Scheduling & Availability](#scheduling-availability) (12 tables)
- [OSCE](#osce) (6 tables)
- [Case Studies](#case-studies) (9 tables)
- [Calendar Integration](#calendar-integration) (3 tables)
- [Tasks & Assignments](#tasks-assignments) (3 tables)
- [Notifications & Communication](#notifications-communication) (10 tables)
- [Onboarding](#onboarding) (15 tables)
- [Equipment & Inventory](#equipment-inventory) (25 tables)
- [Library](#library) (4 tables)
- [3D Printing](#3d-printing) (8 tables)
- [Access Control](#access-control) (9 tables)
- [Compliance & Certifications](#compliance-certifications) (4 tables)
- [Agencies & Affiliations](#agencies-affiliations) (4 tables)
- [Seating & Classrooms](#seating-classrooms) (4 tables)
- [Facilities & Resources](#facilities-resources) (6 tables)
- [Evaluation & Assessment](#evaluation-assessment) (10 tables)
- [Reporting & Analytics](#reporting-analytics) (7 tables)
- [System & Audit](#system-audit) (19 tables)
- [Database Views](#database-views) (7 tables)
- [Backup Tables](#backup-tables) (7 tables)

---

## Tables by Feature Area

### Authentication & Users

#### `lab_users`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| email | text | NO |  |  |
| name | text | NO |  |  |
| role | text | YES | 'instructor'::text |  |
| avatar_url | text | YES |  |  |
| is_active | boolean | YES | true |  |
| last_login | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| approved_at | timestamptz | YES |  |  |
| approved_by | uuid | YES |  |  |
| department_id | uuid | YES |  |  |
| status | text | YES | 'active'::text |  |
| totp_secret | text | YES |  |  |
| totp_enabled | boolean | YES | false |  |
| totp_backup_codes | text[] | YES |  |  |
| totp_verified_at | timestamptz | YES |  |  |
| is_part_time | boolean | YES | false |  |
| primary_program | text | YES |  | Program tag (primary discipline): `'paramedic' \| 'aemt' \| 'emt'` (CHECK `lab_users_primary_program_check`, NULL = untagged). Combined with `is_part_time` identifies "full-time paramedic instructor" for the general-lab-default calendar rule. Set in the admin user editor. Migration `20260708_lab_users_primary_program.sql`. |
| google_refresh_token | text | YES |  |  |
| google_token_expires_at | timestamptz | YES |  |  |
| google_calendar_connected | boolean | YES | false |  |
| google_calendar_scope | text | YES | 'freebusy'::text |  |
| google_calendar_ids | text[] | YES | '{}'::text[] |  |
| agency_affiliation | text | YES |  |  |
| agency_scope | ARRAY | YES | '{}'::text[] |  |
| auth_provider | text | YES | 'google'::text |  |
| is_open_lab_instructor | boolean | NO | false |  |
| primary_cohort_id | uuid | YES |  | FK -> cohorts.id |
| monthly_hours_target | integer | YES |  |  |
| unavailable_weekdays | ARRAY | YES |  |  |
| notify_lab_availability | boolean | NO | false |  |
| lvfr_platoon | text | YES |  |  |
| aha_instructor_number | text | YES |  | AHA instructor # for the AHA Results Export signature line |
| signature_data | text | YES |  | PNG data URL of drawn/uploaded signature; NULL when signature_kind='auto' |
| signature_kind | text | YES |  | 'drawn' \| 'uploaded' \| 'auto' (script-font name fallback) \| 'typed' (signature_text + signature_face) |
| signature_text | text | YES |  | Typed-signature string (kind='typed'). Migration `20260929_lab_users_aha_credentials.sql` |
| signature_face | text | YES |  | Typed-signature face key (`lib/reports/aha/signature.ts`) |
| aha_credentials | ARRAY | YES |  | AHA credential level(s): AHA Faculty / ACLS Instructor / PALS Instructor (orthogonal to app role) |
| paramedic_lab_default | boolean | NO | true | Whether this instructor is included in paramedic-lab default-available classification. FALSE for RT/other-program full-timers who are assignable but not default-available (Ben 2026-08-07): `chooshmand@`, `dridgell@`, `madams@`, `tkankoski@`, `tmate@`. Added migration `20260807_instructor_unavailability.sql`. **Still not read by any endpoint** — replacing the hardcoded `lib/rt-only-instructors.ts` full-hide with this column is separate, not-yet-scheduled follow-up work (out of scope for the 2026-09-12 picker wiring, which only wired the `instructor_unavailability`/`recurring_unavailability_templates` override). |

**Foreign Keys:**
- `department_id` -> `departments.id` (`lab_users_department_id_fkey`)

**Unique Constraints:**
- `lab_users_email_key`: (email)

**Check Constraints:**
- `lab_users_role_check`: `((role = ANY (ARRAY['superadmin'::text, 'admin'::text, 'lead_instructor'::text, 'agency_liaison'::text, 'instructor'::text, 'program_director'::text, 'volunteer_instructor'::text, 'agency_observer'::text, 'student'::text, 'guest'::text, 'pending'::text])))`
- `lab_users_lvfr_platoon_check`: `(((lvfr_platoon IS NULL) OR (lvfr_platoon = ANY (ARRAY['A'::text, 'B'::text, 'C'::text]))))`

**Indexes:**
- `idx_lab_users_email`: `CREATE INDEX idx_lab_users_email ON public.lab_users USING btree (email)`
- `idx_lab_users_email_lower`: `CREATE INDEX idx_lab_users_email_lower ON public.lab_users USING btree (lower(email))`
- `lab_users_email_key`: `CREATE UNIQUE INDEX lab_users_email_key ON public.lab_users USING btree (email)`

**RLS Policies:**
- `Allow all for lab_users` (ALL, permissive, roles: {public})

#### `guest_access`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| email | text | YES |  |  |
| access_code | text | YES |  |  |
| lab_day_id | uuid | YES |  |  |
| assigned_role | text | YES |  |  |
| expires_at | date | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`guest_access_lab_day_id_fkey`)
- `created_by` -> `lab_users.id` (`guest_access_created_by_fkey`)

**Unique Constraints:**
- `guest_access_access_code_key`: (access_code)

**Indexes:**
- `guest_access_access_code_key`: `CREATE UNIQUE INDEX guest_access_access_code_key ON public.guest_access USING btree (access_code)`
- `idx_guest_access_code`: `CREATE INDEX idx_guest_access_code ON public.guest_access USING btree (access_code)`
- `idx_guest_access_lab_day`: `CREATE INDEX idx_guest_access_lab_day ON public.guest_access USING btree (lab_day_id)`
- `idx_guest_access_name`: `CREATE INDEX idx_guest_access_name ON public.guest_access USING btree (name)`

**RLS Policies:**
- `Allow all for guest_access` (ALL, permissive, roles: {public})

#### `user_preferences`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| dashboard_widgets | jsonb | YES | '["notifications", "my_labs", "quick_links"]'::jsonb | string[] of enabled widget names |
| quick_links | jsonb | YES | '["scenarios", "students", "schedule"]'::jsonb | string[] of enabled quick link pages |
| notification_settings | jsonb | YES | '{"email_lab_reminders": true, "email_lab_assignments": t... | { email_lab_reminders, email_lab_assignments, ... } |
| preferences | jsonb | YES | '{}'::jsonb | { email_notifications, notification_categories[], theme? } |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| email_preferences | jsonb | YES | '{"mode": "immediate", "enabled": false, "categories": {}... | { mode, enabled, categories[] } |
| tour_completed | boolean | YES | false |  |
| tour_step | integer | YES | 0 |  |
| tour_completed_at | timestamptz | YES |  |  |
| dismissed_calendar_banner | boolean | YES | false |  |

**Unique Constraints:**
- `user_preferences_user_email_key`: (user_email)

**Indexes:**
- `idx_user_preferences_email`: `CREATE INDEX idx_user_preferences_email ON public.user_preferences USING btree (user_email)`
- `user_preferences_user_email_key`: `CREATE UNIQUE INDEX user_preferences_user_email_key ON public.user_preferences USING btree (user_email)`

**RLS Policies:**
- `Users can insert own preferences` (INSERT, permissive, roles: {public})
- `Users can read own preferences` (SELECT, permissive, roles: {public})
- `Users can update own preferences` (UPDATE, permissive, roles: {public})

#### `user_activity`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| page_path | text | NO |  |  |
| user_agent | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_user_activity_date`: `CREATE INDEX idx_user_activity_date ON public.user_activity USING btree (created_at DESC)`
- `idx_user_activity_page`: `CREATE INDEX idx_user_activity_page ON public.user_activity USING btree (page_path)`
- `idx_user_activity_user`: `CREATE INDEX idx_user_activity_user ON public.user_activity USING btree (user_email)`

**RLS Policies:**
- `activity_insert` (INSERT, permissive, roles: {public})
- `activity_select` (SELECT, permissive, roles: {public})

#### `user_departments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | YES |  |  |
| department_id | uuid | YES |  |  |
| is_primary | boolean | YES | false |  |
| granted_by | text | YES |  |  |
| granted_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`user_departments_user_id_fkey`)
- `department_id` -> `departments.id` (`user_departments_department_id_fkey`)

**Unique Constraints:**
- `user_departments_user_id_department_id_key`: (department_id, user_id)

**Indexes:**
- `user_departments_user_id_department_id_key`: `CREATE UNIQUE INDEX user_departments_user_id_department_id_key ON public.user_departments USING btree (user_id, department_id)`

#### `user_endorsements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | YES |  |  |
| endorsement_type | text | NO |  |  |
| title | text | YES |  |  |
| department_id | uuid | YES |  |  |
| granted_by | text | YES |  |  |
| granted_at | timestamptz | YES | now() |  |
| expires_at | timestamptz | YES |  |  |
| is_active | boolean | YES | true |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`user_endorsements_user_id_fkey`)
- `department_id` -> `departments.id` (`user_endorsements_department_id_fkey`)

**Unique Constraints:**
- `user_endorsements_user_id_endorsement_type_department_id_key`: (user_id, department_id, endorsement_type)

**Indexes:**
- `idx_endorsements_type`: `CREATE INDEX idx_endorsements_type ON public.user_endorsements USING btree (endorsement_type)`
- `idx_endorsements_user`: `CREATE INDEX idx_endorsements_user ON public.user_endorsements USING btree (user_id)`
- `user_endorsements_user_id_endorsement_type_department_id_key`: `CREATE UNIQUE INDEX user_endorsements_user_id_endorsement_type_department_id_key ON public.user_endorsements USING btree (user_id, endorsement_type, department_id)`

**RLS Policies:**
- `Superadmins manage endorsements` (INSERT, permissive, roles: {authenticated})
- `Superadmins update endorsements` (UPDATE, permissive, roles: {authenticated})
- `Users see endorsements` (SELECT, permissive, roles: {authenticated})

#### `user_notifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| title | text | NO |  |  |
| message | text | NO |  |  |
| type | text | NO | 'general'::text |  |
| link_url | text | YES |  |  |
| is_read | boolean | NO | false |  |
| created_at | timestamptz | YES | now() |  |
| read_at | timestamptz | YES |  |  |
| reference_type | text | YES |  |  |
| reference_id | uuid | YES |  |  |
| category | text | YES | 'system'::text |  |
| digest_sent_at | timestamptz | YES |  |  |
| archived_at | timestamptz | YES |  |  |
| is_archived | boolean | YES | false |  |

**Check Constraints:**
- `user_notifications_type_check`: `((type = ANY (ARRAY['lab_assignment'::text, 'lab_reminder'::text, 'feedback_new'::text, 'feedback_resolved'::text, 'task_assigned'::text, 'task_completed'::text, 'task_comment'::text, 'role_approved'::text, 'shift_available'::text, 'shift_confirmed'::text, 'clinical_hours'::text, 'compliance_due'::text, 'general'::text])))`
- `user_notifications_category_check`: `((category = ANY (ARRAY['tasks'::text, 'labs'::text, 'scheduling'::text, 'feedback'::text, 'clinical'::text, 'system'::text])))`

**Indexes:**
- `idx_notifications_archived`: `CREATE INDEX idx_notifications_archived ON public.user_notifications USING btree (user_email, archived_at) WHERE (archived_at IS NOT NULL)`
- `idx_notifications_digest`: `CREATE INDEX idx_notifications_digest ON public.user_notifications USING btree (user_email, digest_sent_at) WHERE (digest_sent_at IS NULL)`
- `idx_notifications_digest_pending`: `CREATE INDEX idx_notifications_digest_pending ON public.user_notifications USING btree (user_email, created_at) WHERE ((digest_sent_at IS NULL) AND (is_read = false))`
- `idx_user_notifications_category`: `CREATE INDEX idx_user_notifications_category ON public.user_notifications USING btree (category)`
- `idx_user_notifications_created`: `CREATE INDEX idx_user_notifications_created ON public.user_notifications USING btree (created_at DESC)`
- `idx_user_notifications_email`: `CREATE INDEX idx_user_notifications_email ON public.user_notifications USING btree (user_email)`
- `idx_user_notifications_email_created`: `CREATE INDEX idx_user_notifications_email_created ON public.user_notifications USING btree (user_email, created_at DESC)`
- `idx_user_notifications_email_read_created`: `CREATE INDEX idx_user_notifications_email_read_created ON public.user_notifications USING btree (user_email, is_read, created_at DESC)`
- `idx_user_notifications_ref_type_created`: `CREATE INDEX idx_user_notifications_ref_type_created ON public.user_notifications USING btree (reference_type, created_at DESC)`
- `idx_user_notifications_type`: `CREATE INDEX idx_user_notifications_type ON public.user_notifications USING btree (type)`
- `idx_user_notifications_unread`: `CREATE INDEX idx_user_notifications_unread ON public.user_notifications USING btree (user_email, is_read) WHERE (is_read = false)`
- `idx_user_notifications_user_read_date`: `CREATE INDEX idx_user_notifications_user_read_date ON public.user_notifications USING btree (user_email, is_read, created_at DESC)`

**RLS Policies:**
- `Service can delete notifications` (DELETE, permissive, roles: {public})
- `Service can insert notifications` (INSERT, permissive, roles: {public})
- `Users can read own notifications` (SELECT, permissive, roles: {public})
- `Users can update own notifications` (UPDATE, permissive, roles: {public})

#### `user_roles`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO |  |  |
| role | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`user_roles_user_id_fkey`)

**Unique Constraints:**
- `user_roles_user_id_role_key`: (role, user_id)

**Check Constraints:**
- `user_roles_role_check`: `((role = ANY (ARRAY['operator'::text, 'inventory_admin'::text, 'access_admin'::text])))`

**Indexes:**
- `user_roles_user_id_role_key`: `CREATE UNIQUE INDEX user_roles_user_id_role_key ON public.user_roles USING btree (user_id, role)`

**RLS Policies:**
- `Superadmins can manage all roles` (ALL, permissive, roles: {public})
- `Users can view their own roles` (SELECT, permissive, roles: {public})

#### `user_sessions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| session_token | text | NO |  |  |
| device_info | jsonb | YES |  |  |
| ip_address | text | YES |  |  |
| last_active | timestamptz | YES | now() |  |
| expires_at | timestamptz | YES |  |  |
| is_revoked | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `user_sessions_session_token_key`: (session_token)

**Indexes:**
- `idx_user_sessions_email`: `CREATE INDEX idx_user_sessions_email ON public.user_sessions USING btree (user_email)`
- `idx_user_sessions_token`: `CREATE INDEX idx_user_sessions_token ON public.user_sessions USING btree (session_token)`
- `user_sessions_session_token_key`: `CREATE UNIQUE INDEX user_sessions_session_token_key ON public.user_sessions USING btree (session_token)`

#### `instructor_certifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  |  |
| cert_name | text | NO |  |  |
| cert_number | text | YES |  |  |
| issuing_body | text | YES |  |  |
| issue_date | date | YES |  |  |
| expiration_date | date | NO |  |  |
| card_image_url | text | YES |  |  |
| ce_requirement_id | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| verification_status | text | YES | 'pending'::text |  |
| verified_by | text | YES |  |  |
| verified_at | timestamptz | YES |  |  |
| verification_notes | text | YES |  |  |
| document_url | text | YES |  |  |

**Foreign Keys:**
- `ce_requirement_id` -> `ce_requirements.id` (`fk_ce_requirement`)
- `instructor_id` -> `lab_users.id` (`instructor_certifications_instructor_id_fkey`)

**Indexes:**
- `idx_instructor_certs_expiration`: `CREATE INDEX idx_instructor_certs_expiration ON public.instructor_certifications USING btree (expiration_date)`
- `idx_instructor_certs_instructor`: `CREATE INDEX idx_instructor_certs_instructor ON public.instructor_certifications USING btree (instructor_id)`

**RLS Policies:**
- `Allow all for instructor_certifications` (ALL, permissive, roles: {public})

### Cohort & Student Management

#### `programs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| name | text | NO |  |  |
| display_name | text | NO |  |  |
| abbreviation | text | NO |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| department_id | uuid | YES |  |  |

**Foreign Keys:**
- `department_id` -> `departments.id` (`programs_department_id_fkey`)

**Unique Constraints:**
- `programs_name_key`: (name)

**Indexes:**
- `programs_name_key`: `CREATE UNIQUE INDEX programs_name_key ON public.programs USING btree (name)`

**RLS Policies:**
- `Allow all for programs` (ALL, permissive, roles: {public})

#### `program_default_instructors`

Default (pre-assigned) instructor roster per program, admin-editable at `/admin/program-rosters`. Migration `20261021_program_default_instructors.sql`. Read by `my-membership` (home Sign up / You're in) and the lab day Who's coming route (TRIM 6/7a-8c); lab days of a rostered program count as default-assigned unless the user has a `lab_day_optouts` row.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| program_id | uuid | NO |  | -> `programs.id` ON DELETE CASCADE |
| user_id | uuid | NO |  | -> `lab_users.id` ON DELETE CASCADE |
| added_by | text | YES |  | Email of the admin, or `migration` |
| source | text | YES |  | `seed:trim-6-7a-8b-2026-10-21` or `admin-ui` |
| created_at | timestamptz | NO | now() |  |

**Unique:** `(program_id, user_id)`. **RLS:** enabled, `program_default_instructors_service_role` (ALL, service_role).
Seeded 2026-10-21 from Ben's lists: Paramedic = Ben, Josh, Schafer, Rae, Ryan; EMT = Stacie, Josh, Schafer (8 rows).

#### `lab_day_optouts`

"Remove me" on a lab day (TRIM 6/7a-8c). Migration `20261022_lab_day_optouts.sql`. A row means the user is off that lab day: the default roster, Who's coming and the general-lab calendar default exclude them; signing up again deletes the row.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | -> `lab_days.id` ON DELETE CASCADE |
| user_id | uuid | NO |  | -> `lab_users.id` ON DELETE CASCADE |
| reason | text | YES |  | optional, max 500 chars |
| created_at | timestamptz | NO | now() |  |

**Unique:** `(lab_day_id, user_id)`. **RLS:** enabled, `lab_day_optouts_service_role` (ALL, service_role).

#### `cohorts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| program_id | uuid | NO |  |  |
| cohort_number | numeric | NO |  | Doc said `integer` prior to 2026-07-08; corrected to match live (`numeric`) per Schema-First Rule. |
| start_date | date | YES |  |  |
| expected_end_date | date | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| current_semester | integer | YES | 1 |  |
| semester_start_date | date | YES |  |  |
| semester_end_date | date | YES |  |  |
| semester | text | YES |  |  |
| end_date | date | YES |  |  |
| is_archived | boolean | YES | false |  |
| archived_at | timestamptz | YES |  |  |
| archived_by | text | YES |  |  |
| archive_summary | jsonb | YES |  | Summary stats at archive time |
| track_clinical_hours | boolean | YES | false |  |
| is_external_program | boolean | NO | false |  |
| status | text | NO | 'active' | `'active' \| 'graduated'` (CHECK). Cohort-level — pulls a whole cohort out of the active S1-S4 phase view on `/clinical` into the collapsed Graduated section, still reachable. Distinct from per-student graduation (`students.status`) and from `is_archived` (the separate final "put away" step). Migration `20260701_cohorts_status_graduated.sql`. |
| display_name | text | YES |  | Optional human-readable override for cohort display (e.g. "LVFR AEMT Group 2"). NULL for every cohort except the imported LVFR AEMT cohort; callers fall back to `Cohort {cohort_number}` when NULL. Migration `20260708_cohorts_display_name.sql`. |
| is_test | boolean | NO | false | Test-data flag (Student view 2/4a). Set only by the cohort form checkbox; nothing pre-flagged. Real-data reads exclude it via `notTest()` in `lib/test-data.ts` (filters roll out in cards 2/4b, 2/4c). Migration `20261022_is_test_flag.sql`. |

**Foreign Keys:**
- `program_id` -> `programs.id` (`cohorts_program_id_fkey`)

**Check Constraints:**
- `cohorts_status_check`: `((status = ANY (ARRAY['active'::text, 'graduated'::text])))`

**Unique Constraints:**
- `cohorts_program_id_cohort_number_key`: (cohort_number, program_id)

**Indexes:**
- `cohorts_program_id_cohort_number_key`: `CREATE UNIQUE INDEX cohorts_program_id_cohort_number_key ON public.cohorts USING btree (program_id, cohort_number)`
- `idx_cohorts_archived`: `CREATE INDEX idx_cohorts_archived ON public.cohorts USING btree (is_archived)`
- `idx_cohorts_semester`: `CREATE INDEX idx_cohorts_semester ON public.cohorts USING btree (semester)`

**RLS Policies:**
- `Allow all for cohorts` (ALL, permissive, roles: {public})

#### `students`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| first_name | text | NO |  |  |
| last_name | text | NO |  |  |
| email | text | YES |  |  |
| cohort_id | uuid | YES |  |  |
| photo_url | text | YES |  |  |
| status | text | YES | 'active'::text |  |
| agency | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| prior_cert_level | text | YES |  |  |
| years_ems_experience | numeric | YES |  |  |
| prior_work_setting | text | YES |  |  |
| prior_employer | text | YES |  |  |
| scrub_top_size | text | YES |  |  |
| scrub_bottom_size | text | YES |  |  |
| student_id | text | YES |  |  |
| max_checkouts | integer | YES | 3 |  |
| has_hold | boolean | YES | false |  |
| hold_reason | text | YES |  |  |
| barcode | text | YES |  |  |
| phone | text | YES |  |  |
| address | text | YES |  |  |
| emergency_contact_relationship | text | YES |  |  |
| student_number | text | YES |  |  |
| enrollment_date | date | YES |  |  |
| preferred_contact_method | text | YES |  |  |
| best_contact_times | text[] | YES |  |  |
| language_preference | text | YES | 'en'::text |  |
| opt_out_non_essential | boolean | YES | false |  |
| emergency_contact_name | text | YES |  |  |
| emergency_contact_phone | text | YES |  |  |
| learning_style | text | YES |  |  |
| ferpa_agency_release | boolean | YES | false |  |
| ferpa_release_date | date | YES |  |  |
| ferpa_release_agency | text | YES |  |  |
| emstesting_id | text | YES |  |  |
| graduation_date | date | YES |  |  |
| is_test | boolean | NO | false | Test-data flag (Student view 2/4a). Only the 'Add test student' action (card 2/4b) sets it; nothing pre-flagged. Excluded from real-data reads via `notTest()` in `lib/test-data.ts`. Migration `20261022_is_test_flag.sql`. |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`students_cohort_id_fkey`)

**Unique Constraints:**
- `students_student_id_key`: (student_id)

**Check Constraints:**
- `students_status_check`: `((status = ANY (ARRAY['active'::text, 'graduated'::text, 'withdrawn'::text, 'on_hold'::text])))`
- `students_learning_style_check`: `(((learning_style = ANY (ARRAY['visual'::text, 'auditory'::text, 'kinesthetic'::text, 'reading'::text])) OR (learning_style IS NULL)))`

**Indexes:**
- `idx_students_cohort`: `CREATE INDEX idx_students_cohort ON public.students USING btree (cohort_id)`
- `idx_students_cohort_id`: `CREATE INDEX idx_students_cohort_id ON public.students USING btree (cohort_id)`
- `idx_students_cohort_status`: `CREATE INDEX idx_students_cohort_status ON public.students USING btree (cohort_id, status)`
- `idx_students_learning_style`: `CREATE INDEX idx_students_learning_style ON public.students USING btree (learning_style)`
- `idx_students_status`: `CREATE INDEX idx_students_status ON public.students USING btree (status)`
- `students_student_id_key`: `CREATE UNIQUE INDEX students_student_id_key ON public.students USING btree (student_id)`

**RLS Policies:**
- `Allow all for students` (ALL, permissive, roles: {public})
- `Service role can manage students` (ALL, permissive, roles: {public})

#### `student_learning_styles`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| student_id | uuid | YES |  |  |
| primary_style | text | YES |  |  |
| social_style | text | YES |  |  |
| processing_style | text | YES |  |  |
| structure_style | text | YES |  |  |
| assessment_data | jsonb | YES |  |  |
| assessed_date | date | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_learning_styles_student_id_fkey`)

**Unique Constraints:**
- `student_learning_styles_student_id_key`: (student_id)

**Check Constraints:**
- `student_learning_styles_structure_style_check`: `((structure_style = ANY (ARRAY['structured'::text, 'flexible'::text])))`
- `student_learning_styles_social_style_check`: `((social_style = ANY (ARRAY['social'::text, 'independent'::text])))`
- `student_learning_styles_primary_style_check`: `((primary_style = ANY (ARRAY['audio'::text, 'visual'::text, 'kinesthetic'::text])))`
- `student_learning_styles_processing_style_check`: `((processing_style = ANY (ARRAY['analytical'::text, 'global'::text])))`

**Indexes:**
- `idx_learning_styles_student`: `CREATE INDEX idx_learning_styles_student ON public.student_learning_styles USING btree (student_id)`
- `student_learning_styles_student_id_key`: `CREATE UNIQUE INDEX student_learning_styles_student_id_key ON public.student_learning_styles USING btree (student_id)`

**RLS Policies:**
- `Allow all deletes on learning styles` (DELETE, permissive, roles: {public})
- `Allow all inserts on learning styles` (INSERT, permissive, roles: {public})
- `Allow all updates on learning styles` (UPDATE, permissive, roles: {public})
- `Authenticated users can view learning styles` (SELECT, permissive, roles: {public})

#### `cohort_key_dates`
> 2026-12-07: `clinicals_begin` / `clinicals_end` now read and written by /clinical/hours ("Clinicals begin" / "Hours due"), via /api/clinical/hours/dates. Other columns still unused.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| cohort_start | date | YES |  |  |
| immunizations_due | date | YES |  |  |
| clinical_docs_due | date | YES |  |  |
| clinicals_begin | date | YES |  |  |
| clinicals_end | date | YES |  |  |
| internship_start_window | date | YES |  |  |
| phase_1_evals_due | date | YES |  |  |
| phase_2_evals_due | date | YES |  |  |
| snhd_paperwork_due | date | YES |  |  |
| graduation_date | date | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`cohort_key_dates_cohort_id_fkey`)

**Unique Constraints:**
- `cohort_key_dates_cohort_id_key`: (cohort_id)

**Indexes:**
- `cohort_key_dates_cohort_id_key`: `CREATE UNIQUE INDEX cohort_key_dates_cohort_id_key ON public.cohort_key_dates USING btree (cohort_id)`

**RLS Policies:**
- `Allow all access to cohort_key_dates` (ALL, permissive, roles: {public})

#### `cohort_milestones`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| milestone_type | text | NO |  |  |
| milestone_name | text | YES |  |  |
| due_date | date | NO |  |  |
| warning_days | integer | YES | 14 |  |
| critical_days | integer | YES | 7 |  |
| applies_to | text | YES | 'all'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`cohort_milestones_cohort_id_fkey`)

**Indexes:**
- `idx_milestones_cohort`: `CREATE INDEX idx_milestones_cohort ON public.cohort_milestones USING btree (cohort_id)`
- `idx_milestones_due_date`: `CREATE INDEX idx_milestones_due_date ON public.cohort_milestones USING btree (due_date)`

**RLS Policies:**
- `Allow all access to milestones` (ALL, permissive, roles: {public})

#### `cohort_tasks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| template_id | uuid | YES |  |  |
| task_definition_id | uuid | YES |  |  |
| phase | text | NO |  |  |
| task_name | text | NO |  |  |
| task_description | text | YES |  |  |
| due_date | date | YES |  |  |
| source_table | text | YES |  |  |
| source_field | text | YES |  |  |
| is_required | boolean | YES | true |  |
| is_active | boolean | YES | true |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `task_definition_id` -> `clinical_task_definitions.id` (`cohort_tasks_task_definition_id_fkey`)
- `cohort_id` -> `cohorts.id` (`cohort_tasks_cohort_id_fkey`)
- `template_id` -> `clinical_task_templates.id` (`cohort_tasks_template_id_fkey`)

**Indexes:**
- `idx_cohort_tasks_cohort`: `CREATE INDEX idx_cohort_tasks_cohort ON public.cohort_tasks USING btree (cohort_id)`
- `idx_cohort_tasks_phase`: `CREATE INDEX idx_cohort_tasks_phase ON public.cohort_tasks USING btree (phase)`

**RLS Policies:**
- `Allow all access to cohort_tasks` (ALL, permissive, roles: {public})

#### `cohort_scenario_completions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| cohort_id | uuid | NO |  |  |
| scenario_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| station_id | uuid | YES |  |  |
| completed_date | date | YES | CURRENT_DATE |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (`cohort_scenario_completions_station_id_fkey`)
- `cohort_id` -> `cohorts.id` (`cohort_scenario_completions_cohort_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`cohort_scenario_completions_lab_day_id_fkey`)
- `scenario_id` -> `scenarios.id` (`cohort_scenario_completions_scenario_id_fkey`)

**Indexes:**
- `idx_cohort_scenario_completions_cohort`: `CREATE INDEX idx_cohort_scenario_completions_cohort ON public.cohort_scenario_completions USING btree (cohort_id)`
- `idx_cohort_scenario_completions_scenario`: `CREATE INDEX idx_cohort_scenario_completions_scenario ON public.cohort_scenario_completions USING btree (scenario_id)`

**RLS Policies:**
- `Allow all for cohort_scenario_completions` (ALL, permissive, roles: {public})

#### `cohort_skill_completions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| cohort_id | uuid | NO |  |  |
| skill_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| station_id | uuid | YES |  |  |
| completed_date | date | YES | CURRENT_DATE |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`cohort_skill_completions_cohort_id_fkey`)
- `station_id` -> `lab_stations.id` (`cohort_skill_completions_station_id_fkey`)
- `skill_id` -> `skills.id` (`cohort_skill_completions_skill_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`cohort_skill_completions_lab_day_id_fkey`)

**Indexes:**
- `idx_cohort_skill_completions_cohort`: `CREATE INDEX idx_cohort_skill_completions_cohort ON public.cohort_skill_completions USING btree (cohort_id)`
- `idx_cohort_skill_completions_skill`: `CREATE INDEX idx_cohort_skill_completions_skill ON public.cohort_skill_completions USING btree (skill_id)`

**RLS Policies:**
- `Allow all for cohort_skill_completions` (ALL, permissive, roles: {public})

#### `student_documents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| document_type | text | NO |  |  |
| file_url | text | YES |  |  |
| file_name | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | text | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| review_notes | text | YES |  |  |
| expires_at | date | YES |  |  |
| uploaded_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_documents_student_id_fkey`)

**Check Constraints:**
- `student_documents_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'expired'::text])))`

**Indexes:**
- `idx_student_documents_student`: `CREATE INDEX idx_student_documents_student ON public.student_documents USING btree (student_id)`
- `idx_student_documents_type`: `CREATE INDEX idx_student_documents_type ON public.student_documents USING btree (document_type)`

**RLS Policies:**
- `student_documents_service_role` (ALL, permissive, roles: {public})

#### `student_notes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| category | text | YES | 'other'::text |  |
| content | text | NO |  |  |
| flag_level | text | YES |  |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| author_id | uuid | YES |  |  |
| author_email | text | YES |  |  |
| is_flagged | boolean | YES | false |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_notes_student_id_fkey`)
- `author_id` -> `lab_users.id` (`student_notes_author_id_fkey`)

**Check Constraints:**
- `student_notes_flag_level_check`: `((flag_level = ANY (ARRAY['none'::text, 'yellow'::text, 'red'::text])))`
- `student_notes_category_check`: `((category = ANY (ARRAY['academic'::text, 'behavioral'::text, 'medical'::text, 'other'::text])))`

**Indexes:**
- `idx_student_notes_author`: `CREATE INDEX idx_student_notes_author ON public.student_notes USING btree (author_id)`
- `idx_student_notes_flag`: `CREATE INDEX idx_student_notes_flag ON public.student_notes USING btree (flag_level) WHERE (flag_level = ANY (ARRAY['yellow'::text, 'red'::text]))`
- `idx_student_notes_flagged`: `CREATE INDEX idx_student_notes_flagged ON public.student_notes USING btree (student_id) WHERE (is_flagged = true)`
- `idx_student_notes_student`: `CREATE INDEX idx_student_notes_student ON public.student_notes USING btree (student_id)`

**RLS Policies:**
- `Instructors can manage student notes` (ALL, permissive, roles: {public})

#### `student_import_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| imported_count | integer | YES | 0 |  |
| skipped_count | integer | YES | 0 |  |
| updated_count | integer | YES | 0 |  |
| import_mode | text | YES |  |  |
| imported_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`student_import_history_cohort_id_fkey`)

**Indexes:**
- `idx_import_history_cohort`: `CREATE INDEX idx_import_history_cohort ON public.student_import_history USING btree (cohort_id)`

**RLS Policies:**
- `import_history_insert` (INSERT, permissive, roles: {public})
- `import_history_select` (SELECT, permissive, roles: {public})

#### `import_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| import_type | text | NO |  |  |
| file_name | text | YES |  |  |
| records_total | integer | YES |  |  |
| records_imported | integer | YES |  |  |
| records_failed | integer | YES |  |  |
| error_log | jsonb | YES |  |  |
| imported_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_import_history_created`: `CREATE INDEX idx_import_history_created ON public.import_history USING btree (created_at DESC)`
- `idx_import_history_type`: `CREATE INDEX idx_import_history_type ON public.import_history USING btree (import_type)`

**RLS Policies:**
- `Admins can manage import_history` (ALL, permissive, roles: {public})

#### `aemt_student_tracking`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| mce_complete | boolean | YES | false |  |
| mce_date | date | YES |  |  |
| vax_uploaded | boolean | YES | false |  |
| vax_received_date | date | YES |  |  |
| ridealong_completed_date | date | YES |  |  |
| ridealong_scanned | boolean | YES | false |  |
| clinical_1_complete | boolean | YES | false |  |
| clinical_1_date | date | YES |  |  |
| clinical_1_site | text | YES |  |  |
| clinical_2_complete | boolean | YES | false |  |
| clinical_2_date | date | YES |  |  |
| clinical_2_site | text | YES |  |  |
| clinical_3_complete | boolean | YES | false |  |
| clinical_3_date | date | YES |  |  |
| clinical_3_site | text | YES |  |  |
| vitals_tracker_date | date | YES |  |  |
| status | text | YES | 'active'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`aemt_student_tracking_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`aemt_student_tracking_cohort_id_fkey`)

**Indexes:**
- `idx_aemt_tracking_cohort`: `CREATE INDEX idx_aemt_tracking_cohort ON public.aemt_student_tracking USING btree (cohort_id)`
- `idx_aemt_tracking_student`: `CREATE INDEX idx_aemt_tracking_student ON public.aemt_student_tracking USING btree (student_id)`

**RLS Policies:**
- `Allow all access to aemt_tracking` (ALL, permissive, roles: {public})
- `Allow authenticated users to insert AEMT tracking` (INSERT, permissive, roles: {authenticated})
- `Allow authenticated users to update AEMT tracking` (UPDATE, permissive, roles: {authenticated})
- `Allow authenticated users to view AEMT tracking` (SELECT, permissive, roles: {authenticated})

#### `emt_student_tracking`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| mce_complete | boolean | YES | false |  |
| mce_date | date | YES |  |  |
| vax_uploaded | boolean | YES | false |  |
| vax_received_date | date | YES |  |  |
| ridealong_completed_date | date | YES |  |  |
| ridealong_scanned | boolean | YES | false |  |
| vitals_tracker_date | date | YES |  |  |
| status | text | YES | 'active'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| vax_complete | boolean | YES | false |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`emt_student_tracking_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`emt_student_tracking_cohort_id_fkey`)

**Indexes:**
- `idx_emt_tracking_cohort`: `CREATE INDEX idx_emt_tracking_cohort ON public.emt_student_tracking USING btree (cohort_id)`
- `idx_emt_tracking_student`: `CREATE INDEX idx_emt_tracking_student ON public.emt_student_tracking USING btree (student_id)`

**RLS Policies:**
- `Allow all access to emt_tracking` (ALL, permissive, roles: {public})
- `Allow authenticated users to insert EMT tracking` (INSERT, permissive, roles: {authenticated})
- `Allow authenticated users to update EMT tracking` (UPDATE, permissive, roles: {authenticated})
- `Allow authenticated users to view EMT tracking` (SELECT, permissive, roles: {authenticated})

#### `student_achievements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| achievement_type | text | NO |  |  |
| achievement_name | text | NO |  |  |
| earned_at | timestamptz | YES | now() |  |
| metadata | jsonb | YES | '{}'::jsonb |  |
| practitioner_email | text | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_achievements_student_id_fkey`)

**Indexes:**
- `idx_student_achievements_student`: `CREATE INDEX idx_student_achievements_student ON public.student_achievements USING btree (student_id)`

**RLS Policies:**
- `Service role full access to student_achievements` (ALL, permissive, roles: {public})

#### `student_case_stats`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| student_id | uuid | NO |  | PK |
| cohort_id | uuid | NO |  | PK |
| cases_completed | integer | YES | 0 |  |
| cases_attempted | integer | YES | 0 |  |
| total_points_earned | integer | YES | 0 |  |
| total_points_possible | integer | YES | 0 |  |
| average_score | numeric | YES | 0 |  |
| best_score | numeric | YES | 0 |  |
| badges_earned | integer | YES | 0 |  |
| total_time_seconds | integer | YES | 0 |  |
| last_activity_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_case_stats_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`student_case_stats_cohort_id_fkey`)

**RLS Policies:**
- `Service role full access to student_case_stats` (ALL, permissive, roles: {public})

#### `student_communications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| type | text | NO |  |  |
| summary | text | NO |  |  |
| details | text | YES |  |  |
| flagged | boolean | YES | false |  |
| follow_up_needed | boolean | YES | false |  |
| follow_up_date | date | YES |  |  |
| follow_up_completed | boolean | YES | false |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_communications_student_id_fkey`)

**Check Constraints:**
- `student_communications_type_check`: `((type = ANY (ARRAY['phone'::text, 'email'::text, 'meeting'::text, 'text'::text, 'other'::text])))`

**Indexes:**
- `idx_student_communications_flagged`: `CREATE INDEX idx_student_communications_flagged ON public.student_communications USING btree (flagged) WHERE (flagged = true)`
- `idx_student_communications_follow_up`: `CREATE INDEX idx_student_communications_follow_up ON public.student_communications USING btree (follow_up_needed, follow_up_completed) WHERE ((follow_up_needed = true) AND (follow_up_completed = false))`
- `idx_student_communications_student`: `CREATE INDEX idx_student_communications_student ON public.student_communications USING btree (student_id)`

#### `student_compliance_docs`

Backs the Clinical Tracker (`/clinical/clinical-tracker`, Complio tab) — the
KEPT system. `complio_complete` / `mce_complete` are Rae's manual per-student
master checkboxes (not auto-computed) and are the completion source for the
`/api/clinical/tracker-readiness` rollup used on `/clinical/overview`.
`background_check_complete` / `drug_test_complete` (booleans, below) are
**RETIRED 2026-07-01** — superseded by the 3-state `background_check_status`
/ `drug_test_status` fields; left in the DB per archive-don't-delete (their
only writer, the removed Compliance Docs page, is gone; portfolio/
clinical-tasks routes still read them as a frozen historical snapshot).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| complio_complete | boolean | YES | false |  |
| mce_complete | boolean | YES | false |  |
| mmr_complete | boolean | YES | false |  |
| mmr_date | date | YES |  |  |
| vzv_complete | boolean | YES | false |  |
| vzv_date | date | YES |  |  |
| hep_b_complete | boolean | YES | false |  |
| hep_b_date | date | YES |  |  |
| hep_b_declination | boolean | YES | false |  |
| tdap_complete | boolean | YES | false |  |
| tdap_date | date | YES |  |  |
| covid_complete | boolean | YES | false |  |
| covid_date | date | YES |  |  |
| covid_exemption | boolean | YES | false |  |
| tb_test_1_complete | boolean | YES | false |  |
| tb_test_1_date | date | YES |  |  |
| tb_test_2_complete | boolean | YES | false |  |
| tb_test_2_date | date | YES |  |  |
| tb_questionnaire | boolean | YES | false |  |
| physical_complete | boolean | YES | false |  |
| physical_date | date | YES |  |  |
| health_insurance_complete | boolean | YES | false |  |
| health_insurance_date | date | YES |  |  |
| bls_complete | boolean | YES | false |  |
| bls_expiration | date | YES |  |  |
| flu_shot_complete | boolean | YES | false | legacy; preserved for history, superseded by flu_shot_status for the grid (2026-08-11) |
| flu_shot_status | text | YES |  | R/D: received \| declined \| null (Rae 2026-08-11); flu_declination = the separate VHS declination FORM |
| flu_shot_date | date | YES |  |  |
| flu_declination | boolean | YES | false |  |
| hospital_orientation_complete | boolean | YES | false |  |
| hospital_orientation_date | date | YES |  |  |
| background_check_complete | boolean | YES | false |  |
| background_check_date | date | YES |  |  |
| background_check_status | text | YES |  | 3-state: ordered \| in_progress \| complete |
| drug_test_complete | boolean | YES | false |  |
| drug_test_date | date | YES |  |  |
| drug_test_status | text | YES |  | 3-state: ordered \| in_progress \| complete |
| chh_receipt_complete | boolean | YES | false |  |
| chh_approval_complete | boolean | YES | false |  |
| complio_notes | text | YES |  | Per-student notes for Complio tab |
| attestation_complete | boolean | YES | false |  |
| attestation_date | date | YES |  |  |
| exhibit_complete | boolean | YES | false |  |
| docs_shared_with_sites | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| doc_type | text | YES |  |  |
| completed | boolean | YES | false |  |
| completion_date | date | YES |  |  |
| expiration_date | date | YES |  |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`student_compliance_docs_cohort_id_fkey`)
- `student_id` -> `students.id` (`student_compliance_docs_student_id_fkey`)

**Unique Constraints:**
- `student_compliance_docs_student_id_key`: (student_id)

**Indexes:**
- `idx_compliance_docs_cohort`: `CREATE INDEX idx_compliance_docs_cohort ON public.student_compliance_docs USING btree (cohort_id)`
- `idx_compliance_docs_student`: `CREATE INDEX idx_compliance_docs_student ON public.student_compliance_docs USING btree (student_id)`
- `idx_compliance_docs_type`: `CREATE INDEX idx_compliance_docs_type ON public.student_compliance_docs USING btree (doc_type)`
- `student_compliance_docs_student_id_key`: `CREATE UNIQUE INDEX student_compliance_docs_student_id_key ON public.student_compliance_docs USING btree (student_id)`

**RLS Policies:**
- `Allow all access to compliance_docs` (ALL, permissive, roles: {public})
- `Allow authenticated users to insert compliance docs` (INSERT, permissive, roles: {authenticated})
- `Allow authenticated users to update compliance docs` (UPDATE, permissive, roles: {authenticated})
- `Allow authenticated users to view compliance docs` (SELECT, permissive, roles: {authenticated})

> **REMOVED 2026-07-01** — `student_compliance_records` was dropped
> (migration `20260701_remove_expiry_compliance_tracker.sql`) along with the
> expiry-tracking "Compliance Tracker" (`/clinical/compliance-tracker`) and
> the superseded "Compliance Docs" page (`/clinical/compliance`) — built on
> a wrong premise; Ben doesn't track document expirations. Table was empty
> (0 rows, never populated); backed up to
> `_backup_student_compliance_records_20260701050645` before drop anyway,
> per Migration Reversibility. The kept Clinical Tracker
> (`/clinical/clinical-tracker`) lives in `student_compliance_docs` /
> `student_mce_modules`, unaffected — see those tables' entries. New API
> `GET /api/clinical/tracker-readiness` rolls up per-cohort Clinical Tracker
> completion (`complio_complete && mce_complete`) for the phase-segmented
> overview (`/clinical/overview`, S2 section).

#### `student_field_rides`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| chh_or_complete | boolean | YES | false |  |
| chh_or_date | date | YES |  |  |
| svh_or_complete | boolean | YES | false |  |
| svh_or_date | date | YES |  |  |
| siena_or_complete | boolean | YES | false |  |
| siena_or_date | date | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`student_field_rides_cohort_id_fkey`)
- `student_id` -> `students.id` (`student_field_rides_student_id_fkey`)

**Indexes:**
- `idx_field_rides_cohort`: `CREATE INDEX idx_field_rides_cohort ON public.student_field_rides USING btree (cohort_id)`
- `idx_field_rides_student`: `CREATE INDEX idx_field_rides_student ON public.student_field_rides USING btree (student_id)`

**RLS Policies:**
- `Allow all access to field_rides` (ALL, permissive, roles: {public})

#### `student_group_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| group_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| role | text | YES | 'member'::text |  |
| assigned_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_group_assignments_student_id_fkey`)
- `group_id` -> `student_groups.id` (`student_group_assignments_group_id_fkey`)

**Unique Constraints:**
- `student_group_assignments_group_id_student_id_key`: (group_id, student_id)

**Indexes:**
- `idx_group_assignments_group`: `CREATE INDEX idx_group_assignments_group ON public.student_group_assignments USING btree (group_id)`
- `idx_group_assignments_student`: `CREATE INDEX idx_group_assignments_student ON public.student_group_assignments USING btree (student_id)`
- `student_group_assignments_group_id_student_id_key`: `CREATE UNIQUE INDEX student_group_assignments_group_id_student_id_key ON public.student_group_assignments USING btree (group_id, student_id)`

**RLS Policies:**
- `Allow all deletes on student_group_assignments` (DELETE, permissive, roles: {public})
- `Allow all inserts on group assignments` (INSERT, permissive, roles: {public})
- `Allow all updates on student_group_assignments` (UPDATE, permissive, roles: {public})
- `Authenticated users can view group assignments` (SELECT, permissive, roles: {public})

#### `student_groups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| cohort_id | uuid | YES |  |  |
| name | text | NO |  |  |
| group_number | integer | YES |  |  |
| description | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`student_groups_cohort_id_fkey`)

**Indexes:**
- `idx_student_groups_cohort`: `CREATE INDEX idx_student_groups_cohort ON public.student_groups USING btree (cohort_id)`

**RLS Policies:**
- `Allow all deletes on student_groups` (DELETE, permissive, roles: {public})
- `Allow all inserts on groups` (INSERT, permissive, roles: {public})
- `Allow all updates on student_groups` (UPDATE, permissive, roles: {public})
- `Authenticated users can view groups` (SELECT, permissive, roles: {public})

#### `student_individual_tasks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| phase | text | YES |  |  |
| task_name | text | NO |  |  |
| task_description | text | YES |  |  |
| task_type | text | YES | 'custom'::text |  |
| due_date | date | YES |  |  |
| status | text | YES | 'pending'::text |  |
| completed_at | timestamptz | YES |  |  |
| completed_by | uuid | YES |  |  |
| assigned_by | uuid | YES |  |  |
| assigned_at | timestamptz | YES | now() |  |
| is_required | boolean | YES | true |  |
| is_urgent | boolean | YES | false |  |
| show_on_dashboard | boolean | YES | true |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_individual_tasks_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`student_individual_tasks_cohort_id_fkey`)
- `completed_by` -> `lab_users.id` (`student_individual_tasks_completed_by_fkey`)
- `assigned_by` -> `lab_users.id` (`student_individual_tasks_assigned_by_fkey`)

**Indexes:**
- `idx_individual_tasks_due`: `CREATE INDEX idx_individual_tasks_due ON public.student_individual_tasks USING btree (due_date)`
- `idx_individual_tasks_status`: `CREATE INDEX idx_individual_tasks_status ON public.student_individual_tasks USING btree (status)`
- `idx_individual_tasks_student`: `CREATE INDEX idx_individual_tasks_student ON public.student_individual_tasks USING btree (student_id)`
- `idx_individual_tasks_type`: `CREATE INDEX idx_individual_tasks_type ON public.student_individual_tasks USING btree (task_type)`

**RLS Policies:**
- `Allow all access to individual_tasks` (ALL, permissive, roles: {public})

#### `student_internships`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| preceptor_id | uuid | YES |  |  |
| agency_id | uuid | YES |  |  |
| agency_name | text | YES |  |  |
| shift_type | text | YES | '12_hour'::text |  |
| placement_date | date | YES |  |  |
| orientation_date | date | YES |  |  |
| internship_start_date | date | YES |  |  |
| expected_end_date | date | YES |  |  |
| actual_end_date | date | YES |  |  |
| current_phase | text | YES | 'pre_internship'::text |  |
| phase_1_start_date | date | YES |  |  |
| phase_1_end_date | date | YES |  |  |
| phase_1_eval_scheduled | date | YES |  |  |
| phase_1_eval_completed | boolean | YES | false |  |
| phase_1_eval_notes | text | YES |  |  |
| phase_2_start_date | date | YES |  |  |
| phase_2_end_date | date | YES |  |  |
| phase_2_eval_scheduled | date | YES |  |  |
| phase_2_eval_completed | boolean | YES | false |  |
| phase_2_eval_notes | text | YES |  |  |
| closeout_meeting_date | date | YES |  |  |
| closeout_completed | boolean | YES | false |  |
| status | text | YES | 'not_started'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| provisional_date | date | YES |  |  |
| oriented | boolean | YES | false |  |
| shift_schedule | text | YES |  |  |
| phase_1_complete_date | date | YES |  |  |
| phase_2_complete_date | date | YES |  |  |
| exams_passed | boolean | YES | false |  |
| exams_passed_date | date | YES |  |  |
| snhd_paperwork_submitted | boolean | YES | false |  |
| snhd_paperwork_date | date | YES |  |  |
| snhd_course_complete | boolean | YES | false |  |
| snhd_course_date | date | YES |  |  |
| cleared_for_nremt | boolean | YES | false |  |
| cleared_for_nremt_date | date | YES |  |  |
| nremt_notification_sent | boolean | YES | false |  |
| nremt_notification_date | date | YES |  |  |
| orientation_completed | boolean | YES | false |  |
| liability_form_completed | boolean | YES | false |  |
| background_check_completed | boolean | YES | false |  |
| drug_screen_completed | boolean | YES | false |  |
| immunizations_verified | boolean | YES | false |  |
| cpr_card_verified | boolean | YES | false |  |
| uniform_issued | boolean | YES | false |  |
| badge_issued | boolean | YES | false |  |
| ryan_notified | boolean | YES | false |  |
| ryan_notified_date | date | YES |  |  |
| written_exam_date | date | YES |  | written-exam COMPLETION date |
| written_exam_passed | boolean | YES | false |  |
| written_exam_scheduled | date | YES |  | CONFIRMED exam-scheduler signup date (set on confirm/approve/placement, updated on reschedule, cleared on cancel); distinct from final_exam_scheduled |
| psychomotor_exam_date | date | YES |  |  |
| psychomotor_exam_passed | boolean | YES | false |  |
| phase_1_meeting_poll_id | text | YES |  |  |
| phase_1_meeting_scheduled | date | YES |  |  |
| phase_2_meeting_poll_id | text | YES |  |  |
| phase_2_meeting_scheduled | date | YES |  |  |
| final_exam_poll_id | text | YES |  |  |
| final_exam_scheduled | date | YES |  |  |
| course_completion_date | date | YES |  |  |
| internship_completed | boolean | YES | false |  |
| internship_completed_date | date | YES |  |  |
| closeout_meeting_scheduled | date | YES |  |  |
| internship_completion_date | date | YES |  |  |
| snhd_submitted | boolean | YES | false |  |
| snhd_submitted_date | date | YES |  |  |
| nremt_clearance_date | date | YES |  |  |
| is_extended | boolean | YES | false |  |
| extension_reason | text | YES |  |  |
| extension_date | date | YES |  |  |
| original_expected_end_date | date | YES |  |  |
| extension_eval_completed | boolean | YES | false |  |
| extension_eval_date | date | YES |  |  |
| extension_eval_notes | text | YES |  |  |
| phase_1_extended | boolean | YES | false |  |
| phase_1_extension_reason | text | YES |  |  |
| phase_1_extended_until | date | YES |  |  |
| mce_complete | boolean | YES | false |  |
| mce_completed_date | date | YES |  |  |
| snhd_field_docs_submitted_at | timestamptz | YES |  |  |
| snhd_course_completion_submitted_at | timestamptz | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| completed_by | text | YES |  |  |
| snhd_course_completion_submitted_date | date | YES |  |  |
| field_internship_docs_submitted_date | date | YES |  |  |
| closeout_overrides | jsonb | YES | '{}'::jsonb |  |
| provisional_license_obtained | boolean | YES | false |  |
| provisional_license_date | date | YES |  |  |
| pre_internship_meeting_scheduled | date | YES |  |  |
| pre_internship_meeting_link | text | YES |  |  |
| phase_1_meeting_link | text | YES |  |  |
| phase_2_meeting_link | text | YES |  |  |
| final_exam_meeting_link | text | YES |  |  |
| pre_internship_meeting_completed | boolean | NO | false |  |
| nremt_passed | boolean | NO | false |  |
| nremt_passed_date | date | YES |  |  |

**Foreign Keys:**
- `preceptor_id` -> `field_preceptors.id` (`student_internships_preceptor_id_fkey`)
- `student_id` -> `students.id` (`student_internships_student_id_fkey`)
- `agency_id` -> `agencies.id` (`student_internships_agency_id_fkey`)
- `cohort_id` -> `cohorts.id` (`student_internships_cohort_id_fkey`)

**Indexes:**
- `idx_internships_agency_date`: `CREATE INDEX idx_internships_agency_date ON public.student_internships USING btree (agency_id, placement_date)`
- `idx_internships_cohort`: `CREATE INDEX idx_internships_cohort ON public.student_internships USING btree (cohort_id)`
- `idx_internships_placement_date`: `CREATE INDEX idx_internships_placement_date ON public.student_internships USING btree (placement_date)`
- `idx_internships_status`: `CREATE INDEX idx_internships_status ON public.student_internships USING btree (status)`
- `idx_internships_student`: `CREATE INDEX idx_internships_student ON public.student_internships USING btree (student_id)`
- `idx_student_internships_closeout_status`: `CREATE INDEX idx_student_internships_closeout_status ON public.student_internships USING btree (closeout_completed, snhd_submitted, cleared_for_nremt)`
- `idx_student_internships_snhd_course_completion`: `CREATE INDEX idx_student_internships_snhd_course_completion ON public.student_internships USING btree (snhd_course_completion_submitted_at)`
- `idx_student_internships_snhd_field_doc`: `CREATE INDEX idx_student_internships_snhd_field_doc ON public.student_internships USING btree (snhd_field_docs_submitted_at)`
- `idx_student_internships_snhd_submitted`: `CREATE INDEX idx_student_internships_snhd_submitted ON public.student_internships USING btree (snhd_submitted) WHERE (snhd_submitted = true)`

**RLS Policies:**
- `Allow all access to internships` (ALL, permissive, roles: {public})
- `Allow read access to internships` (SELECT, permissive, roles: {public})

#### `student_lab_ratings`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| lab_day_id | uuid | NO |  |  |
| instructor_email | text | NO |  |  |
| rating | integer | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`student_lab_ratings_lab_day_id_fkey`)
- `student_id` -> `students.id` (`student_lab_ratings_student_id_fkey`)

**Unique Constraints:**
- `student_lab_ratings_student_id_lab_day_id_instructor_email_key`: (lab_day_id, student_id, instructor_email)

**Check Constraints:**
- `student_lab_ratings_rating_check`: `(((rating >= 1) AND (rating <= 5)))`

**Indexes:**
- `idx_student_lab_ratings_instructor`: `CREATE INDEX idx_student_lab_ratings_instructor ON public.student_lab_ratings USING btree (instructor_email)`
- `idx_student_lab_ratings_lab_day`: `CREATE INDEX idx_student_lab_ratings_lab_day ON public.student_lab_ratings USING btree (lab_day_id)`
- `idx_student_lab_ratings_student`: `CREATE INDEX idx_student_lab_ratings_student ON public.student_lab_ratings USING btree (student_id)`
- `student_lab_ratings_student_id_lab_day_id_instructor_email_key`: `CREATE UNIQUE INDEX student_lab_ratings_student_id_lab_day_id_instructor_email_key ON public.student_lab_ratings USING btree (student_id, lab_day_id, instructor_email)`

**RLS Policies:**
- `Service role full access` (ALL, permissive, roles: {public})

#### `student_lab_signups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| status | text | YES | 'confirmed'::text |  |
| waitlist_position | integer | YES |  |  |
| signed_up_at | timestamptz | YES | now() |  |
| cancelled_at | timestamptz | YES |  |  |
| cancel_reason | text | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`student_lab_signups_lab_day_id_fkey`)
- `student_id` -> `students.id` (`student_lab_signups_student_id_fkey`)

**Unique Constraints:**
- `student_lab_signups_lab_day_id_student_id_key`: (lab_day_id, student_id)

**Check Constraints:**
- `student_lab_signups_status_check`: `((status = ANY (ARRAY['confirmed'::text, 'waitlisted'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_student_lab_signups_lab`: `CREATE INDEX idx_student_lab_signups_lab ON public.student_lab_signups USING btree (lab_day_id)`
- `idx_student_lab_signups_status`: `CREATE INDEX idx_student_lab_signups_status ON public.student_lab_signups USING btree (status)`
- `idx_student_lab_signups_student`: `CREATE INDEX idx_student_lab_signups_student ON public.student_lab_signups USING btree (student_id)`
- `student_lab_signups_lab_day_id_student_id_key`: `CREATE UNIQUE INDEX student_lab_signups_lab_day_id_student_id_key ON public.student_lab_signups USING btree (lab_day_id, student_id)`

**RLS Policies:**
- `student_lab_signups_delete_policy` (DELETE, permissive, roles: {public})
- `student_lab_signups_insert_policy` (INSERT, permissive, roles: {public})
- `student_lab_signups_select_policy` (SELECT, permissive, roles: {public})
- `student_lab_signups_update_policy` (UPDATE, permissive, roles: {public})

#### `student_mce_clearance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| mce_provider | text | YES | 'Platinum Planner'::text |  |
| modules_required | integer | YES | 0 |  |
| modules_completed | integer | YES | 0 |  |
| clearance_status | text | YES | 'not_started'::text |  |
| clearance_date | timestamptz | YES |  |  |
| cleared_by | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_mce_clearance_student_id_fkey`)

**Unique Constraints:**
- `student_mce_clearance_student_id_key`: (student_id)

**Check Constraints:**
- `student_mce_clearance_clearance_status_check`: `((clearance_status = ANY (ARRAY['not_started'::text, 'in_progress'::text, 'submitted'::text, 'cleared'::text])))`

**Indexes:**
- `idx_mce_clearance_status`: `CREATE INDEX idx_mce_clearance_status ON public.student_mce_clearance USING btree (clearance_status)`
- `idx_mce_clearance_student`: `CREATE INDEX idx_mce_clearance_student ON public.student_mce_clearance USING btree (student_id)`
- `student_mce_clearance_student_id_key`: `CREATE UNIQUE INDEX student_mce_clearance_student_id_key ON public.student_mce_clearance USING btree (student_id)`

**RLS Policies:**
- `Authenticated users can view mce clearance` (SELECT, permissive, roles: {public})
- `Service role can manage mce clearance` (ALL, permissive, roles: {public})

#### `semester_checkouts`

Added 2026-12-08 (migration `semester_checkouts_table`, repo file `supabase/migrations/20261208_semester_checkouts.sql`). Backs `/clinical/semester-checkout`. Holds the sim-requirements tick (column `platinum_confirmed`, shown as "Sim requirements"), Release, and a per-student note; Rae's Complio / mCE ticks are read live from `student_compliance_docs.complio_complete` / `mce_complete` and never copied here. RLS on, no policies: service role via `/api/clinical/semester-checkout` only. No DELETE path exists.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  | FK students.id |
| cohort_id | uuid | NO |  | FK cohorts.id |
| semester | integer | NO |  |  |
| paperwork_confirmed | boolean | NO | false | Preclinical paperwork cleared tick (added 2026-12-08): the only paperwork gate for Release. Complio/mCE master ticks mean package paid and are information only |
| paperwork_by | uuid | YES |  | FK lab_users.id |
| paperwork_at | timestamptz | YES |  |  |
| platinum_confirmed | boolean | NO | false |  |
| platinum_by | uuid | YES |  | FK lab_users.id |
| platinum_at | timestamptz | YES |  |  |
| grades_passing | boolean | NO | false | UNUSED since 2026-12-08 (per-course ticks live in `semester_checkout_courses`); kept until Ben agrees to remove |
| grades_by | uuid | YES |  | UNUSED, see grades_passing |
| grades_at | timestamptz | YES |  | UNUSED, see grades_passing |
| released | boolean | NO | false | server refuses true unless paperwork cleared tick + sim tick + every picked course passed |
| released_by | uuid | YES |  | FK lab_users.id |
| released_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

**Unique Constraints:** (student_id, cohort_id, semester)

#### `semester_checkout_settings`

Added 2026-12-08 (repo file `supabase/migrations/20261208_semester_checkouts.sql`; applied by Claude AI). The courses picked for one group + semester check-out (the "Courses" control on `/clinical/semester-checkout`). RLS on, no policies: service role via the API route only.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  | FK cohorts.id |
| semester | integer | NO |  |  |
| course_codes | text[] | NO | '{}' | codes from `pmi_course_templates` (paramedic, that semester, block_type not 'lab') |
| updated_by | uuid | YES |  | FK lab_users.id ON DELETE SET NULL |
| created_at / updated_at | timestamptz | NO | now() |  |

**Unique Constraints:** (cohort_id, semester)

#### `semester_checkout_courses`

Added 2026-12-08, same migration file. One Pass tick per student, group, semester and course. "Passing all classes" is worked out (every picked course passed) and never stored. Rows for a course later removed from the picked list stay and are ignored. RLS on, no policies.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  | FK students.id |
| cohort_id | uuid | NO |  | FK cohorts.id |
| semester | integer | NO |  |  |
| course_code | text | NO |  |  |
| passed | boolean | NO | false |  |
| marked_by | uuid | YES |  | FK lab_users.id ON DELETE SET NULL; cleared when unticked |
| marked_at | timestamptz | YES |  | cleared when unticked |
| created_at / updated_at | timestamptz | NO | now() |  |

**Unique Constraints:** (student_id, cohort_id, semester, course_code)

#### `student_mce_modules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| bg_check | boolean | YES | false |  |
| drug_test | boolean | YES | false |  |
| physical | boolean | YES | false |  |
| insurance | boolean | YES | false |  |
| photo | boolean | YES | false |  |
| tb | boolean | YES | false |  |
| mmr | boolean | YES | false |  |
| flu | boolean | YES | false |  |
| hep_b | boolean | YES | false |  |
| tdap | boolean | YES | false |  |
| vzv | boolean | YES | false |  |
| covid | boolean | YES | false |  |
| bls | boolean | YES | false |  |
| confidentiality | boolean | YES | false |  |
| flu_declination | boolean | YES | false |  |
| hep_b_declination | boolean | YES | false |  |
| mmr_declination | boolean | YES | false |  |
| tdap_declination | boolean | YES | false |  |
| vzv_declination | boolean | YES | false |  |
| cultural_competency | boolean | YES | false |  |
| parking | boolean | YES | false |  |
| eta_module | boolean | YES | false |  |
| attestation_lgs | boolean | YES | false |  |
| wpvp | boolean | YES | false |  |
| orientation | boolean | YES | false | surfaced as "DH Ori" (Dignity Health orientation) since 2026-08-11 |
| conduct | boolean | YES | false | Standards of conduct |
| cs_attestation | boolean | YES | false | CommonSpirit Attestation of Student Orientation [CS Att] (Rae 2026-08-11) |
| cs_orientation | boolean | YES | false | CS clinical student orientation module [CS ORI] (Rae 2026-08-11) |
| wpvp_curriculum | boolean | YES | false | WPVP training CURRICULUM [WPVP TR]; distinct from wpvp=WPVP attestation (Rae 2026-08-11) |
| orientation_exam | boolean | YES | false | Orientation exam [EXAM] (Rae 2026-08-11) |
| all_complete | boolean | YES | false |  |
| completion_date | date | YES |  |  |
| notes | text | YES |  |  |
| bg_check_status | text | YES |  | 3-state: ordered \| in_progress \| complete |
| drug_test_status | text | YES |  | 3-state: ordered \| in_progress \| complete |
| mce_notes | text | YES |  | Per-student notes for mCE tab |
| nsp | boolean | YES | false | REMOVED from the tracker view 2026-08-11 (older layout); column kept for recoverability |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_mce_modules_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`student_mce_modules_cohort_id_fkey`)

**Indexes:**
- `idx_mce_modules_cohort`: `CREATE INDEX idx_mce_modules_cohort ON public.student_mce_modules USING btree (cohort_id)`
- `idx_mce_modules_student`: `CREATE INDEX idx_mce_modules_student ON public.student_mce_modules USING btree (student_id)`

**RLS Policies:**
- `Allow all access to mce_modules` (ALL, permissive, roles: {public})

#### `student_milestones`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| milestone_type | text | NO |  |  |
| milestone_name | text | NO |  |  |
| semester | integer | YES |  |  |
| status | text | YES | 'complete'::text |  |
| completed_date | date | YES |  |  |
| expiration_date | date | YES |  |  |
| recorded_by | uuid | YES |  |  |
| recorded_at | timestamptz | YES | now() |  |
| auto_recorded | boolean | YES | false |  |
| notes | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`student_milestones_student_id_fkey`)

**Indexes:**
- `idx_milestones_completed`: `CREATE INDEX idx_milestones_completed ON public.student_milestones USING btree (completed_date)`
- `idx_milestones_semester`: `CREATE INDEX idx_milestones_semester ON public.student_milestones USING btree (semester)`
- `idx_milestones_student`: `CREATE INDEX idx_milestones_student ON public.student_milestones USING btree (student_id)`
- `idx_milestones_type`: `CREATE INDEX idx_milestones_type ON public.student_milestones USING btree (milestone_type)`

**RLS Policies:**
- `Allow all access to milestones` (ALL, permissive, roles: {public})

#### `student_preceptor_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | NO |  |  |
| preceptor_id | uuid | NO |  |  |
| role | text | NO | 'primary'::text |  |
| assigned_date | date | YES | CURRENT_DATE |  |
| end_date | date | YES |  |  |
| is_active | boolean | YES | true |  |
| notes | text | YES |  |  |
| assigned_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| created_by | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |
| start_date | date | YES | CURRENT_DATE |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (`student_preceptor_assignments_internship_id_fkey`)
- `preceptor_id` -> `field_preceptors.id` (`student_preceptor_assignments_preceptor_id_fkey`)

**Unique Constraints:**
- `student_preceptor_assignments_internship_id_preceptor_id_ro_key`: (internship_id, role, preceptor_id)

**Indexes:**
- `idx_preceptor_assignments_active`: `CREATE INDEX idx_preceptor_assignments_active ON public.student_preceptor_assignments USING btree (is_active) WHERE (is_active = true)`
- `idx_preceptor_assignments_internship`: `CREATE INDEX idx_preceptor_assignments_internship ON public.student_preceptor_assignments USING btree (internship_id)`
- `idx_preceptor_assignments_preceptor`: `CREATE INDEX idx_preceptor_assignments_preceptor ON public.student_preceptor_assignments USING btree (preceptor_id)`
- `idx_preceptor_assignments_role`: `CREATE INDEX idx_preceptor_assignments_role ON public.student_preceptor_assignments USING btree (role)`
- `student_preceptor_assignments_internship_id_preceptor_id_ro_key`: `CREATE UNIQUE INDEX student_preceptor_assignments_internship_id_preceptor_id_ro_key ON public.student_preceptor_assignments USING btree (internship_id, preceptor_id, role)`

**RLS Policies:**
- `Users delete preceptor assignments` (DELETE, permissive, roles: {authenticated})
- `Users insert preceptor assignments` (INSERT, permissive, roles: {authenticated})
- `Users see preceptor assignments` (SELECT, permissive, roles: {authenticated})
- `Users update preceptor assignments` (UPDATE, permissive, roles: {authenticated})

#### `student_scenario_summary`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| student_id | uuid | YES |  |  |
| first_name | text | YES |  |  |
| last_name | text | YES |  |  |
| role | text | YES |  |  |
| role_count | bigint | YES |  |  |
| last_date | date | YES |  |  |

#### `student_skill_evaluations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| skill_sheet_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| evaluation_type | text | NO |  |  |
| result | text | NO |  |  |
| evaluator_id | uuid | NO |  |  |
| notes | text | YES |  |  |
| flagged_items | jsonb | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| step_details | jsonb | YES |  |  |
| email_status | text | YES | 'pending'::text |  |
| step_marks | jsonb | YES |  |  |
| status | text | YES | 'complete'::text |  |
| attempt_number | integer | YES | 1 |  |
| team_role | text | YES |  |  |
| team_evaluation_id | uuid | YES |  | FK -> student_skill_evaluations.id |
| evaluator_type | text | YES | 'instructor'::text |  |
| critical_fail | boolean | YES | false |  |
| critical_fail_notes | text | YES |  |  |
| is_retake | boolean | YES | false |  |
| original_evaluation_id | uuid | YES |  | FK -> student_skill_evaluations.id |
| cert_level | text | YES |  |  |
| lab_station_id | uuid | YES |  | Physical station attempt happened at (occupancy/retest tracking); plain uuid, not FK-constrained |
| scenario_id | uuid | YES |  | Scenario run for this attempt, when digitally assigned; plain uuid, not FK-constrained |
| scenario_run | text | YES |  | Free-text scenario record (paper-friendly) |
| edited_by | uuid | YES |  |  |
| edited_at | timestamptz | YES |  |  |
| edit_prior | jsonb | YES |  | Prior result/critical_fail/critical_fail_notes/step_marks, written by director in-place correction (PATCH evaluations) |
| edit_reason | text | YES |  |  |
| below_min_pass_reason | text | YES |  | Examiner reason for an NREMT Pass scored below the skill minimum (admin view only; added 2026-10-19) |
| visibility_to_student | boolean | NO | true | In-app student visibility, decoupled from email_status (delivery-only). NREMT/cert rows (skill_sheets.is_nremt=true) are additionally hard-excluded at read time regardless of this flag. |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`student_skill_evaluations_lab_day_id_fkey`)
- `evaluator_id` -> `lab_users.id` (`student_skill_evaluations_evaluator_id_fkey`)
- `student_id` -> `students.id` (`student_skill_evaluations_student_id_fkey`)
- `skill_sheet_id` -> `skill_sheets.id` (`student_skill_evaluations_skill_sheet_id_fkey`)

**Check Constraints:**
- `student_skill_evaluations_result_check`: `((result = ANY (ARRAY['pass'::text, 'fail'::text, 'remediation'::text])))`
- `student_skill_evaluations_evaluation_type_check`: `((evaluation_type = ANY (ARRAY['formative'::text, 'final_competency'::text])))`
- `student_skill_evaluations_cert_level_check`: `((cert_level = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text])))`
- `student_skill_evaluations_email_status_check`: `((email_status = ANY (ARRAY['pending'::text, 'sent'::text, 'do_not_send'::text, 'queued'::text])))`
- `student_skill_evaluations_evaluator_type_check`: `((evaluator_type = ANY (ARRAY['instructor'::text, 'volunteer'::text, 'guest'::text, 'md'::text])))`
- `student_skill_evaluations_status_check`: `((status = ANY (ARRAY['in_progress'::text, 'complete'::text])))`
- `student_skill_evaluations_team_role_check`: `((team_role = ANY (ARRAY['leader'::text, 'assistant'::text, 'solo'::text])))`

**Indexes:**
- `idx_eval_sheet`: `CREATE INDEX idx_eval_sheet ON public.student_skill_evaluations USING btree (skill_sheet_id)`
- `idx_eval_student`: `CREATE INDEX idx_eval_student ON public.student_skill_evaluations USING btree (student_id)`

**RLS Policies:**
- `Authenticated users can view student_skill_evaluations` (SELECT, permissive, roles: {public})
- `Service role can do anything on student_skill_evaluations` (ALL, permissive, roles: {public})

#### `student_task_status`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_task_id | uuid | YES |  |  |
| status | text | YES | 'pending'::text |  |
| completed_at | timestamptz | YES |  |  |
| completed_by | uuid | YES |  |  |
| auto_completed | boolean | YES | false |  |
| manually_set | boolean | YES | false |  |
| waived_reason | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_task_id` -> `cohort_tasks.id` (`student_task_status_cohort_task_id_fkey`)
- `completed_by` -> `lab_users.id` (`student_task_status_completed_by_fkey`)
- `student_id` -> `students.id` (`student_task_status_student_id_fkey`)

**Unique Constraints:**
- `student_task_status_student_id_cohort_task_id_key`: (cohort_task_id, student_id)

**Indexes:**
- `idx_student_task_status_status`: `CREATE INDEX idx_student_task_status_status ON public.student_task_status USING btree (status)`
- `idx_student_task_status_student`: `CREATE INDEX idx_student_task_status_student ON public.student_task_status USING btree (student_id)`
- `idx_student_task_status_task`: `CREATE INDEX idx_student_task_status_task ON public.student_task_status USING btree (cohort_task_id)`
- `student_task_status_student_id_cohort_task_id_key`: `CREATE UNIQUE INDEX student_task_status_student_id_cohort_task_id_key ON public.student_task_status USING btree (student_id, cohort_task_id)`

**RLS Policies:**
- `Allow all access to student_task_status` (ALL, permissive, roles: {public})

#### `student_clinical_hours`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| hospital_orientation_hours | numeric | YES | 0 |  |
| hospital_orientation_complete | boolean | YES | false |  |
| psych_shifts | integer | YES | 0 |  |
| psych_hours | numeric | YES | 0 |  |
| cardiology_shifts | integer | YES | 0 |  |
| cardiology_hours | numeric | YES | 0 |  |
| ed_shifts | integer | YES | 0 |  |
| ed_hours | numeric | YES | 0 |  |
| ems_field_shifts | integer | YES | 0 |  |
| ems_field_hours | numeric | YES | 0 |  |
| icu_shifts | integer | YES | 0 |  |
| icu_hours | numeric | YES | 0 |  |
| ob_shifts | integer | YES | 0 |  |
| ob_hours | numeric | YES | 0 |  |
| or_shifts | integer | YES | 0 |  |
| or_hours | numeric | YES | 0 |  |
| peds_ed_shifts | integer | YES | 0 |  |
| peds_ed_hours | numeric | YES | 0 |  |
| peds_icu_shifts | integer | YES | 0 |  |
| peds_icu_hours | numeric | YES | 0 |  |
| total_shifts | integer | YES | 0 |  |
| total_hours | numeric | YES | 0 |  |
| mulligan_notes | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| ems_hours | integer | YES | 0 |  |
| ems_ridealong_hours | numeric | YES | 0 |  |
| ems_ridealong_shifts | integer | YES | 0 |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`student_clinical_hours_cohort_id_fkey`)
- `student_id` -> `students.id` (`student_clinical_hours_student_id_fkey`)

**Indexes:**
- `idx_clinical_hours_cohort`: `CREATE INDEX idx_clinical_hours_cohort ON public.student_clinical_hours USING btree (cohort_id)`
- `idx_clinical_hours_student`: `CREATE INDEX idx_clinical_hours_student ON public.student_clinical_hours USING btree (student_id)`
- `idx_student_clinical_hours_cohort`: `CREATE INDEX idx_student_clinical_hours_cohort ON public.student_clinical_hours USING btree (cohort_id)`
- `idx_student_clinical_hours_student`: `CREATE INDEX idx_student_clinical_hours_student ON public.student_clinical_hours USING btree (student_id)`

**RLS Policies:**
- `Allow all access to clinical_hours` (ALL, permissive, roles: {public})

#### `ungrouped_students`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| student_id | uuid | YES |  |  |
| first_name | text | YES |  |  |
| last_name | text | YES |  |  |
| photo_url | text | YES |  |  |
| cohort_id | uuid | YES |  |  |
| cohort_number | integer | YES |  |  |
| program | text | YES |  |  |

### Lab Management

#### `lab_days`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| date | date | NO |  |  |
| cohort_id | uuid | NO |  |  |
| semester | integer | YES |  |  |
| week_number | integer | YES |  |  |
| day_number | integer | YES |  |  |
| num_rotations | integer | YES | 4 |  |
| rotation_duration | integer | YES | 30 |  |
| notes | text | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| title | varchar(255) | YES |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| assigned_timer_id | uuid | YES |  |  |
| needs_coverage | boolean | YES | false |  |
| coverage_needed | integer | YES | 0 |  |
| coverage_note | text | YES |  |  |
| source_template_id | uuid | YES |  |  |
| checkin_token | text | YES |  |  |
| checkin_enabled | boolean | YES | false |  |
| lab_mode | text | YES | 'group_rotations'::text |  |
| is_nremt_testing | boolean | YES | false |  |
| checkoff_skill_sheet_id | uuid | YES |  | FK -> skill_sheets.id |
| priority_flag | text | NO | 'normal'::text |  |
| priority_reason | text | YES |  |  |
| is_adv_cert_testing | boolean | NO | false |  |
| cert_course | text | YES |  |  |
| section_number | integer | NO | 1 | Multiple lab sections per (date, cohort); part of UNIQUE(date, cohort_id, section_number) |
| section_label | text | YES |  | Optional display label for the section |
| suppress_student_emails | boolean | NO | false | When true, suppress ALL student-facing notifications (email + in-app) on this date (AHA/ACLS days); checked date-wide in lib/email + lib/notifications |
| is_archived | boolean | NO | false | Archive-not-delete flag (migration `20260712_lab_days_is_archived.sql`); excluded from the general lab schedule (`/api/lab-management/lab-days`) and ACLS hub (`/api/adv-cert/acls-hub`) list queries, the Google Calendar `.ics` feed (`/api/calendar/feed.ics`), the general-lab-default calendar sync (`lib/general-lab-sync.ts`), and the station-instructor calendar push (`/api/lab-management/station-instructors`, 2026-09-15). NOT yet checked by the single lab-day fetch (`/api/lab-management/lab-days/[id]`), grading-context, or timer-display routes (ID/token-scoped, not reachable via a filtered list today) or by the in-app unified calendar (`/api/calendar/unified`, which currently relies on a section-number heuristic that happens to also exclude archived section-1 monoliths) — see BUG-7 in the Bug & Fix Log. |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`lab_days_created_by_fkey`)
- `source_template_id` -> `lab_day_templates.id` (`lab_days_source_template_id_fkey`)
- `cohort_id` -> `cohorts.id` (`lab_days_cohort_id_fkey`)
- `assigned_timer_id` -> `timer_display_tokens.id` (`lab_days_assigned_timer_id_fkey`)

**Unique Constraints:**
- `lab_days_checkin_token_key`: (checkin_token)
- `lab_days_date_cohort_section_key`: (date, cohort_id, section_number) — replaced the old (date, cohort_id) unique on 2026-06-17 to allow multiple lab sections per cohort per date

**Check Constraints:**
- `lab_days_lab_mode_check`: `((lab_mode = ANY (ARRAY['group_rotations'::text, 'individual_testing'::text])))`
- `lab_days_priority_flag_check`: `((priority_flag = ANY (ARRAY['normal'::text, 'high'::text, 'critical'::text])))`
- `lab_days_cert_course_check`: `(((cert_course IS NULL) OR (cert_course = ANY (ARRAY['acls'::text, 'pals'::text]))))`

**Indexes:**
- `idx_lab_days_archived`: `CREATE INDEX idx_lab_days_archived ON public.lab_days USING btree (is_archived) WHERE (is_archived = true)`
- `idx_lab_days_assigned_timer`: `CREATE INDEX idx_lab_days_assigned_timer ON public.lab_days USING btree (assigned_timer_id)`
- `idx_lab_days_checkin_token`: `CREATE UNIQUE INDEX idx_lab_days_checkin_token ON public.lab_days USING btree (checkin_token) WHERE (checkin_token IS NOT NULL)`
- `idx_lab_days_cohort`: `CREATE INDEX idx_lab_days_cohort ON public.lab_days USING btree (cohort_id)`
- `idx_lab_days_cohort_date`: `CREATE INDEX idx_lab_days_cohort_date ON public.lab_days USING btree (cohort_id, date)`
- `idx_lab_days_cohort_id`: `CREATE INDEX idx_lab_days_cohort_id ON public.lab_days USING btree (cohort_id)`
- `idx_lab_days_date`: `CREATE INDEX idx_lab_days_date ON public.lab_days USING btree (date)`
- `idx_lab_days_date_cohort`: `CREATE INDEX idx_lab_days_date_cohort ON public.lab_days USING btree (date, cohort_id)`
- `idx_lab_days_needs_coverage`: `CREATE INDEX idx_lab_days_needs_coverage ON public.lab_days USING btree (needs_coverage) WHERE (needs_coverage = true)`
- `idx_lab_days_semester`: `CREATE INDEX idx_lab_days_semester ON public.lab_days USING btree (semester)`
- `idx_lab_days_source_template`: `CREATE INDEX idx_lab_days_source_template ON public.lab_days USING btree (source_template_id) WHERE (source_template_id IS NOT NULL)`
- `lab_days_checkin_token_key`: `CREATE UNIQUE INDEX lab_days_checkin_token_key ON public.lab_days USING btree (checkin_token)`
- `lab_days_date_cohort_id_key`: `CREATE UNIQUE INDEX lab_days_date_cohort_id_key ON public.lab_days USING btree (date, cohort_id)`

**RLS Policies:**
- `Allow all for lab_days` (ALL, permissive, roles: {public})

#### `lab_stations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| lab_day_id | uuid | NO |  |  |
| station_number | integer | NO |  |  |
| scenario_id | uuid | YES |  |  |
| skill_name | text | YES |  |  |
| custom_title | text | YES |  |  |
| station_details | text | YES |  |  |
| instructor_id | uuid | YES |  |  |
| additional_instructor_id | uuid | YES |  |  |
| location | text | YES |  |  |
| equipment_needed | text | YES |  |  |
| documentation_required | boolean | YES | false |  |
| platinum_required | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| instructor_name | text | YES |  |  |
| instructor_email | text | YES |  |  |
| room | text | YES |  |  |
| room_id | uuid | YES |  | FK -> pmi_rooms.id (canonical location; `room` text kept for legacy/unmapped values) |
| rotation_minutes | integer | YES | 30 |  |
| num_rotations | integer | YES | 4 |  |
| station_type | text | YES | 'scenario'::text |  |
| notes | text | YES |  |  |
| skill_sheet_url | text | YES |  |  |
| instructions_url | text | YES |  |  |
| station_notes | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| drill_ids | uuid[] | YES | '{}'::uuid[] | FK-ish array -> skill_drills.id (not a DB-enforced FK, app-managed). Corrected from text[] 2026-09-04 — live DB is uuid[], doc previously said text[] (Schema-First Rule). |
| skill_sheet_id | uuid | YES |  | FK -> skill_sheets.id |
| is_retake_station | boolean | YES | false |  |
| debrief_minutes | integer | YES |  | Per-station debrief phase preset (migration `20260716_lab_stations_debrief_minutes.sql`); read by LabTimer.tsx as the default `debrief_seconds` when initializing a fresh timer for the lab day, falling back to the runtime 300s (5 min) default when unset |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`lab_stations_scenario_id_fkey`)
- `instructor_id` -> `lab_users.id` (`lab_stations_instructor_id_fkey`)
- `additional_instructor_id` -> `lab_users.id` (`lab_stations_additional_instructor_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`lab_stations_lab_day_id_fkey`)

**Indexes:**
- `idx_lab_stations_instructor`: `CREATE INDEX idx_lab_stations_instructor ON public.lab_stations USING btree (instructor_email)`
- `idx_lab_stations_lab_day`: `CREATE INDEX idx_lab_stations_lab_day ON public.lab_stations USING btree (lab_day_id)`
- `idx_lab_stations_lab_day_id`: `CREATE INDEX idx_lab_stations_lab_day_id ON public.lab_stations USING btree (lab_day_id)`
- `idx_lab_stations_metadata`: `CREATE INDEX idx_lab_stations_metadata ON public.lab_stations USING gin (metadata)`

**RLS Policies:**
- `Allow all for lab_stations` (ALL, permissive, roles: {public})

#### `lab_day_roles`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | YES |  |  |
| instructor_id | uuid | YES |  |  |
| role | text | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| other_name | text | YES |  | Free-text name for an "Other" attendee (instructor_id NULL, no calendar event). Added 2026-10-21. |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_roles_lab_day_id_fkey`)
- `instructor_id` -> `lab_users.id` (`lab_day_roles_instructor_id_fkey`)

**Unique Constraints:**
- `lab_day_roles_lab_day_id_instructor_id_role_key`: (role, instructor_id, lab_day_id)

**Check Constraints:**
- `lab_day_roles_role_check`: `((role = ANY (ARRAY['lab_lead'::text, 'roamer'::text, 'observer'::text, 'coordinator'::text, 'attending'::text])))`

**Indexes:**
- `idx_lab_day_roles_instructor`: `CREATE INDEX idx_lab_day_roles_instructor ON public.lab_day_roles USING btree (instructor_id)`
- `idx_lab_day_roles_lab`: `CREATE INDEX idx_lab_day_roles_lab ON public.lab_day_roles USING btree (lab_day_id)`
- `lab_day_roles_lab_day_id_instructor_id_role_key`: `CREATE UNIQUE INDEX lab_day_roles_lab_day_id_instructor_id_role_key ON public.lab_day_roles USING btree (lab_day_id, instructor_id, role)`

**RLS Policies:**
- `Authenticated users can manage lab day roles` (ALL, permissive, roles: {public})
- `lab_day_roles_delete_policy` (DELETE, permissive, roles: {public})
- `lab_day_roles_insert_policy` (INSERT, permissive, roles: {public})
- `lab_day_roles_select_policy` (SELECT, permissive, roles: {public})
- `lab_day_roles_update_policy` (UPDATE, permissive, roles: {public})

#### `scenarios`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| title | text | NO |  |  |
| applicable_programs | text[] | YES | ARRAY['EMT'::text, 'AEMT'::text, 'Paramedic'::text] |  |
| category | text | NO |  |  |
| subcategory | text | YES |  |  |
| difficulty | text | YES | 'intermediate'::text |  |
| dispatch_time | text | YES |  |  |
| dispatch_location | text | YES |  |  |
| chief_complaint | text | YES |  |  |
| dispatch_notes | text | YES |  |  |
| patient_name | text | YES |  |  |
| patient_age | integer | YES |  |  |
| patient_sex | text | YES |  |  |
| patient_weight | text | YES |  |  |
| medical_history | text[] | YES |  |  |
| medications | text[] | YES |  |  |
| allergies | text | YES |  |  |
| general_impression | text | YES |  |  |
| environment_notes | text | YES |  |  |
| assessment_x | text | YES |  |  |
| assessment_a | text | YES |  |  |
| assessment_b | text | YES |  |  |
| assessment_c | text | YES |  |  |
| assessment_d | text | YES |  |  |
| assessment_e | text | YES |  |  |
| assessment_x_action | text | YES |  | v2 expected learner action for X (migration `20260929_scenario_v2_assessment_actions.sql`) |
| assessment_a_action | text | YES |  | v2 expected learner action for A (migration `20260929_scenario_v2_assessment_actions.sql`) |
| assessment_b_action | text | YES |  | v2 expected learner action for B (migration `20260929_scenario_v2_assessment_actions.sql`) |
| assessment_c_action | text | YES |  | v2 expected learner action for C (migration `20260929_scenario_v2_assessment_actions.sql`) |
| assessment_d_action | text | YES |  | v2 expected learner action for D (migration `20260929_scenario_v2_assessment_actions.sql`) |
| assessment_e_action | text | YES |  | v2 expected learner action for E (migration `20260929_scenario_v2_assessment_actions.sql`) |
| avpu | text | YES |  |  |
| initial_vitals | jsonb | YES |  | Vitals: { bp, pulse, hr, resp, rr, spo2, etco2, temp, glucose, blood_glucose, gcs, gcs_total, gcs_e, gcs_v, gcs_m, pupils, skin, loc, pain, ekg_rhythm, twelve_lead_notes, lung_sounds, lung_notes, jvd, edema, capillary_refill, pulse_quality, notes, other_findings[] } |
| sample_history | jsonb | YES |  | SAMPLE: { signs_symptoms, allergies, medications, past_history, last_oral_intake, events } |
| opqrst | jsonb | YES |  | OPQRST: { onset, provocation, quality, radiation, severity, time } |
| phases | jsonb | YES |  | ScenarioPhase[]: { phase_number, title, trigger?, description, vitals?, patient_response?, expected_actions?, duration_minutes? } |
| learning_objectives | text[] | YES |  |  |
| critical_actions | text[] | YES |  |  |
| debrief_points | text[] | YES |  |  |
| instructor_notes | text | YES |  |  |
| equipment_needed | text[] | YES |  |  |
| medications_to_administer | text[] | YES |  |  |
| estimated_duration | integer | YES |  |  |
| documentation_required | boolean | YES | false |  |
| platinum_required | boolean | YES | false |  |
| created_by | uuid | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| patient_presentation | text | YES |  |  |
| history | text | YES |  |  |
| vitals | jsonb | YES |  |  |
| expected_interventions | text[] | YES |  |  |
| gcs | text | YES |  |  |
| pupils | text | YES |  |  |
| secondary_survey | jsonb | YES |  |  |
| ekg_findings | jsonb | YES |  |  |
| legacy_data | jsonb | YES |  |  |
| ai_generated_fields | text[] | YES | '{}'::text[] |  |
| content_review_status | text | YES | 'approved'::text |  |
| dispatch_info | text | YES |  |  |
| preferred_manikin | text | YES |  |  |
| grading_model | text | YES |  |  |
| case_code | text | YES |  |  |
| cert_course | text | YES |  |  |
| cert_tier | text | YES |  |  |
| scenario_scope | text | YES |  |  |
| legacy_code_2020 | text | YES |  | old 2020 case_code, retained for traceability after the 2025 renumber (e.g. CASE_67 legacy_code_2020=CASE_48) |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`scenarios_created_by_fkey`)

**Check Constraints:**
- `scenarios_content_review_status_check`: `((content_review_status = ANY (ARRAY['approved'::text, 'pending_review'::text, 'rejected'::text])))`
- `scenarios_difficulty_check`: `((difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text])))`
- `scenarios_preferred_manikin_check`: `(((preferred_manikin IS NULL) OR (preferred_manikin = ANY (ARRAY['simmom'::text, 'simnewb'::text, 'standard_manikin'::text, 'task_trainer'::text, 'none_specified'::text]))))`
- `scenarios_cert_course_check`: `(((cert_course IS NULL) OR (cert_course = ANY (ARRAY['acls'::text, 'pals'::text]))))`
- `scenarios_cert_tier_check`: `(((cert_tier IS NULL) OR (cert_tier = ANY (ARRAY['skill'::text, 'learning_station'::text, 'scenario_practice'::text, 'scenario_testing'::text]))))`
- `scenarios_grading_model_check`: `(((grading_model IS NULL) OR (grading_model = ANY (ARRAY['scenario_assessment_0_4'::text, 'adv_cert_checklist'::text]))))`
- `scenarios_scenario_scope_check`: `(((scenario_scope IS NULL) OR (scenario_scope = ANY (ARRAY['full'::text, 'skill_focused_mini'::text]))))`

**Indexes:**
- `idx_scenarios_active`: `CREATE INDEX idx_scenarios_active ON public.scenarios USING btree (is_active) WHERE (is_active = true)`
- `idx_scenarios_active_category`: `CREATE INDEX idx_scenarios_active_category ON public.scenarios USING btree (category, difficulty) WHERE (is_active = true)`
- `idx_scenarios_category`: `CREATE INDEX idx_scenarios_category ON public.scenarios USING btree (category)`
- `idx_scenarios_difficulty`: `CREATE INDEX idx_scenarios_difficulty ON public.scenarios USING btree (difficulty)`
- `idx_scenarios_ekg`: `CREATE INDEX idx_scenarios_ekg ON public.scenarios USING gin (ekg_findings) WHERE ((ekg_findings IS NOT NULL) AND (ekg_findings <> '{}'::jsonb))`
- `idx_scenarios_equipment_needed`: `CREATE INDEX idx_scenarios_equipment_needed ON public.scenarios USING gin (equipment_needed) WHERE ((equipment_needed IS NOT NULL) AND (array_length(equipment_needed, 1) > 0))`
- `idx_scenarios_programs`: `CREATE INDEX idx_scenarios_programs ON public.scenarios USING gin (applicable_programs)`
- `idx_scenarios_review_status`: `CREATE INDEX idx_scenarios_review_status ON public.scenarios USING btree (content_review_status)`

**RLS Policies:**
- `Allow all for scenarios` (ALL, permissive, roles: {public})

#### `scenario_assessments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| lab_station_id | uuid | NO |  |  |
| lab_day_id | uuid | NO |  |  |
| cohort_id | uuid | NO |  |  |
| rotation_number | integer | YES |  |  |
| assessment_score | integer | YES |  |  |
| treatment_score | integer | YES |  |  |
| communication_score | integer | YES |  |  |
| team_lead_id | uuid | YES |  |  |
| team_lead_issues | text | YES |  |  |
| skills_performed | text[] | YES |  |  |
| comments | text | YES |  |  |
| graded_by | uuid | YES |  |  |
| assessed_at | timestamptz | YES | now() |  |
| created_at | timestamptz | YES | now() |  |
| lab_group_id | uuid | YES |  |  |
| station_id | uuid | YES |  |  |
| criteria_ratings | jsonb | YES | '[]'::jsonb |  |
| critical_actions_completed | jsonb | YES | '{}'::jsonb |  |
| satisfactory_count | integer | YES | 0 |  |
| phase1_pass | boolean | YES | false |  |
| phase2_pass | boolean | YES | false |  |
| overall_comments | text | YES |  |  |
| issue_level | text | YES | 'none'::text |  |
| flag_categories | text[] | YES |  |  |
| flagged_for_review | boolean | YES | false |  |
| flag_resolved | boolean | YES | false |  |
| flag_resolution_notes | text | YES |  |  |
| flag_resolved_by | uuid | YES |  |  |
| flag_resolved_at | timestamptz | YES |  |  |
| overall_score | integer | YES |  |  |
| email_status | text | YES | 'pending'::text |  |
| status | text | YES | 'complete'::text |  |
| scenario_notes | text | YES |  |  |
| instructor_notes | text | YES |  | Instructor-only; never returned by student endpoints (migration `20261026_scenario_assessments_instructor_notes.sql`, applied; 3178 rows, all NULL at apply) |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`scenario_assessments_cohort_id_fkey`)
- `lab_group_id` -> `lab_groups.id` (`scenario_assessments_lab_group_id_fkey`)
- `team_lead_id` -> `students.id` (`scenario_assessments_team_lead_id_fkey`)
- `lab_station_id` -> `lab_stations.id` (`scenario_assessments_lab_station_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`scenario_assessments_lab_day_id_fkey`)
- `station_id` -> `lab_stations.id` (`scenario_assessments_station_id_fkey`)
- `graded_by` -> `lab_users.id` (`scenario_assessments_graded_by_fkey`)

**Check Constraints:**
- `scenario_assessments_communication_score_check`: `(((communication_score >= 0) AND (communication_score <= 4)))`
- `scenario_assessments_treatment_score_check`: `(((treatment_score >= 0) AND (treatment_score <= 4)))`
- `scenario_assessments_assessment_score_check`: `(((assessment_score >= 0) AND (assessment_score <= 4)))`
- `scenario_assessments_email_status_check`: `((email_status = ANY (ARRAY['pending'::text, 'sent'::text, 'do_not_send'::text, 'queued'::text])))`
- `scenario_assessments_status_check`: `((status = ANY (ARRAY['in_progress'::text, 'complete'::text])))`

**Indexes:**
- `idx_scenario_assessments_cohort`: `CREATE INDEX idx_scenario_assessments_cohort ON public.scenario_assessments USING btree (cohort_id)`
- `idx_scenario_assessments_date`: `CREATE INDEX idx_scenario_assessments_date ON public.scenario_assessments USING btree (created_at)`
- `idx_scenario_assessments_flagged`: `CREATE INDEX idx_scenario_assessments_flagged ON public.scenario_assessments USING btree (flagged_for_review) WHERE (flagged_for_review = true)`
- `idx_scenario_assessments_group`: `CREATE INDEX idx_scenario_assessments_group ON public.scenario_assessments USING btree (lab_group_id)`
- `idx_scenario_assessments_issue_level`: `CREATE INDEX idx_scenario_assessments_issue_level ON public.scenario_assessments USING btree (issue_level) WHERE (issue_level <> 'none'::text)`
- `idx_scenario_assessments_lab_day`: `CREATE INDEX idx_scenario_assessments_lab_day ON public.scenario_assessments USING btree (lab_day_id)`
- `idx_scenario_assessments_station`: `CREATE INDEX idx_scenario_assessments_station ON public.scenario_assessments USING btree (lab_station_id)`
- `idx_scenario_assessments_team_lead`: `CREATE INDEX idx_scenario_assessments_team_lead ON public.scenario_assessments USING btree (team_lead_id)`

**RLS Policies:**
- `Allow all for scenario_assessments` (ALL, permissive, roles: {public})
- `Allow insert for authenticated` (INSERT, permissive, roles: {authenticated})

#### `skill_assessments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| lab_station_id | uuid | NO |  |  |
| lab_day_id | uuid | NO |  |  |
| skill_name | text | NO |  |  |
| student_id | uuid | NO |  |  |
| cohort_id | uuid | NO |  |  |
| preparation_safety | integer | YES |  |  |
| technical_performance | integer | YES |  |  |
| critical_thinking | integer | YES |  |  |
| time_management | integer | YES |  |  |
| overall_competency | integer | YES |  |  |
| narrative_feedback | text | YES |  |  |
| graded_by | uuid | YES |  |  |
| assessed_at | timestamptz | YES | now() |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`skill_assessments_cohort_id_fkey`)
- `lab_station_id` -> `lab_stations.id` (`skill_assessments_lab_station_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`skill_assessments_lab_day_id_fkey`)
- `student_id` -> `students.id` (`skill_assessments_student_id_fkey`)
- `graded_by` -> `lab_users.id` (`skill_assessments_graded_by_fkey`)

**Check Constraints:**
- `skill_assessments_overall_competency_check`: `(((overall_competency >= 1) AND (overall_competency <= 5)))`
- `skill_assessments_critical_thinking_check`: `(((critical_thinking >= 1) AND (critical_thinking <= 5)))`
- `skill_assessments_technical_performance_check`: `(((technical_performance >= 1) AND (technical_performance <= 5)))`
- `skill_assessments_preparation_safety_check`: `(((preparation_safety >= 1) AND (preparation_safety <= 5)))`
- `skill_assessments_time_management_check`: `(((time_management >= 1) AND (time_management <= 5)))`

**Indexes:**
- `idx_skill_assessments_station`: `CREATE INDEX idx_skill_assessments_station ON public.skill_assessments USING btree (lab_station_id)`
- `idx_skill_assessments_student`: `CREATE INDEX idx_skill_assessments_student ON public.skill_assessments USING btree (student_id)`

**RLS Policies:**
- `Allow all for skill_assessments` (ALL, permissive, roles: {public})

#### `assessment_rubrics`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| rating_scale | text | YES | 'numeric_5'::text |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `assessment_rubrics_rating_scale_check`: `((rating_scale = ANY (ARRAY['numeric_5'::text, 'pass_fail'::text, 'qualitative_4'::text])))`

#### `canonical_skills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| canonical_name | text | NO |  |  |
| skill_category | text | NO |  |  |
| programs | text[] | NO |  |  |
| scope_notes | text | YES |  |  |
| paramedic_only | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `canonical_skills_canonical_name_key`: (canonical_name)

**Check Constraints:**
- `canonical_skills_skill_category_check`: `((skill_category = ANY (ARRAY['airway'::text, 'vascular_access'::text, 'medication'::text, 'assessment'::text, 'cardiac'::text, 'trauma'::text, 'immobilization'::text, 'obstetrics'::text, 'pediatric'::text, 'movement'::text])))`

**Indexes:**
- `canonical_skills_canonical_name_key`: `CREATE UNIQUE INDEX canonical_skills_canonical_name_key ON public.canonical_skills USING btree (canonical_name)`

**RLS Policies:**
- `Authenticated users can view canonical_skills` (SELECT, permissive, roles: {public})
- `Service role can do anything on canonical_skills` (ALL, permissive, roles: {public})

#### `custom_skills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| station_id | uuid | NO |  |  |
| name | text | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (`custom_skills_station_id_fkey`)

**Indexes:**
- `idx_custom_skills_station`: `CREATE INDEX idx_custom_skills_station ON public.custom_skills USING btree (station_id)`

**RLS Policies:**
- `Allow all access to custom_skills` (ALL, permissive, roles: {public})
- `Allow all for custom_skills` (ALL, permissive, roles: {public})

#### `lab_checklist_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| station_type | text | NO |  |  |
| items | jsonb | NO | '[]'::jsonb |  |
| is_default | boolean | YES | false |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_checklist_templates_default`: `CREATE INDEX idx_checklist_templates_default ON public.lab_checklist_templates USING btree (station_type, is_default) WHERE (is_default = true)`
- `idx_checklist_templates_station_type`: `CREATE INDEX idx_checklist_templates_station_type ON public.lab_checklist_templates USING btree (station_type)`

**RLS Policies:**
- `Authenticated users can read checklist templates` (SELECT, permissive, roles: {public})
- `Instructors can manage checklist templates` (ALL, permissive, roles: {public})

#### `lab_day_attendance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| status | text | NO |  |  |
| notes | text | YES |  |  |
| recorded_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| marked_by | text | YES |  |  |
| cert_level | text | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_attendance_lab_day_id_fkey`)
- `student_id` -> `students.id` (`lab_day_attendance_student_id_fkey`)

**Unique Constraints:**
- `lab_day_attendance_lab_day_id_student_id_key`: (student_id, lab_day_id)

**Check Constraints:**
- `lab_day_attendance_status_check`: `((status = ANY (ARRAY['present'::text, 'absent'::text, 'excused'::text, 'late'::text])))`
- `lab_day_attendance_cert_level_check`: `((cert_level = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text])))`

**Indexes:**
- `idx_attendance_lab_day`: `CREATE INDEX idx_attendance_lab_day ON public.lab_day_attendance USING btree (lab_day_id)`
- `idx_attendance_student`: `CREATE INDEX idx_attendance_student ON public.lab_day_attendance USING btree (student_id)`
- `idx_lab_day_attendance_lab_day`: `CREATE INDEX idx_lab_day_attendance_lab_day ON public.lab_day_attendance USING btree (lab_day_id)`
- `idx_lab_day_attendance_status`: `CREATE INDEX idx_lab_day_attendance_status ON public.lab_day_attendance USING btree (status)`
- `idx_lab_day_attendance_student`: `CREATE INDEX idx_lab_day_attendance_student ON public.lab_day_attendance USING btree (student_id)`
- `lab_day_attendance_lab_day_id_student_id_key`: `CREATE UNIQUE INDEX lab_day_attendance_lab_day_id_student_id_key ON public.lab_day_attendance USING btree (lab_day_id, student_id)`

**RLS Policies:**
- `Instructors can manage attendance` (ALL, permissive, roles: {public})

#### `lab_day_checklist_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| title | text | NO |  |  |
| is_completed | boolean | YES | false |  |
| completed_by | uuid | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| is_auto_generated | boolean | YES | false |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `completed_by` -> `lab_users.id` (`lab_day_checklist_items_completed_by_fkey`)
- `lab_day_id` -> `lab_days.id` (`lab_day_checklist_items_lab_day_id_fkey`)

**Indexes:**
- `idx_checklist_lab_day`: `CREATE INDEX idx_checklist_lab_day ON public.lab_day_checklist_items USING btree (lab_day_id)`

**RLS Policies:**
- `Authenticated users can manage checklists` (ALL, permissive, roles: {public})

#### `lab_day_checklists`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| item_text | text | NO |  |  |
| is_completed | boolean | YES | false |  |
| completed_by | text | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_checklists_lab_day_id_fkey`)

**Indexes:**
- `idx_lab_day_checklists_lab_day`: `CREATE INDEX idx_lab_day_checklists_lab_day ON public.lab_day_checklists USING btree (lab_day_id)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {public})

#### `lab_day_costs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| category | text | NO |  |  |
| description | text | NO |  |  |
| amount | numeric | NO |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_costs_lab_day_id_fkey`)

**Check Constraints:**
- `lab_day_costs_category_check`: `((category = ANY (ARRAY['equipment'::text, 'consumables'::text, 'instructor_pay'::text, 'external'::text, 'other'::text])))`

**Indexes:**
- `idx_lab_day_costs_lab_day`: `CREATE INDEX idx_lab_day_costs_lab_day ON public.lab_day_costs USING btree (lab_day_id)`

#### `lab_day_debriefs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| content | text | YES |  |  |
| author | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| instructor_email | text | YES |  |  |
| went_well | text | YES |  |  |
| to_improve | text | YES |  |  |
| student_concerns | text | YES |  |  |
| equipment_issues | text | YES |  |  |
| rating | smallint | YES |  |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_debriefs_lab_day_id_fkey`)

**Check Constraints:**
- `lab_day_debriefs_rating_check`: `(((rating IS NULL) OR ((rating >= 1) AND (rating <= 5))))`

**Indexes:**
- `idx_lab_day_debriefs_lab_day`: `CREATE INDEX idx_lab_day_debriefs_lab_day ON public.lab_day_debriefs USING btree (lab_day_id)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {public})

#### `lab_day_equipment`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| name | text | NO |  |  |
| quantity | integer | YES | 1 |  |
| status | text | YES | 'needed'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| checked_out_by | text | YES |  |  |
| checked_out_at | timestamptz | YES |  |  |
| returned_by | text | YES |  |  |
| returned_at | timestamptz | YES |  |  |
| condition_notes | text | YES |  |  |
| checked_out_by_name | text | YES |  |  |
| updated_at | timestamp with time zone | YES |  |  |
| station_id | uuid | YES |  | FK -> lab_stations.id |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_equipment_lab_day_id_fkey`)

**Indexes:**
- `idx_lab_day_equipment_lab_day`: `CREATE INDEX idx_lab_day_equipment_lab_day ON public.lab_day_equipment USING btree (lab_day_id)`
- `idx_lab_day_equipment_status`: `CREATE INDEX idx_lab_day_equipment_status ON public.lab_day_equipment USING btree (status)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {public})
- `Service role has full access to lab_day_equipment` (ALL, permissive, roles: {public})

#### `lab_day_signups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| status | text | YES | 'registered'::text |  |
| registered_at | timestamptz | YES | now() |  |
| cancelled_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_day_signups_lab_day_id_fkey`)
- `student_id` -> `students.id` (`lab_day_signups_student_id_fkey`)

**Unique Constraints:**
- `lab_day_signups_lab_day_id_student_id_key`: (student_id, lab_day_id)

**Check Constraints:**
- `lab_day_signups_status_check`: `((status = ANY (ARRAY['registered'::text, 'waitlisted'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_lab_day_signups_lab`: `CREATE INDEX idx_lab_day_signups_lab ON public.lab_day_signups USING btree (lab_day_id)`
- `idx_lab_day_signups_student`: `CREATE INDEX idx_lab_day_signups_student ON public.lab_day_signups USING btree (student_id)`
- `lab_day_signups_lab_day_id_student_id_key`: `CREATE UNIQUE INDEX lab_day_signups_lab_day_id_student_id_key ON public.lab_day_signups USING btree (lab_day_id, student_id)`

#### `lab_day_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| template_data | jsonb | NO |  |  |
| is_shared | boolean | YES | false |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| category | text | YES | 'other'::text |  |
| program | text | YES |  |  |
| semester | integer | YES |  |  |
| week_number | integer | YES |  |  |
| day_number | integer | YES |  |  |
| instructor_count | integer | YES |  |  |
| is_anchor | boolean | YES | false |  |
| anchor_type | text | YES |  |  |
| requires_review | boolean | YES | false |  |
| review_notes | text | YES |  |  |
| updated_by | text | YES |  |  |
| cert_course | text | YES |  | AHA-generic course template tag (`acls`\|`pals`); set only on templates meant for the AHA course generator (migration `20260713_aha_generic_course_templates.sql`) |
| section_number | integer | YES |  | One template row per (day_number, section_number) for multi-section AHA course days; NULL treated as section 1 by the generator (mirrors `lab_days.section_number` NOT NULL DEFAULT 1) |
| section_label | text | YES |  | Optional display label for the section, copied onto the generated `lab_days.section_label` |
| is_adv_cert_testing | boolean | NO | false | Copied onto the generated `lab_days.is_adv_cert_testing` |
| lab_mode | text | YES |  | Copied onto the generated `lab_days.lab_mode` (e.g. `group_rotations`\|`individual_testing`) |
| start_time | time | YES |  | Section start; copied onto generated `lab_days.start_time` (migration `20261029_pals_template_section_times.sql`; seeded for the 5 PALS section templates only) |
| end_time | time | YES |  | Section end; copied onto `lab_days.end_time` |
| rotation_minutes | integer | YES |  | Copied onto `lab_days.rotation_duration` and each generated `lab_stations.rotation_minutes` |
| num_rotations | integer | YES |  | Copied onto `lab_days.num_rotations` and each generated `lab_stations.num_rotations` |
| debrief_minutes | integer | YES |  | Copied onto each generated `lab_stations.debrief_minutes` (NULL = single segment) |

**Check Constraints:**
- `lab_day_templates_category_check`: `((category = ANY (ARRAY['orientation'::text, 'skills_lab'::text, 'scenario_lab'::text, 'assessment'::text, 'capstone'::text, 'certification'::text, 'mixed'::text, 'field_trip'::text, 'other'::text])))`
- `lab_day_templates_cert_course_check`: `(cert_course IS NULL OR cert_course IN ('acls', 'pals'))`

**Indexes:**
- `idx_lab_day_templates_anchor`: `CREATE INDEX idx_lab_day_templates_anchor ON public.lab_day_templates USING btree (is_anchor) WHERE (is_anchor = true)`
- `idx_lab_day_templates_category`: `CREATE INDEX idx_lab_day_templates_category ON public.lab_day_templates USING btree (category)`
- `idx_lab_day_templates_cert_course`: `CREATE INDEX idx_lab_day_templates_cert_course ON public.lab_day_templates USING btree (cert_course) WHERE (cert_course IS NOT NULL)`
- `idx_lab_day_templates_created_by`: `CREATE INDEX idx_lab_day_templates_created_by ON public.lab_day_templates USING btree (created_by)`
- `idx_lab_day_templates_day`: `CREATE INDEX idx_lab_day_templates_day ON public.lab_day_templates USING btree (day_number)`
- `idx_lab_day_templates_review`: `CREATE INDEX idx_lab_day_templates_review ON public.lab_day_templates USING btree (requires_review) WHERE (requires_review = true)`
- `idx_lab_day_templates_shared`: `CREATE INDEX idx_lab_day_templates_shared ON public.lab_day_templates USING btree (is_shared) WHERE (is_shared = true)`
- `idx_lab_day_templates_updated_at`: `CREATE INDEX idx_lab_day_templates_updated_at ON public.lab_day_templates USING btree (updated_at DESC)`

**AHA course generator (Checkpoint A):** `lib/aha-course-generator.ts` + `POST /api/admin/aha-courses/generate` expand a cohort's ACLS/PALS course from `lab_day_templates` rows tagged `category='certification'` + `cert_course` into that cohort's own `lab_days`/`lab_stations` (setting `source_template_id`). Additive only — an existing `lab_days` row at the same `(cohort_id, date, section_number)` is reported as skipped and never updated. UI at `/admin/aha-courses`.

**ACLS certification template (Phase 2 of AHA HUB + ACLS REPEATABLE, 2026-07-13):** 7 new `category='certification', cert_course='acls'` rows seeded directly (data-only, no migration — `created_by='claude-code-task-handoff-queue:aha-hub-acls-repeatable-phase2'`), mirroring G14's live ACLS structure (cohort `8577fdc3-...`) read-only, without modifying any of G14's own `lab_days`/`lab_stations`: Day 1 §2 "Learning — Cardiac Arrest" (4 scenario stations), §3 "Pre-Arrest (Combined)" (4 scenario), §4 "BLS" (2 skills), §5 "Airway" (1 skills); Day 2 §2 "Megacode Practice — Set 1" (4 scenario), §3 "Megacode Testing" (`is_adv_cert_testing=true`, `lab_mode='individual_testing'`, 4 unlinked scenario-slot stations), §4 "Megacode Practice — Set 2" (4 scenario). G14's Day-1 §1 and Day-2's already-`[ARCHIVED]` §1 were deliberately excluded — §1 on Day 1 (unlabeled, still linked via `source_template_id` to the original pre-migration `lab_day_templates` stub `b0b27a24-...`) reads as the same kind of pre-"sections" leftover that Day 2's §1 was already explicitly archived for, just never archived itself; flagged for Ben, not touched. The 2 original `category='certification'` stub rows (`b0b27a24-...` Day 1, `3b12db4b-...` Day 2, both still `cert_course=NULL`) are left as-is (orphaned, unused by the new template) rather than repurposed, since both already carry a `source_template_id` link into that same stale/archived G14 data. **Data-quality finding surfaced, not fixed on G14:** Day-1 §2's live station labels read `CASE_34/36/39/40` but the scenarios actually linked are `CASE_45/48/47/49`, and Day-2 §3's live `MEGACODE_TEST_1..4` labels don't reliably match their linked scenario either — the new template uses the real linked-scenario data (or, for §3, no fixed link at all, since the testing day draws from the pool at grading time) rather than propagating either mismatch. Verified live via read-only `SELECT` before and after writing; G14's own 9 `lab_days` rows confirmed byte-for-byte unchanged post-write. Phase 3 dry-run validated the resulting template resolves to 7 `create` actions (correct station counts) for cohort `856bcf1d-...` (PM 15.0, next real non-G14 cohort) via the generator's exact SQL logic (no `.env.local` in this session to invoke `generateAhaCourseForCohort` directly — verified by replicating its query, not by running the TS function; flagged for a follow-up session with real app credentials to do a true end-to-end dry-run through the UI/API).

**PALS certification template — Section A/B/C/D/E (PALS Hub Build Plan Phase 5, 2026-07-15):** migration `20260715_pals_certification_template_seed.sql` seeds 5 new `category='certification', cert_course='pals'` rows (`created_by='claude-code-task-handoff-queue:pals-hub-build-plan-phase5'`) transcribing `docs/pals/PALS_2025_Day_Structure.md` sections 1-4: Day 1 §2 "Section A — Learning Stations" (3 `skills` stations, NOT graded — attestation only), §3 "Section B — Case Scenario Practice" (4 `scenario` stations); Day 2 §2 "Section C" / §3 "Section D" (4 practice stations each); Day 2 §4 "Section E — Case Scenario Testing" (`is_adv_cert_testing=true`, `lab_mode='individual_testing'`, 3 round-slots locked to `PALS_TEST_CASE_07/09/13` — matches G14's live 7/17 testing day exactly). Sections B/C/D stations are deliberately left `scenario_id=NULL` ("case TBD") — the source doc locks WHICH 12 cases make up the practice pool (`pals_scenario_seed.json.program_practice_selection`) but not which 4 run in B vs C vs D; inventing that split would be fabricated scheduling data, so each station's `metadata`/`notes` carries the full locked pool instead and the instructor assigns per station via the normal Edit/Assign UI. Pure additive INSERT — does NOT touch G14's live `lab_days` (`6aec40f8-...` 7/16, `e319dc4b-...` 7/17) or the 2 pre-existing `cert_course='pals'` flat stub templates (`e980c3e6-...` Day 1/12-station, `07501712-...` Day 2/3-station) those G14 days link to via `source_template_id` — both left completely alone. **Flagged for Ben, not resolved:** once this 5-section template is ready to become the live PALS generation path for a future cohort, the 2 old flat stubs need `cert_course` set to `NULL` (mirroring the ACLS precedent above) so `generateAhaCourseForCohort`'s `cert_course='pals'` query picks up only the new template, not both (which would double-create a future cohort's PALS days) — this is a switch-over decision on rows Ben authored directly, not done autonomously here. **Grading-model gap also flagged, not fixed:** `PALS_2025_Day_Structure.md` requires practice (Sections B/C/D) graded formative with a 0-4 team-leader rubric and NO PASS/NR, but `pals_test_attempts.result` is `NOT NULL CHECK (result IN ('PASS','NR'))` with no rubric column, and `/labs/pals/grade` forces every attempt (practice or testing) through the same PASS/NR flow — `pals_test_attempts` has 0 rows in production (low write risk) but fixing this rewrites live grading-page behavior days before G14's actual PALS course (7/16-7/17), so it's escalated to Ben rather than rushed through. Verified live via MCP `execute_sql`/`apply_migration` (no `.env.local` in-repo; also stood up a local `.env.local` — gitignored, removed after use — against the same live Supabase project + a locally-minted NextAuth session for `bhartnell@pmi.edu` to load-test `/labs/pals-hub` end-to-end in a real browser): 5 templates × 18 `lab_template_stations` rows created; G14's 2 `lab_days` rows and their 15 `lab_stations` confirmed byte-for-byte unchanged before/after.

**G15 PALS rebuild + Section A fix + the cert_course switch-over resolved (PALS P4/4, 2026-10-26):** migration `20261026_pals_g15_rebuild.sql` closed the "Flagged for Ben, not resolved" item directly above — this is that switch-over. Split the Section A template's combined "Rhythm Disturbances / Electrical Therapy" `lab_template_stations` row into two (`Rhythm - Synchronized Cardioversion` sort_order 3, `Rhythm - Defibrillation` sort_order 4, both `skills`/20 min/attestation-only) to match Ben's 4-station list; this is a canonical-template fix, so it applies to every future cohort, not just G15. Set `cert_course=NULL` on both flat stub templates (`e980c3e6-...` Day 1, `07501712-...` Day 2) — `generateAhaCourseForCohort`'s `cert_course='pals'` query now selects only the 5 sectioned templates. G15's two existing PALS `lab_days` (6126cdaf-... 2026-11-02, 9245f49b-... 2026-11-03) had 0 `pals_test_attempts`/`student_skill_evaluations`/`student_lab_signups`/`lab_day_attendance` — confirmed safe to replace their stations. Unlike the ACLS regeneration below (archive + 7 new ids), this one KEEPS both existing `lab_days` ids per the card's explicit instruction (the 2 live `pmi_schedule_blocks` calendar rows and `assigned_timer_id`/`checkin_token` key on them) — each kept id becomes its day's first real section in place (`6126cdaf` → Section A, `9245f49b` → Section C, `cert_course` NULL→`'pals'` on the Day 2 row), and only the other 3 sections (Day 1 Section B, Day 2 Section D and E) get new `lab_days` rows. `rotation_minutes` set explicitly (20 for Section A, 25 for B/C/D/E — sim+debrief per Ben's AHA-case timing rule) since the generator path leaves the DB default (30). Section E's 3 round-slot stations keep the template's existing `PALS_TEST_CASE_07/09/13` scenario ids, unchanged. The 2 whole-day calendar blocks' `linked_section_number` moved from `NULL` (old "section 1" convention) to `2`, matching the kept rows' new `section_number` — no `linked_lab_day_id` relinking needed since the ids didn't change. No Demo block (Ben, 2026-10-26: "we normally don't do that during peds") — Section A runs straight into Section B. Backup: `_backup_lab_days_g15_palsregen_20261026`, `_backup_lab_stations_g15_palsregen_20261026`, `_backup_pmi_schedule_blocks_g15_palsregen_20261026`, `_backup_lab_template_stations_g15_palsregen_20261026`. Verified live via MCP `execute_sql` (dry-run in a rolled-back transaction first, twice — once for the `lab_days` shape, once for `lab_stations` content — both matched expectations exactly before the real run).

**G15 ACLS regeneration (Task Handoff Queue "G15's ACLS days were generated from the SUPERSEDED March placeholder template", 2026-09-14):** migration `20260914_g15_acls_regen.sql` fixed G15's (PM 15.0, cohort `856bcf1d-...`) two ACLS `lab_days` (2026-10-05/06), which had been created — before the sectioned generator existed — from the March 2026 flat stub templates (`b0b27a24-...` Day 1 hand-made, `3b12db4b-...` Day 2), not the 2026-07-13 sectioned ones. **Root cause was not the generator** (`generateAhaCourseForCohort` filters `cert_course='acls'`, and both stubs already had `cert_course=NULL`, so it could never select them) — it was that the two stubs stayed named identically to the real course and unflagged, so they remained pickable from the generic per-day "apply template" flow. Archived (not deleted — `is_archived=true` + `[ARCHIVED] ... (superseded)` title/section_label, mirroring G14's own Day-2 §1 stub row, which already carries this exact pattern) the 2 stale G15 rows after confirming live that every `lab_day_id`-keyed table (attempts, attendance, signups, roles, timer state, equipment, debriefs, ratings, calendar events) was empty for both. Inserted G15's real 7 sections (Day 1 §2-5, Day 2 §2-4, 23 `lab_stations`) exactly as `generateAhaCourseForCohort` would. Re-linked the 2 whole-day `pmi_schedule_blocks` calendar rows (previously pointing at the stale section-1 rows) to each day's first real section (`linked_section_number=2`) — the section-aware calendar trigger (`20260617_calendar_link_triggers_section.sql`) could not do this itself, since it only fills a `NULL` `linked_lab_day_id` and matches on an exact `linked_section_number`, and there's no longer a single section representing a whole day; flagged to Ben in case a different section is preferred. **Root-cause fix — renamed 4 orphaned March-era stub templates** (`[SUPERSEDED] ... (use sectioned templates)` + `review_notes` + `requires_review=true`) so they read as superseded in generic pickers: the 2 ACLS ones above, plus (same footgun, still live) the 2 PALS flat stubs (`e980c3e6-...`/`07501712-...`) already flagged 2026-07-15 above — rename only, their `cert_course='pals'` switch-over remains Ben's call and was NOT made here (still double-creates alongside the sectioned PALS templates for a future cohort until he approves nulling it — relevant before G15's own Nov PALS course). Also fixed a real gap in `lib/aha-course-generator.ts` (both `generateAhaCourseForCohort` and `configureExistingCohortDay`) that never selected/copied `lab_template_stations.skill_sheet_id` onto generated `lab_stations` — same class of bug as the `apply` route fix above; no station on the ACLS templates has one set, so this regeneration's actual output is unaffected. Backup: `_backup_lab_days_g15_aclsregen_20260914`, `_backup_lab_stations_g15_aclsregen_20260914`, `_backup_pmi_schedule_blocks_g15_aclsregen_20260914`. Verified live via MCP `execute_sql` (dry-run in a rolled-back transaction first) / `apply_migration` (no `.env.local` in this session); G14's 9 ACLS `lab_days` confirmed byte-for-byte unchanged before/after.

**S3 lab template set applied to G14 (Task Handoff Queue "S3 lab model", 2026-09-04):** migration `20260904_s3_lab_apply_g14.sql` generated G14's 15 Semester-3 `lab_days` (one per week 1-15, dated to match the cohort's 15 already-published, already-re-parented recurring Friday 11:30-13:00 `pmi_schedule_blocks` on `program_schedule_id='86992083-...'`) from the `program='paramedic', semester=3` template set Ben authored directly 2026-03-02 (`created_by='bhartnell@pmi.edu'`) — that template set already existed complete (15 templates, weeks 1-15, `category='skills_lab'`) but had never been applied/generated for any cohort. Also copied each template's `lab_template_stations` (51 rows total) onto the new `lab_days`, linking `station_type='skill_drill'` stations' `drill_ids` to the matching `skill_drills` rows by `metadata.station_id` (or, for the pooled "drill-card-rotation" stations, each `metadata.available_stations[].station_id`) — 2 pool entries (`dynamic-cardiology`, `static-cardiology`) and 1 single-station reference (`megacode-minicode`, Week 8) have no matching `skill_drills` row yet and were correctly left unlinked rather than fabricated. `lab_mode`: only the Week 14 "OSCE Review Board" template was flipped to `lab_mode='individual_testing'` (a single complex scenario + structured oral board, one student at a time — matches the existing ACLS/PALS one-at-a-time testing precedent); the other 14 weeks keep `lab_mode=NULL` (defaults to `group_rotations`), matching their real warmup/briefing/main-content/debrief day structure as authored — the task's framing (short ~5 min individual drop-in stations) doesn't uniformly describe the actual authored content, so `individual_testing` was not blanket-applied; flagged for Ben whether any other specific week should also switch. Finally linked all 15 `pmi_schedule_blocks` rows via `linked_lab_day_id` and set their `title` from the generated `lab_day.title` (explicitly permitted by the task: "derive from the template content"); `instructor_id` was left untouched/NULL (not derivable from the template). Backup: `_backup_pmi_schedule_blocks_s3lab_20260904` snapshots the 15 blocks' pre-migration state. Pure additive INSERT + narrow, PK-scoped UPDATE on previously-NULL columns — no existing G14 data (other-semester `lab_days`, other blocks) touched. Also fixed a real gap in `POST /api/admin/lab-templates/apply/route.ts` (the generic template-application route, used for S1/S2/etc.) that silently dropped `lab_mode`/`is_adv_cert_testing`/`cert_course`/`section_number`/`section_label` when generating `lab_days` from a template — those columns exist on `lab_day_templates` specifically to be "copied onto the generated lab_days" (per this table's own column notes below) but the route never selected or inserted them. Backward-compatible: existing templates have these fields NULL/false already, so behavior for every other program/semester is unchanged; this only unblocks templates (like the S3 Week 14 one) that actually set a non-default value. Applied via Supabase MCP `apply_migration` (no `.env.local` in this session).

**RLS Policies:**
- `templates_delete` (DELETE, permissive, roles: {public})
- `templates_insert` (INSERT, permissive, roles: {public})
- `templates_select` (SELECT, permissive, roles: {public})
- `templates_update` (UPDATE, permissive, roles: {public})

#### `lab_equipment_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| name | text | NO |  |  |
| quantity | integer | YES | 1 |  |
| status | text | NO | 'checked_out'::text |  |
| station_id | uuid | YES |  |  |
| notes | text | YES |  |  |
| checked_out_by | uuid | YES |  |  |
| returned_by | uuid | YES |  |  |
| returned_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (`lab_equipment_items_station_id_fkey`)
- `checked_out_by` -> `lab_users.id` (`lab_equipment_items_checked_out_by_fkey`)
- `returned_by` -> `lab_users.id` (`lab_equipment_items_returned_by_fkey`)
- `lab_day_id` -> `lab_days.id` (`lab_equipment_items_lab_day_id_fkey`)

**Check Constraints:**
- `lab_equipment_items_status_check`: `((status = ANY (ARRAY['checked_out'::text, 'returned'::text, 'damaged'::text, 'missing'::text])))`

**Indexes:**
- `idx_equipment_lab_day`: `CREATE INDEX idx_equipment_lab_day ON public.lab_equipment_items USING btree (lab_day_id)`
- `idx_equipment_status`: `CREATE INDEX idx_equipment_status ON public.lab_equipment_items USING btree (status)`

**RLS Policies:**
- `Authenticated users manage equipment` (ALL, permissive, roles: {public})

#### `lab_equipment_tracking`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| station_id | uuid | YES |  |  |
| item_name | text | NO |  |  |
| quantity | integer | YES | 1 |  |
| status | text | YES | 'checked_out'::text |  |
| notes | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (`lab_equipment_tracking_station_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`lab_equipment_tracking_lab_day_id_fkey`)

**Check Constraints:**
- `lab_equipment_tracking_status_check`: `((status = ANY (ARRAY['checked_out'::text, 'returned'::text, 'damaged'::text, 'missing'::text])))`

**Indexes:**
- `idx_lab_equipment_tracking_lab_day`: `CREATE INDEX idx_lab_equipment_tracking_lab_day ON public.lab_equipment_tracking USING btree (lab_day_id)`

#### `lab_group_assignment_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| group_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| action | text | YES |  |  |
| from_group_id | uuid | YES |  |  |
| to_group_id | uuid | YES |  |  |
| changed_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`lab_group_assignment_history_student_id_fkey`)
- `group_id` -> `lab_groups.id` (`lab_group_assignment_history_group_id_fkey`)

**Check Constraints:**
- `lab_group_assignment_history_action_check`: `((action = ANY (ARRAY['added'::text, 'removed'::text, 'moved'::text])))`

**Indexes:**
- `idx_group_history_group`: `CREATE INDEX idx_group_history_group ON public.lab_group_assignment_history USING btree (group_id)`
- `idx_group_history_student`: `CREATE INDEX idx_group_history_student ON public.lab_group_assignment_history USING btree (student_id)`

#### `lab_group_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| student_id | uuid | NO |  |  |
| from_group_id | uuid | YES |  |  |
| to_group_id | uuid | YES |  |  |
| changed_at | timestamptz | YES | now() |  |
| changed_by | text | YES |  |  |
| reason | text | YES |  |  |

**Foreign Keys:**
- `from_group_id` -> `lab_groups.id` (`lab_group_history_from_group_id_fkey`)
- `to_group_id` -> `lab_groups.id` (`lab_group_history_to_group_id_fkey`)
- `student_id` -> `students.id` (`lab_group_history_student_id_fkey`)

**Indexes:**
- `idx_lab_group_history_date`: `CREATE INDEX idx_lab_group_history_date ON public.lab_group_history USING btree (changed_at)`
- `idx_lab_group_history_student`: `CREATE INDEX idx_lab_group_history_student ON public.lab_group_history USING btree (student_id)`

**RLS Policies:**
- `Allow all for lab_group_history` (ALL, permissive, roles: {public})

#### `lab_group_members`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| lab_group_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| assigned_at | timestamptz | YES | now() |  |
| assigned_by | text | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`lab_group_members_student_id_fkey`)
- `lab_group_id` -> `lab_groups.id` (`lab_group_members_lab_group_id_fkey`)

**Unique Constraints:**
- `lab_group_members_student_id_key`: (student_id)

**Indexes:**
- `idx_lab_group_members_group`: `CREATE INDEX idx_lab_group_members_group ON public.lab_group_members USING btree (lab_group_id)`
- `idx_lab_group_members_student`: `CREATE INDEX idx_lab_group_members_student ON public.lab_group_members USING btree (student_id)`
- `lab_group_members_student_id_key`: `CREATE UNIQUE INDEX lab_group_members_student_id_key ON public.lab_group_members USING btree (student_id)`

**RLS Policies:**
- `Allow all for lab_group_members` (ALL, permissive, roles: {public})

#### `lab_group_roster`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| group_id | uuid | YES |  |  |
| group_name | text | YES |  |  |
| cohort_id | uuid | YES |  |  |
| cohort_number | integer | YES |  |  |
| program | text | YES |  |  |
| student_id | uuid | YES |  |  |
| first_name | text | YES |  |  |
| last_name | text | YES |  |  |
| photo_url | text | YES |  |  |
| assigned_at | timestamptz | YES |  |  |

#### `lab_groups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| cohort_id | uuid | NO |  |  |
| name | text | NO |  |  |
| display_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| is_locked | boolean | YES | false |  |
| locked_by | text | YES |  |  |
| locked_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`lab_groups_cohort_id_fkey`)

**Indexes:**
- `idx_lab_groups_cohort`: `CREATE INDEX idx_lab_groups_cohort ON public.lab_groups USING btree (cohort_id)`

**RLS Policies:**
- `Allow all for lab_groups` (ALL, permissive, roles: {public})

#### `lab_template_stations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | NO |  |  |
| station_type | text | NO |  |  |
| station_name | text | YES |  |  |
| skills | jsonb | YES | '[]'::jsonb |  |
| scenario_id | uuid | YES |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |
| scenario_title | text | YES |  |  |
| difficulty | text | YES |  |  |
| notes | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| skill_sheet_id | uuid | YES |  | FK -> skill_sheets.id. Optional; when set, the apply/gap-fill generators (`app/api/admin/lab-templates/{apply,refresh-day,update-existing}/route.ts`) copy it onto the generated `lab_stations.skill_sheet_id` so the station is grading-ready immediately. Added migration `20260724_lab_template_stations_skill_sheet_id.sql` — root-cause fix for template-generated stations (e.g. the EMT "Capstone ... " template that doubles as the cohort's `is_nremt_testing` day) coming out with a `skills` jsonb description but no functional skill-sheet link, since the generators previously dropped that mapping entirely. |

**Foreign Keys:**
- `template_id` -> `lab_day_templates.id` (`lab_template_stations_template_id_fkey`)
- `skill_sheet_id` -> `skill_sheets.id` (`lab_template_stations_skill_sheet_id_fkey`)

**Indexes:**
- `idx_lab_template_stations_template`: `CREATE INDEX idx_lab_template_stations_template ON public.lab_template_stations USING btree (template_id)`
- `idx_lab_template_stations_skill_sheet`: `CREATE INDEX idx_lab_template_stations_skill_sheet ON public.lab_template_stations USING btree (skill_sheet_id) WHERE (skill_sheet_id IS NOT NULL)`

**RLS Policies:**
- `stations_delete` (DELETE, permissive, roles: {public})
- `stations_insert` (INSERT, permissive, roles: {public})
- `stations_select` (SELECT, permissive, roles: {public})
- `stations_update` (UPDATE, permissive, roles: {public})

#### `lab_template_versions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | NO |  |  |
| version_number | integer | NO | 1 |  |
| snapshot | jsonb | NO |  |  |
| change_summary | text | YES |  |  |
| source_lab_day_id | uuid | YES |  |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `template_id` -> `lab_day_templates.id` (`lab_template_versions_template_id_fkey`)
- `source_lab_day_id` -> `lab_days.id` (`lab_template_versions_source_lab_day_id_fkey`)

**Unique Constraints:**
- `lab_template_versions_template_id_version_number_key`: (version_number, template_id)

**Indexes:**
- `idx_template_versions_template`: `CREATE INDEX idx_template_versions_template ON public.lab_template_versions USING btree (template_id)`
- `lab_template_versions_template_id_version_number_key`: `CREATE UNIQUE INDEX lab_template_versions_template_id_version_number_key ON public.lab_template_versions USING btree (template_id, version_number)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {public})

#### `lab_timer_ready_status`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | YES |  |  |
| station_id | uuid | YES |  |  |
| user_email | text | NO |  |  |
| user_name | text | YES |  |  |
| is_ready | boolean | YES | false |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (`lab_timer_ready_status_station_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`lab_timer_ready_status_lab_day_id_fkey`)

**Unique Constraints:**
- `lab_timer_ready_status_lab_day_id_station_id_key`: (station_id, lab_day_id)

**Indexes:**
- `idx_lab_timer_ready_status_lab_day_id`: `CREATE INDEX idx_lab_timer_ready_status_lab_day_id ON public.lab_timer_ready_status USING btree (lab_day_id)`
- `lab_timer_ready_status_lab_day_id_station_id_key`: `CREATE UNIQUE INDEX lab_timer_ready_status_lab_day_id_station_id_key ON public.lab_timer_ready_status USING btree (lab_day_id, station_id)`

**RLS Policies:**
- `Service can manage ready status` (ALL, permissive, roles: {public})
- `Users can create ready status` (INSERT, permissive, roles: {authenticated})
- `Users can delete ready status` (DELETE, permissive, roles: {authenticated})
- `Users can update ready status` (UPDATE, permissive, roles: {authenticated})
- `Users can view ready status` (SELECT, permissive, roles: {authenticated})

#### `lab_timer_state`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | YES |  |  |
| rotation_number | integer | YES | 1 |  |
| status | text | YES | 'stopped'::text |  |
| started_at | timestamptz | YES |  |  |
| paused_at | timestamptz | YES |  |  |
| elapsed_when_paused | integer | YES | 0 |  |
| duration_seconds | integer | NO |  |  |
| debrief_seconds | integer | YES | 300 |  |
| mode | text | YES | 'countdown'::text |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| rotation_acknowledged | boolean | YES | true |  |
| version | integer | YES | 0 |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`lab_timer_state_lab_day_id_fkey`)

**Unique Constraints:**
- `lab_timer_state_lab_day_id_key`: (lab_day_id)

**Check Constraints:**
- `lab_timer_state_status_check`: `((status = ANY (ARRAY['running'::text, 'paused'::text, 'stopped'::text])))`
- `lab_timer_state_mode_check`: `((mode = ANY (ARRAY['countdown'::text, 'countup'::text])))`

**Indexes:**
- `idx_lab_timer_state_lab_day_id`: `CREATE INDEX idx_lab_timer_state_lab_day_id ON public.lab_timer_state USING btree (lab_day_id)`
- `lab_timer_state_lab_day_id_key`: `CREATE UNIQUE INDEX lab_timer_state_lab_day_id_key ON public.lab_timer_state USING btree (lab_day_id)`

**Triggers:**
- `lab_timer_state_updated_at` (2026-09-14): `BEFORE UPDATE` → `update_updated_at_column()`. Added because `updated_at` had a `now()` default but was never touched by the PATCH route's UPDATE statements, so it stayed frozen at row-creation time no matter how many times the row changed (`version` climbing while `updated_at === created_at`).

**RLS Policies:**
- `Service can manage timer state` (ALL, permissive, roles: {public})
- `Users can create timer state` (INSERT, permissive, roles: {authenticated})
- `Users can delete timer state` (DELETE, permissive, roles: {authenticated})
- `Users can update timer state` (UPDATE, permissive, roles: {authenticated})
- `Users can view timer state` (SELECT, permissive, roles: {authenticated})
- `realtime anon can read timer state` (SELECT, permissive, roles: {anon}) — added 2026-07-01 so the Supabase Realtime websocket (which authenticates as anon since NextAuth doesn't flow a JWT into the Supabase client) can broadcast row changes to GlobalTimerBanner. Table also added to the `supabase_realtime` publication.

#### `lab_week_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| program_id | uuid | YES |  |  |
| semester | text | YES |  |  |
| week_number | integer | YES |  |  |
| num_days | integer | YES | 5 |  |
| days | jsonb | NO | '[]'::jsonb |  |
| is_default | boolean | YES | false |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `program_id` -> `programs.id` (`lab_week_templates_program_id_fkey`)

**Indexes:**
- `idx_lab_week_templates_program`: `CREATE INDEX idx_lab_week_templates_program ON public.lab_week_templates USING btree (program_id)`
- `idx_lab_week_templates_week`: `CREATE INDEX idx_lab_week_templates_week ON public.lab_week_templates USING btree (semester, week_number)`

**RLS Policies:**
- `lab_week_templates_delete` (DELETE, permissive, roles: {public})
- `lab_week_templates_insert` (INSERT, permissive, roles: {public})
- `lab_week_templates_read` (SELECT, permissive, roles: {public})
- `lab_week_templates_update` (UPDATE, permissive, roles: {public})

#### `instructor_daily_notes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | YES |  |  |
| note_date | date | NO |  |  |
| content | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| instructor_email | text | YES |  |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`instructor_daily_notes_instructor_id_fkey`)

**Unique Constraints:**
- `instructor_daily_notes_instructor_id_note_date_key`: (instructor_id, note_date)

**Indexes:**
- `idx_daily_notes_date`: `CREATE INDEX idx_daily_notes_date ON public.instructor_daily_notes USING btree (note_date)`
- `idx_daily_notes_instructor`: `CREATE INDEX idx_daily_notes_instructor ON public.instructor_daily_notes USING btree (instructor_email)`
- `idx_daily_notes_instructor_date`: `CREATE INDEX idx_daily_notes_instructor_date ON public.instructor_daily_notes USING btree (instructor_id, note_date)`
- `idx_daily_notes_instructor_email`: `CREATE INDEX idx_daily_notes_instructor_email ON public.instructor_daily_notes USING btree (instructor_email)`
- `instructor_daily_notes_instructor_id_note_date_key`: `CREATE UNIQUE INDEX instructor_daily_notes_instructor_id_note_date_key ON public.instructor_daily_notes USING btree (instructor_id, note_date)`

**RLS Policies:**
- `Users can manage own notes` (ALL, permissive, roles: {public})
- `daily_notes_delete_policy` (DELETE, permissive, roles: {public})
- `daily_notes_insert_policy` (INSERT, permissive, roles: {public})
- `daily_notes_select_policy` (SELECT, permissive, roles: {public})
- `daily_notes_update_policy` (UPDATE, permissive, roles: {public})

#### `instructor_upcoming_labs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| instructor_id | uuid | YES |  |  |
| additional_instructor_id | uuid | YES |  |  |
| lab_day_id | uuid | YES |  |  |
| lab_date | date | YES |  |  |
| week_number | integer | YES |  |  |
| day_number | integer | YES |  |  |
| station_id | uuid | YES |  |  |
| station_number | integer | YES |  |  |
| station_type | text | YES |  |  |
| custom_title | text | YES |  |  |
| scenario_title | text | YES |  |  |
| cohort_number | integer | YES |  |  |
| program | text | YES |  |  |

#### `station_completions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| station_id | uuid | YES |  |  |
| result | text | NO |  |  |
| completed_at | timestamptz | YES | now() |  |
| logged_by | uuid | YES |  |  |
| lab_day_id | uuid | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `station_pool.id` (`station_completions_station_id_fkey`)
- `student_id` -> `students.id` (`station_completions_student_id_fkey`)
- `logged_by` -> `lab_users.id` (`station_completions_logged_by_fkey`)
- `lab_day_id` -> `lab_days.id` (`station_completions_lab_day_id_fkey`)

**Check Constraints:**
- `station_completions_result_check`: `((result = ANY (ARRAY['pass'::text, 'needs_review'::text, 'incomplete'::text])))`

**Indexes:**
- `idx_station_completions_date`: `CREATE INDEX idx_station_completions_date ON public.station_completions USING btree (completed_at DESC)`
- `idx_station_completions_result`: `CREATE INDEX idx_station_completions_result ON public.station_completions USING btree (result)`
- `idx_station_completions_station`: `CREATE INDEX idx_station_completions_station ON public.station_completions USING btree (station_id)`
- `idx_station_completions_student`: `CREATE INDEX idx_station_completions_student ON public.station_completions USING btree (student_id)`

**RLS Policies:**
- `station_completions_all` (ALL, permissive, roles: {public})

#### `station_instructors`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| station_id | uuid | YES |  |  |
| user_id | uuid | YES |  |  |
| user_email | text | YES |  |  |
| is_primary | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| user_name | text | YES |  |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`station_instructors_user_id_fkey`)
- `station_id` -> `lab_stations.id` (`station_instructors_station_id_fkey`)

**Unique Constraints:**
- `station_instructors_station_id_user_id_key`: (station_id, user_id)

**Indexes:**
- `idx_station_instructors_station`: `CREATE INDEX idx_station_instructors_station ON public.station_instructors USING btree (station_id)`
- `idx_station_instructors_unique`: `CREATE UNIQUE INDEX idx_station_instructors_unique ON public.station_instructors USING btree (station_id, user_email)`
- `idx_station_instructors_user`: `CREATE INDEX idx_station_instructors_user ON public.station_instructors USING btree (user_id)`
- `station_instructors_station_id_user_id_key`: `CREATE UNIQUE INDEX station_instructors_station_id_user_id_key ON public.station_instructors USING btree (station_id, user_id)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {authenticated})
- `Users can create station instructors` (INSERT, permissive, roles: {authenticated})
- `Users can delete station instructors` (DELETE, permissive, roles: {authenticated})
- `Users can update station instructors` (UPDATE, permissive, roles: {authenticated})
- `Users can view station instructors` (SELECT, permissive, roles: {authenticated})

#### `station_pool`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| station_code | text | NO |  |  |
| station_name | text | NO |  |  |
| category | text | YES |  |  |
| description | text | YES |  |  |
| semester | integer | YES | 3 |  |
| cohort_id | uuid | YES |  |  |
| is_active | boolean | YES | true |  |
| display_order | integer | YES | 0 |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`station_pool_created_by_fkey`)
- `cohort_id` -> `cohorts.id` (`station_pool_cohort_id_fkey`)

**Unique Constraints:**
- `station_pool_station_code_key`: (station_code)

**Check Constraints:**
- `station_pool_category_check`: `((category = ANY (ARRAY['cardiology'::text, 'trauma'::text, 'airway'::text, 'pediatrics'::text, 'pharmacology'::text, 'medical'::text, 'obstetrics'::text, 'other'::text])))`

**Indexes:**
- `idx_station_pool_active`: `CREATE INDEX idx_station_pool_active ON public.station_pool USING btree (is_active, semester)`
- `idx_station_pool_category`: `CREATE INDEX idx_station_pool_category ON public.station_pool USING btree (category)`
- `idx_station_pool_cohort`: `CREATE INDEX idx_station_pool_cohort ON public.station_pool USING btree (cohort_id)`
- `station_pool_station_code_key`: `CREATE UNIQUE INDEX station_pool_station_code_key ON public.station_pool USING btree (station_code)`

**RLS Policies:**
- `station_pool_all` (ALL, permissive, roles: {public})

#### `station_skills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| station_id | uuid | NO |  |  |
| skill_id | uuid | NO |  |  |
| display_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `skill_id` -> `skills.id` (`station_skills_skill_id_fkey`)
- `station_id` -> `lab_stations.id` (`station_skills_station_id_fkey`)

**Unique Constraints:**
- `station_skills_station_id_skill_id_key`: (station_id, skill_id)

**Indexes:**
- `idx_station_skills_skill_id`: `CREATE INDEX idx_station_skills_skill_id ON public.station_skills USING btree (skill_id)`
- `idx_station_skills_station`: `CREATE INDEX idx_station_skills_station ON public.station_skills USING btree (station_id)`
- `idx_station_skills_station_id`: `CREATE INDEX idx_station_skills_station_id ON public.station_skills USING btree (station_id)`
- `station_skills_station_id_skill_id_key`: `CREATE UNIQUE INDEX station_skills_station_id_skill_id_key ON public.station_skills USING btree (station_id, skill_id)`

**RLS Policies:**
- `Allow all for station_skills` (ALL, permissive, roles: {public})

#### `team_lead_counts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| team_lead_count | bigint | YES |  |  |
| last_team_lead_date | date | YES |  |  |

#### `team_lead_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| student_id | uuid | NO |  |  |
| cohort_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  | verified live 2026-10-03 |
| lab_station_id | uuid | YES |  | verified live 2026-10-03 |
| scenario_id | uuid | YES |  |  |
| date | date | NO |  |  |
| scenario_assessment_id | uuid | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| course | text | YES |  | 'ACLS' / 'PALS'; NULL on 102 pre-DECOUPLE rows (not backfilled) |
| phase | text | YES |  | 'practice' / 'testing' |
| result | text | YES |  | 'pass' / 'fail' |

Measure: `lib/team-lead-requirements.ts` (practice ACLS >=3, PALS >=2; testing passed >=1).

**Foreign Keys:**
- `scenario_assessment_id` -> `scenario_assessments.id` (`team_lead_log_scenario_assessment_id_fkey`)
- `scenario_id` -> `scenarios.id` (`team_lead_log_scenario_id_fkey`)
- `lab_station_id` -> `lab_stations.id` (`team_lead_log_lab_station_id_fkey`)
- `cohort_id` -> `cohorts.id` (`team_lead_log_cohort_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`team_lead_log_lab_day_id_fkey`)
- `student_id` -> `students.id` (`team_lead_log_student_id_fkey`)

**Indexes:**
- `idx_team_lead_log_cohort`: `CREATE INDEX idx_team_lead_log_cohort ON public.team_lead_log USING btree (cohort_id)`
- `idx_team_lead_log_student`: `CREATE INDEX idx_team_lead_log_student ON public.team_lead_log USING btree (student_id)`

**RLS Policies:**
- `Allow all for team_lead_log` (ALL, permissive, roles: {public})

### Scenarios & Skills

#### `scenario_favorites`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| scenario_id | uuid | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`scenario_favorites_scenario_id_fkey`)

**Unique Constraints:**
- `scenario_favorites_user_email_scenario_id_key`: (user_email, scenario_id)

**Indexes:**
- `idx_scenario_favorites_scenario`: `CREATE INDEX idx_scenario_favorites_scenario ON public.scenario_favorites USING btree (scenario_id)`
- `idx_scenario_favorites_user`: `CREATE INDEX idx_scenario_favorites_user ON public.scenario_favorites USING btree (user_email)`
- `scenario_favorites_user_email_scenario_id_key`: `CREATE UNIQUE INDEX scenario_favorites_user_email_scenario_id_key ON public.scenario_favorites USING btree (user_email, scenario_id)`

**RLS Policies:**
- `Users can manage their own favorites` (ALL, permissive, roles: {public})

#### `scenario_participation`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| student_id | uuid | YES |  |  |
| scenario_id | uuid | YES |  |  |
| role | text | YES |  |  |
| score | numeric | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| instructor_id | uuid | YES |  |  |
| created_by_id | uuid | YES |  |  |
| date | date | YES | CURRENT_DATE |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`scenario_participation_lab_day_fkey`)
- `created_by_id` -> `lab_users.id` (`scenario_participation_created_by_id_fkey`)
- `instructor_id` -> `lab_users.id` (`scenario_participation_instructor_id_fkey`)
- `student_id` -> `students.id` (`scenario_participation_student_id_fkey`)
- `scenario_id` -> `scenarios.id` (`scenario_participation_scenario_id_fkey`)
- `instructor_id` -> `lab_users.id` (`scenario_participation_instructor_fkey`)
- `created_by_id` -> `lab_users.id` (`scenario_participation_created_by_fkey`)

**Indexes:**
- `idx_scenario_participation_date`: `CREATE INDEX idx_scenario_participation_date ON public.scenario_participation USING btree (date DESC)`
- `idx_scenario_participation_lab_day`: `CREATE INDEX idx_scenario_participation_lab_day ON public.scenario_participation USING btree (lab_day_id)`
- `idx_scenario_participation_role`: `CREATE INDEX idx_scenario_participation_role ON public.scenario_participation USING btree (role)`
- `idx_scenario_participation_scenario`: `CREATE INDEX idx_scenario_participation_scenario ON public.scenario_participation USING btree (scenario_id)`
- `idx_scenario_participation_student`: `CREATE INDEX idx_scenario_participation_student ON public.scenario_participation USING btree (student_id)`

**RLS Policies:**
- `Allow all for authenticated` (ALL, permissive, roles: {public})
- `scenario_participation_delete_policy` (DELETE, permissive, roles: {public})
- `scenario_participation_insert_policy` (INSERT, permissive, roles: {public})
- `scenario_participation_select_policy` (SELECT, permissive, roles: {public})
- `scenario_participation_update_policy` (UPDATE, permissive, roles: {public})

#### `scenario_ratings`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_id | uuid | NO |  |  |
| user_email | text | NO |  |  |
| rating | integer | YES |  |  |
| comment | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`scenario_ratings_scenario_id_fkey`)

**Unique Constraints:**
- `scenario_ratings_scenario_id_user_email_key`: (scenario_id, user_email)

**Check Constraints:**
- `scenario_ratings_rating_check`: `(((rating >= 1) AND (rating <= 5)))`

**Indexes:**
- `idx_scenario_ratings_scenario`: `CREATE INDEX idx_scenario_ratings_scenario ON public.scenario_ratings USING btree (scenario_id)`
- `scenario_ratings_scenario_id_user_email_key`: `CREATE UNIQUE INDEX scenario_ratings_scenario_id_user_email_key ON public.scenario_ratings USING btree (scenario_id, user_email)`

#### `scenario_tags`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_id | uuid | NO |  |  |
| tag | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`scenario_tags_scenario_id_fkey`)

**Indexes:**
- `idx_scenario_tags_scenario`: `CREATE INDEX idx_scenario_tags_scenario ON public.scenario_tags USING btree (scenario_id)`

#### `scenario_versions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_id | uuid | NO |  |  |
| version_number | integer | NO |  |  |
| data | jsonb | NO |  |  |
| change_summary | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`scenario_versions_scenario_id_fkey`)

**Indexes:**
- `idx_scenario_versions_scenario`: `CREATE INDEX idx_scenario_versions_scenario ON public.scenario_versions USING btree (scenario_id)`

#### `skill_competencies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| skill_id | uuid | NO |  |  |
| level | text | YES | 'introduced'::text |  |
| updated_by | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`skill_competencies_student_id_fkey`)
- `skill_id` -> `skills.id` (`skill_competencies_skill_id_fkey`)

**Unique Constraints:**
- `skill_competencies_student_id_skill_id_key`: (skill_id, student_id)

**Check Constraints:**
- `skill_competencies_level_check`: `((level = ANY (ARRAY['introduced'::text, 'practiced'::text, 'competent'::text, 'proficient'::text])))`

**Indexes:**
- `idx_skill_competencies_skill`: `CREATE INDEX idx_skill_competencies_skill ON public.skill_competencies USING btree (skill_id)`
- `idx_skill_competencies_student`: `CREATE INDEX idx_skill_competencies_student ON public.skill_competencies USING btree (student_id)`
- `skill_competencies_student_id_skill_id_key`: `CREATE UNIQUE INDEX skill_competencies_student_id_skill_id_key ON public.skill_competencies USING btree (student_id, skill_id)`

**RLS Policies:**
- `Service role full access on skill_competencies` (ALL, permissive, roles: {service_role})

#### `skill_documents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| skill_id | uuid | YES |  |  |
| document_name | text | NO |  |  |
| document_url | text | NO |  |  |
| document_type | text | YES |  |  |
| display_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |
| file_type | text | YES |  |  |
| drill_id | uuid | YES |  |  |

**Foreign Keys:**
- `skill_id` -> `skills.id` (`skill_documents_skill_id_fkey`)
- `drill_id` -> `skill_drills.id` (`skill_documents_drill_id_fkey`)

**Indexes:**
- `idx_skill_documents_drill`: `CREATE INDEX idx_skill_documents_drill ON public.skill_documents USING btree (drill_id)`
- `idx_skill_documents_skill`: `CREATE INDEX idx_skill_documents_skill ON public.skill_documents USING btree (skill_id)`
- `idx_skill_documents_type`: `CREATE INDEX idx_skill_documents_type ON public.skill_documents USING btree (document_type)`

**RLS Policies:**
- `Admins can manage skill_documents` (ALL, permissive, roles: {public})
- `Anyone can read skill_documents` (SELECT, permissive, roles: {public})

#### `skill_drill_cases`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| skill_drill_id | uuid | YES |  |  |
| case_id | text | NO |  |  |
| case_data | jsonb | NO |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `skill_drill_id` -> `skill_drills.id` (`skill_drill_cases_skill_drill_id_fkey`)

**Indexes:**
- `idx_skill_drill_cases_drill_id`: `CREATE INDEX idx_skill_drill_cases_drill_id ON public.skill_drill_cases USING btree (skill_drill_id)`

**RLS Policies:**
- `skill_drill_cases_read` (SELECT, permissive, roles: {authenticated})

#### `skill_drills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| category | text | YES |  |  |
| estimated_duration_minutes | integer | YES |  |  |
| equipment_needed | text | YES |  |  |
| instructions | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| drill_data | jsonb | YES |  |  |
| station_id | text | YES |  |  |
| program | text | YES |  |  |
| semester | integer | YES |  |  |
| format | text | YES |  |  |
| estimated_duration | integer | YES | 15 |  |
| source | text | YES | 'internal'::text |  |
| cert_course | text | YES |  |  |
| cert_tier | text | YES |  |  |

**Check Constraints:**
- `skill_drills_program_check`: `(((program IS NULL) OR (program = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text, 'all'::text]))))`
- `skill_drills_cert_course_check`: `(((cert_course IS NULL) OR (cert_course = ANY (ARRAY['acls'::text, 'pals'::text]))))`
- `skill_drills_cert_tier_check`: `(((cert_tier IS NULL) OR (cert_tier = ANY (ARRAY['skill'::text, 'learning_station'::text, 'scenario_practice'::text, 'scenario_testing'::text]))))`

**Indexes:**
- `idx_skill_drills_active`: `CREATE INDEX idx_skill_drills_active ON public.skill_drills USING btree (is_active) WHERE (is_active = true)`
- `idx_skill_drills_category`: `CREATE INDEX idx_skill_drills_category ON public.skill_drills USING btree (category)`
- `idx_skill_drills_created_by`: `CREATE INDEX idx_skill_drills_created_by ON public.skill_drills USING btree (created_by)`
- `idx_skill_drills_program_semester`: `CREATE INDEX idx_skill_drills_program_semester ON public.skill_drills USING btree (program, semester)`
- `idx_skill_drills_station_id`: `CREATE UNIQUE INDEX idx_skill_drills_station_id ON public.skill_drills USING btree (station_id) WHERE (station_id IS NOT NULL)`

**RLS Policies:**
- `Authenticated users can view skill drills` (SELECT, permissive, roles: {public})
- `Instructors can manage skill drills` (ALL, permissive, roles: {public})
- `skill_drills_read` (SELECT, permissive, roles: {authenticated})

#### `skill_sheet_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| skill_sheet_id | uuid | NO |  |  |
| skill_name | text | NO |  |  |
| program | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `skill_sheet_id` -> `skill_sheets.id` (`skill_sheet_assignments_skill_sheet_id_fkey`)

**Unique Constraints:**
- `skill_sheet_assignments_skill_sheet_id_skill_name_program_key`: (skill_name, program, skill_sheet_id)

**Indexes:**
- `idx_assignments_skill_name`: `CREATE INDEX idx_assignments_skill_name ON public.skill_sheet_assignments USING btree (skill_name)`
- `skill_sheet_assignments_skill_sheet_id_skill_name_program_key`: `CREATE UNIQUE INDEX skill_sheet_assignments_skill_sheet_id_skill_name_program_key ON public.skill_sheet_assignments USING btree (skill_sheet_id, skill_name, program)`

**RLS Policies:**
- `Authenticated users can view skill_sheet_assignments` (SELECT, permissive, roles: {public})
- `Service role can do anything on skill_sheet_assignments` (ALL, permissive, roles: {public})

#### `skill_sheet_steps`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| skill_sheet_id | uuid | NO |  |  |
| step_number | integer | NO |  |  |
| phase | text | NO |  |  |
| instruction | text | NO |  |  |
| is_critical | boolean | YES | false |  |
| detail_notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| possible_points | integer | YES | 1 |  |
| sub_items | jsonb | YES |  |  |
| section_header | text | YES |  |  |
| proctor_prompt | text | YES |  |  |

**Foreign Keys:**
- `skill_sheet_id` -> `skill_sheets.id` (`skill_sheet_steps_skill_sheet_id_fkey`)

**Check Constraints:**
- `skill_sheet_steps_phase_check`: `((phase = ANY (ARRAY['preparation'::text, 'procedure'::text, 'assessment'::text, 'packaging'::text])))`

**Indexes:**
- `idx_steps_sheet_order`: `CREATE INDEX idx_steps_sheet_order ON public.skill_sheet_steps USING btree (skill_sheet_id, step_number)`

**RLS Policies:**
- `Authenticated users can view skill_sheet_steps` (SELECT, permissive, roles: {public})
- `Service role can do anything on skill_sheet_steps` (ALL, permissive, roles: {public})

#### `skill_sheets`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| canonical_skill_id | uuid | YES |  |  |
| skill_name | text | NO |  |  |
| program | text | NO |  |  |
| source | text | NO |  |  |
| source_priority | integer | YES |  |  |
| version | text | YES |  |  |
| equipment | jsonb | YES |  |  |
| overview | text | YES |  |  |
| critical_criteria | jsonb | YES |  |  |
| critical_failures | jsonb | YES |  |  |
| notes | text | YES |  |  |
| platinum_skill_type | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| is_active | boolean | NO | true |  |
| nremt_code | text | YES |  |  |
| is_nremt | boolean | YES | false |  |

**Foreign Keys:**
- `canonical_skill_id` -> `canonical_skills.id` (`skill_sheets_canonical_skill_id_fkey`)

**Check Constraints:**
- `skill_sheets_source_check`: `((source = ANY (ARRAY['nremt'::text, 'platinum'::text, 'publisher'::text, 'internal'::text])))`
- `skill_sheets_platinum_skill_type_check`: `((platinum_skill_type = ANY (ARRAY['individual'::text, 'emt_competency'::text])))`
- `skill_sheets_program_check`: `((program = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text, 'aemt_paramedic'::text, 'all'::text])))`

**Indexes:**
- `idx_skill_sheets_canonical`: `CREATE INDEX idx_skill_sheets_canonical ON public.skill_sheets USING btree (canonical_skill_id)`
- `idx_skill_sheets_platinum_type`: `CREATE INDEX idx_skill_sheets_platinum_type ON public.skill_sheets USING btree (platinum_skill_type) WHERE (platinum_skill_type IS NOT NULL)`
- `idx_skill_sheets_program_source`: `CREATE INDEX idx_skill_sheets_program_source ON public.skill_sheets USING btree (program, source_priority)`

**RLS Policies:**
- `Authenticated users can view skill_sheets` (SELECT, permissive, roles: {public})
- `Service role can do anything on skill_sheets` (ALL, permissive, roles: {public})

#### `skill_signoffs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| skill_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| signed_off_by | text | NO |  |  |
| signed_off_at | timestamptz | YES | now() |  |
| revoked_by | text | YES |  |  |
| revoked_at | timestamptz | YES |  |  |
| revoke_reason | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`skill_signoffs_student_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`skill_signoffs_lab_day_id_fkey`)
- `skill_id` -> `skills.id` (`skill_signoffs_skill_id_fkey`)

**Unique Constraints:**
- `skill_signoffs_student_id_skill_id_key`: (skill_id, student_id)

**Indexes:**
- `idx_skill_signoffs_skill`: `CREATE INDEX idx_skill_signoffs_skill ON public.skill_signoffs USING btree (skill_id)`
- `idx_skill_signoffs_student`: `CREATE INDEX idx_skill_signoffs_student ON public.skill_signoffs USING btree (student_id)`
- `idx_skill_signoffs_student_active`: `CREATE INDEX idx_skill_signoffs_student_active ON public.skill_signoffs USING btree (student_id) WHERE (revoked_at IS NULL)`
- `skill_signoffs_student_id_skill_id_key`: `CREATE UNIQUE INDEX skill_signoffs_student_id_skill_id_key ON public.skill_signoffs USING btree (student_id, skill_id)`

#### `skills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| name | text | NO |  |  |
| category | text | YES |  |  |
| certification_levels | text[] | YES | ARRAY['EMT'::text, 'AEMT'::text, 'Paramedic'::text] |  |
| description | text | YES |  |  |
| required_count | integer | YES | 1 |  |
| is_active | boolean | YES | true |  |
| display_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |
| cert_levels | text[] | YES | ARRAY['PM'::text] |  |
| is_nremt | boolean | YES | false |  |
| cert_course | text | YES |  |  |
| cert_tier | text | YES |  |  |

**Check Constraints:**
- `skills_cert_course_check`: `(((cert_course IS NULL) OR (cert_course = ANY (ARRAY['acls'::text, 'pals'::text]))))`
- `skills_cert_tier_check`: `(((cert_tier IS NULL) OR (cert_tier = ANY (ARRAY['skill'::text, 'learning_station'::text, 'scenario_practice'::text, 'scenario_testing'::text]))))`

**Indexes:**
- `idx_skills_category`: `CREATE INDEX idx_skills_category ON public.skills USING btree (category)`
- `idx_skills_levels`: `CREATE INDEX idx_skills_levels ON public.skills USING gin (certification_levels)`

**RLS Policies:**
- `Allow all for skills` (ALL, permissive, roles: {public})

#### `rubric_criteria`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| rubric_id | uuid | NO |  |  |
| name | text | NO |  |  |
| description | text | YES |  |  |
| points | integer | YES | 1 |  |
| sort_order | integer | YES | 0 |  |

**Foreign Keys:**
- `rubric_id` -> `assessment_rubrics.id` (`rubric_criteria_rubric_id_fkey`)

**Indexes:**
- `idx_rubric_criteria_rubric`: `CREATE INDEX idx_rubric_criteria_rubric ON public.rubric_criteria USING btree (rubric_id)`

#### `rubric_scenario_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| rubric_id | uuid | NO |  |  |
| scenario_id | uuid | NO |  |  |
| assigned_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (`rubric_scenario_assignments_scenario_id_fkey`)
- `rubric_id` -> `assessment_rubrics.id` (`rubric_scenario_assignments_rubric_id_fkey`)

**Unique Constraints:**
- `rubric_scenario_assignments_rubric_id_scenario_id_key`: (rubric_id, scenario_id)

**Indexes:**
- `rubric_scenario_assignments_rubric_id_scenario_id_key`: `CREATE UNIQUE INDEX rubric_scenario_assignments_rubric_id_scenario_id_key ON public.rubric_scenario_assignments USING btree (rubric_id, scenario_id)`

### Clinical & Field

#### `clinical_sites`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| abbreviation | text | NO |  |  |
| system | text | YES |  |  |
| address | text | YES |  |  |
| phone | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| max_students_per_day | integer | YES | 2 |  |
| max_students_per_rotation | integer | YES |  |  |
| capacity_notes | text | YES |  |  |
| visit_monitoring_enabled | boolean | YES | true |  |
| visit_alert_days | integer | YES | 14 |  |
| visit_urgent_days | integer | YES | 28 |  |

**Check Constraints:**
- `chk_visit_alert_days_order`: `((visit_alert_days < visit_urgent_days))`
- `chk_visit_alert_days_positive`: `(((visit_alert_days > 0) AND (visit_urgent_days > 0)))`

**Indexes:**
- `idx_clinical_sites_active`: `CREATE INDEX idx_clinical_sites_active ON public.clinical_sites USING btree (is_active)`
- `idx_clinical_sites_capacity`: `CREATE INDEX idx_clinical_sites_capacity ON public.clinical_sites USING btree (max_students_per_day) WHERE (is_active = true)`
- `idx_clinical_sites_monitoring`: `CREATE INDEX idx_clinical_sites_monitoring ON public.clinical_sites USING btree (visit_monitoring_enabled) WHERE (visit_monitoring_enabled = true)`
- `idx_clinical_sites_system`: `CREATE INDEX idx_clinical_sites_system ON public.clinical_sites USING btree (system)`

**RLS Policies:**
- `Allow all access to clinical_sites` (ALL, permissive, roles: {public})

#### `clinical_site_departments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| site_id | uuid | NO |  |  |
| department | text | NO |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `site_id` -> `clinical_sites.id` (`clinical_site_departments_site_id_fkey`)

**Unique Constraints:**
- `clinical_site_departments_site_id_department_key`: (department, site_id)

**Indexes:**
- `clinical_site_departments_site_id_department_key`: `CREATE UNIQUE INDEX clinical_site_departments_site_id_department_key ON public.clinical_site_departments USING btree (site_id, department)`
- `idx_clinical_site_departments_site`: `CREATE INDEX idx_clinical_site_departments_site ON public.clinical_site_departments USING btree (site_id)`

**RLS Policies:**
- `Allow all access to clinical_site_departments` (ALL, permissive, roles: {public})

#### `clinical_site_visits`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| site_id | uuid | YES |  |  |
| departments | text[] | NO | '{}'::text[] |  |
| visitor_id | uuid | YES |  |  |
| visitor_name | text | NO |  |  |
| visit_date | date | NO |  |  |
| visit_time | time without time zone | YES |  |  |
| cohort_id | uuid | YES |  |  |
| entire_class | boolean | YES | false | When true, individual `clinical_visit_students` rows are deliberately NOT written — the roster is implied by `cohort_id`. Confirmed intentional 2026-09-03 (Task Handoff Queue audit): create/update/GET/export paths all treat `entire_class=true` as "skip per-student rows," consistently. |
| comments | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | text | YES |  |  |
| agency_id | uuid | YES |  |  |

**Foreign Keys:**
- `agency_id` -> `agencies.id` (`clinical_site_visits_agency_id_fkey`)
- `site_id` -> `clinical_sites.id` (`clinical_site_visits_site_id_fkey`)
- `visitor_id` -> `lab_users.id` (`clinical_site_visits_visitor_id_fkey`)
- `cohort_id` -> `cohorts.id` (`clinical_site_visits_cohort_id_fkey`)

**Check Constraints:**
- `chk_site_or_agency`: `(((site_id IS NOT NULL) OR (agency_id IS NOT NULL)))`

**Indexes:**
- `idx_clinical_site_visits_agency`: `CREATE INDEX idx_clinical_site_visits_agency ON public.clinical_site_visits USING btree (agency_id)`
- `idx_clinical_site_visits_cohort`: `CREATE INDEX idx_clinical_site_visits_cohort ON public.clinical_site_visits USING btree (cohort_id)`
- `idx_clinical_site_visits_date`: `CREATE INDEX idx_clinical_site_visits_date ON public.clinical_site_visits USING btree (visit_date DESC)`
- `idx_clinical_site_visits_site`: `CREATE INDEX idx_clinical_site_visits_site ON public.clinical_site_visits USING btree (site_id)`
- `idx_clinical_site_visits_visitor`: `CREATE INDEX idx_clinical_site_visits_visitor ON public.clinical_site_visits USING btree (visitor_id)`

**RLS Policies:**
- `Allow all access to clinical_site_visits` (ALL, permissive, roles: {public})

#### `clinical_visit_students`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| visit_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `visit_id` -> `clinical_site_visits.id` (`clinical_visit_students_visit_id_fkey`)
- `student_id` -> `students.id` (`clinical_visit_students_student_id_fkey`)

**Unique Constraints:**
- `clinical_visit_students_visit_id_student_id_key`: (visit_id, student_id)

**Indexes:**
- `clinical_visit_students_visit_id_student_id_key`: `CREATE UNIQUE INDEX clinical_visit_students_visit_id_student_id_key ON public.clinical_visit_students USING btree (visit_id, student_id)`
- `idx_clinical_visit_students_student`: `CREATE INDEX idx_clinical_visit_students_student ON public.clinical_visit_students USING btree (student_id)`
- `idx_clinical_visit_students_visit`: `CREATE INDEX idx_clinical_visit_students_visit ON public.clinical_visit_students USING btree (visit_id)`

**RLS Policies:**
- `Allow all access to clinical_visit_students` (ALL, permissive, roles: {public})

#### `clinical_rotations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| site_id | uuid | YES |  |  |
| rotation_date | date | NO |  |  |
| shift_start | time without time zone | YES |  |  |
| shift_end | time without time zone | YES |  |  |
| status | text | YES | 'scheduled'::text |  |
| notes | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`clinical_rotations_student_id_fkey`)
- `site_id` -> `clinical_sites.id` (`clinical_rotations_site_id_fkey`)

**Unique Constraints:**
- `clinical_rotations_student_id_rotation_date_key`: (rotation_date, student_id)

**Check Constraints:**
- `clinical_rotations_status_check`: `((status = ANY (ARRAY['scheduled'::text, 'completed'::text, 'cancelled'::text, 'no_show'::text])))`

**Indexes:**
- `clinical_rotations_student_id_rotation_date_key`: `CREATE UNIQUE INDEX clinical_rotations_student_id_rotation_date_key ON public.clinical_rotations USING btree (student_id, rotation_date)`
- `idx_clinical_rotations_date`: `CREATE INDEX idx_clinical_rotations_date ON public.clinical_rotations USING btree (rotation_date)`
- `idx_clinical_rotations_site`: `CREATE INDEX idx_clinical_rotations_site ON public.clinical_rotations USING btree (site_id)`
- `idx_clinical_rotations_site_date`: `CREATE INDEX idx_clinical_rotations_site_date ON public.clinical_rotations USING btree (site_id, rotation_date)`
- `idx_clinical_rotations_student`: `CREATE INDEX idx_clinical_rotations_student ON public.clinical_rotations USING btree (student_id)`

**RLS Policies:**
- `Allow all for service role` (ALL, permissive, roles: {public})
- `Allow read for authenticated users` (SELECT, permissive, roles: {public})

#### `clinical_affiliations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| site_name | text | NO |  |  |
| agreement_status | text | NO | 'active'::text |  |
| start_date | date | YES |  |  |
| expiration_date | date | NO |  |  |
| responsible_person | text | YES |  |  |
| responsible_person_email | text | YES |  |  |
| notes | text | YES |  |  |
| document_url | text | YES |  |  |
| auto_renew | boolean | YES | false |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| is_pmi_contract | boolean | YES | false |  |
| notification_dismissed | boolean | YES | false |  |

**Check Constraints:**
- `clinical_affiliations_agreement_status_check`: `((agreement_status = ANY (ARRAY['active'::text, 'expired'::text, 'pending_renewal'::text, 'terminated'::text])))`

**Indexes:**
- `idx_clinical_affiliations_expiration`: `CREATE INDEX idx_clinical_affiliations_expiration ON public.clinical_affiliations USING btree (expiration_date)`
- `idx_clinical_affiliations_status`: `CREATE INDEX idx_clinical_affiliations_status ON public.clinical_affiliations USING btree (agreement_status)`

**RLS Policies:**
- `Authenticated users manage affiliations` (ALL, permissive, roles: {public})

#### `clinical_site_schedules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| clinical_site_id | uuid | YES |  |  |
| institution | text | NO | 'PMI'::text |  |
| days_of_week | text[] | NO | '{}'::text[] |  |
| start_date | date | NO |  |  |
| end_date | date | YES |  |  |
| notes | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `clinical_site_id` -> `clinical_sites.id` (`clinical_site_schedules_clinical_site_id_fkey`)

**Indexes:**
- `idx_clinical_site_schedules_dates`: `CREATE INDEX idx_clinical_site_schedules_dates ON public.clinical_site_schedules USING btree (start_date, end_date)`
- `idx_clinical_site_schedules_institution`: `CREATE INDEX idx_clinical_site_schedules_institution ON public.clinical_site_schedules USING btree (institution)`
- `idx_clinical_site_schedules_site`: `CREATE INDEX idx_clinical_site_schedules_site ON public.clinical_site_schedules USING btree (clinical_site_id)`

**RLS Policies:**
- `clinical_site_schedules_delete` (DELETE, permissive, roles: {public})
- `clinical_site_schedules_insert` (INSERT, permissive, roles: {public})
- `clinical_site_schedules_read` (SELECT, permissive, roles: {public})
- `clinical_site_schedules_update` (UPDATE, permissive, roles: {public})

#### `clinical_task_definitions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | YES |  |  |
| phase | text | NO |  |  |
| task_name | text | NO |  |  |
| task_description | text | YES |  |  |
| due_date_type | text | YES | 'relative_start'::text |  |
| due_date_offset | integer | YES | 0 |  |
| due_date_milestone | text | YES |  |  |
| source_table | text | YES |  |  |
| source_field | text | YES |  |  |
| source_condition | text | YES |  |  |
| is_required | boolean | YES | true |  |
| notify_days_before | integer | YES | 7 |  |
| notify_on_due | boolean | YES | true |  |
| notify_when_overdue | boolean | YES | true |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `template_id` -> `clinical_task_templates.id` (`clinical_task_definitions_template_id_fkey`)

**Indexes:**
- `idx_task_definitions_phase`: `CREATE INDEX idx_task_definitions_phase ON public.clinical_task_definitions USING btree (phase)`
- `idx_task_definitions_template`: `CREATE INDEX idx_task_definitions_template ON public.clinical_task_definitions USING btree (template_id)`

**RLS Policies:**
- `Allow all access to task_definitions` (ALL, permissive, roles: {public})

#### `clinical_task_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| program_type | text | YES | 'paramedic'::text |  |
| is_default | boolean | YES | false |  |
| is_active | boolean | YES | true |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`clinical_task_templates_created_by_fkey`)

**RLS Policies:**
- `Allow all access to task_templates` (ALL, permissive, roles: {public})

#### `field_preceptors`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| first_name | text | NO |  |  |
| last_name | text | NO |  |  |
| email | text | YES |  |  |
| phone | text | YES |  |  |
| agency_id | uuid | YES |  |  |
| agency_name | text | YES |  |  |
| station | text | YES |  |  |
| normal_schedule | text | YES |  |  |
| snhd_trained_date | date | YES |  |  |
| snhd_cert_expires | date | YES |  |  |
| max_students | integer | YES | 1 |  |
| is_active | boolean | YES | true |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| credentials | text | YES |  |  |

**Foreign Keys:**
- `agency_id` -> `agencies.id` (`field_preceptors_agency_id_fkey`)

**Indexes:**
- `idx_preceptors_active`: `CREATE INDEX idx_preceptors_active ON public.field_preceptors USING btree (is_active)`
- `idx_preceptors_agency`: `CREATE INDEX idx_preceptors_agency ON public.field_preceptors USING btree (agency_id)`

**RLS Policies:**
- `Allow all access to preceptors` (ALL, permissive, roles: {public})
- `Allow read access to preceptors` (SELECT, permissive, roles: {public})

#### `field_ride_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_name | text | NO |  |  |
| student_email | text | NO |  |  |
| student_cohort | text | YES |  |  |
| agency | text | NO |  |  |
| date_requested | date | NO |  |  |
| start_time | text | YES |  |  |
| duration | text | YES |  |  |
| unit_requested | text | YES |  |  |
| hours_category | text | NO |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | uuid | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| admin_notes | text | YES |  |  |
| public_link_id | text | YES |  |  |
| submitted_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `reviewed_by` -> `lab_users.id` (`field_ride_requests_reviewed_by_fkey`)

**Indexes:**
- `idx_ride_requests_date`: `CREATE INDEX idx_ride_requests_date ON public.field_ride_requests USING btree (date_requested)`
- `idx_ride_requests_status`: `CREATE INDEX idx_ride_requests_status ON public.field_ride_requests USING btree (status)`

**RLS Policies:**
- `Anyone can submit ride requests` (INSERT, permissive, roles: {public})
- `Authenticated can view ride requests` (SELECT, permissive, roles: {public})
- `Service role manages ride requests` (ALL, permissive, roles: {public})

#### `field_trips`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| title | text | NO |  |  |
| destination | text | YES |  |  |
| trip_date | date | YES |  |  |
| departure_time | time without time zone | YES |  |  |
| return_time | time without time zone | YES |  |  |
| notes | text | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| is_active | boolean | YES | true |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`field_trips_cohort_id_fkey`)
- `created_by` -> `lab_users.id` (`field_trips_created_by_fkey`)

**Indexes:**
- `idx_field_trips_active`: `CREATE INDEX idx_field_trips_active ON public.field_trips USING btree (is_active) WHERE (is_active = true)`
- `idx_field_trips_cohort`: `CREATE INDEX idx_field_trips_cohort ON public.field_trips USING btree (cohort_id)`
- `idx_field_trips_date`: `CREATE INDEX idx_field_trips_date ON public.field_trips USING btree (trip_date DESC)`

**RLS Policies:**
- `Allow all access to field_trips` (ALL, permissive, roles: {public})

#### `field_trip_attendance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| field_trip_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| attended | boolean | YES | false |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`field_trip_attendance_student_id_fkey`)
- `field_trip_id` -> `field_trips.id` (`field_trip_attendance_field_trip_id_fkey`)

**Unique Constraints:**
- `field_trip_attendance_field_trip_id_student_id_key`: (field_trip_id, student_id)

**Indexes:**
- `field_trip_attendance_field_trip_id_student_id_key`: `CREATE UNIQUE INDEX field_trip_attendance_field_trip_id_student_id_key ON public.field_trip_attendance USING btree (field_trip_id, student_id)`
- `idx_field_trip_attendance_student`: `CREATE INDEX idx_field_trip_attendance_student ON public.field_trip_attendance USING btree (student_id)`
- `idx_field_trip_attendance_trip`: `CREATE INDEX idx_field_trip_attendance_trip ON public.field_trip_attendance USING btree (field_trip_id)`

**RLS Policies:**
- `Allow all access to field_trip_attendance` (ALL, permissive, roles: {public})

#### `preceptor_eval_tokens`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| preceptor_email | text | NO |  |  |
| token | text | NO |  |  |
| status | text | YES | 'active'::text |  |
| expires_at | timestamptz | NO |  |  |
| submitted_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`preceptor_eval_tokens_student_id_fkey`)
- `internship_id` -> `student_internships.id` (`preceptor_eval_tokens_internship_id_fkey`)

**Unique Constraints:**
- `preceptor_eval_tokens_token_key`: (token)

**Check Constraints:**
- `preceptor_eval_tokens_status_check`: `((status = ANY (ARRAY['active'::text, 'submitted'::text, 'expired'::text])))`

**Indexes:**
- `idx_preceptor_tokens_internship`: `CREATE INDEX idx_preceptor_tokens_internship ON public.preceptor_eval_tokens USING btree (internship_id)`
- `idx_preceptor_tokens_token`: `CREATE INDEX idx_preceptor_tokens_token ON public.preceptor_eval_tokens USING btree (token)`
- `preceptor_eval_tokens_token_key`: `CREATE UNIQUE INDEX preceptor_eval_tokens_token_key ON public.preceptor_eval_tokens USING btree (token)`

**RLS Policies:**
- `tokens_insert` (INSERT, permissive, roles: {public})
- `tokens_select` (SELECT, permissive, roles: {public})
- `tokens_update` (UPDATE, permissive, roles: {public})

#### `preceptor_feedback`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| preceptor_id | uuid | YES |  |  |
| clinical_skills | integer | YES |  |  |
| professionalism | integer | YES |  |  |
| communication | integer | YES |  |  |
| overall | integer | YES |  |  |
| comments | text | YES |  |  |
| flagged | boolean | YES | false |  |
| submitted_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| preceptor_name | text | YES |  |  |
| preceptor_email | text | YES |  |  |
| clinical_site | text | YES |  |  |
| shift_date | date | YES |  |  |
| clinical_skills_rating | integer | YES |  |  |
| professionalism_rating | integer | YES |  |  |
| communication_rating | integer | YES |  |  |
| overall_rating | integer | YES |  |  |
| strengths | text | YES |  |  |
| areas_for_improvement | text | YES |  |  |
| is_flagged | boolean | YES | false |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (`preceptor_feedback_internship_id_fkey`)
- `student_id` -> `students.id` (`preceptor_feedback_student_id_fkey`)

**Check Constraints:**
- `preceptor_feedback_communication_check`: `(((communication >= 1) AND (communication <= 5)))`
- `preceptor_feedback_overall_check`: `(((overall >= 1) AND (overall <= 5)))`
- `preceptor_feedback_professionalism_check`: `(((professionalism >= 1) AND (professionalism <= 5)))`
- `preceptor_feedback_clinical_skills_check`: `(((clinical_skills >= 1) AND (clinical_skills <= 5)))`

**Indexes:**
- `idx_preceptor_feedback_date`: `CREATE INDEX idx_preceptor_feedback_date ON public.preceptor_feedback USING btree (shift_date)`
- `idx_preceptor_feedback_flagged`: `CREATE INDEX idx_preceptor_feedback_flagged ON public.preceptor_feedback USING btree (flagged) WHERE (flagged = true)`
- `idx_preceptor_feedback_internship`: `CREATE INDEX idx_preceptor_feedback_internship ON public.preceptor_feedback USING btree (internship_id)`
- `idx_preceptor_feedback_student`: `CREATE INDEX idx_preceptor_feedback_student ON public.preceptor_feedback USING btree (student_id)`

**RLS Policies:**
- `Service role full access on preceptor_feedback` (ALL, permissive, roles: {service_role})

#### `internship_meetings`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_internship_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| meeting_type | text | NO |  |  |
| scheduled_date | date | YES |  |  |
| scheduled_time | time without time zone | YES |  |  |
| location | text | YES |  |  |
| attendees | text[] | YES |  |  |
| status | text | YES | 'scheduled'::text |  |
| completed_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| action_items | text[] | YES |  |  |
| follow_up_needed | boolean | YES | false |  |
| follow_up_date | date | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`internship_meetings_created_by_fkey`)
- `student_internship_id` -> `student_internships.id` (`internship_meetings_student_internship_id_fkey`)
- `student_id` -> `students.id` (`internship_meetings_student_id_fkey`)

**Indexes:**
- `idx_meetings_scheduled`: `CREATE INDEX idx_meetings_scheduled ON public.internship_meetings USING btree (scheduled_date)`
- `idx_meetings_student`: `CREATE INDEX idx_meetings_student ON public.internship_meetings USING btree (student_id)`

**RLS Policies:**
- `Authenticated can view meetings` (SELECT, permissive, roles: {public})
- `Service role manages meetings` (ALL, permissive, roles: {public})

### Scheduling & Availability

#### `instructor_availability`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | YES |  |  |
| date | date | NO |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| is_all_day | boolean | YES | false |  |
| notes | text | YES |  |  |
| recurrence_rule | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| source_template_id | uuid | YES |  | FK -> recurring_availability_templates.id |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`instructor_availability_instructor_id_fkey`)

**Unique Constraints:**
- `instructor_availability_instructor_id_date_start_time_key`: (date, start_time, instructor_id)

**Indexes:**
- `idx_availability_date`: `CREATE INDEX idx_availability_date ON public.instructor_availability USING btree (date)`
- `idx_availability_instructor`: `CREATE INDEX idx_availability_instructor ON public.instructor_availability USING btree (instructor_id)`
- `instructor_availability_instructor_id_date_start_time_key`: `CREATE UNIQUE INDEX instructor_availability_instructor_id_date_start_time_key ON public.instructor_availability USING btree (instructor_id, date, start_time)`

**RLS Policies:**
- `Admins can view all availability` (SELECT, permissive, roles: {public})
- `Users can delete own availability` (DELETE, permissive, roles: {public})
- `Users can insert own availability` (INSERT, permissive, roles: {public})
- `Users can manage own availability` (ALL, permissive, roles: {public})
- `Users can update own availability` (UPDATE, permissive, roles: {public})
- `Users can view availability` (SELECT, permissive, roles: {public})

#### `instructor_unavailability`

Added 2026-08-07 (Task Handoff Queue, [AVAILABILITY SYSTEM] + Josh Lomonaco tasks). `instructor_availability`/`recurring_availability_templates` store POSITIVE availability only — there was no way to mark a full-timer unavailable that beats the "full-time = default available" rule in `app/api/lab-management/instructor-availability`. Wired into that picker as of 2026-09-12 (Task Handoff Queue, [AVAILABILITY SYSTEM]) — app code only, no new migration. Self-edit UI shipped the same day at `/scheduling/unavailability` (lead_instructor+, matching the CRUD routes' write gate) — day/week blocks + recurring rules (open-ended or date-bounded).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  |  |
| created_by | uuid | YES |  |  |
| start_date | date | NO |  |  |
| end_date | date | NO |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| is_all_day | boolean | NO | true |  |
| reason | text | YES |  |  |
| notes | text | YES |  |  |
| source_template_id | uuid | YES |  | FK -> recurring_unavailability_templates.id |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`instructor_unavailability_instructor_id_fkey`)
- `created_by` -> `lab_users.id` (`instructor_unavailability_created_by_fkey`)
- `source_template_id` -> `recurring_unavailability_templates.id` (`instructor_unavailability_source_template_id_fkey`)

**Note:** two FK paths to `lab_users` (`instructor_id`, `created_by`) — mirrors the existing `recurring_availability_templates` pattern. Use explicit FK hints (`!instructor_unavailability_instructor_id_fkey`) on any future `.select()` embed.

**Indexes:**
- `idx_instructor_unavailability_instructor_dates`: `(instructor_id, start_date, end_date)`

**RLS Policies:**
- `read instructor unavailability` (SELECT) / `write instructor unavailability` (ALL) — service_role, or `lab_users.role IN ('instructor','lead_instructor','admin','superadmin')`.

#### `recurring_unavailability_templates`

Sibling of `recurring_availability_templates`, but `end_date` is nullable to support open-ended ("until turned off") recurring unavailability rules, alongside date-bounded ones. Count-bounded rules ("15 Thursdays") are expected to resolve to a concrete `end_date` client-side at creation, same as how the availability template expands to explicit dates.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  |  |
| created_by | uuid | YES |  |  |
| weekdays | integer[] | NO |  | 0=Sun..6=Sat |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| is_all_day | boolean | NO | true |  |
| frequency | text | NO | 'weekly' | CHECK IN ('weekly','biweekly') |
| start_date | date | NO |  |  |
| end_date | date | YES |  | NULL = open-ended |
| reason | text | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | NO | true |  |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`recurring_unavailability_templates_instructor_id_fkey`)
- `created_by` -> `lab_users.id` (`recurring_unavailability_templates_created_by_fkey`)

**Indexes:**
- `idx_recurring_unavailability_instructor`: `(instructor_id) WHERE is_active = true`

**RLS Policies:**
- `read recurring unavailability templates` (SELECT) / `write recurring unavailability templates` (ALL) — service_role, or `lab_users.role IN ('instructor','lead_instructor','admin','superadmin')`.

#### `open_shifts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| date | date | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| location | text | YES |  |  |
| department | text | YES |  |  |
| created_by | uuid | YES |  |  |
| min_instructors | integer | YES | 1 |  |
| max_instructors | integer | YES |  |  |
| is_filled | boolean | YES | false |  |
| is_cancelled | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| lab_day_id | uuid | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`open_shifts_lab_day_id_fkey`)
- `created_by` -> `lab_users.id` (`open_shifts_created_by_fkey`)

**Indexes:**
- `idx_open_shifts_lab_day`: `CREATE INDEX idx_open_shifts_lab_day ON public.open_shifts USING btree (lab_day_id)`
- `idx_shifts_created_by`: `CREATE INDEX idx_shifts_created_by ON public.open_shifts USING btree (created_by)`
- `idx_shifts_date`: `CREATE INDEX idx_shifts_date ON public.open_shifts USING btree (date)`

**RLS Policies:**
- `Admins can manage shifts` (ALL, permissive, roles: {public})
- `Directors can manage shifts` (ALL, permissive, roles: {public})
- `Everyone can view open shifts` (SELECT, permissive, roles: {public})

#### `shift_signups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| shift_id | uuid | YES |  |  |
| instructor_id | uuid | YES |  |  |
| signup_start_time | time without time zone | YES |  |  |
| signup_end_time | time without time zone | YES |  |  |
| is_partial | boolean | YES | false |  |
| status | text | YES | 'pending'::text |  |
| confirmed_by | uuid | YES |  |  |
| confirmed_at | timestamptz | YES |  |  |
| declined_reason | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`shift_signups_instructor_id_fkey`)
- `shift_id` -> `open_shifts.id` (`shift_signups_shift_id_fkey`)
- `confirmed_by` -> `lab_users.id` (`shift_signups_confirmed_by_fkey`)

**Unique Constraints:**
- `shift_signups_shift_id_instructor_id_key`: (shift_id, instructor_id)

**Check Constraints:**
- `shift_signups_status_check`: `((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'declined'::text, 'withdrawn'::text])))`

**Indexes:**
- `idx_signups_instructor`: `CREATE INDEX idx_signups_instructor ON public.shift_signups USING btree (instructor_id)`
- `idx_signups_shift`: `CREATE INDEX idx_signups_shift ON public.shift_signups USING btree (shift_id)`
- `idx_signups_status`: `CREATE INDEX idx_signups_status ON public.shift_signups USING btree (status)`
- `shift_signups_shift_id_instructor_id_key`: `CREATE UNIQUE INDEX shift_signups_shift_id_instructor_id_key ON public.shift_signups USING btree (shift_id, instructor_id)`

**RLS Policies:**
- `Admins can manage all signups` (ALL, permissive, roles: {public})
- `Users can manage own signups` (ALL, permissive, roles: {public})
- `Users can manage signups` (ALL, permissive, roles: {public})
- `Users can view signups` (SELECT, permissive, roles: {public})

#### `instructor_time_entries`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_email | text | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| clock_in | timestamptz | NO |  |  |
| clock_out | timestamptz | YES |  |  |
| status | text | YES | 'pending'::text |  |
| approved_by | text | YES |  |  |
| approved_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`instructor_time_entries_lab_day_id_fkey`)

**Check Constraints:**
- `instructor_time_entries_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))`

**Indexes:**
- `idx_time_entries_date`: `CREATE INDEX idx_time_entries_date ON public.instructor_time_entries USING btree (clock_in)`
- `idx_time_entries_instructor`: `CREATE INDEX idx_time_entries_instructor ON public.instructor_time_entries USING btree (instructor_email)`
- `idx_time_entries_lab_day`: `CREATE INDEX idx_time_entries_lab_day ON public.instructor_time_entries USING btree (lab_day_id)`
- `idx_time_entries_status`: `CREATE INDEX idx_time_entries_status ON public.instructor_time_entries USING btree (status)`

**RLS Policies:**
- `instructors_delete_time_entries` (DELETE, permissive, roles: {public})
- `instructors_insert_own_time_entries` (INSERT, permissive, roles: {public})
- `instructors_read_own_time_entries` (SELECT, permissive, roles: {public})
- `instructors_update_own_time_entries` (UPDATE, permissive, roles: {public})

#### `instructor_tasks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| assigned_by | uuid | YES |  |  |
| assigned_to | uuid | YES |  |  |
| due_date | date | YES |  |  |
| priority | text | YES | 'medium'::text |  |
| status | text | YES | 'pending'::text |  |
| completed_at | timestamptz | YES |  |  |
| completion_notes | text | YES |  |  |
| attachment_url | text | YES |  |  |
| related_link | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| completion_mode | text | YES | 'any'::text |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `assigned_to` -> `lab_users.id` (`instructor_tasks_assigned_to_fkey`)
- `created_by` -> `lab_users.id` (`instructor_tasks_created_by_fkey`)
- `assigned_by` -> `lab_users.id` (`instructor_tasks_assigned_by_fkey`)

**Check Constraints:**
- `instructor_tasks_completion_mode_check`: `((completion_mode = ANY (ARRAY['single'::text, 'any'::text, 'all'::text])))`
- `instructor_tasks_status_check`: `((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text])))`
- `instructor_tasks_priority_check`: `((priority = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text])))`

**Indexes:**
- `idx_instructor_tasks_assigned`: `CREATE INDEX idx_instructor_tasks_assigned ON public.instructor_tasks USING btree (assigned_to)`
- `idx_instructor_tasks_assigned_by`: `CREATE INDEX idx_instructor_tasks_assigned_by ON public.instructor_tasks USING btree (assigned_by)`
- `idx_instructor_tasks_assigned_status_due`: `CREATE INDEX idx_instructor_tasks_assigned_status_due ON public.instructor_tasks USING btree (assigned_to, status, due_date)`
- `idx_instructor_tasks_assigned_to`: `CREATE INDEX idx_instructor_tasks_assigned_to ON public.instructor_tasks USING btree (assigned_to)`
- `idx_instructor_tasks_assignee_status_due`: `CREATE INDEX idx_instructor_tasks_assignee_status_due ON public.instructor_tasks USING btree (assigned_to, status, due_date)`
- `idx_instructor_tasks_due`: `CREATE INDEX idx_instructor_tasks_due ON public.instructor_tasks USING btree (due_date)`
- `idx_instructor_tasks_due_date`: `CREATE INDEX idx_instructor_tasks_due_date ON public.instructor_tasks USING btree (due_date)`
- `idx_instructor_tasks_status`: `CREATE INDEX idx_instructor_tasks_status ON public.instructor_tasks USING btree (status)`
- `idx_tasks_assigned_by`: `CREATE INDEX idx_tasks_assigned_by ON public.instructor_tasks USING btree (assigned_by)`
- `idx_tasks_assigned_to`: `CREATE INDEX idx_tasks_assigned_to ON public.instructor_tasks USING btree (assigned_to)`
- `idx_tasks_status`: `CREATE INDEX idx_tasks_status ON public.instructor_tasks USING btree (status)`

**RLS Policies:**
- `Assigner can delete tasks` (DELETE, permissive, roles: {public})
- `Assigners can delete their tasks` (DELETE, permissive, roles: {public})
- `Task participants can update` (UPDATE, permissive, roles: {public})
- `Users can create tasks` (INSERT, permissive, roles: {public})
- `Users can update tasks they're involved in` (UPDATE, permissive, roles: {public})
- `Users can view all tasks` (SELECT, permissive, roles: {public})
- `Users can view tasks assigned to or by them` (SELECT, permissive, roles: {public})

#### `shift_swap_interest`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| swap_request_id | uuid | NO |  |  |
| interested_by | text | NO |  |  |
| status | text | YES | 'interested'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `swap_request_id` -> `shift_trade_requests.id` (`shift_swap_interest_swap_request_id_fkey`)

**Check Constraints:**
- `shift_swap_interest_status_check`: `((status = ANY (ARRAY['interested'::text, 'selected'::text, 'declined'::text])))`

**Indexes:**
- `idx_swap_interest_request`: `CREATE INDEX idx_swap_interest_request ON public.shift_swap_interest USING btree (swap_request_id)`
- `idx_swap_interest_user`: `CREATE INDEX idx_swap_interest_user ON public.shift_swap_interest USING btree (interested_by)`

**RLS Policies:**
- `Authenticated users manage swap interest` (ALL, permissive, roles: {public})

#### `shift_trade_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| requester_id | uuid | NO |  |  |
| requester_shift_id | uuid | NO |  |  |
| target_shift_id | uuid | YES |  |  |
| target_user_id | uuid | YES |  |  |
| status | text | NO | 'pending'::text |  |
| reason | text | YES |  |  |
| response_note | text | YES |  |  |
| approved_by | uuid | YES |  |  |
| approved_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `requester_shift_id` -> `open_shifts.id` (`shift_trade_requests_requester_shift_id_fkey`)
- `approved_by` -> `lab_users.id` (`shift_trade_requests_approved_by_fkey`)
- `target_user_id` -> `lab_users.id` (`shift_trade_requests_target_user_id_fkey`)
- `target_shift_id` -> `open_shifts.id` (`shift_trade_requests_target_shift_id_fkey`)
- `requester_id` -> `lab_users.id` (`shift_trade_requests_requester_id_fkey`)

**Check Constraints:**
- `shift_trade_requests_status_check`: `((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'declined'::text, 'approved'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_trade_requester`: `CREATE INDEX idx_trade_requester ON public.shift_trade_requests USING btree (requester_id)`
- `idx_trade_requester_shift`: `CREATE INDEX idx_trade_requester_shift ON public.shift_trade_requests USING btree (requester_shift_id)`
- `idx_trade_status`: `CREATE INDEX idx_trade_status ON public.shift_trade_requests USING btree (status)`
- `idx_trade_target_user`: `CREATE INDEX idx_trade_target_user ON public.shift_trade_requests USING btree (target_user_id)`

**RLS Policies:**
- `Authenticated users manage trades` (ALL, permissive, roles: {public})

#### `shift_trades`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| original_shift_id | uuid | NO |  |  |
| original_instructor_email | text | NO |  |  |
| accepting_instructor_email | text | YES |  |  |
| reason | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| approved_by | text | YES |  |  |
| approved_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `original_shift_id` -> `open_shifts.id` (`shift_trades_original_shift_id_fkey`)

**Check Constraints:**
- `shift_trades_status_check`: `((status = ANY (ARRAY['pending'::text, 'accepted'::text, 'approved'::text, 'declined'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_shift_trades_original_instructor`: `CREATE INDEX idx_shift_trades_original_instructor ON public.shift_trades USING btree (original_instructor_email)`
- `idx_shift_trades_shift`: `CREATE INDEX idx_shift_trades_shift ON public.shift_trades USING btree (original_shift_id)`
- `idx_shift_trades_status`: `CREATE INDEX idx_shift_trades_status ON public.shift_trades USING btree (status)`

#### `substitute_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| requester_email | text | NO |  |  |
| reason | text | NO |  |  |
| reason_details | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | text | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| review_notes | text | YES |  |  |
| covered_by | text | YES |  |  |
| covered_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`substitute_requests_lab_day_id_fkey`)

**Check Constraints:**
- `substitute_requests_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text, 'covered'::text])))`

**Indexes:**
- `idx_substitute_requests_lab_day`: `CREATE INDEX idx_substitute_requests_lab_day ON public.substitute_requests USING btree (lab_day_id)`
- `idx_substitute_requests_status`: `CREATE INDEX idx_substitute_requests_status ON public.substitute_requests USING btree (status)`

#### `team_availability_views`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| instructor_emails | text[] | NO |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_team_availability_creator`: `CREATE INDEX idx_team_availability_creator ON public.team_availability_views USING btree (created_by)`

**RLS Policies:**
- `Users can delete own team views` (DELETE, permissive, roles: {public})
- `Users can insert team views` (INSERT, permissive, roles: {public})
- `Users can view own team views` (SELECT, permissive, roles: {public})

#### `polls`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| mode | text | NO |  |  |
| start_date | date | NO |  |  |
| num_weeks | integer | NO |  |  |
| weekdays_only | boolean | YES | true |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| participant_link | text | NO |  |  |
| admin_link | text | NO |  |  |
| available_slots | jsonb | YES | '[]'::jsonb |  |
| scheduled_at | timestamp with time zone | YES |  |  |
| scheduled_end_at | timestamp with time zone | YES |  |  |
| google_event_id | text | YES |  |  |
| google_event_link | text | YES |  |  |

**Unique Constraints:**
- `polls_admin_link_key`: (admin_link)
- `polls_participant_link_key`: (participant_link)

**Check Constraints:**
- `polls_mode_check`: `((mode = ANY (ARRAY['individual'::text, 'group'::text])))`

**Indexes:**
- `idx_polls_admin_link`: `CREATE INDEX idx_polls_admin_link ON public.polls USING btree (admin_link)`
- `idx_polls_available_slots`: `CREATE INDEX idx_polls_available_slots ON public.polls USING gin (available_slots)`
- `idx_polls_participant_link`: `CREATE INDEX idx_polls_participant_link ON public.polls USING btree (participant_link)`
- `polls_admin_link_key`: `CREATE UNIQUE INDEX polls_admin_link_key ON public.polls USING btree (admin_link)`
- `polls_participant_link_key`: `CREATE UNIQUE INDEX polls_participant_link_key ON public.polls USING btree (participant_link)`

**RLS Policies:**
- `Allow delete for creators` (DELETE, permissive, roles: {public})
- `Anyone can view polls` (SELECT, permissive, roles: {public})
- `Authenticated users can create polls` (INSERT, permissive, roles: {public})

#### `submissions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| poll_id | uuid | YES |  |  |
| name | text | NO |  |  |
| email | text | NO |  |  |
| agency | text | NO |  |  |
| meeting_type | text | YES |  |  |
| availability | jsonb | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| respondent_role | text | YES |  |  |

**Foreign Keys:**
- `poll_id` -> `polls.id` (`submissions_poll_id_fkey`)

**Unique Constraints:**
- `submissions_poll_id_email_key`: (email, poll_id)

**Indexes:**
- `idx_submissions_email`: `CREATE INDEX idx_submissions_email ON public.submissions USING btree (email)`
- `idx_submissions_poll`: `CREATE INDEX idx_submissions_poll ON public.submissions USING btree (poll_id)`
- `idx_submissions_poll_id`: `CREATE INDEX idx_submissions_poll_id ON public.submissions USING btree (poll_id)`
- `idx_submissions_respondent_role`: `CREATE INDEX idx_submissions_respondent_role ON public.submissions USING btree (respondent_role)`
- `submissions_poll_id_email_key`: `CREATE UNIQUE INDEX submissions_poll_id_email_key ON public.submissions USING btree (poll_id, email)`

**RLS Policies:**
- `Allow delete submissions` (DELETE, permissive, roles: {public})
- `Anyone can insert submissions` (INSERT, permissive, roles: {public})
- `Anyone can view submissions` (SELECT, permissive, roles: {public})
- `Users can update their own submissions` (UPDATE, permissive, roles: {public})

### OSCE

#### `osce_events`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| subtitle | text | YES |  |  |
| slug | text | NO |  |  |
| description | text | YES |  |  |
| location | text | YES |  |  |
| start_date | date | NO |  |  |
| end_date | date | NO |  |  |
| max_observers_per_block | integer | YES | 4 |  |
| status | text | NO | 'draft'::text |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| event_pin | text | YES | 'OSCE2026'::text |  |
| checklist_state | jsonb | YES | '{}'::jsonb |  |
| cohort_id | uuid | YES |  | FK -> cohorts.id. Added 2026-09-14 for the repeatable creation-flow (roster auto-populate). Nullable — older events predating this column have no cohort link. |
| minutes_per_student | integer | NO | 32 (30 after 20261109_osce_student_invites.sql is applied) | Added 2026-09-14. Editable capacity default the roster-generation flow uses to derive per-block student capacity (block duration ÷ this value). See `osce_day_scenarios` below for the companion per-day scenario assignment. |
| first_slot_offset_min | integer | YES |  | PENDING migration `20261109_osce_student_invites.sql` (unapplied as of 2026-11-09). Minutes after block start that the first student's slot begins (0 or 15); NULL = not chosen, student invites disabled. |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`osce_events_cohort_id_fkey`)

**Unique Constraints:**
- `osce_events_slug_key`: (slug)

**Check Constraints:**
- `osce_events_status_check`: `((status = ANY (ARRAY['draft'::text, 'open'::text, 'closed'::text, 'archived'::text])))`

**Indexes:**
- `idx_osce_events_slug`: `CREATE INDEX idx_osce_events_slug ON public.osce_events USING btree (slug)`
- `idx_osce_events_status`: `CREATE INDEX idx_osce_events_status ON public.osce_events USING btree (status)`
- `osce_events_slug_key`: `CREATE UNIQUE INDEX osce_events_slug_key ON public.osce_events USING btree (slug)`
- `idx_osce_events_cohort`: `CREATE INDEX idx_osce_events_cohort ON public.osce_events USING btree (cohort_id)`

**RLS Policies:**
- `osce_events_service_role` (ALL, permissive, roles: {public})

#### `osce_day_scenarios`

Added 2026-09-14 (migration `20260914_osce_repeatable_setup.sql`). Which of
scenarios A-F run on Day 1 vs Day 2 of an event — drives the roster
generation flow's per-student scenario assignment and lets the creation UI
warn when a scenario is assigned to both days (an exam-security concern
when the two days aren't consecutive; see `app/admin/osce-events/[id]`
Students tab).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| event_id | uuid | NO |  | FK -> osce_events.id, ON DELETE CASCADE |
| day_number | integer | NO |  | `CHECK (day_number IN (1, 2))` |
| scenario | text | NO |  | `CHECK (scenario IN ('A','B','C','D','E','F'))` |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (`osce_day_scenarios_event_id_fkey`)

**Unique Constraints:**
- `osce_day_scenarios_event_id_day_number_scenario_key`: (event_id, day_number, scenario)

**Indexes:**
- `idx_osce_day_scenarios_event`: `CREATE INDEX idx_osce_day_scenarios_event ON public.osce_day_scenarios USING btree (event_id)`

**RLS Policies:**
- `osce_day_scenarios_all` (ALL, permissive, roles: {public})

#### `osce_time_blocks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| day_number | integer | NO |  |  |
| label | text | NO |  |  |
| date | date | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| max_observers | integer | YES | 4 |  |
| sort_order | integer | YES | 0 |  |
| event_id | uuid | NO |  |  |
| google_event_id | text | YES |  | Google Calendar event for this block on the host calendar (migration 20261021, OSCE CAL 1/4); NULL until created |
| calendar_error | text | YES |  | Last automatic calendar create/update/cancel failure for this block; cleared on next success (migration 20261022_osce_time_blocks_calendar_error, OSCE CAL 5) |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (`osce_time_blocks_event_id_fkey`)

**Check Constraints:**
- `osce_time_blocks_day_number_check`: `((day_number = ANY (ARRAY[1, 2])))`
- `valid_time_range`: `((end_time > start_time))`

**Indexes:**
- `idx_osce_time_blocks_event`: `CREATE INDEX idx_osce_time_blocks_event ON public.osce_time_blocks USING btree (event_id)`

#### `osce_observers`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| title | text | NO |  |  |
| agency | text | NO |  |  |
| email | text | NO |  | identity/login address |
| phone | text | YES |  |  |
| role | text | YES |  |  |
| agency_preference | boolean | YES | false |  |
| agency_preference_note | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| event_id | uuid | NO |  |  |
| contact_email | text | YES |  | correspondence address; invites use COALESCE(contact_email, email) (migration 20261001) |
| preferred_agency | text | YES |  | Canonical agency the evaluator asked to see (validated against agency_aliases at signup); migration 20261023 |
| preferred_student_name | text | YES |  | Free-text student the evaluator asked to see; migration 20261023 |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (`osce_observers_event_id_fkey`)

**Unique Constraints:**
- `osce_observers_event_email_unique`: (email, event_id)

**Indexes:**
- `idx_osce_observers_email`: `CREATE INDEX idx_osce_observers_email ON public.osce_observers USING btree (email)`
- `idx_osce_observers_event`: `CREATE INDEX idx_osce_observers_event ON public.osce_observers USING btree (event_id)`
- `osce_observers_event_email_unique`: `CREATE UNIQUE INDEX osce_observers_event_email_unique ON public.osce_observers USING btree (event_id, email)`

#### `agency_aliases`

Ben-editable map from the free-text spellings in `students.agency` to a canonical agency (migration `20261023_osce_agency_preference.sql`). `students.agency` is never rewritten; matching reads this map. Canonical `AMR/MedicWest` = dual-employed (matches either); `None` = no agency. RLS on, service_role policy only. Seeded with 12 rows from the 2026-10-14 triage map.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| alias | text | NO |  | unique on lower(btrim(alias)) |
| canonical | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

#### `osce_observer_blocks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| observer_id | uuid | NO |  |  |
| block_id | uuid | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| calendar_invite_sent_at | timestamptz | YES |  | Set when the registrant was added as a guest on the block event; cleared on cancel |
| calendar_invite_error | text | YES |  | Last failed invite/removal message (OSCE CAL 2/4); cleared on success |
| capacity_status | text | NO | 'confirmed' | 'confirmed' or 'standby' (CHECK). Signups past the block's max_observers are standby; promotion is manual from the admin view |

**Foreign Keys:**
- `observer_id` -> `osce_observers.id` (`osce_observer_blocks_observer_id_fkey`)
- `block_id` -> `osce_time_blocks.id` (`osce_observer_blocks_block_id_fkey`)

**Unique Constraints:**
- `unique_observer_block`: (block_id, observer_id)

**Indexes:**
- `idx_osce_observer_blocks_block`: `CREATE INDEX idx_osce_observer_blocks_block ON public.osce_observer_blocks USING btree (block_id)`
- `idx_osce_observer_blocks_observer`: `CREATE INDEX idx_osce_observer_blocks_observer ON public.osce_observer_blocks USING btree (observer_id)`
- `unique_observer_block`: `CREATE UNIQUE INDEX unique_observer_block ON public.osce_observer_blocks USING btree (observer_id, block_id)`

#### `osce_student_agencies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_name | text | NO |  |  |
| agency | text | NO |  |  |
| relationship | text | YES |  |  |
| event_id | uuid | NO |  |  |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (`osce_student_agencies_event_id_fkey`)

**Indexes:**
- `idx_osce_student_agencies_event`: `CREATE INDEX idx_osce_student_agencies_event ON public.osce_student_agencies USING btree (event_id)`

#### `osce_student_schedule`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| time_block_id | uuid | NO |  |  |
| student_name | text | NO |  |  |
| slot_number | integer | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| event_id | uuid | NO |  |  |
| google_event_id | text | YES |  | PENDING migration `20261109_osce_student_invites.sql`. Student's own calendar event on the OSCE host calendar. |
| invite_sent_at | timestamptz | YES |  | PENDING, same migration. |
| invite_error | text | YES |  | PENDING, same migration. |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (`osce_student_schedule_event_id_fkey`)
- `time_block_id` -> `osce_time_blocks.id` (`osce_student_schedule_time_block_id_fkey`)

**Unique Constraints:**
- `osce_student_schedule_time_block_id_slot_number_key`: (slot_number, time_block_id)

**Indexes:**
- `idx_osce_student_schedule_block`: `CREATE INDEX idx_osce_student_schedule_block ON public.osce_student_schedule USING btree (time_block_id)`
- `idx_osce_student_schedule_event`: `CREATE INDEX idx_osce_student_schedule_event ON public.osce_student_schedule USING btree (event_id)`
- `osce_student_schedule_time_block_id_slot_number_key`: `CREATE UNIQUE INDEX osce_student_schedule_time_block_id_slot_number_key ON public.osce_student_schedule USING btree (time_block_id, slot_number)`

### Case Studies

#### `case_studies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| chief_complaint | text | YES |  |  |
| category | text | YES |  |  |
| subcategory | text | YES |  |  |
| difficulty | text | YES | 'intermediate'::text |  |
| applicable_programs | text[] | YES | '{Paramedic}'::text[] |  |
| estimated_duration_minutes | integer | YES | 30 |  |
| patient_age | text | YES |  |  |
| patient_sex | text | YES |  |  |
| patient_weight | text | YES |  |  |
| patient_medical_history | text[] | YES |  |  |
| patient_medications | text[] | YES |  |  |
| patient_allergies | text | YES |  |  |
| dispatch_info | jsonb | YES | '{}'::jsonb | DispatchInfo: { call_type?, location?, additional_info? } |
| scene_info | jsonb | YES | '{}'::jsonb | SceneInfo: { scene_description?, safety_hazards?, additional_findings? } |
| phases | jsonb | NO | '[]'::jsonb | CasePhase[]: { id, title, presentation_text?, transition_text?, vitals?, physical_findings?, instructor_cues?, questions? } |
| variables | jsonb | YES | '{}'::jsonb | Record<string, unknown> for case customization |
| learning_objectives | text[] | YES | '{}'::text[] |  |
| critical_actions | text[] | YES | '{}'::text[] |  |
| common_errors | text[] | YES | '{}'::text[] |  |
| debrief_points | text[] | YES | '{}'::text[] |  |
| equipment_needed | text[] | YES | '{}'::text[] |  |
| author | text | YES |  |  |
| created_by | uuid | YES |  |  |
| visibility | text | YES | 'private'::text |  |
| is_verified | boolean | YES | false |  |
| flag_count | integer | YES | 0 |  |
| community_rating | numeric | YES | 0 |  |
| usage_count | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| is_published | boolean | YES | false |  |
| generated_by_ai | boolean | YES | false |  |
| generation_prompt | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| content_review_status | text | YES | 'not_applicable'::text |  |
| generation_brief_id | uuid | YES |  |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`case_studies_created_by_fkey`)
- `generation_brief_id` -> `case_briefs.id` (`case_studies_generation_brief_id_fkey`)

**Check Constraints:**
- `case_studies_content_review_status_check`: `((content_review_status = ANY (ARRAY['not_applicable'::text, 'pending_review'::text, 'approved'::text, 'changes_requested'::text, 'rejected'::text])))`
- `case_studies_difficulty_check`: `((difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text])))`
- `case_studies_visibility_check`: `((visibility = ANY (ARRAY['private'::text, 'program'::text, 'community'::text, 'official'::text])))`

**Indexes:**
- `idx_case_studies_category`: `CREATE INDEX idx_case_studies_category ON public.case_studies USING btree (category)`
- `idx_case_studies_created_by`: `CREATE INDEX idx_case_studies_created_by ON public.case_studies USING btree (created_by)`
- `idx_case_studies_difficulty`: `CREATE INDEX idx_case_studies_difficulty ON public.case_studies USING btree (difficulty)`
- `idx_case_studies_generated`: `CREATE INDEX idx_case_studies_generated ON public.case_studies USING btree (generated_by_ai) WHERE (generated_by_ai = true)`
- `idx_case_studies_is_active`: `CREATE INDEX idx_case_studies_is_active ON public.case_studies USING btree (is_active)`
- `idx_case_studies_published`: `CREATE INDEX idx_case_studies_published ON public.case_studies USING btree (is_published, is_active)`
- `idx_case_studies_review_status`: `CREATE INDEX idx_case_studies_review_status ON public.case_studies USING btree (content_review_status) WHERE (content_review_status <> 'not_applicable'::text)`
- `idx_case_studies_visibility`: `CREATE INDEX idx_case_studies_visibility ON public.case_studies USING btree (visibility)`

**RLS Policies:**
- `Anyone can read published cases` (SELECT, permissive, roles: {public})
- `Service role full access to case_studies` (ALL, permissive, roles: {public})

#### `case_practice_progress`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| case_id | uuid | NO |  |  |
| attempt_number | integer | NO | 1 |  |
| variant_seed | text | YES |  |  |
| current_phase | integer | YES | 0 |  |
| current_question | integer | YES | 0 |  |
| total_points | integer | YES | 0 |  |
| max_points | integer | YES | 0 |  |
| status | text | YES | 'in_progress'::text |  |
| responses | jsonb | YES | '[]'::jsonb | Array of student response objects |
| started_at | timestamptz | YES | now() |  |
| completed_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| practitioner_email | text | YES |  |  |

**Foreign Keys:**
- `case_id` -> `case_studies.id` (`case_practice_progress_case_id_fkey`)
- `student_id` -> `students.id` (`case_practice_progress_student_id_fkey`)

**Unique Constraints:**
- `case_practice_progress_student_id_case_id_attempt_number_key`: (case_id, student_id, attempt_number)

**Check Constraints:**
- `case_practice_progress_status_check`: `((status = ANY (ARRAY['in_progress'::text, 'completed'::text, 'abandoned'::text])))`

**Indexes:**
- `case_practice_progress_student_id_case_id_attempt_number_key`: `CREATE UNIQUE INDEX case_practice_progress_student_id_case_id_attempt_number_key ON public.case_practice_progress USING btree (student_id, case_id, attempt_number)`
- `idx_case_practice_case`: `CREATE INDEX idx_case_practice_case ON public.case_practice_progress USING btree (case_id)`
- `idx_case_practice_status`: `CREATE INDEX idx_case_practice_status ON public.case_practice_progress USING btree (status)`
- `idx_case_practice_student`: `CREATE INDEX idx_case_practice_student ON public.case_practice_progress USING btree (student_id)`

**RLS Policies:**
- `Service role full access to case_practice_progress` (ALL, permissive, roles: {public})

#### `case_responses`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| session_id | uuid | YES |  |  |
| case_id | uuid | NO |  |  |
| student_id | uuid | YES |  |  |
| student_email | text | YES |  |  |
| student_name | text | YES |  |  |
| student_initials | text | YES |  |  |
| phase_id | text | NO |  |  |
| question_id | text | NO |  |  |
| response | jsonb | YES |  |  |
| is_correct | boolean | YES |  |  |
| points_earned | integer | YES | 0 |  |
| time_taken_seconds | integer | YES |  |  |
| hints_used | integer | YES | 0 |  |
| attempt_number | integer | YES | 1 |  |
| submitted_at | timestamptz | YES | now() |  |
| practitioner_email | text | YES |  |  |

**Foreign Keys:**
- `session_id` -> `case_sessions.id` (`case_responses_session_id_fkey`)
- `student_id` -> `students.id` (`case_responses_student_id_fkey`)
- `case_id` -> `case_studies.id` (`case_responses_case_id_fkey`)

**Indexes:**
- `idx_case_responses_case_id`: `CREATE INDEX idx_case_responses_case_id ON public.case_responses USING btree (case_id)`
- `idx_case_responses_case_student`: `CREATE INDEX idx_case_responses_case_student ON public.case_responses USING btree (case_id, student_id)`
- `idx_case_responses_session_id`: `CREATE INDEX idx_case_responses_session_id ON public.case_responses USING btree (session_id)`
- `idx_case_responses_student_id`: `CREATE INDEX idx_case_responses_student_id ON public.case_responses USING btree (student_id)`

**RLS Policies:**
- `Service role full access to case_responses` (ALL, permissive, roles: {public})

#### `case_sessions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| case_id | uuid | NO |  |  |
| session_code | text | NO |  |  |
| instructor_email | text | NO |  |  |
| cohort_id | uuid | YES |  |  |
| status | text | YES | 'waiting'::text |  |
| current_phase | integer | YES | 0 |  |
| current_question | integer | YES | 0 |  |
| settings | jsonb | YES | '{"anonymous": false, "time_limit": null, "allow_hints": ... |  |
| started_at | timestamptz | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`case_sessions_cohort_id_fkey`)
- `case_id` -> `case_studies.id` (`case_sessions_case_id_fkey`)

**Unique Constraints:**
- `case_sessions_session_code_key`: (session_code)

**Check Constraints:**
- `case_sessions_status_check`: `((status = ANY (ARRAY['waiting'::text, 'active'::text, 'paused'::text, 'completed'::text, 'cancelled'::text])))`

**Indexes:**
- `case_sessions_session_code_key`: `CREATE UNIQUE INDEX case_sessions_session_code_key ON public.case_sessions USING btree (session_code)`
- `idx_case_sessions_case_id`: `CREATE INDEX idx_case_sessions_case_id ON public.case_sessions USING btree (case_id)`
- `idx_case_sessions_status`: `CREATE INDEX idx_case_sessions_status ON public.case_sessions USING btree (status)`

**RLS Policies:**
- `Service role full access to case_sessions` (ALL, permissive, roles: {public})

#### `case_analytics`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| case_id | uuid | NO |  |  |
| question_id | text | NO |  |  |
| phase_id | text | YES |  |  |
| total_attempts | integer | YES | 0 |  |
| correct_attempts | integer | YES | 0 |  |
| avg_time_seconds | numeric | YES | 0 |  |
| answer_distribution | jsonb | YES | '{}'::jsonb |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `case_id` -> `case_studies.id` (`case_analytics_case_id_fkey`)

**Unique Constraints:**
- `case_analytics_case_id_question_id_key`: (question_id, case_id)

**Indexes:**
- `case_analytics_case_id_question_id_key`: `CREATE UNIQUE INDEX case_analytics_case_id_question_id_key ON public.case_analytics USING btree (case_id, question_id)`
- `idx_case_analytics_case`: `CREATE INDEX idx_case_analytics_case ON public.case_analytics USING btree (case_id)`

**RLS Policies:**
- `Service role full access to case_analytics` (ALL, permissive, roles: {public})

#### `case_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| case_id | uuid | NO |  |  |
| cohort_id | uuid | NO |  |  |
| assigned_by | uuid | YES |  |  |
| due_date | timestamptz | YES |  |  |
| min_score_threshold | numeric | YES |  |  |
| grading_mode | text | YES | 'best_attempt'::text |  |
| gradebook_category | text | YES | 'Case Studies'::text |  |
| points_possible | integer | YES | 100 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`case_assignments_cohort_id_fkey`)
- `assigned_by` -> `lab_users.id` (`case_assignments_assigned_by_fkey`)
- `case_id` -> `case_studies.id` (`case_assignments_case_id_fkey`)

**Check Constraints:**
- `case_assignments_grading_mode_check`: `((grading_mode = ANY (ARRAY['best_attempt'::text, 'latest_attempt'::text, 'average'::text])))`

**Indexes:**
- `idx_case_assignments_case`: `CREATE INDEX idx_case_assignments_case ON public.case_assignments USING btree (case_id)`
- `idx_case_assignments_cohort`: `CREATE INDEX idx_case_assignments_cohort ON public.case_assignments USING btree (cohort_id)`

**RLS Policies:**
- `Service role full access to case_assignments` (ALL, permissive, roles: {public})

#### `case_briefs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| category | text | NO |  |  |
| subcategory | text | NO |  |  |
| difficulty | text | NO |  |  |
| programs | text[] | NO |  |  |
| scenario | text | NO |  |  |
| special_instructions | text | YES |  |  |
| batch_name | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| generated_case_id | uuid | YES |  |  |
| error_message | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `generated_case_id` -> `case_studies.id` (`case_briefs_generated_case_id_fkey`)

**Check Constraints:**
- `case_briefs_difficulty_check`: `((difficulty = ANY (ARRAY['beginner'::text, 'intermediate'::text, 'advanced'::text])))`
- `case_briefs_status_check`: `((status = ANY (ARRAY['pending'::text, 'generating'::text, 'generated'::text, 'failed'::text, 'skipped'::text])))`

**Indexes:**
- `idx_case_briefs_batch`: `CREATE INDEX idx_case_briefs_batch ON public.case_briefs USING btree (batch_name)`
- `idx_case_briefs_category`: `CREATE INDEX idx_case_briefs_category ON public.case_briefs USING btree (category)`
- `idx_case_briefs_status`: `CREATE INDEX idx_case_briefs_status ON public.case_briefs USING btree (status)`

**RLS Policies:**
- `case_briefs_service_role` (ALL, permissive, roles: {service_role})

#### `case_flags`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| case_id | uuid | NO |  |  |
| flagged_by | uuid | NO |  |  |
| reason | text | NO |  |  |
| details | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | uuid | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `flagged_by` -> `lab_users.id` (`case_flags_flagged_by_fkey`)
- `reviewed_by` -> `lab_users.id` (`case_flags_reviewed_by_fkey`)
- `case_id` -> `case_studies.id` (`case_flags_case_id_fkey`)

**Check Constraints:**
- `case_flags_status_check`: `((status = ANY (ARRAY['pending'::text, 'reviewed'::text, 'resolved'::text, 'dismissed'::text])))`
- `case_flags_reason_check`: `((reason = ANY (ARRAY['inaccurate'::text, 'inappropriate'::text, 'duplicate'::text, 'outdated'::text, 'other'::text])))`

**RLS Policies:**
- `Service role full access to case_flags` (ALL, permissive, roles: {public})

#### `case_reviews`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| case_id | uuid | NO |  |  |
| reviewed_by | uuid | NO |  |  |
| status | text | NO |  |  |
| notes | text | YES |  |  |
| reviewed_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `reviewed_by` -> `lab_users.id` (`case_reviews_reviewed_by_fkey`)
- `case_id` -> `case_studies.id` (`case_reviews_case_id_fkey`)

**Check Constraints:**
- `case_reviews_status_check`: `((status = ANY (ARRAY['approved'::text, 'rejected'::text, 'revision_needed'::text])))`

**RLS Policies:**
- `Service role full access to case_reviews` (ALL, permissive, roles: {public})

### Calendar Integration

#### `google_calendar_events`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| google_event_id | text | NO |  |  |
| source_type | text | NO |  |  |
| source_id | text | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| shift_id | uuid | YES |  |  |
| event_summary | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `google_calendar_events_user_email_source_type_source_id_key`: (source_id, user_email, source_type)

**Check Constraints:**
- `google_calendar_events_source_type_check`: `((source_type = ANY (ARRAY['station_assignment'::text, 'lab_day_role'::text, 'shift_signup'::text, 'site_visit'::text, 'osce_block'::text, 'osce_instructor'::text, 'schedule_block'::text, 'schedule_block_series'::text, 'poll_meeting'::text, 'lvfr_assignment'::text, 'general_lab'::text, 'pals_all_day'::text, 'pals_day'::text, 'lab_day_event'::text])))` — `lab_day_event` added by `20261003_widen_gcal_source_type_lab_day_event.sql` (day-level lab event on the shared calendar: `source_id = '{cohort_id}:{date}'`, one mirror row per guest sharing one `google_event_id`, `lab_day_id` NULL; `lib/lab-day-calendar-event.ts`, off by default); `lvfr_assignment` added by `20260706_widen_gcal_source_type_lvfr.sql`; `general_lab` added by `20260708_gcal_general_lab_source_type.sql` (the general-lab-default event, `source_id = lab_day_id`, for full-time paramedic instructors); `pals_all_day` added by `20260715_gcal_source_type_pals_all_day.sql` (**deprecated** all-day per-section model); `pals_day` added by `20260716_gcal_source_type_pals_day.sql` — the **current** PALS model: ONE SCHEDULED 08:30-16:30 block per REAL PALS course date, `source_id = '{cohort_id}:{date}'`, one per instructor per real PALS day (`lib/pals-all-day-sync.ts` → `syncPalsDayEvents`). The `syncPalsDayEvents` reconcile deletes all `pals_all_day` rows; `syncGeneralLabDefaults` now removes `general_lab` on `cert_course='pals'` + `is_archived` lab days (never creates them there). **Rule: any new `source_type` value in code MUST ship with a constraint-widening migration in the same commit.**

**Indexes:**
- `google_calendar_events_user_email_source_type_source_id_key`: `CREATE UNIQUE INDEX google_calendar_events_user_email_source_type_source_id_key ON public.google_calendar_events USING btree (user_email, source_type, source_id)`
- `idx_gcal_events_lab_day_id`: `CREATE INDEX idx_gcal_events_lab_day_id ON public.google_calendar_events USING btree (lab_day_id)`
- `idx_gcal_events_shift_id`: `CREATE INDEX idx_gcal_events_shift_id ON public.google_calendar_events USING btree (shift_id)`
- `idx_gcal_events_source`: `CREATE INDEX idx_gcal_events_source ON public.google_calendar_events USING btree (source_type, source_id)`
- `idx_gcal_events_user_email`: `CREATE INDEX idx_gcal_events_user_email ON public.google_calendar_events USING btree (user_email)`

**RLS Policies:**
- `Allow service role full access to google_calendar_events` (ALL, permissive, roles: {public})

#### `calendar_sync_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| run_at | timestamptz | NO | now() |  |
| run_type | text | NO | 'cron'::text |  |
| users_processed | integer | NO | 0 |  |
| events_created | integer | NO | 0 |  |
| events_updated | integer | NO | 0 |  |
| events_deleted | integer | NO | 0 |  |
| events_verified | integer | NO | 0 |  |
| failures | integer | NO | 0 |  |
| duration_ms | integer | YES |  |  |
| error_details | jsonb | YES | '[]'::jsonb |  |
| created_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `calendar_sync_log_run_type_check`: `((run_type = ANY (ARRAY['cron'::text, 'manual'::text])))`

**Indexes:**
- `idx_calendar_sync_log_run_at`: `CREATE INDEX idx_calendar_sync_log_run_at ON public.calendar_sync_log USING btree (run_at DESC)`

**RLS Policies:**
- `Allow service role full access to calendar_sync_log` (ALL, permissive, roles: {public})

#### `scheduled_exports`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| report_type | text | NO |  |  |
| schedule_type | text | NO |  |  |
| recipients | text[] | NO |  |  |
| is_active | boolean | YES | true |  |
| last_run_at | timestamptz | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| next_run_at | timestamptz | YES |  |  |

**Check Constraints:**
- `scheduled_exports_schedule_type_check`: `((schedule_type = ANY (ARRAY['weekly'::text, 'monthly'::text])))`

**Indexes:**
- `idx_scheduled_exports_active`: `CREATE INDEX idx_scheduled_exports_active ON public.scheduled_exports USING btree (is_active) WHERE (is_active = true)`
- `idx_scheduled_exports_created_by`: `CREATE INDEX idx_scheduled_exports_created_by ON public.scheduled_exports USING btree (created_by)`
- `idx_scheduled_exports_next_run`: `CREATE INDEX idx_scheduled_exports_next_run ON public.scheduled_exports USING btree (next_run_at)`

**RLS Policies:**
- `Admins can manage scheduled exports` (ALL, permissive, roles: {public})

### Tasks & Assignments

#### `assigned_tasks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| assigned_by_email | text | NO |  |  |
| assigned_to_email | text | NO |  |  |
| status | text | YES | 'pending'::text |  |
| priority | text | YES | 'medium'::text |  |
| due_date | date | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| completed_by_email | text | YES |  |  |
| related_url | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_assigned_tasks_by`: `CREATE INDEX idx_assigned_tasks_by ON public.assigned_tasks USING btree (assigned_by_email)`
- `idx_assigned_tasks_status`: `CREATE INDEX idx_assigned_tasks_status ON public.assigned_tasks USING btree (status) WHERE (status <> 'completed'::text)`
- `idx_assigned_tasks_to`: `CREATE INDEX idx_assigned_tasks_to ON public.assigned_tasks USING btree (assigned_to_email)`

**RLS Policies:**
- `Users see own tasks` (ALL, permissive, roles: {public})

#### `task_comments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| task_id | uuid | YES |  |  |
| author_id | uuid | YES |  |  |
| comment | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `author_id` -> `lab_users.id` (`task_comments_author_id_fkey`)
- `task_id` -> `instructor_tasks.id` (`task_comments_task_id_fkey`)

**Indexes:**
- `idx_task_comments_task`: `CREATE INDEX idx_task_comments_task ON public.task_comments USING btree (task_id)`
- `idx_task_comments_task_id`: `CREATE INDEX idx_task_comments_task_id ON public.task_comments USING btree (task_id)`

**RLS Policies:**
- `Users can add comments to their tasks` (INSERT, permissive, roles: {public})
- `Users can create comments` (INSERT, permissive, roles: {public})
- `Users can view comments on their tasks` (SELECT, permissive, roles: {public})
- `Users can view task comments` (SELECT, permissive, roles: {public})

#### `task_assignees`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| task_id | uuid | YES |  |  |
| assignee_id | uuid | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| status | text | YES | 'pending'::text |  |
| completion_notes | text | YES |  |  |

**Foreign Keys:**
- `assignee_id` -> `lab_users.id` (`task_assignees_assignee_id_fkey`)
- `task_id` -> `instructor_tasks.id` (`task_assignees_task_id_fkey`)

**Unique Constraints:**
- `task_assignees_task_id_assignee_id_key`: (task_id, assignee_id)

**Check Constraints:**
- `task_assignees_status_check`: `((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_task_assignees_assignee`: `CREATE INDEX idx_task_assignees_assignee ON public.task_assignees USING btree (assignee_id)`
- `idx_task_assignees_assignee_id`: `CREATE INDEX idx_task_assignees_assignee_id ON public.task_assignees USING btree (assignee_id)`
- `idx_task_assignees_status`: `CREATE INDEX idx_task_assignees_status ON public.task_assignees USING btree (status)`
- `idx_task_assignees_task`: `CREATE INDEX idx_task_assignees_task ON public.task_assignees USING btree (task_id)`
- `idx_task_assignees_task_id`: `CREATE INDEX idx_task_assignees_task_id ON public.task_assignees USING btree (task_id)`
- `task_assignees_task_id_assignee_id_key`: `CREATE UNIQUE INDEX task_assignees_task_id_assignee_id_key ON public.task_assignees USING btree (task_id, assignee_id)`

**RLS Policies:**
- `Users can create task assignees` (INSERT, permissive, roles: {public})
- `Users can delete task assignees` (DELETE, permissive, roles: {public})
- `Users can update task assignees` (UPDATE, permissive, roles: {public})
- `Users can view task assignees` (SELECT, permissive, roles: {public})

### Notifications & Communication

#### `notifications_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| type | text | NO |  |  |
| recipient_email | text | NO |  |  |
| recipient_name | text | YES |  |  |
| subject | text | YES |  |  |
| calendar_event_id | text | YES |  |  |
| calendar_event_link | text | YES |  |  |
| event_start_time | timestamptz | YES |  |  |
| event_end_time | timestamptz | YES |  |  |
| email_template | text | YES |  |  |
| email_body | text | YES |  |  |
| poll_id | uuid | YES |  |  |
| internship_id | uuid | YES |  |  |
| status | text | NO | 'sent'::text |  |
| error_message | text | YES |  |  |
| sent_by_email | text | NO |  |  |
| sent_by_name | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `poll_id` -> `polls.id` (`notifications_log_poll_id_fkey`)

**Check Constraints:**
- `notifications_log_status_check`: `((status = ANY (ARRAY['sent'::text, 'failed'::text, 'pending'::text])))`
- `notifications_log_type_check`: `((type = ANY (ARRAY['calendar_invite'::text, 'email'::text])))`

**Indexes:**
- `idx_notifications_log_created`: `CREATE INDEX idx_notifications_log_created ON public.notifications_log USING btree (created_at DESC)`
- `idx_notifications_log_poll`: `CREATE INDEX idx_notifications_log_poll ON public.notifications_log USING btree (poll_id)`
- `idx_notifications_log_recipient`: `CREATE INDEX idx_notifications_log_recipient ON public.notifications_log USING btree (recipient_email)`
- `idx_notifications_log_sent_by`: `CREATE INDEX idx_notifications_log_sent_by ON public.notifications_log USING btree (sent_by_email)`
- `idx_notifications_log_type`: `CREATE INDEX idx_notifications_log_type ON public.notifications_log USING btree (type)`

**RLS Policies:**
- `Users can insert notifications` (INSERT, permissive, roles: {public})
- `Users can read their own notifications` (SELECT, permissive, roles: {public})

#### `announcements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| message | text | NO |  |  |
| priority | text | YES | 'info'::text |  |
| audience | text | YES | 'all'::text |  |
| start_date | timestamptz | YES | now() |  |
| end_date | timestamptz | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| body | text | YES |  |  |
| target_audience | text | YES | 'all'::text |  |
| starts_at | timestamptz | YES | now() |  |
| ends_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `announcements_audience_check`: `((audience = ANY (ARRAY['all'::text, 'instructors'::text, 'students'::text])))`
- `announcements_priority_check`: `((priority = ANY (ARRAY['info'::text, 'warning'::text, 'critical'::text])))`

**Indexes:**
- `idx_announcements_active`: `CREATE INDEX idx_announcements_active ON public.announcements USING btree (is_active, starts_at, ends_at)`
- `idx_announcements_created_at`: `CREATE INDEX idx_announcements_created_at ON public.announcements USING btree (created_at DESC)`

**RLS Policies:**
- `announcements_delete` (DELETE, permissive, roles: {public})
- `announcements_insert` (INSERT, permissive, roles: {public})
- `announcements_read` (SELECT, permissive, roles: {authenticated})
- `announcements_select` (SELECT, permissive, roles: {public})
- `announcements_update` (UPDATE, permissive, roles: {public})

#### `announcement_reads`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| announcement_id | uuid | YES |  |  |
| user_email | text | NO |  |  |
| read_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `announcement_id` -> `announcements.id` (`announcement_reads_announcement_id_fkey`)

**Unique Constraints:**
- `announcement_reads_announcement_id_user_email_key`: (announcement_id, user_email)

**Indexes:**
- `announcement_reads_announcement_id_user_email_key`: `CREATE UNIQUE INDEX announcement_reads_announcement_id_user_email_key ON public.announcement_reads USING btree (announcement_id, user_email)`
- `idx_announcement_reads_announcement`: `CREATE INDEX idx_announcement_reads_announcement ON public.announcement_reads USING btree (announcement_id)`
- `idx_announcement_reads_user`: `CREATE INDEX idx_announcement_reads_user ON public.announcement_reads USING btree (user_email)`

**RLS Policies:**
- `announcement_reads_insert` (INSERT, permissive, roles: {public})
- `announcement_reads_select` (SELECT, permissive, roles: {public})
- `announcement_reads_upsert` (UPDATE, permissive, roles: {public})

#### `email_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | YES |  |  |
| to_email | text | NO |  |  |
| subject | text | NO |  |  |
| notification_type | text | YES |  |  |
| sent_at | timestamptz | YES | now() |  |
| template | text | YES |  |  |
| status | text | YES |  |  |
| resend_id | text | YES |  |  |
| error | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`email_log_user_id_fkey`)

**Indexes:**
- `idx_email_log_sent_at`: `CREATE INDEX idx_email_log_sent_at ON public.email_log USING btree (sent_at DESC)`
- `idx_email_log_user`: `CREATE INDEX idx_email_log_user ON public.email_log USING btree (user_id)`
- `idx_email_log_user_id`: `CREATE INDEX idx_email_log_user_id ON public.email_log USING btree (user_id)`

**RLS Policies:**
- `Service role can access email_log` (ALL, permissive, roles: {public})

#### `email_queue`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | YES |  |  |
| to_email | text | NO |  |  |
| subject | text | NO |  |  |
| body_html | text | NO |  |  |
| status | text | YES | 'pending'::text |  |
| attempts | integer | YES | 0 |  |
| sent_at | timestamptz | YES |  |  |
| error | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`email_queue_user_id_fkey`)

**Check Constraints:**
- `email_queue_status_check`: `((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text])))`

**Indexes:**
- `idx_email_queue_created_at`: `CREATE INDEX idx_email_queue_created_at ON public.email_queue USING btree (created_at)`
- `idx_email_queue_status`: `CREATE INDEX idx_email_queue_status ON public.email_queue USING btree (status)`
- `idx_email_queue_user_id`: `CREATE INDEX idx_email_queue_user_id ON public.email_queue USING btree (user_id)`

**RLS Policies:**
- `Service role can access email_queue` (ALL, permissive, roles: {public})

#### `email_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| subject | text | NO |  |  |
| body | text | NO |  |  |
| category | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_email_templates_category`: `CREATE INDEX idx_email_templates_category ON public.email_templates USING btree (category)`

#### `email_template_customizations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_key | text | NO |  |  |
| subject | text | YES |  |  |
| body_html | text | YES |  |  |
| is_active | boolean | YES | true |  |
| updated_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `email_template_customizations_template_key_key`: (template_key)

**Indexes:**
- `email_template_customizations_template_key_key`: `CREATE UNIQUE INDEX email_template_customizations_template_key_key ON public.email_template_customizations USING btree (template_key)`
- `idx_email_template_key`: `CREATE INDEX idx_email_template_key ON public.email_template_customizations USING btree (template_key)`

**RLS Policies:**
- `Admins can manage email templates` (ALL, permissive, roles: {public})

#### `broadcast_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| message | text | NO |  |  |
| audience_type | text | NO |  |  |
| audience_filter | jsonb | YES |  |  |
| recipient_count | integer | YES | 0 |  |
| delivery_method | text | NO |  |  |
| priority | text | YES | 'normal'::text |  |
| scheduled_at | timestamptz | YES |  |  |
| sent_at | timestamptz | YES |  |  |
| sent_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_broadcast_history_sent`: `CREATE INDEX idx_broadcast_history_sent ON public.broadcast_history USING btree (sent_at DESC)`

#### `webhooks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| url | text | NO |  |  |
| events | text[] | NO |  |  |
| secret | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

#### `webhook_deliveries`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| webhook_id | uuid | NO |  |  |
| event_type | text | NO |  |  |
| payload | jsonb | YES |  |  |
| response_status | integer | YES |  |  |
| response_body | text | YES |  |  |
| success | boolean | YES |  |  |
| retry_count | integer | YES | 0 |  |
| delivered_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `webhook_id` -> `webhooks.id` (`webhook_deliveries_webhook_id_fkey`)

**Indexes:**
- `idx_webhook_deliveries_date`: `CREATE INDEX idx_webhook_deliveries_date ON public.webhook_deliveries USING btree (delivered_at DESC)`
- `idx_webhook_deliveries_webhook`: `CREATE INDEX idx_webhook_deliveries_webhook ON public.webhook_deliveries USING btree (webhook_id)`

### Onboarding

#### `onboarding_assignment_summary`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| assignment_id | uuid | YES |  |  |
| instructor_email | text | YES |  |  |
| mentor_email | text | YES |  |  |
| assigned_by | text | YES |  |  |
| assignment_status | text | YES |  |  |
| start_date | date | YES |  |  |
| target_completion_date | date | YES |  |  |
| template_name | text | YES |  |  |
| instructor_name | text | YES |  |  |
| total_tasks | bigint | YES |  |  |
| completed_tasks | bigint | YES |  |  |
| in_progress_tasks | bigint | YES |  |  |
| required_tasks | bigint | YES |  |  |
| completed_required | bigint | YES |  |  |
| progress_pct | numeric | YES |  |  |

#### `onboarding_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | NO |  |  |
| instructor_email | text | NO |  |  |
| assigned_by | text | NO |  |  |
| mentor_email | text | YES |  |  |
| start_date | date | NO | CURRENT_DATE |  |
| target_completion_date | date | YES |  |  |
| status | text | YES | 'active'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| completed_at | timestamptz | YES |  |  |
| total_elapsed_days | integer | YES |  |  |
| instructor_type | text | YES | 'full_time'::text |  |
| actual_completion_date | date | YES |  |  |

**Foreign Keys:**
- `template_id` -> `onboarding_templates.id` (`onboarding_assignments_template_id_fkey`)

**Unique Constraints:**
- `onboarding_assignments_template_id_instructor_email_key`: (instructor_email, template_id)

**Check Constraints:**
- `onboarding_assignments_status_check`: `((status = ANY (ARRAY['active'::text, 'completed'::text, 'paused'::text, 'overdue'::text])))`
- `onboarding_assignments_instructor_type_check`: `((instructor_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'lab_only'::text, 'adjunct'::text])))`

**Indexes:**
- `idx_onboarding_assignments_instructor`: `CREATE INDEX idx_onboarding_assignments_instructor ON public.onboarding_assignments USING btree (instructor_email)`
- `idx_onboarding_assignments_status`: `CREATE INDEX idx_onboarding_assignments_status ON public.onboarding_assignments USING btree (status)`
- `onboarding_assignments_template_id_instructor_email_key`: `CREATE UNIQUE INDEX onboarding_assignments_template_id_instructor_email_key ON public.onboarding_assignments USING btree (template_id, instructor_email)`

**RLS Policies:**
- `Allow insert onboarding assignments` (INSERT, permissive, roles: {authenticated})
- `Allow read onboarding assignments` (SELECT, permissive, roles: {authenticated})
- `Allow update onboarding assignments` (UPDATE, permissive, roles: {authenticated})
- `admins_manage_assignments` (ALL, permissive, roles: {authenticated})
- `instructors_see_own_assignments` (SELECT, permissive, roles: {public})
- `mentors_see_mentee_assignments` (SELECT, permissive, roles: {public})
- `temp_allow_insert` (INSERT, permissive, roles: {authenticated})

#### `onboarding_benchmarks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| template_name | text | YES |  |  |
| total_completed | bigint | YES |  |  |
| avg_completion_days | numeric | YES |  |  |
| fastest_completion_days | integer | YES |  |  |
| slowest_completion_days | integer | YES |  |  |
| avg_ft_days | numeric | YES |  |  |
| avg_pt_days | numeric | YES |  |  |
| currently_active | bigint | YES |  |  |
| currently_overdue | bigint | YES |  |  |

#### `onboarding_events`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| event_type | text | NO |  |  |
| assignment_id | uuid | YES |  |  |
| task_id | uuid | YES |  |  |
| phase_id | uuid | YES |  |  |
| actor_email | text | NO |  |  |
| actor_role | text | YES |  |  |
| target_email | text | YES |  |  |
| metadata | jsonb | YES | '{}'::jsonb |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `assignment_id` -> `onboarding_assignments.id` (`onboarding_events_assignment_id_fkey`)
- `task_id` -> `onboarding_tasks.id` (`onboarding_events_task_id_fkey`)
- `phase_id` -> `onboarding_phases.id` (`onboarding_events_phase_id_fkey`)

**Check Constraints:**
- `onboarding_events_event_type_check`: `((event_type = ANY (ARRAY['assignment_created'::text, 'assignment_completed'::text, 'assignment_paused'::text, 'assignment_resumed'::text, 'task_started'::text, 'task_completed'::text, 'task_reopened'::text, 'task_blocked'::text, 'task_unblocked'::text, 'task_waived'::text, 'sign_off_requested'::text, 'sign_off_approved'::text, 'sign_off_rejected'::text, 'mentor_check_in'::text, 'observation_scheduled'::text, 'observation_completed'::text, 'escalation_triggered'::text, 'note_added'::text, 'phase_completed'::text, 'resource_accessed'::text])))`

**Indexes:**
- `idx_onboarding_events_actor`: `CREATE INDEX idx_onboarding_events_actor ON public.onboarding_events USING btree (actor_email)`
- `idx_onboarding_events_assignment`: `CREATE INDEX idx_onboarding_events_assignment ON public.onboarding_events USING btree (assignment_id)`
- `idx_onboarding_events_created`: `CREATE INDEX idx_onboarding_events_created ON public.onboarding_events USING btree (created_at)`
- `idx_onboarding_events_metadata`: `CREATE INDEX idx_onboarding_events_metadata ON public.onboarding_events USING gin (metadata)`
- `idx_onboarding_events_type`: `CREATE INDEX idx_onboarding_events_type ON public.onboarding_events USING btree (event_type)`

**RLS Policies:**
- `admins_see_all_events` (ALL, permissive, roles: {public})
- `users_see_own_events` (SELECT, permissive, roles: {public})

#### `onboarding_evidence`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| task_progress_id | uuid | NO |  |  |
| file_name | text | NO |  |  |
| file_type | text | YES |  |  |
| file_size_bytes | integer | YES |  |  |
| storage_path | text | NO |  |  |
| uploaded_by | text | NO |  |  |
| uploaded_at | timestamptz | YES | now() |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `task_progress_id` -> `onboarding_task_progress.id` (`onboarding_evidence_task_progress_id_fkey`)

**Indexes:**
- `idx_evidence_progress`: `CREATE INDEX idx_evidence_progress ON public.onboarding_evidence USING btree (task_progress_id)`

**RLS Policies:**
- `admins_manage_evidence` (ALL, permissive, roles: {public})
- `mentors_view_mentee_evidence` (SELECT, permissive, roles: {public})
- `users_manage_own_evidence` (ALL, permissive, roles: {public})

#### `onboarding_instructor_analytics`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| assignment_id | uuid | YES |  |  |
| instructor_email | text | YES |  |  |
| instructor_type | text | YES |  |  |
| start_date | date | YES |  |  |
| target_completion_date | date | YES |  |  |
| status | text | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| total_elapsed_days | integer | YES |  |  |
| instructor_name | text | YES |  |  |
| template_name | text | YES |  |  |
| total_tasks | bigint | YES |  |  |
| completed_tasks | bigint | YES |  |  |
| blocked_tasks | bigint | YES |  |  |
| total_time_spent_minutes | bigint | YES |  |  |
| avg_task_minutes | numeric | YES |  |  |
| avg_sign_off_turnaround_minutes | numeric | YES |  |  |
| max_sign_off_turnaround_minutes | integer | YES |  |  |
| total_reopens | bigint | YES |  |  |
| days_since_start | integer | YES |  |  |
| progress_pct | numeric | YES |  |  |

#### `onboarding_lane_progress`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| assignment_id | uuid | YES |  |  |
| instructor_email | text | YES |  |  |
| instructor_name | text | YES |  |  |
| lane | text | YES |  |  |
| total_tasks | bigint | YES |  |  |
| completed_tasks | bigint | YES |  |  |
| in_progress_tasks | bigint | YES |  |  |
| blocked_tasks | bigint | YES |  |  |
| progress_pct | numeric | YES |  |  |
| total_minutes_spent | bigint | YES |  |  |

#### `onboarding_phase_analytics`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| phase_id | uuid | YES |  |  |
| phase_name | text | YES |  |  |
| phase_number | integer | YES |  |  |
| instructor_email | text | YES |  |  |
| instructor_name | text | YES |  |  |
| instructor_type | text | YES |  |  |
| status | text | YES |  |  |
| elapsed_days | integer | YES |  |  |
| total_task_minutes | integer | YES |  |  |
| target_days_start | integer | YES |  |  |
| target_days_end | integer | YES |  |  |
| days_over_target | integer | YES |  |  |

#### `onboarding_phase_progress`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| assignment_id | uuid | NO |  |  |
| phase_id | uuid | NO |  |  |
| status | text | YES | 'pending'::text |  |
| started_at | timestamptz | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| elapsed_days | integer | YES |  |  |
| total_task_minutes | integer | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `assignment_id` -> `onboarding_assignments.id` (`onboarding_phase_progress_assignment_id_fkey`)
- `phase_id` -> `onboarding_phases.id` (`onboarding_phase_progress_phase_id_fkey`)

**Unique Constraints:**
- `onboarding_phase_progress_assignment_id_phase_id_key`: (phase_id, assignment_id)

**Check Constraints:**
- `onboarding_phase_progress_status_check`: `((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text])))`

**Indexes:**
- `onboarding_phase_progress_assignment_id_phase_id_key`: `CREATE UNIQUE INDEX onboarding_phase_progress_assignment_id_phase_id_key ON public.onboarding_phase_progress USING btree (assignment_id, phase_id)`

**RLS Policies:**
- `admins_manage_phase_progress` (ALL, permissive, roles: {public})
- `users_see_own_phase_progress` (SELECT, permissive, roles: {public})

#### `onboarding_phases`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | NO |  |  |
| name | text | NO |  |  |
| description | text | YES |  |  |
| sort_order | integer | NO | 0 |  |
| target_days_start | integer | YES | 0 |  |
| target_days_end | integer | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `template_id` -> `onboarding_templates.id` (`onboarding_phases_template_id_fkey`)

**Indexes:**
- `idx_onboarding_phases_template`: `CREATE INDEX idx_onboarding_phases_template ON public.onboarding_phases USING btree (template_id)`

**RLS Policies:**
- `admins_manage_phases` (ALL, permissive, roles: {public})
- `anyone_reads_phases` (SELECT, permissive, roles: {public})

#### `onboarding_task_dependencies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| task_id | uuid | NO |  |  |
| depends_on_task_id | uuid | NO |  |  |
| gate_type | text | NO | 'hard'::text |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `depends_on_task_id` -> `onboarding_tasks.id` (`onboarding_task_dependencies_depends_on_task_id_fkey`)
- `task_id` -> `onboarding_tasks.id` (`onboarding_task_dependencies_task_id_fkey`)

**Unique Constraints:**
- `onboarding_task_dependencies_task_id_depends_on_task_id_key`: (task_id, depends_on_task_id)

**Check Constraints:**
- `onboarding_task_dependencies_check`: `((task_id <> depends_on_task_id))`
- `onboarding_task_dependencies_gate_type_check`: `((gate_type = ANY (ARRAY['hard'::text, 'soft'::text])))`

**Indexes:**
- `onboarding_task_dependencies_task_id_depends_on_task_id_key`: `CREATE UNIQUE INDEX onboarding_task_dependencies_task_id_depends_on_task_id_key ON public.onboarding_task_dependencies USING btree (task_id, depends_on_task_id)`

**RLS Policies:**
- `admins_manage_dependencies` (ALL, permissive, roles: {public})
- `anyone_reads_dependencies` (SELECT, permissive, roles: {public})

#### `onboarding_task_progress`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| assignment_id | uuid | NO |  |  |
| task_id | uuid | NO |  |  |
| status | text | YES | 'pending'::text |  |
| started_at | timestamptz | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| signed_off_by | text | YES |  |  |
| signed_off_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| time_spent_minutes | integer | YES |  |  |
| reopened_count | integer | YES | 0 |  |
| sign_off_requested_at | timestamptz | YES |  |  |
| sign_off_turnaround_minutes | integer | YES |  |  |
| blocked_reason | text | YES |  |  |
| blocked_at | timestamptz | YES |  |  |
| unblocked_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `task_id` -> `onboarding_tasks.id` (`onboarding_task_progress_task_id_fkey`)
- `assignment_id` -> `onboarding_assignments.id` (`onboarding_task_progress_assignment_id_fkey`)

**Unique Constraints:**
- `onboarding_task_progress_assignment_id_task_id_key`: (task_id, assignment_id)

**Check Constraints:**
- `onboarding_task_progress_status_check`: `((status = ANY (ARRAY['pending'::text, 'in_progress'::text, 'completed'::text, 'waived'::text, 'blocked'::text])))`

**Indexes:**
- `idx_onboarding_task_progress_assignment`: `CREATE INDEX idx_onboarding_task_progress_assignment ON public.onboarding_task_progress USING btree (assignment_id)`
- `idx_onboarding_task_progress_status`: `CREATE INDEX idx_onboarding_task_progress_status ON public.onboarding_task_progress USING btree (status)`
- `onboarding_task_progress_assignment_id_task_id_key`: `CREATE UNIQUE INDEX onboarding_task_progress_assignment_id_task_id_key ON public.onboarding_task_progress USING btree (assignment_id, task_id)`

**RLS Policies:**
- `admins_manage_all_progress` (ALL, permissive, roles: {public})
- `instructors_manage_own_progress` (ALL, permissive, roles: {public})
- `mentors_view_mentee_progress` (SELECT, permissive, roles: {public})

#### `onboarding_task_with_dependencies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| progress_id | uuid | YES |  |  |
| assignment_id | uuid | YES |  |  |
| task_id | uuid | YES |  |  |
| status | text | YES |  |  |
| title | text | YES |  |  |
| lane | text | YES |  |  |
| requires_evidence | boolean | YES |  |  |
| requires_sign_off | boolean | YES |  |  |
| applicable_types | text[] | YES |  |  |
| depends_on_task_id | uuid | YES |  |  |
| gate_type | text | YES |  |  |
| dependency_title | text | YES |  |  |
| dependency_status | text | YES |  |  |
| is_blocked_by_dependency | boolean | YES |  |  |

#### `onboarding_tasks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| phase_id | uuid | NO |  |  |
| title | text | NO |  |  |
| description | text | YES |  |  |
| task_type | text | NO |  |  |
| resource_url | text | YES |  |  |
| sort_order | integer | NO | 0 |  |
| is_required | boolean | YES | true |  |
| estimated_minutes | integer | YES |  |  |
| requires_sign_off | boolean | YES | false |  |
| sign_off_role | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| lane | text | YES | 'operational'::text |  |
| applicable_types | text[] | YES | '{full_time,part_time,lab_only,adjunct}'::text[] |  |
| requires_evidence | boolean | YES | false |  |
| requires_director | boolean | YES | false |  |

**Foreign Keys:**
- `phase_id` -> `onboarding_phases.id` (`onboarding_tasks_phase_id_fkey`)

**Check Constraints:**
- `onboarding_tasks_sign_off_role_check`: `(((sign_off_role = ANY (ARRAY['admin'::text, 'mentor'::text, 'program_director'::text])) OR (sign_off_role IS NULL)))`
- `onboarding_tasks_task_type_check`: `((task_type = ANY (ARRAY['video'::text, 'document'::text, 'form'::text, 'sign_off'::text, 'checklist'::text, 'observation'::text, 'zoom_session'::text])))`
- `onboarding_tasks_lane_check`: `((lane = ANY (ARRAY['institutional'::text, 'operational'::text, 'mentorship'::text])))`

**Indexes:**
- `idx_onboarding_tasks_phase`: `CREATE INDEX idx_onboarding_tasks_phase ON public.onboarding_tasks USING btree (phase_id)`

**RLS Policies:**
- `admins_manage_tasks` (ALL, permissive, roles: {public})
- `anyone_reads_tasks` (SELECT, permissive, roles: {public})

#### `onboarding_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| instructor_type | text | YES | 'all'::text |  |
| is_active | boolean | YES | true |  |
| created_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `onboarding_templates_instructor_type_check`: `((instructor_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'lab_only'::text, 'adjunct'::text, 'all'::text])))`

**RLS Policies:**
- `admins_manage_templates` (ALL, permissive, roles: {public})
- `anyone_reads_active_templates` (SELECT, permissive, roles: {public})

### FROZEN: tables that belong to Josh's inventory app

> Last updated: 2026-10-19 (Task Handoff Queue "EQUIPMENT - decouple from Josh's inventory app"; read-only inventory, no data or schema change).

**Rule:** no migration in this repo may alter, rename, re-policy, migrate or drop any table below. Josh's inventory app reads and writes them directly. The future drop happens only after Josh confirms his app no longer points at this database and has moved them to his own Supabase project. This site will only link out to his app (link goes in the Admin nav during TRIM 6/7; URL supplied by Ben).

Counts and last write measured live 2026-10-19. "Our code" = any `.from()`/`rpc()` in `app/`, `lib/`, `components/`, `hooks/`, `scripts/`; no cron or page touches any of them beyond what is listed.

| Table | Rows | Last write | Our code touches it? |
|---|---|---|---|
| supply_items | 304 | 2026-09-18 | No |
| supply_categories | 1 | n/a | No |
| supply_barcodes, supply_notifications, supply_transactions | 0 | never | No |
| inventory_bins | 53 | 2026-04-20 | No |
| inventory_rooms | 5 | 2026-01-30 | No |
| inventory_locations | 2 | n/a | No |
| inventory_bin_contents, inventory_bin_transactions, inventory_containers, inventory_positions | 0 | n/a | No |
| bin_contents | 203 | 2026-04-20 | No |
| custody_checkouts, custody_checkout_items | 0 | never | No |
| filament_types | 12 | 2026-04-02 | No |
| filament_purchases, filament_adjustments | 2, 1 | n/a | No |
| equipment_categories | 11 | 2026-02-04 | No |
| equipment_assignments | 0 | never | No |
| equipment, equipment_checkouts, equipment_maintenance | 0 | never | Yes, only `app/api/admin/equipment/**` (admin/equipment rides the TRIM park/remove path) |
| equipment_items | 0 (84 inserted then deleted) | April 2026 | Yes, only `app/api/admin/equipment/maintenance/route.ts` |

**Not frozen (ours):** `lab_day_equipment` (22 rows), `lab_equipment_items`, `lab_equipment_tracking` are lab-day tables our code owns.

**Needs Ben/Josh confirmation before being added to the frozen list** (same section of this doc, look inventory-adjacent, zero references from our code): `library_*` (4 tables), `print_*` / `printers` / `printer_*` (3D printing), `access_*` (door access control).

### Equipment & Inventory

#### `equipment`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| category | text | YES |  |  |
| quantity | integer | YES | 1 |  |
| available_quantity | integer | YES | 1 |  |
| condition | text | YES | 'good'::text |  |
| location | text | YES |  |  |
| last_maintenance | date | YES |  |  |
| next_maintenance | date | YES |  |  |
| low_stock_threshold | integer | YES | 1 |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| maintenance_interval_days | integer | YES |  |  |
| is_out_of_service | boolean | YES | false |  |
| out_of_service_at | timestamptz | YES |  |  |
| out_of_service_reason | text | YES |  |  |

**Check Constraints:**
- `equipment_condition_check`: `((condition = ANY (ARRAY['new'::text, 'good'::text, 'fair'::text, 'poor'::text, 'out_of_service'::text])))`

**RLS Policies:**
- `equipment_read` (SELECT, permissive, roles: {authenticated})

#### `equipment_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| asset_tag | text | YES |  |  |
| serial_number | text | YES |  |  |
| category_id | uuid | YES |  |  |
| manufacturer | text | YES |  |  |
| model_number | text | YES |  |  |
| description | text | YES |  |  |
| status | text | YES | 'available'::text |  |
| condition | text | YES | 'good'::text |  |
| location_id | uuid | YES |  |  |
| purchase_date | date | YES |  |  |
| purchase_price | numeric | YES |  |  |
| warranty_expires | date | YES |  |  |
| last_maintenance_date | date | YES |  |  |
| next_maintenance_due | date | YES |  |  |
| assigned_to | text | YES |  |  |
| assigned_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |
| updated_by | uuid | YES |  |  |

**Foreign Keys:**
- `location_id` -> `locations.id` (`equipment_items_location_id_fkey`)
- `category_id` -> `equipment_categories.id` (`equipment_items_category_id_fkey`)

**Unique Constraints:**
- `equipment_items_asset_tag_key`: (asset_tag)

**Indexes:**
- `equipment_items_asset_tag_key`: `CREATE UNIQUE INDEX equipment_items_asset_tag_key ON public.equipment_items USING btree (asset_tag)`
- `idx_equipment_items_asset_tag`: `CREATE INDEX idx_equipment_items_asset_tag ON public.equipment_items USING btree (asset_tag)`
- `idx_equipment_items_assigned`: `CREATE INDEX idx_equipment_items_assigned ON public.equipment_items USING btree (assigned_to) WHERE (assigned_to IS NOT NULL)`
- `idx_equipment_items_category`: `CREATE INDEX idx_equipment_items_category ON public.equipment_items USING btree (category_id)`
- `idx_equipment_items_location`: `CREATE INDEX idx_equipment_items_location ON public.equipment_items USING btree (location_id)`
- `idx_equipment_items_status`: `CREATE INDEX idx_equipment_items_status ON public.equipment_items USING btree (status)`

**RLS Policies:**
- `Authenticated can read equipment` (SELECT, permissive, roles: {public})
- `Inventory admins can manage equipment` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `equipment_categories`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| parent_category_id | uuid | YES |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `parent_category_id` -> `equipment_categories.id` (`equipment_categories_parent_category_id_fkey`)

**Unique Constraints:**
- `equipment_categories_name_key`: (name)

**Indexes:**
- `equipment_categories_name_key`: `CREATE UNIQUE INDEX equipment_categories_name_key ON public.equipment_categories USING btree (name)`

**RLS Policies:**
- `Anyone can read equipment categories` (SELECT, permissive, roles: {public})
- `Inventory admins can manage equipment categories` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `equipment_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| equipment_item_id | uuid | NO |  |  |
| assigned_to_type | text | NO |  |  |
| assigned_to_name | text | NO |  |  |
| assigned_to_id | uuid | YES |  |  |
| assigned_by | uuid | YES |  |  |
| assigned_at | timestamptz | YES | now() |  |
| expected_return_date | date | YES |  |  |
| returned_at | timestamptz | YES |  |  |
| returned_to | uuid | YES |  |  |
| status | text | YES | 'active'::text |  |
| purpose | text | YES |  |  |
| condition_at_checkout | text | YES |  |  |
| condition_at_return | text | YES |  |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `equipment_item_id` -> `equipment_items.id` (`equipment_assignments_equipment_item_id_fkey`)

**Indexes:**
- `idx_equipment_assignments_item`: `CREATE INDEX idx_equipment_assignments_item ON public.equipment_assignments USING btree (equipment_item_id)`
- `idx_equipment_assignments_status`: `CREATE INDEX idx_equipment_assignments_status ON public.equipment_assignments USING btree (status) WHERE (status = 'active'::text)`

**RLS Policies:**
- `Authenticated can read equipment assignments` (SELECT, permissive, roles: {public})
- `Inventory admins can manage equipment assignments` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `equipment_checkouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| equipment_id | uuid | NO |  |  |
| lab_day_id | uuid | YES |  |  |
| quantity | integer | YES | 1 |  |
| checked_out_by | text | YES |  |  |
| checked_out_at | timestamptz | YES | now() |  |
| checked_in_at | timestamptz | YES |  |  |
| checked_in_by | text | YES |  |  |
| condition_on_return | text | YES |  |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`equipment_checkouts_lab_day_id_fkey`)
- `equipment_id` -> `equipment.id` (`equipment_checkouts_equipment_id_fkey`)

**Indexes:**
- `idx_equipment_checkouts_equipment`: `CREATE INDEX idx_equipment_checkouts_equipment ON public.equipment_checkouts USING btree (equipment_id)`
- `idx_equipment_checkouts_lab_day`: `CREATE INDEX idx_equipment_checkouts_lab_day ON public.equipment_checkouts USING btree (lab_day_id)`

#### `equipment_maintenance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| equipment_item_id | uuid | NO |  |  |
| maintenance_type | text | NO |  |  |
| description | text | NO |  |  |
| performed_by | text | YES |  |  |
| performed_at | date | NO |  |  |
| cost | numeric | YES |  |  |
| next_due_date | date | YES |  |  |
| parts_replaced | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |
| completed_by | uuid | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| scheduled_date | date | YES |  |  |
| completed_date | date | YES |  |  |
| status | text | YES | 'scheduled'::text |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `equipment_item_id` -> `equipment_items.id` (`equipment_maintenance_equipment_item_id_fkey`)

**Indexes:**
- `idx_equipment_maintenance_due`: `CREATE INDEX idx_equipment_maintenance_due ON public.equipment_maintenance USING btree (next_due_date) WHERE (next_due_date IS NOT NULL)`
- `idx_equipment_maintenance_equipment`: `CREATE INDEX idx_equipment_maintenance_equipment ON public.equipment_maintenance USING btree (equipment_item_id)`
- `idx_equipment_maintenance_item`: `CREATE INDEX idx_equipment_maintenance_item ON public.equipment_maintenance USING btree (equipment_item_id)`
- `idx_equipment_maintenance_next_due`: `CREATE INDEX idx_equipment_maintenance_next_due ON public.equipment_maintenance USING btree (next_due_date)`
- `idx_equipment_maintenance_scheduled`: `CREATE INDEX idx_equipment_maintenance_scheduled ON public.equipment_maintenance USING btree (scheduled_date)`
- `idx_equipment_maintenance_status`: `CREATE INDEX idx_equipment_maintenance_status ON public.equipment_maintenance USING btree (status)`

**RLS Policies:**
- `Authenticated can read equipment maintenance` (SELECT, permissive, roles: {public})
- `Inventory admins can manage equipment maintenance` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `bin_contents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| bin_id | uuid | NO |  |  |
| inventory_item_id | uuid | NO |  |  |
| quantity | integer | NO | 0 |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `bin_id` -> `inventory_bins.id` (`bin_contents_bin_id_fkey`)

**Unique Constraints:**
- `bin_contents_bin_id_inventory_item_id_key`: (inventory_item_id, bin_id)

**Check Constraints:**
- `bin_contents_quantity_check`: `((quantity >= 0))`

**Indexes:**
- `bin_contents_bin_id_inventory_item_id_key`: `CREATE UNIQUE INDEX bin_contents_bin_id_inventory_item_id_key ON public.bin_contents USING btree (bin_id, inventory_item_id)`

**RLS Policies:**
- `Authenticated can read bin contents` (SELECT, permissive, roles: {public})
- `Inventory admins can manage bin contents` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `custody_checkouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| item_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| quantity | integer | NO | 1 |  |
| checked_out_by | uuid | YES |  |  |
| checked_out_at | timestamptz | YES | now() |  |
| due_date | date | YES |  |  |
| returned_at | timestamptz | YES |  |  |
| returned_to | uuid | YES |  |  |
| quantity_returned | integer | YES |  |  |
| status | text | YES | 'checked_out'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`custody_checkouts_student_id_fkey`)

**Check Constraints:**
- `custody_checkouts_status_check`: `((status = ANY (ARRAY['checked_out'::text, 'returned'::text, 'overdue'::text, 'lost'::text])))`

**Indexes:**
- `idx_custody_checkouts_status`: `CREATE INDEX idx_custody_checkouts_status ON public.custody_checkouts USING btree (status)`
- `idx_custody_checkouts_student_id`: `CREATE INDEX idx_custody_checkouts_student_id ON public.custody_checkouts USING btree (student_id)`

**RLS Policies:**
- `Authenticated can read custody checkouts` (SELECT, permissive, roles: {public})
- `Inventory admins can manage custody checkouts` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `custody_checkout_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| custody_checkout_id | uuid | NO |  |  |
| inventory_item_id | uuid | NO |  |  |
| quantity_checked_out | integer | NO |  |  |
| quantity_returned | integer | YES | 0 |  |
| quantity_consumed | integer | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `custody_checkout_id` -> `custody_checkouts.id` (`custody_checkout_items_custody_checkout_id_fkey`)

**Check Constraints:**
- `custody_checkout_items_quantity_checked_out_check`: `((quantity_checked_out > 0))`
- `custody_checkout_items_quantity_returned_check`: `((quantity_returned >= 0))`

**RLS Policies:**
- `Authenticated can read custody checkout items` (SELECT, permissive, roles: {public})
- `Inventory admins can manage custody checkout items` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `filament_types`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| material | text | NO | 'PLA'::text |  |
| cost_per_unit | numeric | NO | 20.00 |  |
| unit_weight_grams | integer | NO | 1000 |  |
| cost_per_kg | numeric | YES |  |  |
| color | text | NO |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| quantity_grams | numeric | YES | 0 |  |
| low_stock_threshold_grams | integer | YES | 200 |  |
| is_archived | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| color_hex | text | YES |  |  |

**Indexes:**
- `idx_filament_types_active`: `CREATE INDEX idx_filament_types_active ON public.filament_types USING btree (is_active) WHERE (is_active = true)`

**RLS Policies:**
- `Anyone can view active filament types` (SELECT, permissive, roles: {public})
- `Operators can manage filaments` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `filament_purchases`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| filament_type_id | uuid | NO |  |  |
| purchase_date | date | NO | CURRENT_DATE |  |
| spool_count | integer | NO |  |  |
| grams_per_spool | integer | NO |  |  |
| total_grams | integer | YES |  |  |
| cost_per_spool | numeric | NO |  |  |
| total_cost | numeric | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `filament_type_id` -> `filament_types.id` (`filament_purchases_filament_type_id_fkey`)

**Indexes:**
- `idx_filament_purchases_filament`: `CREATE INDEX idx_filament_purchases_filament ON public.filament_purchases USING btree (filament_type_id)`

**RLS Policies:**
- `Operators can manage purchases` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `filament_adjustments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| filament_type_id | uuid | NO |  |  |
| adjustment_type | text | NO |  |  |
| grams | integer | NO |  |  |
| quantity_before | integer | NO |  |  |
| quantity_after | integer | NO |  |  |
| reason | text | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `filament_type_id` -> `filament_types.id` (`filament_adjustments_filament_type_id_fkey`)

**Check Constraints:**
- `filament_adjustments_adjustment_type_check`: `((adjustment_type = ANY (ARRAY['add'::text, 'remove'::text])))`
- `filament_adjustments_grams_check`: `((grams > 0))`

**Indexes:**
- `idx_filament_adjustments_created_at`: `CREATE INDEX idx_filament_adjustments_created_at ON public.filament_adjustments USING btree (created_at)`
- `idx_filament_adjustments_filament`: `CREATE INDEX idx_filament_adjustments_filament ON public.filament_adjustments USING btree (filament_type_id)`

**RLS Policies:**
- `Operators can manage adjustments` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `inventory_bin_contents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| bin_id | uuid | YES |  |  |
| item_id | uuid | YES |  |  |
| quantity | integer | NO | 0 |  |
| expiration_date | date | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `bin_id` -> `inventory_bins.id` (`inventory_bin_contents_bin_id_fkey`)

**Unique Constraints:**
- `inventory_bin_contents_bin_id_item_id_expiration_date_key`: (item_id, bin_id, expiration_date)

**Indexes:**
- `idx_bin_contents_bin_id`: `CREATE INDEX idx_bin_contents_bin_id ON public.inventory_bin_contents USING btree (bin_id)`
- `idx_bin_contents_item_id`: `CREATE INDEX idx_bin_contents_item_id ON public.inventory_bin_contents USING btree (item_id)`
- `inventory_bin_contents_bin_id_item_id_expiration_date_key`: `CREATE UNIQUE INDEX inventory_bin_contents_bin_id_item_id_expiration_date_key ON public.inventory_bin_contents USING btree (bin_id, item_id, expiration_date)`

#### `inventory_bin_transactions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| bin_content_id | uuid | YES |  |  |
| transaction_type | text | NO |  |  |
| quantity | integer | NO |  |  |
| performed_by | uuid | YES |  |  |
| reason | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `bin_content_id` -> `inventory_bin_contents.id` (`inventory_bin_transactions_bin_content_id_fkey`)

**Check Constraints:**
- `inventory_bin_transactions_transaction_type_check`: `((transaction_type = ANY (ARRAY['in'::text, 'out'::text, 'adjustment'::text, 'expired'::text])))`

#### `inventory_bins`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| bin_code | text | NO |  |  |
| location_id | uuid | YES |  |  |
| name | text | NO |  |  |
| description | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| barcode | text | YES |  |  |
| is_active | boolean | YES | true |  |
| inventory_item_id | uuid | YES |  |  |
| color | text | YES |  |  |
| notes | text | YES |  |  |
| bin_type | text | YES | 'single_item'::text |  |

**Foreign Keys:**
- `location_id` -> `inventory_locations.id` (`inventory_bins_location_id_fkey`)

**Unique Constraints:**
- `inventory_bins_bin_code_key`: (bin_code)

**Indexes:**
- `inventory_bins_bin_code_key`: `CREATE UNIQUE INDEX inventory_bins_bin_code_key ON public.inventory_bins USING btree (bin_code)`

**RLS Policies:**
- `Authenticated can read bins` (SELECT, permissive, roles: {public})
- `Inventory admins can manage bins` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `inventory_containers`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| room_id | uuid | NO |  |  |
| name | text | NO |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `room_id` -> `inventory_rooms.id` (`inventory_containers_room_id_fkey`)

**Indexes:**
- `idx_inventory_containers_room`: `CREATE INDEX idx_inventory_containers_room ON public.inventory_containers USING btree (room_id)`

#### `inventory_locations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `inventory_locations_name_key`: (name)

**Indexes:**
- `inventory_locations_name_key`: `CREATE UNIQUE INDEX inventory_locations_name_key ON public.inventory_locations USING btree (name)`

#### `inventory_positions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| container_id | uuid | NO |  |  |
| name | text | NO |  |  |
| qr_code_url | text | YES |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `container_id` -> `inventory_containers.id` (`inventory_positions_container_id_fkey`)

**Indexes:**
- `idx_inventory_positions_container`: `CREATE INDEX idx_inventory_positions_container ON public.inventory_positions USING btree (container_id)`

#### `inventory_rooms`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

#### `supply_barcodes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| barcode_value | text | NO |  |  |
| supply_item_id | uuid | YES |  |  |
| item_name | text | YES |  |  |
| ndc | text | YES |  |  |
| strength | text | YES |  |  |
| drug_form | text | YES |  |  |
| manufacturer | text | YES |  |  |
| default_item_type | text | YES | 'medication'::text |  |
| is_ndc | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `supply_item_id` -> `supply_items.id` (`supply_barcodes_supply_item_id_fkey`)

**Unique Constraints:**
- `supply_barcodes_barcode_value_key`: (barcode_value)

**Indexes:**
- `idx_supply_barcodes_item`: `CREATE INDEX idx_supply_barcodes_item ON public.supply_barcodes USING btree (supply_item_id)`
- `idx_supply_barcodes_value`: `CREATE INDEX idx_supply_barcodes_value ON public.supply_barcodes USING btree (barcode_value)`
- `supply_barcodes_barcode_value_key`: `CREATE UNIQUE INDEX supply_barcodes_barcode_value_key ON public.supply_barcodes USING btree (barcode_value)`

**RLS Policies:**
- `Inventory admins can manage supply barcodes` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `supply_categories`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| parent_category_id | uuid | YES |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `parent_category_id` -> `supply_categories.id` (`supply_categories_parent_category_id_fkey`)

**Unique Constraints:**
- `supply_categories_name_key`: (name)

**Indexes:**
- `supply_categories_name_key`: `CREATE UNIQUE INDEX supply_categories_name_key ON public.supply_categories USING btree (name)`

**RLS Policies:**
- `Anyone can read supply categories` (SELECT, permissive, roles: {public})
- `Inventory admins can manage supply categories` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `supply_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| sku | text | YES |  |  |
| category_id | uuid | YES |  |  |
| description | text | YES |  |  |
| item_type | text | NO | 'supply'::text |  |
| quantity | integer | NO | 0 |  |
| unit_of_measure | text | YES | 'each'::text |  |
| reorder_level | integer | YES | 5 |  |
| reorder_quantity | integer | YES | 50 |  |
| lot_number | text | YES |  |  |
| expiration_date | date | YES |  |  |
| expiration_warning_days | integer | YES | 30 |  |
| ndc | text | YES |  |  |
| strength | text | YES |  |  |
| drug_form | text | YES |  |  |
| manufacturer | text | YES |  |  |
| donor | text | YES |  |  |
| location_id | uuid | YES |  |  |
| bin_id | uuid | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |
| updated_by | uuid | YES |  |  |
| generic_name | text | YES |  |  |
| trade_name | text | YES |  |  |
| concentration | text | YES |  |  |
| purchase_url | text | YES |  |  |
| last_purchase_price | numeric | YES |  |  |

**Foreign Keys:**
- `location_id` -> `locations.id` (`supply_items_location_id_fkey`)
- `bin_id` -> `inventory_bins.id` (`supply_items_bin_id_fkey`)
- `category_id` -> `supply_categories.id` (`supply_items_category_id_fkey`)

**Unique Constraints:**
- `supply_items_sku_key`: (sku)

**Indexes:**
- `idx_supply_items_category`: `CREATE INDEX idx_supply_items_category ON public.supply_items USING btree (category_id)`
- `idx_supply_items_expiration`: `CREATE INDEX idx_supply_items_expiration ON public.supply_items USING btree (expiration_date) WHERE (expiration_date IS NOT NULL)`
- `idx_supply_items_low_stock`: `CREATE INDEX idx_supply_items_low_stock ON public.supply_items USING btree (quantity, reorder_level) WHERE (is_active = true)`
- `idx_supply_items_sku`: `CREATE INDEX idx_supply_items_sku ON public.supply_items USING btree (sku)`
- `idx_supply_items_type`: `CREATE INDEX idx_supply_items_type ON public.supply_items USING btree (item_type)`
- `supply_items_sku_key`: `CREATE UNIQUE INDEX supply_items_sku_key ON public.supply_items USING btree (sku)`

**RLS Policies:**
- `Authenticated can read supply items` (SELECT, permissive, roles: {public})
- `Inventory admins can manage supply items` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `supply_notifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| supply_item_id | uuid | YES |  |  |
| notification_type | text | NO |  |  |
| severity | text | YES | 'warning'::text |  |
| message | text | NO |  |  |
| acknowledged | boolean | YES | false |  |
| acknowledged_by | uuid | YES |  |  |
| acknowledged_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `supply_item_id` -> `supply_items.id` (`supply_notifications_supply_item_id_fkey`)

**RLS Policies:**
- `Inventory admins can manage supply notifications` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `supply_transactions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| supply_item_id | uuid | NO |  |  |
| transaction_type | text | NO |  |  |
| quantity_change | integer | NO |  |  |
| quantity_before | integer | NO |  |  |
| quantity_after | integer | NO |  |  |
| reason | text | YES |  |  |
| reference_id | uuid | YES |  |  |
| reference_type | text | YES |  |  |
| performed_by | uuid | YES |  |  |
| performed_at | timestamptz | YES | now() |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `supply_item_id` -> `supply_items.id` (`supply_transactions_supply_item_id_fkey`)

**Indexes:**
- `idx_supply_transactions_date`: `CREATE INDEX idx_supply_transactions_date ON public.supply_transactions USING btree (performed_at DESC)`
- `idx_supply_transactions_item`: `CREATE INDEX idx_supply_transactions_item ON public.supply_transactions USING btree (supply_item_id)`

**RLS Policies:**
- `Authenticated can read supply transactions` (SELECT, permissive, roles: {public})
- `Inventory admins can manage supply transactions` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `medications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| generic_name | text | YES |  |  |
| drug_class | text | YES |  |  |
| indications | text | YES |  |  |
| contraindications | text | YES |  |  |
| side_effects | text | YES |  |  |
| dosing | jsonb | YES | '{}'::jsonb |  |
| routes | text[] | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_medications_class`: `CREATE INDEX idx_medications_class ON public.medications USING btree (drug_class)`
- `idx_medications_name`: `CREATE INDEX idx_medications_name ON public.medications USING btree (name)`

### Library

#### `library_checkouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| library_copy_id | uuid | NO |  |  |
| student_id | uuid | NO |  |  |
| checked_out_by | uuid | YES |  |  |
| checked_out_at | timestamptz | YES | now() |  |
| due_date | date | NO |  |  |
| returned_at | timestamptz | YES |  |  |
| returned_to | uuid | YES |  |  |
| status | text | NO | 'active'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `library_copy_id` -> `library_copies.id` (`library_checkouts_library_copy_id_fkey`)
- `student_id` -> `students.id` (`library_checkouts_student_id_fkey`)

**Indexes:**
- `idx_library_checkouts_copy`: `CREATE INDEX idx_library_checkouts_copy ON public.library_checkouts USING btree (library_copy_id)`
- `idx_library_checkouts_due`: `CREATE INDEX idx_library_checkouts_due ON public.library_checkouts USING btree (due_date) WHERE (status = 'active'::text)`
- `idx_library_checkouts_status`: `CREATE INDEX idx_library_checkouts_status ON public.library_checkouts USING btree (status)`
- `idx_library_checkouts_student`: `CREATE INDEX idx_library_checkouts_student ON public.library_checkouts USING btree (student_id)`

**RLS Policies:**
- `Authenticated can read library checkouts` (SELECT, permissive, roles: {public})
- `Inventory admins can manage library checkouts` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `library_copies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| library_item_id | uuid | NO |  |  |
| barcode | text | NO |  |  |
| copy_number | integer | NO |  |  |
| status | text | NO | 'available'::text |  |
| condition | text | YES | 'good'::text |  |
| location | text | YES |  |  |
| notes | text | YES |  |  |
| needs_label | boolean | YES | false |  |
| label_printed_at | timestamptz | YES |  |  |
| label_printed_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `library_item_id` -> `library_items.id` (`library_copies_library_item_id_fkey`)

**Unique Constraints:**
- `library_copies_barcode_key`: (barcode)
- `library_copies_library_item_id_copy_number_key`: (copy_number, library_item_id)

**Indexes:**
- `idx_library_copies_barcode`: `CREATE INDEX idx_library_copies_barcode ON public.library_copies USING btree (barcode)`
- `idx_library_copies_item`: `CREATE INDEX idx_library_copies_item ON public.library_copies USING btree (library_item_id)`
- `idx_library_copies_status`: `CREATE INDEX idx_library_copies_status ON public.library_copies USING btree (status)`
- `library_copies_barcode_key`: `CREATE UNIQUE INDEX library_copies_barcode_key ON public.library_copies USING btree (barcode)`
- `library_copies_library_item_id_copy_number_key`: `CREATE UNIQUE INDEX library_copies_library_item_id_copy_number_key ON public.library_copies USING btree (library_item_id, copy_number)`

**RLS Policies:**
- `Authenticated can read library copies` (SELECT, permissive, roles: {public})
- `Inventory admins can manage library copies` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `library_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| isbn | text | YES |  |  |
| title | text | NO |  |  |
| author | text | YES |  |  |
| publisher | text | YES |  |  |
| edition | text | YES |  |  |
| publication_year | integer | YES |  |  |
| subject | text | YES |  |  |
| category | text | YES |  |  |
| cover_image_url | text | YES |  |  |
| description | text | YES |  |  |
| notes | text | YES |  |  |
| total_copies | integer | NO | 0 |  |
| available_copies | integer | NO | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `library_items_isbn_key`: (isbn)

**Indexes:**
- `idx_library_items_isbn`: `CREATE INDEX idx_library_items_isbn ON public.library_items USING btree (isbn)`
- `idx_library_items_title`: `CREATE INDEX idx_library_items_title ON public.library_items USING btree (title)`
- `library_items_isbn_key`: `CREATE UNIQUE INDEX library_items_isbn_key ON public.library_items USING btree (isbn)`

**RLS Policies:**
- `Authenticated can read library items` (SELECT, permissive, roles: {public})
- `Inventory admins can manage library items` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `library_scanning_sessions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| session_type | text | NO |  |  |
| user_id | uuid | NO |  |  |
| started_at | timestamptz | YES | now() |  |
| completed_at | timestamptz | YES |  |  |
| student_id | uuid | YES |  |  |
| due_date | date | YES |  |  |
| scanned_items | jsonb | YES | '[]'::jsonb |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`library_scanning_sessions_student_id_fkey`)

**RLS Policies:**
- `Inventory admins can manage scanning sessions` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

### 3D Printing

#### `print_failures`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| request_id | uuid | YES |  |  |
| printer_id | uuid | YES |  |  |
| filament_type_id | uuid | YES |  |  |
| failure_type | text | NO |  |  |
| description | text | NO |  |  |
| waste_grams | numeric | NO | 0 |  |
| waste_cost | numeric | YES |  |  |
| failed_at | timestamptz | YES | now() |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `filament_type_id` -> `filament_types.id` (`print_failures_filament_type_id_fkey`)
- `request_id` -> `print_requests.id` (`print_failures_request_id_fkey`)
- `printer_id` -> `printers.id` (`print_failures_printer_id_fkey`)

**Check Constraints:**
- `print_failures_failure_type_check`: `((failure_type = ANY (ARRAY['adhesion'::text, 'warping'::text, 'stringing'::text, 'layer_shift'::text, 'nozzle_clog'::text, 'power_loss'::text, 'file_error'::text, 'material_issue'::text, 'other'::text])))`

**RLS Policies:**
- `Operators can manage failures` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})
- `Users can view own request failures` (SELECT, permissive, roles: {public})

#### `print_notifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO |  |  |
| request_id | uuid | YES |  |  |
| type | text | NO |  |  |
| title | text | NO |  |  |
| message | text | NO |  |  |
| read_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `request_id` -> `print_requests.id` (`print_notifications_request_id_fkey`)

**Check Constraints:**
- `print_notifications_type_check`: `((type = ANY (ARRAY['status_change'::text, 'mention'::text, 'comment'::text, 'completion'::text])))`

**Indexes:**
- `idx_print_notifications_read_at`: `CREATE INDEX idx_print_notifications_read_at ON public.print_notifications USING btree (read_at) WHERE (read_at IS NULL)`
- `idx_print_notifications_user_id`: `CREATE INDEX idx_print_notifications_user_id ON public.print_notifications USING btree (user_id)`

**RLS Policies:**
- `Superadmins have full access` (ALL, permissive, roles: {public})
- `System can insert notifications` (INSERT, permissive, roles: {public})
- `Users can update own notifications` (UPDATE, permissive, roles: {public})
- `Users can view own notifications` (SELECT, permissive, roles: {public})

#### `print_request_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| request_id | uuid | NO |  |  |
| old_status | text | YES |  |  |
| new_status | text | NO |  |  |
| changed_by | uuid | YES |  |  |
| note | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `request_id` -> `print_requests.id` (`print_request_history_request_id_fkey`)

**Indexes:**
- `idx_print_request_history_request_id`: `CREATE INDEX idx_print_request_history_request_id ON public.print_request_history USING btree (request_id)`

**RLS Policies:**
- `Operators can view all history` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})
- `System can insert history` (INSERT, permissive, roles: {public})
- `Users can view own request history` (SELECT, permissive, roles: {public})

#### `print_request_materials`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| request_id | uuid | NO |  |  |
| filament_type_id | uuid | NO |  |  |
| estimated_grams | numeric | YES |  |  |
| estimated_cost | numeric | YES |  |  |
| actual_grams | numeric | YES |  |  |
| actual_cost | numeric | YES |  |  |
| sort_order | integer | NO | 0 |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `request_id` -> `print_requests.id` (`print_request_materials_request_id_fkey`)
- `filament_type_id` -> `filament_types.id` (`print_request_materials_filament_type_id_fkey`)

**Indexes:**
- `idx_print_request_materials_request_id`: `CREATE INDEX idx_print_request_materials_request_id ON public.print_request_materials USING btree (request_id)`

**RLS Policies:**
- `Operators can manage materials` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})
- `Users can view own request materials` (SELECT, permissive, roles: {public})

#### `print_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO |  |  |
| reorder_of | uuid | YES |  |  |
| title | text | NO |  |  |
| file_link | text | YES |  |  |
| file_url | text | YES |  |  |
| quantity | integer | NO | 1 |  |
| needed_by | date | YES |  |  |
| purpose | text | NO |  |  |
| department | text | NO |  |  |
| material_preference_id | uuid | YES |  |  |
| material_other | text | YES |  |  |
| special_instructions | text | YES |  |  |
| comparable_link | text | YES |  |  |
| comparable_value | numeric | YES |  |  |
| comparable_quantity | integer | YES | 1 |  |
| priority_score | integer | NO | 50 |  |
| status | text | NO | 'submitted'::text |  |
| operator_id | uuid | YES |  |  |
| acknowledged_at | timestamptz | YES |  |  |
| filament_type_id | uuid | YES |  |  |
| filament_grams | numeric | YES |  |  |
| print_cost | numeric | YES |  |  |
| estimated_print_minutes | integer | YES |  |  |
| sliced_at | timestamptz | YES |  |  |
| is_multi_material | boolean | YES | false |  |
| printer_id | uuid | YES |  |  |
| print_started_at | timestamptz | YES |  |  |
| print_eta | timestamptz | YES |  |  |
| quantity_completed | integer | YES |  |  |
| actual_print_minutes | integer | YES |  |  |
| actual_filament_grams | numeric | YES |  |  |
| final_print_cost | numeric | YES |  |  |
| savings | numeric | YES |  |  |
| quality_notes | text | YES |  |  |
| completion_photo_url | text | YES |  |  |
| completed_at | timestamptz | YES |  |  |
| delayed_at | timestamptz | YES |  |  |
| delay_reason | text | YES |  |  |
| total_waste_grams | numeric | YES | 0 |  |
| total_waste_cost | numeric | YES | 0 |  |
| picked_up_at | timestamptz | YES |  |  |
| cancelled_at | timestamptz | YES |  |  |
| cancellation_reason | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| cost_type | text | YES | 'cost_savings'::text |  |

**Foreign Keys:**
- `filament_type_id` -> `filament_types.id` (`print_requests_filament_type_id_fkey`)
- `printer_id` -> `printers.id` (`print_requests_printer_id_fkey`)
- `reorder_of` -> `print_requests.id` (`print_requests_reorder_of_fkey`)
- `material_preference_id` -> `filament_types.id` (`print_requests_material_preference_id_fkey`)

**Check Constraints:**
- `print_requests_purpose_check`: `((purpose = ANY (ARRAY['student'::text, 'administrative'::text])))`
- `print_requests_cost_type_check`: `((cost_type = ANY (ARRAY['cost_savings'::text, 'value_add'::text, 'rd_prototype'::text, 'gift_promotional'::text, 'maintenance_repair'::text])))`

**Indexes:**
- `idx_print_requests_cost_type`: `CREATE INDEX idx_print_requests_cost_type ON public.print_requests USING btree (cost_type)`
- `idx_print_requests_created_at`: `CREATE INDEX idx_print_requests_created_at ON public.print_requests USING btree (created_at DESC)`
- `idx_print_requests_operator_id`: `CREATE INDEX idx_print_requests_operator_id ON public.print_requests USING btree (operator_id)`
- `idx_print_requests_status`: `CREATE INDEX idx_print_requests_status ON public.print_requests USING btree (status)`
- `idx_print_requests_user_id`: `CREATE INDEX idx_print_requests_user_id ON public.print_requests USING btree (user_id)`

**RLS Policies:**
- `Operators can update requests` (UPDATE, permissive, roles: {public})
- `Operators can view all requests` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})
- `Users can create requests` (INSERT, permissive, roles: {public})
- `Users can update own pending requests` (UPDATE, permissive, roles: {public})
- `Users can view own requests` (SELECT, permissive, roles: {public})

#### `printer_hour_adjustments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| printer_id | uuid | NO |  |  |
| adjustment_type | text | NO |  |  |
| hours | numeric | NO |  |  |
| hours_before | numeric | NO |  |  |
| hours_after | numeric | NO |  |  |
| reason | text | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `printer_id` -> `printers.id` (`printer_hour_adjustments_printer_id_fkey`)

**Check Constraints:**
- `printer_hour_adjustments_hours_check`: `((hours > (0)::numeric))`
- `printer_hour_adjustments_adjustment_type_check`: `((adjustment_type = ANY (ARRAY['add'::text, 'remove'::text])))`

**Indexes:**
- `idx_printer_hour_adj_created`: `CREATE INDEX idx_printer_hour_adj_created ON public.printer_hour_adjustments USING btree (created_at)`
- `idx_printer_hour_adj_printer`: `CREATE INDEX idx_printer_hour_adj_printer ON public.printer_hour_adjustments USING btree (printer_id)`

**RLS Policies:**
- `Operators can manage hour adjustments` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `printer_maintenance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| printer_id | uuid | NO |  |  |
| maintenance_type | text | NO |  |  |
| description | text | NO |  |  |
| parts_replaced | text | YES |  |  |
| cost | numeric | YES |  |  |
| performed_by | text | YES |  |  |
| print_hours_at_service | numeric | YES |  |  |
| maintenance_date | date | NO | CURRENT_DATE |  |
| next_maintenance_due | date | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `printer_id` -> `printers.id` (`printer_maintenance_printer_id_fkey`)

**Check Constraints:**
- `printer_maintenance_maintenance_type_check`: `((maintenance_type = ANY (ARRAY['routine'::text, 'repair'::text, 'calibration'::text, 'cleaning'::text, 'upgrade'::text])))`

**RLS Policies:**
- `Anyone can view maintenance` (SELECT, permissive, roles: {public})
- `Operators can manage maintenance` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `printers`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| model | text | NO |  |  |
| location | text | YES |  |  |
| status | text | NO | 'active'::text |  |
| total_print_hours | numeric | YES | 0 |  |
| last_maintenance_date | timestamptz | YES |  |  |
| next_maintenance_date | timestamptz | YES |  |  |
| maintenance_interval_hours | integer | YES | 500 |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `printers_status_check`: `((status = ANY (ARRAY['active'::text, 'maintenance'::text, 'offline'::text])))`

**RLS Policies:**
- `Anyone can view printers` (SELECT, permissive, roles: {public})
- `Operators can manage printers` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

### Access Control

#### `access_cards`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| card_uid | text | NO |  |  |
| card_type | text | NO | 'standard'::text |  |
| label | text | YES |  |  |
| lab_user_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| visitor_name | text | YES |  |  |
| visitor_organization | text | YES |  |  |
| status | text | NO | 'active'::text |  |
| activated_at | timestamptz | YES | now() |  |
| deactivated_at | timestamptz | YES |  |  |
| expires_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`access_cards_student_id_fkey`)
- `lab_user_id` -> `lab_users.id` (`access_cards_lab_user_id_fkey`)

**Unique Constraints:**
- `access_cards_card_uid_key`: (card_uid)

**Check Constraints:**
- `access_cards_type_check`: `((card_type = ANY (ARRAY['standard'::text, 'master'::text, 'visitor'::text, 'temporary'::text])))`
- `access_cards_status_check`: `((status = ANY (ARRAY['active'::text, 'inactive'::text, 'lost'::text, 'revoked'::text])))`
- `access_cards_single_owner`: `(((( CASE WHEN (lab_user_id IS NOT NULL) THEN 1 ELSE 0 END + CASE WHEN (student_id IS NOT NULL) THEN 1 ELSE 0 END) + CASE WHEN (visitor_name IS NOT NULL) THEN 1 ELSE 0 END) <= 1))`

**Indexes:**
- `access_cards_card_uid_key`: `CREATE UNIQUE INDEX access_cards_card_uid_key ON public.access_cards USING btree (card_uid)`
- `idx_access_cards_active`: `CREATE INDEX idx_access_cards_active ON public.access_cards USING btree (is_active) WHERE (is_active = true)`
- `idx_access_cards_lab_user`: `CREATE INDEX idx_access_cards_lab_user ON public.access_cards USING btree (lab_user_id) WHERE (lab_user_id IS NOT NULL)`
- `idx_access_cards_status`: `CREATE INDEX idx_access_cards_status ON public.access_cards USING btree (status)`
- `idx_access_cards_student`: `CREATE INDEX idx_access_cards_student ON public.access_cards USING btree (student_id) WHERE (student_id IS NOT NULL)`
- `idx_access_cards_uid`: `CREATE INDEX idx_access_cards_uid ON public.access_cards USING btree (card_uid)`

**RLS Policies:**
- `Access admins can manage cards` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_devices`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| door_id | uuid | NO |  |  |
| device_name | text | NO |  |  |
| hardware_id | text | YES |  |  |
| ip_address | text | YES |  |  |
| firmware_version | text | YES |  |  |
| last_heartbeat_at | timestamptz | YES |  |  |
| last_sync_at | timestamptz | YES |  |  |
| is_online | boolean | YES | false |  |
| config_version | integer | YES | 1 |  |
| force_sync | boolean | YES | false |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |
| force_restart | boolean | YES | false |  |
| last_restart_requested_at | timestamptz | YES |  |  |
| last_restart_completed_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `door_id` -> `access_doors.id` (`access_devices_door_id_fkey`)

**Unique Constraints:**
- `access_devices_hardware_id_key`: (hardware_id)

**Indexes:**
- `access_devices_hardware_id_key`: `CREATE UNIQUE INDEX access_devices_hardware_id_key ON public.access_devices USING btree (hardware_id)`
- `idx_access_devices_active`: `CREATE INDEX idx_access_devices_active ON public.access_devices USING btree (is_active) WHERE (is_active = true)`
- `idx_access_devices_door`: `CREATE INDEX idx_access_devices_door ON public.access_devices USING btree (door_id)`
- `idx_access_devices_heartbeat`: `CREATE INDEX idx_access_devices_heartbeat ON public.access_devices USING btree (last_heartbeat_at)`
- `idx_access_devices_online`: `CREATE INDEX idx_access_devices_online ON public.access_devices USING btree (is_online)`

**RLS Policies:**
- `Access admins can manage devices` (ALL, permissive, roles: {public})
- `OPS users can view devices` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_device_heartbeats`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| access_device_id | uuid | NO |  |  |
| reported_at | timestamptz | NO | now() |  |
| ip_address | text | YES |  |  |
| cpu_temp_c | numeric | YES |  |  |
| memory_used_mb | integer | YES |  |  |
| disk_used_percent | integer | YES |  |  |
| uptime_seconds | bigint | YES |  |  |
| sqlite_record_count | integer | YES |  |  |
| firmware_version | text | YES |  |  |
| wifi_signal_dbm | integer | YES |  |  |

**Foreign Keys:**
- `access_device_id` -> `access_devices.id` (`access_device_heartbeats_access_device_id_fkey`)

**Indexes:**
- `idx_heartbeats_device`: `CREATE INDEX idx_heartbeats_device ON public.access_device_heartbeats USING btree (access_device_id)`
- `idx_heartbeats_time`: `CREATE INDEX idx_heartbeats_time ON public.access_device_heartbeats USING btree (reported_at DESC)`

**RLS Policies:**
- `Access admins can view heartbeats` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_doors`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| location | text | YES |  |  |
| location_id | uuid | YES |  |  |
| description | text | YES |  |  |
| status | text | NO | 'active'::text |  |
| unlock_duration_seconds | integer | NO | 5 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `location_id` -> `locations.id` (`access_doors_location_id_fkey`)

**Check Constraints:**
- `access_doors_status_check`: `((status = ANY (ARRAY['active'::text, 'disabled'::text, 'maintenance'::text])))`

**Indexes:**
- `idx_access_doors_active`: `CREATE INDEX idx_access_doors_active ON public.access_doors USING btree (is_active) WHERE (is_active = true)`
- `idx_access_doors_location`: `CREATE INDEX idx_access_doors_location ON public.access_doors USING btree (location_id) WHERE (location_id IS NOT NULL)`
- `idx_access_doors_status`: `CREATE INDEX idx_access_doors_status ON public.access_doors USING btree (status)`

**RLS Policies:**
- `Access admins can manage doors` (ALL, permissive, roles: {public})
- `OPS users can view doors` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_logs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| access_door_id | uuid | YES |  |  |
| access_device_id | uuid | YES |  |  |
| card_uid | text | YES |  |  |
| access_card_id | uuid | YES |  |  |
| result | text | NO |  |  |
| leaf | integer | YES |  |  |
| event_at | timestamptz | NO | now() |  |
| door_unlocked_at | timestamptz | YES |  |  |
| door_locked_at | timestamptz | YES |  |  |
| synced_at | timestamptz | YES |  |  |
| pi_event_id | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `access_door_id` -> `access_doors.id` (`access_logs_access_door_id_fkey`)
- `access_card_id` -> `access_cards.id` (`access_logs_access_card_id_fkey`)
- `access_device_id` -> `access_devices.id` (`access_logs_access_device_id_fkey`)

**Unique Constraints:**
- `access_logs_pi_event_id_key`: (pi_event_id)

**Check Constraints:**
- `access_logs_result_check`: `((result = ANY (ARRAY['granted'::text, 'denied_unknown_card'::text, 'denied_inactive_card'::text, 'denied_no_rule'::text, 'denied_schedule'::text, 'denied_expired'::text, 'denied_door_disabled'::text, 'rex_unlock'::text, 'door_held_open'::text, 'door_forced'::text])))`

**Indexes:**
- `access_logs_pi_event_id_key`: `CREATE UNIQUE INDEX access_logs_pi_event_id_key ON public.access_logs USING btree (pi_event_id)`
- `idx_access_logs_card`: `CREATE INDEX idx_access_logs_card ON public.access_logs USING btree (access_card_id)`
- `idx_access_logs_card_uid`: `CREATE INDEX idx_access_logs_card_uid ON public.access_logs USING btree (card_uid)`
- `idx_access_logs_door`: `CREATE INDEX idx_access_logs_door ON public.access_logs USING btree (access_door_id)`
- `idx_access_logs_event_at`: `CREATE INDEX idx_access_logs_event_at ON public.access_logs USING btree (event_at DESC)`
- `idx_access_logs_pi_event`: `CREATE INDEX idx_access_logs_pi_event ON public.access_logs USING btree (pi_event_id) WHERE (pi_event_id IS NOT NULL)`
- `idx_access_logs_result`: `CREATE INDEX idx_access_logs_result ON public.access_logs USING btree (result)`

**RLS Policies:**
- `Access admins can insert logs` (INSERT, permissive, roles: {public})
- `OPS users can view access logs` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| email | text | NO |  |  |
| name | text | YES |  |  |
| requested_role | text | YES | 'volunteer_instructor'::text |  |
| reason | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | text | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| denial_reason | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_access_requests_email`: `CREATE INDEX idx_access_requests_email ON public.access_requests USING btree (email)`
- `idx_access_requests_status`: `CREATE INDEX idx_access_requests_status ON public.access_requests USING btree (status)`

**RLS Policies:**
- `Service role full access` (ALL, permissive, roles: {public})

#### `access_rules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| access_card_id | uuid | NO |  |  |
| access_door_id | uuid | NO |  |  |
| access_schedule_id | uuid | YES |  |  |
| priority | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| valid_from | timestamptz | YES |  |  |
| valid_until | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**Foreign Keys:**
- `access_door_id` -> `access_doors.id` (`access_rules_access_door_id_fkey`)
- `access_schedule_id` -> `access_schedules.id` (`access_rules_access_schedule_id_fkey`)
- `access_card_id` -> `access_cards.id` (`access_rules_access_card_id_fkey`)

**Unique Constraints:**
- `access_rules_access_card_id_access_door_id_key`: (access_card_id, access_door_id)

**Indexes:**
- `access_rules_access_card_id_access_door_id_key`: `CREATE UNIQUE INDEX access_rules_access_card_id_access_door_id_key ON public.access_rules USING btree (access_card_id, access_door_id)`
- `idx_access_rules_active`: `CREATE INDEX idx_access_rules_active ON public.access_rules USING btree (is_active) WHERE (is_active = true)`
- `idx_access_rules_card`: `CREATE INDEX idx_access_rules_card ON public.access_rules USING btree (access_card_id)`
- `idx_access_rules_door`: `CREATE INDEX idx_access_rules_door ON public.access_rules USING btree (access_door_id)`

**RLS Policies:**
- `Access admins can manage rules` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `access_schedules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| monday | boolean | YES | true |  |
| tuesday | boolean | YES | true |  |
| wednesday | boolean | YES | true |  |
| thursday | boolean | YES | true |  |
| friday | boolean | YES | true |  |
| saturday | boolean | YES | false |  |
| sunday | boolean | YES | false |  |
| start_time | time without time zone | NO | '06:00:00'::time without time zone |  |
| end_time | time without time zone | NO | '22:00:00'::time without time zone |  |
| timezone | text | NO | 'America/Los_Angeles'::text |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |

**RLS Policies:**
- `Access admins can manage schedules` (ALL, permissive, roles: {public})
- `OPS users can view schedules` (SELECT, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `timer_display_tokens`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| token | text | NO | encode(gen_random_bytes(16), 'hex'::text) |  |
| room_name | text | NO |  |  |
| lab_room_id | uuid | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| last_used_at | timestamptz | YES |  |  |
| created_by | uuid | YES |  |  |
| timer_type | text | YES | 'fixed'::text |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (`timer_display_tokens_created_by_fkey`)

**Unique Constraints:**
- `timer_display_tokens_token_key`: (token)

**Check Constraints:**
- `timer_display_tokens_timer_type_check`: `((timer_type = ANY (ARRAY['fixed'::text, 'mobile'::text])))`

**Indexes:**
- `idx_timer_display_tokens_active`: `CREATE INDEX idx_timer_display_tokens_active ON public.timer_display_tokens USING btree (is_active)`
- `idx_timer_display_tokens_lab_room`: `CREATE INDEX idx_timer_display_tokens_lab_room ON public.timer_display_tokens USING btree (lab_room_id)`
- `idx_timer_display_tokens_token`: `CREATE INDEX idx_timer_display_tokens_token ON public.timer_display_tokens USING btree (token)`
- `timer_display_tokens_token_key`: `CREATE UNIQUE INDEX timer_display_tokens_token_key ON public.timer_display_tokens USING btree (token)`

**RLS Policies:**
- `Authenticated users can manage timer tokens` (ALL, permissive, roles: {authenticated})
- `Authenticated users can manage tokens` (ALL, permissive, roles: {authenticated})
- `Public read active tokens` (SELECT, permissive, roles: {public})

### Compliance & Certifications

> **REMOVED 2026-07-01** — `compliance_document_types` was dropped
> (migration `20260701_remove_expiry_compliance_tracker.sql`) along with the
> expiry-tracking "Compliance Tracker" (`/clinical/compliance-tracker`) —
> built on a wrong premise; Ben doesn't track document expirations. 9 rows
> (type definitions only, no student PII) backed up to
> `_backup_compliance_document_types_20260701050645` before drop. The kept
> Clinical Tracker (`/clinical/clinical-tracker`) lives in
> `student_compliance_docs` / `student_mce_modules`, unaffected.

#### `ce_records`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  |  |
| certification_id | uuid | NO |  |  |
| title | text | NO |  |  |
| provider | text | YES |  |  |
| hours | numeric | NO |  |  |
| category | text | YES |  |  |
| completion_date | date | NO |  |  |
| certificate_image_url | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`ce_records_instructor_id_fkey`)
- `certification_id` -> `instructor_certifications.id` (`ce_records_certification_id_fkey`)

**Indexes:**
- `idx_ce_records_certification`: `CREATE INDEX idx_ce_records_certification ON public.ce_records USING btree (certification_id)`
- `idx_ce_records_instructor`: `CREATE INDEX idx_ce_records_instructor ON public.ce_records USING btree (instructor_id)`

**RLS Policies:**
- `Allow all for ce_records` (ALL, permissive, roles: {public})

#### `ce_requirements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cert_type | text | NO |  |  |
| display_name | text | NO |  |  |
| issuing_body | text | NO |  |  |
| cycle_years | integer | NO | 2 |  |
| total_hours_required | integer | NO |  |  |
| category_requirements | jsonb | YES |  |  |
| notes | text | YES |  |  |
| source_url | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**RLS Policies:**
- `Allow all for ce_requirements` (ALL, permissive, roles: {public})

#### `cert_notifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| certification_id | uuid | NO |  |  |
| instructor_id | uuid | NO |  |  |
| notification_type | text | NO |  |  |
| sent_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (`cert_notifications_instructor_id_fkey`)
- `certification_id` -> `instructor_certifications.id` (`cert_notifications_certification_id_fkey`)

**Unique Constraints:**
- `cert_notifications_certification_id_notification_type_key`: (notification_type, certification_id)

**Indexes:**
- `cert_notifications_certification_id_notification_type_key`: `CREATE UNIQUE INDEX cert_notifications_certification_id_notification_type_key ON public.cert_notifications USING btree (certification_id, notification_type)`
- `idx_cert_notifications_cert`: `CREATE INDEX idx_cert_notifications_cert ON public.cert_notifications USING btree (certification_id)`

**RLS Policies:**
- `Allow all for cert_notifications` (ALL, permissive, roles: {public})

### Agencies & Affiliations

#### `agencies`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| abbreviation | text | YES |  |  |
| type | text | NO |  |  |
| address | text | YES |  |  |
| phone | text | YES |  |  |
| website | text | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| max_students_per_day | integer | YES | 2 |  |
| max_students_per_rotation | integer | YES |  |  |
| capacity_notes | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |
| clinical_coordinator_name | text | YES |  |  |
| clinical_coordinator_email | text | YES |  |  |

**Indexes:**
- `idx_agencies_capacity`: `CREATE INDEX idx_agencies_capacity ON public.agencies USING btree (max_students_per_day) WHERE (is_active = true)`

**RLS Policies:**
- `Allow all access to agencies` (ALL, permissive, roles: {public})
- `Allow read access to agencies` (SELECT, permissive, roles: {public})

#### `agency_contacts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| agency_id | uuid | YES |  |  |
| name | text | NO |  |  |
| title | text | YES |  |  |
| department | text | YES |  |  |
| email | text | YES |  |  |
| phone | text | YES |  |  |
| is_primary | boolean | YES | false |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `agency_id` -> `agencies.id` (`agency_contacts_agency_id_fkey`)

**RLS Policies:**
- `Authenticated can view contacts` (SELECT, permissive, roles: {public})
- `Service role manages contacts` (ALL, permissive, roles: {public})

#### `alumni`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| name | text | NO |  |  |
| email | text | YES |  |  |
| phone | text | YES |  |  |
| graduation_date | date | YES |  |  |
| program | text | YES |  |  |
| employer | text | YES |  |  |
| job_title | text | YES |  |  |
| employment_status | text | YES |  |  |
| continuing_education | text | YES |  |  |
| notes | text | YES |  |  |
| last_contact_date | date | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| first_name | text | YES |  |  |
| last_name | text | YES |  |  |
| cohort_id | uuid | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`alumni_student_id_fkey`)
- `cohort_id` -> `cohorts.id` (`alumni_cohort_id_fkey`)

**Indexes:**
- `idx_alumni_cohort`: `CREATE INDEX idx_alumni_cohort ON public.alumni USING btree (cohort_id)`
- `idx_alumni_program`: `CREATE INDEX idx_alumni_program ON public.alumni USING btree (program)`
- `idx_alumni_status`: `CREATE INDEX idx_alumni_status ON public.alumni USING btree (employment_status)`
- `idx_alumni_student`: `CREATE INDEX idx_alumni_student ON public.alumni USING btree (student_id)`

**RLS Policies:**
- `admin_all_alumni` (ALL, permissive, roles: {authenticated})

#### `affiliation_notifications_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| affiliation_id | uuid | NO |  |  |
| notification_type | text | NO |  |  |
| sent_date | date | NO | CURRENT_DATE |  |
| sent_at | timestamptz | YES | now() |  |
| recipients | text[] | YES |  |  |

**Foreign Keys:**
- `affiliation_id` -> `clinical_affiliations.id` (`affiliation_notifications_log_affiliation_id_fkey`)

**Indexes:**
- `idx_affiliation_notif_dedup`: `CREATE UNIQUE INDEX idx_affiliation_notif_dedup ON public.affiliation_notifications_log USING btree (affiliation_id, notification_type, sent_date)`

**RLS Policies:**
- `Authenticated users view notification logs` (ALL, permissive, roles: {public})

### Seating & Classrooms

#### `classrooms`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| rows | integer | NO |  |  |
| tables_per_row | integer | NO |  |  |
| seats_per_table | integer | NO |  |  |
| layout_config | jsonb | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**RLS Policies:**
- `Authenticated users can view classrooms` (SELECT, permissive, roles: {public})

#### `seat_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| seating_chart_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| table_number | integer | NO |  |  |
| seat_position | integer | NO |  |  |
| row_number | integer | NO |  |  |
| is_overflow | boolean | YES | false |  |
| is_manual_override | boolean | YES | false |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`seat_assignments_student_id_fkey`)
- `seating_chart_id` -> `seating_charts.id` (`seat_assignments_seating_chart_id_fkey`)

**Unique Constraints:**
- `seat_assignments_seating_chart_id_student_id_key`: (seating_chart_id, student_id)
- `seat_assignments_seating_chart_id_table_number_seat_positio_key`: (seating_chart_id, seat_position, table_number)

**Indexes:**
- `idx_seat_assignments_chart`: `CREATE INDEX idx_seat_assignments_chart ON public.seat_assignments USING btree (seating_chart_id)`
- `idx_seat_assignments_student`: `CREATE INDEX idx_seat_assignments_student ON public.seat_assignments USING btree (student_id)`
- `seat_assignments_seating_chart_id_student_id_key`: `CREATE UNIQUE INDEX seat_assignments_seating_chart_id_student_id_key ON public.seat_assignments USING btree (seating_chart_id, student_id)`
- `seat_assignments_seating_chart_id_table_number_seat_positio_key`: `CREATE UNIQUE INDEX seat_assignments_seating_chart_id_table_number_seat_positio_key ON public.seat_assignments USING btree (seating_chart_id, table_number, seat_position)`

**RLS Policies:**
- `Allow all deletes on seat assignments` (DELETE, permissive, roles: {public})
- `Allow all inserts on seat assignments` (INSERT, permissive, roles: {public})
- `Allow all updates on seat assignments` (UPDATE, permissive, roles: {public})
- `Authenticated users can view seat assignments` (SELECT, permissive, roles: {public})

#### `seating_charts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| cohort_id | uuid | YES |  |  |
| classroom_id | uuid | YES |  |  |
| name | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`seating_charts_cohort_id_fkey`)
- `classroom_id` -> `classrooms.id` (`seating_charts_classroom_id_fkey`)

**Indexes:**
- `idx_seating_charts_cohort`: `CREATE INDEX idx_seating_charts_cohort ON public.seating_charts USING btree (cohort_id)`

**RLS Policies:**
- `Allow all deletes on seating charts` (DELETE, permissive, roles: {public})
- `Allow all inserts on seating charts` (INSERT, permissive, roles: {public})
- `Allow all updates on seating charts` (UPDATE, permissive, roles: {public})
- `Authenticated users can view seating charts` (SELECT, permissive, roles: {public})

#### `seating_preferences`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| student_id | uuid | YES |  |  |
| other_student_id | uuid | YES |  |  |
| preference_type | text | YES |  |  |
| reason | text | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`seating_preferences_student_id_fkey`)
- `other_student_id` -> `students.id` (`seating_preferences_other_student_id_fkey`)

**Unique Constraints:**
- `seating_preferences_student_id_other_student_id_key`: (student_id, other_student_id)

**Check Constraints:**
- `seating_preferences_preference_type_check`: `((preference_type = ANY (ARRAY['avoid'::text, 'prefer_near'::text])))`

**Indexes:**
- `idx_seating_preferences_student`: `CREATE INDEX idx_seating_preferences_student ON public.seating_preferences USING btree (student_id)`
- `seating_preferences_student_id_other_student_id_key`: `CREATE UNIQUE INDEX seating_preferences_student_id_other_student_id_key ON public.seating_preferences USING btree (student_id, other_student_id)`

**RLS Policies:**
- `Allow all deletes on seating_preferences` (DELETE, permissive, roles: {public})
- `Allow all inserts on preferences` (INSERT, permissive, roles: {public})
- `Allow all updates on seating_preferences` (UPDATE, permissive, roles: {public})
- `Authenticated users can view preferences` (SELECT, permissive, roles: {public})

### Facilities & Resources

#### `departments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| abbreviation | text | NO |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `departments_abbreviation_key`: (abbreviation)
- `departments_name_key`: (name)

**Indexes:**
- `departments_abbreviation_key`: `CREATE UNIQUE INDEX departments_abbreviation_key ON public.departments USING btree (abbreviation)`
- `departments_name_key`: `CREATE UNIQUE INDEX departments_name_key ON public.departments USING btree (name)`

#### `bookable_resources`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| resource_type | text | YES |  |  |
| location | text | YES |  |  |
| capacity | integer | YES |  |  |
| requires_approval | boolean | YES | false |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

#### `resource_bookings`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| resource_id | uuid | NO |  |  |
| booked_by | text | NO |  |  |
| booking_date | date | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| purpose | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| approved_by | text | YES |  |  |
| approved_at | timestamptz | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `resource_id` -> `bookable_resources.id` (`resource_bookings_resource_id_fkey`)

**Check Constraints:**
- `resource_bookings_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_resource_bookings_date`: `CREATE INDEX idx_resource_bookings_date ON public.resource_bookings USING btree (booking_date)`
- `idx_resource_bookings_resource`: `CREATE INDEX idx_resource_bookings_resource ON public.resource_bookings USING btree (resource_id)`
- `idx_resource_bookings_status`: `CREATE INDEX idx_resource_bookings_status ON public.resource_bookings USING btree (status)`
- `idx_resource_bookings_time`: `CREATE INDEX idx_resource_bookings_time ON public.resource_bookings USING btree (start_time, end_time)`

#### `locations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| parent_id | uuid | YES |  |  |
| name | text | NO |  |  |
| qr_code | text | NO |  |  |
| full_path | text | YES |  |  |
| location_type | text | NO |  |  |
| description | text | YES |  |  |
| sort_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| created_by | uuid | YES |  |  |
| is_lab_room | boolean | YES | false |  |

**Foreign Keys:**
- `parent_id` -> `locations.id` (`locations_parent_id_fkey`)

**Unique Constraints:**
- `locations_qr_code_key`: (qr_code)

**Check Constraints:**
- `locations_location_type_check`: `((location_type = ANY (ARRAY['room'::text, 'cabinet'::text, 'shelf'::text, 'drawer'::text, 'cart'::text, 'bin_location'::text])))`

**Indexes:**
- `locations_qr_code_key`: `CREATE UNIQUE INDEX locations_qr_code_key ON public.locations USING btree (qr_code)`

**RLS Policies:**
- `Authenticated can read locations` (SELECT, permissive, roles: {public})
- `Inventory admins can manage locations` (ALL, permissive, roles: {public})
- `Superadmins have full access` (ALL, permissive, roles: {public})

#### `resources`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| category | text | YES |  |  |
| file_url | text | YES |  |  |
| external_url | text | YES |  |  |
| version | integer | YES | 1 |  |
| min_role | text | YES | 'instructor'::text |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| resource_type | text | YES |  |  |
| url | text | YES |  |  |
| file_path | text | YES |  |  |
| file_name | text | YES |  |  |
| file_size | integer | YES |  |  |
| uploaded_by | text | YES |  |  |
| linked_skill_ids | text[] | YES |  |  |
| linked_scenario_ids | text[] | YES |  |  |
| is_active | boolean | YES | true |  |

**Check Constraints:**
- `resources_category_check`: `((category = ANY (ARRAY['protocols'::text, 'skill_sheets'::text, 'policies'::text, 'forms'::text, 'other'::text])))`

**Indexes:**
- `idx_resources_active`: `CREATE INDEX idx_resources_active ON public.resources USING btree (is_active) WHERE (is_active = true)`
- `idx_resources_category`: `CREATE INDEX idx_resources_category ON public.resources USING btree (category)`
- `idx_resources_uploaded_by`: `CREATE INDEX idx_resources_uploaded_by ON public.resources USING btree (uploaded_by)`

**RLS Policies:**
- `Service role can do everything on resources` (ALL, permissive, roles: {public})

#### `resource_versions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| resource_id | uuid | YES |  |  |
| version | integer | YES |  |  |
| file_url | text | YES |  |  |
| uploaded_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| file_path | text | YES |  |  |
| file_name | text | YES |  |  |
| url | text | YES |  |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `resource_id` -> `resources.id` (`resource_versions_resource_id_fkey`)

**Indexes:**
- `idx_resource_versions_resource`: `CREATE INDEX idx_resource_versions_resource ON public.resource_versions USING btree (resource_id)`

**RLS Policies:**
- `Service role can do everything on resource_versions` (ALL, permissive, roles: {public})

### Evaluation & Assessment

#### `peer_evaluations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  |  |
| evaluator_id | uuid | NO |  |  |
| evaluated_id | uuid | NO |  |  |
| communication_score | integer | YES |  |  |
| teamwork_score | integer | YES |  |  |
| leadership_score | integer | YES |  |  |
| is_self_eval | boolean | YES | false |  |
| comments | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`peer_evaluations_lab_day_id_fkey`)
- `evaluator_id` -> `students.id` (`peer_evaluations_evaluator_id_fkey`)
- `evaluated_id` -> `students.id` (`peer_evaluations_evaluated_id_fkey`)

**Unique Constraints:**
- `peer_evaluations_lab_day_id_evaluator_id_evaluated_id_key`: (evaluator_id, lab_day_id, evaluated_id)

**Check Constraints:**
- `peer_evaluations_teamwork_score_check`: `(((teamwork_score >= 1) AND (teamwork_score <= 5)))`
- `peer_evaluations_leadership_score_check`: `(((leadership_score >= 1) AND (leadership_score <= 5)))`
- `peer_evaluations_communication_score_check`: `(((communication_score >= 1) AND (communication_score <= 5)))`

**Indexes:**
- `idx_peer_evaluations_evaluated`: `CREATE INDEX idx_peer_evaluations_evaluated ON public.peer_evaluations USING btree (evaluated_id)`
- `idx_peer_evaluations_lab_day`: `CREATE INDEX idx_peer_evaluations_lab_day ON public.peer_evaluations USING btree (lab_day_id)`
- `peer_evaluations_lab_day_id_evaluator_id_evaluated_id_key`: `CREATE UNIQUE INDEX peer_evaluations_lab_day_id_evaluator_id_evaluated_id_key ON public.peer_evaluations USING btree (lab_day_id, evaluator_id, evaluated_id)`

#### `summative_evaluation_scores`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| evaluation_id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| leadership_scene_score | integer | YES |  |  |
| patient_assessment_score | integer | YES |  |  |
| patient_management_score | integer | YES |  |  |
| interpersonal_score | integer | YES |  |  |
| integration_score | integer | YES |  |  |
| total_score | integer | YES |  |  |
| critical_criteria_failed | boolean | YES | false |  |
| critical_fails_mandatory | boolean | YES | false |  |
| critical_harmful_intervention | boolean | YES | false |  |
| critical_unprofessional | boolean | YES | false |  |
| critical_criteria_notes | text | YES |  |  |
| passed | boolean | YES |  |  |
| examiner_notes | text | YES |  |  |
| grading_complete | boolean | YES | false |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| feedback_provided | text | YES |  |  |
| graded_at | timestamptz | YES |  |  |
| graded_by | uuid | YES |  |  |

**Foreign Keys:**
- `graded_by` -> `lab_users.id` (`summative_evaluation_scores_graded_by_fkey`)
- `evaluation_id` -> `summative_evaluations.id` (`summative_evaluation_scores_evaluation_id_fkey`)
- `student_id` -> `students.id` (`summative_evaluation_scores_student_id_fkey`)

**Unique Constraints:**
- `summative_evaluation_scores_evaluation_id_student_id_key`: (evaluation_id, student_id)

**Indexes:**
- `idx_summative_scores_evaluation`: `CREATE INDEX idx_summative_scores_evaluation ON public.summative_evaluation_scores USING btree (evaluation_id)`
- `idx_summative_scores_student`: `CREATE INDEX idx_summative_scores_student ON public.summative_evaluation_scores USING btree (student_id)`
- `summative_evaluation_scores_evaluation_id_student_id_key`: `CREATE UNIQUE INDEX summative_evaluation_scores_evaluation_id_student_id_key ON public.summative_evaluation_scores USING btree (evaluation_id, student_id)`

**RLS Policies:**
- `Authenticated users can manage summative scores` (ALL, permissive, roles: {authenticated})

#### `summative_evaluations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| internship_id | uuid | YES |  |  |
| evaluation_date | date | NO |  |  |
| start_time | time without time zone | YES |  |  |
| examiner_name | text | NO |  |  |
| examiner_email | text | YES |  |  |
| location | text | YES |  |  |
| status | text | YES | 'in_progress'::text |  |
| notes | text | YES |  |  |
| created_by | uuid | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`summative_evaluations_cohort_id_fkey`)
- `created_by` -> `lab_users.id` (`summative_evaluations_created_by_fkey`)
- `scenario_id` -> `summative_scenarios.id` (`summative_evaluations_scenario_id_fkey`)
- `internship_id` -> `student_internships.id` (`summative_evaluations_internship_id_fkey`)

**Indexes:**
- `idx_summative_evaluations_cohort`: `CREATE INDEX idx_summative_evaluations_cohort ON public.summative_evaluations USING btree (cohort_id)`
- `idx_summative_evaluations_date`: `CREATE INDEX idx_summative_evaluations_date ON public.summative_evaluations USING btree (evaluation_date)`
- `idx_summative_evaluations_internship`: `CREATE INDEX idx_summative_evaluations_internship ON public.summative_evaluations USING btree (internship_id)`

**RLS Policies:**
- `Authenticated users can manage summative evaluations` (ALL, permissive, roles: {authenticated})

#### `summative_scenarios`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_number | integer | NO |  |  |
| title | text | NO |  |  |
| description | text | YES |  |  |
| patient_presentation | text | YES |  |  |
| expected_interventions | text[] | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| linked_scenario_id | uuid | YES |  |  |

**Foreign Keys:**
- `linked_scenario_id` -> `scenarios.id` (`summative_scenarios_linked_scenario_id_fkey`)

**Indexes:**
- `idx_summative_scenarios_linked`: `CREATE INDEX idx_summative_scenarios_linked ON public.summative_scenarios USING btree (linked_scenario_id)`
- `idx_summative_scenarios_number`: `CREATE UNIQUE INDEX idx_summative_scenarios_number ON public.summative_scenarios USING btree (scenario_number) WHERE (is_active = true)`

**RLS Policies:**
- `Authenticated users can read summative scenarios` (SELECT, permissive, roles: {authenticated})

#### `learning_plan_notes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| plan_id | uuid | NO |  |  |
| note | text | NO |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `plan_id` -> `learning_plans.id` (`learning_plan_notes_plan_id_fkey`)

**Indexes:**
- `idx_learning_plan_notes_plan`: `CREATE INDEX idx_learning_plan_notes_plan ON public.learning_plan_notes USING btree (plan_id)`

#### `learning_plans`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| goals | text | YES |  |  |
| accommodations | jsonb | YES | '[]'::jsonb |  |
| review_date | date | YES |  |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`learning_plans_student_id_fkey`)

**Indexes:**
- `idx_learning_plans_student`: `CREATE INDEX idx_learning_plans_student ON public.learning_plans USING btree (student_id)`

#### `program_outcomes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| program | text | YES |  |  |
| graduation_rate | numeric | YES |  |  |
| cert_pass_rate | numeric | YES |  |  |
| placement_rate | numeric | YES |  |  |
| avg_time_to_completion | integer | YES |  |  |
| report_date | date | YES | CURRENT_DATE |  |
| notes | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| year | integer | YES |  |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`program_outcomes_cohort_id_fkey`)

**Indexes:**
- `idx_program_outcomes_cohort`: `CREATE INDEX idx_program_outcomes_cohort ON public.program_outcomes USING btree (cohort_id)`
- `idx_program_outcomes_year`: `CREATE INDEX idx_program_outcomes_year ON public.program_outcomes USING btree (year)`

#### `program_requirements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| program | text | NO |  |  |
| requirement_type | text | NO |  |  |
| category | text | YES |  |  |
| required_value | integer | NO | 0 |  |
| version | integer | YES | 1 |  |
| effective_date | date | YES | CURRENT_DATE |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `program_requirements_program_check`: `((program = ANY (ARRAY['paramedic'::text, 'aemt'::text, 'emt'::text])))`
- `program_requirements_requirement_type_check`: `((requirement_type = ANY (ARRAY['clinical_hours'::text, 'skills'::text, 'scenarios'::text])))`

**Indexes:**
- `idx_program_requirements_program`: `CREATE INDEX idx_program_requirements_program ON public.program_requirements USING btree (program)`
- `idx_program_requirements_type`: `CREATE INDEX idx_program_requirements_type ON public.program_requirements USING btree (requirement_type)`

#### `protocol_completions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| protocol_category | text | NO |  |  |
| case_count | integer | YES | 1 |  |
| completed_at | timestamptz | YES | now() |  |
| logged_by | uuid | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`protocol_completions_student_id_fkey`)
- `logged_by` -> `lab_users.id` (`protocol_completions_logged_by_fkey`)

**Check Constraints:**
- `protocol_completions_protocol_category_check`: `((protocol_category = ANY (ARRAY['cardiac'::text, 'respiratory'::text, 'trauma'::text, 'medical'::text, 'pediatric'::text, 'obstetric'::text, 'behavioral'::text, 'other'::text])))`

**Indexes:**
- `idx_protocol_completions_category`: `CREATE INDEX idx_protocol_completions_category ON public.protocol_completions USING btree (protocol_category)`
- `idx_protocol_completions_student`: `CREATE INDEX idx_protocol_completions_student ON public.protocol_completions USING btree (student_id)`

**RLS Policies:**
- `protocol_completions_delete_policy` (DELETE, permissive, roles: {public})
- `protocol_completions_insert_policy` (INSERT, permissive, roles: {public})
- `protocol_completions_select_policy` (SELECT, permissive, roles: {public})
- `protocol_completions_update_policy` (UPDATE, permissive, roles: {public})

#### `ekg_warmup_scores`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| score | integer | NO |  |  |
| max_score | integer | YES | 10 |  |
| is_baseline | boolean | YES | false |  |
| is_self_reported | boolean | YES | false |  |
| missed_rhythms | text[] | YES |  |  |
| logged_by | uuid | YES |  |  |
| date | date | NO | CURRENT_DATE |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `logged_by` -> `lab_users.id` (`ekg_warmup_scores_logged_by_fkey`)
- `student_id` -> `students.id` (`ekg_warmup_scores_student_id_fkey`)

**Indexes:**
- `idx_ekg_scores_baseline`: `CREATE INDEX idx_ekg_scores_baseline ON public.ekg_warmup_scores USING btree (is_baseline) WHERE (is_baseline = true)`
- `idx_ekg_scores_student`: `CREATE INDEX idx_ekg_scores_student ON public.ekg_warmup_scores USING btree (student_id, date DESC)`

**RLS Policies:**
- `ekg_scores_delete_policy` (DELETE, permissive, roles: {public})
- `ekg_scores_insert_policy` (INSERT, permissive, roles: {public})
- `ekg_scores_select_policy` (SELECT, permissive, roles: {public})
- `ekg_scores_update_policy` (UPDATE, permissive, roles: {public})

### Reporting & Analytics

#### `data_export_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| export_type | text | NO |  |  |
| format | text | NO |  |  |
| filters | jsonb | YES |  |  |
| row_count | integer | YES |  |  |
| file_size | integer | YES |  |  |
| exported_by | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_export_history_date`: `CREATE INDEX idx_export_history_date ON public.data_export_history USING btree (created_at DESC)`
- `idx_export_history_user`: `CREATE INDEX idx_export_history_user ON public.data_export_history USING btree (exported_by)`

**RLS Policies:**
- `export_history_insert` (INSERT, permissive, roles: {public})
- `export_history_select` (SELECT, permissive, roles: {public})

#### `feedback_reports`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| report_type | text | NO | 'bug'::text |  |
| description | text | NO |  |  |
| page_url | text | YES |  |  |
| user_email | text | YES |  |  |
| user_agent | text | YES |  |  |
| status | text | YES | 'new'::text | Code flips this to `'resolved'` (with `resolution_notes`) as part of the fix, not a separate step — see CLAUDE.md's Feedback-status flip discipline. `'archived'` is used when a report turns out not to be an actionable code bug. |
| resolution_notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| resolved_at | timestamptz | YES |  |  |
| resolved_by | text | YES |  |  |
| priority | text | YES | 'medium'::text |  |
| read_at | timestamptz | YES |  |  |
| read_by | text | YES |  |  |
| archived_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES | now() |  |
| screenshot_url | text | YES |  |  |
| digest_sent_at | timestamptz | YES |  | Set when the resolved-feedback weekly digest email (`app/api/cron/feedback-digest`, wired weekly Sun 7am UTC) has emailed the reporter; migration `20260701_feedback_reports_digest_sent_at.sql` applied to production |
| scenario_id | text | YES |  | Scenario open on screen when a `report_type='scenario'` report was filed (migration `20261021_feedback_reports_scenario.sql`, applied) |
| scenario_title | text | YES |  | Title of that scenario |

**Check Constraints:**
- `feedback_reports_status_check`: `((status = ANY (ARRAY['new'::text, 'read'::text, 'in_progress'::text, 'needs_investigation'::text, 'resolved'::text, 'archived'::text])))`

**Indexes:**
- `idx_feedback_reports_created`: `CREATE INDEX idx_feedback_reports_created ON public.feedback_reports USING btree (created_at DESC)`
- `idx_feedback_reports_status`: `CREATE INDEX idx_feedback_reports_status ON public.feedback_reports USING btree (status)`
- `idx_feedback_reports_type`: `CREATE INDEX idx_feedback_reports_type ON public.feedback_reports USING btree (report_type)`
- `idx_feedback_reports_updated_at`: `CREATE INDEX idx_feedback_reports_updated_at ON public.feedback_reports USING btree (updated_at)`
- `idx_feedback_reports_user`: `CREATE INDEX idx_feedback_reports_user ON public.feedback_reports USING btree (user_email)`
- `idx_feedback_reports_resolved_digest`: `CREATE INDEX idx_feedback_reports_resolved_digest ON public.feedback_reports USING btree (status, digest_sent_at) WHERE status = 'resolved'`

**RLS Policies:**
- `Anyone can create feedback` (INSERT, permissive, roles: {anon,authenticated})
- `Users can update feedback` (UPDATE, permissive, roles: {authenticated})
- `Users can view feedback` (SELECT, permissive, roles: {authenticated})

#### `report_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| data_source | text | NO |  |  |
| columns | text[] | NO |  |  |
| filters | jsonb | YES | '[]'::jsonb |  |
| sort_by | text | YES |  |  |
| sort_order | text | YES | 'asc'::text |  |
| group_by | text | YES |  |  |
| is_scheduled | boolean | YES | false |  |
| schedule_frequency | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| is_shared | boolean | YES | false |  |

**Indexes:**
- `idx_report_templates_creator`: `CREATE INDEX idx_report_templates_creator ON public.report_templates USING btree (created_by)`
- `idx_report_templates_shared`: `CREATE INDEX idx_report_templates_shared ON public.report_templates USING btree (is_shared)`
- `idx_report_templates_user`: `CREATE INDEX idx_report_templates_user ON public.report_templates USING btree (created_by)`

#### `incidents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| incident_date | date | NO |  |  |
| incident_time | time without time zone | YES |  |  |
| location | text | YES |  |  |
| severity | text | YES |  |  |
| description | text | NO |  |  |
| people_involved | text[] | YES |  |  |
| witnesses | text[] | YES |  |  |
| actions_taken | text | YES |  |  |
| follow_up_required | boolean | YES | false |  |
| follow_up_notes | text | YES |  |  |
| status | text | YES | 'open'::text |  |
| resolved_by | text | YES |  |  |
| resolved_at | timestamptz | YES |  |  |
| osha_reportable | boolean | YES | false |  |
| reported_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `incidents_status_check`: `((status = ANY (ARRAY['open'::text, 'investigating'::text, 'resolved'::text, 'closed'::text])))`
- `incidents_severity_check`: `((severity = ANY (ARRAY['minor'::text, 'moderate'::text, 'severe'::text, 'critical'::text])))`

**Indexes:**
- `idx_incidents_date`: `CREATE INDEX idx_incidents_date ON public.incidents USING btree (incident_date DESC)`
- `idx_incidents_severity`: `CREATE INDEX idx_incidents_severity ON public.incidents USING btree (severity)`
- `idx_incidents_status`: `CREATE INDEX idx_incidents_status ON public.incidents USING btree (status)`

**RLS Policies:**
- `Service role full access to incidents` (ALL, permissive, roles: {public})

#### `teaching_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  |  |
| certification_id | uuid | YES |  |  |
| course_name | text | NO |  |  |
| course_type | text | YES |  |  |
| date_taught | date | NO |  |  |
| hours | numeric | NO |  |  |
| location | text | YES |  |  |
| student_count | integer | YES |  |  |
| cohort_id | uuid | YES |  |  |
| lab_day_id | uuid | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`teaching_log_cohort_id_fkey`)
- `certification_id` -> `instructor_certifications.id` (`teaching_log_certification_id_fkey`)
- `lab_day_id` -> `lab_days.id` (`teaching_log_lab_day_id_fkey`)
- `instructor_id` -> `lab_users.id` (`teaching_log_instructor_id_fkey`)

**Indexes:**
- `idx_teaching_log_cohort`: `CREATE INDEX idx_teaching_log_cohort ON public.teaching_log USING btree (cohort_id)`
- `idx_teaching_log_date`: `CREATE INDEX idx_teaching_log_date ON public.teaching_log USING btree (date_taught)`
- `idx_teaching_log_instructor`: `CREATE INDEX idx_teaching_log_instructor ON public.teaching_log USING btree (instructor_id)`

**RLS Policies:**
- `Allow all for teaching_log` (ALL, permissive, roles: {public})

#### `mentorship_logs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| pair_id | uuid | NO |  |  |
| meeting_date | date | NO |  |  |
| duration_minutes | integer | YES |  |  |
| topics | text | YES |  |  |
| notes | text | YES |  |  |
| logged_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `pair_id` -> `mentorship_pairs.id` (`mentorship_logs_pair_id_fkey`)

**Indexes:**
- `idx_mentorship_logs_pair`: `CREATE INDEX idx_mentorship_logs_pair ON public.mentorship_logs USING btree (pair_id)`

#### `mentorship_pairs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| mentor_id | uuid | NO |  |  |
| mentee_id | uuid | NO |  |  |
| goals | text | YES |  |  |
| start_date | date | YES | CURRENT_DATE |  |
| end_date | date | YES |  |  |
| status | text | YES | 'active'::text |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `mentee_id` -> `students.id` (`mentorship_pairs_mentee_id_fkey`)
- `mentor_id` -> `students.id` (`mentorship_pairs_mentor_id_fkey`)

**Check Constraints:**
- `mentorship_pairs_status_check`: `((status = ANY (ARRAY['active'::text, 'completed'::text, 'cancelled'::text])))`

**Indexes:**
- `idx_mentorship_pairs_mentee`: `CREATE INDEX idx_mentorship_pairs_mentee ON public.mentorship_pairs USING btree (mentee_id)`
- `idx_mentorship_pairs_mentor`: `CREATE INDEX idx_mentorship_pairs_mentor ON public.mentorship_pairs USING btree (mentor_id)`

### System & Audit

#### `audit_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | YES |  |  |
| user_email | text | YES |  |  |
| user_role | text | YES |  |  |
| action | text | NO |  |  |
| resource_type | text | NO |  |  |
| resource_id | uuid | YES |  |  |
| resource_description | text | YES |  |  |
| ip_address | text | YES |  |  |
| user_agent | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (`audit_log_user_id_fkey`)

**Indexes:**
- `idx_audit_log_action`: `CREATE INDEX idx_audit_log_action ON public.audit_log USING btree (action)`
- `idx_audit_log_created`: `CREATE INDEX idx_audit_log_created ON public.audit_log USING btree (created_at DESC)`
- `idx_audit_log_created_user`: `CREATE INDEX idx_audit_log_created_user ON public.audit_log USING btree (created_at DESC, user_email)`
- `idx_audit_log_resource`: `CREATE INDEX idx_audit_log_resource ON public.audit_log USING btree (resource_type, resource_id)`
- `idx_audit_log_user`: `CREATE INDEX idx_audit_log_user ON public.audit_log USING btree (user_email)`
- `idx_audit_log_user_email`: `CREATE INDEX idx_audit_log_user_email ON public.audit_log USING btree (user_email)`
- `idx_audit_log_user_id`: `CREATE INDEX idx_audit_log_user_id ON public.audit_log USING btree (user_id)`

**RLS Policies:**
- `Allow insert audit logs` (INSERT, permissive, roles: {public})
- `Superadmins can view audit logs` (SELECT, permissive, roles: {public})

#### `error_logs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | text | YES |  |  |
| user_email | text | YES |  |  |
| error_message | text | NO |  |  |
| error_stack | text | YES |  |  |
| page_url | text | YES |  |  |
| component_name | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_error_logs_created`: `CREATE INDEX idx_error_logs_created ON public.error_logs USING btree (created_at DESC)`
- `idx_error_logs_user`: `CREATE INDEX idx_error_logs_user ON public.error_logs USING btree (user_id)`

#### `bulk_operations_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| operation_type | text | NO |  |  |
| target_table | text | NO |  |  |
| affected_count | integer | YES | 0 |  |
| filters | jsonb | YES |  |  |
| changes | jsonb | YES |  |  |
| rollback_data | jsonb | YES |  |  |
| is_dry_run | boolean | YES | false |  |
| executed_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_bulk_operations_date`: `CREATE INDEX idx_bulk_operations_date ON public.bulk_operations_history USING btree (created_at DESC)`

#### `deletion_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| item_type | text | NO |  |  |
| item_id | text | NO |  |  |
| item_name | text | YES |  |  |
| reason | text | YES |  |  |
| requested_by | uuid | YES |  |  |
| requested_at | timestamptz | YES | now() |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | uuid | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `reviewed_by` -> `lab_users.id` (`deletion_requests_reviewed_by_fkey`)
- `requested_by` -> `lab_users.id` (`deletion_requests_requested_by_fkey`)

**RLS Policies:**
- `Allow all for deletion_requests` (ALL, permissive, roles: {public})

#### `document_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| document_type | text | NO |  |  |
| requested_by | text | YES |  |  |
| due_date | date | YES |  |  |
| status | text | YES | 'pending'::text |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`document_requests_student_id_fkey`)

**Check Constraints:**
- `document_requests_status_check`: `((status = ANY (ARRAY['pending'::text, 'submitted'::text, 'overdue'::text])))`

**Indexes:**
- `idx_document_requests_student`: `CREATE INDEX idx_document_requests_student ON public.document_requests USING btree (student_id)`

**RLS Policies:**
- `document_requests_service_role` (ALL, permissive, roles: {public})

#### `app_deep_links`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| route_pattern | text | NO |  |  |
| app_scheme | text | YES | 'pmi'::text |  |
| description | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamptz | YES | now() |  |

#### `ai_prompt_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| prompt_text | text | NO |  |  |
| version | integer | YES | 1 |  |
| is_active | boolean | YES | true |  |
| created_by | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_ai_prompt_templates_active`: `CREATE INDEX idx_ai_prompt_templates_active ON public.ai_prompt_templates USING btree (is_active) WHERE (is_active = true)`
- `idx_ai_prompt_templates_name_version`: `CREATE UNIQUE INDEX idx_ai_prompt_templates_name_version ON public.ai_prompt_templates USING btree (name, version)`

**RLS Policies:**
- `ai_prompt_templates_service_role` (ALL, permissive, roles: {service_role})

#### `dashboard_layouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| layout | jsonb | NO | '[]'::jsonb |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `dashboard_layouts_user_email_key`: (user_email)

**Indexes:**
- `dashboard_layouts_user_email_key`: `CREATE UNIQUE INDEX dashboard_layouts_user_email_key ON public.dashboard_layouts USING btree (user_email)`

#### `dashboard_layout_defaults`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| role | text | NO |  |  |
| layout | jsonb | NO | '[]'::jsonb |  |
| updated_by | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `dashboard_layout_defaults_role_key`: (role)

**Indexes:**
- `dashboard_layout_defaults_role_key`: `CREATE UNIQUE INDEX dashboard_layout_defaults_role_key ON public.dashboard_layout_defaults USING btree (role)`

#### `employment_verifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | YES |  |  |
| student_name | text | YES |  |  |
| ssn_last4 | text | YES |  |  |
| program | text | YES |  |  |
| phone | text | YES |  |  |
| email | text | YES |  |  |
| address | text | YES |  |  |
| company_name | text | YES |  |  |
| job_title | text | YES |  |  |
| company_address | text | YES |  |  |
| company_email | text | YES |  |  |
| company_phone | text | YES |  |  |
| company_fax | text | YES |  |  |
| start_date | date | YES |  |  |
| salary | text | YES |  |  |
| employment_status | text | YES |  |  |
| verifying_staff | text | YES |  |  |
| is_draft | boolean | YES | true |  |
| submitted_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (`employment_verifications_internship_id_fkey`)

**Check Constraints:**
- `employment_verifications_employment_status_check`: `((employment_status = ANY (ARRAY['pt'::text, 'ft'::text])))`

**Indexes:**
- `idx_employment_verifications_internship`: `CREATE INDEX idx_employment_verifications_internship ON public.employment_verifications USING btree (internship_id)`

**RLS Policies:**
- `ev_delete` (DELETE, permissive, roles: {public})
- `ev_insert` (INSERT, permissive, roles: {public})
- `ev_select` (SELECT, permissive, roles: {public})
- `ev_update` (UPDATE, permissive, roles: {public})

#### `closeout_documents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | NO |  |  |
| doc_type | text | NO |  |  |
| file_url | text | YES |  |  |
| uploaded_by | text | YES |  |  |
| uploaded_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (`closeout_documents_internship_id_fkey`)

**Indexes:**
- `idx_closeout_documents_internship`: `CREATE INDEX idx_closeout_documents_internship ON public.closeout_documents USING btree (internship_id)`

**RLS Policies:**
- `closeout_docs_delete` (DELETE, permissive, roles: {public})
- `closeout_docs_insert` (INSERT, permissive, roles: {public})
- `closeout_docs_select` (SELECT, permissive, roles: {public})

#### `closeout_surveys`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | YES |  |  |
| survey_type | text | NO |  |  |
| preceptor_name | text | YES |  |  |
| agency_name | text | YES |  |  |
| responses | jsonb | NO |  |  |
| submitted_by | text | YES |  |  |
| submitted_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (`closeout_surveys_internship_id_fkey`)

**Check Constraints:**
- `closeout_surveys_survey_type_check`: `((survey_type = ANY (ARRAY['hospital_preceptor'::text, 'field_preceptor'::text])))`

**Indexes:**
- `idx_closeout_surveys_internship`: `CREATE INDEX idx_closeout_surveys_internship ON public.closeout_surveys USING btree (internship_id)`
- `idx_closeout_surveys_submitted_at`: `CREATE INDEX idx_closeout_surveys_submitted_at ON public.closeout_surveys USING btree (submitted_at DESC)`
- `idx_closeout_surveys_type`: `CREATE INDEX idx_closeout_surveys_type ON public.closeout_surveys USING btree (survey_type)`

**RLS Policies:**
- `surveys_delete` (DELETE, permissive, roles: {public})
- `surveys_insert` (INSERT, permissive, roles: {public})
- `surveys_select` (SELECT, permissive, roles: {public})
- `surveys_update` (UPDATE, permissive, roles: {public})

#### `system_alerts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| alert_type | text | NO |  |  |
| severity | text | NO |  |  |
| title | text | NO |  |  |
| message | text | YES |  |  |
| metadata | jsonb | YES |  |  |
| is_resolved | boolean | YES | false |  |
| resolved_by | text | YES |  |  |
| resolved_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Check Constraints:**
- `system_alerts_severity_check`: `((severity = ANY (ARRAY['critical'::text, 'warning'::text, 'info'::text])))`

**Indexes:**
- `idx_system_alerts_date`: `CREATE INDEX idx_system_alerts_date ON public.system_alerts USING btree (created_at DESC)`
- `idx_system_alerts_unresolved`: `CREATE INDEX idx_system_alerts_unresolved ON public.system_alerts USING btree (is_resolved, severity) WHERE (is_resolved = false)`

**RLS Policies:**
- `alerts_insert` (INSERT, permissive, roles: {public})
- `alerts_select` (SELECT, permissive, roles: {public})
- `alerts_update` (UPDATE, permissive, roles: {public})

#### `system_config`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| key | text | NO |  |  |
| value | jsonb | NO |  |  |
| category | text | YES |  |  |
| description | text | YES |  |  |
| updated_by | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |

**Unique Constraints:**
- `system_config_key_key`: (key)

**Indexes:**
- `idx_system_config_category`: `CREATE INDEX idx_system_config_category ON public.system_config USING btree (category)`
- `idx_system_config_key`: `CREATE INDEX idx_system_config_key ON public.system_config USING btree (key)`
- `system_config_key_key`: `CREATE UNIQUE INDEX system_config_key_key ON public.system_config USING btree (key)`

**RLS Policies:**
- `Service role full access` (ALL, permissive, roles: {public})

#### `system_settings`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| key | text | NO |  | PK |
| value | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |

**RLS Policies:**
- `Allow all for system_settings` (ALL, permissive, roles: {public})

#### `lab_day_event_replan_queue`

Last updated: 2026-10-28 (CAL 2/3a; migration file committed, NOT YET APPLIED to live DB - verify before relying on it).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  |  |
| date | date | NO |  |  |
| reason | text | YES |  |  |
| status | text | NO | 'pending' | pending / done |
| attempts | integer | NO | 0 |  |
| last_error | text | YES |  |  |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

Unique pending row per (cohort_id, date). Service-role RLS only.

#### `attendance_appeals`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  |  |
| absence_date | date | NO |  |  |
| reason | text | NO |  |  |
| documentation_url | text | YES |  |  |
| status | text | YES | 'pending'::text |  |
| reviewed_by | text | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |
| review_notes | text | YES |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (`attendance_appeals_student_id_fkey`)

**Check Constraints:**
- `attendance_appeals_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'denied'::text])))`

**Indexes:**
- `idx_attendance_appeals_status`: `CREATE INDEX idx_attendance_appeals_status ON public.attendance_appeals USING btree (status)`
- `idx_attendance_appeals_student`: `CREATE INDEX idx_attendance_appeals_student ON public.attendance_appeals USING btree (student_id)`

#### `template_review_comments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| review_item_id | uuid | NO |  |  |
| author_email | text | NO |  |  |
| comment | text | NO |  |  |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `review_item_id` -> `template_review_items.id` (`template_review_comments_review_item_id_fkey`)

**Indexes:**
- `idx_template_review_comments_review_item_id`: `CREATE INDEX idx_template_review_comments_review_item_id ON public.template_review_comments USING btree (review_item_id)`

**RLS Policies:**
- `template_review_comments_delete` (DELETE, permissive, roles: {public})
- `template_review_comments_insert` (INSERT, permissive, roles: {public})
- `template_review_comments_select` (SELECT, permissive, roles: {public})
- `template_review_comments_update` (UPDATE, permissive, roles: {public})

#### `template_review_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| review_id | uuid | NO |  |  |
| lab_day_id | uuid | NO |  |  |
| template_id | uuid | YES |  |  |
| disposition | text | NO | 'pending'::text |  |
| revised_data | jsonb | YES |  |  |
| reviewer_notes | text | YES |  |  |
| reviewed_by | text | YES |  |  |
| reviewed_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (`template_review_items_lab_day_id_fkey`)
- `review_id` -> `template_reviews.id` (`template_review_items_review_id_fkey`)

**Check Constraints:**
- `template_review_items_disposition_check`: `((disposition = ANY (ARRAY['pending'::text, 'accept_changes'::text, 'keep_original'::text, 'revised'::text])))`

**Indexes:**
- `idx_template_review_items_disposition`: `CREATE INDEX idx_template_review_items_disposition ON public.template_review_items USING btree (disposition)`
- `idx_template_review_items_lab_day_id`: `CREATE INDEX idx_template_review_items_lab_day_id ON public.template_review_items USING btree (lab_day_id)`
- `idx_template_review_items_review_id`: `CREATE INDEX idx_template_review_items_review_id ON public.template_review_items USING btree (review_id)`

**RLS Policies:**
- `template_review_items_delete` (DELETE, permissive, roles: {public})
- `template_review_items_insert` (INSERT, permissive, roles: {public})
- `template_review_items_select` (SELECT, permissive, roles: {public})
- `template_review_items_update` (UPDATE, permissive, roles: {public})

#### `template_reviews`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  |  |
| semester | text | NO |  |  |
| title | text | NO |  |  |
| status | text | NO | 'draft'::text |  |
| created_by | text | NO |  |  |
| reviewers | text[] | YES | '{}'::text[] |  |
| created_at | timestamptz | YES | now() |  |
| updated_at | timestamptz | YES | now() |  |
| completed_at | timestamptz | YES |  |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`template_reviews_cohort_id_fkey`)

**Check Constraints:**
- `template_reviews_status_check`: `((status = ANY (ARRAY['draft'::text, 'in_review'::text, 'completed'::text, 'archived'::text])))`

**Indexes:**
- `idx_template_reviews_cohort_id`: `CREATE INDEX idx_template_reviews_cohort_id ON public.template_reviews USING btree (cohort_id)`
- `idx_template_reviews_created_by`: `CREATE INDEX idx_template_reviews_created_by ON public.template_reviews USING btree (created_by)`
- `idx_template_reviews_status`: `CREATE INDEX idx_template_reviews_status ON public.template_reviews USING btree (status)`

**RLS Policies:**
- `template_reviews_delete` (DELETE, permissive, roles: {public})
- `template_reviews_insert` (INSERT, permissive, roles: {public})
- `template_reviews_select` (SELECT, permissive, roles: {public})
- `template_reviews_update` (UPDATE, permissive, roles: {public})

### Database Views

#### `v_access_dashboard`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| door_id | uuid | YES |  |  |
| door_name | text | YES |  |  |
| location | text | YES |  |  |
| door_status | text | YES |  |  |
| unlock_duration_seconds | integer | YES |  |  |
| device_id | uuid | YES |  |  |
| device_name | text | YES |  |  |
| is_online | boolean | YES |  |  |
| last_heartbeat_at | timestamptz | YES |  |  |
| last_sync_at | timestamptz | YES |  |  |
| device_ip | text | YES |  |  |
| firmware_version | text | YES |  |  |
| entries_today | bigint | YES |  |  |
| denials_today | bigint | YES |  |  |
| rex_today | bigint | YES |  |  |

#### `v_access_log_details`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| event_at | timestamptz | YES |  |  |
| result | text | YES |  |  |
| card_uid | text | YES |  |  |
| leaf | integer | YES |  |  |
| pi_event_id | text | YES |  |  |
| synced_at | timestamptz | YES |  |  |
| door_name | text | YES |  |  |
| door_location | text | YES |  |  |
| card_label | text | YES |  |  |
| card_type | text | YES |  |  |
| person_name | text | YES |  |  |
| person_type | text | YES |  |  |

#### `v_active_library_checkouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| library_copy_id | uuid | YES |  |  |
| copy_barcode | text | YES |  |  |
| library_item_id | uuid | YES |  |  |
| title | text | YES |  |  |
| author | text | YES |  |  |
| isbn | text | YES |  |  |
| student_id | uuid | YES |  |  |
| student_name | text | YES |  |  |
| student_number | text | YES |  |  |
| checked_out_at | timestamptz | YES |  |  |
| due_date | date | YES |  |  |
| is_overdue | boolean | YES |  |  |
| days_overdue | integer | YES |  |  |

#### `v_bins_with_details`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| name | text | YES |  |  |
| barcode | text | YES |  |  |
| bin_type | text | YES |  |  |
| color | text | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES |  |  |
| created_at | timestamptz | YES |  |  |
| location_id | uuid | YES |  |  |
| location_name | text | YES |  |  |
| location_path | text | YES |  |  |
| location_qr_code | text | YES |  |  |
| inventory_item_id | uuid | YES |  |  |
| item_name | text | YES |  |  |
| item_sku | text | YES |  |  |
| item_quantity | integer | YES |  |  |
| item_type | text | YES |  |  |
| content_count | bigint | YES |  |  |
| total_quantity | bigint | YES |  |  |

#### `v_equipment_summary`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| name | text | YES |  |  |
| asset_tag | text | YES |  |  |
| serial_number | text | YES |  |  |
| status | text | YES |  |  |
| condition | text | YES |  |  |
| category_name | text | YES |  |  |
| location_name | text | YES |  |  |
| location_path | text | YES |  |  |
| assigned_to | text | YES |  |  |
| assigned_at | timestamptz | YES |  |  |
| last_maintenance_date | date | YES |  |  |
| next_maintenance_due | date | YES |  |  |
| maintenance_overdue | boolean | YES |  |  |

#### `v_locations_with_counts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| parent_id | uuid | YES |  |  |
| name | text | YES |  |  |
| qr_code | text | YES |  |  |
| full_path | text | YES |  |  |
| location_type | text | YES |  |  |
| description | text | YES |  |  |
| sort_order | integer | YES |  |  |
| is_active | boolean | YES |  |  |
| created_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES |  |  |
| created_by | uuid | YES |  |  |
| bin_count | bigint | YES |  |  |
| child_count | bigint | YES |  |  |

#### `v_supply_alerts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| name | text | YES |  |  |
| sku | text | YES |  |  |
| quantity | integer | YES |  |  |
| reorder_level | integer | YES |  |  |
| item_type | text | YES |  |  |
| category_name | text | YES |  |  |
| expiration_date | date | YES |  |  |
| lot_number | text | YES |  |  |
| expiration_status | text | YES |  |  |
| is_low_stock | boolean | YES |  |  |

### Backup Tables

#### `_backup_checkouts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| student_id | uuid | YES |  |  |
| library_item_id | uuid | YES |  |  |
| checked_out_at | timestamptz | YES |  |  |
| due_date | date | YES |  |  |
| checked_in_at | timestamptz | YES |  |  |
| checked_out_by | uuid | YES |  |  |
| checked_in_by | uuid | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES |  |  |

#### `_backup_inventory_adjustments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| item_id | uuid | YES |  |  |
| adjusted_by | uuid | YES |  |  |
| old_quantity | integer | YES |  |  |
| new_quantity | integer | YES |  |  |
| reason | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES |  |  |

#### `_backup_inventory_barcodes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| item_id | uuid | YES |  |  |
| barcode | text | YES |  |  |
| barcode_type | text | YES |  |  |
| created_at | timestamptz | YES |  |  |

#### `_backup_inventory_categories`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| name | text | YES |  |  |
| parent_category_id | uuid | YES |  |  |
| description | text | YES |  |  |
| created_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES |  |  |
| item_type | text | YES |  |  |
| sort_order | integer | YES |  |  |

#### `_backup_inventory_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| name | text | YES |  |  |
| sku | text | YES |  |  |
| category_id | uuid | YES |  |  |
| description | text | YES |  |  |
| manufacturer | text | YES |  |  |
| model_number | text | YES |  |  |
| total_quantity | integer | YES |  |  |
| available_quantity | integer | YES |  |  |
| reorder_point | integer | YES |  |  |
| reorder_quantity | integer | YES |  |  |
| unit_of_measure | text | YES |  |  |
| unit_cost | numeric | YES |  |  |
| tracks_expiration | boolean | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES |  |  |
| isbn | text | YES |  |  |
| author | text | YES |  |  |
| publisher | text | YES |  |  |
| publication_year | integer | YES |  |  |
| edition | text | YES |  |  |
| page_count | integer | YES |  |  |
| cover_image_url | text | YES |  |  |
| is_library_item | boolean | YES |  |  |
| item_type | text | YES |  |  |
| is_active | boolean | YES |  |  |
| created_by | uuid | YES |  |  |
| updated_by | uuid | YES |  |  |

#### `_backup_inventory_notifications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| item_id | uuid | YES |  |  |
| notification_type | text | YES |  |  |
| message | text | YES |  |  |
| read_at | timestamptz | YES |  |  |
| created_at | timestamptz | YES |  |  |

#### `_backup_library_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | YES |  |  |
| isbn | text | YES |  |  |
| title | text | YES |  |  |
| author | text | YES |  |  |
| publisher | text | YES |  |  |
| edition | text | YES |  |  |
| publication_year | integer | YES |  |  |
| total_copies | integer | YES |  |  |
| available_copies | integer | YES |  |  |
| category | text | YES |  |  |
| subject | text | YES |  |  |
| cover_image_url | text | YES |  |  |
| description | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamptz | YES |  |  |
| updated_at | timestamptz | YES |  |  |
| barcode | text | YES |  |  |
| item_number | integer | YES |  |  |
| status | text | YES |  |  |
| condition | text | YES |  |  |
| location | text | YES |  |  |
| needs_label | boolean | YES |  |  |
| label_printed_at | timestamptz | YES |  |  |
| label_printed_by | uuid | YES |  |  |
| inventory_item_id | uuid | YES |  |  |

---

## Entity Relationship Summary

Key foreign key relationships across the schema:

| Source Table | Target Table | Column Mapping | Constraint |
|-------------|-------------|----------------|------------|
| access_cards | students | student_id -> id | access_cards_student_id_fkey |
| access_cards | lab_users | lab_user_id -> id | access_cards_lab_user_id_fkey |
| access_device_heartbeats | access_devices | access_device_id -> id | access_device_heartbeats_access_device_id_fkey |
| access_devices | access_doors | door_id -> id | access_devices_door_id_fkey |
| access_doors | locations | location_id -> id | access_doors_location_id_fkey |
| access_logs | access_doors | access_door_id -> id | access_logs_access_door_id_fkey |
| access_logs | access_cards | access_card_id -> id | access_logs_access_card_id_fkey |
| access_logs | access_devices | access_device_id -> id | access_logs_access_device_id_fkey |
| access_rules | access_doors | access_door_id -> id | access_rules_access_door_id_fkey |
| access_rules | access_schedules | access_schedule_id -> id | access_rules_access_schedule_id_fkey |
| access_rules | access_cards | access_card_id -> id | access_rules_access_card_id_fkey |
| aemt_student_tracking | students | student_id -> id | aemt_student_tracking_student_id_fkey |
| aemt_student_tracking | cohorts | cohort_id -> id | aemt_student_tracking_cohort_id_fkey |
| affiliation_notifications_log | clinical_affiliations | affiliation_id -> id | affiliation_notifications_log_affiliation_id_fkey |
| agency_contacts | agencies | agency_id -> id | agency_contacts_agency_id_fkey |
| alumni | students | student_id -> id | alumni_student_id_fkey |
| alumni | cohorts | cohort_id -> id | alumni_cohort_id_fkey |
| announcement_reads | announcements | announcement_id -> id | announcement_reads_announcement_id_fkey |
| attendance_appeals | students | student_id -> id | attendance_appeals_student_id_fkey |
| audit_log | lab_users | user_id -> id | audit_log_user_id_fkey |
| bin_contents | inventory_bins | bin_id -> id | bin_contents_bin_id_fkey |
| case_analytics | case_studies | case_id -> id | case_analytics_case_id_fkey |
| case_assignments | cohorts | cohort_id -> id | case_assignments_cohort_id_fkey |
| case_assignments | lab_users | assigned_by -> id | case_assignments_assigned_by_fkey |
| case_assignments | case_studies | case_id -> id | case_assignments_case_id_fkey |
| case_briefs | case_studies | generated_case_id -> id | case_briefs_generated_case_id_fkey |
| case_flags | lab_users | flagged_by -> id | case_flags_flagged_by_fkey |
| case_flags | lab_users | reviewed_by -> id | case_flags_reviewed_by_fkey |
| case_flags | case_studies | case_id -> id | case_flags_case_id_fkey |
| case_practice_progress | case_studies | case_id -> id | case_practice_progress_case_id_fkey |
| case_practice_progress | students | student_id -> id | case_practice_progress_student_id_fkey |
| case_responses | case_sessions | session_id -> id | case_responses_session_id_fkey |
| case_responses | students | student_id -> id | case_responses_student_id_fkey |
| case_responses | case_studies | case_id -> id | case_responses_case_id_fkey |
| case_reviews | lab_users | reviewed_by -> id | case_reviews_reviewed_by_fkey |
| case_reviews | case_studies | case_id -> id | case_reviews_case_id_fkey |
| case_sessions | cohorts | cohort_id -> id | case_sessions_cohort_id_fkey |
| case_sessions | case_studies | case_id -> id | case_sessions_case_id_fkey |
| case_studies | lab_users | created_by -> id | case_studies_created_by_fkey |
| case_studies | case_briefs | generation_brief_id -> id | case_studies_generation_brief_id_fkey |
| ce_records | lab_users | instructor_id -> id | ce_records_instructor_id_fkey |
| ce_records | instructor_certifications | certification_id -> id | ce_records_certification_id_fkey |
| cert_notifications | lab_users | instructor_id -> id | cert_notifications_instructor_id_fkey |
| cert_notifications | instructor_certifications | certification_id -> id | cert_notifications_certification_id_fkey |
| clinical_rotations | students | student_id -> id | clinical_rotations_student_id_fkey |
| clinical_rotations | clinical_sites | site_id -> id | clinical_rotations_site_id_fkey |
| clinical_site_departments | clinical_sites | site_id -> id | clinical_site_departments_site_id_fkey |
| clinical_site_schedules | clinical_sites | clinical_site_id -> id | clinical_site_schedules_clinical_site_id_fkey |
| clinical_site_visits | agencies | agency_id -> id | clinical_site_visits_agency_id_fkey |
| clinical_site_visits | clinical_sites | site_id -> id | clinical_site_visits_site_id_fkey |
| clinical_site_visits | lab_users | visitor_id -> id | clinical_site_visits_visitor_id_fkey |
| clinical_site_visits | cohorts | cohort_id -> id | clinical_site_visits_cohort_id_fkey |
| clinical_task_definitions | clinical_task_templates | template_id -> id | clinical_task_definitions_template_id_fkey |
| clinical_task_templates | lab_users | created_by -> id | clinical_task_templates_created_by_fkey |
| clinical_visit_students | clinical_site_visits | visit_id -> id | clinical_visit_students_visit_id_fkey |
| clinical_visit_students | students | student_id -> id | clinical_visit_students_student_id_fkey |
| closeout_documents | student_internships | internship_id -> id | closeout_documents_internship_id_fkey |
| closeout_surveys | student_internships | internship_id -> id | closeout_surveys_internship_id_fkey |
| cohort_key_dates | cohorts | cohort_id -> id | cohort_key_dates_cohort_id_fkey |
| cohort_milestones | cohorts | cohort_id -> id | cohort_milestones_cohort_id_fkey |
| cohort_scenario_completions | lab_stations | station_id -> id | cohort_scenario_completions_station_id_fkey |
| cohort_scenario_completions | cohorts | cohort_id -> id | cohort_scenario_completions_cohort_id_fkey |
| cohort_scenario_completions | lab_days | lab_day_id -> id | cohort_scenario_completions_lab_day_id_fkey |
| cohort_scenario_completions | scenarios | scenario_id -> id | cohort_scenario_completions_scenario_id_fkey |
| cohort_skill_completions | cohorts | cohort_id -> id | cohort_skill_completions_cohort_id_fkey |
| cohort_skill_completions | lab_stations | station_id -> id | cohort_skill_completions_station_id_fkey |
| cohort_skill_completions | skills | skill_id -> id | cohort_skill_completions_skill_id_fkey |
| cohort_skill_completions | lab_days | lab_day_id -> id | cohort_skill_completions_lab_day_id_fkey |
| cohort_tasks | clinical_task_definitions | task_definition_id -> id | cohort_tasks_task_definition_id_fkey |
| cohort_tasks | cohorts | cohort_id -> id | cohort_tasks_cohort_id_fkey |
| cohort_tasks | clinical_task_templates | template_id -> id | cohort_tasks_template_id_fkey |
| cohorts | programs | program_id -> id | cohorts_program_id_fkey |
| custody_checkout_items | custody_checkouts | custody_checkout_id -> id | custody_checkout_items_custody_checkout_id_fkey |
| custody_checkouts | students | student_id -> id | custody_checkouts_student_id_fkey |
| custom_skills | lab_stations | station_id -> id | custom_skills_station_id_fkey |
| deletion_requests | lab_users | reviewed_by -> id | deletion_requests_reviewed_by_fkey |
| deletion_requests | lab_users | requested_by -> id | deletion_requests_requested_by_fkey |
| document_requests | students | student_id -> id | document_requests_student_id_fkey |
| ekg_warmup_scores | lab_users | logged_by -> id | ekg_warmup_scores_logged_by_fkey |
| ekg_warmup_scores | students | student_id -> id | ekg_warmup_scores_student_id_fkey |
| email_log | lab_users | user_id -> id | email_log_user_id_fkey |
| email_queue | lab_users | user_id -> id | email_queue_user_id_fkey |
| employment_verifications | student_internships | internship_id -> id | employment_verifications_internship_id_fkey |
| emt_student_tracking | students | student_id -> id | emt_student_tracking_student_id_fkey |
| emt_student_tracking | cohorts | cohort_id -> id | emt_student_tracking_cohort_id_fkey |
| equipment_assignments | equipment_items | equipment_item_id -> id | equipment_assignments_equipment_item_id_fkey |
| equipment_categories | equipment_categories | parent_category_id -> id | equipment_categories_parent_category_id_fkey |
| equipment_checkouts | lab_days | lab_day_id -> id | equipment_checkouts_lab_day_id_fkey |
| equipment_checkouts | equipment | equipment_id -> id | equipment_checkouts_equipment_id_fkey |
| equipment_items | locations | location_id -> id | equipment_items_location_id_fkey |
| equipment_items | equipment_categories | category_id -> id | equipment_items_category_id_fkey |
| equipment_maintenance | equipment_items | equipment_item_id -> id | equipment_maintenance_equipment_item_id_fkey |
| field_preceptors | agencies | agency_id -> id | field_preceptors_agency_id_fkey |
| field_ride_requests | lab_users | reviewed_by -> id | field_ride_requests_reviewed_by_fkey |
| field_trip_attendance | students | student_id -> id | field_trip_attendance_student_id_fkey |
| field_trip_attendance | field_trips | field_trip_id -> id | field_trip_attendance_field_trip_id_fkey |
| field_trips | cohorts | cohort_id -> id | field_trips_cohort_id_fkey |
| field_trips | lab_users | created_by -> id | field_trips_created_by_fkey |
| filament_adjustments | filament_types | filament_type_id -> id | filament_adjustments_filament_type_id_fkey |
| filament_purchases | filament_types | filament_type_id -> id | filament_purchases_filament_type_id_fkey |
| guest_access | lab_days | lab_day_id -> id | guest_access_lab_day_id_fkey |
| guest_access | lab_users | created_by -> id | guest_access_created_by_fkey |
| instructor_availability | lab_users | instructor_id -> id | instructor_availability_instructor_id_fkey |
| instructor_certifications | ce_requirements | ce_requirement_id -> id | fk_ce_requirement |
| instructor_certifications | lab_users | instructor_id -> id | instructor_certifications_instructor_id_fkey |
| instructor_daily_notes | lab_users | instructor_id -> id | instructor_daily_notes_instructor_id_fkey |
| instructor_tasks | lab_users | assigned_to -> id | instructor_tasks_assigned_to_fkey |
| instructor_tasks | lab_users | created_by -> id | instructor_tasks_created_by_fkey |
| instructor_tasks | lab_users | assigned_by -> id | instructor_tasks_assigned_by_fkey |
| instructor_time_entries | lab_days | lab_day_id -> id | instructor_time_entries_lab_day_id_fkey |
| internship_meetings | lab_users | created_by -> id | internship_meetings_created_by_fkey |
| internship_meetings | student_internships | student_internship_id -> id | internship_meetings_student_internship_id_fkey |
| internship_meetings | students | student_id -> id | internship_meetings_student_id_fkey |
| inventory_bin_contents | inventory_bins | bin_id -> id | inventory_bin_contents_bin_id_fkey |
| inventory_bin_transactions | inventory_bin_contents | bin_content_id -> id | inventory_bin_transactions_bin_content_id_fkey |
| inventory_bins | inventory_locations | location_id -> id | inventory_bins_location_id_fkey |
| inventory_containers | inventory_rooms | room_id -> id | inventory_containers_room_id_fkey |
| inventory_positions | inventory_containers | container_id -> id | inventory_positions_container_id_fkey |
| lab_day_attendance | lab_days | lab_day_id -> id | lab_day_attendance_lab_day_id_fkey |
| lab_day_attendance | students | student_id -> id | lab_day_attendance_student_id_fkey |
| lab_day_checklist_items | lab_users | completed_by -> id | lab_day_checklist_items_completed_by_fkey |
| lab_day_checklist_items | lab_days | lab_day_id -> id | lab_day_checklist_items_lab_day_id_fkey |
| lab_day_checklists | lab_days | lab_day_id -> id | lab_day_checklists_lab_day_id_fkey |
| lab_day_costs | lab_days | lab_day_id -> id | lab_day_costs_lab_day_id_fkey |
| lab_day_debriefs | lab_days | lab_day_id -> id | lab_day_debriefs_lab_day_id_fkey |
| lab_day_equipment | lab_days | lab_day_id -> id | lab_day_equipment_lab_day_id_fkey |
| lab_day_roles | lab_days | lab_day_id -> id | lab_day_roles_lab_day_id_fkey |
| lab_day_roles | lab_users | instructor_id -> id | lab_day_roles_instructor_id_fkey |
| lab_day_signups | lab_days | lab_day_id -> id | lab_day_signups_lab_day_id_fkey |
| lab_day_signups | students | student_id -> id | lab_day_signups_student_id_fkey |
| lab_days | lab_users | created_by -> id | lab_days_created_by_fkey |
| lab_days | lab_day_templates | source_template_id -> id | lab_days_source_template_id_fkey |
| lab_days | cohorts | cohort_id -> id | lab_days_cohort_id_fkey |
| lab_days | timer_display_tokens | assigned_timer_id -> id | lab_days_assigned_timer_id_fkey |
| lab_equipment_items | lab_stations | station_id -> id | lab_equipment_items_station_id_fkey |
| lab_equipment_items | lab_users | checked_out_by -> id | lab_equipment_items_checked_out_by_fkey |
| lab_equipment_items | lab_users | returned_by -> id | lab_equipment_items_returned_by_fkey |
| lab_equipment_items | lab_days | lab_day_id -> id | lab_equipment_items_lab_day_id_fkey |
| lab_equipment_tracking | lab_stations | station_id -> id | lab_equipment_tracking_station_id_fkey |
| lab_equipment_tracking | lab_days | lab_day_id -> id | lab_equipment_tracking_lab_day_id_fkey |
| lab_group_assignment_history | students | student_id -> id | lab_group_assignment_history_student_id_fkey |
| lab_group_assignment_history | lab_groups | group_id -> id | lab_group_assignment_history_group_id_fkey |
| lab_group_history | lab_groups | from_group_id -> id | lab_group_history_from_group_id_fkey |
| lab_group_history | lab_groups | to_group_id -> id | lab_group_history_to_group_id_fkey |
| lab_group_history | students | student_id -> id | lab_group_history_student_id_fkey |
| lab_group_members | students | student_id -> id | lab_group_members_student_id_fkey |
| lab_group_members | lab_groups | lab_group_id -> id | lab_group_members_lab_group_id_fkey |
| lab_groups | cohorts | cohort_id -> id | lab_groups_cohort_id_fkey |
| lab_stations | scenarios | scenario_id -> id | lab_stations_scenario_id_fkey |
| lab_stations | lab_users | instructor_id -> id | lab_stations_instructor_id_fkey |
| lab_stations | lab_users | additional_instructor_id -> id | lab_stations_additional_instructor_id_fkey |
| lab_stations | lab_days | lab_day_id -> id | lab_stations_lab_day_id_fkey |
| lab_template_stations | lab_day_templates | template_id -> id | lab_template_stations_template_id_fkey |
| lab_template_versions | lab_day_templates | template_id -> id | lab_template_versions_template_id_fkey |
| lab_template_versions | lab_days | source_lab_day_id -> id | lab_template_versions_source_lab_day_id_fkey |
| lab_timer_ready_status | lab_stations | station_id -> id | lab_timer_ready_status_station_id_fkey |
| lab_timer_ready_status | lab_days | lab_day_id -> id | lab_timer_ready_status_lab_day_id_fkey |
| lab_timer_state | lab_days | lab_day_id -> id | lab_timer_state_lab_day_id_fkey |
| lab_users | departments | department_id -> id | lab_users_department_id_fkey |
| lab_week_templates | programs | program_id -> id | lab_week_templates_program_id_fkey |
| learning_plan_notes | learning_plans | plan_id -> id | learning_plan_notes_plan_id_fkey |
| learning_plans | students | student_id -> id | learning_plans_student_id_fkey |
| library_checkouts | library_copies | library_copy_id -> id | library_checkouts_library_copy_id_fkey |
| library_checkouts | students | student_id -> id | library_checkouts_student_id_fkey |
| library_copies | library_items | library_item_id -> id | library_copies_library_item_id_fkey |
| library_scanning_sessions | students | student_id -> id | library_scanning_sessions_student_id_fkey |
| locations | locations | parent_id -> id | locations_parent_id_fkey |
| mentorship_logs | mentorship_pairs | pair_id -> id | mentorship_logs_pair_id_fkey |
| mentorship_pairs | students | mentee_id -> id | mentorship_pairs_mentee_id_fkey |
| mentorship_pairs | students | mentor_id -> id | mentorship_pairs_mentor_id_fkey |
| notifications_log | polls | poll_id -> id | notifications_log_poll_id_fkey |
| onboarding_assignments | onboarding_templates | template_id -> id | onboarding_assignments_template_id_fkey |
| onboarding_events | onboarding_assignments | assignment_id -> id | onboarding_events_assignment_id_fkey |
| onboarding_events | onboarding_tasks | task_id -> id | onboarding_events_task_id_fkey |
| onboarding_events | onboarding_phases | phase_id -> id | onboarding_events_phase_id_fkey |
| onboarding_evidence | onboarding_task_progress | task_progress_id -> id | onboarding_evidence_task_progress_id_fkey |
| onboarding_phase_progress | onboarding_assignments | assignment_id -> id | onboarding_phase_progress_assignment_id_fkey |
| onboarding_phase_progress | onboarding_phases | phase_id -> id | onboarding_phase_progress_phase_id_fkey |
| onboarding_phases | onboarding_templates | template_id -> id | onboarding_phases_template_id_fkey |
| onboarding_task_dependencies | onboarding_tasks | depends_on_task_id -> id | onboarding_task_dependencies_depends_on_task_id_fkey |
| onboarding_task_dependencies | onboarding_tasks | task_id -> id | onboarding_task_dependencies_task_id_fkey |
| onboarding_task_progress | onboarding_tasks | task_id -> id | onboarding_task_progress_task_id_fkey |
| onboarding_task_progress | onboarding_assignments | assignment_id -> id | onboarding_task_progress_assignment_id_fkey |
| onboarding_tasks | onboarding_phases | phase_id -> id | onboarding_tasks_phase_id_fkey |
| open_shifts | lab_days | lab_day_id -> id | open_shifts_lab_day_id_fkey |
| open_shifts | lab_users | created_by -> id | open_shifts_created_by_fkey |
| osce_observer_blocks | osce_observers | observer_id -> id | osce_observer_blocks_observer_id_fkey |
| osce_observer_blocks | osce_time_blocks | block_id -> id | osce_observer_blocks_block_id_fkey |
| osce_observers | osce_events | event_id -> id | osce_observers_event_id_fkey |
| osce_student_agencies | osce_events | event_id -> id | osce_student_agencies_event_id_fkey |
| osce_student_schedule | osce_events | event_id -> id | osce_student_schedule_event_id_fkey |
| osce_student_schedule | osce_time_blocks | time_block_id -> id | osce_student_schedule_time_block_id_fkey |
| osce_time_blocks | osce_events | event_id -> id | osce_time_blocks_event_id_fkey |
| peer_evaluations | lab_days | lab_day_id -> id | peer_evaluations_lab_day_id_fkey |
| peer_evaluations | students | evaluator_id -> id | peer_evaluations_evaluator_id_fkey |
| peer_evaluations | students | evaluated_id -> id | peer_evaluations_evaluated_id_fkey |
| preceptor_eval_tokens | students | student_id -> id | preceptor_eval_tokens_student_id_fkey |
| preceptor_eval_tokens | student_internships | internship_id -> id | preceptor_eval_tokens_internship_id_fkey |
| preceptor_feedback | student_internships | internship_id -> id | preceptor_feedback_internship_id_fkey |
| preceptor_feedback | students | student_id -> id | preceptor_feedback_student_id_fkey |
| print_failures | filament_types | filament_type_id -> id | print_failures_filament_type_id_fkey |
| print_failures | print_requests | request_id -> id | print_failures_request_id_fkey |
| print_failures | printers | printer_id -> id | print_failures_printer_id_fkey |
| print_notifications | print_requests | request_id -> id | print_notifications_request_id_fkey |
| print_request_history | print_requests | request_id -> id | print_request_history_request_id_fkey |
| print_request_materials | print_requests | request_id -> id | print_request_materials_request_id_fkey |
| print_request_materials | filament_types | filament_type_id -> id | print_request_materials_filament_type_id_fkey |
| print_requests | filament_types | filament_type_id -> id | print_requests_filament_type_id_fkey |
| print_requests | filament_types | material_preference_id -> id | print_requests_material_preference_id_fkey |
| print_requests | printers | printer_id -> id | print_requests_printer_id_fkey |
| print_requests | print_requests | reorder_of -> id | print_requests_reorder_of_fkey |
| printer_hour_adjustments | printers | printer_id -> id | printer_hour_adjustments_printer_id_fkey |
| printer_maintenance | printers | printer_id -> id | printer_maintenance_printer_id_fkey |
| program_outcomes | cohorts | cohort_id -> id | program_outcomes_cohort_id_fkey |
| programs | departments | department_id -> id | programs_department_id_fkey |
| protocol_completions | students | student_id -> id | protocol_completions_student_id_fkey |
| protocol_completions | lab_users | logged_by -> id | protocol_completions_logged_by_fkey |
| resource_bookings | bookable_resources | resource_id -> id | resource_bookings_resource_id_fkey |
| resource_versions | resources | resource_id -> id | resource_versions_resource_id_fkey |
| rubric_criteria | assessment_rubrics | rubric_id -> id | rubric_criteria_rubric_id_fkey |
| rubric_scenario_assignments | scenarios | scenario_id -> id | rubric_scenario_assignments_scenario_id_fkey |
| rubric_scenario_assignments | assessment_rubrics | rubric_id -> id | rubric_scenario_assignments_rubric_id_fkey |
| scenario_assessments | cohorts | cohort_id -> id | scenario_assessments_cohort_id_fkey |
| scenario_assessments | lab_groups | lab_group_id -> id | scenario_assessments_lab_group_id_fkey |
| scenario_assessments | students | team_lead_id -> id | scenario_assessments_team_lead_id_fkey |
| scenario_assessments | lab_stations | lab_station_id -> id | scenario_assessments_lab_station_id_fkey |
| scenario_assessments | lab_stations | station_id -> id | scenario_assessments_station_id_fkey |
| scenario_assessments | lab_days | lab_day_id -> id | scenario_assessments_lab_day_id_fkey |
| scenario_assessments | lab_users | graded_by -> id | scenario_assessments_graded_by_fkey |
| scenario_favorites | scenarios | scenario_id -> id | scenario_favorites_scenario_id_fkey |
| scenario_participation | lab_days | lab_day_id -> id | scenario_participation_lab_day_fkey |
| scenario_participation | lab_users | created_by_id -> id | scenario_participation_created_by_id_fkey |
| scenario_participation | lab_users | instructor_id -> id | scenario_participation_instructor_id_fkey |
| scenario_participation | students | student_id -> id | scenario_participation_student_id_fkey |
| scenario_participation | scenarios | scenario_id -> id | scenario_participation_scenario_id_fkey |
| scenario_ratings | scenarios | scenario_id -> id | scenario_ratings_scenario_id_fkey |
| scenario_tags | scenarios | scenario_id -> id | scenario_tags_scenario_id_fkey |
| scenario_versions | scenarios | scenario_id -> id | scenario_versions_scenario_id_fkey |
| scenarios | lab_users | created_by -> id | scenarios_created_by_fkey |
| seat_assignments | students | student_id -> id | seat_assignments_student_id_fkey |
| seat_assignments | seating_charts | seating_chart_id -> id | seat_assignments_seating_chart_id_fkey |
| seating_charts | cohorts | cohort_id -> id | seating_charts_cohort_id_fkey |
| seating_charts | classrooms | classroom_id -> id | seating_charts_classroom_id_fkey |
| seating_preferences | students | student_id -> id | seating_preferences_student_id_fkey |
| seating_preferences | students | other_student_id -> id | seating_preferences_other_student_id_fkey |
| shift_signups | lab_users | instructor_id -> id | shift_signups_instructor_id_fkey |
| shift_signups | lab_users | confirmed_by -> id | shift_signups_confirmed_by_fkey |
| shift_signups | open_shifts | shift_id -> id | shift_signups_shift_id_fkey |
| shift_swap_interest | shift_trade_requests | swap_request_id -> id | shift_swap_interest_swap_request_id_fkey |
| shift_trade_requests | open_shifts | requester_shift_id -> id | shift_trade_requests_requester_shift_id_fkey |
| shift_trade_requests | open_shifts | target_shift_id -> id | shift_trade_requests_target_shift_id_fkey |
| shift_trade_requests | lab_users | approved_by -> id | shift_trade_requests_approved_by_fkey |
| shift_trade_requests | lab_users | target_user_id -> id | shift_trade_requests_target_user_id_fkey |
| shift_trade_requests | lab_users | requester_id -> id | shift_trade_requests_requester_id_fkey |
| shift_trades | open_shifts | original_shift_id -> id | shift_trades_original_shift_id_fkey |
| skill_assessments | cohorts | cohort_id -> id | skill_assessments_cohort_id_fkey |
| skill_assessments | lab_stations | lab_station_id -> id | skill_assessments_lab_station_id_fkey |
| skill_assessments | lab_days | lab_day_id -> id | skill_assessments_lab_day_id_fkey |
| skill_assessments | students | student_id -> id | skill_assessments_student_id_fkey |
| skill_assessments | lab_users | graded_by -> id | skill_assessments_graded_by_fkey |
| skill_competencies | students | student_id -> id | skill_competencies_student_id_fkey |
| skill_competencies | skills | skill_id -> id | skill_competencies_skill_id_fkey |
| skill_documents | skills | skill_id -> id | skill_documents_skill_id_fkey |
| skill_documents | skill_drills | drill_id -> id | skill_documents_drill_id_fkey |
| skill_drill_cases | skill_drills | skill_drill_id -> id | skill_drill_cases_skill_drill_id_fkey |
| skill_sheet_assignments | skill_sheets | skill_sheet_id -> id | skill_sheet_assignments_skill_sheet_id_fkey |
| skill_sheet_steps | skill_sheets | skill_sheet_id -> id | skill_sheet_steps_skill_sheet_id_fkey |
| skill_sheets | canonical_skills | canonical_skill_id -> id | skill_sheets_canonical_skill_id_fkey |
| skill_signoffs | students | student_id -> id | skill_signoffs_student_id_fkey |
| skill_signoffs | lab_days | lab_day_id -> id | skill_signoffs_lab_day_id_fkey |
| skill_signoffs | skills | skill_id -> id | skill_signoffs_skill_id_fkey |
| station_completions | station_pool | station_id -> id | station_completions_station_id_fkey |
| station_completions | students | student_id -> id | station_completions_student_id_fkey |
| station_completions | lab_users | logged_by -> id | station_completions_logged_by_fkey |
| station_completions | lab_days | lab_day_id -> id | station_completions_lab_day_id_fkey |
| station_instructors | lab_users | user_id -> id | station_instructors_user_id_fkey |
| station_instructors | lab_stations | station_id -> id | station_instructors_station_id_fkey |
| station_pool | lab_users | created_by -> id | station_pool_created_by_fkey |
| station_pool | cohorts | cohort_id -> id | station_pool_cohort_id_fkey |
| station_skills | skills | skill_id -> id | station_skills_skill_id_fkey |
| station_skills | lab_stations | station_id -> id | station_skills_station_id_fkey |
| student_achievements | students | student_id -> id | student_achievements_student_id_fkey |
| student_case_stats | students | student_id -> id | student_case_stats_student_id_fkey |
| student_case_stats | cohorts | cohort_id -> id | student_case_stats_cohort_id_fkey |
| student_clinical_hours | cohorts | cohort_id -> id | student_clinical_hours_cohort_id_fkey |
| student_clinical_hours | students | student_id -> id | student_clinical_hours_student_id_fkey |
| student_communications | students | student_id -> id | student_communications_student_id_fkey |
| student_compliance_docs | cohorts | cohort_id -> id | student_compliance_docs_cohort_id_fkey |
| student_compliance_docs | students | student_id -> id | student_compliance_docs_student_id_fkey |
| student_compliance_records | students | student_id -> id | student_compliance_records_student_id_fkey |
| student_compliance_records | compliance_document_types | doc_type_id -> id | student_compliance_records_doc_type_id_fkey |
| student_documents | students | student_id -> id | student_documents_student_id_fkey |
| student_field_rides | cohorts | cohort_id -> id | student_field_rides_cohort_id_fkey |
| student_field_rides | students | student_id -> id | student_field_rides_student_id_fkey |
| student_group_assignments | students | student_id -> id | student_group_assignments_student_id_fkey |
| student_group_assignments | student_groups | group_id -> id | student_group_assignments_group_id_fkey |
| student_groups | cohorts | cohort_id -> id | student_groups_cohort_id_fkey |
| student_import_history | cohorts | cohort_id -> id | student_import_history_cohort_id_fkey |
| student_individual_tasks | students | student_id -> id | student_individual_tasks_student_id_fkey |
| student_individual_tasks | cohorts | cohort_id -> id | student_individual_tasks_cohort_id_fkey |
| student_individual_tasks | lab_users | completed_by -> id | student_individual_tasks_completed_by_fkey |
| student_individual_tasks | lab_users | assigned_by -> id | student_individual_tasks_assigned_by_fkey |
| student_internships | field_preceptors | preceptor_id -> id | student_internships_preceptor_id_fkey |
| student_internships | students | student_id -> id | student_internships_student_id_fkey |
| student_internships | agencies | agency_id -> id | student_internships_agency_id_fkey |
| student_internships | cohorts | cohort_id -> id | student_internships_cohort_id_fkey |
| student_lab_ratings | lab_days | lab_day_id -> id | student_lab_ratings_lab_day_id_fkey |
| student_lab_ratings | students | student_id -> id | student_lab_ratings_student_id_fkey |
| student_lab_signups | lab_days | lab_day_id -> id | student_lab_signups_lab_day_id_fkey |
| student_lab_signups | students | student_id -> id | student_lab_signups_student_id_fkey |
| student_learning_styles | students | student_id -> id | student_learning_styles_student_id_fkey |
| student_mce_clearance | students | student_id -> id | student_mce_clearance_student_id_fkey |
| student_mce_modules | students | student_id -> id | student_mce_modules_student_id_fkey |
| student_mce_modules | cohorts | cohort_id -> id | student_mce_modules_cohort_id_fkey |
| student_milestones | students | student_id -> id | student_milestones_student_id_fkey |
| student_notes | students | student_id -> id | student_notes_student_id_fkey |
| student_notes | lab_users | author_id -> id | student_notes_author_id_fkey |
| student_preceptor_assignments | student_internships | internship_id -> id | student_preceptor_assignments_internship_id_fkey |
| student_preceptor_assignments | field_preceptors | preceptor_id -> id | student_preceptor_assignments_preceptor_id_fkey |
| student_skill_evaluations | lab_days | lab_day_id -> id | student_skill_evaluations_lab_day_id_fkey |
| student_skill_evaluations | lab_users | evaluator_id -> id | student_skill_evaluations_evaluator_id_fkey |
| student_skill_evaluations | students | student_id -> id | student_skill_evaluations_student_id_fkey |
| student_skill_evaluations | skill_sheets | skill_sheet_id -> id | student_skill_evaluations_skill_sheet_id_fkey |
| student_task_status | cohort_tasks | cohort_task_id -> id | student_task_status_cohort_task_id_fkey |
| student_task_status | lab_users | completed_by -> id | student_task_status_completed_by_fkey |
| student_task_status | students | student_id -> id | student_task_status_student_id_fkey |
| students | cohorts | cohort_id -> id | students_cohort_id_fkey |
| submissions | polls | poll_id -> id | submissions_poll_id_fkey |
| substitute_requests | lab_days | lab_day_id -> id | substitute_requests_lab_day_id_fkey |
| summative_evaluation_scores | lab_users | graded_by -> id | summative_evaluation_scores_graded_by_fkey |
| summative_evaluation_scores | summative_evaluations | evaluation_id -> id | summative_evaluation_scores_evaluation_id_fkey |
| summative_evaluation_scores | students | student_id -> id | summative_evaluation_scores_student_id_fkey |
| summative_evaluations | cohorts | cohort_id -> id | summative_evaluations_cohort_id_fkey |
| summative_evaluations | lab_users | created_by -> id | summative_evaluations_created_by_fkey |
| summative_evaluations | summative_scenarios | scenario_id -> id | summative_evaluations_scenario_id_fkey |
| summative_evaluations | student_internships | internship_id -> id | summative_evaluations_internship_id_fkey |
| summative_scenarios | scenarios | linked_scenario_id -> id | summative_scenarios_linked_scenario_id_fkey |
| supply_barcodes | supply_items | supply_item_id -> id | supply_barcodes_supply_item_id_fkey |
| supply_categories | supply_categories | parent_category_id -> id | supply_categories_parent_category_id_fkey |
| supply_items | locations | location_id -> id | supply_items_location_id_fkey |
| supply_items | inventory_bins | bin_id -> id | supply_items_bin_id_fkey |
| supply_items | supply_categories | category_id -> id | supply_items_category_id_fkey |
| supply_notifications | supply_items | supply_item_id -> id | supply_notifications_supply_item_id_fkey |
| supply_transactions | supply_items | supply_item_id -> id | supply_transactions_supply_item_id_fkey |
| task_assignees | lab_users | assignee_id -> id | task_assignees_assignee_id_fkey |
| task_assignees | instructor_tasks | task_id -> id | task_assignees_task_id_fkey |
| task_comments | lab_users | author_id -> id | task_comments_author_id_fkey |
| task_comments | instructor_tasks | task_id -> id | task_comments_task_id_fkey |
| teaching_log | cohorts | cohort_id -> id | teaching_log_cohort_id_fkey |
| teaching_log | instructor_certifications | certification_id -> id | teaching_log_certification_id_fkey |
| teaching_log | lab_days | lab_day_id -> id | teaching_log_lab_day_id_fkey |
| teaching_log | lab_users | instructor_id -> id | teaching_log_instructor_id_fkey |
| team_lead_log | scenario_assessments | scenario_assessment_id -> id | team_lead_log_scenario_assessment_id_fkey |
| team_lead_log | scenarios | scenario_id -> id | team_lead_log_scenario_id_fkey |
| team_lead_log | lab_stations | lab_station_id -> id | team_lead_log_lab_station_id_fkey |
| team_lead_log | cohorts | cohort_id -> id | team_lead_log_cohort_id_fkey |
| team_lead_log | lab_days | lab_day_id -> id | team_lead_log_lab_day_id_fkey |
| team_lead_log | students | student_id -> id | team_lead_log_student_id_fkey |
| template_review_comments | template_review_items | review_item_id -> id | template_review_comments_review_item_id_fkey |
| template_review_items | lab_days | lab_day_id -> id | template_review_items_lab_day_id_fkey |
| template_review_items | template_reviews | review_id -> id | template_review_items_review_id_fkey |
| template_reviews | cohorts | cohort_id -> id | template_reviews_cohort_id_fkey |
| timer_display_tokens | lab_users | created_by -> id | timer_display_tokens_created_by_fkey |
| user_departments | lab_users | user_id -> id | user_departments_user_id_fkey |
| user_departments | departments | department_id -> id | user_departments_department_id_fkey |
| user_endorsements | lab_users | user_id -> id | user_endorsements_user_id_fkey |
| user_endorsements | departments | department_id -> id | user_endorsements_department_id_fkey |
| user_roles | lab_users | user_id -> id | user_roles_user_id_fkey |
| webhook_deliveries | webhooks | webhook_id -> id | webhook_deliveries_webhook_id_fkey |

---

## Schema Reconciliation Additions (2026-06-08)

> Tables present in the live Supabase database but missing from the original
> 2026-03-08 auto-generation. Generated directly from live introspection
> (columns, PK/FK, indexes, RLS). Source of truth = live DB.

### LVFR AEMT (24 tables)

#### `lvfr_aemt_assessments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| category | text | NO |  |  |
| day_number | integer | YES |  |  |
| date | date | YES |  |  |
| title | text | NO |  |  |
| question_count | integer | YES |  |  |
| chapters | ARRAY | YES |  |  |
| pass_score | integer | YES | 80 |  |
| note | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `lvfr_aemt_assessments_pkey`

**RLS Policies:**
- `service_role_lvfr_assessments` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_chapters`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| number | integer | NO |  |  |
| title | text | NO |  |  |
| module_id | text | YES |  | FK -> lvfr_aemt_modules.id |
| teaching_day | jsonb | YES |  |  |
| estimated_lecture_min | integer | YES | 0 |  |
| estimated_lab_min | integer | YES | 0 |  |
| key_topics | ARRAY | YES |  |  |
| note | text | YES |  |  |
| status | text | YES | 'not_started'::text |  |
| completed_date | date | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `module_id` -> `lvfr_aemt_modules.id` (lvfr_aemt_chapters_module_id_fkey)

**Check Constraints:**
- `lvfr_aemt_chapters_status_check`: `((status = ANY (ARRAY['not_started'::text, 'in_progress'::text, 'completed'::text])))`

**Indexes:**
- `lvfr_aemt_chapters_pkey`
- `idx_lvfr_chapters_module`

**RLS Policies:**
- `service_role_lvfr_chapters` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_content_blocks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| name | text | NO |  |  |
| duration_min | integer | NO |  |  |
| block_type | text | NO |  |  |
| min_instructors | integer | YES | 1 |  |
| equipment | ARRAY | YES |  |  |
| chapter_id | text | YES |  |  |
| module_id | text | YES |  |  |
| can_split | boolean | YES | false |  |
| notes | text | YES |  |  |
| color | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `lvfr_aemt_content_blocks_block_type_check`: `((block_type = ANY (ARRAY['lecture'::text, 'lab'::text, 'exam'::text, 'quiz'::text, 'checkpoint'::text, 'activity'::text, 'group_testing'::text, 'admin'::text, 'break'::text])))`

**Indexes:**
- `lvfr_aemt_content_blocks_pkey`

**RLS Policies:**
- `content_blocks_service` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_course_days`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| day_number | integer | NO |  |  |
| date | date | NO |  |  |
| day_of_week | text | NO |  |  |
| week_number | integer | NO |  |  |
| module_id | text | YES |  | FK -> lvfr_aemt_modules.id |
| day_type | text | NO |  |  |
| title | text | YES |  |  |
| chapters_covered | ARRAY | YES |  |  |
| has_lab | boolean | YES | false |  |
| lab_name | text | YES |  |  |
| has_exam | boolean | YES | false |  |
| exam_name | text | YES |  |  |
| exam_module | text | YES |  |  |
| has_quiz | boolean | YES | false |  |
| quiz_chapters | ARRAY | YES |  |  |
| time_blocks | jsonb | YES |  |  |
| reinforcement_activities | jsonb | YES |  |  |
| status | text | YES | 'scheduled'::text |  |
| completion_notes | text | YES |  |  |
| completed_by | text | YES |  |  |
| completed_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `module_id` -> `lvfr_aemt_modules.id` (lvfr_aemt_course_days_module_id_fkey)

**Check Constraints:**
- `lvfr_aemt_course_days_day_type_check`: `((day_type = ANY (ARRAY['new_content'::text, 'lab_day'::text, 'lab_review'::text, 'exam_and_content'::text, 'content_and_exam'::text, 'exam_and_practice'::text, 'review_practice'::text, 'exam_and_review'::text, 'final_exam'::text, 'supplementary'::text])))`
- `lvfr_aemt_course_days_status_check`: `((status = ANY (ARRAY['scheduled'::text, 'completed'::text, 'modified'::text, 'cancelled'::text])))`

**Indexes:**
- `lvfr_aemt_course_days_pkey`
- `lvfr_aemt_course_days_day_number_key`
- `idx_lvfr_course_days_module`
- `idx_lvfr_course_days_date`

**RLS Policies:**
- `service_role_lvfr_course_days` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_files`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| title | text | NO |  |  |
| description | text | YES |  |  |
| file_url | text | NO |  |  |
| file_type | text | YES |  |  |
| file_size | integer | YES |  |  |
| module_id | text | YES |  |  |
| chapter_id | text | YES |  |  |
| day_number | integer | YES |  |  |
| uploaded_by | uuid | YES |  | FK -> lab_users.id |
| uploaded_at | timestamp with time zone | YES | now() |  |
| visible_to_students | boolean | YES | true |  |

**Foreign Keys:**
- `uploaded_by` -> `lab_users.id` (lvfr_aemt_files_uploaded_by_fkey)

**Indexes:**
- `lvfr_aemt_files_pkey`
- `idx_lvfr_files_module`

**RLS Policies:**
- `service_role_lvfr_files` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_grades`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  | FK -> students.id |
| assessment_id | text | YES |  | FK -> lvfr_aemt_assessments.id |
| date_taken | date | YES |  |  |
| score_percent | numeric | YES |  |  |
| passed | boolean | YES |  |  |
| questions_correct | integer | YES |  |  |
| questions_total | integer | YES |  |  |
| source | text | YES | 'manual'::text |  |
| imported_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `assessment_id` -> `lvfr_aemt_assessments.id` (lvfr_aemt_grades_assessment_id_fkey)
- `student_id` -> `students.id` (lvfr_aemt_grades_student_id_fkey)

**Check Constraints:**
- `lvfr_aemt_grades_source_check`: `((source = ANY (ARRAY['emstesting_import'::text, 'manual'::text, 'webapp'::text])))`

**Indexes:**
- `lvfr_aemt_grades_pkey`
- `lvfr_aemt_grades_student_id_assessment_id_key`
- `idx_lvfr_grades_student`
- `idx_lvfr_grades_assessment`

**RLS Policies:**
- `service_role_lvfr_grades` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_instructor_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| day_number | integer | NO |  |  |
| date | date | NO |  |  |
| primary_instructor_id | uuid | YES |  | FK -> lab_users.id |
| secondary_instructor_id | uuid | YES |  | FK -> lab_users.id |
| additional_instructors | ARRAY | YES |  |  |
| min_instructors | integer | YES | 1 |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `primary_instructor_id` -> `lab_users.id` (lvfr_aemt_instructor_assignments_primary_instructor_id_fkey)
- `secondary_instructor_id` -> `lab_users.id` (lvfr_aemt_instructor_assignments_secondary_instructor_id_fkey)

**Indexes:**
- `lvfr_aemt_instructor_assignments_pkey`
- `lvfr_aemt_instructor_assignments_day_number_key`
- `idx_lvfr_assignments_date`

**RLS Policies:**
- `service_role_lvfr_assign` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_instructor_availability`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| date | date | NO |  |  |
| am1_available | boolean | YES | false |  |
| mid_available | boolean | YES | false |  |
| pm1_available | boolean | YES | false |  |
| pm2_available | boolean | YES | false |  |
| status | text | YES | 'available'::text |  |
| notes | text | YES |  |  |
| source | text | YES | 'manual'::text |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (lvfr_aemt_instructor_availability_instructor_id_fkey)

**Check Constraints:**
- `lvfr_aemt_instructor_availability_source_check`: `((source = ANY (ARRAY['shift_calc'::text, 'manual_override'::text, 'imported'::text])))`
- `lvfr_aemt_instructor_availability_status_check`: `((status = ANY (ARRAY['available'::text, 'partial'::text, 'conflict'::text, 'on_shift'::text, 'coming_off'::text])))`

**Indexes:**
- `lvfr_aemt_instructor_availability_pkey`
- `lvfr_aemt_instructor_availability_instructor_id_date_key`
- `idx_lvfr_avail_instructor`
- `idx_lvfr_avail_date`

**RLS Policies:**
- `service_role_lvfr_avail` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_medications`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| generic_name | text | NO |  |  |
| brand_names | ARRAY | YES |  |  |
| drug_class | text | YES |  |  |
| mechanism_of_action | text | YES |  |  |
| indications | ARRAY | YES |  |  |
| contraindications | ARRAY | YES |  |  |
| dose_adult | text | YES |  |  |
| dose_pediatric | text | YES |  |  |
| route | ARRAY | YES |  |  |
| onset | text | YES |  |  |
| duration | text | YES |  |  |
| side_effects | ARRAY | YES |  |  |
| special_considerations | text | YES |  |  |
| snhd_formulary | boolean | YES | false |  |
| checkpoint_blanks | ARRAY | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `lvfr_aemt_medications_pkey`

**RLS Policies:**
- `service_role_lvfr_medications` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_modules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| number | integer | NO |  |  |
| name | text | NO |  |  |
| chapters | ARRAY | YES |  |  |
| exam_day | integer | YES |  |  |
| week_range | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `lvfr_aemt_modules_pkey`

**RLS Policies:**
- `service_role_lvfr_modules` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_pharm_checkpoints`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  | FK -> students.id |
| practitioner_email | text | YES |  |  |
| checkpoint_date | date | YES |  |  |
| difficulty_level | integer | YES |  |  |
| medications_tested | ARRAY | YES |  |  |
| responses | jsonb | YES |  |  |
| score_percent | numeric | YES |  |  |
| passed | boolean | YES |  |  |
| completed_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (lvfr_aemt_pharm_checkpoints_student_id_fkey)

**Check Constraints:**
- `lvfr_aemt_pharm_checkpoints_difficulty_level_check`: `((difficulty_level = ANY (ARRAY[1, 2, 3])))`

**Indexes:**
- `lvfr_aemt_pharm_checkpoints_pkey`
- `idx_lvfr_pharm_ck_student`

**RLS Policies:**
- `service_role_lvfr_pharm_ck` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_pharm_practice_sessions`

Public (no-login) pharm quiz submissions from `/lvfr-aemt/pharm/practice`. Added 2026-06-29 (commit `5a25d458`).

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_name | text | NO |  |  |
| student_identifier | text | NO |  | Name + last-4 or similar |
| difficulty_level | integer | NO | 1 | 1, 2, or 3 |
| score_percent | numeric | YES |  |  |
| passed | boolean | YES |  |  |
| responses | jsonb | YES |  | Per-question answers + scoring |
| ip_address | text | YES |  |  |
| submitted_at | timestamptz | YES | now() |  |

**Indexes:**
- `idx_lvfr_pharm_practice_identifier`
- `idx_lvfr_pharm_practice_submitted_at`

**RLS Policies:**
- RLS enabled, no client-facing policies (service key bypasses)

#### `lvfr_aemt_plan_instances`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | YES |  | FK -> lvfr_aemt_plan_templates.id |
| name | text | NO |  |  |
| start_date | date | NO |  |  |
| status | text | YES | 'draft'::text |  |
| published_at | timestamp with time zone | YES |  |  |
| published_by | uuid | YES |  | FK -> lab_users.id |
| notes | text | YES |  |  |
| created_by | uuid | YES |  | FK -> lab_users.id |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `template_id` -> `lvfr_aemt_plan_templates.id` (lvfr_aemt_plan_instances_template_id_fkey)
- `published_by` -> `lab_users.id` (lvfr_aemt_plan_instances_published_by_fkey)
- `created_by` -> `lab_users.id` (lvfr_aemt_plan_instances_created_by_fkey)

**Check Constraints:**
- `lvfr_aemt_plan_instances_status_check`: `((status = ANY (ARRAY['draft'::text, 'published'::text, 'archived'::text])))`

**Indexes:**
- `lvfr_aemt_plan_instances_pkey`
- `idx_plan_instances_template`
- `idx_plan_instances_created`

**RLS Policies:**
- `plan_instances_service` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_plan_placements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instance_id | uuid | YES |  | FK -> lvfr_aemt_plan_instances.id |
| content_block_id | text | YES |  | FK -> lvfr_aemt_content_blocks.id |
| day_number | integer | NO |  |  |
| date | date | YES |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| duration_min | integer | NO |  |  |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| instructor_name | text | YES |  |  |
| confirmed | boolean | YES | false |  |
| confirmed_by | text | YES |  |  |
| confirmed_at | timestamp with time zone | YES |  |  |
| custom_title | text | YES |  |  |
| custom_notes | text | YES |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `instance_id` -> `lvfr_aemt_plan_instances.id` (lvfr_aemt_plan_placements_instance_id_fkey)
- `content_block_id` -> `lvfr_aemt_content_blocks.id` (lvfr_aemt_plan_placements_content_block_id_fkey)
- `instructor_id` -> `lab_users.id` (lvfr_aemt_plan_placements_instructor_id_fkey)

**Indexes:**
- `lvfr_aemt_plan_placements_pkey`
- `lvfr_aemt_plan_placements_instance_id_content_block_id_day__key`
- `idx_placements_instance`
- `idx_placements_day`

**RLS Policies:**
- `plan_placements_service` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_plan_placements_backups`

Added 2026-07-12 as the data-safety guard for `POST /api/lvfr-aemt/planner/reseed` (and `scripts/reseed-lvfr-schedule.js --direct`): both paths snapshot every existing `lvfr_aemt_plan_placements` row for the instance into this table (as JSON) before deleting and reinserting from the hardcoded schedule, and refuse to run at all without an explicit confirm flag.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instance_id | uuid | NO |  | not FK-constrained (backup survives instance deletion) |
| row_count | integer | NO |  |  |
| placements | jsonb | NO |  | full row snapshot of the replaced `lvfr_aemt_plan_placements` rows |
| created_by | text | YES |  | email or script identifier that triggered the reseed |
| created_at | timestamptz | YES | now() |  |

**Indexes:**
- `lvfr_aemt_plan_placements_backups_pkey`
- `idx_plan_placements_backups_instance`

**RLS Policies:**
- `plan_placements_backups_service` (ALL, PERMISSIVE, roles: {service_role})

**Restore path:** `select placements from lvfr_aemt_plan_placements_backups where id = '<id>'`, then re-insert each row into `lvfr_aemt_plan_placements` after removing the reseeded rows for that instance.

#### `lvfr_aemt_plan_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| total_weeks | integer | YES | 10 |  |
| days_per_week | integer | YES | 3 |  |
| class_days | ARRAY | YES | ARRAY['Tuesday'::text, 'Wednesday'::text, 'Thursday'::text] |  |
| day_start_time | time without time zone | YES | '07:30:00'::time without time zone |  |
| day_end_time | time without time zone | YES | '15:30:00'::time without time zone |  |
| lunch_start | time without time zone | YES | '12:00:00'::time without time zone |  |
| lunch_end | time without time zone | YES | '13:00:00'::time without time zone |  |
| created_by | uuid | YES |  | FK -> lab_users.id |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| placement_snapshot | jsonb | YES |  |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (lvfr_aemt_plan_templates_created_by_fkey)

**Indexes:**
- `lvfr_aemt_plan_templates_pkey`
- `lvfr_plan_templates_name_unique`

**RLS Policies:**
- `plan_templates_service` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_prerequisites`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| block_id | text | NO |  | FK -> lvfr_aemt_content_blocks.id |
| requires_block_id | text | NO |  | FK -> lvfr_aemt_content_blocks.id |
| rule_type | text | YES | 'must_precede'::text |  |

**Foreign Keys:**
- `block_id` -> `lvfr_aemt_content_blocks.id` (lvfr_aemt_prerequisites_block_id_fkey)
- `requires_block_id` -> `lvfr_aemt_content_blocks.id` (lvfr_aemt_prerequisites_requires_block_id_fkey)

**Check Constraints:**
- `lvfr_aemt_prerequisites_rule_type_check`: `((rule_type = ANY (ARRAY['must_precede'::text, 'same_day'::text, 'consecutive_day'::text, 'within_2_days'::text])))`

**Indexes:**
- `lvfr_aemt_prerequisites_pkey`
- `lvfr_aemt_prerequisites_block_id_requires_block_id_rule_typ_key`
- `idx_prerequisites_block`
- `idx_prerequisites_requires`

**RLS Policies:**
- `prerequisites_service` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_shift_patterns`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| pattern_type | text | YES |  |  |
| pattern_config | jsonb | YES |  |  |
| effective_start | date | YES |  |  |
| effective_end | date | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (lvfr_aemt_shift_patterns_instructor_id_fkey)

**Check Constraints:**
- `lvfr_aemt_shift_patterns_pattern_type_check`: `((pattern_type = ANY (ARRAY['48_96'::text, 'weekly'::text, 'custom'::text, 'conditional'::text])))`

**Indexes:**
- `lvfr_aemt_shift_patterns_pkey`

**RLS Policies:**
- `service_role_lvfr_shift` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_skill_attempts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  | FK -> students.id |
| skill_id | text | YES |  | FK -> lvfr_aemt_skills.id |
| attempt_number | integer | YES | 1 |  |
| date | date | YES |  |  |
| evaluator_id | uuid | YES |  | FK -> lab_users.id |
| result | text | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `skill_id` -> `lvfr_aemt_skills.id` (lvfr_aemt_skill_attempts_skill_id_fkey)
- `evaluator_id` -> `lab_users.id` (lvfr_aemt_skill_attempts_evaluator_id_fkey)
- `student_id` -> `students.id` (lvfr_aemt_skill_attempts_student_id_fkey)

**Check Constraints:**
- `lvfr_aemt_skill_attempts_result_check`: `((result = ANY (ARRAY['pass'::text, 'fail'::text])))`

**Indexes:**
- `lvfr_aemt_skill_attempts_pkey`
- `idx_lvfr_skill_att_student`
- `idx_lvfr_skill_att_skill`

**RLS Policies:**
- `service_role_lvfr_skill_att` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_skill_status`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  | FK -> students.id |
| skill_id | text | YES |  | FK -> lvfr_aemt_skills.id |
| status | text | YES | 'not_started'::text |  |
| total_attempts | integer | YES | 0 |  |
| last_attempt_date | date | YES |  |  |
| completed_date | date | YES |  |  |

**Foreign Keys:**
- `skill_id` -> `lvfr_aemt_skills.id` (lvfr_aemt_skill_status_skill_id_fkey)
- `student_id` -> `students.id` (lvfr_aemt_skill_status_student_id_fkey)

**Check Constraints:**
- `lvfr_aemt_skill_status_status_check`: `((status = ANY (ARRAY['not_started'::text, 'in_progress'::text, 'satisfactory'::text, 'needs_remediation'::text, 'failed'::text])))`

**Indexes:**
- `lvfr_aemt_skill_status_pkey`
- `lvfr_aemt_skill_status_student_id_skill_id_key`
- `idx_lvfr_skill_status_student`
- `idx_lvfr_skill_status_skill`

**RLS Policies:**
- `service_role_lvfr_skill_status` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_skill_class_completion`

Side 1 of skills tracking: CLASS-level (roster-based) completion. Marking a
skill "covered" (per cohort) treats it complete for the whole roster — NOT
per-student scored. Rare individual failures are documented by hand off the
blank reference sheet, not tracked here. (migration `20260629_lvfr_skill_class_completion.sql`)

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  | FK -> cohorts.id (ON DELETE CASCADE) |
| skill_id | text | NO |  | FK -> lvfr_aemt_skills.id (ON DELETE CASCADE) |
| completed | boolean | NO | false |  |
| completed_date | date | YES |  | set to current date when marked covered |
| completed_by | text | YES |  | email of instructor who marked it |
| notes | text | YES |  |  |
| updated_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (`lvfr_skill_class_completion_cohort_fk`)
- `skill_id` -> `lvfr_aemt_skills.id` (`lvfr_skill_class_completion_skill_fk`)

**Indexes:**
- `lvfr_aemt_skill_class_completion_pkey`
- `lvfr_skill_class_completion_cohort_skill_key` (UNIQUE on cohort_id, skill_id)
- `idx_lvfr_skill_class_completion_cohort`

**RLS Policies:**
- RLS enabled, no public policy (API uses the service-role client).

#### `lvfr_aemt_skills`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | text | NO |  | PK |
| category | text | NO |  |  |
| name | text | NO |  |  |
| description | text | YES |  |  |
| nremt_tested | boolean | YES | false |  |
| introduced_day | integer | YES |  |  |
| practice_days | ARRAY | YES |  |  |
| evaluation_day | integer | YES |  |  |
| min_practice_attempts | integer | YES | 1 |  |
| equipment_needed | ARRAY | YES |  |  |
| safety_note | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `lvfr_aemt_skills_pkey`

**RLS Policies:**
- `service_role_lvfr_skills` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_aemt_supplementary_days`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| day_number | integer | YES |  |  |
| date | date | NO |  |  |
| day_of_week | text | YES |  |  |
| week_number | integer | YES |  |  |
| title | text | YES |  |  |
| description | text | YES |  |  |
| time_start | text | YES |  |  |
| time_end | text | YES |  |  |
| type | text | YES | 'supplementary'::text |  |
| instructor | text | YES |  |  |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (lvfr_aemt_supplementary_days_instructor_id_fkey)

**Check Constraints:**
- `lvfr_aemt_supplementary_days_type_check`: `((type = ANY (ARRAY['supplementary'::text, 'ride_along'::text, 'testing'::text, 'graduation'::text])))`

**Indexes:**
- `lvfr_aemt_supplementary_days_pkey`
- `lvfr_aemt_supplementary_days_day_number_key`

**RLS Policies:**
- `service_role_lvfr_supplementary` (ALL, PERMISSIVE, roles: {service_role})

#### `lvfr_day_schedule`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| date | date | NO |  |  |
| cohort_id | uuid | YES |  | FK -> cohorts.id |
| session | text | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |
| brief | text | YES |  |  |
| debrief | text | YES |  |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (lvfr_day_schedule_cohort_id_fkey)

**Check Constraints:**
- `lvfr_day_schedule_session_check`: `((session = ANY (ARRAY['morning'::text, 'afternoon'::text, 'full_day'::text])))`

**Indexes:**
- `lvfr_day_schedule_pkey`
- `uq_lvfr_day_schedule_date_session`
- `idx_lvfr_day_schedule_date`

**RLS Policies:**
- `authenticated can read day schedule` (SELECT, PERMISSIVE, roles: {authenticated})
- `realtime anon can read day schedule` (SELECT, PERMISSIVE, roles: {anon})

#### `lvfr_platoon_schedule`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| date | date | NO |  |  |
| platoon | text | NO |  |  |
| is_bid_day | boolean | NO | false |  |
| notes | text | YES |  |  |
| year | integer | NO |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Check Constraints:**
- `lvfr_platoon_schedule_platoon_check`: `((platoon = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'off'::text])))`

**Indexes:**
- `lvfr_platoon_schedule_pkey`
- `lvfr_platoon_schedule_date_key`
- `idx_lvfr_platoon_schedule_year`

#### `lvfr_schedule_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| day_schedule_id | uuid | NO |  | FK -> lvfr_day_schedule.id |
| title | text | NO |  |  |
| item_type | text | YES |  |  |
| estimated_minutes | integer | YES |  |  |
| sort_order | integer | NO | 0 |  |
| is_completed | boolean | NO | false |  |
| completed_at | timestamp with time zone | YES |  |  |
| completed_by | uuid | YES |  | FK -> lab_users.id |
| notes | text | YES |  |  |
| source_block_id | uuid | YES |  | FK -> pmi_schedule_blocks.id |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |
| requirement | text | NO | 'required'::text |  |
| description | text | YES |  |  |
| time_label | text | YES |  |  |

**Foreign Keys:**
- `day_schedule_id` -> `lvfr_day_schedule.id` (lvfr_schedule_items_day_schedule_id_fkey)
- `completed_by` -> `lab_users.id` (lvfr_schedule_items_completed_by_fkey)
- `source_block_id` -> `pmi_schedule_blocks.id` (lvfr_schedule_items_source_block_id_fkey)

**Check Constraints:**
- `lvfr_schedule_items_item_type_check`: `(((item_type IS NULL) OR (item_type = ANY (ARRAY['chapter'::text, 'quiz'::text, 'skills'::text, 'break'::text, 'lab'::text, 'exam'::text, 'other'::text, 'activity'::text]))))` — 'activity' added 20260627 for Tier-2 items
- `lvfr_schedule_items_requirement_check`: `((requirement = ANY (ARRAY['required'::text, 'optional'::text, 'info'::text])))`

**Indexes:**
- `lvfr_schedule_items_pkey`
- `idx_lvfr_schedule_items_day_schedule_id`
- `idx_lvfr_schedule_items_source_block_id`

**RLS Policies:**
- `authenticated can read items` (SELECT, PERMISSIVE, roles: {authenticated})
- `realtime anon can read items` (SELECT, PERMISSIVE, roles: {anon})

### Module park flags (1 table)

#### `module_flags`

Last updated: 2026-10-19. RLS on, no policies (service role only). Key = route prefix; `enabled=false` means parked.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| key | text | NO |  | PK, route prefix e.g. `/attendance` |
| enabled | boolean | NO | true | false = parked |
| parked_at | timestamptz | YES |  |  |
| note | text | YES |  | shown on parked page |
| updated_by | text | YES |  |  |
| updated_at | timestamptz | NO | now() |  |

### Pre-Internship Self-Assessment (2 tables)

Last updated: 2026-10-19 (RAE R1/3). Both tables: RLS on, no policies (service role via `/api/preinternship/*` only). Soft-delete via `deleted_at`; the app never hard-deletes. Migration `20261019_preinternship_self_assessment.sql`.

#### `preinternship_responses`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO |  | FK lab_users(id); UNIQUE; this is the "response id" exposed to the client |
| cohort_id | uuid | YES |  | FK cohorts(id), from students.cohort_id by email at save time |
| v | integer | NO | 1 | schema version |
| name, cohort, email | text | YES |  | as submitted |
| ratings, scenarios, reflections, prefs | jsonb | NO | '{}' | ids/option keys per content.js; reflections r1/r2 instructor-only |
| ack | boolean | NO | false |  |
| submitted_at | timestamptz | YES |  | set by the server |
| locked | boolean | NO | false | set true when a review is saved; instructor unlock resets |
| deleted_at | timestamptz | YES |  | soft delete |
| created_at, updated_at | timestamptz | NO | now() |  |

#### `preinternship_reviews`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| record_key | text | NO |  | UNIQUE, `'r-' + response user_id` |
| response_id | uuid | NO |  | FK preinternship_responses(id); UNIQUE |
| instr, academic, summary | jsonb | NO | '{}' |  |
| prepared_by | text | YES |  |  |
| deleted_at | timestamptz | YES |  | soft delete |
| created_at, updated_at | timestamptz | NO | now() |  |

#### `preinternship_windows`

Last updated: 2026-10-20 (RAE R2/3). Migration `20261020_preinternship_windows.sql`. RLS on, no policies. A cohort's students reach the self-assessment only while a row has opens_at <= now() and (closes_at is null or > now()); no row = closed.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  | FK cohorts(id); UNIQUE |
| opens_at | timestamptz | NO | now() |  |
| closes_at | timestamptz | YES |  | null = no close date |
| created_by | text | YES |  |  |
| created_at | timestamptz | NO | now() |  |

### PMI Scheduling (Master Calendar) (9 tables)

#### `pmi_academic_years`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| year | integer | NO |  |  |
| s1_start_date | date | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Indexes:**
- `pmi_academic_years_pkey`
- `pmi_academic_years_year_unique`

#### `pmi_block_instructors`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| schedule_block_id | uuid | NO |  | FK -> pmi_schedule_blocks.id |
| instructor_id | uuid | NO |  | FK -> lab_users.id |
| role | text | YES | 'primary'::text |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (pmi_block_instructors_instructor_id_fkey)
- `schedule_block_id` -> `pmi_schedule_blocks.id` (pmi_block_instructors_schedule_block_id_fkey)

**Check Constraints:**
- `pmi_block_instructors_role_check`: `((role = ANY (ARRAY['primary'::text, 'secondary'::text, 'observer'::text])))`

**Indexes:**
- `pmi_block_instructors_pkey`
- `pmi_block_instructors_schedule_block_id_instructor_id_key`
- `idx_block_instructors_block`
- `idx_block_instructors_instr`

**RLS Policies:**
- `Authenticated users can read pmi_block_instructors` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_block_instructors` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_course_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| program_type | text | NO |  |  |
| semester_number | integer | YES |  |  |
| course_code | text | NO |  |  |
| course_name | text | NO |  |  |
| duration_type | text | YES | 'full'::text |  |
| day_index | integer | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| block_type | text | YES | 'lecture'::text |  |
| is_online | boolean | YES | false |  |
| replaces_course_id | uuid | YES |  | FK -> pmi_course_templates.id |
| color | text | YES |  |  |
| notes | text | YES |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamp with time zone | YES | now() |  |
| default_instructor_id | uuid | YES |  | FK -> lab_users.id |
| default_instructor_name | text | YES |  |  |
| active_weeks | text | YES | 'all'::text |  |
| default_instructor_ids | ARRAY | YES | '{}'::uuid[] |  |
| lab_day_index | text | YES | 'day2'::text |  |

**Foreign Keys:**
- `replaces_course_id` -> `pmi_course_templates.id` (pmi_course_templates_replaces_course_id_fkey)
- `default_instructor_id` -> `lab_users.id` (pmi_course_templates_default_instructor_id_fkey)

**Check Constraints:**
- `pmi_course_templates_duration_type_check`: `((duration_type = ANY (ARRAY['full'::text, 'first_half'::text, 'second_half'::text])))`
- `pmi_course_templates_program_type_check`: `((program_type = ANY (ARRAY['paramedic'::text, 'emt'::text, 'aemt'::text, 'other'::text])))`

**Indexes:**
- `pmi_course_templates_pkey`
- `idx_course_templates_program`
- `idx_course_templates_replaces`
- `idx_course_templates_default_instructor`

**RLS Policies:**
- `Authenticated users can read course templates` (SELECT, PERMISSIVE, roles: {authenticated})
- `Lead instructors can manage course templates` (ALL, PERMISSIVE, roles: {authenticated})

#### `pmi_instructor_workload`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| semester_id | uuid | NO |  | FK -> pmi_semesters.id |
| instructor_id | uuid | NO |  | FK -> lab_users.id |
| week_number | integer | NO |  |  |
| week_start_date | date | NO |  |  |
| total_hours | numeric | YES | 0 |  |
| block_count | integer | YES | 0 |  |
| programs | ARRAY | YES |  |  |
| updated_at | timestamp with time zone | YES | now() |  |
| class_hours | numeric | YES | 0 |  |
| lab_hours | numeric | YES | 0 |  |
| lvfr_hours | numeric | YES | 0 |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (pmi_instructor_workload_instructor_id_fkey)
- `semester_id` -> `pmi_semesters.id` (pmi_instructor_workload_semester_id_fkey)

**Indexes:**
- `pmi_instructor_workload_pkey`
- `pmi_instructor_workload_semester_id_instructor_id_week_numb_key`
- `idx_instructor_workload_sem`

**RLS Policies:**
- `Authenticated users can read pmi_instructor_workload` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_instructor_workload` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_program_schedules`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| semester_id | uuid | NO |  | FK -> pmi_semesters.id |
| cohort_id | uuid | NO |  | FK -> cohorts.id |
| class_days | ARRAY | NO |  |  |
| color | text | YES | '#3B82F6'::text |  |
| label | text | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (pmi_program_schedules_cohort_id_fkey)
- `semester_id` -> `pmi_semesters.id` (pmi_program_schedules_semester_id_fkey)

**Indexes:**
- `pmi_program_schedules_pkey`
- `pmi_program_schedules_semester_id_cohort_id_key`
- `idx_program_schedules_sem`

**RLS Policies:**
- `Authenticated users can read pmi_program_schedules` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_program_schedules` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_room_availability`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| room_id | uuid | NO |  | FK -> pmi_rooms.id |
| day_of_week | integer | YES |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| rule_type | text | NO |  |  |
| label | text | YES |  |  |
| semester_id | uuid | YES |  | FK -> pmi_semesters.id |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `room_id` -> `pmi_rooms.id` (pmi_room_availability_room_id_fkey)
- `semester_id` -> `pmi_semesters.id` (pmi_room_availability_semester_id_fkey)

**Check Constraints:**
- `pmi_room_availability_day_of_week_check`: `(((day_of_week >= 0) AND (day_of_week <= 6)))`
- `pmi_room_availability_rule_type_check`: `((rule_type = ANY (ARRAY['available'::text, 'blocked'::text, 'shared'::text])))`

**Indexes:**
- `pmi_room_availability_pkey`
- `idx_room_availability_room`

**RLS Policies:**
- `Authenticated users can read pmi_room_availability` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_room_availability` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_rooms`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| room_type | text | NO |  |  |
| capacity | integer | YES |  |  |
| notes | text | YES |  |  |
| is_active | boolean | YES | true |  |
| display_order | integer | YES | 0 |  |
| created_at | timestamp with time zone | YES | now() |  |
| is_lab_location | boolean | NO | false | Canonical lab-station picker members (Classroom 1 (EMT), Classroom 2 (Paramedic), Lab Room 1 (Big), Lab Room 2 (Small), Ambulance, Common Area, Outside, Other). The Hospital retired via is_active=false. |

**Check Constraints:**
- `pmi_rooms_room_type_check`: `((room_type = ANY (ARRAY['classroom'::text, 'lab'::text, 'computer_lab'::text, 'commons'::text, 'other'::text])))`

**Indexes:**
- `pmi_rooms_pkey`
- `pmi_rooms_name_key`

**RLS Policies:**
- `Authenticated users can read pmi_rooms` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_rooms` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_schedule_block_exceptions`

Per-instance override of a recurring schedule block (EVENT-EDIT 1/5; storage only, no UI/sync yet). Added 2026-10-05.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| recurring_group_id | uuid | NO |  | series key (pmi_schedule_blocks.recurring_group_id) |
| program_schedule_id | uuid | YES |  | FK -> pmi_program_schedules.id (cohort scope) |
| instance_date | date | NO |  | UNIQUE with recurring_group_id |
| overrides | jsonb | NO | '{}' | only the fields that differ |
| is_cancelled | boolean | NO | false |  |
| note | text | YES |  |  |
| created_by | uuid | YES |  | FK -> lab_users.id |
| created_at / updated_at | timestamptz | NO | now() |  |

RLS enabled, no policies (service role only).

#### `pmi_schedule_blocks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| program_schedule_id | uuid | YES |  | FK -> pmi_program_schedules.id |
| room_id | uuid | YES |  | FK -> pmi_rooms.id |
| day_of_week | integer | YES |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| block_type | text | YES | 'class'::text |  |
| title | text | YES |  |  |
| is_recurring | boolean | YES | true |  |
| specific_date | date | YES |  |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| course_name | text | YES |  |  |
| content_notes | text | YES |  |  |
| semester_id | uuid | NO |  | FK -> pmi_semesters.id |
| color | text | YES |  |  |
| date | date | YES |  |  |
| week_number | integer | YES |  |  |
| recurring_group_id | uuid | YES |  |  |
| linked_lab_day_id | uuid | YES |  | FK -> lab_days.id |
| chapter_references | ARRAY | YES |  |  |
| status | text | YES | 'draft'::text |  |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| additional_instructor_id | uuid | YES |  | FK -> lab_users.id |
| linked_section_number | integer | YES |  | Which lab_days.section_number this block links to; NULL = section 1 |

**Foreign Keys:**
- `program_schedule_id` -> `pmi_program_schedules.id` (pmi_schedule_blocks_program_schedule_id_fkey)
- `room_id` -> `pmi_rooms.id` (pmi_schedule_blocks_room_id_fkey)
- `semester_id` -> `pmi_semesters.id` (pmi_schedule_blocks_semester_id_fkey)
- `linked_lab_day_id` -> `lab_days.id` (pmi_schedule_blocks_linked_lab_day_id_fkey)
- `instructor_id` -> `lab_users.id` (pmi_schedule_blocks_instructor_id_fkey)
- `additional_instructor_id` -> `lab_users.id` (pmi_schedule_blocks_additional_instructor_id_fkey)

**Check Constraints:**
- `pmi_schedule_blocks_block_type_check`: `((block_type = ANY (ARRAY['class'::text, 'lecture'::text, 'lab'::text, 'clinical'::text, 'exam'::text, 'study'::text, 'admin'::text, 'meeting'::text, 'other'::text, 'non_instructional'::text])))`
- `pmi_schedule_blocks_day_of_week_check`: `(((day_of_week >= 0) AND (day_of_week <= 6)))`
- `pmi_schedule_blocks_status_check`: `((status = ANY (ARRAY['draft'::text, 'published'::text, 'cancelled'::text])))`

**Indexes:**
- `pmi_schedule_blocks_pkey`
- `idx_schedule_blocks_room`
- `idx_schedule_blocks_program`
- `idx_pmi_schedule_blocks_course_name`
- `idx_pmi_schedule_blocks_semester`
- `idx_schedule_blocks_date`
- `idx_schedule_blocks_recurring_group`
- `idx_schedule_blocks_semester_date`
- `idx_schedule_blocks_linked_lab_day`
- `idx_schedule_blocks_status`
- `idx_psb_instructor_id`
- `idx_psb_additional_instructor_id`

**RLS Policies:**
- `Authenticated users can read pmi_schedule_blocks` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_schedule_blocks` (ALL, PERMISSIVE, roles: {service_role})

#### `pmi_semesters`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| start_date | date | NO |  |  |
| end_date | date | NO |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |
| academic_year_id | uuid | YES |  | FK -> pmi_academic_years.id |
| semester_number | integer | YES |  |  |

**Foreign Keys:**
- `academic_year_id` -> `pmi_academic_years.id` (pmi_semesters_academic_year_id_fkey)

**Check Constraints:**
- `pmi_semesters_semester_number_check`: `(((semester_number IS NULL) OR ((semester_number >= 1) AND (semester_number <= 4))))`

**Indexes:**
- `pmi_semesters_pkey`
- `pmi_semesters_name_key`
- `pmi_semesters_year_number_unique`
- `idx_pmi_semesters_academic_year`

**RLS Policies:**
- `Authenticated users can read pmi_semesters` (SELECT, PERMISSIVE, roles: {authenticated})
- `Service role bypass for pmi_semesters` (ALL, PERMISSIVE, roles: {service_role})

### Lab Management (additions) (14 tables)

#### `checklist_attendance`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| checklist_id | uuid | YES |  | FK -> checklists.id |
| student_id | uuid | YES |  | FK -> students.id |
| attended | boolean | YES | false |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| marked_at | timestamp with time zone | YES |  | Added 20260815 |
| marked_by | text | YES |  | Instructor email; added 20260815 |

**Foreign Keys:**
- `student_id` -> `students.id` (checklist_attendance_student_id_fkey)
- `checklist_id` -> `checklists.id` (checklist_attendance_checklist_id_fkey)

**Indexes:**
- `idx_field_trip_attendance_trip`
- `idx_field_trip_attendance_student`
- `field_trip_attendance_pkey`
- `checklist_attendance_checklist_id_student_id_key`

**RLS Policies:**
- `Allow all access to checklist_attendance` (ALL, PERMISSIVE, roles: {public})

#### `checklists`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  | FK -> cohorts.id |
| title | text | NO |  |  |
| destination | text | YES |  |  |
| trip_date | date | YES |  |  |
| departure_time | time without time zone | YES |  |  |
| return_time | time without time zone | YES |  |  |
| notes | text | YES |  |  |
| created_by | uuid | YES |  | FK -> lab_users.id |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| is_active | boolean | YES | true |  |
| description | text | YES |  |  |

**Foreign Keys:**
- `created_by` -> `lab_users.id` (checklists_created_by_fkey)
- `cohort_id` -> `cohorts.id` (checklists_cohort_id_fkey)

**Indexes:**
- `idx_field_trips_cohort`
- `idx_field_trips_date`
- `idx_field_trips_active`
- `field_trips_pkey`

**RLS Policies:**
- `Allow all access to checklists` (ALL, PERMISSIVE, roles: {public})

#### `lab_day_checkoff_status`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| student_id | uuid | NO |  | FK -> students.id |
| skill_sheet_id | uuid | YES |  | FK -> skill_sheets.id |
| status | text | NO |  |  |
| station_id | uuid | YES |  | FK -> lab_stations.id |
| examiner_id | uuid | YES |  | FK -> lab_users.id |
| marked_at | timestamp with time zone | NO | now() |  |
| marked_by | text | YES |  |  |
| notes | text | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (lab_day_checkoff_status_lab_day_id_fkey)
- `student_id` -> `students.id` (lab_day_checkoff_status_student_id_fkey)
- `skill_sheet_id` -> `skill_sheets.id` (lab_day_checkoff_status_skill_sheet_id_fkey)
- `station_id` -> `lab_stations.id` (lab_day_checkoff_status_station_id_fkey)
- `examiner_id` -> `lab_users.id` (lab_day_checkoff_status_examiner_id_fkey)

**Check Constraints:**
- `lab_day_checkoff_status_status_check`: `((status = ANY (ARRAY['complete'::text, 'retake_needed'::text])))`

**Indexes:**
- `lab_day_checkoff_status_pkey`
- `lab_day_checkoff_status_lab_day_id_student_id_skill_sheet_i_key`
- `idx_lab_day_checkoff_lab_day`
- `idx_lab_day_checkoff_student`

**RLS Policies:**
- `instructors read checkoff status` (SELECT, PERMISSIVE, roles: {public})
- `instructors write checkoff status` (ALL, PERMISSIVE, roles: {public})

#### `lab_day_debrief_notes`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| author_id | uuid | YES |  | FK -> lab_users.id |
| author_name | text | YES |  |  |
| category | text | YES | 'general'::text |  |
| content | text | NO |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES |  |  |

**Foreign Keys:**
- `author_id` -> `lab_users.id` (lab_day_debrief_notes_author_id_fkey)
- `lab_day_id` -> `lab_days.id` (lab_day_debrief_notes_lab_day_id_fkey)

**Check Constraints:**
- `lab_day_debrief_notes_category_check`: `((category = ANY (ARRAY['general'::text, 'timing'::text, 'station_feedback'::text, 'student_performance'::text, 'equipment'::text, 'improvement'::text, 'positive'::text])))`

**Indexes:**
- `lab_day_debrief_notes_pkey`
- `idx_debrief_notes_lab_day`

**RLS Policies:**
- `debrief_notes_all_authenticated` (ALL, PERMISSIVE, roles: {public})

#### `lab_day_messages`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| sender_name | text | NO |  |  |
| sender_email | text | NO |  |  |
| sender_role | text | NO | 'instructor'::text |  |
| message | text | NO |  |  |
| message_type | text | NO | 'chat'::text |  |
| station_context | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (lab_day_messages_lab_day_id_fkey)

**Check Constraints:**
- `lab_day_messages_message_check`: `((char_length(message) <= 500))`
- `lab_day_messages_message_type_check`: `((message_type = ANY (ARRAY['chat'::text, 'alert'::text, 'system'::text])))`

**Indexes:**
- `lab_day_messages_pkey`
- `idx_lab_day_messages_lab_day`

**RLS Policies:**
- `authenticated users can insert messages` (INSERT, PERMISSIVE, roles: {authenticated})
- `authenticated users can read messages` (SELECT, PERMISSIVE, roles: {authenticated})
- `realtime anon can read messages` (SELECT, PERMISSIVE, roles: {anon})
- `service_role full access` (ALL, PERMISSIVE, roles: {service_role})

#### `lab_day_station_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| station_id | uuid | NO |  | FK -> lab_stations.id |
| student_id | uuid | NO |  | FK -> students.id |
| assigned_by | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (lab_day_station_assignments_lab_day_id_fkey)
- `station_id` -> `lab_stations.id` (lab_day_station_assignments_station_id_fkey)
- `student_id` -> `students.id` (lab_day_station_assignments_student_id_fkey)

**Indexes:**
- `lab_day_station_assignments_pkey`
- `lab_day_station_assignments_lab_day_id_student_id_key`
- `idx_lab_day_station_assignments_lab_day`
- `idx_lab_day_station_assignments_station`

**RLS Policies:**
- `instructors read station assignments` (SELECT, PERMISSIVE, roles: {public})
- `instructors write station assignments` (ALL, PERMISSIVE, roles: {public})

#### `lab_day_student_queue`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | YES |  | FK -> lab_days.id |
| student_id | uuid | YES |  | FK -> students.id |
| station_id | uuid | YES |  | FK -> lab_stations.id |
| status | text | YES | 'queued'::text |  |
| queued_at | timestamp with time zone | YES | now() |  |
| started_at | timestamp with time zone | YES |  |  |
| completed_at | timestamp with time zone | YES |  |  |
| result | text | YES |  |  |
| evaluation_id | uuid | YES |  | FK -> student_skill_evaluations.id |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (lab_day_student_queue_student_id_fkey)
- `station_id` -> `lab_stations.id` (lab_day_student_queue_station_id_fkey)
- `lab_day_id` -> `lab_days.id` (lab_day_student_queue_lab_day_id_fkey)
- `evaluation_id` -> `student_skill_evaluations.id` (lab_day_student_queue_evaluation_id_fkey)

**Check Constraints:**
- `lab_day_student_queue_result_check`: `((result = ANY (ARRAY['pass'::text, 'fail'::text, 'incomplete'::text])))`
- `lab_day_student_queue_status_check`: `((status = ANY (ARRAY['queued'::text, 'in_progress'::text, 'completed'::text])))`

**Indexes:**
- `lab_day_student_queue_pkey`
- `idx_student_queue_lab_day`
- `idx_student_queue_student`
- `idx_student_queue_station`

**RLS Policies:**
- `Authenticated users can view lab_day_student_queue` (SELECT, PERMISSIVE, roles: {public})
- `Service role can do anything on lab_day_student_queue` (ALL, PERMISSIVE, roles: {public})

#### `lab_day_template_audit`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | YES |  |  |
| template_program | text | YES |  |  |
| template_semester | integer | YES |  |  |
| template_week | integer | YES |  |  |
| template_day | integer | YES |  |  |
| changed_at | timestamp with time zone | NO | now() |  |
| changed_by | text | YES |  |  |
| change_type | text | NO |  |  |
| old_name | text | YES |  |  |
| new_name | text | YES |  |  |
| old_station_count | integer | YES |  |  |

**Check Constraints:**
- `lab_day_template_audit_change_type_check`: `((change_type = ANY (ARRAY['insert'::text, 'update'::text, 'delete'::text])))`

**Indexes:**
- `lab_day_template_audit_pkey`
- `lab_day_template_audit_template_idx`
- `lab_day_template_audit_when_idx`

#### `open_lab_sessions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| date | date | NO |  |  |
| start_time | time without time zone | NO | '13:00:00'::time without time zone |  |
| end_time | time without time zone | NO | '16:00:00'::time without time zone |  |
| is_cancelled | boolean | NO | false |  |
| cancellation_reason | text | YES |  |  |
| is_recurring | boolean | NO | true |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| created_by | text | YES |  |  |

**Indexes:**
- `open_lab_sessions_pkey`
- `open_lab_sessions_date_key`
- `idx_open_lab_sessions_date`

**RLS Policies:**
- `open_lab_sessions_authenticated_write` (ALL, PERMISSIVE, roles: {public})
- `open_lab_sessions_public_read` (SELECT, PERMISSIVE, roles: {public})

#### `open_lab_signups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| session_id | uuid | NO |  | FK -> open_lab_sessions.id |
| student_name | text | NO |  |  |
| student_email | text | NO |  |  |
| student_user_id | uuid | YES |  | FK -> lab_users.id |
| program_level | text | NO |  |  |
| what_to_work_on | text | NO |  |  |
| requested_instructor_id | uuid | YES |  | FK -> lab_users.id |
| notification_sent | boolean | NO | false |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |
| edit_token | uuid | NO | gen_random_uuid() |  |
| cancelled_at | timestamp with time zone | YES |  |  |

**Foreign Keys:**
- `session_id` -> `open_lab_sessions.id` (open_lab_signups_session_id_fkey)
- `student_user_id` -> `lab_users.id` (open_lab_signups_student_user_id_fkey)
- `requested_instructor_id` -> `lab_users.id` (open_lab_signups_requested_instructor_id_fkey)

**Check Constraints:**
- `open_lab_signups_program_level_check`: `((program_level = ANY (ARRAY['EMT'::text, 'AEMT'::text, 'Paramedic'::text])))`

**Indexes:**
- `open_lab_signups_pkey`
- `idx_open_lab_signups_session`
- `idx_open_lab_signups_email`
- `idx_open_lab_signups_token`
- `idx_open_lab_signups_user`

**RLS Policies:**
- `open_lab_signups_public_delete` (DELETE, PERMISSIVE, roles: {public})
- `open_lab_signups_public_insert` (INSERT, PERMISSIVE, roles: {public})
- `open_lab_signups_public_read` (SELECT, PERMISSIVE, roles: {public})
- `open_lab_signups_public_update` (UPDATE, PERMISSIVE, roles: {public})

#### `skill_template_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| template_id | uuid | NO |  | FK -> skill_templates.id |
| item_name | text | NO |  |  |
| qty_per_attempt | integer | NO | 1 |  |
| sort_order | integer | YES | 0 |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `template_id` -> `skill_templates.id` (skill_template_items_template_id_fkey)

**Indexes:**
- `skill_template_items_pkey`
- `idx_skill_template_items_template_id`

**RLS Policies:**
- `Authenticated can read skill template items` (SELECT, PERMISSIVE, roles: {public})
- `Inventory admins can manage skill template items` (ALL, PERMISSIVE, roles: {public})
- `Superadmins have full access to skill template items` (ALL, PERMISSIVE, roles: {public})

#### `skill_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| description | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| created_by | uuid | YES |  |  |

**Indexes:**
- `skill_templates_pkey`

**RLS Policies:**
- `Authenticated can read skill templates` (SELECT, PERMISSIVE, roles: {public})
- `Inventory admins can manage skill templates` (ALL, PERMISSIVE, roles: {public})
- `Superadmins have full access to skill templates` (ALL, PERMISSIVE, roles: {public})

#### `station_assistance_alerts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| station_id | uuid | YES |  | FK -> lab_stations.id |
| station_name | text | NO |  |  |
| requested_by | uuid | YES |  | FK -> lab_users.id |
| requested_at | timestamp with time zone | NO | now() |  |
| resolved_at | timestamp with time zone | YES |  |  |
| resolved_by | uuid | YES |  | FK -> lab_users.id |
| notes | text | YES |  |  |

**Foreign Keys:**
- `lab_day_id` -> `lab_days.id` (station_assistance_alerts_lab_day_id_fkey)
- `station_id` -> `lab_stations.id` (station_assistance_alerts_station_id_fkey)
- `requested_by` -> `lab_users.id` (station_assistance_alerts_requested_by_fkey)
- `resolved_by` -> `lab_users.id` (station_assistance_alerts_resolved_by_fkey)

**Indexes:**
- `station_assistance_alerts_pkey`
- `idx_assistance_alerts_lab_day`
- `idx_assistance_alerts_unresolved`

**RLS Policies:**
- `station_assistance_alerts_insert` (INSERT, PERMISSIVE, roles: {authenticated})
- `station_assistance_alerts_select` (SELECT, PERMISSIVE, roles: {authenticated})
- `station_assistance_alerts_update` (UPDATE, PERMISSIVE, roles: {authenticated})

#### `station_documents`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| station_id | uuid | NO |  | FK -> lab_stations.id |
| document_name | text | NO |  |  |
| document_url | text | NO |  |  |
| document_type | text | NO | 'reference'::text |  |
| file_type | text | YES |  |  |
| file_size_bytes | integer | YES |  |  |
| display_order | integer | YES | 0 |  |
| created_by | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `station_id` -> `lab_stations.id` (station_documents_station_id_fkey)

**Check Constraints:**
- `station_documents_document_type_check`: `((document_type = ANY (ARRAY['skill_sheet'::text, 'checkoff'::text, 'reference'::text, 'protocol'::text])))`

**Indexes:**
- `station_documents_pkey`
- `idx_station_documents_station`
- `idx_station_documents_type`

**RLS Policies:**
- `Anyone can read station_documents` (SELECT, PERMISSIVE, roles: {public})
- `Authenticated can manage station_documents` (ALL, PERMISSIVE, roles: {public})

### OSCE (Scoring) (4 tables)

#### `osce_assessments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_name | text | NO |  |  |
| scenario | text | NO |  |  |
| slot_number | integer | YES |  |  |
| day_number | integer | YES |  |  |
| assessment_date | date | NO |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| event_id | uuid | YES |  | FK -> osce_events.id |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (osce_assessments_event_id_fkey)

**Check Constraints:**
- `osce_assessments_day_number_check`: `((day_number = ANY (ARRAY[1, 2])))`
- `osce_assessments_scenario_check`: `((scenario = ANY (ARRAY['A'::text, 'B'::text, 'C'::text, 'D'::text, 'E'::text, 'F'::text])))`

**Indexes:**
- `osce_assessments_pkey`
- `idx_osce_assessments_day`
- `idx_osce_assessments_date`
- `idx_osce_assessments_event`

**RLS Policies:**
- `osce_assessments_all` (ALL, PERMISSIVE, roles: {public})

#### `osce_evaluator_scores`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| assessment_id | uuid | NO |  | FK -> osce_assessments.id |
| evaluator_name | text | NO |  |  |
| evaluator_role | text | YES |  |  |
| scene_safety | text | YES |  |  |
| initial_assessment | text | YES |  |  |
| history_cc | text | YES |  |  |
| physical_exam_vs | text | YES |  |  |
| protocol_treatment | text | YES |  |  |
| affective_domain | text | YES |  |  |
| communication | text | YES |  |  |
| skills_overall | text | YES |  |  |
| scene_safety_notes | text | YES |  |  |
| initial_assessment_notes | text | YES |  |  |
| history_cc_notes | text | YES |  |  |
| physical_exam_vs_notes | text | YES |  |  |
| protocol_treatment_notes | text | YES |  |  |
| affective_domain_notes | text | YES |  |  |
| communication_notes | text | YES |  |  |
| skills_overall_notes | text | YES |  |  |
| oral_prioritization | text | YES |  |  |
| oral_differential | text | YES |  |  |
| oral_decision_defense | text | YES |  |  |
| oral_reassessment | text | YES |  |  |
| oral_transport_handoff | text | YES |  |  |
| oral_notes | text | YES |  |  |
| readiness | text | YES |  |  |
| concerns_notes | text | YES |  |  |
| general_notes | text | YES |  |  |
| submitted_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `assessment_id` -> `osce_assessments.id` (osce_evaluator_scores_assessment_id_fkey)

**Check Constraints:**
- `osce_evaluator_scores_affective_domain_check`: `((affective_domain = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_communication_check`: `((communication = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_evaluator_role_check`: `((evaluator_role = ANY (ARRAY['md'::text, 'faculty'::text, 'agency'::text])))`
- `osce_evaluator_scores_history_cc_check`: `((history_cc = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_initial_assessment_check`: `((initial_assessment = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_oral_decision_defense_check`: `((oral_decision_defense = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_oral_differential_check`: `((oral_differential = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_oral_prioritization_check`: `((oral_prioritization = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_oral_reassessment_check`: `((oral_reassessment = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_oral_transport_handoff_check`: `((oral_transport_handoff = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_physical_exam_vs_check`: `((physical_exam_vs = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_protocol_treatment_check`: `((protocol_treatment = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_readiness_check`: `((readiness = ANY (ARRAY['ready'::text, 'ready_with_concerns'::text, 'not_yet_ready'::text])))`
- `osce_evaluator_scores_scene_safety_check`: `((scene_safety = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`
- `osce_evaluator_scores_skills_overall_check`: `((skills_overall = ANY (ARRAY['S'::text, 'N'::text, 'U'::text])))`

**Indexes:**
- `osce_evaluator_scores_pkey`
- `unique_evaluator_assessment`
- `idx_osce_evaluator_scores_assessment`
- `idx_osce_evaluator_scores_evaluator`

**RLS Policies:**
- `osce_evaluator_scores_all` (ALL, PERMISSIVE, roles: {public})

#### `osce_guest_tokens`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| token | text | NO | encode(gen_random_bytes(16), 'hex'::text) |  |
| evaluator_name | text | NO |  |  |
| evaluator_role | text | YES |  |  |
| valid_from | timestamp with time zone | YES | now() |  |
| valid_until | timestamp with time zone | YES | (now() + '24:00:00'::interval) |  |
| created_at | timestamp with time zone | YES | now() |  |
| event_id | uuid | YES |  | FK -> osce_events.id — defaults to the most recent open/closed event when a caller omits it (`resolveDefaultEventId` in `app/api/osce/guest-tokens/route.ts`, PR #90 + 2026-09-01 pass) |
| email | text | YES |  | Added `20260901_osce_guest_token_invites.sql` — the evaluator's email, needed to actually send them their invite link |
| agency | text | YES |  | Added `20260901_osce_guest_token_invites.sql` — display/context only |
| invited_at | timestamptz | YES |  | Added `20260901_osce_guest_token_invites.sql` — set when an invite email has been sent at least once |
| invite_send_count | integer | NO | 0 | Added `20260901_osce_guest_token_invites.sql` |
| invite_last_error | text | YES |  | Added `20260901_osce_guest_token_invites.sql` — error from the most recent failed send attempt |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (osce_guest_tokens_event_id_fkey)

**Indexes (added 2026-09-01):**
- `idx_osce_guest_tokens_email`: `CREATE INDEX idx_osce_guest_tokens_email ON public.osce_guest_tokens USING btree (email)`

**Check Constraints:**
- `osce_guest_tokens_evaluator_role_check`: `((evaluator_role = ANY (ARRAY['md'::text, 'faculty'::text, 'agency'::text])))`

**Indexes:**
- `osce_guest_tokens_pkey`
- `osce_guest_tokens_token_key`
- `idx_osce_guest_tokens_token`
- `idx_osce_guest_tokens_event`

**RLS Policies:**
- `osce_guest_tokens_all` (ALL, PERMISSIVE, roles: {public})
- `osce_guest_tokens_select` (SELECT, PERMISSIVE, roles: {public})

#### `osce_walkup_evaluators`

Added `20260914_osce_walkup_evaluators.sql` (Task Handoff Queue "OSCE walk-up
evaluator login"). Self-reported evaluators who show up on event day without
being pre-invited (no closed roster, no email, no token, no OAuth — Ben's
explicit direction) via the "not on this list" option on
`app/osce-scoring/enter`. Deliberately a separate table from `osce_observers`
rather than a new column there: `osce_observers` requires NOT NULL UNIQUE
`email` and ties rows to time-block reservations, neither of which applies to
someone who walks in unannounced. `/api/osce/validate-pin` merges rows from
this table into its evaluator list (by name) so a walk-up can re-select
themselves on a repeat visit instead of re-registering.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| event_id | uuid | NO |  | FK -> osce_events.id |
| name | text | NO |  |  |
| agency | text | NO |  |  |
| role | text | YES |  | CHECK IN ('md','faculty','agency') |
| created_at | timestamptz | YES | now() |  |

**Foreign Keys:**
- `event_id` -> `osce_events.id` (ON DELETE CASCADE)

**Indexes:**
- `idx_osce_walkup_evaluators_event`

**RLS Policies:**
- `osce_walkup_evaluators_public_insert` (INSERT, PERMISSIVE, roles: {public})
- `osce_walkup_evaluators_service_all` (ALL, PERMISSIVE, roles: {public})

#### `osce_scenarios`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_letter | text | NO |  |  |
| title | text | NO |  |  |
| patient_name | text | YES |  |  |
| patient_age | text | YES |  |  |
| patient_gender | text | YES |  |  |
| chief_complaint | text | YES |  |  |
| dispatch_text | text | YES |  |  |
| instructor_notes | text | YES |  |  |
| critical_actions | jsonb | YES |  |  |
| expected_interventions | jsonb | YES |  |  |
| oral_board_domains | jsonb | YES |  |  |
| vital_sign_progressions | jsonb | YES |  |  |
| full_content | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `osce_scenarios_pkey`
- `osce_scenarios_scenario_letter_key`
- `idx_osce_scenarios_letter`
- `idx_osce_scenarios_active`

**RLS Policies:**
- `Admins can manage scenarios` (ALL, PERMISSIVE, roles: {authenticated})
- `Authenticated users can read scenarios` (SELECT, PERMISSIVE, roles: {authenticated})

### Ride-Along (5 tables)

#### `ride_along_assignments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| shift_id | uuid | YES |  | FK -> ride_along_shifts.id |
| student_id | uuid | YES |  |  |
| status | text | YES | 'assigned'::text |  |
| hours_completed | numeric | YES |  |  |
| preceptor_name | text | YES |  |  |
| notes | text | YES |  |  |
| assigned_by | uuid | YES |  |  |
| assigned_at | timestamp with time zone | YES | now() |  |
| confirmed_at | timestamp with time zone | YES |  |  |
| completed_at | timestamp with time zone | YES |  |  |

**Foreign Keys:**
- `shift_id` -> `ride_along_shifts.id` (ride_along_assignments_shift_id_fkey)

**Check Constraints:**
- `ride_along_assignments_status_check`: `((status = ANY (ARRAY['assigned'::text, 'confirmed'::text, 'completed'::text, 'no_show'::text, 'cancelled'::text])))`

**Indexes:**
- `ride_along_assignments_pkey`
- `idx_ride_along_assignments_shift`
- `idx_ride_along_assignments_student`
- `idx_ride_along_assignments_status`

**RLS Policies:**
- `Service role full access on ride_along_assignments` (ALL, PERMISSIVE, roles: {public})

#### `ride_along_availability`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| semester_id | uuid | YES |  |  |
| available_days | jsonb | YES | '{}'::jsonb |  |
| preferred_shift_type | ARRAY | YES |  |  |
| preferred_dates | ARRAY | YES |  |  |
| unavailable_dates | ARRAY | YES |  |  |
| notes | text | YES |  |  |
| submitted_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| poll_token | text | YES | (gen_random_uuid())::text |  |
| poll_deadline | timestamp with time zone | YES |  |  |
| poll_status | text | YES | 'draft'::text |  |

**Check Constraints:**
- `ride_along_availability_poll_status_check`: `((poll_status = ANY (ARRAY['draft'::text, 'active'::text, 'closed'::text])))`

**Indexes:**
- `ride_along_availability_pkey`
- `idx_ride_along_availability_student`
- `idx_ride_along_availability_cohort`
- `ride_along_availability_poll_token_key`

**RLS Policies:**
- `Service role full access on ride_along_availability` (ALL, PERMISSIVE, roles: {public})

#### `ride_along_polls`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | YES |  |  |
| semester_id | uuid | YES |  |  |
| token | text | YES | (gen_random_uuid())::text |  |
| title | text | NO | 'EMT Ride-Along Availability'::text |  |
| deadline | timestamp with time zone | YES |  |  |
| status | text | YES | 'draft'::text |  |
| created_by | uuid | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `ride_along_polls_status_check`: `((status = ANY (ARRAY['draft'::text, 'active'::text, 'closed'::text])))`

**Indexes:**
- `ride_along_polls_pkey`
- `ride_along_polls_token_key`
- `idx_ride_along_polls_token`
- `idx_ride_along_polls_status`

**RLS Policies:**
- `Service role full access on ride_along_polls` (ALL, PERMISSIVE, roles: {public})

#### `ride_along_shifts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| semester_id | uuid | YES |  |  |
| cohort_id | uuid | YES |  |  |
| agency_id | uuid | YES |  |  |
| shift_date | date | NO |  |  |
| shift_type | text | YES |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| max_students | integer | YES | 1 |  |
| location | text | YES |  |  |
| unit_number | text | YES |  |  |
| preceptor_name | text | YES |  |  |
| notes | text | YES |  |  |
| status | text | YES | 'open'::text |  |
| created_by | uuid | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `ride_along_shifts_shift_type_check`: `((shift_type = ANY (ARRAY['day'::text, 'night'::text, 'swing'::text])))`
- `ride_along_shifts_status_check`: `((status = ANY (ARRAY['open'::text, 'filled'::text, 'cancelled'::text])))`

**Indexes:**
- `ride_along_shifts_pkey`
- `idx_ride_along_shifts_date`
- `idx_ride_along_shifts_status`
- `idx_ride_along_shifts_cohort`
- `idx_ride_along_shifts_agency`
- `idx_ride_along_shifts_semester`

**RLS Policies:**
- `Service role full access on ride_along_shifts` (ALL, PERMISSIVE, roles: {public})

#### `ride_along_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| agency_id | uuid | YES |  |  |
| day_of_week | integer | YES |  |  |
| shift_type | text | YES |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| max_students | integer | YES | 1 |  |
| unit_number | text | YES |  |  |
| preceptor_name | text | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `ride_along_templates_shift_type_check`: `((shift_type = ANY (ARRAY['day'::text, 'night'::text, 'swing'::text])))`

**Indexes:**
- `ride_along_templates_pkey`
- `idx_ride_along_templates_agency`

**RLS Policies:**
- `Service role full access on ride_along_templates` (ALL, PERMISSIVE, roles: {public})

### Volunteers (4 tables)

#### `volunteer_events`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| event_type | text | YES |  |  |
| date | date | NO |  |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| location | text | YES |  |  |
| description | text | YES |  |  |
| max_volunteers | integer | YES |  |  |
| linked_lab_day_id | uuid | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |
| correction_email_sent_at | timestamp with time zone | YES |  |  |
| correction_email_count | integer | NO | 0 |  |

**Check Constraints:**
- `volunteer_events_event_type_check`: `((event_type = ANY (ARRAY['nremt_testing'::text, 'lab_day'::text, 'other'::text])))`

**Indexes:**
- `volunteer_events_pkey`
- `idx_volunteer_events_date`

**RLS Policies:**
- `Allow all for authenticated` (ALL, PERMISSIVE, roles: {public})

#### `volunteer_invites`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| name | text | NO |  |  |
| invite_type | text | YES |  |  |
| token | text | YES | encode(gen_random_bytes(8), 'hex'::text) |  |
| event_ids | ARRAY | YES |  |  |
| message | text | YES |  |  |
| deadline | timestamp with time zone | YES |  |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `volunteer_invites_invite_type_check`: `((invite_type = ANY (ARRAY['instructor1'::text, 'general'::text])))`

**Indexes:**
- `volunteer_invites_pkey`
- `volunteer_invites_token_key`
- `idx_volunteer_invites_token`

**RLS Policies:**
- `Allow all for authenticated` (ALL, PERMISSIVE, roles: {public})

#### `volunteer_lab_tokens`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| token | text | YES | encode(gen_random_bytes(16), 'hex'::text) |  |
| registration_id | uuid | YES |  | FK -> volunteer_registrations.id |
| volunteer_name | text | NO |  |  |
| volunteer_email | text | YES |  |  |
| lab_day_id | uuid | YES |  | FK -> lab_days.id |
| event_id | uuid | YES |  | FK -> volunteer_events.id |
| role | text | YES | 'volunteer_grader'::text |  |
| valid_from | timestamp with time zone | YES | now() |  |
| valid_until | timestamp with time zone | YES | (now() + '24:00:00'::interval) |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `registration_id` -> `volunteer_registrations.id` (volunteer_lab_tokens_registration_id_fkey)
- `lab_day_id` -> `lab_days.id` (volunteer_lab_tokens_lab_day_id_fkey)
- `event_id` -> `volunteer_events.id` (volunteer_lab_tokens_event_id_fkey)

**Check Constraints:**
- `volunteer_lab_tokens_role_check`: `((role = ANY (ARRAY['volunteer_grader'::text, 'volunteer_observer'::text, 'instructor1_evaluee'::text])))`

**Indexes:**
- `volunteer_lab_tokens_pkey`
- `volunteer_lab_tokens_token_key`
- `idx_volunteer_lab_tokens_token`
- `idx_volunteer_lab_tokens_lab_day`

**RLS Policies:**
- `Allow all for authenticated` (ALL, PERMISSIVE, roles: {public})

#### `volunteer_registrations`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| event_id | uuid | YES |  | FK -> volunteer_events.id |
| invite_id | uuid | YES |  | FK -> volunteer_invites.id |
| name | text | NO |  |  |
| email | text | NO |  |  |
| phone | text | YES |  |  |
| volunteer_type | text | YES |  |  |
| agency_affiliation | text | YES |  |  |
| needs_evaluation | boolean | YES | false |  |
| evaluation_skill | text | YES |  |  |
| evaluation_status | text | YES | 'not_applicable'::text |  |
| evaluation_id | uuid | YES |  |  |
| status | text | YES | 'registered'::text |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `event_id` -> `volunteer_events.id` (volunteer_registrations_event_id_fkey)
- `invite_id` -> `volunteer_invites.id` (volunteer_registrations_invite_id_fkey)

**Check Constraints:**
- `volunteer_registrations_evaluation_status_check`: `((evaluation_status = ANY (ARRAY['pending'::text, 'scheduled'::text, 'completed'::text, 'not_applicable'::text])))`
- `volunteer_registrations_status_check`: `((status = ANY (ARRAY['registered'::text, 'confirmed'::text, 'attended'::text, 'no_show'::text, 'cancelled'::text])))`
- `volunteer_registrations_volunteer_type_check`: `((volunteer_type = ANY (ARRAY['instructor1'::text, 'general'::text, 'former_student'::text, 'community'::text])))`

**Indexes:**
- `volunteer_registrations_pkey`
- `volunteer_registrations_event_id_email_key`
- `idx_volunteer_registrations_event`
- `idx_volunteer_registrations_email`

**RLS Policies:**
- `Allow all for authenticated` (ALL, PERMISSIVE, roles: {public})

### Cohort, Student & Clinical (additions) (9 tables)

#### `cohort_semester_overrides`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  | FK -> cohorts.id |
| semester_id | uuid | NO |  | FK -> pmi_semesters.id |
| start_date | date | NO |  |  |
| end_date | date | NO |  |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (cohort_semester_overrides_cohort_id_fkey)
- `semester_id` -> `pmi_semesters.id` (cohort_semester_overrides_semester_id_fkey)

**Check Constraints:**
- `cohort_semester_overrides_check`: `((end_date >= start_date))`

**Indexes:**
- `cohort_semester_overrides_pkey`
- `cohort_semester_overrides_unique`
- `idx_cso_cohort_date`

#### `cohort_semester_stages`

Added 2026-12-15 by Claude AI (applied live, verified; no migration file on purpose). "Group G is semester N (stage) in term T from A to B." RLS ON, NO policies: read and written only from server routes with the admin client (`/api/scheduling/planner/semester-stages`, `lib/semester-stages.ts`). `cohorts.current_semester` is moved from these rows by date (daily job `/api/cron/semester-stage-sync` and the "Move now" press), never by the Set up a semester Create step.

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| cohort_id | uuid | NO |  | FK -> cohorts.id (no cascade) |
| semester_id | uuid | NO |  | FK -> pmi_semesters.id (the TERM, no cascade) |
| stage_number | integer | NO |  | check >= 1 |
| start_date | date | NO |  |  |
| end_date | date | NO |  | check end_date >= start_date |
| class_weeks | integer | YES |  |  |
| has_class_days | boolean | NO | true | false for an all-online semester |
| is_estimate | boolean | NO | false |  |
| source | text | YES |  |  |
| created_by | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() | set on every change |

**Unique:** (cohort_id, stage_number); (cohort_id, semester_id). **Index:** (cohort_id, start_date).
Test-group purge (Phase B) must take a group's stage rows out itself first (no cascade).

#### `coverage_requests`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| requested_by | uuid | NO |  | FK -> lab_users.id |
| lab_day_id | uuid | YES |  | FK -> lab_days.id |
| date | date | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| request_type | text | NO | 'lab'::text |  |
| notes | text | YES |  |  |
| urgency | text | NO | 'normal'::text |  |
| status | text | NO | 'pending'::text |  |
| approved_by | uuid | YES |  | FK -> lab_users.id |
| approved_at | timestamp with time zone | YES |  |  |
| created_shift_id | uuid | YES |  | FK -> open_shifts.id |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `requested_by` -> `lab_users.id` (coverage_requests_requested_by_fkey)
- `lab_day_id` -> `lab_days.id` (coverage_requests_lab_day_id_fkey)
- `approved_by` -> `lab_users.id` (coverage_requests_approved_by_fkey)
- `created_shift_id` -> `open_shifts.id` (coverage_requests_created_shift_id_fkey)

**Check Constraints:**
- `coverage_requests_request_type_check`: `((request_type = ANY (ARRAY['lab'::text, 'class'::text, 'other'::text])))`
- `coverage_requests_status_check`: `((status = ANY (ARRAY['pending'::text, 'approved'::text, 'filled'::text, 'cancelled'::text])))`
- `coverage_requests_urgency_check`: `((urgency = ANY (ARRAY['normal'::text, 'urgent'::text])))`

**Indexes:**
- `coverage_requests_pkey`
- `idx_coverage_requests_status_date`
- `idx_coverage_requests_requester`

**RLS Policies:**
- `read coverage requests` (SELECT, PERMISSIVE, roles: {public})
- `write coverage requests` (ALL, PERMISSIVE, roles: {public})

#### `internship_closeout_items`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| internship_id | uuid | NO |  | FK -> student_internships.id |
| item_name | text | NO |  |  |
| display_order | integer | NO | 0 |  |
| is_checked | boolean | NO | false |  |
| checked_by | uuid | YES |  | FK -> lab_users.id |
| checked_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `internship_id` -> `student_internships.id` (internship_closeout_items_internship_id_fkey)
- `checked_by` -> `lab_users.id` (internship_closeout_items_checked_by_fkey)

**Indexes:**
- `internship_closeout_items_pkey`
- `internship_closeout_items_internship_id_item_name_key`
- `idx_closeout_items_internship`
- `idx_closeout_items_checked`

**RLS Policies:**
- `closeout_items_delete` (DELETE, PERMISSIVE, roles: {public})
- `closeout_items_insert` (INSERT, PERMISSIVE, roles: {public})
- `closeout_items_select` (SELECT, PERMISSIVE, roles: {public})
- `closeout_items_update` (UPDATE, PERMISSIVE, roles: {public})

#### `manual_hour_logs`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_id | uuid | NO |  | FK -> lab_users.id |
| logged_by | uuid | YES |  | FK -> lab_users.id |
| date | date | NO |  |  |
| duration_minutes | integer | NO |  |  |
| entry_type | text | NO | 'class'::text |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| start_time | time without time zone | YES |  |  |
| end_time | time without time zone | YES |  |  |
| course_label | text | YES |  |  |
| covering_for | uuid | YES |  | FK -> lab_users.id |

**Foreign Keys:**
- `user_id` -> `lab_users.id` (manual_hour_logs_user_id_fkey)
- `logged_by` -> `lab_users.id` (manual_hour_logs_logged_by_fkey)
- `covering_for` -> `lab_users.id` (manual_hour_logs_covering_for_fkey)

**Check Constraints:**
- `manual_hour_logs_duration_minutes_check`: `(((duration_minutes > 0) AND (duration_minutes <= (24 * 60))))`
- `manual_hour_logs_entry_type_check`: `((entry_type = ANY (ARRAY['class'::text, 'lab'::text, 'prep'::text, 'online'::text, 'other'::text])))`

**Indexes:**
- `manual_hour_logs_pkey`
- `idx_manual_hour_logs_user_date`
- `idx_manual_hour_logs_date`

**RLS Policies:**
- `read manual hour logs` (SELECT, PERMISSIVE, roles: {public})
- `write manual hour logs` (ALL, PERMISSIVE, roles: {public})

#### `nremt_scenarios`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | uuid_generate_v4() | PK |
| skill_code | text | NO |  |  |
| title | text | NO |  |  |
| scenario_data | jsonb | NO |  |  |
| is_active | boolean | NO | true |  |
| created_at | timestamp with time zone | NO | now() |  |

**Indexes:**
- `nremt_scenarios_pkey`
- `idx_nremt_scenarios_skill_code`

**RLS Policies:**
- `nremt_scenarios_read` (SELECT, PERMISSIVE, roles: {authenticated})
- `nremt_scenarios_service_write` (ALL, PERMISSIVE, roles: {service_role})

#### `smc_requirements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| program_id | uuid | NO |  | FK -> programs.id |
| semester | integer | NO |  |  |
| skill_id | uuid | YES |  | FK -> skills.id |
| skill_name | text | NO |  |  |
| category | text | YES |  |  |
| min_attempts | integer | YES | 1 |  |
| is_platinum | boolean | YES | false |  |
| notes | text | YES |  |  |
| display_order | integer | YES | 0 |  |
| is_active | boolean | YES | true |  |
| created_at | timestamp with time zone | YES | now() |  |
| updated_at | timestamp with time zone | YES | now() |  |
| week_number | integer | YES |  |  |
| sim_permitted | boolean | YES | false |  |
| lab_tracked | boolean | YES | true |  |

**Foreign Keys:**
- `program_id` -> `programs.id` (smc_requirements_program_id_fkey)
- `skill_id` -> `skills.id` (smc_requirements_skill_id_fkey)

**Indexes:**
- `smc_requirements_pkey`
- `smc_requirements_program_id_semester_skill_name_key`
- `idx_smc_requirements_program_semester`
- `idx_smc_requirements_skill_id`
- `idx_smc_requirements_week`

#### `student_cohort_history`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  | FK -> students.id |
| from_cohort_id | uuid | YES |  | FK -> cohorts.id |
| to_cohort_id | uuid | NO |  | FK -> cohorts.id |
| previous_status | text | YES |  |  |
| new_status | text | YES |  |  |
| notes | text | YES |  |  |
| transferred_by | text | YES |  |  |
| transferred_at | timestamp with time zone | NO | now() |  |
| event_type | text | YES |  |  |
| from_cert_level | text | YES |  |  |
| to_cert_level | text | YES |  |  |

**Foreign Keys:**
- `student_id` -> `students.id` (student_cohort_history_student_id_fkey)
- `from_cohort_id` -> `cohorts.id` (student_cohort_history_from_cohort_id_fkey)
- `to_cohort_id` -> `cohorts.id` (student_cohort_history_to_cohort_id_fkey)

**Check Constraints:**
- `student_cohort_history_event_type_check`: `((event_type = ANY (ARRAY['withdrawal'::text, 're-enrollment'::text, 'program_upgrade'::text, 'graduation'::text, 'transfer'::text])))`
- `student_cohort_history_from_cert_level_check`: `(((from_cert_level IS NULL) OR (from_cert_level = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text]))))`
- `student_cohort_history_to_cert_level_check`: `(((to_cert_level IS NULL) OR (to_cert_level = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text]))))`

**Indexes:**
- `student_cohort_history_pkey`
- `idx_student_cohort_history_student`
- `idx_student_cohort_history_to_cohort`

**RLS Policies:**
- `instructors read cohort history` (SELECT, PERMISSIVE, roles: {public})
- `lead instructors write cohort history` (ALL, PERMISSIVE, roles: {public})

#### `student_program_enrollments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| student_id | uuid | NO |  | FK -> students.id |
| cohort_id | uuid | NO |  | FK -> cohorts.id |
| program | text | NO |  |  |
| status | text | NO | 'active'::text |  |
| start_date | date | YES |  |  |
| end_date | date | YES |  |  |
| notes | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `student_id` -> `students.id` (student_program_enrollments_student_id_fkey)
- `cohort_id` -> `cohorts.id` (student_program_enrollments_cohort_id_fkey)

**Check Constraints:**
- `student_program_enrollments_program_check`: `((program = ANY (ARRAY['emt'::text, 'aemt'::text, 'paramedic'::text])))`
- `student_program_enrollments_status_check`: `((status = ANY (ARRAY['active'::text, 'withdrawn'::text, 'graduated'::text])))`

**Indexes:**
- `idx_student_program_enrollments_cohort`
- `one_active_enrollment_per_student`
- `student_program_enrollments_pkey`
- `idx_student_program_enrollments_student`

### Access, Compliance & Audit (additions) (8 tables)

#### `approved_external_emails`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| email | text | NO |  |  |
| domain | text | NO |  |  |
| organization | text | NO |  |  |
| default_role | text | YES | 'pending'::text |  |
| default_scope | ARRAY | YES |  |  |
| approved_by | text | NO |  |  |
| approved_at | timestamp with time zone | YES | now() |  |
| revoked_at | timestamp with time zone | YES |  |  |
| is_active | boolean | YES | true |  |
| notes | text | YES |  |  |

**Indexes:**
- `approved_external_emails_pkey`
- `approved_external_emails_email_key`
- `idx_approved_external_email`
- `idx_approved_external_domain`

**RLS Policies:**
- `service_role_approved_external` (ALL, PERMISSIVE, roles: {service_role})

#### `compliance_audit_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| audit_id | uuid | YES |  | FK -> compliance_audits.id |
| completed_at | timestamp with time zone | YES | now() |  |
| completed_by | text | NO |  |  |
| result | text | NO |  |  |
| findings | text | YES |  |  |
| actions_taken | text | YES |  |  |
| script_output | jsonb | YES |  |  |
| next_due_at | timestamp with time zone | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Foreign Keys:**
- `audit_id` -> `compliance_audits.id` (compliance_audit_log_audit_id_fkey)

**Check Constraints:**
- `compliance_audit_log_result_check`: `((result = ANY (ARRAY['pass'::text, 'fail'::text, 'info'::text, 'n_a'::text])))`

**Indexes:**
- `compliance_audit_log_pkey`
- `idx_compliance_audit_log_audit`
- `idx_compliance_audit_log_date`

**RLS Policies:**
- `compliance_audit_log_service` (ALL, PERMISSIVE, roles: {service_role})

#### `compliance_audits`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| audit_type | text | NO |  |  |
| frequency | text | NO |  |  |
| tool_method | text | YES |  |  |
| description | text | YES |  |  |
| last_completed_at | timestamp with time zone | YES |  |  |
| last_completed_by | text | YES |  |  |
| last_result | text | YES |  |  |
| last_findings | text | YES |  |  |
| last_actions | text | YES |  |  |
| next_due_at | timestamp with time zone | YES |  |  |
| is_overdue | boolean | YES | false |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `compliance_audits_frequency_check`: `((frequency = ANY (ARRAY['per_deploy'::text, 'per_migration'::text, 'monthly'::text, 'quarterly'::text, 'per_enrollment'::text])))`
- `compliance_audits_last_result_check`: `((last_result = ANY (ARRAY['pass'::text, 'fail'::text, 'info'::text, 'n_a'::text])))`

**Indexes:**
- `compliance_audits_pkey`
- `compliance_audits_audit_type_key`

**RLS Policies:**
- `compliance_audits_service` (ALL, PERMISSIVE, roles: {service_role})

#### `data_consent_agreements`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| user_role | text | NO |  |  |
| agreement_type | text | NO |  |  |
| agreement_version | integer | YES | 1 |  |
| accepted | boolean | NO |  |  |
| accepted_at | timestamp with time zone | YES |  |  |
| ip_address | text | YES |  |  |
| user_agent | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |

**Check Constraints:**
- `data_consent_agreements_agreement_type_check`: `((agreement_type = ANY (ARRAY['student_data_use'::text, 'agency_data_sharing'::text, 'instructor_confidentiality'::text])))`

**Indexes:**
- `data_consent_agreements_pkey`
- `data_consent_agreements_user_email_agreement_type_agreement_key`
- `idx_consent_user_email`
- `idx_consent_type`

**RLS Policies:**
- `service_role_consent` (ALL, PERMISSIVE, roles: {service_role})

#### `data_export_archives`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| export_type | text | NO |  |  |
| label | text | YES |  |  |
| cohort_id | uuid | YES |  | FK -> cohorts.id |
| folder_path | text | NO |  |  |
| files | jsonb | NO | '[]'::jsonb |  |
| total_size | bigint | YES | 0 |  |
| total_records | integer | YES | 0 |  |
| created_by | text | YES |  |  |
| created_at | timestamp with time zone | YES | now() |  |
| expires_at | timestamp with time zone | YES |  |  |
| status | text | YES | 'completed'::text |  |

**Foreign Keys:**
- `cohort_id` -> `cohorts.id` (data_export_archives_cohort_id_fkey)

**Check Constraints:**
- `data_export_archives_export_type_check`: `((export_type = ANY (ARRAY['weekly'::text, 'semester_end'::text, 'course_end'::text, 'manual'::text])))`
- `data_export_archives_status_check`: `((status = ANY (ARRAY['in_progress'::text, 'completed'::text, 'failed'::text])))`

**Indexes:**
- `data_export_archives_pkey`
- `idx_data_export_archives_type`
- `idx_data_export_archives_created`
- `idx_data_export_archives_expires`

**RLS Policies:**
- `Allow all for authenticated` (ALL, PERMISSIVE, roles: {public})

#### `grade_access_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| user_role | text | NO |  |  |
| student_id | uuid | YES |  |  |
| data_type | text | YES |  |  |
| action | text | YES |  |  |
| ip_address | text | YES |  |  |
| accessed_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `grade_access_log_pkey`

#### `link_clicks`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| link_id | text | NO |  |  |
| source | text | YES |  |  |
| referrer | text | YES |  |  |
| user_agent | text | YES |  |  |
| clicked_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `link_clicks_pkey`
- `idx_link_clicks_link_id`
- `idx_link_clicks_clicked_at`

#### `record_access_log`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| user_email | text | NO |  |  |
| user_role | text | NO |  |  |
| student_id | uuid | YES |  |  |
| data_type | text | NO |  |  |
| action | text | NO |  |  |
| route | text | YES |  |  |
| details | jsonb | YES |  |  |
| accessed_at | timestamp with time zone | YES | now() |  |

**Indexes:**
- `record_access_log_pkey`
- `idx_record_access_log_user`
- `idx_record_access_log_student`
- `idx_record_access_log_date`

**RLS Policies:**
- `service_role_access_log` (ALL, PERMISSIVE, roles: {service_role})

### Other (reconciliation additions) (2 tables)

#### `recurring_availability_templates`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| instructor_id | uuid | NO |  | FK -> lab_users.id |
| created_by | uuid | YES |  | FK -> lab_users.id |
| weekdays | ARRAY | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| is_all_day | boolean | NO | false |  |
| frequency | text | NO | 'weekly'::text |  |
| start_date | date | NO |  |  |
| end_date | date | NO |  |  |
| notes | text | YES |  |  |
| is_active | boolean | NO | true |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `instructor_id` -> `lab_users.id` (recurring_availability_templates_instructor_id_fkey)
- `created_by` -> `lab_users.id` (recurring_availability_templates_created_by_fkey)

**Check Constraints:**
- `recurring_availability_templates_check`: `((end_date >= start_date))`
- `recurring_availability_templates_frequency_check`: `((frequency = ANY (ARRAY['weekly'::text, 'biweekly'::text])))`

**Indexes:**
- `recurring_availability_templates_pkey`
- `idx_recurring_availability_instructor`

**RLS Policies:**
- `read recurring availability templates` (SELECT, PERMISSIVE, roles: {public})
- `write recurring availability templates` (ALL, PERMISSIVE, roles: {public})

#### `shared_calendar_events`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| recurring_group_id | uuid | YES |  |  |
| block_id | uuid | YES |  | FK -> pmi_schedule_blocks.id |
| google_event_id | text | NO |  |  |
| google_calendar_id | text | NO |  |  |
| instructor_id | uuid | YES |  | FK -> lab_users.id |
| semester_id | uuid | YES |  | FK -> pmi_semesters.id |
| last_synced_at | timestamp with time zone | NO | now() |  |
| last_error | text | YES |  |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `block_id` -> `pmi_schedule_blocks.id` (shared_calendar_events_block_id_fkey)
- `instructor_id` -> `lab_users.id` (shared_calendar_events_instructor_id_fkey)
- `semester_id` -> `pmi_semesters.id` (shared_calendar_events_semester_id_fkey)

**Check Constraints:**
- `shared_calendar_events_check`: `((((recurring_group_id IS NOT NULL) AND (block_id IS NULL)) OR ((recurring_group_id IS NULL) AND (block_id IS NOT NULL))))`

**Indexes:**
- `shared_calendar_events_pkey`
- `shared_cal_events_unique_recurring`
- `shared_cal_events_unique_block`
- `idx_shared_cal_events_semester`
- `idx_shared_cal_events_google_event`


---

## Exam Self-Scheduling (2026-06-09)

> Net-new pair of tables for the final summative WRITTEN exam self-scheduling
> feature (replaces the unused Group-Session poll path; Individual Meeting
> polls untouched). Seats are DERIVED from confirmed signups — never stored.
> Capacity is enforced by trigger `trg_exam_signups_capacity` at confirm time.
> Migration: `20260609_exam_self_scheduling.sql`.

### `exam_sessions`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| date | date | NO |  |  |
| start_time | time without time zone | NO |  |  |
| end_time | time without time zone | NO |  |  |
| total_spots | integer | NO |  | CHECK > 0 |
| pima_computers | integer | NO | 4 | Lockdown-capable Pima machines; CHECK 0..total_spots |
| primary_instructor_id | uuid | YES |  | FK -> lab_users.id (the proctor — gets the calendar invite) |
| created_by | uuid | YES |  | FK -> lab_users.id |
| status | text | NO | 'open'::text | CHECK IN ('open','closed') |
| notes | text | YES |  |  |
| google_event_id | text | YES |  | main shared-calendar event |
| google_event_link | text | YES |  |  |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

**Foreign Keys:** `primary_instructor_id` -> `lab_users.id`, `created_by` -> `lab_users.id`
(TWO FKs to lab_users — embeds need explicit `!exam_sessions_primary_instructor_id_fkey` hints.)

**Check Constraints:**
- `exam_sessions_spots_check`: `(((total_spots > 0) AND (pima_computers >= 0) AND (pima_computers <= total_spots)))`
- `exam_sessions_status_check`: `((status = ANY (ARRAY['open'::text, 'closed'::text])))`

**Indexes:** `idx_exam_sessions_date`, `idx_exam_sessions_status`

### `exam_signups`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| session_id | uuid | NO |  | FK -> exam_sessions.id (CASCADE) |
| student_id | uuid | NO |  | FK -> students.id (CASCADE) |
| student_email | text | NO |  | roster/login email at signup time |
| uses_own_computer | boolean | NO |  | false = consumes a Pima-computer seat AND a total seat |
| status | text | NO | 'pending'::text | CHECK IN ('pending','confirmed','denied'); only 'confirmed' consumes seats |
| decided_by | uuid | YES |  | FK -> lab_users.id |
| decided_at | timestamptz | YES |  |  |
| created_at | timestamptz | NO | now() |  |
| updated_at | timestamptz | NO | now() |  |

**Foreign Keys:** `session_id` -> `exam_sessions.id`, `student_id` -> `students.id`, `decided_by` -> `lab_users.id`

**Check Constraints:**
- `exam_signups_status_check`: `((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'denied'::text])))`

**Indexes:** `uq_exam_signups_one_active_per_student` (UNIQUE on student_id WHERE status IN ('pending','confirmed') — one slot per student), `idx_exam_signups_session`, `idx_exam_signups_student`

**Trigger:** `trg_exam_signups_capacity` — advisory-locks the session and rejects a row becoming 'confirmed' when total seats or Pima-computer seats are exhausted (race-proof seat enforcement).

**Write-back note:** exam completion writes ONLY `student_internships.written_exam_passed` + `.written_exam_date` (via `/api/exam-scheduling/signups/[id]/result`); a CONFIRMED signup writes `.written_exam_scheduled` (set on confirm/approve/admin-placement, updated on reschedule, cleared on cancel — best-effort, most-recent internship row). No other internship columns; OSCE/summative untouched.

---

## Advanced-Cert Module (ACLS/PALS) — 2026-06-15

> Net-new megacode-testing tables (uuid PKs; generic adv_cert_ prefix, cert_course discriminator for PALS reuse). Plus bank-tagging / grading columns added to existing scenarios, skills, skill_drills, lab_days (documented in their own sections too). See ACLS_Testing_Spec.md.

#### `adv_cert_segments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| key | text | NO |  |  |
| name | text | NO |  |  |
| algorithm_type | text | NO |  |  |
| always_present | boolean | NO | false |  |
| cert_course | text | NO | 'acls'::text |  |
| content_version | text | NO | 'AHA 2020'::text |  |
| active | boolean | NO | true |  |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Indexes:**
- `adv_cert_segments_pkey`
- `uq_adv_cert_segments_key_course`

**RLS Policies:**
- `Authenticated can read adv_cert_segments` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_segment_criteria`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| segment_id | uuid | NO |  | FK -> adv_cert_segments.id |
| text | text | NO |  |  |
| display_order | integer | NO |  |  |
| is_critical | boolean | YES |  |  |
| active | boolean | NO | true |  |
| created_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `segment_id` -> `adv_cert_segments.id` (adv_cert_segment_criteria_segment_id_fkey)

**Indexes:**
- `adv_cert_segment_criteria_pkey`
- `idx_adv_cert_segment_criteria_segment`

**RLS Policies:**
- `Authenticated can read adv_cert_segment_criteria` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_scenario_segments`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| scenario_id | uuid | NO |  | FK -> scenarios.id |
| segment_id | uuid | NO |  | FK -> adv_cert_segments.id |
| sequence_order | integer | NO |  |  |
| created_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `scenario_id` -> `scenarios.id` (adv_cert_scenario_segments_scenario_id_fkey)
- `segment_id` -> `adv_cert_segments.id` (adv_cert_scenario_segments_segment_id_fkey)

**Indexes:**
- `idx_adv_cert_scenario_segments_scenario`
- `adv_cert_scenario_segments_pkey`
- `adv_cert_scenario_segments_scenario_id_sequence_order_key`

**RLS Policies:**
- `Authenticated can read adv_cert_scenario_segments` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_test_attempts`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| lab_day_id | uuid | NO |  | FK -> lab_days.id |
| lab_station_id | uuid | YES |  | FK -> lab_stations.id |
| lab_group_id | uuid | NO |  | FK -> lab_groups.id |
| scenario_id | uuid | NO |  | FK -> scenarios.id |
| team_lead_id | uuid | YES |  | FK -> students.id |
| grader_id | uuid | YES |  | FK -> lab_users.id |
| cert_course | text | NO | 'acls'::text |  |
| overall_result | text | NO |  |  |
| started_at | timestamp with time zone | NO | now() |  |
| comments | text | YES |  |  |
| client_uuid | uuid | YES |  |  |
| synced_at | timestamp with time zone | YES |  |  |
| ccf | jsonb | YES |  | CCF record (seconds, percent, source, intervals, original); migration 20261002 |
| watch | boolean | YES |  | Pass-but-watch flag (only kept on a pass); migration 20261027 |
| watch_note | text | YES |  | Instructor note for the watch flag; migration 20261027 |
| created_at | timestamp with time zone | NO | now() |  |
| updated_at | timestamp with time zone | NO | now() |  |

**Foreign Keys:**
- `grader_id` -> `lab_users.id` (adv_cert_test_attempts_grader_id_fkey)
- `lab_day_id` -> `lab_days.id` (adv_cert_test_attempts_lab_day_id_fkey)
- `lab_group_id` -> `lab_groups.id` (adv_cert_test_attempts_lab_group_id_fkey)
- `lab_station_id` -> `lab_stations.id` (adv_cert_test_attempts_lab_station_id_fkey)
- `scenario_id` -> `scenarios.id` (adv_cert_test_attempts_scenario_id_fkey)
- `team_lead_id` -> `students.id` (adv_cert_test_attempts_team_lead_id_fkey)

**Check Constraints:**
- `adv_cert_test_attempts_course_check`: `((cert_course = ANY (ARRAY['acls'::text, 'pals'::text])))`
- `adv_cert_test_attempts_result_check`: `((overall_result = ANY (ARRAY['pass'::text, 'fail'::text])))`

**Indexes:**
- `adv_cert_test_attempts_pkey`
- `adv_cert_test_attempts_client_uuid_key`
- `idx_adv_cert_attempts_lab_day`
- `idx_adv_cert_attempts_group`
- `idx_adv_cert_attempts_scenario`

**RLS Policies:**
- `Authenticated can read adv_cert_test_attempts` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_attempt_students`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| attempt_id | uuid | NO |  | PK; FK -> adv_cert_test_attempts.id |
| student_id | uuid | NO |  | PK; FK -> students.id |

**Foreign Keys:**
- `attempt_id` -> `adv_cert_test_attempts.id` (adv_cert_attempt_students_attempt_id_fkey)
- `student_id` -> `students.id` (adv_cert_attempt_students_student_id_fkey)

**Indexes:**
- `adv_cert_attempt_students_pkey`

**RLS Policies:**
- `Authenticated can read adv_cert_attempt_students` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_segment_results`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| attempt_id | uuid | NO |  | FK -> adv_cert_test_attempts.id |
| scenario_segment_id | uuid | NO |  | FK -> adv_cert_scenario_segments.id |
| result | text | YES |  |  |
| comments | text | YES |  |  |
| completion_source | text | YES |  | observed / bulk_confirmed / inferred_at_export; NULL = legacy or unmarked (added 2026-10-03) |

**Foreign Keys:**
- `attempt_id` -> `adv_cert_test_attempts.id` (adv_cert_segment_results_attempt_id_fkey)
- `scenario_segment_id` -> `adv_cert_scenario_segments.id` (adv_cert_segment_results_scenario_segment_id_fkey)

**Check Constraints:**
- `adv_cert_segment_results_result_check`: `(((result IS NULL) OR (result = ANY (ARRAY['pass'::text, 'fail'::text]))))`

**Indexes:**
- `adv_cert_segment_results_pkey`
- `adv_cert_segment_results_attempt_id_scenario_segment_id_key`

**RLS Policies:**
- `Authenticated can read adv_cert_segment_results` (SELECT, PERMISSIVE, roles: {authenticated})

#### `adv_cert_criterion_results`

| Column | Type | Nullable | Default | Notes |
|--------|------|----------|---------|-------|
| id | uuid | NO | gen_random_uuid() | PK |
| segment_result_id | uuid | NO |  | FK -> adv_cert_segment_results.id |
| criterion_id | uuid | NO |  | FK -> adv_cert_segment_criteria.id |
| met | boolean | NO | false |  |

**Foreign Keys:**
- `criterion_id` -> `adv_cert_segment_criteria.id` (adv_cert_criterion_results_criterion_id_fkey)
- `segment_result_id` -> `adv_cert_segment_results.id` (adv_cert_criterion_results_segment_result_id_fkey)

**Indexes:**
- `adv_cert_criterion_results_pkey`
- `adv_cert_criterion_results_segment_result_id_criterion_id_key`

**RLS Policies:**
- `Authenticated can read adv_cert_criterion_results` (SELECT, PERMISSIVE, roles: {authenticated})


---

## PALS Grading Module (added 2026-07-12)

_Last updated: 2026-07-13 — Checkpoint C: `app/labs/pals/grade/page.tsx` +
`lib/pals.ts` + `app/api/pals/*` is now the first consumer of this module
(`narrative_status` gating, `pals_*` tables) — schema unchanged, no migration.
Originally: 2026-07-12 — migration `20260712_pals_module.sql` +
`20260712_cert_tier_scenario_rename.sql`. PALS grading is its OWN model (flat
checklist per pathophysiology, PASS/NR, three-state per-criterion), NOT a load
into `adv_cert_*`. See `docs/pals/PALS_Grading_Model_Spec.md`._

### cert_tier vocabulary rename (ACLS + PALS shared)
`scenarios.cert_tier` / `skills.cert_tier` / `skill_drills.cert_tier` value set
changed `megacode_practice|megacode_testing` → **`scenario_practice|scenario_testing`**
(`skill` and `learning_station` unchanged). 14 existing ACLS `scenarios` rows
migrated (8 practice + 6 testing); the 3 `*_cert_tier_check` constraints now read
`('skill','learning_station','scenario_practice','scenario_testing')`. Code refs
(`types/adv-cert.ts`, `lib/adv-cert.ts`, `app/api/adv-cert/scenarios/route.ts`,
`app/labs/adv-cert/grade/page.tsx`) updated in the same change.

### New columns on existing tables
- `scenarios.narrative_status` text — `complete | pending_extraction | not_indexed
  | INCOMPLETE_SCAN_GAP` (CHECK). **Gates card display**: only `complete`
  scenarios are ever presented. (`INCOMPLETE_SCAN_GAP` = card started but source
  pages missing — added 2026-07-12 with the narrative load.)
- `scenarios.pals_narrative` jsonb — the PALS display card (lead-in,
  initial_vitals, flow, objectives, instructor_note, debrief) loaded VERBATIM
  from the AHA-2025 narrative files (`docs/pals/pals_card_narratives_*.json` +
  the PRACTICE_03 exemplar). Rendered by the Phase-2 card UI; gated on
  `narrative_status='complete'`. As of 2026-07-12: 16 scenarios complete
  (all 16 carry a narrative), 18 narratives loaded total.
- `scenarios.pals_checklist_id` uuid → `pals_checklists(id)` (FK
  `scenarios_pals_checklist_id_fkey`, ON DELETE SET NULL). A PALS scenario → its
  one pathophysiology checklist. NULL for TBD/not-yet-indexed testing cases.
- `scenarios.pals_case_meta` jsonb — verbatim PALS seed record (qualitative age
  e.g. "6 mo", `weight_kg`, `manikin_fit`, AHA-conflict/program notes). Preserved,
  not coerced into `patient_age`.
- `students.discipline` text — `paramedic|rn|md|rt|other` (CHECK). Pre-suggests
  N/A on out-of-scope criteria; instructor-overridable.

### New tables (all uuid PKs, RLS: authenticated SELECT)
- **`pals_checklists`** — 12 AHA PALS 2025 checklists, ONE per pathophysiology,
  SHARED across scenarios. `checklist_key` UNIQUE (importer upsert key),
  `category`, `subtype`, `source_ref`, `cert_course` (default 'pals'),
  `content_version` ('AHA 2025'), `pass_rule` ('all_in_scope_checked'), `active`.
- **`pals_checklist_criteria`** — flat Critical Performance Steps. `checklist_id`
  FK (CASCADE), `display_order`, `text` (verbatim), `instructor_prompt` (verbatim,
  nullable), `prompt_kind` (`question|statement`), `scope_conditional`,
  `is_critical`, `active`. UNIQUE `(checklist_id, display_order)`.
- **`pals_test_attempts`** — one graded run of the selected Team Leader (per
  student). `checklist_id` FK, `scenario_id` FK, `student_id` FK (the TL),
  `instructor_id`/`lab_day_id`/`lab_station_id`/`lab_group_id` FKs, `discipline`
  (scope snapshot), `result` (`PASS|NR` CHECK), `watch` boolean NULL + `watch_note` text NULL (pass-but-watch, added 2026-10-22, migration `20261022_pals_attempt_watch.sql`; written by `POST /api/pals/practice-attempts` for practice cases, which keeps watch only on PASS and the note only when watch is true), `remediation_notes`,
  `instructor_initials`/`instructor_number`, `retest_of` self-FK,
  `remediation_due_at` (30-day clock), `client_uuid` UNIQUE (offline dedup),
  `synced_at`, `performance_notes` text NULL (always-available free-text notes on any result, both graders; migration `20261103_pals_grader_notes.sql`).
- **`pals_attempt_students`** — team roster on the attempt. PK
  `(attempt_id, student_id)`, `team_role`. Often EMPTY for G15 Section E (saved against the lead only); readers derive members via `lib/pals-attempt-members.ts` (recorded roster, else effective group minus absent that day). The testing grader now pre-ticks present group members so new attempts record it (2026-11-04). Last updated: 2026-11-04.
- **`pals_criterion_results`** — three-state per-criterion result: `state`
  (`checked | not_checked | na` CHECK). UNIQUE `(attempt_id, criterion_id)`.
  N/A (out-of-scope) is NOT a blank and NOT a failure. `note` text NULL: optional one-line instructor note on the step (testing grader; migration `20261103_pals_grader_notes.sql`).
- **`pals_skill_completions`** — skills competency attestation (NOT tap-through
  graded). `student_id` FK, `skill_key`, `cert_course`, `status`
  (`pass|fail|remediated`), `verified_by`, `verified_at`,
  `instructor_initials`/`instructor_number`, `signature`, `remediation_notes`,
  `client_uuid` UNIQUE. UNIQUE `(student_id, skill_key, cert_course)`.
- **`pals_agenda_instructors`** (added 2026-07-16) — reference-only instructor
  label for the day-of DIDACTIC/VIDEO LESSON ROWS (L1-L10 style) in
  `/labs/pals-hub`, mirroring `lab_stations.instructor_name` (PR #46) for rows
  that have no other DB backing — the agenda itself is static reference data
  in `lib/pals-day-structure.ts` (`PalsAgendaBlock.id`). `cohort_id` FK
  (CASCADE), `date`, `block_id` text (matches `PalsAgendaBlock.id`),
  `instructor_name`. UNIQUE `(cohort_id, date, block_id)`. No
  calendar/availability side effects — same pattern as the station picker.
- **`adv_cert_course_notes`** (added 2026-10-26, PALS P5d) — instructor-written
  notes per AHA course day. `cohort_id` FK (CASCADE), `cert_course`
  (`acls|pals`), `note_date`, `content`, `updated_by` (email), timestamps.
  UNIQUE `(cohort_id, cert_course, note_date)`. RLS on, authenticated SELECT;
  writes via `/api/adv-cert/course-notes` (service role).

**Content loaded (importer `scripts/import-pals-seed.js` from
`docs/pals/pals_scenario_seed.json`):** 12 checklists · 150 criteria · 32
scenarios (16 `scenario_practice` + 16 `scenario_testing`); 28 linked to a
checklist, 4 TBD testing cases intentionally unlinked; narrative_status at
import time: 1 complete / 29 pending_extraction / 2 not_indexed. **Current
(verified live, 2026-07-13):** 16 `complete` (10 practice + 6 testing, all 16
linked to a checklist), 12 `pending_extraction`, 2 `not_indexed`, 2
`INCOMPLETE_SCAN_GAP` — narrative content loading is ongoing; only `complete`
scenarios are selectable in `/labs/pals/grade`.

**Design deviation from spec:** the spec sketched `pals_checklists.scenario_id`
(1:1). Checklists are SHARED by pathophysiology across 32 scenarios, so a 1:1 link
would duplicate criteria 32×. Modeled as `checklist_key`-keyed checklists +
`scenarios.pals_checklist_id` instead.

**Data correction (2026-07-14, PALS Hub Build Plan):** `docs/pals/pals_scenario_seed.json`
was 2 versions behind Ben's authoritative source; the DB matched the stale version.
Fixed via `_backup_scenarios_pals_20260714` (backup) then a scoped `UPDATE`/archive:
`PALS_TEST_CASE_05` was `category='TBD'`/`checklist_key` unset — corrected to
`category='Cardiac arrest'`, `pals_checklist_id` → `cardiac_asystole_pea`, and
`pals_case_meta` now carries `age='9 mo'`/`manikin_fit='infant'` (matches
`PALS_TEST_CASE_04`'s existing pattern for the same checklist). `PALS_TEST_CASE_15`/`_16`
were phantom testing-bank rows (`category='TBD'`, `narrative_status='not_indexed'`,
0 references anywhere) — the real 2025 AHA testing bank is 14 cards, not 16 (pages
137+ in the source scan are the Team Dynamics Debriefing Tool and ECG strips, not
case cards). Archived via `is_active=false` (not deleted, per Archive-don't-delete).


**2026-10-02 (ACLS UI 4/6):** `pmi_schedule_blocks.actual_start_time` (`time`, nullable) added — what really started, entered on the ACLS hub; planned stays in `start_time`, duration = `end_time - start_time`. Migration `20261002_schedule_block_actual_start.sql`, applied via MCP.


### `acls_learning_marks` (added 2026-10-02)
Unofficial ACLS learning-station tracker. Not a certification record.
- `id` uuid PK; `lab_day_id` -> lab_days; `station_id` -> lab_stations; `student_id` -> students, NOW NULLABLE (group rows have none)
- Group grain (2026-10-06): `lab_group_id` -> lab_groups (nullable), `team_lead_id` -> students (nullable), `cert_course` text NOT NULL DEFAULT 'acls'
- `mark` text CHECK in ('pass','watch'); `note` text; `marked_by` text; `created_at`, `updated_at` timestamptz
- Uniqueness: partial unique (station_id, student_id) WHERE student_id IS NOT NULL; partial unique (station_id, lab_group_id) WHERE lab_group_id IS NOT NULL (old constraint dropped; PostgREST upsert cannot target these, API does update-or-insert)
- Index on lab_day_id; RLS enabled, no policies (service-role API only). Snapshot: `_backup_acls_learning_marks_20261006_pre_group`
- Last updated: 2026-10-06 (PR #270)

- **`pals_group_moves`** (PALS P3c/4, 2026-10-26, migration `20261026_pals_group_moves.sql`) — temporary regroup overlay on PALS days: `cohort_id`, `student_id`, `from_group_id`, `to_group_id` (FKs to cohorts/students/lab_groups), `duration` ('round'|'today'|'course'), `move_date`, `created_by` (lab_users), `created_at`, `ended_at`. Active = `ended_at IS NULL` and (`duration <> 'today'` or `move_date` = today). `lab_group_members` is never changed. RLS on, service role only.


### deleted_records_archive (migration `20261104_clear_test_cohort.sql`, NOT YET APPLIED to production as of 2026-11-04)
Restore copy of rows removed by "Clear test data" (test cohorts) and "Delete this attempt" (PALS). `batch_id`, `table_name`, `row_data` jsonb (the full row), `reason`, `deleted_by`, `source`, `deleted_at`. RLS on, no policies (service role only). Functions `clear_test_cohort(cohort_id, by, dry)` and `_purge_rows(...)`: downward FK walk, archive then delete in one transaction, is_test cohorts only, refuses if any non-test student. Last updated: 2026-11-04.


### nremt_day_proctors (migration `20261124_nremt_day_proctors.sql`, NOT YET APPLIED as of 2026-11-24)
Per-day NREMT proctor list. `lab_day_id` (FK lab_days), `lab_user_id` (FK lab_users, null if never signed in), `email`, `name`, `added_by`, `added_at`, `removed` (flag, rows never deleted), `removed_at`, `removed_by`. Unique live row per (lab_day_id, lower(email)). Access window: day before through the lab day, Pacific. RLS on, no policies (service role only). Last updated: 2026-11-24.


### event_coverage (migration `20261209_event_coverage.sql`, NOT YET APPLIED as of 2026-12-09)
"Needs coverage" requests (COVERAGE 1/4). `source_type` ('planner_block' = `pmi_schedule_blocks.id`, 'lab_day' = `lab_days.id`), `source_id`, `event_date`, `requested_by` (FK lab_users), `status` (open/covered/cancelled), `covered_by` (FK lab_users, set by 3/4), `covered_at`, `note`, `created_at`, `updated_at`. Partial unique index: one open request per (source_type, source_id, event_date). RLS on, no policies (service role only; API `/api/event-coverage`). Last updated: 2026-12-09.

### pmi_no_class_dates (migration `20261210_pmi_no_class_dates.sql`, NOT YET APPLIED as of 2026-12-10)
School-wide no-class date ranges for Set up a semester (BUILD B). `start_date`, `end_date` (CHECK end >= start), `label`, `is_active` (Remove archives; rows are never hard-deleted), `created_by` (email), `created_at`, `updated_at`. RLS on, no policies (service role only; API `/api/scheduling/planner/no-class-dates`). Empty until an admin types a range on `/admin/semester-setup`. Last updated: 2026-12-10.

### pmi_holiday_rules (migration `20261214_pmi_holiday_rules.sql`, NOT YET APPLIED as of 2026-12-14)
Yearly school holidays stored as rules (BUILD D). `label`, `rule_type` ('fixed' | 'nth_weekday' | 'last_weekday'), `month` (1-12), `day` (fixed), `weekday` (0 = Sunday, nth/last), `nth` (1-5, nth_weekday), `include_next_day` (Thanksgiving + the Friday after), `is_active` (archive, never hard-deleted), `created_by`, `created_at`, `updated_at`. CHECK ties the columns to the rule type. RLS on, no policies (service role only; API `/api/scheduling/planner/holidays`). Empty until Claude AI seeds Ben's eight holidays. Last updated: 2026-12-14.

### pmi_holiday_adjustments (migration `20261214_pmi_holiday_rules.sql`, NOT YET APPLIED as of 2026-12-14)
One-year change to one holiday without changing its rule. `rule_id` (FK pmi_holiday_rules), `year`, `part` ('day' | 'next_day'), `action` ('off' | 'move'), `moved_to` (required for move), `note`, `is_active` (archive), `created_by`, `created_at`, `updated_at`. Partial unique index: one live adjustment per (rule_id, year, part). RLS on, no policies. Last updated: 2026-12-14.

