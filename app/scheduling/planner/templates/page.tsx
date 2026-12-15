import { redirect } from 'next/navigation';

// Course templates have one editor: /academics/planner/templates.
// This old route only forwards so there is never a second form to maintain.
export default function SchedulingPlannerTemplatesRedirect() {
  redirect('/academics/planner/templates');
}
