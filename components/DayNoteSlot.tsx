'use client';

/**
 * Small reusable day-note slot for schedule views: a few short labels under a
 * date, such as "EMS 111 ends" / "EMS 131 starts" (BUILD E) and, later,
 * "No class - <label>". Pass plain strings; empty list renders nothing.
 */
export default function DayNoteSlot({
  notes,
  compact = false,
  noClass,
  hasItems = false,
}: {
  notes: string[] | undefined | null;
  compact?: boolean;
  /** "No class - <label>" for this date (quiet grey, one line). */
  noClass?: string | null;
  /** True when a class/lab/event already sits on this date; adds a small flag if it is a no-class day. */
  hasItems?: boolean;
}) {
  const hasNotes = !!notes && notes.length > 0;
  if (!hasNotes && !noClass) return null;
  return (
    <div className={compact ? 'mt-0.5 space-y-0.5' : 'mt-1 space-y-0.5'}>
      {noClass && (
        <div
          title={noClass}
          className="px-1 py-0.5 text-[9px] leading-tight rounded border border-gray-300 dark:border-gray-600 bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400 truncate"
        >
          {noClass}
        </div>
      )}
      {noClass && hasItems && (
        <div
          title="Something is scheduled on a no-class day (shown, not changed)"
          className="px-1 py-0.5 text-[9px] leading-tight rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 truncate"
        >
          on a no-class day
        </div>
      )}
      {(notes ?? []).map(n => (
        <div
          key={n}
          title={n}
          className="px-1 py-0.5 text-[9px] leading-tight rounded border border-purple-400 bg-purple-50 dark:bg-purple-900/20 text-purple-700 dark:text-purple-300 truncate"
        >
          {n}
        </div>
      ))}
    </div>
  );
}
