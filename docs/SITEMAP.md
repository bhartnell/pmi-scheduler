# PMI EMS Scheduler — Site Map

> **See also:** `BUG_LOG.md` (repo root) — generated snapshot of the 🐞 Bug
> & Fix Log (Notion, Agent Ops Hub); query it (or Notion) for the relevant
> Area before diagnosing a reported problem — see the Known-Issue Check
> section of `CLAUDE.md`. Regenerate with `node scripts/export-bug-log.js`.

> **See also:** 🗂️ Feature Register (Notion, Agent Ops Hub) — the
> authoritative, evidence-based record of every feature's routes and exact
> nav reachability (main nav / admin hub / drill-down / URL-only), with
> Ben's keep/tuck-away/archive decisions. This file is a narrative
> companion and can drift; the register is what cleanup decisions are
> made from. `/admin/tools`, the former guaranteed home for every
> feature the register marked "Tucked away," was archived 2026-10-20
> (TRIM 3/5) — see the `/onboarding` and `/admin/tools` rows below.

> Refreshed 2026-11-24 (`/labs/nremt-hub` + `/labs/nremt-hub/[labDayId]` added: NREMT Hub, slice 1 of 3).
> Refreshed 2026-10-20 (TRIM 3/5: moved every CLEAN-REMOVE page from the
> 1b table to `archive/` outside `app/` — 43 pages, their only-used-here
> API routes, and `lib/tucked-away-features.ts` — so they drop out of the
> build entirely rather than just losing a nav link. Full list and revert
> instructions in `archive/README.md`. Held out per Ben's instruction:
> `/osce-evaluator-signup`, `/admin/osce-tokens`, `/cases/leaderboard`,
> `/cases/session`. No tables touched.)
> Refreshed 2026-11-07 (TRIM 6/7b-2a PR 2: `/cohorts`, `/student-view` and `/me` landings added; section links on the top bar and home tiles now point at them. `/academics/cohorts`, `/student` and `/settings` stay as real pages.)
> Previously refreshed 2026-11-06 (TRIM 6/7b-2a PR 1: `/schedule` and `/testing` landings added; `/labs` body replaced with the Labs landing; `/admin/scenarios` now redirects to `/labs/scenarios?admin=1`, where audit, transform and bulk import sit behind an Admin expander. Entry points: top-bar section links and home section tiles.)
> Previously refreshed 2026-09-22 (Help Wiki v1: `/help/wiki` + `/help/wiki/[slug]` added — markdown-file-backed task how-tos, organized by "Running the program" / "Using the site", searchable across title+body, with role tags and a reusable `WikiArticleLink` embedded on `/labs/schedule/[id]`, `/admin/lab-templates`, and `/academics/students/import`. Entry point: new banner card on `/help`. Ships with 3 real articles verified against the live codebase (not click-tested — no OAuth-capable dev session in this environment); no CMS/DB in v1, content is `content/wiki/*.md`.)
> Refreshed 2026-09-19 (`/admin/tools` — Admin Tools page added: guaranteed home for every "Tucked away" Feature Register entry, seeded with Instructor Onboarding, OSCE Admin, and the Report Generator; linked from `/admin/settings`. Root-caused why `/onboarding` was unreachable for admins/mentors: the only in-app link was the home-dashboard widget, gated on the viewer having their *own* active onboarding assignment — Ben is a mentor, not an instructor being onboarded, so it never showed for him. Fixed by giving `/onboarding` an unconditional entry point on the new page rather than changing the dashboard gate.)
> Refreshed 2026-10-19 (`/admin/module-flags` added: park/unpark a route prefix via `module_flags`; admin level; linked from the `/admin` hub Lab & Clinical group. Parked routes render a plain notice from `ModuleGuard` in the root layout.)
> Refreshed 2026-09-04 (CoAEMSP Clinical/Field Visit Log export: new "CoAEMSP Log" button on `/clinical/site-visits` (cohort filter required), backed by new `/api/clinical/site-visits/export-coaemsp` route — one accreditation-format .docx per cohort.)
> Previously refreshed 2026-09-01 (OSCE invite+links stage: `/admin/osce-tokens` now linked from the Admin hub — was previously direct-URL-only; corrected the stale `/osce-evaluator-signup` redirect entry — it's a live page, not a redirect. See OSCE section below.)
> Previously refreshed 2026-07-15 (PALS hub findability fix: home page's main-nav card and `/calendar` toolbar button repointed from `/labs/acls-hub` to `/labs/aha-hub` so PALS is reachable the same way ACLS always was; `/labs/acls-hub` gained a back-link to `/labs/aha-hub`).
> Previously refreshed 2026-07-15 (PALS Hub Build Plan Phases 5-6: AHA 2025 reference agenda display + Section A/B/C/D/E certification template seed + skills/attestation station styling on `/labs/pals-hub`).
> Previously refreshed 2026-07-14 (PALS Hub Build Plan: corrected practice TL threshold to ≥2 + oversized-group warning, station direct-links on both AHA hubs, calendar "Open Hub" deep-link with `?date=`).
> Previously refreshed 2026-07-14 (`/labs/pals-hub` — PALS Hub, mirrors ACLS Hub — added).
> Previously refreshed 2026-07-13 (`/labs/aha-hub` — top-level AHA hub, Phase 1 of AHA HUB + ACLS REPEATABLE — added).
> Previously refreshed 2026-07-13 (`/labs/pals/grade` — PALS testing checklist grading, Checkpoint C — added).
> Previously refreshed 2026-07-01 (Compliance Docs + expiry Compliance Tracker removed, consolidated into Clinical Tracker).
> Previously refreshed 2026-06-29 (LVFR day index redirect added; Clinical Tracker promoted to primary card).
> Previously refreshed 2026-06-09 (Exam Self-Scheduling pages added).

## Exam Self-Scheduling (final written exam)

Two doors — labeled to keep directors out of the student dead-end:

| Path | Notes |
|------|-------|
| `/exam-scheduling` | **STUDENT door** — students sign up for their own exam. Roster-scoped (email ↔ students table, NOT role) so dual-role student-instructors can sign up. Lockdown own-computer vs Pima-computer seat logic; phase-2 auto-confirm, phase-1 pending. Admins who land here get routed to the admin door (blocked-state banner). Entry: home-page "Written Exam Signup" card (labeled "Students sign up here"). |
| `/admin/exam-sessions` | **ADMIN door** — directors create/manage sessions, approve/deny the phase-1 queue, record written-exam results, and can "sign up a student on their behalf" (understated action; bypasses the roster/email gate, confirms directly, same notifications). Entries: home-page "Manage Exam Sessions" card (admin+), Clinical hub → More clinical tools, Admin hub → Lab & Clinical. |
> Reflects the /lab-management → /labs consolidation that landed
> in commit 808bb34d; the /lab-management/* tree is GONE from disk
> and exists only as HTTP redirects in next.config.ts.
>
> **Routes added since 2026-05-23 refresh:**
> - `/admin/skill-drills/import` (commit 69aefc48)
> - `/labs/skill-drills/[id]` (commit 69aefc48)
> - `/labs/grade/station/[id]` skill_drill branch (commit fb740ab3)
> - `/settings/calendar-setup` FreeBusy reauth banner (commit f9cb2c54)
> - `/lvfr-aemt/progress` Tier-1 coverage roll-up, instructor-only (commit aefd339d)
 - `/lvfr-aemt/day` Redirect-to-today index (fixes RSC prefetch 404; Breadcrumbs link target)
 - `/lvfr-aemt/pharm/practice` **Public** (no login) — unauthenticated pharm fill-in-the-blank practice; results recorded to DB

**273 page routes across 39 top-level hubs** (count from
`find app -name 'page.tsx'`).

## Role Hierarchy

| Level | Role | Description |
|-------|------|-------------|
| 5 | `superadmin` | Full system access, system settings, database tools |
| 4 | `admin` | User management, data imports/exports, certifications |
| 3 | `lead_instructor` | Clinical, cohort, scenario, and student management |
| 2 | `instructor` | Lab days, grading, teaching, scenarios |
| 1.75 | `program_director` | Affiliations access only |
| 1.5 | `volunteer_instructor` | Scheduling and lab schedule (read-only) |
| 1 | `student` | Student portal only |
| 1 | `guest` | Guest access (token-based lab day view) |
| 0 | `pending` | Awaiting approval — minimal access |

---

## What changed since 2026-03-08

### Structural — the /lab-management → /labs consolidation (2026-05-23)
- `app/lab-management/` directory **deleted entirely.** 28+ duplicate pages
  removed (~43k lines).
- Every previously-served `/lab-management/*` URL now 308-redirects to its
  canonical location via `next.config.ts`. Old bookmarks and emails keep
  working.
- Five reports that only lived under `/lab-management/reports/*` (clinical-hours,
  internship-status, lab-progress, onboarding-status, student-progress) were
  moved to `/reports/*`.
- The infinite-redirect-loop bug at `/reports/team-leads` was fixed
  (the stub used to `router.replace('/lab-management/reports/team-leads')`
  which 308'd back; now serves the actual page).
- New "Cohort Progress" section on the `/reports` hub lists all six moved
  reports as cards.

### Redirects in place (all `permanent: true`, 308)
- `/lab-management/*` → `/labs/*` for: schedule, scenarios, scenario-library,
  templates, skill-drills, groups, flags, ekg-warmup, debrief-review, skills,
  stations, seating, mentorship, peer-evals, protocol-tracking, my-certifications,
  grade
- `/lab-management/skill-sheets/*` → `/academics/skill-sheets/*`
- `/lab-management/cohorts/*` → `/academics/cohorts/*`
- `/lab-management/students/*` → `/academics/students/*`
- `/lab-management/admin/*` → `/admin/*` (incl. feedback, timer-displays,
  certifications, cohorts, users, deletion-requests)
- `/lab-management/reports/*` → `/reports/*`
- `/lab-management/aemt-tracker` → `/clinical/aemt-tracking`
- `/lab-management/emt-tracker` → `/clinical/emt-tracking`
- `/scheduler/*` → `/scheduling/polls/*`
- `/skill-sheets/*` → `/academics/skill-sheets/*`
- `/scheduling/planner/*` → `/academics/planner/*`

### New pages added since March 8
- Calendar Sync admin tools (`/admin/calendar-sync`) including per-user
  Force Re-sync button
- Audit Log (`/admin/audit-log`), Data Export/Import (`/admin/data-export*`,
  `/admin/data-import`)
- Bulk Operations (`/admin/bulk-operations`)
- Deep Links (`/admin/deep-links`)
- Time Clock (`/admin/time-clock`, `/instructor/time-clock`)
- OSCE tooling: `/admin/osce-events/*`, `/admin/osce-tokens`,
  `/admin/osce-observers`, `/admin/osce-results`, `/osce/*`,
  `/osce-scenario/*`, `/osce-scoring/*`
- Cohort intake (`/academics/cohorts/[id]/intake`)
- Student portal expansion: `/student/attendance-appeals`,
  `/student/available-labs`, `/student/peer-eval`,
  `/student/skill-evaluations/[id]`
- LVFR-AEMT module (entire `/lvfr-aemt/*` tree)
- Cases (entire `/cases/*` tree including session/[code]/instructor|join|student|tv)
- Lab day: `assignments`, `checkoff`, `coordinator`, `results` subpages
- Reports: builder, availability-patterns, closeout-surveys, instructor-analytics,
  lab-costs, program-overview, scenario-usage-overview, skill-trends,
  student-dashboard

### Pages removed (with reasons)
- All of `app/lab-management/` (see above)
- `app/reports/team-leads/page.tsx` redirect-loop stub (replaced with real
  page content moved from `/lab-management/reports/team-leads`)

---

## Table of Contents

1. [Root / General](#root--general)
2. [Admin](#admin) (65 pages)
3. [Academics](#academics) (22 pages)
4. [Labs](#labs) (38 pages)
5. [Clinical](#clinical) (26 pages)
6. [Reports](#reports) (24 pages)
7. [Scheduling](#scheduling) (15 pages)
8. [Student](#student) (11 pages)
9. [Instructor](#instructor) (8 pages)
10. [LVFR-AEMT](#lvfr-aemt) (11 pages)
11. [Cases](#cases) (10 pages)
12. [OSCE](#osce) (8 pages across 4 hubs)
13. [Settings, Auth, Misc](#settings-auth-misc)
14. [Token-based / Public](#token-based--public)

---

## Root / General

| Path | Component | Role |
|------|-----------|------|
| `/` | `app/page.tsx` | any authenticated |
| `/attendance` | quick, phone-first roll call over existing `checklists`/`checklist_attendance` (field trips / facility tours); entry point is the UserMenu dropdown, not a hub card, per Ben's no-clutter request | instructor+ (API-enforced) |
| `/calendar` | unified calendar | instructor+ |
| `/help` | help hub (FAQ, shortcuts, role guides) — now also cards out to the Help Wiki | any |
| `/help/wiki` | Help Wiki index — task how-tos, searchable, grouped into "Running the program" / "Using the site" | any |
| `/help/wiki/[slug]` | Individual wiki article | any |
| `/notifications` | inbox | any |
| `/onboarding` | Instructor Onboarding (mentor/mentee template + task-progress tracking for new instructors), not a post-signup student flow. The home-dashboard widget path is gated to the viewer's *own* active assignment, so it alone doesn't reach admins/mentors. **Updated 2026-10-20 (TRIM 3/5):** `/admin/tools` (its former guaranteed entry point) is archived; a direct "Instructor Onboarding" card was added to the Admin hub's Users & Access group instead, so this stays reachable for admins/mentors. | any authenticated (assignment/admin-gated) |
| ~~`/admin/tools`~~ | **Archived 2026-10-20 (TRIM 3/5)** — moved to `archive/app/admin/tools`, along with `lib/tucked-away-features.ts`. Its only inbound link was a card on `/admin/settings` (also removed). Of its 3 seeded features, OSCE Admin and Report Generator already had their own hub cards (`/admin` and `/reports` respectively); Instructor Onboarding's replacement entry point is noted above. See `archive/README.md`. | n/a |
| `/request-access` | external access request | unauth |
| `/resources` | resource hub | any |
| `/resources/medications` | medication reference | any |
| `/feedback/my-submissions` | user's submitted feedback | any |
| `/tasks`, `/tasks/[id]` | task system | any |

## Admin

The `/admin/*` hub is the canonical home for system-level administration.
66 pages cover: users + roles, certifications, scenarios (audit/bulk-import/
cleanup/transform), lab-templates (incl. import), data-exports, OSCE tooling,
poll viewing, ferpa-compliance, alerts, system-health, audit-log, deep-links,
broadcast, time-clock, calendar-sync, equipment + maintenance, deletion-requests,
incidents, qa-checklist, semesters, semester-setup (titled "Set up a year": the year grid at the top with one Preview and one Create, the one-term rows below, 2026-12-16; DRAFT 2026-12-08, admin, URL-only until Ben's once-over; menu link deferred by the card), system-alerts, user-activity, webhooks,
guests, alumni, external-access, program-rosters, scheduled-exports,
seed-availability, lab-templates, attendance-appeals, announcements,
access-requests, compliance, rubrics, settings, config, database-tools,
program-requirements, volunteer-events, open-labs, roles, instructor-workload,
aha-courses.

Highlights with sub-pages:
- `/admin/aha-courses` — AHA-generic course generator (Task Handoff Queue
  Checkpoint A, 2026-07-13): expands a `lab_day_templates` row tagged
  `category='certification'` + `cert_course` into a cohort's own
  ACLS/PALS `lab_days`/`lab_stations` via `POST
  /api/admin/aha-courses/generate`. Additive only — never updates an
  existing lab day. Full wizard (auto-swap didactic/lab days, instructor
  holds, per-instructor assignment, part-timer self-request) deferred.
- `/admin/calendar-sync` — Per-user calendar sync controls (incl. **Force
  Re-sync** added 2026-05-20).
- `/admin/certifications/{compliance,verification}` — compliance dashboards.
- `/admin/feedback` — bug/feedback admin with CSV import/export (ISO dates +
  RFC 4180 escaping fixed 2026-05-21).
- `/admin/lab-templates` + `/import` — bulk template seeding with
  **placeholder gate** (refuses Content Pending titles unless
  `confirm_placeholders` flag set) and **audit trail**
  (lab_day_template_audit table).
- `/admin/skill-drills/import` — JSON import for skill_drills
  (single drill, array, or `{drills:[]}` wrapper). Maps brief
  fields → DB columns and upserts on `(lower(name), program,
  semester)`. Card surfaces under **Lab & Clinical** in the admin
  hub (moved 2026-05-28 from Content & Templates) and is also
  linked from `/labs/skill-drills` header.
- `/admin/scenarios/{audit,bulk-import,cleanup,transform}` — scenario admin.
  Bulk-import now dedups by ID then case-insensitive title (2026-05-21).
- `/admin/osce-events/[id]/checklist` — per-event OSCE checklist.
- `/admin/poll/[id]` — admin view of any scheduling poll.

## Academics

Canonical home for cohort + student + planner workflows. 22 pages.

| Path | Notes |
|------|-------|
| `/academics/cohorts` | Cohort list — each row has a Graduate toggle (`cohorts.status`, added 2026-07-01) alongside the existing Active/Archive toggles |
| `/academics/cohorts/[id]` | Cohort hub with **Generate Lab Days** (Fill gaps mode + Force Regenerate gate), Update from Template, etc. |
| `/academics/cohorts/[id]/calendar` | Cohort calendar view |
| `/academics/cohorts/[id]/completion` | Completion tracking |
| `/academics/cohorts/[id]/groups` | Lab groups management |
| `/academics/cohorts/[id]/intake` | NEW — onboarding/intake checklist |
| `/academics/cohorts/[id]/semester-review` | End-of-semester review |
| `/academics/cohorts/[id]/skill-log` | Skill completion log |
| `/academics/cohorts/[id]/smc` | SMC requirements |
| `/academics/admin/smc` | Cross-cohort SMC tools (admin) |
| `/academics/planner` | Block planner |
| `/academics/planner/templates` | Course/lab block templates |
| `/academics/planner/workload` | Instructor workload heatmap |
| `/academics/skill-sheets` | Skill sheet library |
| `/academics/skill-sheets/[id]` | Skill sheet editor |
| `/academics/students` | Student directory |
| `/academics/students/[id]` | Student profile |
| `/academics/students/[id]/learning-plan` | Per-student plan |
| `/academics/students/[id]/portfolio` | Student portfolio |
| `/academics/students/import` | CSV import |
| `/academics/students/new` | New student form |

## Labs

Canonical home for lab day operations. 40 pages.

| Path | Notes |
|------|-------|
| `/labs` | Hub (formerly `/lab-management`) |
| `/labs/aha-hub` | **AHA Hub** (instructor+, Phase 1 of the AHA HUB + ACLS REPEATABLE build, 2026-07-13) — top-level, read-only landing page listing every cohort's ACLS and PALS courses (day count, date range, testing-day count per cohort), plus an admin-only "Assign AHA Course to a Cohort" entry point that links to `/admin/aha-courses` (the AHA Course Generator). Purely additive — does not replace `/labs/acls-hub`, `/labs/pals-hub`, or `/labs/pals/grade`. Surfaces the `cert_course=NULL` template gap (flagged, not fixed here) if a course has zero `lab_day_templates`. Backed by `/api/adv-cert/aha-hub`. Linked from the Labs hub (AHA Hub tile), the home page's main nav grid ("AHA Hub" card, instructor+ — repointed here 2026-07-15 from a direct `/labs/acls-hub` shortcut so PALS is reachable the same way ACLS always was), and the `/calendar` toolbar's "AHA Hub" button. |
| `/labs/acls-hub` | **Redirects (307) to `/labs/acls-hub/board`** (2026-10-02) — the Board is the ACLS hub; query (`cohortId`, `date`) is preserved. Old hub component kept unrouted at `app/labs/acls-hub/_legacy/LegacyAclsHubPage.tsx`; restore = delete the redirect in `next.config.ts` and move the file back to `page.tsx`. |
| `/labs/acls-hub/board` | ACLS Board (instructor+, 2026-10-02) — Ben's sandbox layout the canonical ACLS hub (replaced the old hub 2026-10-02): 12-column board of Overview (fraction tiles scoped to Both days/Day 1/Day 2), Schedule (time engine, Plan/Run modes, Actual/delta, Park, drag-reorder, instructor dropdown on every planner row), Stations (4-across tiles, Grade/Track, room+instructor open EditStationModal) and Student progress (group cards + roster table, attendance is the only editable field). Linked from `/labs/aha-hub`, the calendar's "Open ACLS Hub" button and grading back-links; back-link goes to `/labs/aha-hub`. |
| `/labs/pals-hub` | **2026-10-19 (PALS P1b): now the shared `components/aha/CertBoard` with `course='pals'` (same Overview/Student progress/Schedule/Stations board as `/labs/acls-hub/board`; PASS/NR practice results, grading links to `/labs/pals/grade`, Coordinator button per section). The old page is at `archive/pals-hub-page.tsx`; the description below is the archived page (practice-TL coverage, reference agenda, by-instructor are not on the new board yet).** **PALS Hub** (instructor+, 2026-07-14, PALS Hub Build Plan — `docs/pals/`; Phase 5-6 content population 2026-07-15) — read-only aggregator for the full PALS event, mirrors `/labs/acls-hub`'s shape: Day 1/Day 2 schedule, lab sections with direct station links (Ben-built via the UI, never auto-created here), **practice** team-lead coverage per student (AHA 2025 Module 6 Lesson 12: ≥2 TL turns required in practice, not testing; warns when a group exceeds 6 — zero slack at 6×12 practice cases), testing stats (PASS/NR, satisfied as TL or team member — separate from the practice TL count), by-instructor, print. Supports `?date=YYYY-MM-DD` deep-link. **Phase 5 additions:** a collapsible, read-only "AHA 2025 reference agenda" per day (`lib/pals-day-structure.ts`, transcribed from `docs/pals/PALS_2025_Day_Structure.md` §1-2 — NOT the live class schedule, which comes from `pmi_schedule_blocks`) including the verbatim Day-1 ~17:30 overflow warning; station cards for `station_type='skills'` (Section A learning stations) now render a non-clickable "Attestation" badge instead of linking into the PASS/NR grading flow. Links out to `/labs/pals/grade` for actual grading — doesn't replace it. Backed by `/api/adv-cert/pals-hub` (now also returns `station_type`). Linked from the Labs hub (PALS Hub tile), `/labs/aha-hub`, and the calendar's "Open PALS Hub" button on PALS-tagged lab-day events. |
| `/labs/nremt-hub`, `/labs/nremt-hub/[labDayId]` | **NREMT Hub** (volunteer_instructor+, 2026-11-24, NREMT HUB 1 of 3) — read-only front door for NREMT testing days (`lab_days.is_nremt_testing = true`, any cohort). List page shows today/upcoming/past days (goes straight to today's day when exactly one). Day page: stations grouped by `skill_sheet_id` (metadata fallback) with one "Open grading" button each to the existing `/labs/grade/station/[id]`, "Your station" strip for the signed-in proctor, instructor+ links to Coordinator View / Skill Results / lab day page, and a "Change proctor" select that uses the existing `PATCH /api/lab-management/stations/[id]` (no new write path). **Station controls (2026-11-24, instructor+ only):** tile shows the station's own name (`custom_title`), a skill chip, scenario (E201/E202 skills only), proctor, location, Open/Closed; "Edit station" panel (name, skill, scenario, proctor, location); "Open another [skill] station" per group (existing `POST /api/lab-management/stations`, lands in the same `skill_sheet_id` group so the tracker rolls it into the same completion spot); Close/Reopen uses the existing `metadata.coordinator_status` mark (closed = greyed, last in group, never deleted); location picker = standard lab locations, then NREMT-only free text already used on NREMT-day stations, then "Add new location" (stored only as the station's `room` text, so it never reaches the standard room lists); collapsible Individual Testing Tracker (existing `IndividualTestingGrid`). `PATCH /api/lab-management/stations/[id]` now also accepts `skill_sheet_id`/`skill_name` (typed column + metadata mirror). **Run the day tab (2026-11-24, card 4225cd1c, default for instructor+):** free-station cards only, each with a by-skill suggested next student and Send / Someone else; Send saves a student-queue row with status `queued` (en route, shared across screens; Undo deletes that one row); Testing now list; closed stations with Reopen; completion table = the existing Individual Testing Tracker. Coordinator View stays reachable as "Coordinator View (previous)". Backed by `GET/POST/DELETE /api/lab-management/student-queue` (GET now also returns `queuedAt` per cell). **One entry on home and calendars (2026-11-24):** the home Today band (`my-labs` now returns `is_nremt_testing`, `end_time`, `station_count`) and the unified calendar (`/api/calendar/unified`) show an NREMT testing day as ONE "NREMT Testing Day" entry that opens this hub (`metadata.hub_url`), never its stations; other lab days unchanged. Backed by `GET /api/lab-management/nremt-hub` (read-only). No schema change. Linked from the Testing landing, the home Testing tile chips, and an "Open NREMT hub" button on the lab day page of an NREMT day. |
| `/labs/schedule` | Lab day list |
| `/labs/schedule/[id]` | Lab day details — primary lab-day view |
| `/labs/schedule/[id]/assignments` | Per-station assignments |
| `/labs/schedule/[id]/checkoff` | Skill checkoff sheet |
| `/labs/schedule/[id]/coordinator` | Coordinator view |
| `/labs/schedule/[id]/edit` | Edit metadata |
| `/labs/schedule/[id]/results` | Results dashboard |
| `/labs/schedule/[id]/stations/new` | Add station |
| `/labs/schedule/new` | New lab day |
| `/labs/grade/station/[id]` | Grading page — has **Export JSON**, **Update from JSON**, no-email-on-file warning toast. For `station_type='skill_drill'` early-returns a dedicated `SkillDrillStationView` (no rubric / Platinum / submit — just SkillDrillReference cards + an observations textarea persisted to localStorage). |
| `/labs/adv-cert/grade` | **Advanced-Cert (ACLS/PALS) megacode grading** (instructor+). Pick course → testing day → group → team-lead + members → drawn scenario; renders the scenario's ordered segments + criteria checklist, per-segment pass/fail, instructor-set overall group pass/fail. Saves to `adv_cert_test_attempts` (+ attempt_students / segment_results / criterion_results) with a client-minted `client_uuid` for offline-readiness, and writes a `team_lead_log` row for the test team-lead. Backed by `/api/adv-cert/*`. Linked from the Labs hub (Megacode Grading tile). |
| `/labs/adv-cert/attempt/[id]` | **Megacode attempt record** (instructor+, read-only, 2026-10-06). One scored ACLS/PALS attempt: scenario, team lead/members, grader, overall result, every segment with every criterion met / not met, and segment + attempt comments. Opened from the MEGACODE RESULT cell in the ACLS Board's Student progress panel (`/labs/acls-hub/board`). Backed by `/api/adv-cert/attempts/[id]` (`getAttemptRecord` in `lib/adv-cert.ts`). `is_critical` is NULL in current data and is not rendered as "not critical". Intended shared view: the ACLS Coordinator Tracker link is a separate card. |
| `/labs/pals/attempt/[id]` | **PALS attempt record** (instructor+, print-friendly, 2026-11-03; "Edit result" control edits result/watch/notes via PATCH, audit-logged). One PALS practice or testing attempt: case, team lead/members, group, station, grader, date/time, PASS / NR + WATCH with watch note, every checklist step in order (checked / not checked / N/A) with per-step notes, performance + remediation notes. Opened from PALS Hub board chips (`CertBoard` pals `recordPath`) and from the PALS Coordinator (practice rows, round overlay, student overlay). Backed by `/api/pals/attempts/[id]` (`getPalsAttemptRecord` in `lib/pals.ts`). |
| `/labs/adv-cert/learning-station` | **ACLS learning-station tracker** (instructor+). Unofficial/unscored: Pass or Watch per student per station + optional note; Watch shows on the ACLS hub for that lab day. Stored in `acls_learning_marks` only (never a certification table). Reached from the lab-day station Grade button and ACLS hub station tiles when the case is `cert_tier = learning_station`. |
| `/labs/pals/grade` | **PALS testing checklist grading** (instructor+, Checkpoint C — 2026-07-13). Own structure, NOT the ACLS segment chain: testing day (`cert_course='pals'`) → group → team-lead (graded student) + members → PALS scenario (gated on `narrative_status='complete'`); renders the case's OCR'd AHA narrative card (`PalsCaseCard`) + its pathophysiology checklist's flat Critical Performance Steps with a three-state (checked/not_checked/na) toggle per step, verbatim scripted `instructor_prompt`, `is_critical` flagging. Result (PASS/NR) is computed client-side from the AHA rule (all in-scope steps checked) rather than instructor-picked. Supports `retest_of` linkage (open-NR picker) and shows the server-computed 30-day `remediation_due_at` clock. **Offline-hardened**: in-progress form auto-persists to `localStorage` (survives reload) and a failed save queues locally for auto-sync on reconnect (`lib/pals-offline.ts`) — the piece the ACLS station never built beyond the `client_uuid` dedup key. Saves to `pals_test_attempts` (+ attempt_students / criterion_results). Backed by `/api/pals/*`. Linked from the Labs hub (PALS Testing Grading tile) and from a PALS-tagged station's Grade button. |
| `/labs/pals/practice` | **PALS practice station** (instructor+, 2026-10-25, PALS P3b). Opened from the Grade button of a station on a PALS lab day that is not a testing/megacode day (`?labDayId=&stationId=`). Scenario station: pick group, tap the team lead, Pass / Not yet, optional Pass-but-watch + note, Save (one POST to `/api/pals/practice-attempts`, idempotent on client_uuid). Skill station (no scenario): no marks; stopwatch with segment laps and the station's reference sheet link. Reuses `/api/pals/grading-context`; no new table or save path. Linked from `components/lab-day/StationCards.tsx`. |
| `/labs/scenarios` | Scenario library (with checkbox multi-select + **Export Selected as JSON**) |
| `/labs/scenarios/[id]` | Scenario editor (with **Export JSON** + **Update from JSON** buttons) |
| `/labs/scenarios/new` | New scenario |
| `/labs/scenario-library` | Read-only library view |
| `/labs/skills/competencies` + `/report` | Competency tracking |
| `/labs/skill-drills` | Drill library — header has **Import JSON** (links to /admin/skill-drills/import) + **Add Drill** + **Seed S3 Drills** |
| `/labs/skill-drills/[id]` | Drill reference + print view per Skill_Drill_Webapp_Brief — fixed section order Title → Concept → Run steps → Equipment grid → Setups → Instructor notes. Print stylesheet strips chrome. |
| `/labs/skill-sheets` | Skill sheets (links to /academics) |
| `/labs/stations/{log,pool}` | Station log + station pool |
| `/labs/templates` | Lab template list |
| `/labs/templates/review` + `/[id]` + `/item/[itemId]` | Template review workflow |
| `/labs/templates/weekly` | Weekly template view |
| `/labs/seating/{charts,charts/[id],learning-styles,preferences}` | Seating |
| `/labs/groups` | Group manager |
| `/labs/peer-evals` | Peer evaluation admin |
| `/labs/mentorship` | Mentorship tracking |
| `/labs/protocol-tracking` | Protocol tracking |
| `/labs/flags` | Flag review |
| `/labs/ekg-warmup` | EKG warmup tool |
| `/labs/debrief-review` | Debrief review |
| `/labs/my-certifications` | User's certs (incl. CE tracker) |

## Clinical

26 pages covering rotations, internships, ride-alongs, preceptors, site visits.

| Path | Notes |
|------|-------|
| `/clinical` | Hub — redesigned 2026-07-01: fast mobile-friendly "Log a Hospital Visit" quick-access banner at top (field exception to desktop-first) → phase-segmented landing (cohorts.current_semester S1-S4, always renders all 4 tiles with placeholders when empty; S1/S2 show Clinical Tracker ready/total via `/api/clinical/tracker-readiness`; S4 shows a read-only internship phase-1/phase-2/at-risk rollup grouped from `/api/clinical/internships`) → collapsed Graduated section (cohorts with `cohorts.status='graduated'`, still clickable) → existing workflow/tool cards |
| `/clinical/aemt-tracking`, `/clinical/emt-tracking` | Pre-clinical tracking |
| `/clinical/affiliations`, `/clinical/agencies` | Partner mgmt |
| `/clinical/capacity` | Site capacity |
| `/clinical/clinical-tracker` | Complio + mCE two-tab checklist with 3-state BG/DT, aggregation, print view — the single Compliance system (redirects: `/clinical/compliance`, `/clinical/compliance-tracker` → here, removed 2026-07-01). Cohort selector depends on `GET /api/cohorts` (added 2026-07-01 — was previously missing, dropdown was empty) |
| `/clinical/hours` | Hours log |
| `/clinical/semester-checkout` | End-of-semester check-out per group + semester (instructor+ view, lead_instructor+ tick): Complio + mCE package-paid ticks and open-item lists read live from the Clinical Tracker (information only), three gates (preclinical paperwork cleared tick, sim requirements tick, one Pass tick per picked course) then Release, notes, 10-second refresh. Linked from the Clinical landing. Added 2026-12-08 |
| `/clinical/internships` + subpages | Internship pipeline |
| `/clinical/mce` | MCE evals |
| `/clinical/overview` | Overview dashboard — the program-type (EMT/AEMT/Paramedic) summary header was removed 2026-07-01 (duplicated the phase-segmented sections below with a broken `current_semester` field); phase-segmented per-program sections are the source of truth |
| `/clinical/planning-calendar` | Planning calendar |
| `/clinical/preceptors` | Preceptor directory |
| `/clinical/ride-alongs` + `/availability` + `/shifts` | Ride-along scheduling |
| `/clinical/rotation-scheduler` | Rotation scheduler |
| `/clinical/site-visits`, `/clinical/site-visit-settings` | Site visit admin. "CoAEMSP Log" button (cohort filter required) exports the official CoAEMSP Clinical/Field Visit Log as one .docx per cohort via `/api/clinical/site-visits/export-coaemsp`. |
| `/clinical/summative-evaluations` + `/[id]/grade` | Summative evals |

## Reports

Canonical reports hub. 24 pages, including 6 moved from `/lab-management/reports/`
on 2026-05-23. As of 2026-11-08 (TRIM 6/7b-2a PR 3) `/reports` and `/admin` render from `SectionLanding` (`components/landing/landings.ts`: REPORTS_LANDING, ADMIN_LANDING); every previously linked report and admin page is still a card.

| Section | Pages |
|---------|-------|
| **Analytics Dashboards** | program-overview, instructor-analytics, student-dashboard, clinical-placements, aha (AHA Results Export — autofilled AHA form sets per cohort) |
| **Existing Reports** | attendance (`/reports/attendance`), scenario-analytics, instructor-workload (`/reports/instructor-workload` — added bc8a6b13), skill-trends, gradebook, cohort-comparison, program-outcomes |
| **Operational** | availability-patterns, lab-costs, scenario-usage, scenario-usage-overview, closeout-surveys, builder |
| **Cohort Progress** (NEW) | lab-progress, student-progress, clinical-hours, internship-status, onboarding-status, team-leads |

## Scheduling

16 pages.

| Path | Notes |
|------|-------|
| `/scheduling` | Hub |
| `/scheduling/availability` + `/all` | Per-instructor + cohort availability |
| `/scheduling/unavailability` | Self-edit day/week blocks + recurring (open-ended/date-bounded) unavailability rules — overrides the full-timer default-available rule in the staffing picker. Lead_instructor+ (matches the write gate on its CRUD routes). |
| `/scheduling/planner` → redirects to `/academics/planner` |
| `/scheduling/polls` + `/create` | Polls |
| `/scheduling/reports` | Scheduling reports |
| `/scheduling/resource-bookings` | Room/equipment bookings |
| `/scheduling/shifts` + `/new` | Shifts |
| `/scheduling/signups/pending` | Pending sign-ups |
| `/scheduling/substitute-requests` | Sub requests |
| `/scheduling/team-availability` | Team view |

## Student

Student-facing portal. 12 pages.

| Path | Notes |
|------|-------|
| `/student` | Hub |
| `/student/attendance-appeals` | Appeal attendance marks |
| `/student/available-labs` | Open labs sign-up |
| `/student/completions` | Completion tracker |
| `/student/documents` | Documents |
| `/student/labs` | Lab schedule (student view) |
| `/student/my-progress` | Progress dashboard |
| `/student/open-lab` | Open lab (STUDENT VIEW 5b). Upcoming open lab sessions only (never scheduled lab days); sign up / remove reuse `/api/open-lab/signup`. Student nav entry. |
| `/student/peer-eval` | Peer eval workflow |
| `/student/profile` | Profile |
| `/student/self-assessment` | Pre-Internship Self-Assessment (Rae's tool, RAE R2/3). Student only; gated per cohort by `preinternship_windows` (closed = "Not open for your cohort yet"); submit, return, update until an instructor review locks it. Entry: To-do card on `/student`. |
| `/clinical/pre-internship-review` | Pre-Internship Self-Assessment instructor review (Rae's tool, RAE R3/3). Instructor roles only (server-enforced; students get 403). Roster + per-student detail, ten-behavior instructor ratings with gap flags and calibration label, "Refill from ratings", save (locks the student's answers; Unlock button), one-page agency summary (HTML download / copy text, r1/r2 never included), cohort CSV. Entry: "Pre-Internship Review" card on `/clinical`. |
| `/student/skill-evaluations` | Skill evaluation results list (standard labs; NREMT/cert hard-excluded) — nav-linked "Skill Results" |
| `/student/skill-evaluations/[id]` | Eval detail |
| `/student/skill-sheets` | Skill sheets |

## Instructor

8 pages.

| Path | Notes |
|------|-------|
| `/instructor` | Hub |
| `/instructor/ce` | CE log |
| `/instructor/certifications` | Cert tracker |
| `/instructor/email-history` | Email sent log |
| `/instructor/history` | Teaching history |
| `/instructor/my-stats` | Stats dashboard |
| `/instructor/teaching` | Teaching schedule |
| `/instructor/time-clock` | Time clock |

## LVFR-AEMT

Las Vegas Fire & Rescue AEMT partner program (cohort AEMT G2,
`is_external_program=true`). Self-contained module with its own calendar,
planner, grading, files, pharm tracking.

| Path | Notes |
|------|-------|
| `/lvfr-aemt` | Module dashboard (role-aware: instructor / student / agency) |
| `/lvfr-aemt/day/[date]` | **Day runsheet** — AM/PM blocks, 3-tier items (required/optional/info; info = no checkbox), day brief + debrief. Rebuilt 2026-06-08 as the 30-day course (Jul 14 → Sep 17). See `644b8816`. |
| `/lvfr-aemt/calendar` | Course calendar |
| `/lvfr-aemt/planner` | Instructor/lab planner |
| `/lvfr-aemt/scheduling` | Instructor availability / coverage |
| `/lvfr-aemt/skills` | Skills tracker |
| `/lvfr-aemt/pharm` | Pharmacology checkpoints |
| `/lvfr-aemt/grades`, `/lvfr-aemt/grades/import` | Gradebook + CSV import |
| `/lvfr-aemt/files` | Files |
| `/lvfr-aemt/progress` | **Tier-1 coverage roll-up** — course-wide %, outstanding count, by-type + per-day breakdown with gaps, each day linking to its runsheet. Instructor-only. Added `aefd339d` 2026-06-26. |

## Cases

Case study system. 10 pages.

| Path | Notes |
|------|-------|
| `/cases`, `/cases/new`, `/cases/[id]`, `/cases/[id]/edit`, `/cases/[id]/practice` | Library + editor |
| `/cases/leaderboard` | Active again (was removed → restored — see DEAD_CODE_REPORT) |
| `/cases/session/[code]/instructor` | Instructor live view |
| `/cases/session/[code]/join` | Student join |
| `/cases/session/[code]/student` | Student play |
| `/cases/session/[code]/tv` | TV display |

## OSCE

| Path | Notes |
|------|-------|
| `/osce`, `/osce/[slug]` | Public OSCE landing |
| `/osce-evaluator-signup` | Public self-serve observer registration form (picks time blocks, writes `osce_observers`). NOT a redirect — corrected 2026-09-01; previous entry here was stale. Still hardcoded to "Spring 2026" copy/dates in the JSX rather than reading the selected event, flagged separately as a Repeatability-Rule gap for a future pass. |
| `/osce-scenario`, `/osce-scenario/[letter]` | Scenario library |
| `/osce-scoring/{enter,dashboard,[assessmentId]}` | Scoring workflow. `/osce-scoring/enter` accepts either the event PIN + name-select flow, or a `?token=` guest-token link (see `/admin/osce-tokens`). Signed-in pmi.edu staff see a one-click "Continue as NAME" card (`/api/osce/staff-session`: GET lookup, POST on Continue); `?staff=1` (admin page button) goes straight through |
| `/admin/osce-events` | Admin — create/manage OSCE events, observers, time blocks, results (per event) |
| `/admin/osce-tokens` | Admin — generate per-evaluator guest-token links scoped to one event and email invites to external evaluators (chiefs/agency/clinical leadership). Now linked from the Admin hub (2026-09-01); previously reachable only by direct URL. |
| `/admin/osce-observers` | Redirect stub → most recent event's `/admin/osce-events/[id]` (Observers tab) |
| `/admin/osce-results` | Admin — evaluator scores/results across events |

## Settings, Auth, Misc

| Path | Notes |
|------|-------|
| `/settings` | User settings hub |
| `/settings/aha-credentials` | Instructor AHA number + signature (autofills AHA export forms) |
| `/settings/calendar-setup` | Google Calendar OAuth setup |
| `/settings/sessions` | Active sessions |
| `/auth/signin`, `/auth/error` | NextAuth pages |
| `/guest` | Guest landing |
| `/poll/[id]`, `/poll/create` | Public poll views |
| `/skill-sheets` → `/academics/skill-sheets` (redirect) |
| `/skill-evaluations/[id]` | Skill eval detail |
| `/students/[id]/progress` | Public student progress |

## Token-based / Public

| Path | Notes |
|------|-------|
| `/checkin/[token]` | Lab day check-in |
| `/open-lab`, `/open-lab/edit/[token]` | Open lab session |
| `/preceptor/evaluate/[token]` | Preceptor eval link |
| `/ride-along-poll/[token]` | Ride-along response |
| `/timer-display/[token]`, `/timer-display/live/[labDayId]` | Public timer display |
| `/volunteer/[token]`, `/volunteer-lab/[token]` | Volunteer signup links |

---

## Notes

- API routes (`app/api/**`) are NOT inventoried here — they're documented in `docs/API.md`.
- This map reflects the file-system state on 2026-05-23. Some HTTP routes
  (the `/lab-management/*` redirects, `/scheduler/*` → `/scheduling/polls/*`,
  etc.) work via `next.config.ts` and have no files on disk.
