'use client';

import { WEEKS_OFF_MAX } from '@/lib/semester-setup-plan';

/**
 * The 0 to 4 "weeks off between semesters" buttons. ONE control, used by the Year tab and the
 * one-term screen, both fed by the same state and the same saved default in the page.
 */
export default function WeeksOffControl({
  value,
  saved,
  onChange,
  onSave,
}: {
  value: number;
  saved: number;
  onChange: (n: number) => void;
  onSave: () => void;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span role="group" aria-label="Weeks off between semesters" className="inline-flex gap-1">
        {Array.from({ length: WEEKS_OFF_MAX + 1 }, (_, n) => n).map(n => (
          <button
            key={n}
            type="button"
            aria-pressed={value === n}
            onClick={() => onChange(n)}
            className={`min-h-[44px] min-w-[44px] rounded-md border text-sm ${value === n ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100'}`}
          >
            {n}
          </button>
        ))}
      </span>
      {value !== saved && (
        <button
          type="button"
          onClick={onSave}
          className="min-h-[44px] px-3 rounded-md border border-gray-300 dark:border-gray-600 text-sm text-gray-800 dark:text-gray-100"
        >
          Save {value} as the default
        </button>
      )}
    </span>
  );
}
