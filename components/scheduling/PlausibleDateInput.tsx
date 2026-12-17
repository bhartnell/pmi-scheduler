'use client';

import { useState } from 'react';
import { isPlausibleDate } from '@/lib/plausible-date';

/**
 * Date box that keeps what is being typed to itself. A browser date box reports a
 * complete date after every digit of the year (0002, 0020, 0202, 2028), and an empty
 * value while one segment is cleared with Backspace. Handing those to the grid made
 * the week counters count from year 2 and snapped the box back mid-typing.
 *
 * The parent hears onCommit only for a complete, plausible date, or when the box is
 * left: an emptied box then commits '' (callers keep treating '' as "not typed", never
 * as an empty date) and an implausible date is dropped, showing the saved value again.
 */
export default function PlausibleDateInput({
  value,
  onCommit,
  className,
  ...rest
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  'aria-label'?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="date"
      className={className}
      value={draft ?? value}
      onChange={e => {
        const v = e.target.value;
        if (isPlausibleDate(v)) {
          setDraft(null);
          if (v !== value) onCommit(v);
        } else {
          setDraft(v);
        }
      }}
      onBlur={() => {
        if (draft === null) return;
        if (draft === '' && value !== '') onCommit('');
        setDraft(null);
      }}
      {...rest}
    />
  );
}
