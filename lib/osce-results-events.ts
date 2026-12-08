// OSCE results page: event picker helpers (pure, no DB). The event is the only
// reliable link between a result row and a cohort, so the page filters by event
// and shows the event's group beside its title.

export interface OsceResultsEvent {
  id: string;
  title: string;
  start_date: string | null;
  cohort_label: string | null; // e.g. "Paramedic Group 14"; null when the event has no cohort
  scored_count: number; // assessments with at least one submitted evaluator score
  is_test: boolean;
}

export function isTestEventTitle(title: string): boolean {
  return /dry[\s-]?run|\btest\b/i.test(title);
}

export function eventOptionLabel(e: Pick<OsceResultsEvent, 'title' | 'cohort_label'>): string {
  return e.cohort_label ? `${e.title} - ${e.cohort_label}` : e.title;
}

// Newest first by start_date; test/dry-run events always last.
export function sortEvents(events: OsceResultsEvent[]): OsceResultsEvent[] {
  return [...events].sort((a, b) => {
    if (a.is_test !== b.is_test) return a.is_test ? 1 : -1;
    return (b.start_date || '').localeCompare(a.start_date || '');
  });
}

// Default = newest non-test event that has scored results. Never a test event.
export function defaultEventId(events: OsceResultsEvent[]): string | null {
  const hit = sortEvents(events).find(e => !e.is_test && e.scored_count > 0);
  return hit ? hit.id : null;
}

export function resultsCsvUrl(eventId: string | null): string {
  return eventId
    ? `/api/osce/results?format=csv&event_id=${encodeURIComponent(eventId)}`
    : '/api/osce/results?format=csv';
}

export function resultsJsonUrl(eventId: string | null): string {
  return eventId ? `/api/osce/results?event_id=${encodeURIComponent(eventId)}` : '/api/osce/results';
}
