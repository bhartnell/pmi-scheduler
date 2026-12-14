'use client';

import { useEffect, useState } from 'react';
import { noClassTextByDate, type NoClassRangeLike } from '@/lib/no-class-notes';

/**
 * Read-only: "No class - <label>" text by date for a visible date range.
 * A failed or empty read returns {} so the view is never affected.
 */
export function useNoClassDays(start: string | null | undefined, end: string | null | undefined, enabled = true): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enabled || !start || !end) { setMap({}); return; }
    let cancelled = false;
    fetch(`/api/scheduling/planner/no-class-days?start=${start}&end=${end}`)
      .then(r => (r.ok ? r.json() : { ranges: [] }))
      .then(d => { if (!cancelled) setMap(noClassTextByDate(d?.ranges as NoClassRangeLike[], start, end)); })
      .catch(() => { if (!cancelled) setMap({}); });
    return () => { cancelled = true; };
  }, [start, end, enabled]);
  return map;
}
