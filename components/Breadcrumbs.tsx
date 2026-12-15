'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, ChevronRight } from 'lucide-react';

/**
 * Lookup map for route segments to human-readable labels.
 * Keys are the full path (without leading slash).
 */
const ROUTE_LABELS: Record<string, string> = {
  '': 'Home',
  // Labs (formerly lab-management)
  'labs': 'Labs',
  'labs/schedule': 'Schedule',
  'labs/schedule/new': 'New Lab Day',
  'labs/scenarios': 'Scenarios',
  'labs/scenario-library': 'Scenario Library',
  'labs/skill-drills': 'Skill Drills',
  'labs/aha-hub': 'AHA Hub',
  'labs/acls-hub': 'AHA Hub',
  'labs/acls-hub/board': 'ACLS Board',
  'labs/pals-hub': 'PALS Hub',
  'labs/nremt-hub': 'NREMT Hub',
  'labs/templates': 'Templates',
  'labs/seating': 'Seating',
  'labs/grade': 'Grading',
  'labs/peer-evals': 'Peer Evaluations',
  'labs/mentorship': 'Mentorship',
  'labs/skills': 'Skills',
  'labs/skills/competencies': 'Competencies',
  'labs/debrief-review': 'Debrief Review',
  'labs/ekg-warmup': 'EKG Warm-Up',
  'labs/flags': 'Flags',
  'labs/groups': 'Groups',
  'labs/my-certifications': 'My Certifications',
  'labs/protocol-tracking': 'Protocol Tracking',
  'labs/stations': 'Stations',
  'labs/aemt-tracker': 'AEMT Tracker',
  'labs/emt-tracker': 'EMT Tracker',
  // Academics (formerly under lab-management and scheduling)
  'academics': 'Academics',
  'academics/planner': 'Planner',
  'academics/planner/templates': 'Templates',
  'academics/planner/workload': 'Workload',
  'academics/cohorts': 'Manage cohorts',
  'academics/students': 'Students',
  'academics/skill-sheets': 'Skill Sheets',
  'clinical': 'Clinical',
  'clinical/internships': 'Internships',
  'clinical/internships/all': 'All Internships',
  'clinical/internships/cohort': 'Cohort',
  'clinical/hours': 'Clinical Hours',
  'clinical/semester-checkout': 'Semester Check-out',
  'clinical/preceptors': 'Preceptors',
  'clinical/site-visits': 'Site Visits',
  'clinical/summative-evaluations': 'Summative Evaluations',
  'clinical/affiliations': 'Affiliations',
  'clinical/agencies': 'Agencies',
  'scheduling': 'Scheduling',
  'scheduling/availability': 'Availability',
  'scheduling/shifts': 'Shifts',
  'scheduling/reports': 'Reports',
  'tasks': 'Tasks',
  'admin': 'Admin',
  'admin/volunteer-events': 'Volunteer Management',
  'admin/volunteer-events/results': 'Results',
  'admin/users': 'Users',
  'admin/osce-events': 'OSCE Events',
  'admin/osce-observers': 'OSCE Observers',
  'admin/settings': 'Settings',
  'admin/tools': 'Admin Tools',
  'admin/scenarios': 'Scenarios',
  'admin/scenarios/bulk-import': 'Bulk Import',
  'instructor': 'Instructor Portal',
  'calendar': 'Calendar',
  'settings': 'Settings',
  'notifications': 'Notifications',
  'resources': 'Resources',
  'clinical/site-visit-settings': 'Alert Settings',
  'cases': 'Case Studies',
  'cases/leaderboard': 'Leaderboard',
  'cases/new': 'New Case',
  'cases/session': 'Session',
  'admin/cases': 'Cases',
  'admin/external-access': 'External Access',
  'admin/ferpa-compliance': 'FERPA Compliance',
  'admin/compliance': 'Compliance',
  'lvfr-aemt': 'LVFR AEMT',
  'lvfr-aemt/day': 'Day Runsheet',
  'lvfr-aemt/calendar': 'Course Calendar',
  'lvfr-aemt/scheduling': 'Coverage Grid',
  'lvfr-aemt/pharm': 'Pharmacology',
  'lvfr-aemt/pharm/practice': 'Practice (No Login)',
  'lvfr-aemt/grades': 'Gradebook',
  'lvfr-aemt/grades/import': 'CSV Import',
  'lvfr-aemt/skills': 'Skills Tracking',
  'lvfr-aemt/files': 'Course Materials',
  // Admin sub-pages
  'admin/access-requests': 'Access Requests',
  'admin/announcements': 'Announcements',
  'admin/attendance-appeals': 'Attendance Appeals',
  'admin/audit-log': 'Audit Log',
  'admin/broadcast': 'Broadcast',
  'admin/bulk-operations': 'Bulk Operations',
  'admin/calendar-sync': 'Calendar Sync',
  'admin/certifications': 'Certifications',
  'admin/certifications/compliance': 'Compliance',
  'admin/certifications/verification': 'Verification',
  'admin/config': 'Configuration',
  'admin/database-tools': 'Database Tools',
  'admin/data-export': 'Data Export',
  'admin/data-exports': 'Data Export',
  'admin/data-import': 'Data Import',
  'admin/deletion-requests': 'Deletion Requests',
  'admin/email-templates': 'Email Templates',
  'admin/equipment': 'Equipment',
  'admin/equipment/maintenance': 'Maintenance',
  'admin/guests': 'Guest Management',
  'admin/incidents': 'Incidents',
  'admin/instructor-workload': 'Instructor Workload',
  'admin/lab-templates': 'Lab Templates',
  'admin/lab-templates/import': 'Import',
  'admin/poll': 'Scheduling Poll',
  'admin/qa-checklist': 'QA Checklist',
  'admin/roles': 'Roles',
  'admin/rubrics': 'Rubrics',
  'admin/scenarios/audit': 'Audit',
  'admin/scenarios/transform': 'Transform',
  'admin/scheduled-exports': 'Scheduled Exports',
  'admin/skill-sheets': 'Skill Sheets',
  'admin/skill-sheets/import': 'Import',
  'admin/time-clock': 'Time Clock',
  'admin/user-activity': 'User Activity',
  'admin/webhooks': 'Webhooks',
  'admin/open-labs': 'Open Labs',
  'admin/open-labs/qr-code': 'QR Code',
  // Clinical sub-pages
  'clinical/aemt-tracking': 'AEMT Tracking',
  'clinical/capacity': 'Capacity',
  'clinical/emt-tracking': 'EMT Tracking',
  'clinical/mce': 'MCE',
  'clinical/overview': 'Overview',
  'clinical/planning-calendar': 'Planning Calendar',
  'clinical/rotation-scheduler': 'Rotation Scheduler',
  // Scheduling
  'scheduling/polls': 'Scheduling Polls',
  // Other
  'reports': 'Reports',
  'reports/skill-trends': 'Skill Trends',
  'poll': 'Poll',
  'student': 'Student Portal',
};

/**
 * Crumbs whose own path is only a redirect (/labs/acls-hub redirects to its
 * board). They point at the real parent page so the trail reads
 * Home > Labs > AHA Hub > ACLS Board instead of linking back to itself.
 */
const CRUMB_HREF_OVERRIDES: Record<string, string> = {
  'labs/acls-hub': '/labs/aha-hub',
};

/** Labels for segments that sit under a dynamic id, where the full-path key cannot match. */
const SEGMENT_LABELS: Record<string, string> = {
  'acls-coordinator': 'ACLS Coordinator',
};

/** Check if a segment looks like a UUID or dynamic ID */
function isDynamicSegment(segment: string): boolean {
  // UUID pattern
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)) {
    return true;
  }
  // Numeric IDs
  if (/^\d+$/.test(segment)) {
    return true;
  }
  // Short hex IDs
  if (/^[0-9a-f]{16,}$/i.test(segment)) {
    return true;
  }
  return false;
}

export interface BreadcrumbsProps {
  /** Display name for the last dynamic segment (e.g., a scenario title or lab day title) */
  entityTitle?: string;
  /** Override labels for specific path segments */
  customSegments?: Record<string, string>;
  /** Additional CSS class for the nav element */
  className?: string;
}

export interface BreadcrumbItem {
  label: string;
  href: string;
  isCurrent: boolean;
}

/** Items for a pathname, Home first. Shared with the app-wide AppChrome line. */
export function buildBreadcrumbItems(
  pathname: string,
  entityTitle?: string,
  customSegments?: Record<string, string>,
  customHrefs?: Record<string, string>,
): BreadcrumbItem[] {
  const segments = pathname.split('/').filter(Boolean);
  const items: BreadcrumbItem[] = [];

  // Always start with Home
  items.push({ label: 'Home', href: '/', isCurrent: segments.length === 0 });

  // Build up breadcrumb items for each path segment
  for (let i = 0; i < segments.length; i++) {
    const pathUpToHere = segments.slice(0, i + 1).join('/');
    const href = customHrefs?.[pathUpToHere] ?? CRUMB_HREF_OVERRIDES[pathUpToHere] ?? '/' + pathUpToHere;
    const isLast = i === segments.length - 1;
    const segment = segments[i];

    // An empty custom label drops a crumb whose path is not a page of its own
    if (customSegments?.[pathUpToHere] === '') {
      continue;
    }
    // Check custom segments first (by full path or segment name)
    if (customSegments?.[pathUpToHere]) {
      items.push({ label: customSegments[pathUpToHere], href, isCurrent: isLast });
    } else if (customSegments?.[segment]) {
      items.push({ label: customSegments[segment], href, isCurrent: isLast });
    }
    // Check the lookup map
    else if (ROUTE_LABELS[pathUpToHere]) {
      items.push({ label: ROUTE_LABELS[pathUpToHere], href, isCurrent: isLast });
    }
    // Segment-only labels for pages nested under a dynamic id
    else if (SEGMENT_LABELS[segment]) {
      items.push({ label: SEGMENT_LABELS[segment], href, isCurrent: isLast });
    }
    // Handle known sub-pages like "new"
    else if (segment === 'new') {
      items.push({ label: 'New', href, isCurrent: isLast });
    }
    // Handle dynamic segments
    else if (isDynamicSegment(segment)) {
      if (isLast && entityTitle) {
        items.push({ label: entityTitle, href, isCurrent: true });
      } else if (entityTitle && i === segments.length - 2) {
        // If there is an entityTitle and this is not the last, use the entity title
        items.push({ label: entityTitle, href, isCurrent: false });
      } else {
        // Skip or show a generic label
        items.push({ label: 'Detail', href, isCurrent: isLast });
      }
    }
    // Fallback: capitalize the segment
    else {
      const label = segment
        .split('-')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
      items.push({ label, href, isCurrent: isLast });
    }
  }

  return items;
}

export default function Breadcrumbs({ entityTitle, customSegments, className }: BreadcrumbsProps) {
  const pathname = usePathname();
  const items = buildBreadcrumbItems(pathname, entityTitle, customSegments);

  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex items-center gap-1.5 text-sm text-gray-600 dark:text-gray-400 list-none p-0 m-0 flex-wrap">
        {items.map((item, index) => (
          <li key={item.href} className="flex items-center gap-1.5">
            {index > 0 && (
              <ChevronRight className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500 flex-shrink-0" aria-hidden="true" />
            )}
            {item.isCurrent ? (
              <span
                className="text-gray-900 dark:text-white font-medium"
                aria-current="page"
              >
                {index === 0 && <Home className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />}
                {item.label}
              </span>
            ) : (
              <Link
                href={item.href}
                className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors flex items-center gap-1"
              >
                {index === 0 && <Home className="w-3.5 h-3.5" aria-hidden="true" />}
                {index === 0 ? (
                  <>
                    <span className="hidden sm:inline">{item.label}</span>
                    <span className="sr-only sm:hidden">{item.label}</span>
                  </>
                ) : (
                  item.label
                )}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
