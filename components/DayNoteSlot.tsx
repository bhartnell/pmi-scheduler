'use client';

/**
 * Small reusable day-note slot for schedule views: a few short labels under a
 * date, such as "EMS 111 ends" / "EMS 131 starts" (BUILD E) and, later,
 * "No class - <label>". Pass plain strings; empty list renders nothing.
 */
export default function DayNoteSlot({ notes, compact = false }: { notes: string[] | undefined | null; compact?: boolean }) {
  if (!notes || notes.length === 0) return null;
  return (
    <div className={compact ? 'mt-0.5 space-y-0.5' : 'mt-1 space-y-0.5'}>
      {notes.map(n => (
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
