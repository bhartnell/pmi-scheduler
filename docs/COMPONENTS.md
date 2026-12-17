# PMI EMS Scheduler -- Component & Utility Reference

> Last refreshed 2026-05-23 (was auto-generated 2026-03-08).
> See [the "New / Updated Since March 2026" section below](#new--updated-since-march-2026)
> for additions during May; the original inventory below is still ~accurate
> for files that haven't been touched.

## Summary

| Category | Count (2026-05-23) | Δ vs March |
|----------|--------------------|-----------|
| Components (`components/**/*.tsx`) | 63 top-level + subdirs | +new lab-day, scenario, scheduling subdirs |
| Custom Hooks (`hooks/`) | 15 | unchanged |
| Shared Utilities (`lib/*.ts`) | 54 | +24 |

---

## New / Updated Since March 2026

### Major additions

**`components/scheduling/ChangeSemesterPanel.tsx`** (2026-12-17, DRAFT) — "Change this semester" on the One term tab of `/admin/semester-setup` (admin). Pick group + term that has not started, new class days (and week-2 days), first/last day; BEFORE | AFTER from a dry call of `POST /api/scheduling/planner/semester-change`; first day must be the new day 1 (suggested first/last day buttons + the grid's class-week line from `cellWeekLine`; `PlausibleDateInput` boxes); BEFORE says how many class days are already cancelled, AFTER how many lab days are archived (not deleted) and warns when the plan's own last class day differs from the one typed; inline confirm (no browser confirm/alert); refusals listed in plain words; after success says later semesters keep their old dates and offers the next one. Pure helpers: `lib/semester-change-plan.ts`. Tests: `tests/semester-change-plan.test.ts`, `tests/semester-change-sql.test.ts` (needs PGTEST_URL scratch Postgres).

**`components/scheduling/YearGridPanel.tsx`** (2026-12-16, Set up a year A2 + Part 3, DRAFT) — The top of `/admin/semester-setup`, titled "Set up a year": groups down, terms across, one cell per semester. Props: `weeksOff`. Reads `GET /api/scheduling/planner/semester-year`; dates from `lib/semester-year-plan.ts`. ONE Preview and ONE Create across every ticked cell, run through `createRowSteps` in `lib/semester-setup-runner.ts` (the same steps and safeguards as the one-term rows: group once, program schedule, own dates read back, generator/labs dry runs must agree, refuse_if_existing, record_stage). Per cell: first/last day, class days (week-2 days for paramedic semester 3), Also place labs, who teaches. New starts (+ Paramedic/EMT/AEMT) are made only on Create. Term dates are shown in each column header and saved with Save term dates (existing `PUT /api/scheduling/planner/semesters/[id]`); Make this term -> existing `POST /api/scheduling/planner/semesters` (insert-only). Flags overlapping/placeholder terms and a semester that crosses late December with no break entered.

**`components/aha/RoomsPanel.tsx`** — REMOVED 2026-10-27 (PALS P5d, Ben: rather remove than patch). Rooms and instructors stay per station on the hub.

**`components/aha/CourseNotesCard.tsx`** (2026-10-26, PALS P5d) — Per-day instruction notes for an ACLS/PALS course. Props: `cohortId`, `course`, `dates`, `initialDate`, `defaultOpen`. Day tabs, textarea, Save; reads/writes `/api/adv-cert/course-notes` (table `adv_cert_course_notes`). Expanded on the coordinator (both bodies), collapsed in the CertBoard (hub) header.

**`components/aha/CoordinatorTracker.tsx`** (2026-10-26, PALS P2b/4) —
Course-parameterized (`acls`/`pals`, read from the lab day's `cert_course`)
coordinator page, replacing the old ACLS-only
`app/labs/schedule/[id]/acls-coordinator/page.tsx` (now a thin wrapper).
ACLS keeps its original single-lab-day aggregation
(`/api/adv-cert/grading-context` + `/api/adv-cert/attempts`); PALS
aggregates the whole cohort+course via `/api/adv-cert/pals-hub` (both days,
every section) since its stats and group cards are cross-section by design.
Final-round grouping (Section E, group passes 2 of 3 synchronized rounds)
is pure logic in `lib/pals-coordinator.ts`, built on
`lib/pals-group-result.ts`. Reachable from a "Coordinator" link in
`components/aha/CertBoard.tsx`'s header.

**`components/wiki/WikiArticleLink.tsx`** (2026-09-22) — Small reusable
inline link from a feature page to its Help Wiki article (Task Handoff
Queue "[WIKI v1] Build the in-app help wiki shell"). Embedded on
`app/labs/schedule/[id]/page.tsx`, `app/admin/lab-templates/page.tsx`, and
`app/academics/students/import/page.tsx`. The wiki itself lives at
`/help/wiki` + `/help/wiki/[slug]`, backed by `lib/wiki.ts` (server-only,
reads `content/wiki/*.md` via `gray-matter`/`marked`) and the client-safe
`lib/wiki-constants.ts` / `lib/wiki-search.ts`. Content is markdown files
in the repo — no CMS, no database table, reviewable in a normal PR. See
`content/wiki/*.md` for the article template (What this is for / When
you'd do this / Before you start / Steps / What good looks like / When it
goes wrong / Related) and ship-with-empty-content warning: v1 intentionally
ships with only 3 real articles rather than scaffolding placeholders.

**`components/osce/CalendarSyncPanel.tsx`** (2026-10-21) — OSCE admin page: "Create calendar events" (blocks with no event) and "Send pending invites" (unstamped signups) buttons, plus per-block event-linked and per-registrant sent/pending/failed status with stored error text. Props: `eventId`, `refreshKey?`. Uses `/api/osce/events/[id]/calendar-sync`; logic in `lib/osce-calendar-admin.ts` (reuses `createOsceBlockEvent` and `inviteObserverToBlocks`).

**`components/osce/AgencyPreferencesPanel.tsx`** (2026-10-21) — OSCE admin Observers tab: evaluators who asked for an agency/student, per-block matches against the event cohort, "awaiting scheduling" count. Props: `eventId`, `refreshKey?`. Read-only; fed by `/api/osce/events/[id]/agency-matches`.

**`components/osce/StudentOsceResultsCard.tsx`** and
**`components/osce/CohortOsceResultsCard.tsx`** (2026-09-14) — Surface OSCE
assessment results (previously siloed inside the OSCE module) into the
instructor-facing student/cohort views (Task Handoff Queue "Surface OSCE
results in the instructor views"). `StudentOsceResultsCard` renders on
`app/academics/students/[id]/page.tsx`'s Overview tab (top of the card
stack — the OSCE is the clinical capstone); `CohortOsceResultsCard` renders
on `app/academics/cohorts/[id]/page.tsx` as a per-student readiness rollup.
`StudentOsceResultsCard` optional props (2026-12-02, pre-internship review page): `defaultExpanded` (all results open), `showAllNotes` (per-factor + oral notes, "Matched by last name" line), `emptyText` (message instead of nothing), `cohortEventsOnly` (sends `scope=cohort`; only OSCE events carrying the student's cohort, fallback to all). Defaults keep the student page unchanged.

Both are read-only and back onto the new `GET /api/osce/student-results` /
`GET /api/osce/cohort-results` routes, which share grading math with the
existing admin `/api/osce/results` via the new `lib/osce-results.ts`.
**Important caveat:** `osce_assessments.student_name` /
`osce_student_schedule.student_name` are free text with no FK to `students`
(confirmed live — even the Fall 2026 event, built via direct SQL, used free
text). Matching to a real student is done live/read-only at display time
(`lib/osce-student-match.ts`, cohort-scoped to limit surname collisions) —
deliberately **never written back to the database**, since an inferred name
match is not a verified fact (Data Integrity Operating Rules). Exact
full-name matches render normally; ambiguous surname-only matches (e.g. a
shared surname within a cohort) still render, but flagged "Unconfirmed
match" so the instructor viewing that student's own page can eyeball it.
Whether to add a real `student_id` column and a verified-linking UI is an
open decision handed back to Ben on the ticket rather than guessed at.

**`components/students/WithdrawModal.tsx`** (2026-07-10) — Confirm-and-reason
modal for withdrawing a student (`students.status = 'withdrawn'`), preserve-only
and reversible via the existing Re-enroll flow. Mirrors `GraduationModal.tsx`'s
shape (optional reason textarea, submit/cancel footer). Posts to the new
`POST /api/students/[id]/withdraw` route, which is lead_instructor+ gated
(`canManageStudentRoster`), leaves `cohort_id` untouched, closes the student's
active `student_program_enrollments` row, and writes a `student_cohort_history`
row (`event_type='withdrawal'`) so it shows up alongside transfer/graduation
events. Rendered as a dedicated "Withdraw" button on
`app/academics/students/[id]/page.tsx` next to Transfer/Mark Graduated —
deliberately a separate control from the superadmin-only Delete (trash icon),
per the self-service withdraw-vs-delete task. The generic student PATCH
endpoint (`app/api/lab-management/students/[id]/route.ts`) now also rejects
`status` changes from non-lead-instructors (previously any instructor role
could flip status via the plain Edit form, bypassing the intended permission
model).

**`components/scenario/LeveledActionList.tsx`** — Renders expected actions as labeled EMT / AEMT / Paramedic lists (parsing in `lib/scenario-actions.ts`); used by ScenarioFullDisplay and ScenarioGrading.

**`components/scenario/ScenarioFullDisplay.tsx`** — Read-only renderer for
the full scenario card (dispatch, patient, SAMPLE, phases, vitals, critical
actions, debrief points). Used on the scenario edit page's preview pane
and inline in the grading flow. Decouples display formatting from the
edit form's input controls.

**`components/seating/Suite1Layout.tsx`** — Suite 1 SVG floor-plan layout
component. Renders the physical room as positionable student boxes (drag-
drop seating chart). Drives `/labs/seating/charts/[id]`. Honors print
styles (`@media print`) so a chart prints cleanly without UI chrome.

**`components/scheduling/GenerateLabShiftsModal.tsx`** — Modal flow for
generating recurring lab instructor shifts from a cohort's lab day
schedule. Picks date range, instructor pool, role types; previews shift
list before committing. Triggered from cohort hub.

**`components/Breadcrumbs.tsx`** (updated) — Now resolves more dynamic
segments (UUID, numeric, slug) and accepts a `customSegments` override
for paths where the canonical path doesn't match the displayed hierarchy.
Used by every refactored page (LabHeader, page-level breadcrumbs throughout).

**`components/lab-day/LabDayChat.tsx`** — Lab day live chat with Supabase
realtime presence + messages. Updated 2026-05-23 with exponential backoff
on `CHANNEL_ERROR` (1s → 2s → 4s → 8s → 16s, max 5 attempts), proper
channel teardown before retry, and a status indicator
('connecting' | 'connected' | 'reconnecting' | 'offline') so operators
know when the chat is dark. Lab controls (timer next/cleanup/etc.) are
independent of realtime — they go through direct API calls.

**`components/lab-day/EditStationModal.tsx`** — Widened from `max-w-lg`
to `max-w-2xl` on 2026-05-21; scenario picker now shows chief_complaint
+ category/difficulty/duration badges per row. Updated 2026-07-02: new
required prop `instructorAvailability: InstructorAvailabilityEntry[]`
(fetched once at the lab-day level, see `page.tsx`). The "Add instructor"
picker now defaults to instructors classified `available`/`volunteer` by
`GET /api/lab-management/instructor-availability`, with a "Show all
instructors" toggle to reveal `conflict`/`no_availability` instructors.
Distinct from the pre-existing `calendarAvailability` prop (Google
Calendar free/busy) — both dots/suffixes render side by side.

**`components/lab-day/WhosComingBlock.tsx`** — Added 2026-10-21: lab day page "Who's coming (n)" block. Reads `/api/lab-management/lab-days/[id]/whos-coming` (lab_day_roles + station assignments + confirmed shift signups + volunteer registrations), adds/removes via `/api/lab-management/lab-day-roles` (role `attending`, or `other_name` for Other; calendar invite through the existing role sync). Embeds `LabDayRolesSection` (`embedded` prop) behind an "Assign Lab Leads & Roamers" link.

**`components/lab-day/LabDayRolesSection.tsx`** — Updated 2026-07-02: new
required prop `instructorAvailability: InstructorAvailabilityEntry[]`.
The role-assignment instructor picker defaults to available/volunteer
instructors with the same "Show all instructors" toggle pattern as
`EditStationModal.tsx`.

**`components/lab-day/AvailableInstructorsSection.tsx`** (new,
2026-07-02; updated 2026-07-08) — Read-only "Available Today" panel on
the lab day detail page. Consumes the single lab-day-level
`instructorAvailability` fetch (no per-station refetch) and lists
instructors grouped Available (green) / Volunteering (blue) in a
two-column, desktop-first layout (`grid-cols-2 max-md:grid-cols-1`),
plus Conflict (amber, labeled with the conflicting event) and No
availability submitted (gray) rows below — every instructor gets a
clearly-labeled state, none are silently dropped into a bare
"unavailable" bucket. Rendered twice on `app/labs/schedule/[id]/page.tsx`:
inline below the `xl` breakpoint, and in the floating right-side aside
(paired with `SkillCoveragePanel`) at `xl`+, mirroring the existing
skill-coverage responsive pattern.

**`components/lab-day/instructorAvailability.ts`** (new, 2026-07-02; updated 2026-07-21) —
Shared helpers (`buildAvailabilityMap`, `getAvailInfo`, `availabilitySuffix`,
`AVAILABILITY_GROUP_META`) for consuming
`GET /api/lab-management/instructor-availability` responses, used by
`EditStationModal`, `LabDayRolesSection`, and `AvailableInstructorsSection`.
As of 2026-07-21, `EditStationModal` and `LabDayRolesSection` no longer hide
conflicted/no-availability instructors from their assignment dropdowns (the
"Show all instructors" toggle and `isDefaultVisibleGroup` filter were
removed) — every instructor is always listed, with `availabilitySuffix`
tagging conflicts/no-availability inline so the coordinator can still
override, mirroring `AvailableInstructorsSection`'s sidebar language.

### DayNoteSlot (2026-12-14)
`components/DayNoteSlot.tsx`: small reusable list of short labels under a date on schedule views (props: `notes: string[]`, `compact?`). First use: half-semester switch notes ("EMS 111 ends" / "EMS 131 starts") on /academics/planner and /calendar (week + month). Also takes `noClass?: string` (grey "No class - <label>" line, from lib/use-no-class-days.ts) and `hasItems?: boolean` (adds an amber "on a no-class day" flag when something is already scheduled that date). Read-only.

### TemplateCheckPanel (2026-12-14)

`components/TemplateCheckPanel.tsx`: used on `/admin/semester-setup` (one per included group). Props: `programType`, `semesterNumber`, `cohortId`, `groupLabel`, `onTemplatesChanged`. Reads `GET /api/scheduling/planner/template-check`, shows template vs what the last group to run that semester really had (differences only unless "Show all lines"), one-offs listed apart. Each difference: "Update the template to match" (one row via PUT/POST `/api/scheduling/planner/templates`) or "Keep the template". Logic in `lib/template-check.ts`.

### PrintOriginalPdfButton (2026-10-18)
`components/PrintOriginalPdfButton.tsx` - props `code`, `className`. Opens `/api/aha-source-pdfs/[code]` (signed URL to the original AHA PDF) in a new tab; renders nothing unless a PDF exists for the code. Used on adv-cert/PALS grade pages and the AHA hub upload panel.

### ACLS skills capture
- `components/AclsSkillsPanel.tsx` — (UNUSED since 2026-10-02: removed from ACLS hub per Ben; left in place) pass/fail/remediated attestation per student for Airway Management, Adult BLS, Peds BLS; writes `pals_skill_completions` (cert_course='acls'). Used on `/labs/acls-hub`.

### Library / utilities

**`lib/scenario-export.ts`** — Pure converters for Export JSON / Update
from JSON / Bulk Export. `scenarioToImportShape()` translates DB-shape
or editor-shape scenarios into the bulk-import JSON shape (preserves id
for round-trip dedup). `buildSingleExport()` / `buildBulkExport()` wrap
in `{ scenarios: [...] }`. `downloadJson()` + `sanitizeFilename()` are
client-only helpers used by the edit page and list page. See the file's
header comment for what round-trips losslessly vs. what's currently
ignored by the bulk-importer.

**`lib/email.ts`** (updated) — Added per-lab-day NREMT kill-switch
scoping via `isNremtLabDay(labDayId)`. The central `sendEmail()` now
prefers per-lab-day scoping when callers pass `labDayId` and falls back
to the broader `isNremtTestingActiveToday()` only when context is
unknown. STUDENT_EVAL_TEMPLATES (`'skill_evaluation'`, `'scenario_feedback'`)
are the gated templates. Fails closed on DB error to prevent NREMT-day
leaks.

**`lib/date-input.ts`** — Date input utilities for the various date
pickers across the app. Handles AZ-local-date string formatting,
ISO-string parsing tolerant of partial inputs, and Date ↔ YYYY-MM-DD
round-tripping for `<input type="date">` controls.

**`lib/poll-link.ts`** — URL builders + token validation for scheduling
poll share links. Generates per-recipient signed tokens, normalizes
poll URLs across `/poll/[id]`, `/admin/poll/[id]`, and
`/scheduling/polls/[id]`.

**`lib/instructor-blocks.ts`** — Helper for assembling per-instructor
calendar blocks from `pmi_block_instructors` + `pmi_schedule_blocks`
queries. Used by the planner (`/academics/planner`), instructor
teaching schedule (`/instructor/teaching`), and the Google Calendar
auto-sync flow.

### Other notable additions

- `components/lab-day/LabDayCheckInSection.tsx` — student/instructor
  check-in panel embedded in the lab day view.
- `components/lab-day/IndividualTestingGrid.tsx` — NREMT-day grid mode
  replacing the rotation grid when `is_nremt_testing=true`.
- `components/lab-day/CostsSection.tsx` — equipment / instructor pay
  cost tracking per lab day.
- `components/lab-day/EquipmentSection.tsx` — equipment checkout
  tracking.
- `components/lab-day/DebriefNotesSection.tsx` + `DebriefSection.tsx` —
  post-lab debrief workflow.
- `components/lab-day/ScenarioPickerModal.tsx` — searchable scenario
  picker reused across station edit + checkoff flows.
- `components/grading/DualPaneGrading.tsx` — shared side-by-side grading layout (scenario pane | scoring pane, each scrolls independently from md up by default (`splitAt` 'md'|'lg'); tab toggle below). Lifted from the OSCE scoring view. No sheet-size control (removed 2026-10-20; it fought browser zoom; `SheetScale.tsx` deleted). Used by `/labs/adv-cert/grade`, `/labs/adv-cert/learning-station`, `/labs/grade/station/[id]`.
- `components/grading/CcfTimer.tsx` — chest-compression-fraction control docked inline in the scoring pane of `/labs/adv-cert/grade`, above segment 1 (no floating layer, no drag, no portal). Collapsible (`ccf-panel-collapsed`, default expanded): collapsed = header + the CCF % field alone (typed value saved with source `device`, for Laerdal Session Viewer stations); expanded adds Pulseless / Pause-Resume / ROSC, live readout, timeline + pause tags. Collapsing never disturbs a running timer. Logic in `lib/ccf.ts`; single consumer, shared ACLS/PALS. If docking fails on the tablet, drag comes back (Ben's condition, card 3fe5cd1c). (Last updated: 2026-10-20)
- `components/grading/ScenarioReferencePanel.tsx` — read-only scenario
  reference panel on the grading page (so the grader can see scenario
  details without leaving the page).
- `components/grading/FlaggingPanel.tsx` — flag-for-follow-up panel
  on the grading page.
- `components/scheduling/CoordinatorCalendarView.tsx` — coordinator's
  unified calendar view across cohorts/labs/clinical.
- `components/scheduling/RequestCoverageModal.tsx` — instructor
  coverage-request flow.
- `components/pals/PalsCaseCard.tsx` — renders a PALS scenario's AHA
  narrative (`scenarios.pals_narrative -> 'card'`) on the scenario/
  grading view (`app/labs/pals/grade/page.tsx`). Rebuilt 2026-07-17
  into the program's assessment order-of-ops (scene/dispatch -> boxed
  vitals -> color-coded primary-assessment phase bands) instead of the
  raw AHA card layout, with objectives/instructor notes/debrief
  collapsed as de-emphasized teaching meta. No ACLS equivalent yet.

### Library additions (full list, 2026-05-23)

`achievements`, `calendar-auto-sync`, `calendar-availability`,
`case-generation`, `case-session-realtime`, `case-validation`,
`coordinator-calendar-colors`, `date-input`, `email`, `email-templates`,
`endorsements`, `ferpa`, `ferpa-filter`, `fetch-utils`, `format-cohort`,
`format-name`, `google-calendar`, `google-shared-calendar`, `ics-export`,
`instructor-blocks`, `lvfr-availability`, `lvfr-utils`, `nremtExport`,
`nremt-instructions`, `nremt-pairs`, `nremt-station-partner`, `pharm-scoring`, `planner-semester`, `poll-link`,
`practice-auth`, `print-utils`, `program-key`, `question-types`,
`rate-limit`, `safe-array`, `scenario-export`, `schedule-constraints`,
`semester-cascade`, `session-tracker`, `shift-calculator`,
`skillSheetPrintTemplate`, `totp`, `version`, `webhooks`. Plus the
originals (`api-auth`, `audit`, `auth`, `auth-helpers`, `config`,
`constants`, `export-utils`, `notifications`, `permissions`, `supabase`,
`utils`, `validation`).

---

## Original Inventory (2026-03-08)



## Components

- `components/StatTile.tsx` (2026-10-01): headline-number tile using the /labs hub card look (white rounded-xl, shadow-sm, optional icon square, 3xl number). Props: label, value, tone, icon, iconClass. Used on the ACLS hub.

### Layout & Page Structure

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `Breadcrumbs` | `components/Breadcrumbs.tsx` | `BreadcrumbsProps { entityTitle?, customSegments?, className? }` | Auto-generated breadcrumb navigation derived from the current pathname. Supports dynamic segments (UUIDs, numeric IDs) and custom label overrides. |
| `BreadcrumbNames` | `components/layout/BreadcrumbNames.tsx` | `{ entityTitle?, customSegments? }` | Renders nothing. A page mounts it to give the app-wide SubNavLine the record name for the current path (replaces per-page Breadcrumbs, 6/7b-1c). `Breadcrumbs.tsx` now only exports `buildBreadcrumbItems` for SubNavLine. |
| `LabHeader` | `components/LabHeader.tsx` | `LabHeaderProps { breadcrumbs, title, actions, entityTitle }` | Standard page header used across lab management pages; renders breadcrumbs, page title, and action buttons. |
| `PageErrorBoundary` | `components/PageErrorBoundary.tsx` | `PageErrorBoundaryProps { children, fallback?, featureName? }` | React class-component error boundary for page-level crash recovery with retry support. |
| `SectionErrorPage` | `components/SectionErrorPage.tsx` | `SectionErrorPageProps { title?, message?, actionLabel?, actionHref? }` | Full-page error display for section-level failures with optional action link. |

### Navigation

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `CommandPalette` | `components/CommandPalette.tsx` | _(none)_ | Global Cmd+K / Ctrl+K command palette with navigation, quick actions, and API-backed search. |
| `QuickActionsMenu` | `components/QuickActionsMenu.tsx` | _(none)_ | Floating speed-dial menu providing shortcuts to common actions. |

### Forms & Inputs

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `AutoSaveIndicator` | `components/AutoSaveIndicator.tsx` | `AutoSaveIndicatorProps { saveStatus, showRestorePrompt, draftTimestamp, onRestore, onDiscard, onDismiss? }` | Shows save status badge and draft restore banner for auto-saved forms. |
| `FormError` | `components/FormError.tsx` | `FormErrorProps { message: string \| null }` | Inline field-level validation error message. |
| `FormField` | `components/FormField.tsx` | `FormFieldProps { label, htmlFor?, required?, error?, helpText?, children, className? }` | Reusable form field wrapper with label, error, and help text. |
| `TagInput` | `components/TagInput.tsx` | `TagInputProps { tags, onAdd, onRemove, placeholder?, maxTags? }` | Multi-tag text input with add/remove support. |
| `StudentPicker` | `components/StudentPicker.tsx` | `StudentPickerProps { value?, onChange, cohortId?, multi?, placeholder? }` | Searchable student selection dropdown. |
| `EmailSettingsPanel` | `components/EmailSettingsPanel.tsx` | `EmailSettingsPanelProps { compact? }` | Email notification preferences management panel. |

### Data Display

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `EmptyState` | `components/EmptyState.tsx` | `EmptyStateProps { icon?, title, message?, actionLabel?, actionHref?, onAction? }` | Reusable empty-state placeholder with optional call-to-action. |
| `ExportDropdown` | `components/ExportDropdown.tsx` | `ExportDropdownProps { config: ExportConfig; disabled? }` | Dropdown menu offering Print, PDF, and Excel export options. |
| `HelpTooltip` | `components/HelpTooltip.tsx` | `HelpTooltipProps { text, className?, size? }` | Info-circle icon with hover tooltip. |
| `LoadingSkeleton` | `components/LoadingSkeleton.tsx` | _(none)_ | Generic loading skeleton placeholder. |
| `LoadingSpinner` | `components/LoadingSpinner.tsx` | _(none)_ | Generic spinning loader indicator. |
| `PrintButton` | `components/PrintButton.tsx` | `PrintButtonProps { onClick, label?, size?, className? }` | Button that triggers a print action. |
| `QRCodeDisplay` | `components/QRCodeDisplay.tsx` | `QRCodeDisplayProps { value, size?, label? }` | Renders a QR code for check-in tokens and shareable links. |
| `ShareLink` | `components/ShareLink.tsx` | `ShareLinkProps { url, label? }` | Copy-to-clipboard shareable link component. |
| `StatCard` | `components/reports/StatCard.tsx` | `StatCardProps { label, value, trend?, icon?, color? }` | Metric stat card with optional trend indicator and icon. |
| `ReportCard` | `components/reports/ReportCard.tsx` | `ReportCardProps { title, children, className? }` | Card wrapper for report sections. |
| `CohortFilter` | `components/reports/CohortFilter.tsx` | `CohortFilterProps { value, onChange, className? }` | Cohort selection dropdown filter for reports. |
| `DateRangeFilter` | `components/reports/DateRangeFilter.tsx` | `DateRangeFilterProps { startDate, endDate, onChange, presets? }` | Date range picker with preset options for report filtering. |

### Timer

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `GlobalTimerBanner` | `components/GlobalTimerBanner.tsx` | _(none)_ | Persistent global timer banner shown across all pages during active lab rotations. Realtime-subscribed to `lab_timer_state` (anon RLS) for near-instant "timer started elsewhere" discovery, on top of an adaptive poll. |
| `InlineTimerWidget` | `components/InlineTimerWidget.tsx` | `InlineTimerWidgetProps { labDayId, onOpenFullTimer, paused? }` | Compact inline timer widget embedded in lab day pages. |
| `LabTimer` | `components/LabTimer.tsx` | `LabTimerProps { labDayId, numRotations, rotationMinutes, onClose, isController? }` | Full-screen lab rotation timer (controller + station-ready view). Server-authoritative (`lab_timer_state`: `started_at` + `duration_seconds`, client interpolates locally); realtime-subscribed (2026-07) in addition to polling, and its progress bar/footer read the live `duration_seconds` rather than the static `rotationMinutes` prop so a mid-session duration change displays correctly. |
| `TimerBanner` | `components/TimerBanner.tsx` | `TimerBannerProps { labDayId, stationId?, userEmail?, userName?, numRotations? }` | Slim persistent bottom banner showing timer countdown on `/labs/grade/station/[id]`; own realtime subscription + discovery poll (GlobalTimerBanner is deliberately hidden on this route). |
| `NremtTimer` | `components/NremtTimer.tsx` | `NremtTimerProps { stationName, instructionsRead, stickyBottom?, onPhaseChange? }` | NREMT psychomotor-skill countdown (forwardRef, exposes `start()`/`isRunning`/`timeLimitMinutes`). Duration and prep/eval phases are sourced from `lib/nremt-instructions.ts` (`findInstructionEntry`) — the single source of truth also used by `NremtCandidateInstructions` — falling back to a local time-limit map only for names that don't resolve there. `isDualStation()` is still exported but is unrelated to this component's own phase logic; it's used by the grading page for a separate "2+ skill sheets at one station" check. |

### Dashboard

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `AnnouncementBanner` | `components/dashboard/AnnouncementBanner.tsx` | _(none)_ | System-wide announcement banner fetched from system config. |
| `CustomizeModal` | `components/dashboard/CustomizeModal.tsx` | `CustomizeModalProps { isOpen, onClose, widgets, quickLinks, onSave, role }` | Modal for customizing dashboard widget layout and quick link selection. |
| `HomeStatBar` | `components/dashboard/HomeStatBar.tsx` | `{ isAdmin, canLogSiteVisit }` | One-row home stat bar (labs this week, active students, open spots, needs attention, open feedback, days to next cert day); each stat links; Pick stats saved to `dashboard_layouts.layout.stat_bar_stats`; large Log Site Visit button. |
| `HomeCalendarBand` | `components/home/HomeCalendarBand.tsx` | `{ userName, defaultMine, canViewAs, todaySlot?, sectionsSlot? }` | Home calendar: `todaySlot` (TodayBand tile) + This week tile (1fr day columns) on row 1, Month tile (3fr) beside `sectionsSlot` (compact SectionTiles, 2fr) on row 2, month rolls cert course days up to one chip with an inline Sign up tag; reads /api/calendar/unified + /api/scheduling/lvfr-platoons; per-tile Mine / Everyone / Labs only filters saved to `dashboard_layouts.layout.calendar_band` (`week_filter`, `month_filter`); phone agenda list. |
| `TodayBand` | `components/home/TodayBand.tsx` | none | Home Today strip: today's lab days from /api/lab-management/my-labs, station tiles with Grade, open stations dashed, Who's coming, Still open, Ask for help. Read-only; Start Timer links to the lab day page. |
| _Archived 2026-10-22 (TRIM 6/7a-12)_ | `archive/components/dashboard/` | | `DraggableWidgetGrid`, `ResizableWidget`, `WidgetCard`, `CustomizeModal` and all Dashboard Widgets below moved to archive/ when the home Your Dashboard block was removed. See `archive/README.md`. |

#### Dashboard Widgets

| Widget | File | Description |
|--------|------|-------------|
| `AtRiskStudentsWidget` | `components/dashboard/widgets/AtRiskStudentsWidget.tsx` | Students with 2+ absences or 3+ consecutive missed labs. |
| `CertExpiryWidget` | `components/dashboard/widgets/CertExpiryWidget.tsx` | Certifications expiring within 90 days. |
| `MyLabsWidget` | `components/dashboard/widgets/MyLabsWidget.tsx` | Upcoming labs where the current user is assigned as instructor. |
| `MyTasksWidget` | `components/dashboard/widgets/MyTasksWidget.tsx` | Tasks assigned to the current user with quick mark-complete. |
| `NeedsAttentionWidget` | `components/dashboard/widgets/NeedsAttentionWidget.tsx` | Alerts for items requiring admin/lead action. |
| `NotificationsWidget` | `components/dashboard/widgets/NotificationsWidget.tsx` | Recent unread notifications. |
| `OnboardingWidget` | `components/dashboard/widgets/OnboardingWidget.tsx` | Onboarding progress tracker (conditional on active assignment). |
| `OpenStationsWidget` | `components/dashboard/widgets/OpenStationsWidget.tsx` | Lab stations that still need instructors assigned. |
| `OverdueTasksWidget` | `components/dashboard/widgets/OverdueTasksWidget.tsx` | Tasks past their due date. |
| `OverviewStatsWidget` | `components/dashboard/widgets/OverviewStatsWidget.tsx` | Summary counts for students, labs, and feedback. |
| `QuickLinksWidget` | `components/dashboard/widgets/QuickLinksWidget.tsx` | Customizable shortcut links to common pages. Also exports `QUICK_LINK_DEFINITIONS`. |
| `QuickStatsWidget` | `components/dashboard/widgets/QuickStatsWidget.tsx` | Key metrics at a glance: students, labs, tasks, completion rate. |
| `RecentActivityWidget` | `components/dashboard/widgets/RecentActivityWidget.tsx` | Latest system activity and audit log entries. |
| `RecentFeedbackWidget` | `components/dashboard/widgets/RecentFeedbackWidget.tsx` | Latest bug reports and feature requests. |

**Widget configuration** is managed via the barrel export at `components/dashboard/widgets/index.ts`, which exports `WIDGET_DEFINITIONS`, `WIDGET_WHITELIST`, `QUICK_LINK_WHITELIST`, `ROLE_DEFAULTS`, `getWidgetWhitelist()`, `filterWidgetsByRole()`, and the `WidgetId` type.

### Grading

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `GradingHeader` | `components/grading/GradingHeader.tsx` | `GradingHeaderProps { labDay, station?, onBack }` | Header bar for the grading interface showing lab/station context. |
| `ScenarioGrading` | `components/grading/ScenarioGrading.tsx` | `ScenarioGradingProps { scenarioId, studentIds, labDayId, stationId, onSave }` | Full scenario grading form with criteria ratings and feedback. |
| `EvaluationCriteria` | `components/grading/EvaluationCriteria.tsx` | `EvaluationCriteriaProps { criteria, ratings, onChange, readOnly? }` | Renders evaluation criteria with rating selectors. |
| `StudentSelection` | `components/grading/StudentSelection.tsx` | `StudentSelectionProps { students, selectedIds, onChange, mode? }` | Student multi-select for grading sessions. |
| `FlaggingPanel` | `components/grading/FlaggingPanel.tsx` | `FlaggingPanelProps { studentId, labDayId, existingFlags?, onSave }` | Panel for flagging student performance concerns. |

**Shared types** are in `components/grading/types.ts`: `Student`, `LabGroup`, `ScenarioPhase`, `Station`, `CriteriaRating`, plus constants `EVALUATION_CRITERIA`, `SKILLS_EVALUATION_CRITERIA`, `RATING_COLORS`, `RATING_LABELS`.

### Case Studies

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `AchievementCelebration` | `components/cases/AchievementCelebration.tsx` | `AchievementCelebrationProps { achievement, onDismiss }` | Animated celebration overlay when a student earns an achievement. |
| `BadgeShowcase` | `components/cases/BadgeShowcase.tsx` | `BadgeShowcaseProps { studentId }` | Displays earned achievement badges for a student. |
| `CaseEditor` | `components/cases/CaseEditor.tsx` | `CaseEditorProps { existingCase?, mode }` | Full case study editor for creating and editing clinical cases. |
| `Leaderboard` | `components/cases/Leaderboard.tsx` | `LeaderboardProps { cohortId?, limit? }` | Student leaderboard ranked by case study performance. |

### Calendar & Scheduling

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `CalendarAvailabilityDot` | `components/CalendarAvailabilityDot.tsx` | `{ status: 'free'\|'partial'\|'busy'\|'disconnected'; events?; size? }` | Color-coded dot indicating Google Calendar availability with tooltip. |
| `FixTimezonesCard` | `components/FixTimezonesCard.tsx` | none | Admin Calendar sync card: Check (dry run) then Fix, re-tags future Google events from Arizona to Pacific time; per-source_type counts. |
| `LabCalendarPanel` | `components/LabCalendarPanel.tsx` | `LabCalendarPanelProps { cohortId?, onDateSelect?, selectedDate? }` | Calendar panel for lab day scheduling with date selection. |
| `LabDayTemplateSelector` | `components/LabDayTemplateSelector.tsx` | `LabDayTemplateSelectorProps { onSelect, selectedId?, programId? }` | Template picker for creating new lab days from saved templates. |

### Scheduler (Scheduling Polls)

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `Scheduler` | `components/scheduler/index.tsx` | `SchedulerProps { mode, pollData?, onComplete? }` | Main scheduler component; routes between create, admin, and participant views. |
| `SchedulerAdmin` | `components/scheduler/SchedulerAdmin.tsx` | `SchedulerAdminProps { pollData, onComplete }` | Admin view for managing scheduling poll results. |
| `SchedulerCalendar` | `components/scheduler/SchedulerCalendar.tsx` | `SchedulerCalendarProps { dates, timeSlots, responses, onCellClick? }` | Calendar grid for scheduling poll responses. |
| `SchedulerCreate` | `components/scheduler/SchedulerCreate.tsx` | `SchedulerCreateProps { pollData?, onComplete }` | Form for creating a new scheduling poll. |
| `SchedulerParticipant` | `components/scheduler/SchedulerParticipant.tsx` | `SchedulerParticipantProps { pollData, onComplete }` | Participant view for submitting scheduling poll availability. |

**Shared types** are in `components/scheduler/types.ts`: `SchedulerProps`, `DateInfo`, `PollConfig`, `StudentData`, `RespondentRole`, `MeetingForm`, `MeetingResult`, `EmailForm`, `EmailResult`, `BestTimeSlot`.
**Utilities** are in `components/scheduler/utils.ts`: `agencies`, `respondentRoles`, `generateTimeSlots`, `generateDates`, `getCellColor`, `getRoleConfig`, `getAvailability`.

### Clinical

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `CloseoutSection` | `components/clinical/CloseoutSection.tsx` | `CloseoutSectionProps { internshipId, studentId, canEdit }` | Internship closeout management with surveys and verification. |
| `CloseoutSurveyModal` | `components/clinical/CloseoutSurveyModal.tsx` | `CloseoutSurveyModalProps { isOpen, onClose, internshipId, surveyType }` | Modal for completing closeout surveys. |
| `EmploymentVerificationModal` | `components/clinical/EmploymentVerificationModal.tsx` | `EmploymentVerificationModalProps { isOpen, onClose, internshipId }` | Modal for verifying student employment at clinical sites. |
| `PreceptorEvalModal` | `components/clinical/PreceptorEvalModal.tsx` | `PreceptorEvalModalProps { isOpen, onClose, preceptorId, internshipId }` | Modal for evaluating clinical preceptors. |
| `PreceptorsSection` | `components/clinical/PreceptorsSection.tsx` | `PreceptorsSectionProps { internshipId, canEdit }` | Preceptor list and management section within internship pages. |
| `SummativeEvaluationsSection` | `components/clinical/SummativeEvaluationsSection.tsx` | `SummativeEvaluationsSectionProps { internshipId, studentId }` | Displays summative evaluations for an internship. |

### Lab Day Detail

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `ChecklistSection` | `components/lab-day/ChecklistSection.tsx` | `ChecklistSectionProps { labDayId, items?, onUpdate }` | Editable checklist for lab day preparation tasks. |
| `CostsSection` | `components/lab-day/CostsSection.tsx` | `CostsSectionProps { labDayId, items?, onUpdate }` | Lab day cost tracking with categorized line items. |
| `DebriefSection` | `components/lab-day/DebriefSection.tsx` | `DebriefSectionProps { labDayId, notes?, onSave }` | Post-lab debrief notes section. |
| `EquipmentSection` | `components/lab-day/EquipmentSection.tsx` | `EquipmentSectionProps { labDayId, items?, onUpdate }` | Equipment inventory and tracking for lab days. |
| `StationCards` | `components/lab-day/StationCards.tsx` | `StationCardsProps { stations, labDayId, onEdit?, onDelete? }` | Card grid displaying lab stations with type badges and instructor assignments. |
| `StudentRatingsSection` | `components/lab-day/StudentRatingsSection.tsx` | `StudentRatingsSectionProps { labDayId, students?, onRate }` | Student performance rating section for lab days. |

**Shared types** are in `components/lab-day/types.ts`: `LabDay`, `Station`, `Scenario`, `SkillDocument`, `Skill`, `Instructor`, `LabDayRole`, `Student`, `ScenarioParticipation`, `ChecklistItem`, `StudentRating`, `EquipmentItem`, `CostItem`, plus constants `COST_CATEGORIES`, `STATION_TYPES`, `STATION_TYPE_COLORS`, `STATION_TYPE_BADGES`.

### Attendance

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `AttendanceSection` | `components/AttendanceSection.tsx` | `AttendanceSectionProps { labDayId: string; cohortId: string }` | Full attendance management UI with status buttons, bulk actions, and notes. |
| `AttendanceAlertBanner` | `components/AttendanceAlertBanner.tsx` | `{ studentId: string }` | Shows attendance risk alerts for individual students. |
| `FieldTripAttendance` | `components/FieldTripAttendance.tsx` | `FieldTripAttendanceProps { cohortId, students }` | Field trip creation and attendance tracking. |

### Learning Styles

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `LearningPlanBanner` | `components/LearningPlanBanner.tsx` | `{ studentId: string }` | Banner prompting students to complete their learning plan. |
| `LearningStyleBadge` | `components/LearningStyleBadge.tsx` | `LearningStyleBadgeProps { style, size? }` | Badge displaying a student's learning style. Also exports `getLearningStyleConfig`. |
| `LearningStyleDistribution` | `components/LearningStyleDistribution.tsx` | `LearningStyleDistributionProps { data, cohortId? }` | Chart/visualization of learning style distribution across a cohort. |

### Scenarios

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `ScenarioDifficultyRecommendation` | `components/ScenarioDifficultyRecommendation.tsx` | `{ scenarioId, currentDifficulty?, onAccept? }` | AI-based difficulty recommendation for scenarios using historical data. |
| `ScenarioVersionHistory` | `components/ScenarioVersionHistory.tsx` | `{ scenarioId, currentVersion? }` | Version history panel with diff view for scenario changes. |

### Modals & Overlays

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `WelcomeModal` | `components/WelcomeModal.tsx` | `WelcomeModalProps { userName, role, onStartTour, onSkip }` | Welcome modal shown to first-time users with option to start onboarding tour. |
| `WhatsNewModal` | `components/WhatsNewModal.tsx` | `WhatsNewModalProps { forceShow?, onClose }` | Changelog modal showing recent feature updates. |
| `WhatsNewWrapper` | `components/WhatsNewWrapper.tsx` | _(none)_ | Wrapper that auto-shows `WhatsNewModal` when new updates are available. |
| `TemplateDiffModal` | `components/TemplateDiffModal.tsx` | `TemplateDiffModalProps { isOpen, onClose, oldTemplate, newTemplate }` | Modal showing side-by-side differences between template versions. |
| `BulkPhotoUpload` | `components/BulkPhotoUpload.tsx` | `BulkPhotoUploadProps { students, onComplete, onClose }` | Drag-and-drop bulk photo upload with automatic filename-to-student matching. |

### Error Handling

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `ErrorBoundary` | `components/ErrorBoundary.tsx` | `ErrorBoundaryProps { children, fallback?, onError?, featureName? }` | React class-component error boundary with retry and error reporting. |
| `ErrorBoundary` (UI) | `components/ui/ErrorBoundary.tsx` | `ErrorBoundaryProps { children, fallback?, featureName? }` | Lightweight error boundary. Also exports `ErrorFallback` and `PageErrorFallback`. |

### Notifications & Feedback

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `NotificationBell` | `components/NotificationBell.tsx` | _(none)_ | Notification bell icon with unread count badge and dropdown list. |
| `Toast` / `ToastProvider` | `components/Toast.tsx` | _(provider: `{ children }`)_ | Toast notification system. Exports `useToast` hook and `ToastProvider` context provider. |
| `FloatingDock` | `components/FloatingDock.tsx` | `children` | Sole owner of the persistent bottom-right overlay corner (Quick Actions FAB, Role Preview, Feedback stack in flow). Exposes a page slot (`#floating-dock-page-slot`, `DOCK_PAGE_SLOT_ID`) that pages may fill via portal (filled via `DockPortal`; used by page toasts and the student case "View Vitals" button). Add new persistent floating controls as children here, never with their own `fixed bottom-*/right-*`. |
| `DockPortal` | `components/DockPortal.tsx` | `children` | Portals children into FloatingDock's page slot so toasts / persistent page buttons stack beside the dock instead of overlapping it. Use instead of `fixed bottom-* right-*`. (2026-10-06) |
| `FeedbackButton` | `components/FeedbackButton.tsx` | _(none)_ | Floating feedback button with modal form for bugs, feature requests, scenario content, and general feedback (a Scenario report captures the scenario open on screen via `lib/feedback-context.ts`). |

### Onboarding

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `OnboardingTour` | `components/OnboardingTour.tsx` | `OnboardingTourProps { steps, onComplete, onSkip }` | Step-by-step guided tour overlay with spotlight highlighting. |
| `OnboardingTourWrapper` | `components/OnboardingTourWrapper.tsx` | _(none)_ | Wrapper that conditionally renders `OnboardingTour` based on user state. |

### Offline & PWA

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `OfflineBanner` | `components/OfflineBanner.tsx` | _(none)_ | Banner displayed when the app detects the user is offline. |
| `OfflineProvider` | `components/OfflineProvider.tsx` | `OfflineProviderProps { children }` | Context provider for offline detection state. Also exports `useOffline` hook. |
| `ServiceWorkerRegistration` | `components/ServiceWorkerRegistration.tsx` | _(none)_ | Registers the service worker for PWA functionality. |

### Role Preview

| Component | File | Props | Description |
|-----------|------|-------|-------------|

### Security

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `TwoFactorPanel` | `components/TwoFactorPanel.tsx` | _(none)_ | Two-factor authentication setup and management panel (TOTP-based). |

### Miscellaneous

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `ActivityTracker` | `components/ActivityTracker.tsx` | _(none)_ | Invisible component that tracks user page navigation activity via API. |
| `AppBanner` | `components/AppBanner.tsx` | _(none)_ | Mobile-only banner prompting users to use the native app. |
| `BLSPlatinumChecklist` | `components/BLSPlatinumChecklist.tsx` | `BLSPlatinumChecklistProps { labDayId, currentStationId?, selectedSkillIds, onToggleSkill?, readOnly? }` | BLS/Platinum skills checklist for lab station skill tracking. |
| `CapacityWarning` | `components/CapacityWarning.tsx` | `CapacityWarningProps { siteId, source?, date?, studentCount?, userRole?, onOverride?, className? }` | Clinical site capacity check with admin override option. |
| `KeyboardShortcutsHelp` | `components/KeyboardShortcutsHelp.tsx` | `KeyboardShortcutsHelpProps { shortcuts, isOpen, onClose }` | Modal displaying registered keyboard shortcuts. |
| `SiteVisitAlerts` | `components/SiteVisitAlerts.tsx` | `SiteVisitAlertsProps { userId?, role? }` | Clinical site visit alert notification panel. |
| `SkillSheetPanel` | `components/SkillSheetPanel.tsx` | `SkillSheetPanelProps { sheetId, studentId?, readOnly? }` | Skill sheet viewer and management panel. |
| `StudentCommunications` | `components/StudentCommunications.tsx` | `StudentCommunicationsProps { studentId, studentName }` | Communication log and message composer for students. |
| `SwapInterestPanel` | `components/SwapInterestPanel.tsx` | `SwapInterestPanelProps { shiftId, currentUserId }` | Shift swap interest management panel. |
| `TaskKanban` | `components/TaskKanban.tsx` | `TaskKanbanProps { tasks, onStatusChange, onEdit }` | Kanban board for task management with drag-and-drop columns. |
| `TemplateGuideSection` | `components/TemplateGuideSection.tsx` | `TemplateGuideSectionProps { metadata: StationMetadata }` | Template guide/instructions display section. Also exports `StationMetadata` type. |
| `ThemeToggle` | `components/ThemeToggle.tsx` | _(none)_ | Dark/light mode toggle button using next-themes. |
| `QueryProvider` | `components/QueryProvider.tsx` | `{ children }` | React Query `QueryClientProvider` wrapper. |
| `ButtonLoading` | `components/ButtonLoading.tsx` | _(re-export)_ | Re-exports `ButtonLoading` from `components/ui/ButtonLoading`. |

### UI Primitives (`components/ui/`)

| Component | File | Props | Description |
|-----------|------|-------|-------------|
| `ButtonLoading` | `components/ui/ButtonLoading.tsx` | `ButtonLoadingProps extends ButtonHTMLAttributes { loading?, loadingText?, variant?, size? }` | Button with built-in loading spinner and disabled state. |
| `ButtonSpinner` | `components/ui/ButtonSpinner.tsx` | `ButtonSpinnerProps { className? }` | Inline spinner for use inside buttons. |
| `ContentLoader` | `components/ui/ContentLoader.tsx` | `ContentLoaderProps { lines?, className? }` | Animated content skeleton loader. Also exports `SkeletonCard`, `SkeletonTableRow`, `SkeletonTable`, `SkeletonForm`, `SkeletonText`, `SkeletonStats`. |
| `ErrorBoundary` | `components/ui/ErrorBoundary.tsx` | `ErrorBoundaryProps { children, fallback?, featureName? }` | Class-component error boundary. Also exports `ErrorFallback`, `PageErrorFallback`. |
| `LoadingSpinner` | `components/ui/LoadingSpinner.tsx` | `LoadingSpinnerProps { size?, className?, label? }` | Configurable spinning loader with optional label. |
| `PageLoader` | `components/ui/PageLoader.tsx` | `PageLoaderProps { message?, fullScreen? }` | Full-page loading indicator with optional message. |

**Barrel export** at `components/ui/index.ts` re-exports all UI primitives.

---

## Custom Hooks

| Hook | File | Signature | Description |
|------|------|-----------|-------------|
| `useAutoSave` | `hooks/useAutoSave.ts` | `useAutoSave<T>({ key, data, debounceMs?, enabled? }): UseAutoSaveReturn` | Auto-saves form data to localStorage with debouncing. Returns `saveStatus`, `showRestorePrompt`, `draftTimestamp`, `onRestore`, `onDiscard`, `onDismiss`. |
| `useCalendarAvailability` | `hooks/useCalendarAvailability.ts` | `useCalendarAvailability(date: string, emails: string[])` | Fetches Google Calendar free/busy status for given date and instructor emails. Returns availability map. |
| `useCohorts` | `hooks/useCohorts.ts` | `useCohorts(options?: UseCohortOptions): { cohorts, loading, error }` | Fetches cohorts from API with optional `programId` filter. |
| `useCurrentUser` | `hooks/useCurrentUser.ts` | `useCurrentUser(options?: { enabled? }): { user, loading, error }` | Fetches the current user's profile from `/api/me`. |
| `useEffectiveRole` | `hooks/useEffectiveRole.ts` | `useEffectiveRole(realRole: Role \| string \| null): Role \| string \| null` | Returns the real role (role preview removed 2026-10-22; View as is the only impersonation). Kept so existing callers still work. |
| `useKeyboardShortcuts` | `hooks/useKeyboardShortcuts.ts` | `useKeyboardShortcuts(shortcuts: KeyboardShortcut[], enabled?: boolean): void` | Registers global keyboard shortcuts with key combo matching. |
| `useLabDays` | `hooks/useLabDays.ts` | `useLabDays(options?: UseLabDaysOptions): { labDays, loading, error, refetch }` | Fetches lab days with filtering by cohort, date range, and status. |
| `useLocations` | `hooks/useLocations.ts` | `useLocations(options?: { type?, enabled? }): { locations, loading, error }` | Fetches location data with optional type filter. |
| `useNotifications` | `hooks/useNotifications.ts` | `useNotifications(options?: { enabled? }): { notifications, unreadCount, markRead, markAllRead, loading }` | Fetches and manages user notifications with mark-read actions. |
| `usePrograms` | `hooks/usePrograms.ts` | `usePrograms(options?: { enabled? }): { programs, loading, error }` | Fetches academic programs list. |
| `useScenarios` | `hooks/useScenarios.ts` | `useScenarios(options?: UseScenariosOptions): { scenarios, loading, error, refetch }` | Fetches scenarios with optional filters (program, difficulty, search). |
| `useSkillSheets` | `hooks/useSkillSheets.ts` | `useSkillSheets(options?: UseSkillSheetsOptions): { skillSheets, loading, error }` | Fetches skill sheets with program counts and optional filtering. |
| `useStudents` | `hooks/useStudents.ts` | `useStudents(options?: UseStudentsOptions): { students, loading, error, refetch }` | Fetches students with cohort and search filters. |
| `useTimerAudio` | `hooks/useTimerAudio.ts` | `useTimerAudio(settings?: Partial<TimerAudioSettings>): { play, stop, isPlaying }` | Timer audio playback management. Also exports `loadTimerAudioSettings`, `saveTimerAudioSettings`, `TimerAudioSettings`, `DEFAULT_TIMER_AUDIO_SETTINGS`. |
| `useVisibilityPolling` | `hooks/useVisibilityPolling.ts` | `useVisibilityPolling(callback: () => void, intervalMs: number, enabled?: boolean): void` | Polls a callback at a set interval, pausing when the browser tab is hidden. |

---

## Shared Utilities (`lib/`)

### Authentication & Authorization

| File | Exports | Description |
|------|---------|-------------|
| `lib/auth.ts` | `authOptions` | NextAuth.js configuration with Google OAuth provider restricted to @pmi.edu. |
| `lib/auth-helpers.ts` | `LabUser`, `findOrCreateLabUser`, `getUserRole`, `isAdmin`, `isInstructor`, `isApproved` | Server-side helpers for user lookup, creation, and role checks. |
| `lib/api-auth.ts` | `AuthUser`, `AuthResult`, `requireAuth` | Server-side API route authentication middleware. |
| `lib/permissions.ts` | `Role`, `ROLE_LEVELS`, `ROLE_LABELS`, `ROLE_COLORS`, `hasMinRole`, `canAccessAdmin`, `canManageUsers`, `canAssignRole`, `canModifyUser`, `canDeleteUsers`, `canDeleteScenarios`, `canCreateScenarios`, `canCreateLabDays`, `canManageCohorts`, `canManageStudentRoster`, `canViewAllCertifications`, `canManageGuestAccess`, `canManageContent`, `canAccessSystemSettings`, `canAccessClinical`, `canEditClinical`, `canViewPreceptors`, `isSuperadmin`, `isProtectedSuperadmin`, `getAssignableRoles`, `isStudent`, `canAccessStudentPortal`, `isPendingRole`, `canAccessApp`, `canAccessScheduling`, `canViewLabSchedule`, `canModifyLabSchedule`, `canAccessAffiliations`, `canEditAffiliations`, `getRoleBadgeClasses`, `getRoleLabel`, `sanitizeStudentForRole`, `sanitizeStudentsForRole`, `DataPermissionType`, `canAccessData` | Comprehensive role-based permission system with role hierarchy, data sanitization, and endorsement support. |
| `lib/totp.ts` | `generateTOTPSecret`, `verifyTOTP`, `getCurrentTOTPCode`, `generateBackupCodes`, `verifyAndConsumeBackupCode`, `buildOTPAuthURI` | TOTP-based two-factor authentication utilities. |
| `lib/rate-limit.ts` | `rateLimit` | In-memory rate limiter for API routes. |

### Data Fetching & API

| File | Exports | Description |
|------|---------|-------------|
| `lib/api-client.ts` | `ApiFetchOptions`, `ApiError`, `apiFetch` | Client-side API fetch wrapper with error handling and type safety. |
| `lib/fetch-utils.ts` | `ApiError`, `apiFetch`, `isHttpError`, `isAuthError` | Fetch utilities with HTTP error classification. |
| `lib/supabase.ts` | `getSupabase`, `getSupabaseAdmin`, `supabase` | Supabase client initialization (browser, server, and admin clients). |

### Notifications & Email

| File | Exports | Description |
|------|---------|-------------|
| `lib/notifications.ts` | `NotificationType`, `NotificationCategory`, `createNotification`, `createBulkNotifications`, `notifyInstructorAssigned`, `notifyAdminsNewFeedback`, `notifyFeedbackResolved`, `notifyLabReminder`, `notifyTaskAssigned`, `notifyTaskCompleted`, `notifyTaskComment`, `notifyRoleApproved`, `notifyAdminsNewPendingUser`, `getEligibleShiftRecipients`, `insertDefaultNotificationPreferences`, `updatePreferencesForRoleChange` | In-app notification creation and routing system with category mapping. |
| `lib/email.ts` | `EmailTemplate`, `sendEmail`, `sendTaskAssignedEmail`, `sendTaskCompletedEmail`, `sendShiftAvailableEmail`, `sendShiftConfirmedEmail`, `sendLabAssignedEmail`, `sendLabReminderEmail` | Email sending via Resend API with pre-built transactional templates. |
| `lib/email-templates.ts` | `EMAIL_COLORS`, `emailButton`, `emailContentBox`, `emailHeading`, `emailParagraph`, `emailDetail`, `wrapInEmailTemplate`, `notificationEmailTemplate`, `taskTemplates`, `schedulingTemplates`, `labTemplates`, `clinicalTemplates` | HTML email template builder functions organized by feature domain. |
| `lib/webhooks.ts` | `WEBHOOK_EVENTS`, `WebhookEvent`, `WEBHOOK_EVENT_GROUPS`, `WebhookRecord`, `generateSignature`, `sendWebhookRequest`, `triggerWebhook`, `SAMPLE_PAYLOADS` | Outbound webhook system with HMAC signing and event categorization. |

### Calendar & Scheduling

| File | Exports | Description |
|------|---------|-------------|
| `lib/google-calendar.ts` | `getAccessTokenForUser`, `shouldSyncForUser`, `createGoogleEvent`, `updateGoogleEvent`, `deleteGoogleEvent`, `storeEventMapping`, `getEventMapping`, `deleteEventMapping`, `syncLabStationAssignment`, `removeLabStationAssignment`, `syncLabDayRole`, `removeLabDayRole`, `updateLabDayEvents`, `deleteLabDayEvents`, `syncShiftSignup`, `removeShiftSignup`, `cancelShiftEvents`, `updateCoverageTag`, `syncSiteVisit`, `updateSiteVisit`, `removeSiteVisit` | Full two-way Google Calendar sync for lab assignments, shifts, and site visits. |
| `lib/calendar-availability.ts` | `refreshAccessToken`, `checkInstructorAvailability` | Google Calendar free/busy API integration for instructor availability checks. |
| `lib/ics-export.ts` | `CalendarEvent`, `generateICS`, `downloadICS`, `parseLocalDate` | ICS file generation and download for calendar export. |

### Audit & Tracking

| File | Exports | Description |
|------|---------|-------------|
| `lib/audit.ts` | `AuditAction`, `AuditResourceType`, `AuditUser`, `AuditLogEntry`, `logAuditEvent`, `logStudentAccess`, `logStudentListAccess`, `logAssessmentAccess`, `logStudentCreate`, `logStudentUpdate`, `logStudentDelete`, `logDataExport`, `logAccessDenied`, `logUserLogin`, `logGuestAccess`, `getAuditLogs` | Comprehensive audit logging for FERPA compliance with specialized student data access logging. |
| `lib/session-tracker.ts` | `SessionRecord`, `parseUserAgent`, `getDeviceIcon`, `trackSession` | User session tracking with device/browser detection. |

### Case Studies

| File | Exports | Description |
|------|---------|-------------|
| `lib/achievements.ts` | `AchievementDefinition`, `ACHIEVEMENTS`, `getAchievementDefinition`, `checkAchievements` | Achievement/badge definitions and unlock logic for the case study gamification system. |
| `lib/case-session-realtime.ts` | `broadcastSessionUpdate` | Real-time session update broadcasting for collaborative case sessions. |
| `lib/case-validation.ts` | `ValidationError`, `validateCaseJson` | JSON schema validation for case study data structures. |

### Export & Print

| File | Exports | Description |
|------|---------|-------------|
| `lib/export-utils.ts` | `ExportColumn`, `ExportConfig`, `exportToExcel`, `exportToPDF`, `printRoster` | Excel (XLSX) and PDF export generators plus print-formatted roster output. |
| `lib/print-utils.ts` | `openPrintWindow`, `formatPrintDate`, `printHeader`, `printFooter`, `escapeHtml` | Print window helpers with header/footer templates and HTML escaping. |

### Endorsements & Certifications

| File | Exports | Description |
|------|---------|-------------|
| `lib/endorsements.ts` | `EndorsementType`, `Endorsement`, `ENDORSEMENT_LABELS`, `ENDORSEMENT_BADGES`, `getEndorsementAbbrev`, `hasEndorsement`, `isDirector`, `getUserEndorsements`, `getUserEndorsementsByEmail`, `canDirectorSignOff`, `grantEndorsement`, `revokeEndorsement` | Instructor endorsement management (ACLS, PALS, NRP, etc.) with grant/revoke operations. |

### Configuration & Constants

| File | Exports | Description |
|------|---------|-------------|
| `lib/config.ts` | `SystemConfigRow`, `getConfig`, `getConfigsByCategory`, `isFeatureEnabled`, `getAllConfigs`, `setConfig` | System configuration management backed by the `system_config` database table. |
| `lib/constants.ts` | `SKIN_OPTIONS` | Shared application constants. |
| `lib/version.ts` | `APP_VERSION`, `VERSION_DATE`, `VersionEntry`, `WHATS_NEW_ITEMS` | Application version tracking and changelog entries for the What's New modal. |

### Validation & Utilities

| File | Exports | Description |
|------|---------|-------------|
| `lib/validation.ts` | `validateEmail`, `validatePhone`, `validateRequired`, `validateDateRange`, `validateMinLength`, `validateMaxLength`, `validators`, `validateForm`, `isFormValid` | Form validation utilities with composable validator functions. |
| `lib/utils.ts` | `cn`, `formatDate`, `formatShortDate`, `capitalize`, `truncate`, `sleep`, `generateId`, `parseDateSafe`, `toDateStr`, `addWeeksToDate`, `formatDateSafe`, `formatTime`, `formatTimeAgo` | General-purpose utility functions including `cn` (clsx + tailwind-merge), date formatting, and ID generation. |

---

## Key Patterns

- **Client components with `useEffect` data fetching**: Pages are `'use client'` components that fetch data on mount via custom hooks or direct `fetch` calls.
- **Supabase direct queries**: No ORM; all database access uses the Supabase JS client with `.select()`, `.insert()`, `.update()`, `.delete()`.
- **PostgREST FK hints**: When tables have multiple foreign key paths, queries use explicit FK constraint names (e.g., `cohort:cohorts!students_cohort_id_fkey(...)`) to avoid PGRST201 ambiguity errors.
- **Role-based access**: Permission checks use `lib/permissions.ts` with a role hierarchy (`superadmin > admin > lead_instructor > instructor > volunteer_instructor > program_director > student > guest > pending`).
- **Barrel exports**: Subdirectories use `index.ts` files for clean imports (e.g., `components/ui/index.ts`, `components/dashboard/widgets/index.ts`).
- **Shared type files**: Feature-specific types are colocated in `types.ts` files within component subdirectories (e.g., `components/grading/types.ts`, `components/lab-day/types.ts`).
- **Dark mode**: All components support dark mode via Tailwind `dark:` variants, toggled by `next-themes`.

## Layout

- `components/layout/RegionShell.tsx` — `RegionShell` / `RegionGrid` / `Region`: full-width, viewport-height multi-region page shell (2x2 on lg+, stacked below); each region scrolls internally. Used by `/labs/acls-hub`; PALS hub to adopt. (Last updated: 2026-10-01)

### CertBoard (2026-10-19)
`components/aha/CertBoard.tsx` — the ACLS Board, parameterised by `course` (`'acls' | 'pals'`). Rendered by `app/labs/acls-hub/board/page.tsx` and `app/labs/pals-hub/page.tsx`. Course config picks hub API, grading route, result labels/keys (ACLS `pass`/`fail`, PALS `PASS`/`NR`). Each lab section has a Coordinator link to `/labs/schedule/[id]/coordinator`.

### SelfAssessmentTodo (2026-10-20)

`components/student/SelfAssessmentTodo.tsx` - student dashboard To-do card; links to `/student/self-assessment` only while the cohort window is open, otherwise "Nothing due right now." Reads `SA_STORAGE.getMyStatus()`.

- `components/layout/AppChrome.tsx` (root-layout wrapper: signed-in, non-student, non-public routes only), `components/layout/SubNavLine.tsx` (the one line under the bar: section pages on a front page, path links deeper, 'Home' on Home) (TRIM 6/7b-1a, last updated 2026-10-21)
- `components/home/HomeTopBar.tsx` (now app-wide via AppChrome), `SectionTiles.tsx`, `sections.ts` — home top bar (brand, nine sections, utilities, Home breadcrumb line), section tiles (`compact` = 3 x 3 beside the Month, icon + name + one-line description) + `OperationsHubRow` (full-width, under Month + Sections, instructor+), and the shared section/role-visibility data (TRIM 6/7a-1). Section links point at today's hubs until 6/7b. (Last updated: 2026-10-21)
- `components/landing/SectionLanding.tsx` + `components/landing/landings.ts` (one section landing: title with page count, cards grouped by use, role-hidden cards; data for Schedule, Labs, Testing, Cohorts, Student view, Me, Reports, Admin; cards may carry `action: 'view-as-student'`; TRIM 6/7b-2a, last updated 2026-11-08)

- `components/nremt/RunTheDay.tsx` - NREMT hub "Run the day" tab (free stations, suggested next, Send/Undo, Testing now, completion table). Rules in `lib/nremt-run-the-day.ts`. Added 2026-11-24 (card 4225cd1c).
- `components/nremt/ProctorsPanel.tsx` - hub Proctors panel (now collapsed to "Proctors (N) - add or remove" once it has people; optional `extra` slot holds Clear all proctors) and the exported `PersonSearch` (the one small people search, reused by "Add someone..." on each station tile). Updated 2026-11-24 (card 4225cd1c).
- `components/lab-day/IndividualTestingGrid.tsx` takes two OPTIONAL props, hub only: `hubMenu` (the table cell menu: send / En route / mark In progress / undo / Evaluation results; writes are RunTheDay's own) and `refreshMs` (default 5000; the hub passes 15000). Polls skip while the browser tab is hidden. Absent props = unchanged on every other page. Updated 2026-11-24 (card 4225cd1c).

Last updated: 2026-12-14 (template check)

**`lib/year-guide.ts`** (2026-12-17, Set up a year 6/6, DRAFT) — Words and step states for the "How to set up a year" guide at the top of the Year tab in `YearGridPanel` (8 steps; Done / Needs you / To do read from live counts the panel hands in; anchors for Go there). Also `replacedWords()` for the One term tab's note. Pure; no reads or writes. Full instructions: `lib/year-guide-instructions.ts` is the ONE source (shown in the guide's foldable 'Full instructions'; `docs/HOW_TO_SET_UP_A_YEAR.md` is generated from it and a test fails if they differ). Tests: `tests/year-guide.test.ts`.

**`components/scheduling/PlausibleDateInput.tsx`** (2026-12-17, Set up a year 5/5, DRAFT) — Date box that keeps in-progress typing to itself. Props: `value`, `onCommit(v)`, `className`, `aria-label`. Calls onCommit only for a complete date with year 2000-2100 (`lib/plausible-date.ts`), or on blur: an emptied box commits '' (callers read that as 'not typed'), an implausible leftover is dropped and the saved value shows again. Used by every date box in `YearGridPanel`. Tests: `tests/plausible-date.test.ts`.

**`lib/semester-setup-runner.ts`** (2026-12-16) — Not a component: the one-term set-up logic (`TermEnv`, `previewFor`, `labPreviewFor`, `createRowSteps`, `buildTermRows`, `makeRow`, `rangesForWindow`) shared by `app/admin/semester-setup/page.tsx` and `YearGridPanel`. Tests: `tests/semester-setup-routes.test.ts`, `tests/semester-year-plan.test.ts`.

**`lib/semester-year-run.ts`** (2026-12-16, Part 3 review fixes) — Not a component: the pure rules behind `YearGridPanel` (which cells can be ticked and in which mode: full / record-only; run order; never-repeating keys for new starts; handing a new start's typed values and run memory to the real group id; Preview/Create lock words; term columns shown; the confirm line per ticked semester; `runCells`, where a failed cell stops only its group). Tests: `tests/semester-year-run.test.ts`.

**`components/scheduling/WeeksOffControl.tsx`** (2026-12-16) — The 0 to 4 weeks-off buttons plus "Save N as the default". One control for the Year tab (`YearGridPanel`, new props `weeksOffSaved`, `onWeeksOff`, `onSaveWeeksOff`) and the one-term screen; same state and saved default in `app/admin/semester-setup/page.tsx`.

**`lib/semester-year-cell.ts`** (2026-12-16) — Not a component: pure words for one grid cell (live class-week count, suggested end, suggested start, gap to the previous semester, holiday days taken). Combines `weekCounter`/`suggestedEnd` and `nextSemesterStart`; changes nothing itself. Tests: `tests/semester-year-cell.test.ts`.
